# FARSHORE ARCADE by default: the eight trials for guests, with no accounts, story campaign or open
# world (server/lib/deployment.ts; docs/DEPLOY-DOCKER.md). Build another edition with
# --build-arg FARSHORE_DEPLOYMENT_MODE=online (adds the campaign, the open world and accounts).
FROM node:22-bookworm-slim AS build
WORKDIR /app
ARG FARSHORE_DEPLOYMENT_MODE=arcade
# The install skips the test database mongodb-memory-server would download: no edition runs it in this image.
ENV NEXT_TELEMETRY_DISABLED=1 MONGOMS_DISABLE_POSTINSTALL=1 FARSHORE_DEPLOYMENT_MODE=$FARSHORE_DEPLOYMENT_MODE
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build
# FARSHORE ARCADE never loads the open world's island or its townsfolk: only the rigged characters of the
# cave and Lotus trials and the crossing films stay (src/engine/animation/assets.ts, scripts/cast;
# tests/deployment.test.mjs and tests/cast.test.mjs check this list).
RUN if [ "$FARSHORE_DEPLOYMENT_MODE" = "arcade" ]; then \
      cd public/assets && rm -rf world \
      && find characters animations -type f -name '*.glb' ! -path 'characters/cast/*' \
        ! -name odysseus.glb ! -name odysseus-lod1.glb ! -name kael-crossing.glb ! -name sailor.glb ! -name sailor-lod1.glb ! -name warden-lod1.glb ! -name farshore-motion.glb \
        -delete; \
    fi

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ARG FARSHORE_DEPLOYMENT_MODE=arcade
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000 FARSHORE_DEPLOYMENT_MODE=$FARSHORE_DEPLOYMENT_MODE
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "server.js"]
