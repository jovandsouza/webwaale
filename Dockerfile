# syntax=docker/dockerfile:1
# ------------------------------------------------------------------
# WebWaale — single-process production image.
#
# Serves the built React client AND the Express API from one Node
# process (the app's own production mode). The SQLite database and
# client-uploaded assets live on a persistent volume mounted at /data
# — create that volume in your hosting dashboard (e.g. Zeabur).
#
# Required env vars at runtime (see .env.production.example):
#   NODE_ENV=production          (forces strong ADMIN_PASSWORD/AUTH_SECRET)
#   ADMIN_PASSWORD=<strong>      (refuses to boot with the dev default)
#   AUTH_SECRET=<long random>    (refuses to boot with the dev default)
#   PUBLIC_URL=https://<your-url>  (used for onboarding links + emails)
# Optional: SMTP_* (email), ONBOARDING_NOTIFY_EMAIL, ONBOARDING_TOKEN_TTL_DAYS
# ------------------------------------------------------------------

# ---------- Build stage: compile server + client ---------------------------
FROM node:24-alpine AS build
WORKDIR /app

# Install all workspace dependencies (package-lock.json is committed).
COPY package.json package-lock.json ./
COPY server/package.json ./server/
COPY client/package.json ./client/
RUN npm ci

# Build both workspaces (server tsc → dist, client vite → dist).
COPY server ./server
COPY client ./client
COPY scripts ./scripts
RUN npm run build

# ---------- Runtime stage: minimal image with built artifacts --------------
FROM node:24-alpine
ENV NODE_ENV=production
ENV DB_PATH=/data/webwaale.db
ENV UPLOADS_DIR=/data/uploads
WORKDIR /app

COPY --from=build /app/package.json ./
COPY --from=build /app/server/package.json ./server/
COPY --from=build /app/client/package.json ./client/
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/client/dist ./client/dist

# SQLite database + uploaded assets persist here (mount a volume).
VOLUME /data

EXPOSE 4000

# The app listens on $PORT when the platform sets it, else 4000.
CMD ["node", "server/dist/index.js"]
