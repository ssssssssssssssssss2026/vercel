const fetch = require('node-fetch');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');

// ─── Configurações ──────────────────────────────────────────────────────────
const PIXUP_CLIENT_ID = 'Maria2327_7691014355792199';
const PIXUP_SECRET = 'b2779c681e736bc685c3f07538c2467e15e43eec1b458ae167ca198b67e6ab8b';
const UTMIFY_API_TOKEN = '95U5aOQTazVkZ4Y1GI1V2wZyX5AzNwJ5pC8o';
const UTMIFY_ENDPOINT = 'https://api.utmify.com.br/api-credentials/orders';
const FB_PIXEL_ID = '864689236071773';
const FB_ACCESS_TOKEN = 'EAFfSimHw6rMBQ7SdJ0tYJZC675w1KWmahCui7mlUK3PlWPndgtZCJn8iGT2Rt1VbOusLjiExjVK45A9MnLtw8MRdd9LOsJOqveDsBmO2TE6OgK8hHgSSddDQv29gkHZAdsohyDxbNrLiAbw1yRsVGP5LqfiRaeWhpXuUoaH1DmKNFq3tgM7SeVKF2Oaijr9pQZDZD';
const FB_API_VERSION = 'v21.0';
const PAINEL_PASSWORD_HASH = '$2y$10$41UJ.G0gGbP0GRV6ta9NYu9bfHQJxZvXUa0aPyLRx5TkIfla1djla';

// ─── Data dir (Vercel /tmp para escrita) ────────────────────────────────────
const DATA_DIR = '/tmp/data/';

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

// ─── CORS Headers ───────────────────────────────────────────────────────────
function setCors(res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-session-token');
}

function handleOptions(req, res) {
  if (req.method === 'OPTIONS') {
    setCors(res);
    res.status(200).end();
    return true;
  }
  return false;
}

// ─── Helpers ────────────────────────────────────────────────────────────────
function nowUTC() {
  return new Date().toISOString().replace('T', ' ').substring(0, 19);
}

function jsonResponse(res, data, code = 200) {
  setCors(res);
  res.status(code).json(data);
}

// ─── Armazenamento em arquivo JSON ──────────────────────────────────────────
function loadData(file) {
  ensureDataDir();
  const filePath = path.join(DATA_DIR, file);
  if (!fs.existsSync(filePath)) return {};
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(content) || {};
  } catch (e) {
    return {};
  }
}

function saveData(file, data) {
  ensureDataDir();
  const filePath = path.join(DATA_DIR, file);
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
}

// ─── Token PixUp (cache em arquivo) ─────────────────────────────────────────
let tokenCache = { token: null, expiry: 0 };

async function getAccessToken() {
  // Check memory cache first
  if (tokenCache.token && Date.now() / 1000 < tokenCache.expiry) {
    return tokenCache.token;
  }

  // Check file cache
  ensureDataDir();
  const tokenFile = path.join(DATA_DIR, 'pixup_token.json');
  if (fs.existsSync(tokenFile)) {
    try {
      const cached = JSON.parse(fs.readFileSync(tokenFile, 'utf-8'));
      if (cached && cached.token && Date.now() / 1000 < cached.expiry) {
        tokenCache = cached;
        return cached.token;
      }
    } catch (e) {}
  }

  const credentials = Buffer.from(PIXUP_CLIENT_ID + ':' + PIXUP_SECRET).toString('base64');

  const response = await fetch('https://api.pixupbr.com/v2/oauth/token', {
    method: 'POST',
    headers: {
      'accept': 'application/json',
      'Authorization': 'Basic ' + credentials
    }
  });

  if (response.status !== 200) return false;

  const data = await response.json();
  if (!data.access_token) return false;

  const cacheData = {
    token: data.access_token,
    expiry: Math.floor(Date.now() / 1000) + (data.expires_in - 60)
  };

  tokenCache = cacheData;
  try {
    fs.writeFileSync(tokenFile, JSON.stringify(cacheData));
  } catch (e) {}

  return data.access_token;
}

// ─── Enviar para Utmify ─────────────────────────────────────────────────────
async function sendUtmify(payload) {
  try {
    const response = await fetch(UTMIFY_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-token': UTMIFY_API_TOKEN
      },
      body: JSON.stringify(payload)
    });

    const body = await response.text();
    return { ok: response.status >= 200 && response.status < 300, status: response.status, body };
  } catch (e) {
    return { ok: false, status: 0, body: e.message };
  }
}

