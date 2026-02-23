const fetch = require('node-fetch');
const crypto = require('crypto');
const h = require('./_helpers');

module.exports = async (req, res) => {
  if (h.handleOptions(req, res)) return;

  if (req.method !== 'POST') {
    return h.jsonResponse(res, { error: 'Método não permitido' }, 405);
  }

  // Verificar se a API PIX está ativa
  const settings = h.loadData('settings.json');
  const pixApiEnabled = settings.pixApiEnabled !== undefined ? settings.pixApiEnabled : true;

  if (!pixApiEnabled) {
    return h.jsonResponse(res, { error: 'API PIX temporariamente desativada' }, 503);
  }

  const input = req.body || {};
  const amount = input.amount;

  if (!amount || isNaN(amount) || parseFloat(amount) <= 0) {
    return h.jsonResponse(res, { error: 'Valor inválido' }, 400);
  }

  const amountFloat = parseFloat(amount);
  const trackingParams = input.trackingParams || {};
  const customerName = input.customerName || 'Kit ferramentas';
  const customerEmail = input.customerEmail || 'doador@doacaoangola.com';
  const customerPhone = input.customerPhone || null;
  const customerDocument = input.customerDocument || null;

  // Capturar dados do browser
  let clientIp = req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || req.socket?.remoteAddress || '';
  if (clientIp.includes(',')) clientIp = clientIp.split(',')[0].trim();
  const clientUa = req.headers['user-agent'] || '';
  const fbp = input.fbp || null;
  const fbc = input.fbc || null;
  const eventId = input.event_id || ('ic_' + crypto.randomBytes(8).toString('hex'));
  const sourceUrl = input.source_url || '';

  // Obter token PixUp
  const token = await h.getAccessToken();
  if (!token) {
    return h.jsonResponse(res, { error: 'Erro ao obter token PixUp' }, 500);
  }

  const externalId = 'DOA-' + Date.now() + Math.floor(Math.random() * 900 + 100);
  const createdAt = h.nowUTC();

  // Webhook URL
  const protocol = req.headers['x-forwarded-proto'] || 'https';
  const host = req.headers['host'];
  const webhookUrl = `${protocol}://${host}/api/webhook-pixup`;

  // Gerar QR Code PIX via PixUp
  const pixBody = {
    amount: amountFloat,
    external_id: externalId,
    postbackUrl: webhookUrl,
    payerQuestion: 'Doação Humanitária Angola',
    payer: {
      name: customerName,
      document: customerDocument || h.gerarCPFAleatorio()
    }
  };

  const pixResponse = await fetch('https://api.pixupbr.com/v2/pix/qrcode', {
    method: 'POST',
    headers: {
      'accept': 'application/json',
      'content-type': 'application/json',
      'Authorization': 'Bearer ' + token
    },
    body: JSON.stringify(pixBody)
  });

  const pixData = await pixResponse.json();

  if (pixResponse.status < 200 || pixResponse.status >= 300 || !pixData) {
    return h.jsonResponse(res, { error: 'Erro na API PixUp', details: pixData }, pixResponse.status || 500);
  }

  // Salvar transação
  const transactions = h.loadData('transactions.json');
  const transactionData = {
    transactionId: pixData.transactionId,
    externalId,
    createdAt,
    amountFloat,
    trackingParams,
    customerName,
    customerEmail,
    paid: false,
    expired: false,
    paidAt: null,
    fbp,
    fbc,
    clientIp,
    clientUa,
    sourceUrl,
    eventId,
  };

  transactions[pixData.transactionId] = transactionData;
  transactions[externalId] = transactionData;
  h.saveData('transactions.json', transactions);

  // QR Code image
  const qrImageUrl = 'https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=' + encodeURIComponent(pixData.qrcode);

  // ─── Enviar evento waiting_payment para Utmify ─────────────────────────────
  const amountInCents = Math.round(amountFloat * 100);
  const utmifyPayload = {
    orderId: pixData.transactionId || externalId,
    platform: 'PixUp',
    paymentMethod: 'pix',
    status: 'waiting_payment',
    createdAt,
    approvedDate: null,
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
      name: customerName,
      email: customerEmail,
      phone: customerPhone || null,
      document: customerDocument || null,
      country: 'BR',
      ip: clientIp
    },
    trackingParameters: {
      utm_source: trackingParams.utm_source || null,
      utm_campaign: trackingParams.utm_campaign || null,
      utm_medium: trackingParams.utm_medium || null,
      utm_content: trackingParams.utm_content || null,
      utm_term: trackingParams.utm_term || null,
    },
    commission: {
      totalPriceInCents: amountInCents,
      gatewayFeeInCents: 0,
      userCommissionInCents: amountInCents
    },
    isTest: false
  };

  await h.sendUtmify(utmifyPayload);

  // ─── Enviar InitiateCheckout para Facebook CAPI ────────────────────────────
  await h.sendFacebookEvent('InitiateCheckout', {
    event_id: eventId,
    value: amountFloat,
    order_id: pixData.transactionId || externalId,
    email: customerEmail,
    name: customerName,
    phone: customerPhone,
    client_ip: clientIp,
    user_agent: clientUa,
    fbp,
    fbc,
    external_id: pixData.transactionId || externalId,
    source_url: sourceUrl,
  });

  return h.jsonResponse(res, {
    transactionId: pixData.transactionId,
    externalId,
    createdAt,
    status: pixData.status,
    amount: pixData.amount,
    qrcode: pixData.qrcode,
    qrImageUrl,
    dueDate: pixData.calendar?.dueDate || null,
    eventId,
  });
};
