# NOVARA — self-hosted production image (multi-stage).
#
# Runtime decision (Node, not Bun) — documented, measured:
#   · src/ contains ZERO `bun:*` imports and ZERO `Bun.*` API usage (verified
#     by grep across the codebase), so nothing in the app needs the Bun
#     runtime. Next.js's standalone `server.js` officially targets Node:
#     `CMD node server.js` is the supported invocation (package.json's
#     `bun .next/standalone/server.js` is the sandbox's runner choice and is
#     behaviorally equivalent).
#   · The Prisma query engine traced into the standalone bundle is
#     `libquery_engine-debian-openssl-3.0.x.so.node` — so the runner base MUST
#     be Debian (glibc) with OpenSSL 3.0. `node:22-bookworm-slim` matches.
#   · Bun is still used in the first two stages because the lockfile is
#     bun.lock and the build script is a bun-script (`bun run build`).
#
# Build context requirements: .dockerignore must exclude .env, db/, and
# node_modules — no secrets and no live database may enter the build context
# or the image (same rule as DEPLOY.md §6 for distributable archives).

# ── Stage 1: deps — install + prisma generate ────────────────────────────────
FROM oven/bun:1.3-debian AS deps
WORKDIR /app

# Lockfile-driven install. The Prisma schema is present so a trusted-dep
# postinstall (if any) and the explicit `prisma generate` below both work.
COPY package.json bun.lock ./
COPY prisma ./prisma

RUN bun install --frozen-lockfile
# Generate the Prisma client explicitly — never rely on lifecycle hooks.
# This produces node_modules/.prisma/client (+ the debian engine .so) which
# Next's standalone output tracing then carries into the final image.
RUN bunx prisma generate

# ── Stage 2: build — next build (standalone output) ──────────────────────────
FROM oven/bun:1.3-debian AS build
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    # The `next build` memory spike is real (measured in the sandbox);
    # 1536 MB keeps small VPS builds from being OOM-killed.
    NODE_OPTIONS=--max-old-space-size=1536

COPY . .
COPY --from=deps /app/node_modules ./node_modules

# The repo's build script compiles AND assembles the standalone tree
# (copies .next/static + public into .next/standalone, per package.json).
RUN bun run build

# Fail the image build early if the standalone artifacts are incomplete —
# the classic "BUILD_ID missing / blank page" failures surface here, not at
# 2am on the server.
RUN test -f .next/standalone/server.js \
 && test -f .next/standalone/.next/BUILD_ID \
 && test -d .next/standalone/.next/static \
 && test -d .next/standalone/public \
 && test -d .next/standalone/node_modules/.prisma/client

# ── Stage 3: runner — minimal Node runtime ───────────────────────────────────
FROM node:22-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    # Next's standalone server.js listens on process.env.HOSTNAME (default
    # 0.0.0.0) — pinned explicitly so the container is always reachable.
    HOSTNAME=0.0.0.0

# The standalone tree is self-contained: server.js, .next (incl. static +
# BUILD_ID), public/, and the traced node_modules (Prisma engine + sharp
# binaries included). Runtime env/config comes ONLY from the environment.
COPY --from=build /app/.next/standalone ./

# The single persistent root: SQLite db, uploads (db/uploads), artwork cache
# (db/artwork-cache), provider quota ledger (db/provider-quotas.json).
# Mount a volume HERE (see docker-compose.yml). Everything else in /app is
# immutable image content.
RUN mkdir -p /app/db && chown -R node:node /app/db

# Run as the non-root `node` user shipped with the base image.
USER node

EXPOSE 3000

# Liveness: the app root must answer. Uses Node's built-in fetch — no curl
# needed in the slim image. (`/api` is the JSON health probe alternative.)
HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Secrets are NOT baked in: pass them at runtime (docker-compose `env_file`,
# `--env-file`, or your orchestrator). See .env.production.example.
CMD ["node", "server.js"]
