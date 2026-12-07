FROM node:22-bookworm-slim AS base

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"

RUN corepack enable

WORKDIR /app

ENV NODE_ENV="production"


# Dependency stage — download keyed on the lockfile alone, install keyed on manifests
FROM base AS deps

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./

RUN --mount=type=cache,id=pnpm,target=/pnpm/store NODE_ENV=development pnpm fetch

COPY packages/types/package.json ./packages/types/
COPY packages/middleware/package.json ./packages/middleware/
COPY packages/client/package.json ./packages/client/
COPY packages/gateway/package.json ./packages/gateway/

RUN --mount=type=cache,id=pnpm,target=/pnpm/store NODE_ENV=development pnpm install --frozen-lockfile --offline

COPY tsconfig.json ./


# Per-package build stages — middleware and client build in parallel
FROM deps AS build-types

COPY packages/types/ ./packages/types/
RUN pnpm --filter @sentence-bank/types build


FROM build-types AS build-middleware

COPY packages/middleware/ ./packages/middleware/
# Transpile-only: CI owns the type gate (.github/workflows/ci.yml), so skip it here for speed.
RUN pnpm --filter @sentence-bank/middleware exec tsc -p tsconfig.build.json --noCheck \
 && pnpm --filter @sentence-bank/middleware exec tsc-alias -p tsconfig.build.json --resolve-full-paths


FROM build-types AS build-client

# Sub-path the app is served under (e.g. "/triptap"); "/" serves it at the root. Vite bakes it into
# every asset and API URL, so it is a build arg — the gateway reads the same value at runtime (below).
ARG BASE_URL=/
ENV BASE_URL=${BASE_URL}

COPY packages/client/ ./packages/client/
RUN pnpm --filter @sentence-bank/client build


# Production stage — fresh install with only production deps (client ships as static files)
FROM base AS prod-deps

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/types/package.json ./packages/types/
COPY packages/middleware/package.json ./packages/middleware/
COPY packages/client/package.json ./packages/client/
COPY packages/gateway/package.json ./packages/gateway/

RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --prod --ignore-scripts --filter '!@sentence-bank/client'


# Final stage
FROM base

WORKDIR /app

# Production node_modules
COPY --from=prod-deps /app /app

# Built artifacts
COPY --from=build-types /app/packages/types/dist/ ./packages/types/dist/
COPY --from=build-types /app/packages/types/src/ ./packages/types/src/
COPY --from=build-middleware /app/packages/middleware/dist/ ./packages/middleware/dist/
COPY --from=build-middleware /app/packages/middleware/drizzle/ ./packages/middleware/drizzle/
COPY --from=build-client /app/packages/client/dist/ ./packages/client/dist/
COPY packages/gateway/server.js packages/gateway/app.js packages/gateway/base-path.js ./packages/gateway/

# Must match the value the client was built with; the gateway strips this prefix from requests.
ARG BASE_URL=/
ENV BASE_URL=${BASE_URL}

WORKDIR /app/packages/gateway

EXPOSE 3000
CMD ["node", "server.js"]
