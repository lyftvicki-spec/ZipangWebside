const crypto = require('node:crypto');
require('dotenv').config();

// 藍新金流 (NewebPay) MPG SDK
// 官方規格: https://www.newebpay.com/website/Page/content/download_api
// 測試環境串接網址: https://ccore.newebpay.com/MPG/mpg_gateway
// 正式環境串接網址: https://core.newebpay.com/MPG/mpg_gateway
const MODE = process.env.NEWEBPAY_MODE || 'stage';

const ENVIRONMENTS = {
  stage: {
    gateway: 'https://ccore.newebpay.com/MPG/mpg_gateway',
  },
  production: {
    gateway: 'https://core.newebpay.com/MPG/mpg_gateway',
  },
};

function now() {
  const env = ENVIRONMENTS[MODE] || ENVIRONMENTS.stage;
  return {
    ...env,
    merchantId: process.env.NEWEBPAY_MERCHANT_ID || 'MS17361556',
    hashKey: process.env.NEWEBPAY_HASH_KEY || 'MCmYlwSGnG1bvT4x7cKPqJSWXuQFjgXd',
    hashIv: process.env.NEWEBPAY_HASH_IV || 'C5b72pgzdVZofYGP',
  };
}

// 組成 k=v&k=v 字串（跳過空值）
function genDataChain(obj) {
  return Object.entries(obj)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
}

// AES-256-CBC 加密（Key/IV 皆為 ASCII）
function aesEncrypt(plaintext) {
  const { hashKey, hashIv } = now();
  const cipher = crypto.createCipheriv('aes-256-cbc', Buffer.from(hashKey, 'ascii'), Buffer.from(hashIv, 'ascii'));
  return cipher.update(plaintext, 'utf8', 'hex') + cipher.final('hex');
}

// AES-256-CBC 解密（藍新 CBC 有 padding 問題，關閉自動 padding 後再 strip 控制字元）
function aesDecrypt(encrypted) {
  const { hashKey, hashIv } = now();
  const decipher = crypto.createDecipheriv('aes-256-cbc', Buffer.from(hashKey, 'ascii'), Buffer.from(hashIv, 'ascii'));
  decipher.setAutoPadding(false);
  const plain = decipher.update(encrypted, 'hex', 'utf8') + decipher.final('utf8');
  return plain.replace(/[\x00-\x20]+/g, '');
}

// 產生 TradeSha = SHA256( HashKey=...&{TradeInfo}&HashIV=... ) 大寫 hex
function shaEncrypt(tradeInfo) {
  const { hashKey, hashIv } = now();
  return crypto
    .createHash('sha256')
    .update(`HashKey=${hashKey}&${tradeInfo}&HashIV=${hashIv}`)
    .digest('hex')
    .toUpperCase();
}

// 驗證藍新回傳的 TradeSha
function verifyTradeSha(tradeInfo, tradeSha) {
  if (!tradeInfo || !tradeSha) return false;
  return shaEncrypt(tradeInfo) === tradeSha;
}

// 建立送出到藍新的付款表單參數
function buildPaymentForm({ orderNo, amount, itemName, tradeDesc, email, returnUrl, notifyUrl, clientBackUrl }) {
  const data = {
    MerchantID: now().merchantId,
    RespondType: 'JSON',
    TimeStamp: Math.floor(Date.now() / 1000),
    Version: '2.0',
    MerchantOrderNo: orderNo,
    Amt: Math.round(amount),
    ItemDesc: (tradeDesc || itemName || 'Zipangu日盤古紙木藝創訂單').slice(0, 50),
    Email: email || '',
    LoginType: 0,
    // 填寫 TradeLimit 後 ReturnURL / NotifyURL 即不受 80/443 限制（可用本機測試）
    TradeLimit: 600,
    ReturnURL: returnUrl,
    NotifyURL: notifyUrl,
    ClientBackURL: clientBackUrl,
  };
  const TradeInfo = aesEncrypt(genDataChain(data));
  const TradeSha = shaEncrypt(TradeInfo);
  return {
    url: now().gateway,
    params: {
      MerchantID: now().merchantId,
      TradeInfo,
      TradeSha,
      Version: '2.0',
    },
  };
}

module.exports = { buildPaymentForm, shaEncrypt, aesDecrypt, aesEncrypt, verifyTradeSha, getMode: () => MODE };