FROM node:22-alpine AS deps
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev

FROM node:22-alpine
ENV NODE_ENV=production PORT=3000
WORKDIR /app
COPY --from=deps /app/server/node_modules ./server/node_modules
COPY server/package.json server/server.js server/market.js ./server/
COPY web ./web
USER node
EXPOSE 3000
CMD ["node", "server/server.js"]
