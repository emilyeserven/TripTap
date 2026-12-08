import type {
  CreateDrillReasonCategoryInput,
  UpdateDrillReasonCategoryInput,
} from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { createDrillReasonCategoryJsonSchema } from "@sentence-bank/types";

import { idOf, notFound } from "@/routes/handlers";
import { crudDocs, describeProps, entitySchema, rowFields } from "@/routes/schemas/docs";
import { idParams, updateBodyOf } from "@/routes/schemas/params";
import {
  createDrillReasonCategory,
  deleteDrillReasonCategory,
  getDrillReasonCategory,
  listDrillReasonCategories,
  updateDrillReasonCategory,
} from "@/services/drill-reason-categories";

/** Reasons attached directly to a category, with no subcategory. */

const createCategoryBody = describeProps(createDrillReasonCategoryJsonSchema, {
  name: "Category name. Required.",
  subcategories:
    "`{ id, name, reasons: [{ id, name }] }[]`. Ids are client-generated and must stay stable, since drill mistakes reference them. Replaced whole on PATCH.",
  reasons: "Reasons directly under the category: `{ id, name }[]`. Same id rules.",
});

const updateCategoryBody = updateBodyOf(createCategoryBody);

const docs = crudDocs(
  "Reason category",
  entitySchema(
    "A top-level drill mistake reason category (e.g. Grammar), holding subcategories and reasons. Mistakes reference these by id.",
    rowFields("Reason category"),
    createCategoryBody,
  ),
);

/** CRUD routes for the Drill Buddy reason taxonomy, mounted under `/api/drill-reason-categories`. */
export async function drillReasonCategoryRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/drill-reason-categories",
    {
      schema: {
        tags: ["drill-reason-categories"],
        summary: "List drill mistake reason categories",
        description: "Sorted by name.",
      },
      config: docs.list,
    },
    async () => listDrillReasonCategories(),
  );

  app.get(
    "/api/drill-reason-categories/:id",
    {
      schema: {
        tags: ["drill-reason-categories"],
        summary: "One reason category",
        params: idParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const category = await getDrillReasonCategory(idOf(req));
      if (!category) return notFound(reply, "Reason category");
      return category;
    },
  );

  app.post(
    "/api/drill-reason-categories",
    {
      schema: {
        tags: ["drill-reason-categories"],
        summary: "Create a reason category",
        body: createCategoryBody,
      },
      config: docs.create,
    },
    async (req, reply) => {
      const input = req.body as CreateDrillReasonCategoryInput;
      const created = await createDrillReasonCategory(input);
      return reply.code(201).send(created);
    },
  );

  app.patch(
    "/api/drill-reason-categories/:id",
    {
      schema: {
        tags: ["drill-reason-categories"],
        summary: "Update a reason category (partial)",
        description:
          "Send only the fields to change. `subcategories` and `reasons` are replaced whole, so send every existing entry with its id (a dropped id leaves mistakes pointing at a deleted reason).",
        params: idParams,
        body: updateCategoryBody,
      },
      config: docs.update,
    },
    async (req, reply) => {
      const updated = await updateDrillReasonCategory(
        idOf(req),
        req.body as UpdateDrillReasonCategoryInput,
      );
      if (!updated) return notFound(reply, "Reason category");
      return updated;
    },
  );

  app.delete(
    "/api/drill-reason-categories/:id",
    {
      schema: {
        tags: ["drill-reason-categories"],
        summary: "Delete a reason category",
        description: "Mistakes tagged with it keep the ids and show them as deleted reasons.",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteDrillReasonCategory(idOf(req));
      if (!deleted) return notFound(reply, "Reason category");
      return reply.code(204).send();
    },
  );
}
