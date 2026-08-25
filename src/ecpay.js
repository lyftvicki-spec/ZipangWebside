const crypto = require('node:crypto');
require('dotenv').config();

// 綠界金流 SDK
// 官方規格: https://developers.ecpay.com.tw/
const MODE = process.env.ECPAY_MODE || 'stage';

const ENVIRONMENTS = {
  stage: {
    paymentUrl: 'https://payment-stage.ecpay.com.tw/Cashier/AioCheckOut/V5',
  },
  production: {
    paymentUrl: 'https://payment.ecpay.com.tw/Cashier/AioCheckOut/V5',
  },
};

function now() {
  const env = ENVIRONMENTS[MODE] || ENVIRONMENTS.stage;
  return {
    ...env,
    merchantId: process.env.ECPAY_MERCHANT_ID || '2000132',
    hashKey: process.env.ECPAY_HASH_KEY || '5294y06JbISpM5x9',
    hashIv: process.env.ECPAY_HASH_IV || 'v77hoKGq4kWxNNIS',
  };
}

// 產生 CheckMacValue
function generateCheckMacValue(params) {
  const keys = Object.keys(params)
    .filter((k) => k !== 'CheckMacValue' && params[k] !== '')
    .sort();
  const str = keys
    .map((k) => `${k}=${encodeURIComponent(params[k])}`)
    .join('&');
  const raw = `HashKey=${now().hashKey}&${str}&HashIV=${now().hashIv}`;
  const encoded = encodeURIComponent(raw).toLowerCase();
  return crypto.createHash('md5').update(encoded).digest('hex');
}

// 建立送出到綠界的付款表單參數
function buildPaymentForm({ orderNo, amount, itemName, tradeDesc, returnUrl, clientBackUrl }) {
  const params = {
    MerchantID: now().merchantId,
    MerchantTradeNo: orderNo,
    MerchantTradeDate: localNow(),
    PaymentType: 'aio',
    TotalAmount: amount,
    TradeDesc: (tradeDesc || 'Zipangu日盤古紙木藝創商品').slice(0, 200),
    ItemName: itemName.slice(0, 200),
    ReturnURL: returnUrl,          // 伺服器對伺服器通知(綠界通知後端)
    ClientBackURL: clientBackUrl,  // 買家付款完成返回商店
    ChoosePayment: 'ALL',
    EncryptType: 1,
    OrderResultURL: '',            // 保留空字串給綠界, 透過 ClientBackURL 回商店
  };
  params.CheckMacValue = generateCheckMacValue(params);
  return { url: now().paymentUrl, params };
}

// 產生「yyyy/MM/dd HH:mm:ss」本地時間
function localNow() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// 驗證綠界回傳的 CheckMacValue
function verifyNotify(params) {
  const checkValue = params.CheckMacValue;
  const calc = generateCheckMacValue(params);
  return checkValue && checkValue.toLowerCase() === calc.toLowerCase();
}

module.exports = { buildPaymentForm, verifyNotify, generateCheckMacValue, getMode: () => MODE };
