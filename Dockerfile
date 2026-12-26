# syntax=docker/dockerfile:1
FROM node:26.15.1-bookworm-slim AS base
WORKDIR /app
ENV CI=1 EXPO_NO_TELEMETRY=1 PNPM_HOME=/pnpm
RUN npm install --global pnpm@12.31.0 && npm cache clean --force
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

# Everything needed to build and to develop.
FROM base AS deps
RUN --mount=type=cache,id=wims-pnpm,target=/pnpm/store pnpm install --frozen-lockfile --store-dir /pnpm/store --filter wims --filter @wims/server... --filter @wims/web...

FROM deps AS dev
# A font for the labels on the drawn sample photos.
RUN apt-get update && apt-get install -y --no-install-recommends fontconfig-config fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY apps/server apps/server
COPY apps/web apps/web
RUN mkdir -p /data apps/web/node_modules/.vite && chown node:node /data /app /app/apps/web apps/web/node_modules/.vite
USER node

FROM deps AS build
COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY apps/server apps/server
COPY apps/web apps/web
RUN cd apps/server && node build.mjs && cd ../web && npx vite build

FROM base AS prod-deps
RUN --mount=type=cache,id=wims-pnpm,target=/pnpm/store pnpm install --prod --frozen-lockfile --store-dir /pnpm/store --filter @wims/server...

# The image people run: one process with the API, the web app and the background jobs.
FROM node:26.15.1-bookworm-slim AS server
WORKDIR /app
ENV NODE_ENV=production WIMS_DATA_DIR=/data WIMS_WEB_DIR=/app/web WIMS_PORT=7430 BETTER_AUTH_TELEMETRY=0
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/apps/server/dist ./dist
COPY --from=build /app/apps/web/dist ./web
COPY apps/server/package.json LICENSE ./
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 7430
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --start-interval=1s CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.WIMS_PORT+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/main.js"]

# Everything, with browsers, for tests.
FROM base AS test
COPY apps/mobile/package.json apps/mobile/
COPY e2e/package.json e2e/
RUN --mount=type=cache,id=wims-pnpm,target=/pnpm/store pnpm install --frozen-lockfile --store-dir /pnpm/store
RUN npx playwright install --with-deps chromium webkit && rm -rf /var/lib/apt/lists/*
RUN apt-get update && apt-get install -y --no-install-recommends git && rm -rf /var/lib/apt/lists/*
COPY . .
# The phone app as a web page, for the browser tests.
RUN node scripts/phone-web.mjs
CMD ["pnpm", "test"]
