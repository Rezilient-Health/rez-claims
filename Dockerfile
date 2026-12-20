FROM node:24.22.1-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY packages ./packages
COPY apps ./apps
COPY tsconfig*.json README.md ./
COPY docs/workflows ./docs/workflows
COPY docs/GUIDED_ASSISTANCE.md docs/PLAN_MANAGER.md docs/CLAIMS_AUTOMATION.md docs/CONNECTOR_MAP.md ./docs/
ARG VITE_CLAIMS_ASSISTANCE=on
ARG VITE_CLAIMS_AI_LAB=off
RUN npm install --global npm@11.19.0 && npm ci && npm run build

FROM build AS preview
RUN install -d -o node -g node /app/node_modules/.vite-temp
USER node
EXPOSE 4311
CMD ["node", "node_modules/vite/bin/vite.js", "preview", "apps/web", "--host", "0.0.0.0", "--port", "4311", "--strictPort"]

FROM build AS dependencies
RUN npm prune --omit=dev

FROM node:24.22.1-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=dependencies --chown=node:node /app /app
RUN mkdir -p /app/.local/exchange /app/.local/review && chown -R node:node /app/.local
USER node
EXPOSE 4310
CMD ["node", "apps/api/dist/server.js"]
