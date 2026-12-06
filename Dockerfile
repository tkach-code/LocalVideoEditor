FROM node:22-alpine AS base
WORKDIR /app
ENV HOST=0.0.0.0 PORT=3002
EXPOSE 3002
CMD ["node", "serve.mjs"]

FROM base AS development
RUN chown node:node /app
USER node
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci
COPY --chown=node:node tsconfig.json serve.mjs index.html style.css preview-worker.js ./
COPY --chown=node:node src/ ./src/
RUN npm run build

FROM base AS production
ENV NODE_ENV=production
COPY --from=development /app/dist/ ./dist/
COPY serve.mjs index.html style.css preview-worker.js ./
USER node
