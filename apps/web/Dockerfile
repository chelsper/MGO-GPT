# Container image for apps/web (plain Node server; Vercel does not use this).
# Build context is apps/web:  docker build -t mgo-web apps/web
#
# This runs the production build only. The full release gate (workflow tests,
# typecheck) stays in CI via `npm run build`; it is not repeated here.

FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --no-audit --no-fund

FROM deps AS build
COPY . .
ARG GIT_COMMIT_SHA=""
ENV VITE_GIT_COMMIT_SHA=$GIT_COMMIT_SHA \
    BROWSERSLIST_IGNORE_OLD_DATA=1
RUN node node_modules/@react-router/dev/bin.js build

FROM node:24-bookworm-slim AS prod-deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ARG GIT_COMMIT_SHA=""
ENV NODE_ENV=production \
    PORT=3000 \
    VITE_GIT_COMMIT_SHA=$GIT_COMMIT_SHA
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/build ./build
COPY --chown=node:node package.json server.mjs ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server.mjs"]
