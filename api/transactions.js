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
  const seen = [];
  const transactions = [];

  for (const [key, data] of Object.entries(allTransactions)) {
    const uniqueKey = data.externalId || key;
    if (seen.includes(uniqueKey)) continue;
    seen.push(uniqueKey);

    // Encontrar o transactionId real
    let transactionId = key;
    if (key.startsWith('DOA-')) {
      for (const [k, v] of Object.entries(allTransactions)) {
        if (!k.startsWith('DOA-') && (v.externalId || '') === key) {
          transactionId = k;
          break;
        }
      }
    }

    let status = 'PENDING';
    if (data.paid) {
      status = 'PAID';
    } else if (data.expired) {
      status = 'EXPIRED';
    }

    transactions.push({
      transactionId,
      externalId: data.externalId || '',
      amount: data.amountFloat || 0,
      status,
      createdAt: data.createdAt || '',
      paidAt: data.paidAt || null,
      customerName: data.customerName || 'N/A',
      customerEmail: data.customerEmail || 'N/A',
    });
  }

  // Ordenar por data de criação (mais recente primeiro)
  transactions.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return h.jsonResponse(res, { transactions });
};
