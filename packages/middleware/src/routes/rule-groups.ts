import type { CreateRuleGroupInput, UpdateRuleGroupInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { idOf, notFound } from "@/routes/handlers";
import { createRuleGroupBody, ruleGroupDocs as docs } from "@/routes/schemas/correction-docs";
import { idParams } from "@/routes/schemas/params";
import {
  createRuleGroup,
  deleteRuleGroup,
  DuplicateGroupError,
  getRuleGroup,
  GroupSizeError,
  listRuleGroups,
  RecurrenceGateError,
  updateRuleGroup,
} from "@/services/rule-groups";

const statusEnum = ["proposed", "active", "suspended"] as const;

const updateRuleGroupBody = {
  type: "object",
  additionalProperties: false,
  properties: {
    axis: {
      type: "string",
      minLength: 1,
      description: "The single thing the pairs vary.",
    },
    // Same shape as the create body, which is the generated one — not a second copy.
    items: createRuleGroupBody.properties.items,
    seedCorrectionIds: {
      type: "array",
      items: {
        type: "string",
      },
      description: "The corrections that earned it (replaced whole).",
    },
    status: {
      type: "string",
      enum: statusEnum,
      description:
        "`proposed`, `active` or `suspended`. Changing it sets suspendedAt (now when suspended, null otherwise) unless suspendedAt is sent too.",
    },
    exportedAt: {
      type: ["string", "null"],
      description: "Last Anki export (ISO timestamp), or null.",
    },
    suspendedAt: {
      type: ["string", "null"],
      description: "When suspended (ISO timestamp), or null.",
    },
  },
} as const;

/** CRUD routes for rule groups, mounted under `/api/rule-groups`. */
export async function ruleGroupsRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/rule-groups",
    {
      schema: {
        tags: ["rule-groups"],
        summary: "List contrast sets",
        description: "Newest first.",
      },
      config: docs.list,
    },
    async () => listRuleGroups(),
  );

  app.get(
    "/api/rule-groups/:id",
    {
      schema: {
        tags: ["rule-groups"],
        summary: "One contrast set",
        params: idParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const group = await getRuleGroup(idOf(req));
      if (!group) return notFound(reply, "Rule group");
      return group;
    },
  );

  app.post(
    "/api/rule-groups",
    {
      schema: {
        tags: ["rule-groups"],
        summary: "Create a contrast set",
        description:
          "Allowed only once the mistake pattern has hit the recurrence gate (`meetsGate` in GET /api/corrections/log) and has no set yet (409 otherwise: update the existing one, e.g. reactivate it).",
        body: createRuleGroupBody,
      },
      config: docs.create,
    },
    async (req, reply) => {
      try {
        const created = await createRuleGroup(req.body as CreateRuleGroupInput);
        return reply.code(201).send(created);
      } catch (err) {
        if (err instanceof RecurrenceGateError || err instanceof GroupSizeError) {
          return reply.code(400).send({
            message: err.message,
          });
        }
        if (err instanceof DuplicateGroupError)
          return reply.code(409).send({
            message: err.message,
          });
        throw err;
      }
    },
  );

  app.patch(
    "/api/rule-groups/:id",
    {
      schema: {
        tags: ["rule-groups"],
        summary: "Update a contrast set (partial)",
        description:
          "The mistake pattern can't change. `items` and `seedCorrectionIds` are replaced whole; `items` must stay 4–6 pairs.",
        params: idParams,
        body: updateRuleGroupBody,
      },
      config: docs.update,
    },
    async (req, reply) => {
      try {
        const updated = await updateRuleGroup(idOf(req), req.body as UpdateRuleGroupInput);
        if (!updated) return notFound(reply, "Rule group");
        return updated;
      } catch (err) {
        if (err instanceof GroupSizeError)
          return reply.code(400).send({
            message: err.message,
          });
        throw err;
      }
    },
  );

  app.delete(
    "/api/rule-groups/:id",
    {
      schema: {
        tags: ["rule-groups"],
        summary: "Delete a contrast set",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteRuleGroup(idOf(req));
      if (!deleted) return notFound(reply, "Rule group");
      return reply.code(204).send();
    },
  );
}
