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
// === Inicialización del Cliente WhatsApp ===
const client = new Client({
    authStrategy: new LocalAuth({
        dataPath: AUTH_PATH,
    }),
    // Fix para 'markedUnread' y cambios recientes de WhatsApp Web
    puppeteer: {
        headless: true,
        // CLAVE: Usa la ruta de Chromium definida en el Dockerfile
        executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-gpu',
            '--disable-features=IsolateOrigins,site-per-process',
            '--disable-extensions',
            '--disable-accelerated-2d-canvas',
            '--no-zygote',
            '--disable-software-rasterizer',
            '--disable-web-security',
            '--window-size=1280,800'
        ]
    },
    takeoverOnConflict: true,
    takeoverTimeoutMs: 15000
});

// === Eventos del Cliente ===
client.on('remote_session_saved', () => {
    console.log('💾 Datos de sesión guardados correctamente.');
});

client.on('message_create', (msg) => {
    if (!clientReady) console.log('📨 Mensaje detectado antes de estar Ready:', msg.id._serialized);
});
client.on('loading_screen', (percent, message) => {
    console.log(`[LOADING] Carga: ${percent}% - ${message}`);
});

client.on('authenticated', () => {
    console.log('✅ Autenticado correctamente. Esperando sincronización de chats...');

    let checkInternalState = setInterval(async () => {
        if (clientReady) { clearInterval(checkInternalState); return; }
        try {
            const isReady = await client.pupPage.evaluate(() => {
                const hasStore = window.Store && window.Store.Chat && (window.Store.Chat.models || window.Store.Chat.getModelsArray);
                const isConnected = (window.Store && window.Store.AppState && window.Store.AppState.state === 'CONNECTED') ||
                    (window.WWebJS && window.WWebJS.instance && window.WWebJS.instance.state === 'CONNECTED');
                return hasStore && isConnected;
            });

            if (isReady) {
                console.log('🚀 [PATCH] Sincronización completa detectada. API lista.');
                clientReady = true;
                clearInterval(checkInternalState);
            }
        } catch (e) { }
    }, 5000);
    setTimeout(() => clearInterval(checkInternalState), 180000);
});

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

client.on('change_state', state => {
    console.log('🔄 Cambio de estado:', state);
});

// === Watchdog de Arranque ===
function armStartupWatchdog(ms = 300000) {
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
    console.log(`[${new Date().toLocaleString()}] 📩 Petición recibida:`, req.body);

    if (!clientReady) {
        console.warn('⚠️ Intento de envío pero el cliente no está listo.');
        return res.status(503).send('El cliente no está listo.');
    }

    const { grupo, numero, mensaje, urlArchivo, rutaArchivoLocal } = req.body;

    try {
        let targetId = null;

        if (grupo) {
            console.log(`[INFO] Buscando ID para el grupo: ${grupo}...`);
            targetId = await client.pupPage.evaluate((groupName) => {
                if (!window.Store || !window.Store.Chat) return null;
                // Intenta varias formas de obtener los modelos por cambios de versión
                const models = window.Store.Chat.models ||
                    (typeof window.Store.Chat.getModelsArray === 'function' ? window.Store.Chat.getModelsArray() : []);

                const chat = models.find(c => (c.name === groupName || (c.formattedName === groupName)) && (c.isGroup || c.id.server === 'g.us'));
                return chat ? chat.id._serialized : null;
            }, grupo);

            if (!targetId) {
                console.warn(`[WARN] Grupo '${grupo}' no encontrado. Asegúrate que el bot sea miembro.`);
                return res.status(404).send('Grupo no encontrado');
            }
        } else if (numero) {
            targetId = `${String(numero).replace(/\D/g, '')}@c.us`;
        }

        if (!targetId) return res.status(400).send('Falta destinatario.');

        // Gestión de archivos
        if (rutaArchivoLocal && fs.existsSync(rutaArchivoLocal)) {
            const media = MessageMedia.fromFilePath(rutaArchivoLocal);
            await client.sendMessage(targetId, media, { caption: mensaje ?? '', sendSeen: false });
        } else if (urlArchivo) {
            const media = await MessageMedia.fromUrl(urlArchivo);
            await client.sendMessage(targetId, media, { caption: mensaje ?? '', sendSeen: false });
        } else if (mensaje) {
            await client.sendMessage(targetId, mensaje, { sendSeen: false });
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