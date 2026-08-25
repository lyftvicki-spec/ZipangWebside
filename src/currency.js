// 幣別偵測與匯率換算（僅前台顯示用，結帳仍以台幣計算）

const CURRENCY_BY_LANG = {
  'zh-tw': 'TWD', 'zh-hk': 'HKD',
  'en': 'USD', // 英文瀏覽器一律美金
  'ja': 'JPY', 'ko': 'KRW',
  'de': 'EUR', 'fr': 'EUR', 'it': 'EUR', 'es': 'EUR', 'nl': 'EUR', 'pt': 'EUR',
  'pt-br': 'BRL', 'vi': 'VND', 'th': 'THB', 'ms': 'MYR', 'id': 'IDR',
  'ru': 'RUB', 'tr': 'TRY', 'tl': 'PHP', 'hi': 'INR',
};

const FALLBACK_RATES = {
  USD: 0.031, JPY: 4.9, EUR: 0.027, GBP: 0.023, KRW: 43.5, HKD: 0.24,
  AUD: 0.045, CAD: 0.042, SGD: 0.041, NZD: 0.05, MYR: 0.14, THB: 1.06, VND: 780,
  IDR: 490, PHP: 1.78, INR: 2.6, RUB: 2.9, TRY: 1.05, BRL: 0.17,
};

let rates = null;

function detectCurrency(acceptLang) {
  const first = String(acceptLang || '').split(',')[0];
  const tag = (first || '').split(';')[0].trim().toLowerCase();
  if (!tag) return 'TWD';
  return CURRENCY_BY_LANG[tag] || CURRENCY_BY_LANG[tag.split('-')[0]] || 'TWD';
}

async function refresh() {
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/TWD', { signal: AbortSignal.timeout(8000) });
    const j = await res.json();
    if (j && j.result === 'success' && j.rates) rates = j.rates;
  } catch (e) { /* 保留舊匯率 */ }
}

function getRate(code) {
  if (code === 'TWD') return 1;
  if (rates && rates[code]) return rates[code];
  if (FALLBACK_RATES[code]) return FALLBACK_RATES[code];
  return 1;
}

function fxFactor(code) {
  return code === 'TWD' ? 1 : getRate(code);
}

function fmtPrice(ntd, code) {
  const v = Number(ntd) || 0;
  if (code === 'TWD') return 'NT$ ' + v;
  return new Intl.NumberFormat('zh-TW', { style: 'currency', currency: code }).format(v * fxFactor(code));
}

refresh();
setInterval(refresh, 6 * 60 * 60 * 1000);

module.exports = { detectCurrency, getRate, fxFactor, fmtPrice };
