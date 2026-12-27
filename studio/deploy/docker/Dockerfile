# Atlas Studio container — for a VPS, a NAS, Cloudflare Containers, or Docker Desktop on a Mac.
#   docker build -f deploy/docker/Dockerfile -t atlas-studio .
#   docker run -p 7777:7777 -v atlas-data:/data atlas-studio
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev --no-audit --no-fund && npm install --no-save tsx

FROM node:22-bookworm-slim
# git for imports, python3 for agent code execution, sqlite3 for backups.
RUN apt-get update && apt-get install -y --no-install-recommends git python3 sqlite3 ca-certificates curl \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app /app
# The browser that the app tester uses.
RUN npm run install-browser && rm -rf /var/lib/apt/lists/*
ENV ATLAS_DATA_DIR=/data \
    ATLAS_PORT=7777 \
    ATLAS_HOST=0.0.0.0 \
    NODE_ENV=production
RUN useradd -m atlas && mkdir -p /data && chown -R atlas:atlas /data /app
USER atlas
VOLUME ["/data"]
EXPOSE 7777
HEALTHCHECK --interval=30s --timeout=5s CMD curl -fsS http://127.0.0.1:7777/api/health || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "--import", "tsx", "src/server/index.ts"]
