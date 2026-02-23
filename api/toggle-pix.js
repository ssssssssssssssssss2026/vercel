const h = require('./_helpers');

module.exports = async (req, res) => {
  if (h.handleOptions(req, res)) return;

  if (req.method !== 'POST') {
    return h.jsonResponse(res, { error: 'Método não permitido' }, 405);
  }

  if (!h.validateSession(req)) {
    return h.jsonResponse(res, { error: 'Não autorizado' }, 401);
  }

  const settings = h.loadData('settings.json');
  let pixApiEnabled = settings.pixApiEnabled !== undefined ? settings.pixApiEnabled : true;
  pixApiEnabled = !pixApiEnabled;
  settings.pixApiEnabled = pixApiEnabled;
  h.saveData('settings.json', settings);

  return h.jsonResponse(res, { pixApiEnabled });
};
