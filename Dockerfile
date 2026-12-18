FROM node:24-slim AS build
WORKDIR /usr/src/app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches patches/
COPY server/package.json server/
COPY web/package.json web/
COPY rm-guide/package.json rm-guide/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm -C server exec varlock codegen
RUN pnpm -r build

FROM node:24-slim AS production
RUN apt-get update && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /usr/src/app

RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches patches/
COPY server/package.json server/
COPY web/package.json web/
COPY rm-guide/package.json rm-guide/
RUN pnpm install --prod --frozen-lockfile --filter server

COPY --from=build /usr/src/app/server/dist ./server/dist
COPY --from=build /usr/src/app/server/drizzle ./server/drizzle
COPY --from=build /usr/src/app/server/.env.schema ./server/.env.schema
COPY --from=build /usr/src/app/server/templates ./server/templates
COPY --from=build /usr/src/app/web/dist ./web/dist
COPY --from=build /usr/src/app/rm-guide/dist/remoteEntry.js /usr/src/app/rm-guide/dist/battlelog.svg ./web/dist/ui/bl/
COPY --from=build /usr/src/app/rm-guide/dist/assets ./web/dist/ui/bl/assets

RUN mkdir -p server/uploads && chown -R node:node /usr/src/app

# Drives the env schema's forEnv() defaults: mTLS user enforcement on, Swagger off.
ENV NODE_ENV=production

USER node

WORKDIR /usr/src/app/server

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS http://localhost:3000/healthz || exit 1

CMD ["node", "--import", "./dist/instrumentation.js", "dist/index.js"]
