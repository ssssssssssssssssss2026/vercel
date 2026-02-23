const h = require('./_helpers');

module.exports = async (req, res) => {
  if (h.handleOptions(req, res)) return;

  if (req.method !== 'GET') {
    return h.jsonResponse(res, { error: 'Método não permitido' }, 405);
  }

  if (!h.validateSession(req)) {
    return h.jsonResponse(res, { error: 'Não autorizado' }, 401);
  }

  const allTransactions = h.loadData('transactions.json');
  const settings = h.loadData('settings.json');
  const pixApiEnabled = settings.pixApiEnabled !== undefined ? settings.pixApiEnabled : true;

  const seen = [];
  let totalPending = 0;
  let totalPaid = 0;
  let totalExpired = 0;
  let amountPending = 0;
  let amountPaid = 0;

  for (const [key, data] of Object.entries(allTransactions)) {
    const uniqueKey = data.externalId || key;
    if (seen.includes(uniqueKey)) continue;
    seen.push(uniqueKey);

    if (data.paid) {
      totalPaid++;
      amountPaid += (data.amountFloat || 0);
    } else if (data.expired) {
      totalExpired++;
    } else {
      totalPending++;
      amountPending += (data.amountFloat || 0);
    }
  }

  return h.jsonResponse(res, {
    pixApiEnabled,
    totalPending,
    totalPaid,
    totalExpired,
    amountPending: Math.round(amountPending * 100) / 100,
    amountPaid: Math.round(amountPaid * 100) / 100,
    totalTransactions: totalPending + totalPaid + totalExpired
  });
};
