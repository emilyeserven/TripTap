import type {
  CorrectionImportKind,
  CreateCorrectionInput,
  ImportCorrectionsInput,
  TriageCorrectionInput,
  UpdateCorrectionInput,
} from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { CORRECTION_IMPORT_KINDS } from "@sentence-bank/types";

import { idOf, notFound } from "@/routes/handlers";
import {
  correctionLogDocs,
  createCorrectionBody,
  createCorrectionDocs,
  deleteCorrectionDocs,
  getCorrectionDocs,
  grammarStatsDocs,
  importableDocs,
  importBody,
  importDocs,
  listCorrectionsDocs,
  triageBody,
  triageDocs,
  updateCorrectionDocs,
} from "@/routes/schemas/correction-docs";
import { idParams, updateBodyOf } from "@/routes/schemas/params";
import { importCorrections, listImportCandidates } from "@/services/correction-import";
import {
  createCorrection,
  deleteCorrection,
  getCorrection,
  getCorrectionLog,
  grammarFailureStats,
  listCorrections,
  triageCorrection,
  TriageValidationError,
  updateCorrection,
} from "@/services/corrections";

const updateCorrectionBody = updateBodyOf(createCorrectionBody);

const listCorrectionsQuery = {
  type: "object",
  properties: {
    untriaged: {
      type: "boolean",
      description: "true: only corrections still waiting in To triage.",
    },
    batchId: {
      type: "string",
      format: "uuid",
      description: "Only this capture batch.",
    },
  },
} as const;

const grammarStatsQuery = {
  type: "object",
  required: ["grammarTagId"],
  properties: {
    grammarTagId: {
      type: "string",
      minLength: 1,
      description: "A Grammar-channel tag id (a grammar note's tagId).",
    },
  },
} as const;

// The importable sources come from the shared contract, so adding one is a types-only change.
const importKindEnum = [...CORRECTION_IMPORT_KINDS];

const importableQuery = {
  type: "object",
  required: ["kind"],
  properties: {
    kind: {
      type: "string",
      enum: importKindEnum,
      description: "Which kind of entity to look in.",
    },
  },
} as const;

