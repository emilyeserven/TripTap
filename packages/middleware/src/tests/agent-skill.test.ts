import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { buildApp } from "@/app";

/**
 * Keeps the agent skill's route index (`skills/triptap-api/references/endpoints.md`) in step with
 * the API. The skill is installed by outside agents from this repo, so a route added, removed or
 * renamed here must show up there too, or an agent is told about a call that no longer exists.
 *
 * **When this fails:** regenerate with `pnpm --filter=@sentence-bank/middleware skill:endpoints`
 * and commit the file. If the change adds a workflow an agent should know about, also update
 * `skills/triptap-api/SKILL.md` by hand.
 */

const ENDPOINTS = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "skills",
  "triptap-api",
  "references",
  "endpoints.md",
);

const METHODS = ["get", "post", "put", "patch", "delete"] as const;

interface Operation {
  summary?: string;
  tags?: string[];
}

interface Spec {
  paths: Record<string, Partial<Record<(typeof METHODS)[number], Operation>>>;
  tags?: { name: string; description?: string }[];
}

function renderEndpoints(spec: Spec): string {
  const byTag = new Map<string, string[]>();
  for (const [path, ops] of Object.entries(spec.paths)) {
    for (const method of METHODS) {
      const op = ops[method];
      if (!op) continue;
      const tag = op.tags?.[0] ?? "other";
      const line = `- \`${method.toUpperCase()} ${path}\`${op.summary ? ` — ${op.summary}` : ""}`;
      byTag.set(tag, [...(byTag.get(tag) ?? []), line]);
    }
  }
  const described = new Map((spec.tags ?? []).map(t => [t.name, t.description]));
  const sections = [...byTag.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([tag, lines]) => {
      const description = described.get(tag);
      return [`## ${tag}`, ...(description ? ["", description] : []), "", ...lines].join("\n");
    });
  return [
    "# TripTap API: every route",
    "",
    "Generated from the OpenAPI document by `pnpm --filter=@sentence-bank/middleware skill:endpoints`;" +
      " do not edit by hand.",
    "",
    "This is an index, not the contract. Before calling a route you have not used yet, read its" +
      " `description`, parameters and body schema in the live spec (`GET $TRIPTAP_BASE/docs/json`," +
      ' under `paths["<path>"].<method>`): that is where the write rules and error meanings are.',
    "",
    ...sections.flatMap(section => [section, ""]),
  ].join("\n");
}

test("the agent skill's route index lists every route", async () => {
  const app = await buildApp();
  await app.ready();
  const actual = renderEndpoints(app.swagger() as unknown as Spec);
  await app.close();

  if (process.env.UPDATE_SKILL_ENDPOINTS) {
    writeFileSync(ENDPOINTS, actual);
    return;
  }

  assert.equal(
    readFileSync(ENDPOINTS, "utf8"),
    actual,
    "The API surface changed. Regenerate the skill's route index with " +
      "`pnpm --filter=@sentence-bank/middleware skill:endpoints` and commit it.",
  );
});
