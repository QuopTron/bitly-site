# Backend propio de yt-dlp para el canal YouTube de la demo.
# El sitio lo usa con YT_DLP_BACKEND_URL + YT_DLP_TOKEN.
FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787

RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 python3-pip ffmpeg ca-certificates curl unzip \
    && rm -rf /var/lib/apt/lists/*

# yt-dlp cambia seguido por los retos de YouTube: siempre la última.
RUN pip3 install --no-cache-dir --break-system-packages -U "yt-dlp[default]"

# Algunos clientes necesitan el runtime JS para resolver el reto nsig.
RUN curl -fsSL https://deno.land/install.sh | DENO_INSTALL=/usr/local sh \
    && deno --version

WORKDIR /app
COPY scripts/backend-yt-dlp.mjs scripts/backend-yt-dlp.mjs
COPY scripts/lib/youtube-match.mjs scripts/lib/youtube-match.mjs

EXPOSE 8787
CMD ["node", "scripts/backend-yt-dlp.mjs"]
