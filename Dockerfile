FROM node:20-alpine

ENV NODE_ENV=production
WORKDIR /app
RUN apk add --no-cache openssl

COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
RUN npm ci && npm run prisma:generate && npm prune --omit=dev

COPY server ./server
COPY scripts ./scripts
COPY database/schema.postgres.sql ./database/schema.postgres.sql
COPY public/swagger.html ./public/swagger.html
COPY docs/openapi.yaml ./docs/openapi.yaml

EXPOSE 3000
CMD ["npm", "run", "start:container"]
