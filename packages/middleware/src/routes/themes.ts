import type { CreateThemeInput, UpdateThemeInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { createThemeJsonSchema } from "@sentence-bank/types";

import { idOf, notFound } from "@/routes/handlers";
import { crudDocs, describeProps, entitySchema, rowFields } from "@/routes/schemas/docs";
import { idParams, updateBodyOf } from "@/routes/schemas/params";
import { createTheme, deleteTheme, getTheme, listThemes, updateTheme } from "@/services/themes";

const createThemeBody = describeProps(createThemeJsonSchema, {
  name: "Theme name, e.g. `travel`. Required.",
});

const updateThemeBody = updateBodyOf(createThemeBody);

const docs = crudDocs(
  "Theme",
  entitySchema(
    "A theme: TripTap's own tag for what an item is about (travel, work, food…).",
    rowFields("Theme"),
    createThemeBody,
  ),
);

/** CRUD routes for the theme taxonomy, mounted under `/api/themes`. */
export async function themeRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/themes",
    {
      schema: {
        tags: ["themes"],
        summary: "List themes",
      },
      config: docs.list,
    },
    async () => listThemes(),
  );

  app.get(
    "/api/themes/:id",
    {
      schema: {
        tags: ["themes"],
        summary: "One theme",
        params: idParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const theme = await getTheme(idOf(req));
      if (!theme) return notFound(reply, "Theme");
      return theme;
    },
  );

  app.post(
    "/api/themes",
    {
      schema: {
        tags: ["themes"],
        summary: "Create a theme",
        body: createThemeBody,
      },
      config: docs.create,
    },
    async (req, reply) => {
      const input = req.body as CreateThemeInput;
      const created = await createTheme(input);
      return reply.code(201).send(created);
    },
  );

  app.patch(
    "/api/themes/:id",
    {
      schema: {
        tags: ["themes"],
        summary: "Update a theme (partial)",
        params: idParams,
        body: updateThemeBody,
      },
      config: docs.update,
    },
    async (req, reply) => {
      const updated = await updateTheme(idOf(req), req.body as UpdateThemeInput);
      if (!updated) return notFound(reply, "Theme");
      return updated;
    },
  );

  app.delete(
    "/api/themes/:id",
    {
      schema: {
        tags: ["themes"],
        summary: "Delete a theme",
        description:
          "Rows that referenced it keep the id, which then stops rendering (no cascade).",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteTheme(idOf(req));
      if (!deleted) return notFound(reply, "Theme");
      return reply.code(204).send();
    },
  );
}
