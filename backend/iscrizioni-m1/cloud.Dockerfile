FROM node:24.22.3-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY cloud-server.mjs cloud-auth.mjs cloud-static.mjs cloud-db-tls.mjs http.mjs ./
USER node
CMD ["node", "cloud-server.mjs"]
