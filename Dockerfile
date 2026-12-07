# syntax=docker/dockerfile:1.7
# DasoFlow — image de production (Next.js standalone + scripts de migration/seed).

FROM node:22-alpine AS base
RUN corepack enable && apk add --no-cache libc6-compat
WORKDIR /repo

FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/web/package.json apps/web/package.json
COPY packages/engine/package.json packages/engine/package.json
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @dasoflow/engine test \
 && pnpm --filter @dasoflow/web test \
 && pnpm --filter @dasoflow/web build

FROM node:22-alpine AS runner
RUN apk add --no-cache postgresql-client tini && addgroup -S dasoflow && adduser -S dasoflow -G dasoflow
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 UPLOAD_DIR=/data/uploads BACKUP_DIR=/data/backups
COPY --from=build --chown=dasoflow:dasoflow /repo/apps/web/.next/standalone ./
COPY --from=build --chown=dasoflow:dasoflow /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=dasoflow:dasoflow /repo/apps/web/public ./apps/web/public
COPY --from=build --chown=dasoflow:dasoflow /repo/apps/web/dist ./apps/web/dist
COPY --from=build --chown=dasoflow:dasoflow /repo/apps/web/drizzle ./apps/web/drizzle
COPY --chown=dasoflow:dasoflow docker/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh && mkdir -p /data/uploads /data/backups && chown -R dasoflow:dasoflow /data
USER dasoflow
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
ENTRYPOINT ["/sbin/tini", "--", "/entrypoint.sh"]
CMD ["node", "apps/web/server.js"]
