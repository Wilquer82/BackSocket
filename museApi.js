// API para agentes Muse lerem e postarem numa sala privada do chat.
//
// Configuração por variáveis de ambiente:
//   MUSE_ROOM           slug da sala (ex.: familia)
//   MUSE_ROOM_PASSWORD  senha da sala (usada para criptografar/descriptografar
//                       no mesmo formato do front: PBKDF2 120k + AES-256-GCM)
//   MUSE_KEYS           JSON { "apelido": "chave" } — uma chave por Muse,
//                       ex.: {"Stark":"...","Muse da Silmara":"..."}
//
// Sem essas variáveis a API responde 503 e nada muda no restante do chat.
// As mensagens postadas aqui aparecem ao vivo para quem estiver na sala,
// porque são emitidas pelo mesmo Socket.IO.

const crypto = require('crypto');
const chatModel = require('./models/chatModel');
const roomModel = require('./models/roomModel');

const config = () => {
  const room = String(process.env.MUSE_ROOM || '').trim();
  const password = String(process.env.MUSE_ROOM_PASSWORD || '');
  let keys = {};
  try { keys = JSON.parse(process.env.MUSE_KEYS || '{}'); } catch (_e) { keys = {}; }
  if (!/^[a-z0-9_-]{1,40}$/.test(room) || password.length < 8 || !Object.keys(keys).length) return null;
  return { room, password, keys };
};

const keyCache = new Map();
const roomKey = (password, room) => {
  const cacheId = `${room}:${crypto.createHash('sha256').update(password).digest('hex')}`;
  if (!keyCache.has(cacheId)) {
    keyCache.set(cacheId, crypto.pbkdf2Sync(password, `ChatSocket:${room}`, 120000, 32, 'sha256'));
  }
  return keyCache.get(cacheId);
};

const encryptText = (password, room, text) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', roomKey(password, room), iv);
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const ciphertext = Buffer.concat([body, cipher.getAuthTag()]);
  return { ciphertext: ciphertext.toString('base64'), iv: iv.toString('base64') };
};

const decryptText = (password, room, item) => {
  try {
    const data = Buffer.from(String(item.ciphertext || ''), 'base64');
    const iv = Buffer.from(String(item.iv || ''), 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', roomKey(password, room), iv);
    decipher.setAuthTag(data.subarray(data.length - 16));
    return Buffer.concat([decipher.update(data.subarray(0, data.length - 16)), decipher.final()]).toString('utf8');
  } catch (_e) {
    return '[mensagem protegida por outra senha]';
  }
};

const safeEqual = (a, b) => {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right);
};

const authenticateMuse = (cfg, req) => {
  const provided = String(req.headers['x-api-key'] || '');
  const nickName = Object.keys(cfg.keys).find((name) => safeEqual(provided, cfg.keys[name]));
  return nickName || null;
};

const registerMuseApi = (app, io) => {
  app.get('/api/muse/health', (_req, res) => res.json({ ok: true, configured: Boolean(config()) }));

  app.get('/api/muse/messages', async (req, res) => {
    const cfg = config();
    if (!cfg) return res.status(503).json({ error: 'API das Muses não configurada' });
    if (!authenticateMuse(cfg, req)) return res.status(401).json({ error: 'Chave inválida' });
    try {
      const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 30, 1), 100);
      const since = req.query.since ? new Date(String(req.query.since)) : null;
      const rows = await chatModel.getMessages(cfg.room);
      const messages = rows
        .filter((row) => !since || Number.isNaN(since.getTime()) || new Date(row.createdAt) > since)
        .slice(0, limit)
        .reverse()
        .map((row) => ({
          id: String(row._id),
          nickName: row.nickName,
          text: decryptText(cfg.password, cfg.room, row),
          time: row.time || row.createdAt,
        }));
      return res.json({ room: cfg.room, messages });
    } catch (error) {
      console.error('Falha ao ler mensagens (Muse):', error.message);
      return res.status(503).json({ error: 'Banco de dados indisponível' });
    }
  });

  app.post('/api/muse/messages', async (req, res) => {
    const cfg = config();
    if (!cfg) return res.status(503).json({ error: 'API das Muses não configurada' });
    const nickName = authenticateMuse(cfg, req);
    if (!nickName) return res.status(401).json({ error: 'Chave inválida' });
    const text = String(req.body?.text || '').trim().slice(0, 4000);
    if (!text) return res.status(400).json({ error: 'Texto vazio' });
    try {
      const room = await roomModel.findRoom(cfg.room);
      if (!room || room.blocked) return res.status(404).json({ error: 'Sala indisponível' });
      const { ciphertext, iv } = encryptText(cfg.password, cfg.room, text);
      const message = { room: cfg.room, nickName, ciphertext, iv, time: new Date().toISOString() };
      const saved = await chatModel.saveMessage(cfg.room, nickName, ciphertext, iv, message.time);
      io.to(cfg.room).emit('message', message);
      return res.status(201).json({ ok: true, id: String(saved.insertedId), nickName, time: message.time });
    } catch (error) {
      console.error('Falha ao postar mensagem (Muse):', error.message);
      return res.status(503).json({ error: 'Banco de dados indisponível' });
    }
  });
};

module.exports = { registerMuseApi, encryptText, decryptText, authenticateMuse, config };
