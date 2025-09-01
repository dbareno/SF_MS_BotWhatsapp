// index.js
// API WhatsApp con whatsapp-web.js + Express

const express = require('express');
const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const fs = require('fs');
const path = require('path');

const app = express();
const port = process.env.PORT ? Number(process.env.PORT) : 3000;
app.use(express.json());

let clientReady = false;

// === Configuración del cliente WhatsApp ===
const AUTH_PATH = path.join(__dirname, '.wwebjs_auth');
const CACHE_PATH = path.join(__dirname, '.wwebjs_cache');

const client = new Client({
  authStrategy: new LocalAuth({
    dataPath: AUTH_PATH, // ruta explícita para evitar rarezas de ubicación
  }),
  puppeteer: {
    headless: true, 
    // executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", // <- opcional, fuerza Chrome instalado en Windows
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

// === Eventos útiles para diagnóstico ===
client.on('qr', (qr) => {
  console.log('📱 Escanea este QR para vincular WhatsApp:');
  qrcode.generate(qr, { small: true });
});

client.on('loading_screen', (percent, message) => {
  console.log(`[LOAD] ${percent}% - ${message}`);
});

client.on('authenticated', () => {
  console.log(`[${new Date().toLocaleString()}] 🔐 Autenticado (post-QR).`);
});

client.on('auth_failure', (msg) => {
  console.error('❌ Fallo de autenticación:', msg);
  console.error('Sugerencia: borra .wwebjs_auth y .wwebjs_cache y vuelve a escanear.');
});

client.on('ready', () => {
  console.log(`[${new Date().toLocaleString()}] ✅ Cliente de WhatsApp listo y conectado.`);
  clientReady = true;
});

client.on('change_state', state => {
  console.log('📶 Estado del cliente:', state);
});

client.on('disconnected', (reason) => {
  console.warn('⚠️ Cliente desconectado:', reason);
  clientReady = false;
  // Reintento básico con retardo
  setTimeout(() => {
    console.log('↻ Re-inicializando cliente…');
    client.initialize().catch(console.error);
  }, 5000);
});

// === Inicialización con watchdog de arranque ===
function armStartupWatchdog(ms = 120000) {
  const start = Date.now();
  const timer = setInterval(async () => {
    if (clientReady) { clearInterval(timer); return; }
    const elapsed = Date.now() - start;
    let state = 'UNKNOWN';
    try { state = await client.getState(); } catch { /* ignore */ }
    console.log(`[INFO] ${Math.round(elapsed / 1000)}s sin READY. state=${state}`);
    if (elapsed > ms) {
      console.warn('[INFO] Timeout de arranque alcanzado. Reiniciando cliente…');
      try { await client.destroy(); } catch {}
      client.initialize().catch(console.error);
      clearInterval(timer);
      armStartupWatchdog(ms); // rearma tras reinicio
    }
  }, 5000);
}

client.initialize()
  .then(() => armStartupWatchdog())
  .catch(err => console.error('❌ Error al inicializar el cliente:', err));

// === Watchdog operativo (ping cada 60s) ===
setInterval(async () => {
  if (!clientReady) return;
  try {
    await client.getWWebVersion(); // llamada liviana que falla si se colgó
  } catch (e) {
    console.warn('[INFO] Ping falló, reiniciando cliente…', e?.message);
    clientReady = false;
    try { await client.destroy(); } catch {}
    client.initialize().catch(console.error);
  }
}, 60000);

// =====================
// Endpoints HTTP (API)
// =====================

app.get('/api/health', async (req, res) => {
  let state = 'UNKNOWN';
  try { state = await client.getState(); } catch {}
  res.json({ clientReady, state, time: new Date().toISOString() });
});

app.post('/api/mensaje', async (req, res) => {
  if (!clientReady) {
    return res.status(503).send('Cliente de WhatsApp aún no está listo, intenta nuevamente en unos segundos.');
  }

  const { grupo, numero, mensaje, urlArchivo, rutaArchivoLocal } = req.body;

  if (!grupo && !numero) {
    return res.status(400).send("Debes especificar 'grupo' o 'numero' en el cuerpo del POST");
  }

  try {
    let targetId = null;

    if (grupo) {
      const chats = await client.getChats();
      const targetGroup = chats.find(chat => chat.isGroup && chat.name === grupo);
      if (!targetGroup) {
        return res.status(404).send(`Grupo '${grupo}' no encontrado`);
      }
      targetId = targetGroup.id._serialized;
    } else if (numero) {
      const numeroLimpio = String(numero).replace(/\D/g, '');
      if (!numeroLimpio) {
        return res.status(400).send("El campo 'numero' no contiene dígitos válidos");
      }
      targetId = `${numeroLimpio}@c.us`;
    }

    // Envío de adjuntos o texto
    if (rutaArchivoLocal) {
      console.log(`➡️ Enviando archivo local: ${rutaArchivoLocal}`);
      const exists = fs.existsSync(rutaArchivoLocal);
      if (!exists) return res.status(400).send('La ruta de archivo local no existe.');
      const media = MessageMedia.fromFilePath(rutaArchivoLocal);
      await client.sendMessage(targetId, media, { caption: mensaje ?? '' });
      return res.send('✅ Archivo local enviado correctamente.');
    }

    if (urlArchivo) {
      console.log(`➡️ Enviando archivo desde URL: ${urlArchivo}`);
      const media = await MessageMedia.fromUrl(urlArchivo);
      await client.sendMessage(targetId, media, { caption: mensaje ?? '' });
      return res.send('✅ Archivo enviado correctamente desde URL.');
    }

    if (mensaje) {
      await client.sendMessage(targetId, mensaje);
      return res.send('✅ Mensaje enviado correctamente.');
    }

    return res.status(400).send("Debes proporcionar un 'mensaje', 'urlArchivo' o 'rutaArchivoLocal' para enviar.");

  } catch (error) {
    console.error('❌ Error al enviar mensaje o archivo:', error);
    return res.status(500).send('Error interno del servidor al enviar el mensaje.');
  }
});

app.post('/api/reset-session', async (req, res) => {
  try {
    // Cerrar cliente si está vivo
    try { await client.destroy(); } catch {}
    // Borrar credenciales y cache
    fs.rmSync(AUTH_PATH, { recursive: true, force: true });
    fs.rmSync(CACHE_PATH, { recursive: true, force: true });

    // Re-inicializar para forzar nuevo QR
    clientReady = false;
    client.initialize().catch(console.error);

    res.send('✅ Sesión eliminada. Se forzará nuevo QR en la consola.');
  } catch (error) {
    console.error('❌ Error al eliminar sesión:', error);
    res.status(500).send('Error al eliminar sesión.');
  }
});

// === Arranque del servidor HTTP ===
app.listen(port, '0.0.0.0')
  .on('listening', () => {
    console.log(`[${new Date().toLocaleString()}] 🚀 API de WhatsApp escuchando en el puerto ${port} en todas las interfaces.`);
  })
  .on('error', (err) => {
    console.error('❌ Error al abrir el puerto:', err);
    process.exitCode = 1;
  });

// === Cierre ordenado ===
process.on('SIGINT', async () => {
  console.log('\n👋 Cerrando…');
  try { await client.destroy(); } catch {}
  process.exit(0);
});
