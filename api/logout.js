const h = require('./_helpers');

module.exports = async (req, res) => {
  if (h.handleOptions(req, res)) return;

  if (req.method !== 'POST') {
    return h.jsonResponse(res, { error: 'Método não permitido' }, 405);
  }

  if (!h.validateSession(req)) {
    return h.jsonResponse(res, { error: 'Não autorizado' }, 401);
  }

  const token = req.headers['x-session-token'] || '';
  const sessions = h.loadData('sessions.json');
  delete sessions[token];
  h.saveData('sessions.json', sessions);

  return h.jsonResponse(res, { ok: true });
};
