import type { FastifyInstance } from "fastify";

import { activityDocs } from "@/routes/schemas/settings-docs";
import { getActivity } from "@/services/activity";

const activityQuery = {
  type: "object",
  additionalProperties: false,
  properties: {
    days: {
      type: "integer",
      minimum: 1,
      maximum: 365,
      default: 30,
      description: "How many days back (1–365).",
    },
    tzOffsetMinutes: {
      type: "integer",
      minimum: -840,
      maximum: 840,
      default: 0,
      description:
        "The caller's `Date.getTimezoneOffset()` (minutes; Japan is -540), so days are local.",
    },
  },
} as const;

/** Read-only daily activity feed derived from the learner's content, mounted under `/api/activity`. */
export async function activityRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/activity",
    {
      schema: {
        tags: ["activity"],
        summary: "Daily activity feed",
        description:
          "What earned XP each day, derived on read. Days honour the profile's dayStartHour.",
        querystring: activityQuery,
      },
      config: activityDocs,
    },
    async req => {
      const { days, tzOffsetMinutes } = req.query as { days: number; tzOffsetMinutes: number };
      return getActivity(days, tzOffsetMinutes);
    },
  );
}
