import type { FastifyInstance } from "fastify";

import { xpDocs } from "@/routes/schemas/settings-docs";
import { getXpSummary } from "@/services/xp";

const summaryQuery = {
  type: "object",
  additionalProperties: false,
  properties: {
    days: {
      type: "integer",
      minimum: 1,
      maximum: 365,
      default: 7,
      description: "Window for `recent`, in days (1–365).",
    },
    tzOffsetMinutes: {
      type: "integer",
      minimum: -840,
      maximum: 840,
      default: 0,
      description:
        "The caller's `Date.getTimezoneOffset()` (minutes; Japan is -540), so `today` is the local day.",
    },
  },
} as const;

/** Read-only XP rollup derived from the learner's content, mounted under `/api/xp`. */
export async function xpRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/xp/summary",
    {
      schema: {
        tags: ["xp"],
        summary: "XP summary",
        description:
          "Derived on read from everything logged: all-time and per-area totals, a recent window, today, yesterday, 14 days of per-area XP and the daily-goal streak.",
        querystring: summaryQuery,
      },
      config: xpDocs,
    },
    async req => {
      const { days, tzOffsetMinutes } = req.query as { days: number; tzOffsetMinutes: number };
      return getXpSummary(days, tzOffsetMinutes);
    },
  );
}
