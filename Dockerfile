FROM node:24-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive
WORKDIR /app

# System dependencies + Bun + default execution engines (Python, Git, FFmpeg, Blender, etc.)
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl ca-certificates unzip zip xz-utils git python3 python3-pip python3-venv ffmpeg default-jdk-headless blender godot3 \
    libegl1 libgl1 libglvnd0 libxi6 libxrender1 libxxf86vm1 libxfixes3 \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g pnpm@11 \
    && curl -fsSL https://bun.sh/install | bash \
    && mkdir -p /opt/jdk21 && curl -fsSL -L "https://api.adoptium.net/v3/binary/latest/21/ga/linux/x64/jdk/hotspot/normal/eclipse" -o /tmp/jdk21.tar.gz \
    && tar -xzf /tmp/jdk21.tar.gz --strip-components=1 -C /opt/jdk21 && rm -f /tmp/jdk21.tar.gz \
    && R2_URL=$(curl -fsSL https://api.github.com/repos/radareorg/radare2/releases/latest | grep -o '"browser_download_url": *"[^"]*_amd64\.deb"' | grep -v '\-dev_' | head -n1 | cut -d'"' -f4 || true) \
    && if [ -z "$R2_URL" ]; then R2_URL="https://github.com/radareorg/radare2/releases/download/5.9.8/radare2_5.9.8_amd64.deb"; fi \
    && curl -fsSL -L "$R2_URL" -o /tmp/r2.deb && (dpkg -i /tmp/r2.deb || (apt-get update -qq && apt-get install -f -y --no-install-recommends && rm -rf /var/lib/apt/lists/*)) && rm -f /tmp/r2.deb

ENV JAVA_HOME="/opt/jdk21"
ENV PATH="/opt/jdk21/bin:/root/.bun/bin:/data/engines:${PATH}"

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
