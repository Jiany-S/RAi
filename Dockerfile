FROM node:24-bookworm-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN npm install --global pnpm@10.32.1
WORKDIR /app

FROM base AS build
COPY package.json pnpm-lock.yaml .npmrc ./
RUN pnpm install --frozen-lockfile
COPY tsconfig*.json ./
COPY src ./src
COPY scripts/build-chatgpt-ui.mjs ./scripts/build-chatgpt-ui.mjs
RUN pnpm build

FROM base AS production-deps
COPY package.json pnpm-lock.yaml .npmrc ./
RUN pnpm install --prod --frozen-lockfile

FROM node:24-bookworm-slim AS runtime-base
ENV NODE_ENV=production
WORKDIR /app
COPY --from=production-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
COPY --chown=node:node src/db/migrations ./src/db/migrations
COPY --chown=node:node evals/fixtures ./evals/fixtures
COPY --chown=node:node plugins ./plugins
COPY --chown=node:node deploy/citation-project-roles.sql ./deploy/citation-project-roles.sql
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=4s --start-period=10s --retries=3 CMD node -e "fetch('http://127.0.0.1:3000/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Explicit historical runtime for the preserved Radar/Inbox/Scout fixtures.
FROM runtime-base AS legacy
CMD ["node", "dist/main.js"]

# The default image starts the citation-project host. Configuration is supplied at runtime.
FROM runtime-base AS runtime
CMD ["node", "dist/citation-projects/main.js"]
