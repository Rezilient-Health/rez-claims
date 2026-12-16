FROM node:24.22.1-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY packages ./packages
COPY apps ./apps
COPY tsconfig*.json ./
RUN npm install --global npm@11.19.0 && npm ci && npm run build && npm prune --omit=dev

FROM node:24.22.1-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=node:node /app /app
RUN mkdir -p /app/.local/exchange && chown -R node:node /app/.local
USER node
EXPOSE 4310
CMD ["node", "apps/api/dist/server.js"]
