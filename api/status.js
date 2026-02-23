const crypto = require('crypto');
const h = require('./_helpers');

module.exports = async (req, res) => {
  if (h.handleOptions(req, res)) return;

  if (req.method !== 'GET') {
    return h.jsonResponse(res, { error: 'Método não permitido' }, 405);
  }

  const transactionId = req.query.transactionId || '';

  if (!transactionId) {
    return h.jsonResponse(res, { error: 'transactionId é obrigatório' }, 400);
  }

  // Verificar no armazenamento local
  const transactions = h.loadData('transactions.json');

  if (transactions[transactionId] && transactions[transactionId].paid) {
    return h.jsonResponse(res, {
      status: 'PAID',
      paidAt: transactions[transactionId].paidAt,
      purchaseEventId: transactions[transactionId].purchaseEventId || null
    });
  }

  // Consultar na PixUp
  const pixupData = await h.checkPixUpStatus(transactionId);

  if (pixupData && pixupData.status && pixupData.status.toUpperCase() === 'PAID') {
    const paidAt = h.nowUTC();
    const storedData = transactions[transactionId] || {};
    const amount = storedData.amountFloat || 0;
    const amountInCents = Math.round(amount * 100);
    const purchaseEventId = 'pur_' + crypto.randomBytes(8).toString('hex');

    if (transactions[transactionId]) {
      transactions[transactionId].paid = true;
      transactions[transactionId].paidAt = paidAt;
      transactions[transactionId].purchaseEventId = purchaseEventId;

      const extId = transactions[transactionId].externalId || '';
      if (extId && transactions[extId]) {
        transactions[extId].paid = true;
        transactions[extId].paidAt = paidAt;
        transactions[extId].purchaseEventId = purchaseEventId;
      }

      h.saveData('transactions.json', transactions);

      // Enviar evento paid para Utmify
      const utmifyPayload = {
        orderId: transactionId,
        platform: 'PixUp',
        paymentMethod: 'pix',
        status: 'paid',
        createdAt: storedData.createdAt,
        approvedDate: paidAt,
        refundedAt: null,
        products: [{
          id: 'DOACAO-ANGOLA-001',
          name: 'Doacao Humanitaria Angola',
          planId: null,
          planName: null,
          quantity: 1,
          priceInCents: amountInCents
        }],
        customer: {
          name: storedData.customerName || 'Kit ferramentas',
          email: storedData.customerEmail || 'doador@doacaoangola.com',
          phone: null,
          document: null,
          country: 'BR',
          ip: storedData.clientIp || null
        },
        trackingParameters: {
          utm_source: storedData.trackingParams?.utm_source || null,
          utm_campaign: storedData.trackingParams?.utm_campaign || null,
          utm_medium: storedData.trackingParams?.utm_medium || null,
          utm_content: storedData.trackingParams?.utm_content || null,
          utm_term: storedData.trackingParams?.utm_term || null,
        },
        commission: {
          totalPriceInCents: amountInCents,
          gatewayFeeInCents: 0,
          userCommissionInCents: amountInCents
        },
        isTest: false
      };

      await h.sendUtmify(utmifyPayload);

      // Enviar Purchase para Facebook CAPI
      await h.sendFacebookEvent('Purchase', {
        event_id: purchaseEventId,
        value: amount,
        order_id: transactionId,
        email: storedData.customerEmail || null,
        name: storedData.customerName || null,
        client_ip: storedData.clientIp || null,
        user_agent: storedData.clientUa || null,
        fbp: storedData.fbp || null,
        fbc: storedData.fbc || null,
        external_id: transactionId,
        source_url: storedData.sourceUrl || '',
      });
    }

    return h.jsonResponse(res, {
      status: 'PAID',
      paidAt,
      purchaseEventId
    });
  }

  return h.jsonResponse(res, { status: 'PENDING' });
};
