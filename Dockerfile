# Dockerfile
FROM node:20-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive

# Dependencias requeridas por Chromium que usa Puppeteer
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    fonts-liberation \
    libasound2 \
    libatk-bridge2.0-0 \
    libatk1.0-0 \
    libc6 \
    libcairo2 \
    libcups2 \
    libdbus-1-3 \
    libexpat1 \
    libfontconfig1 \
    libglib2.0-0 \
    libgtk-3-0 \
    libnspr4 \
    libnss3 \
    libpango-1.0-0 \
    libx11-6 \
    libx11-xcb1 \
    libxau6 \
    libxcb1 \
    libxcomposite1 \
    libxdamage1 \
    libxext6 \
    libxfixes3 \
    libxkbcommon0 \
    libxrandr2 \
    # faltantes clave para tu error y headless moderno:
    libdrm2 \
    libgbm1 \
    libxshmfence1 \
    libu2f-udev \
    libvulkan1 \
    wget xdg-utils \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Usa lockfile para builds deterministas
COPY package.json package-lock.json* ./
RUN npm i -g npm@latest && npm ci --only=production

# Copia código
COPY . .

# Usuario no root
RUN useradd -r -m -d /app -s /usr/sbin/nologin app && \
    mkdir -p /app/logs /app/.wwebjs_auth /app/.wwebjs_cache \
             /app/imagenes && \
    chown -R app:app /app
USER app

ENV NODE_ENV=production \
    PORT=3000 \
    PUPPETEER_PRODUCT=chrome \
    PUPPETEER_SKIP_DOWNLOAD=false

EXPOSE 3000

# Healthcheck simple a tu endpoint
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "index.js"]