/** CRUD + triage + derived-log routes for corrections, mounted under `/api/corrections`. */
export async function correctionsRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/corrections",
    {
      schema: {
        tags: ["corrections"],
        summary: "List corrections",
        description:
          "Newest first. `untriaged=true` gives the To triage queue; `batchId` scopes to one capture session.",
        querystring: listCorrectionsQuery,
      },
      config: listCorrectionsDocs,
    },
    async req => {
      const { untriaged, batchId } = req.query as { untriaged?: boolean; batchId?: string };
      return listCorrections({
        untriaged,
        batchId,
      });
    },
  );

  // Derived error log (static path — matched before `:id`).
  app.get(
    "/api/corrections/log",
    {
      schema: {
        tags: ["corrections"],
        summary: "The mistake log",
        description:
          "Triaged corrections grouped for review: rule gaps by mistake pattern (most frequent first, with `meetsGate` once a pattern has earned a contrast set), plus flat collocation and register lists. Computed on read.",
      },
      config: correctionLogDocs,
    },
    async () => getCorrectionLog(),
  );

  // Failure history for one grammar tag — powers the "broken N times" badge on a grammar note.
  app.get(
    "/api/corrections/grammar-stats",
    {
      schema: {
        tags: ["corrections"],
        summary: "How often a grammar point was broken",
        description:
          "Counts rule-gap corrections whose mistake pattern links to the given Grammar-channel tag. Always 200; `count` is 0 when none.",
        querystring: grammarStatsQuery,
      },
      config: grammarStatsDocs,
    },
    async req => {
      const { grammarTagId } = req.query as { grammarTagId: string };
      return grammarFailureStats(grammarTagId);
    },
  );

  // Not-yet-imported (original, corrected) pairs from existing entities, for the import picker.
  app.get(
    "/api/corrections/importable",
    {
      schema: {
        tags: ["corrections"],
        summary: "Pairs available to import",
        description:
          "(original, corrected) pairs already stored on My Sentences, writings, attempts, reading sessions or breakdowns that have not been imported yet. Pass the chosen `ref`s to POST /api/corrections/import.",
        querystring: importableQuery,
      },
      config: importableDocs,
    },
    async req => {
      const { kind } = req.query as { kind: CorrectionImportKind };
      return listImportCandidates(kind);
    },
  );

  // Pull the selected existing corrections into the triage pipeline under one batch.
  app.post(
    "/api/corrections/import",
    {
      schema: {
        tags: ["corrections"],
        summary: "Import pairs as corrections",
        description:
          "Creates one correction per ref under a single batch (source `self`). Already-imported refs and refs whose source is gone are skipped without error.",
        body: importBody,
      },
      config: importDocs,
    },
    async (req, reply) => {
      const { refs, batchId } = req.body as ImportCorrectionsInput;
      const created = await importCorrections(refs, batchId ?? undefined);
      return reply.code(201).send(created);
    },
  );

  app.get(
    "/api/corrections/:id",
    {
      schema: {
        tags: ["corrections"],
        summary: "One correction",
        params: idParams,
      },
      config: getCorrectionDocs,
    },
    async (req, reply) => {
      const correction = await getCorrection(idOf(req));
      if (!correction) return notFound(reply, "Correction");
      return correction;
    },
  );

  app.post(
    "/api/corrections",
    {
      schema: {
        tags: ["corrections"],
        summary: "Create a correction",
        description: "Only `original` is required. Lands in To triage unless `triage` is sent.",
        body: createCorrectionBody,
      },
      config: createCorrectionDocs,
    },
    async (req, reply) => {
      const created = await createCorrection(req.body as CreateCorrectionInput);
      return reply.code(201).send(created);
    },
  );

  // Apply a triage verdict. A `slip` deletes the correction (204); any other bucket returns it.
  app.post(
    "/api/corrections/:id/triage",
    {
      schema: {
        tags: ["corrections"],
        summary: "Triage a correction",
        description:
          "Records the verdict. **A `slip` deletes the correction** (204, no body), because slips produce nothing. `rule_gap` needs `ruleTagKey` (the mistake pattern is created or relabelled); `register` needs `scene`. Re-triaging overwrites the verdict and clears producedCardIds.",
        params: idParams,
        body: triageBody,
      },
      config: triageDocs,
    },
    async (req, reply) => {
      try {
        const result = await triageCorrection(idOf(req), req.body as TriageCorrectionInput);
        if (result === null) return notFound(reply, "Correction");
        if ("deleted" in result) return reply.code(204).send();
        return result;
      } catch (err) {
        if (err instanceof TriageValidationError)
          return reply.code(400).send({
            message: err.message,
          });
        throw err;
      }
    },
  );

  app.patch(
    "/api/corrections/:id",
    {
      schema: {
        tags: ["corrections"],
        summary: "Update a correction (partial)",
        description:
          "Send only the fields to change. A null `batchId` is ignored (the batch can't be blanked).",
        params: idParams,
        body: updateCorrectionBody,
      },
      config: updateCorrectionDocs,
    },
    async (req, reply) => {
      const updated = await updateCorrection(idOf(req), req.body as UpdateCorrectionInput);
      if (!updated) return notFound(reply, "Correction");
      return updated;
    },
  );

  app.delete(
    "/api/corrections/:id",
    {
      schema: {
        tags: ["corrections"],
        summary: "Delete a correction",
        params: idParams,
      },
      config: deleteCorrectionDocs,
    },
    async (req, reply) => {
      const deleted = await deleteCorrection(idOf(req));
      if (!deleted) return notFound(reply, "Correction");
      return reply.code(204).send();
    },
  );
}
