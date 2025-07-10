const express = require('express');
const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const fs = require('fs');
const path = require('path');

const app = express();
const port = 3000;
app.use(express.json());

let clientReady = false;

const client = new Client({
    authStrategy: new LocalAuth(),
    puppeteer: {
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    }
});

client.on('qr', (qr) => {
    console.log('📱 Escanea este QR para vincular WhatsApp:');
    qrcode.generate(qr, { small: true });
});

client.on('ready', () => {
    console.log(`[${new Date().toLocaleString()}] ✅ Cliente de WhatsApp listo y conectado.`);
    clientReady = true;
});

client.initialize();

app.post('/api/mensaje', async (req, res) => {
    if (!clientReady) {
        return res.status(503).send('Cliente de WhatsApp aún no está listo, intenta nuevamente en unos segundos.');
    }

    const { grupo, numero, mensaje, urlArchivo, rutaArchivoLocal } = req.body;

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
            const numeroLimpio = numero.replace(/\D/g, '');
            targetId = `${numeroLimpio}@c.us`;
        } else {
            return res.status(400).send("Debes especificar 'grupo' o 'numero' en el cuerpo del POST");
        }

        if (rutaArchivoLocal) {
            console.log(`➡️ Enviando archivo local: ${rutaArchivoLocal}`);
            const media = MessageMedia.fromFilePath(rutaArchivoLocal);
            await client.sendMessage(targetId, media, { caption: mensaje ?? '' });
            return res.send('✅ Archivo local enviado correctamente.');
        } else if (urlArchivo) {
            console.log(`➡️ Enviando archivo desde URL: ${urlArchivo}`);
            const media = await MessageMedia.fromUrl(urlArchivo);
            await client.sendMessage(targetId, media, { caption: mensaje ?? '' });
            return res.send('✅ Archivo enviado correctamente desde URL.');
        } else if (mensaje) {
            await client.sendMessage(targetId, mensaje);
            return res.send('✅ Mensaje enviado correctamente.');
        } else {
            return res.status(400).send("Debes proporcionar un 'mensaje', 'urlArchivo' o 'rutaArchivoLocal' para enviar.");
        }

    } catch (error) {
        console.error('❌ Error al enviar mensaje o archivo:', error);
        return res.status(500).send('Error interno del servidor al enviar el mensaje.');
    }
});

app.post('/api/reset-session', async (req, res) => {
    try {
        const authPath = path.join(__dirname, '.wwebjs_auth');
        fs.rmSync(authPath, { recursive: true, force: true });
        res.send('✅ Sesión de WhatsApp eliminada. Reinicia el servidor para escanear nuevamente.');
    } catch (error) {
        console.error('❌ Error al eliminar sesión:', error);
        res.status(500).send('Error al eliminar sesión.');
    }
});

app.listen(port, '0.0.0.0', () => {
    console.log(`[${new Date().toLocaleString()}] 🚀 API de WhatsApp escuchando en el puerto ${port} en todas las interfaces.`);
});
