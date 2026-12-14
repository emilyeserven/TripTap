import type { UpsertRuleTagInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { notFound } from "@/routes/handlers";
import {
  getRuleTagDocs,
  listRuleTagsDocs,
  upsertRuleTagDocs,
} from "@/routes/schemas/correction-docs";
import { getRuleTag, listRuleTags, upsertRuleTag } from "@/services/rule-tags";

const ruleTagParams = {
  type: "object",
  required: ["key"],
  properties: {
    key: {
      type: "string",
      minLength: 1,
      description: "The mistake pattern's key.",
    },
  },
} as const;

const upsertRuleTagBody = {
  type: "object",
  required: ["key"],
  additionalProperties: false,
  properties: {
    key: {
      type: "string",
      minLength: 1,
      description: "The pattern's key: creates it if new, updates it otherwise.",
    },
    label: {
      type: "string",
      description:
        "Display label. Omitting it (or sending blank) sets the label to the key, even on an existing pattern.",
    },
    grammarTagId: {
      type: ["string", "null"],
      description: "Link to a Grammar-channel tag; null unlinks. Omit to leave unchanged.",
    },
    grammarTagName: {
      type: ["string", "null"],
      description: "That tag's name. Omit to leave unchanged.",
    },
  },
} as const;

/** CRUD-lite routes for the global rule-tag taxonomy, mounted under `/api/rule-tags`. */
export async function ruleTagsRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/rule-tags",
    {
      schema: {
        tags: ["rule-tags"],
        summary: "List mistake patterns",
        description: "Sorted by label.",
      },
      config: listRuleTagsDocs,
    },
    async () => listRuleTags(),
  );

  app.get(
    "/api/rule-tags/:key",
    {
      schema: {
        tags: ["rule-tags"],
        summary: "One mistake pattern",
        params: ruleTagParams,
      },
      config: getRuleTagDocs,
    },
    async (req, reply) => {
      const { key } = req.params as { key: string };
      const tag = await getRuleTag(key);
      if (!tag) return notFound(reply, "Rule tag");
      return tag;
    },
  );

  app.put(
    "/api/rule-tags",
    {
      schema: {
        tags: ["rule-tags"],
        summary: "Create or update a mistake pattern",
        description:
          "Upsert by `key`. Triage (POST /api/corrections/{id}/triage) does this for you.",
        body: upsertRuleTagBody,
      },
      config: upsertRuleTagDocs,
    },
    async req => upsertRuleTag(req.body as UpsertRuleTagInput),
  );
}
