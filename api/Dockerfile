FROM node:20-alpine

# Install docker CLI so api/src/exeSB.js can invoke gcc:latest via host /var/run/docker.sock
RUN apk add --no-cache docker-cli

# Keep /app as project root so relative paths in api/config.js (../frontend, ../data, ../.logs) resolve identically to local dev
WORKDIR /app/api

# Install production dependencies first for better layer caching
COPY api/package*.json ./
RUN npm ci --omit=dev

# Copy API and frontend source
COPY api/ /app/api/
COPY frontend/ /app/frontend/

# Pre-create persistent data, log, and sandbox temp directories
RUN mkdir -p \
    /app/data/submissions \
    /app/data/questions/assets \
    /app/data/materials/files \
    /app/.logs \
    /tmp/acg-sandbox

EXPOSE 3000

CMD ["node", "index.js"]