// ─── Consultar status PixUp ─────────────────────────────────────────────────
async function checkPixUpStatus(transactionId) {
  const token = await getAccessToken();
  if (!token) return null;

  try {
    const response = await fetch(`https://api.pixupbr.com/v2/pix/qrcode/${transactionId}`, {
      headers: {
        'accept': 'application/json',
        'Authorization': 'Bearer ' + token
      }
    });

    if (response.status !== 200) return null;
    return await response.json();
  } catch (e) {
    return null;
  }
}

// ─── Sessões do painel ──────────────────────────────────────────────────────
function validateSession(req) {
  const token = req.headers['x-session-token'] || '';
  if (!token) return false;

  const sessions = loadData('sessions.json');
  if (!sessions[token]) return false;

  if (Math.floor(Date.now() / 1000) - sessions[token].createdAt > 86400) {
    delete sessions[token];
    saveData('sessions.json', sessions);
    return false;
  }

  return true;
}

// ─── Gerar CPF aleatório ────────────────────────────────────────────────────
function gerarCPFAleatorio() {
  const n = [];
  for (let i = 0; i < 9; i++) {
    n.push(Math.floor(Math.random() * 9) + 1);
  }

  let sum = 0;
  for (let i = 0; i < 9; i++) sum += n[i] * (10 - i);
  let d1 = sum % 11;
  n.push(d1 < 2 ? 0 : 11 - d1);

  sum = 0;
  for (let i = 0; i < 10; i++) sum += n[i] * (11 - i);
  let d2 = sum % 11;
  n.push(d2 < 2 ? 0 : 11 - d2);

  return n.join('');
}

// ─── Facebook Conversions API ───────────────────────────────────────────────
async function sendFacebookEvent(eventName, eventData) {
  const url = `https://graph.facebook.com/${FB_API_VERSION}/${FB_PIXEL_ID}/events?access_token=${FB_ACCESS_TOKEN}`;

  const eventTime = Math.floor(Date.now() / 1000);
  const eventId = eventData.event_id || ('srv_' + crypto.randomBytes(12).toString('hex'));

  const userData = {};

  if (eventData.email) {
    userData.em = [crypto.createHash('sha256').update(eventData.email.toLowerCase().trim()).digest('hex')];
  }
  if (eventData.phone) {
    const phone = eventData.phone.replace(/[^0-9]/g, '');
    if (phone) userData.ph = [crypto.createHash('sha256').update(phone).digest('hex')];
  }
  if (eventData.name) {
    const names = eventData.name.trim().split(' ');
    userData.fn = [crypto.createHash('sha256').update(names[0].toLowerCase()).digest('hex')];
    if (names.length > 1) {
      userData.ln = [crypto.createHash('sha256').update(names[names.length - 1].toLowerCase()).digest('hex')];
    }
  }

  userData.country = [crypto.createHash('sha256').update('br').digest('hex')];

  if (eventData.client_ip) userData.client_ip_address = eventData.client_ip;
  if (eventData.user_agent) userData.client_user_agent = eventData.user_agent;
  if (eventData.fbc) userData.fbc = eventData.fbc;
  if (eventData.fbp) userData.fbp = eventData.fbp;
  if (eventData.external_id) {
    userData.external_id = [crypto.createHash('sha256').update(eventData.external_id.toLowerCase()).digest('hex')];
  }

  const customData = {
    currency: 'BRL',
    value: parseFloat(eventData.value || 0),
    content_name: 'Doação Humanitária Angola',
    content_type: 'product',
    content_ids: ['DOACAO-ANGOLA-001'],
  };

  if (eventData.order_id) customData.order_id = eventData.order_id;

  const event = {
    event_name: eventName,
    event_time: eventTime,
    event_id: eventId,
    action_source: 'website',
    event_source_url: eventData.source_url || '',
    user_data: userData,
    custom_data: customData,
  };

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: [event] })
    });

    const body = await response.text();
    return { ok: response.status >= 200 && response.status < 300, status: response.status, body };
  } catch (e) {
    return { ok: false, status: 0, body: e.message };
  }
}

module.exports = {
  PAINEL_PASSWORD_HASH,
  setCors,
  handleOptions,
  nowUTC,
  jsonResponse,
  loadData,
  saveData,
  getAccessToken,
  sendUtmify,
  checkPixUpStatus,
  validateSession,
  gerarCPFAleatorio,
  sendFacebookEvent,
};
