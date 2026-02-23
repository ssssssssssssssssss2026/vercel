const crypto = require('crypto');
const h = require('./_helpers');

module.exports = async (req, res) => {
  if (h.handleOptions(req, res)) return;

  if (req.method !== 'POST') {
    return h.jsonResponse(res, { error: 'Método não permitido' }, 405);
  }

  const input = req.body || {};
  const event = input.requestBody || input;
  const status = (event.status || '').toUpperCase();

  if (status !== 'PAID') {
    return h.jsonResponse(res, { message: 'Evento ignorado', status });
  }

  const transactionId = event.transactionId || '';
  const externalId = event.external_id || '';
  const amount = parseFloat(event.amount || 0);
  const amountInCents = Math.round(amount * 100);
  const approvedDate = event.dateApproval || h.nowUTC();

  // Atualizar transação local
  const transactions = h.loadData('transactions.json');
  const storedData = transactions[transactionId] || transactions[externalId] || {};

  if (transactions[transactionId]) {
    transactions[transactionId].paid = true;
    transactions[transactionId].paidAt = approvedDate;
  }
  if (transactions[externalId]) {
    transactions[externalId].paid = true;
    transactions[externalId].paidAt = approvedDate;
  }

  h.saveData('transactions.json', transactions);

  // Enviar evento paid para Utmify
  const utmifyPayload = {
    orderId: transactionId || externalId || ('WH-' + Date.now()),
    platform: 'PixUp',
    paymentMethod: 'pix',
    status: 'paid',
    createdAt: storedData.createdAt || approvedDate,
    approvedDate,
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
      name: event.creditParty?.name || storedData.customerName || 'Kit ferramentas',
      email: event.creditParty?.email || storedData.customerEmail || 'doador@doacaoangola.com',
      phone: null,
      document: event.creditParty?.taxId || null,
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

  const utmResult = await h.sendUtmify(utmifyPayload);

  // Enviar Purchase para Facebook CAPI
  const purchaseEventId = 'pur_' + crypto.randomBytes(8).toString('hex');

  await h.sendFacebookEvent('Purchase', {
    event_id: purchaseEventId,
    value: amount,
    order_id: transactionId || externalId,
    email: event.creditParty?.email || storedData.customerEmail || null,
    name: event.creditParty?.name || storedData.customerName || null,
    phone: null,
    client_ip: storedData.clientIp || null,
    user_agent: storedData.clientUa || null,
    fbp: storedData.fbp || null,
    fbc: storedData.fbc || null,
    external_id: transactionId || externalId,
    source_url: storedData.sourceUrl || '',
  });

  return h.jsonResponse(res, { message: 'OK', utmify: utmResult, fb_event_id: purchaseEventId });
};
