import type { FastifyInstance } from "fastify";
import type {
  CreateThemeInput,
  UpdateThemeInput,
} from "@sentence-bank/types";
import { createThemeJsonSchema } from "@sentence-bank/types";
import { idOf, notFound } from "@/routes/handlers";
import { idParams, updateBodyOf } from "@/routes/schemas/params";
import {
  createTheme,
  deleteTheme,
  getTheme,
  listThemes,
  updateTheme,
} from "@/services/themes";

const createThemeBody = createThemeJsonSchema;

const updateThemeBody = updateBodyOf(createThemeBody);

/** CRUD routes for the theme taxonomy, mounted under `/api/themes`. */
export async function themeRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/themes", {
    schema: {
      tags: ["themes"],
    },
  }, async () => listThemes());

  app.get("/api/themes/:id", {
    schema: {
      tags: ["themes"],
      params: idParams,
    },
  }, async (req, reply) => {
    const theme = await getTheme(idOf(req));
    if (!theme) return notFound(reply, "Theme");
    return theme;
  });

  app.post("/api/themes", {
    schema: {
      tags: ["themes"],
      body: createThemeBody,
    },
  }, async (req, reply) => {
    const input = req.body as CreateThemeInput;
    const created = await createTheme(input);
    return reply.code(201).send(created);
  });

  app.patch("/api/themes/:id", {
    schema: {
      tags: ["themes"],
      params: idParams,
      body: updateThemeBody,
    },
  }, async (req, reply) => {
    const updated = await updateTheme(idOf(req), req.body as UpdateThemeInput);
    if (!updated) return notFound(reply, "Theme");
    return updated;
  });

  app.delete("/api/themes/:id", {
    schema: {
      tags: ["themes"],
      params: idParams,
    },
  }, async (req, reply) => {
    const deleted = await deleteTheme(idOf(req));
    if (!deleted) return notFound(reply, "Theme");
    return reply.code(204).send();
  });
}
