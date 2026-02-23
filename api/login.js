const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const h = require('./_helpers');

module.exports = async (req, res) => {
  if (h.handleOptions(req, res)) return;

  if (req.method !== 'POST') {
    return h.jsonResponse(res, { error: 'Método não permitido' }, 405);
  }

  const input = req.body || {};
  const password = input.password || '';

  const isValid = bcrypt.compareSync(password, h.PAINEL_PASSWORD_HASH);
  if (!isValid) {
    return h.jsonResponse(res, { error: 'Senha incorreta' }, 401);
  }

  // Gerar token de sessão
  const token = crypto.randomBytes(32).toString('hex');
  const sessions = h.loadData('sessions.json');
  sessions[token] = { createdAt: Math.floor(Date.now() / 1000) };
  h.saveData('sessions.json', sessions);

  return h.jsonResponse(res, { token });
};
