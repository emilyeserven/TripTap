import type { CreateTutorInput, UpdateTutorInput } from "@sentence-bank/types";
import type { FastifyInstance } from "fastify";

import { createTutorJsonSchema } from "@sentence-bank/types";

import { idOf, notFound } from "@/routes/handlers";
import { crudDocs, describeProps, entitySchema, rowFields } from "@/routes/schemas/docs";
import { idParams, updateBodyOf } from "@/routes/schemas/params";
import { createTutor, deleteTutor, getTutor, listTutors, updateTutor } from "@/services/tutors";

const createTutorBody = describeProps(createTutorJsonSchema, {
  name: 'Display name, e.g. "Tanaka-sensei".',
  notes: "Free-text notes about the tutor, or null.",
});

const updateTutorBody = updateBodyOf(createTutorBody);

const docs = crudDocs(
  "Tutor",
  entitySchema("A tutor: the person who ran a lesson.", rowFields("Tutor"), createTutorBody),
);

/** CRUD routes for tutors (who ran a lesson), mounted under `/api/tutors`. */
export async function tutorRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/tutors",
    {
      schema: {
        tags: ["tutors"],
        summary: "List tutors",
      },
      config: docs.list,
    },
    async () => listTutors(),
  );

  app.get(
    "/api/tutors/:id",
    {
      schema: {
        tags: ["tutors"],
        summary: "One tutor",
        params: idParams,
      },
      config: docs.get,
    },
    async (req, reply) => {
      const tutor = await getTutor(idOf(req));
      if (!tutor) return notFound(reply, "Tutor");
      return tutor;
    },
  );

  app.post(
    "/api/tutors",
    {
      schema: {
        tags: ["tutors"],
        summary: "Create a tutor",
        body: createTutorBody,
      },
      config: docs.create,
    },
    async (req, reply) => {
      const input = req.body as CreateTutorInput;
      const created = await createTutor(input);
      return reply.code(201).send(created);
    },
  );

  app.patch(
    "/api/tutors/:id",
    {
      schema: {
        tags: ["tutors"],
        summary: "Update a tutor (partial)",
        params: idParams,
        body: updateTutorBody,
      },
      config: docs.update,
    },
    async (req, reply) => {
      const updated = await updateTutor(idOf(req), req.body as UpdateTutorInput);
      if (!updated) return notFound(reply, "Tutor");
      return updated;
    },
  );

  app.delete(
    "/api/tutors/:id",
    {
      schema: {
        tags: ["tutors"],
        summary: "Delete a tutor",
        params: idParams,
      },
      config: docs.remove,
    },
    async (req, reply) => {
      const deleted = await deleteTutor(idOf(req));
      if (!deleted) return notFound(reply, "Tutor");
      return reply.code(204).send();
    },
  );
}
