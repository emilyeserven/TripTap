# TripTap

Self-deploy **Japanese language-learning workspace**. What began as a personal bank of example
sentences now spans ~25 feature areas — lessons and AI-generated lessons, answer/question sheets,
drill/listening/reading/shadowing sessions, free writing with corrections, tutors, sources,
vocab/grammar/culture, OCR capture, and Anki/Renshuu export.

TripTap is a full-stack TypeScript pnpm monorepo: a React client, a Fastify API, a shared types
package, and a production gateway that ties them together behind a single port. It mirrors the
tooling and architecture of [course-tracker](https://github.com/emilyeserven/course-tracker).

> **Naming:** the product is **TripTap**, but the internal package scope and API title still use the
> older name **`sentence-bank`** (`@sentence-bank/*`). They refer to the same project.

## Architecture

| Package | Scope | Description |
|---|---|---|
| `packages/types` | `@sentence-bank/types` | Shared TypeScript types (the API ↔ client contract). |
| `packages/middleware` | `@sentence-bank/middleware` | Fastify 5 API with Drizzle ORM + PostgreSQL, Swagger UI at `/docs`. |
| `packages/client` | `@sentence-bank/client` | React 19 + Vite + TanStack Router/Query/Form + Tailwind 4. |
| `packages/gateway` | `@sentence-bank/gateway` | Fastify reverse proxy and production entrypoint. |

**Build order:** types → middleware → client (the gateway has no build step).

**Tech stack:** Node 22, pnpm 10, TypeScript 5.9 (strict, ES2022). Quality gates via
[oxlint](https://oxc.rs/docs/guide/usage/linter) and [oxfmt](https://oxc.rs/docs/guide/usage/formatter),
Husky + lint-staged + commitlint (Conventional Commits), and
[Fallow](https://github.com/fallow-rs/fallow) for dead-code / duplication / complexity audits.

## Local development

Prerequisites: Node 22, pnpm 10 (`corepack enable`), and Docker.

```bash
pnpm install                              # install all workspace dependencies
cp packages/middleware/.env.example packages/middleware/.env
pnpm dev                                  # starts Postgres, applies migrations, runs all packages
```

`pnpm dev` brings up the database via Docker Compose, applies the committed migrations, then runs the
types watcher, the API (http://localhost:3001, docs at `/docs`), and the client
(http://localhost:5173) concurrently. The API auto-seeds a sample sentence on first run.

After changing `packages/middleware/src/db/schema.ts`, run `pnpm db:generate` to emit a new versioned
migration under `packages/middleware/drizzle/` and commit it — migrations are applied automatically on
the next `pnpm dev` / deploy.

### Useful commands

```bash
pnpm build            # build types → middleware → client
pnpm test             # run all package tests
pnpm typecheck        # strict type checking across packages
pnpm lint / lint:fix  # oxlint (run from the repo root)
pnpm format           # oxfmt: format in place (format:check only reports)
pnpm verify:changed   # lint + format check + typecheck + test only the changed packages
pnpm fallow           # dead-code / duplication / complexity audit
pnpm studio           # Drizzle Studio (database GUI)
pnpm db:generate      # generate a versioned SQL migration from the schema (commit the result)
pnpm db:migrate       # apply committed migrations to the local database
```

To reset the database: `docker compose down -v && docker compose up --wait db && pnpm db:migrate`.

## OCR capture (optional)

The **Capture** page (`/sentences/capture`) extracts Japanese/English text from a photo or upload.
Before extracting, you can **crop** to just the text region (improves accuracy and shrinks the upload),
and the middleware **auto-downscales** oversized images to fit each backend's size limit — so a
multi-megabyte phone photo won't fail OCR.space's 1 MB free-tier cap with HTTP 413.
The middleware supports several interchangeable OCR **backends** and tries them in order, falling back
automatically when one is unreachable. Configure any subset; the feature is disabled (the endpoint
returns 503) only when **none** are configured.

| Backend | Config | Notes |
|---|---|---|
| **Self-hosted** (default first) | `OCR_SERVICE_URL` | The `ocr-service/` app (PaddleOCR + manga-ocr) on a memory-rich LAN machine. Best quality, no per-request cost. See [`ocr-service/README.md`](ocr-service/README.md) for setup. |
| **OCR.space** (cloud) | **Settings page** or `OCR_SPACE_API_KEY` | [Free tier](https://ocr.space/ocrapi): 25k requests/month, no card. Optional `OCR_SPACE_ENGINE` (default `2`), `OCR_SPACE_LANGUAGE` (default `jpn`). |
| **Google Cloud Vision** (cloud) | **Settings page** or `GOOGLE_VISION_API_KEY` | Best CJK accuracy; 1k requests/month free, then paid. A Cloud API key with the Vision API enabled. |

The two cloud API keys can be entered on the in-app **Settings** page — they're stored in the database
(and take precedence over the corresponding env vars, which remain available for headless deploys). The
GET endpoint only ever returns a masked hint, never the raw key.

The default fallback order is self-hosted → OCR.space → Google Vision. Override which backends are used
and in what order with `OCR_PROVIDERS` (comma-separated ids: `self-hosted`, `ocr-space`, `google-vision`),
e.g. `OCR_PROVIDERS=ocr-space` to force the cloud provider only. See
[`packages/middleware/.env.example`](packages/middleware/.env.example) for all variables.

## Deploy to Coolify

sentence-bank is built to self-deploy. In production a single Docker image (the repo-root `Dockerfile`)
runs the **gateway** on port **3000**: it serves the client's static build, proxies `/api/*` to the
middleware (spawned as a child process), and on boot applies the committed database migrations
against `DATABASE_URL` — waiting for the database with backoff and aborting (so the container
restarts) if a migration fails. The only configuration it needs is `DATABASE_URL` (plus `BASE_URL`
to serve under a sub-path; see [Serving under a sub-path](#serving-under-a-sub-path-base_url)).

1. **Provision PostgreSQL.** In your Coolify project, add a PostgreSQL database (or use any external
   Postgres) and copy its connection string.
2. **Create the application.** New Resource → Application → connect this Git repository and branch →
   set the **Build Pack** to **Dockerfile** (Coolify uses the repo-root `Dockerfile`; no extra build
   configuration is required).
3. **Networking.** Expose container port **3000** and set the health check path to **`/healthz`**.
4. **Environment.** Add a single variable:

   ```
   DATABASE_URL=postgresql://<user>:<password>@<host>:5432/<database>
   ```

   (Coolify can inject the URL of a managed database for you.) The `POSTGRES_*` variables in
   `docker-compose.yml` are only for the local database and are **not** needed in Coolify.
5. **Deploy.** Coolify builds the multi-stage image and starts the gateway. Migrations are applied
   automatically on boot. Visit the app URL and check `GET /healthz` returns `{"status":"ok"}`.

### How it works in production

The gateway (`packages/gateway/server.js`) applies the committed migrations on boot (aborting if they
fail, so the container restarts and retries), then spawns the middleware, restarts it with exponential
backoff if it crashes, waits for its `/healthz` probe, and serves `packages/client/dist` with an
SPA fallback. Everything runs in one container.

**Smoke-test the production image locally:**

```bash
docker compose up --build      # gateway on http://localhost:3000, Postgres alongside
```

#### Deploying with the Docker Compose build pack

If you deploy this `docker-compose.yml` directly (instead of the Dockerfile build pack above),
the `db` service publishes Postgres on the host. On a shared Coolify host where another stack
already binds host port `5432` (e.g. [course-tracker](https://github.com/emilyeserven/course-tracker)),
this fails with `Bind for 0.0.0.0:5432 failed: port is already allocated`. Set a free host port
for this stack — the gateway still reaches Postgres internally at `db:5432`, so only the host-side
mapping changes:

```
POSTGRES_HOST_PORT=5433
GATEWAY_HOST_PORT=3000
```

### Serving under a sub-path (`BASE_URL`)

To serve TripTap under a path on a shared host, e.g. `https://eserve-raspi.seahorse-butterfly.ts.net/triptap/`
behind a reverse proxy (Traefik) that forwards `/triptap/*` to the container **without stripping the
prefix**, set `BASE_URL`. It does two jobs, so it must reach both:

- **Build arg** — Vite bakes it into every asset, icon, manifest and API URL in the client.
- **Runtime env var** — the gateway strips the prefix from incoming requests, then routes exactly as at
  the root (`/api`, `/docs`, `/healthz`, static files, SPA fallback). Requests *without* the prefix
  keep working, so direct access on the container port and existing API clients are unaffected.

Leading/trailing slashes don't matter (`triptap`, `/triptap`, `/triptap/` are the same). Unset or `/`
serves at the root exactly as before.

**In Coolify:**

1. Open the application → **Environment Variables** and add `BASE_URL=/triptap`. Tick **Build
   Variable** (Dockerfile build pack) so it is passed as a build arg *and* kept as a runtime variable.
   With the Docker Compose build pack, the same variable is interpolated into `docker-compose.yml`,
   which already passes it as both `build.args` and `environment`.
2. **Redeploy** (a rebuild, not just a restart): the client must be rebuilt for a new value to take
   effect. Changing `BASE_URL` without rebuilding leaves the client pointing at the old path.
3. Health check: `/healthz` keeps working unprefixed; `/triptap/healthz` works too.
4. If an LLM client uses the study API, set **Settings → Study → public base URL** to the full
   prefixed address (`https://…/triptap`). Left unset, links fall back to the proxy's forwarded host
   plus the prefix the gateway stripped.

Swagger is then at `/triptap/docs/`, and its "Try it out" calls `/triptap/api/...`.

**Check a sub-path build locally:**

```bash
BASE_URL=/triptap docker compose up --build
curl -i http://localhost:3000/triptap                  # 301 → /triptap/
curl -s http://localhost:3000/triptap/ | grep assets   # every URL starts with /triptap/
curl -s http://localhost:3000/triptap/healthz          # {"status":"ok"}
curl -s http://localhost:3000/triptap/api/tutors       # same JSON as /api/tutors
curl -i http://localhost:3000/triptap/api/nope         # 404 JSON, not index.html
```

## Agent skill (calling the API from an LLM agent)

[`skills/triptap-api`](skills/triptap-api/SKILL.md) is an [Agent Skill](https://agentskills.io) that
teaches an LLM agent how to use TripTap's API: connecting, the ground rules, and the main workflows
(planning the study day, exercises, reading progress, i+1 discovery and feedback, grammar, goals, the
Renshuu vocab queue). Install it into another agent with the
[skills CLI](https://github.com/vercel-labs/skills):

```
npx skills add emilyeserven/TripTap --skill triptap-api
```

or copy the `skills/triptap-api` folder into the agent's skills directory (e.g. `~/.claude/skills/`).
The agent then needs `TRIPTAP_BASE` set to the deployed base URL (e.g. `http://<host>:3000`) and access to
the Tailnet. `references/endpoints.md` is generated from the OpenAPI document; a middleware test fails when
it drifts, and `pnpm --filter=@sentence-bank/middleware skill:endpoints` regenerates it.

## Releases

Versioning and `CHANGELOG.md` are automated by
[release-please](https://github.com/googleapis/release-please) from Conventional Commit messages.
Use `type(scope): description` (e.g. `feat: add sentence tagging`).
