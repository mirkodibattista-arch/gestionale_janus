FROM node:24.22.3-bookworm-slim AS frontend
WORKDIR /source
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html vite.config.ts tsconfig*.json ./
COPY src ./src
COPY public ./public
COPY supabase/functions/_shared/janusOrientation.ts ./supabase/functions/_shared/janusOrientation.ts
RUN VITE_AUTH_MODE=campus-staging npm run build

FROM node:24.22.3-bookworm-slim
WORKDIR /app
COPY backend/iscrizioni-m1/package.json backend/iscrizioni-m1/package-lock.json ./
RUN npm ci --omit=dev
COPY backend/iscrizioni-m1/cloud-server.mjs backend/iscrizioni-m1/cloud-auth.mjs backend/iscrizioni-m1/cloud-static.mjs backend/iscrizioni-m1/http.mjs backend/iscrizioni-m1/cloud-db-tls.mjs ./
COPY --from=frontend /source/dist /app/site
ENV JANUS_CAMPUS_STATIC_DIR=/app/site
USER node
CMD ["node", "cloud-server.mjs"]
