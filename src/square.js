// Square 金流 SDK
// 官網文件: https://developer.squareup.com/docs/web-payments/overview
// 支援 Web Payments（內崁信用卡表單）：
//   - 前端使用 Square Web Payments SDK 取得 nonce (source_id)
//   - 後端呼叫 Payments API 完成請款
require('dotenv').config();

const MODE = process.env.SQUARE_MODE || 'sandbox';

const ENVIRONMENTS = {
  sandbox: {
    baseUrl: 'https://connect.squareupsandbox.com',
    webPaymentsUrl: 'https://sandbox.web.squarecdn.com',
  },
  production: {
    baseUrl: 'https://connect.squareup.com',
    webPaymentsUrl: 'https://web.squarecdn.com',
  },
};

function now() {
  const env = ENVIRONMENTS[MODE] || ENVIRONMENTS.sandbox;
  return {
    ...env,
    accessToken: process.env.SQUARE_ACCESS_TOKEN || '',
    locationId: process.env.SQUARE_LOCATION_ID || '',
    applicationId: process.env.SQUARE_APPLICATION_ID || '',
    webhookSignatureKey: process.env.SQUARE_WEBHOOK_SIGNATURE_KEY || '',
  };
}

function isConfigured() {
  const c = now();
  return !!(c.accessToken && c.locationId && c.applicationId);
}

function getFrontendConfig() {
  const c = now();
  return {
    applicationId: c.applicationId,
    locationId: c.locationId,
    webPaymentsUrl: c.webPaymentsUrl,
    mode: MODE,
  };
}

// 建立付款：source_id 為前端 Web Payments SDK tokenize 得到的 nonce
async function createPayment({ sourceId, amountMinor, currency, idempotencyKey, orderNo }) {
  if (!isConfigured()) {
    return { ok: false, status: 503, message: 'Square 尚未設定完成（缺少 Access Token / Location ID / Application ID）' };
  }
  const body = {
    source_id: sourceId,
    idempotency_key: idempotencyKey || `ord-${orderNo}-${Date.now()}`,
    amount_money: { amount: amountMinor, currency },
    reference_id: orderNo || '',
    autocomplete: true,
  };
  if (now().locationId) body.location_id = now().locationId;
  try {
    const res = await fetch(`${now().baseUrl}/v2/payments`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${now().accessToken}`,
        'Square-Version': '2024-11-20',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) {
      const err = (data.errors || []).map((e) => e.detail || e.code).join('; ') || JSON.stringify(data);
      return { ok: false, status: res.status, message: `Square 付款失敗：${err}` };
    }
    const payment = data.payment || {};
    const approved = payment.status === 'COMPLETED' || payment.status === 'APPROVED';
    return {
      ok: approved,
      status: res.status,
      paymentId: payment.id,
      statusDetail: payment.status,
      receiptUrl: payment.receipt_url || '',
    };
  } catch (e) {
    return { ok: false, status: 500, message: `Square API 連線失敗：${e.message}` };
  }
}

module.exports = { getMode: () => mode, isConfigured, getFrontendConfig, createPayment };
