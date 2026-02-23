const h = require('./_helpers');

module.exports = async (req, res) => {
  if (h.handleOptions(req, res)) return;

  if (req.method !== 'GET') {
    return h.jsonResponse(res, { error: 'Método não permitido' }, 405);
  }

  if (!h.validateSession(req)) {
    return h.jsonResponse(res, { error: 'Não autorizado' }, 401);
  }

  return h.jsonResponse(res, { valid: true });
};
