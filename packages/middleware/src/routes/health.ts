import type { FastifyInstance } from "fastify";

import { healthDocs } from "@/routes/schemas/settings-docs";

/** Liveness probe used by the gateway and container orchestrators. */
export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/healthz",
    {
      schema: {
        tags: ["health"],
        summary: "Health check",
        description: "Liveness probe. Does not touch the database.",
      },
      config: healthDocs,
    },
    async () => ({
      status: "ok",
    }),
  );
}
