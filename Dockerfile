FROM node:24-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive
WORKDIR /app

# System dependencies + Bun + default execution engines (Python, Git, FFmpeg, Blender, etc.)
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl ca-certificates unzip zip xz-utils git python3 python3-pip python3-venv ffmpeg default-jdk-headless blender \
    libegl1 libgl1 libglvnd0 libxi6 libxrender1 libxxf86vm1 libxfixes3 \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g pnpm@11 \
    && curl -fsSL https://bun.sh/install | bash

ENV PATH="/root/.bun/bin:/data/engines:${PATH}"

# Install bridge dependencies
COPY bridge/package*.json ./bridge/
RUN cd bridge && npm install --omit=dev

# Build ieCodez-frontend
COPY ieCodez-frontend/package*.json ./ieCodez-frontend/
RUN cd ieCodez-frontend && npm ci
COPY ieCodez-frontend ./ieCodez-frontend
RUN cd ieCodez-frontend && npm run build

# Copy ieCodez CLI/gRPC runtime and install Bun deps
COPY ieCodez ./ieCodez
RUN cd ieCodez && bun install

# Copy bridge server
COPY bridge ./bridge
RUN chmod +x bridge/bin/ie-image bridge/bin/ie-image.mjs bridge/bin/ie-video bridge/bin/ie-video.mjs

# Persistent storage directory (mounted as Render Disk at /data)
RUN mkdir -p /data/engines

ENV PORT=3001
ENV BRIDGE_HOST=0.0.0.0
ENV ENGINES_DIR=/data/engines
ENV DB_PATH=/data/iecodez-db.json

EXPOSE 3001

CMD ["node", "bridge/server.js"]
