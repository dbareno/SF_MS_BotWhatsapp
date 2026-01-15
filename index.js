// index.js
// API WhatsApp con whatsapp-web.js + Express
const express = require('express');
const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const fs = require('fs');
const path = require('path');

const app = express();
// Prioriza el puerto 3300 que es el asignado para smart factory
const port = process.env.PORT ? Number(process.env.PORT) : 3300;
app.use(express.json());

let clientReady = false;

// === Configuración de Rutas de Persistencia ===
const AUTH_PATH = path.join(__dirname, '.wwebjs_auth');
const CACHE_PATH = path.join(__dirname, '.wwebjs_cache');

// === Inicialización del Cliente WhatsApp ===
const client = new Client({
    authStrategy: new LocalAuth({
        dataPath: AUTH_PATH,
    }),
    puppeteer: {
        headless: true,
        // CLAVE: Usa la ruta de Chromium definida en el Dockerfile
        executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-gpu',
            '--disable-features=site-per-process',
            '--window-size=1280,800'
        ]
    },
    takeoverOnConflict: true,
    takeoverTimeoutMs: 15000
});

// === Eventos del Cliente ===
client.on('qr', (qr) => {
    console.log('📱 Escanea este QR para vincular WhatsApp:');
    qrcode.generate(qr, { small: true });
});

client.on('ready', () => {
    console.log(`[${new Date().toLocaleString()}] ✅ Cliente listo en puerto ${port}.`);
    clientReady = true;
});

client.on('auth_failure', (msg) => {
    console.error('❌ Fallo de autenticación:', msg);
});

client.on('disconnected', (reason) => {
    console.warn('⚠️ Cliente desconectado:', reason);
    clientReady = false;
    setTimeout(() => {
        console.log('↻ Re-inicializando cliente…');
        client.initialize().catch(console.error);
    }, 5000);
});

// === Watchdog de Arranque ===
function armStartupWatchdog(ms = 120000) {
    const start = Date.now();
    const timer = setInterval(async () => {
        if (clientReady) { clearInterval(timer); return; }
        const elapsed = Date.now() - start;
        if (elapsed > ms) {
            console.warn('[INFO] Timeout de arranque. Reiniciando...');
            try { await client.destroy(); } catch { }
            client.initialize().catch(console.error);
            clearInterval(timer);
        }
    }, 10000);
}

// === Helper: Limpieza de Lock de Chromium ===
// Al usar Docker con volúmenes persistentes, si el contenedor no se cierra limpiamente,
// Chromium puede dejar un archivo 'SingletonLock' que impide el arranque.
// === Helper: Limpieza de Lock de Chromium ===
// Al usar Docker con volúmenes persistentes, si el contenedor no se cierra limpiamente,
// Chromium puede dejar un archivo 'SingletonLock' que impide el arranque.
function removeSessionLock() {
    console.log(`[INFO] Buscando 'SingletonLock' en ${AUTH_PATH} ...`);

    if (!fs.existsSync(AUTH_PATH)) {
        console.log('[INFO] AUTH_PATH no existe aun. Nada que limpiar.');
        return;
    }

    // Recursive search
    function findAndDeleteLock(dir) {
        try {
            const files = fs.readdirSync(dir);
            for (const file of files) {
                const fullPath = path.join(dir, file);

                // Ignorar si hay problemas de permisos o enlaces rotos
                let stat;
                try {
                    stat = fs.lstatSync(fullPath);
                } catch (e) {
                    continue;
                }

                if (stat.isDirectory()) {
                    findAndDeleteLock(fullPath);
                } else if (file === 'SingletonLock') {
                    console.log(`[INFO] Eliminando Lock encontrado en: ${fullPath}`);
                    try {
                        fs.unlinkSync(fullPath);
                        console.log('[OK] SingletonLock eliminado.');
                    } catch (err) {
                        console.error(`[WARN] No se pudo eliminar ${fullPath}:`, err);
                    }
                }
            }
        } catch (err) {
            console.error(`[WARN] Error explorando directorios en ${dir}:`, err);
        }
    }

    findAndDeleteLock(AUTH_PATH);
}

// Iniciar cliente
removeSessionLock(); // Limpieza previa al arranque

client.initialize()
    .then(() => armStartupWatchdog())
    .catch(err => console.error('❌ Error inicial:', err));

// === Endpoints API ===

// Healthcheck para el Docker Healthcheck
app.get('/api/health', async (req, res) => {
    let state = 'UNKNOWN';
    try { state = await client.getState(); } catch { }
    res.json({ status: 'UP', clientReady, state, port });
});

// Envío de Mensajes
app.post('/api/mensaje', async (req, res) => {
    if (!clientReady) {
        return res.status(503).send('El cliente no está listo.');
    }

    const { grupo, numero, mensaje, urlArchivo, rutaArchivoLocal } = req.body;

    try {
        let targetId = null;

        if (grupo) {
            const chats = await client.getChats();
            const targetGroup = chats.find(chat => chat.isGroup && chat.name === grupo);
            if (!targetGroup) return res.status(404).send('Grupo no encontrado');
            targetId = targetGroup.id._serialized;
        } else if (numero) {
            targetId = `${String(numero).replace(/\D/g, '')}@c.us`;
        }

        if (!targetId) return res.status(400).send('Falta destinatario.');

        // Gestión de archivos
        if (rutaArchivoLocal && fs.existsSync(rutaArchivoLocal)) {
            const media = MessageMedia.fromFilePath(rutaArchivoLocal);
            await client.sendMessage(targetId, media, { caption: mensaje ?? '' });
        } else if (urlArchivo) {
            const media = await MessageMedia.fromUrl(urlArchivo);
            await client.sendMessage(targetId, media, { caption: mensaje ?? '' });
        } else if (mensaje) {
            await client.sendMessage(targetId, mensaje);
        }

        res.send('✅ Enviado correctamente.');
    } catch (error) {
        console.error('❌ Error en envío:', error);
        res.status(500).send('Error interno.');
    }
});

// Resetear Sesión
app.post('/api/reset-session', async (req, res) => {
    try {
        await client.destroy();
        fs.rmSync(AUTH_PATH, { recursive: true, force: true });
        fs.rmSync(CACHE_PATH, { recursive: true, force: true });
        clientReady = false;
        client.initialize().catch(console.error);
        res.send('✅ Sesión eliminada. Generando nuevo QR...');
    } catch (error) {
        res.status(500).send('Error al resetear.');
    }
});

// === Arranque Servidor ===
app.listen(port, '0.0.0.0', () => {
    console.log(`[${new Date().toLocaleString()}] 🚀 API escuchando en http://localhost:${port}`);
});

// Cierre Limpio
process.on('SIGINT', async () => {
    console.log('\n👋 Apagando...');
    try { await client.destroy(); } catch { }
    process.exit(0);
});