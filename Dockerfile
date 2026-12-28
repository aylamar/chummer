# syntax=docker/dockerfile:1
# Chummer Web production image. Build: docker build -t chummer-web .

# The app and its dependencies are plain JavaScript, so one build on the machine's own platform serves
# every platform. Keep RUN out of the runtime stage: it would need emulation for the others.
FROM --platform=$BUILDPLATFORM node:22-alpine AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH TURBO_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo

FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/web/package.json apps/web/
COPY packages/chum5/package.json packages/chum5/
COPY packages/data/package.json packages/data/
COPY packages/engine/package.json packages/engine/
COPY packages/expr/package.json packages/expr/
COPY packages/xml/package.json packages/xml/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile
COPY . .
# Env vars are validated at build time but read at runtime, so placeholders are fine here.
RUN DATABASE_URL=postgres://build/build ORIGIN=http://build BETTER_AUTH_SECRET=build-placeholder \
	pnpm --filter @chummer/web build
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
	pnpm --filter @chummer/web deploy --prod --legacy /out
RUN mkdir /empty

FROM node:22-alpine AS runtime
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0 DATA_DIR=/data BODY_SIZE_LIMIT=100M SHUTDOWN_TIMEOUT=5
WORKDIR /app
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/package.json ./package.json
COPY --from=build /repo/apps/web/build ./build
COPY --from=build /repo/apps/web/drizzle ./drizzle
COPY --from=build /repo/apps/web/scripts ./scripts
COPY --chmod=755 docker/entrypoint.sh /entrypoint.sh
COPY --from=build --chown=node:node /empty /data
USER node
EXPOSE 3000
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
	CMD wget -qO- http://127.0.0.1:3000/healthz || exit 1
ENTRYPOINT ["/entrypoint.sh"]
