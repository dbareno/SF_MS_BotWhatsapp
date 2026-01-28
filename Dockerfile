# Dockerfile
FROM node:20-bookworm-slim

# Evitar diálogos interactivos durante la instalación
ENV DEBIAN_FRONTEND=noninteractive \
    DBUS_SESSION_BUS_ADDRESS=/dev/null

# 1. Instalar Chromium y todas las dependencias de sistema necesarias
RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium \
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
    libdrm2 \
    libgbm1 \
    libxshmfence1 \
    libu2f-udev \
    libvulkan1 \
    wget \
    xdg-utils \
    git \
    && rm -rf /var/lib/apt/lists/*

# 2. Configuración de Puppeteer para usar el Chromium del sistema
# Esto evita que intente descargar un Chrome interno que no funcionaría bien
ENV PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    PUPPETEER_PRODUCT=chrome

WORKDIR /app

# 3. Instalación de dependencias de Node
# Copiamos solo los archivos de paquetes primero para aprovechar la caché de Docker
COPY package.json package-lock.json* ./
RUN npm i -g npm@latest && npm install --only=production

# 4. Copiar el resto del código
COPY . .

# 5. Configuración de seguridad (Usuario no root)
# Creamos las carpetas necesarias y asignamos permisos al usuario 'app'
RUN useradd -r -m -d /app -s /usr/sbin/nologin app && \
    mkdir -p /app/logs /app/.wwebjs_auth /app/.wwebjs_cache /app/imagenes && \
    chown -R app:app /app

USER app

# 6. Variables de entorno de la aplicación
# Sincronizado con tu index.js en el puerto 3300
ENV NODE_ENV=production \
    PORT=3300

EXPOSE 3300

# 7. Healthcheck actualizado al puerto 3300
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=5 \
    CMD node -e "fetch('http://127.0.0.1:3300/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# 8. Comando de arranque
CMD ["node", "index.js"]