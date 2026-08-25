const express = require('express');
const router = express.Router();
const { db, q } = require('../db');
const { requireLogin } = require('../auth');
const cartLib = require('../cart');
const newebpay = require('../newebpay');
const square = require('../square');
const currency = require('../currency');

// ---------- 購物車 ----------
router.get('/cart', (req, res) => {
  res.render('store/cart', { title: '購物車', cart: cartLib.getCart(req), total: cartLib.cartTotal(cartLib.getCart(req)) });
});

router.post('/cart/add', (req, res) => {
  const product = q.productById.get(parseInt(req.body.id, 10));
  if (!product || !product.is_active) return res.redirect('/product/' + req.body.id);
  // 加入購物車需先登入：未登入導向登入，登入後回到商品頁
  if (!req.session.user) {
    req.session.flash = '請先登入或註冊會員，才能將商品加入購物車';
    return res.redirect('/login?next=' + encodeURIComponent('/product/' + product.id));
  }
  const r = cartLib.addToCart(req, product, req.body.qty, req.body.type, req.body.agreed);
  if (!r.ok) {
    req.session.flash = r.msg;
    return res.redirect('/cart');
  }
  res.redirect('/cart');
});

router.post('/cart/update', (req, res) => {
  const r = cartLib.setCartQty(req, parseInt(req.body.id, 10), parseInt(req.body.qty, 10), req.body.type);
  if (!r.ok) req.session.flash = r.msg;
  res.redirect('/cart');
});

router.post('/cart/remove', (req, res) => {
  cartLib.removeFromCart(req, parseInt(req.body.id, 10), req.body.type);
  res.redirect('/cart');
});

// ---------- 結帳 ----------
function shippingFeeFor(method, subtotal) {
  if (!method) return 0;
  if (method.free_threshold > 0 && subtotal >= method.free_threshold) return 0;
  return method.fee;
}

function activeShippingMethods() {
  return db.prepare('SELECT * FROM shipping_methods WHERE is_active = 1 ORDER BY sort, id').all();
}

const REGION_LABELS = { tw: '台灣', jp: '日本', us: '美國', hk: '香港', kr: '韓國' };
const COUNTRY_TO_REGION = { '台灣': 'tw', '日本': 'jp', '美國': 'us', '香港': 'hk', '韓國': 'kr' };

// 暫不銷售之地區：香港／中國（保護原創設計版權，防盜版外流）
const BLOCKED_COUNTRIES = ['香港', '中國'];
function blockedMarket(country) {
  return BLOCKED_COUNTRIES.indexOf(String(country || '').trim()) !== -1;
}

// 金流分派：台灣 → 藍新 NewebPay；其他地區 → Square
function paymentProviderFor(memberCountry) {
  const region = COUNTRY_TO_REGION[memberCountry];
  return region === 'tw' ? 'newebpay' : 'square';
}

// Square 收款幣別：依地區對應；未知名地區一律美元
const REGION_CURRENCY = { tw: 'TWD', jp: 'JPY', us: 'USD', hk: 'HKD', kr: 'KRW' };
function squareCurrencyFor(memberCountry) {
  const region = COUNTRY_TO_REGION[memberCountry];
  return REGION_CURRENCY[region] || 'USD';
}

// 中文國家名稱 → ISO 3166-1 alpha-2（Apple Pay 需要）
const COUNTRY_ISO = { '台灣': 'TW', '日本': 'JP', '美國': 'US', '香港': 'HK', '韓國': 'KR' };
function countryIso(memberCountry) {
  return COUNTRY_ISO[memberCountry] || 'US';
}

router.get('/checkout', requireLogin, (req, res) => {
  const cart = cartLib.getCart(req);
  if (!cart.length) return res.redirect('/cart');
  const subtotal = cartLib.cartTotal(cart);

  // 依會員國家過濾配送方式；未分類國家顯示全部地區
  const member = db.prepare('SELECT country FROM users WHERE id = ?').get(req.session.user.id);
  if (blockedMarket(member && member.country)) {
    return res.status(403).render('store/error', {
      title: '暫不提供服務',
      message: '很抱歉，我們目前不對香港及中國地區銷售，以保護原創設計不被盜版。如有其他地區的購買需求，歡迎來信詢問。',
    });
  }
  const memberRegion = COUNTRY_TO_REGION[member && member.country];
  let methods = activeShippingMethods();
  if (memberRegion) {
    methods = methods.filter((m) => m.region === memberRegion);
  } else {
    // 未分類國家：不提供未銷售地區（香港／中國）的配送選項
    methods = methods.filter((m) => m.region !== 'hk' && m.region !== 'cn');
  }

  const picks = methods.map((m) => ({ ...m, effectiveFee: shippingFeeFor(m, subtotal) }));
  const freeShipping = methods.some((m) => m.free_threshold > 0 && subtotal >= m.free_threshold);
  // 依地區分組
  const groups = [];
  const order = ['tw', 'jp', 'us', 'hk', 'kr'];
  const map = new Map();
  for (const m of picks) {
    if (!map.has(m.region)) map.set(m.region, { region: m.region, label: REGION_LABELS[m.region] || m.region, items: [] });
    map.get(m.region).items.push(m);
  }
  for (const r of order) if (map.has(r)) groups.push(map.get(r));
  for (const [k, g] of map) if (!order.includes(k)) groups.push(g);
  const paymentProvider = paymentProviderFor(member && member.country);
  const squareConfig = square.getFrontendConfig();
  res.render('store/checkout', {
    title: '結帳', cart, subtotal, groups, freeShipping, memberCountry: (member && member.country) || '',
    paymentProvider, squareConfig, squareConfigured: square.isConfigured(),
  });
});

router.post('/checkout', requireLogin, (req, res) => {
  const member = db.prepare('SELECT country FROM users WHERE id = ?').get(req.session.user.id);
  if (blockedMarket(member && member.country)) {
    return res.status(403).render('store/error', {
      title: '暫不提供服務',
      message: '很抱歉，我們目前不對香港及中國地區銷售，以保護原創設計不被盜版。如有其他地區的購買需求，歡迎來信詢問。',
    });
  }
  const cart = cartLib.getCart(req);
  if (!cart.length) return res.redirect('/cart');
  const subtotal = cartLib.cartTotal(cart);

  const methodId = parseInt(req.body.shipping_method, 10);
  const method = db.prepare('SELECT * FROM shipping_methods WHERE id = ? AND is_active = 1').get(methodId);
  if (!method) {
    req.session.flash = '請選擇配送方式';
    return res.redirect('/checkout');
  }
  const shipping = { name: method.name, fee: shippingFeeFor(method, subtotal) };

  const r = cartLib.createOrder(req, req.body.remark, shipping);
  if (!r.ok) {
    req.session.flash = r.msg;
    return res.redirect('/cart');
  }

  const paymentProvider = paymentProviderFor(member && member.country);

  if (paymentProvider === 'square') {
    // Square：內崁信用卡表單，金額以當地貨幣計
    const currencyCode = squareCurrencyFor(member && member.country);
    const rate = currency.fxFactor(currencyCode);
    const localAmount = Math.round(Number(r.total) * rate);
    const amountMinor = currencyCode === 'JPY' ? localAmount : Math.round(localAmount * 100);
    const frontend = square.getFrontendConfig();
    req.session.pendingSquareOrder = { orderNo: r.orderNo, currency: currencyCode, amountMinor, amountLocal: localAmount, country: (member && member.country) || '' };
    return res.render('store/square_pay', {
      title: '付款',
      orderNo: r.orderNo,
      totalNtd: r.total,
      currencyCode,
      amountMinor,
      amountLocal: localAmount,
      countryCode: countryIso(member && member.country),
      squareConfig: frontend,
      squareConfigured: square.isConfigured(),
      form: null,
    });
  }

  // NewebPay（台灣）：以隱藏表單導向藍新付款頁
  const memberInfo = db.prepare('SELECT email FROM users WHERE id = ?').get(req.session.user.id);
  const itemNames = cart.map((i) => `${i.title} x ${i.qty}`).join('#');
  const base = process.env.BASE_URL || `${req.protocol}://${req.get('host')}`;
  const form = newebpay.buildPaymentForm({
    orderNo: r.orderNo,
    amount: Math.round(r.total),
    itemName: itemNames,
    tradeDesc: 'Zipangu日盤古紙木藝創訂單',
    email: (memberInfo && memberInfo.email) || '',
    returnUrl: `${base}/checkout/return`,
    notifyUrl: `${base}/checkout/newebpay/notify`,
    clientBackUrl: `${base}/checkout/return?order=${r.orderNo}`,
  });
  return res.render('store/paygate', { title: '前往付款', form });
});

// 藍新伺服器對伺服器通知（Status=SUCCESS 且 TradeStatus=0 代表付款成功）
function markPaidFromTradeInfo(orderId, result) {
  const r = result && result.Result;
  const payTime = (r && r.PayTime) || new Date().toISOString().slice(0, 19).replace('T', ' ');
  db.prepare("UPDATE orders SET status = 'paid', payment_trade_no = ?, payment_date = ? WHERE id = ?")
    .run((r && r.TradeNo) || '', payTime, orderId);
}

// TradeInfo 解密後解析付款結果；成功回傳 true
function parseNewebPayResult(TradeInfo, TradeSha) {
  if (!newebpay.verifyTradeSha(TradeInfo, TradeSha)) return null;
  let result;
  try {
    result = JSON.parse(newebpay.aesDecrypt(TradeInfo));
  } catch (e) {
    return null;
  }
  return result;
}

router.post('/checkout/newebpay/notify', (req, res) => {
  const { Status, TradeInfo, TradeSha } = req.body || {};
  try {
    const result = parseNewebPayResult(TradeInfo, TradeSha);
    if (!result) {
      console.error('[NewebPay] TradeSha 驗證或解密失敗');
      return res.status(400).send('0|TradeSha 驗證失敗');
    }
    const merchantOrderNo = result.Result && result.Result.MerchantOrderNo;
    const order = db.prepare('SELECT * FROM orders WHERE order_no = ?').get(merchantOrderNo || '');
    if (!order) return res.status(404).send('0|訂單不存在');
    if (String(Status) === 'SUCCESS' && String(result.Result && result.Result.TradeStatus) === '0') {
      markPaidFromTradeInfo(order.id, result);
      console.log(`[NewebPay] 訂單 ${order.order_no} 已付款 NT$${Math.round(order.total)}`);
    }
    res.send('1|OK');
  } catch (e) {
    console.error('[NewebPay] notify error:', e);
    res.status(500).send('0|系統錯誤');
  }
});

// Square 付款：前端 tokenize 後送 source_id，後端完成請款
router.post('/checkout/square/pay', requireLogin, async (req, res) => {
  const pending = req.session.pendingSquareOrder;
  const orderNo = String(req.body.orderNo || '');
  if (!pending || pending.orderNo !== orderNo) {
    return res.status(400).json({ ok: false, message: '訂單資訊不存在或已失效，請重新結帳' });
  }
  const order = db.prepare('SELECT * FROM orders WHERE order_no = ? AND user_id = ?').get(orderNo, req.session.user.id);
  if (!order) return res.status(404).json({ ok: false, message: '查無此訂單' });
  if (order.status === 'paid') {
    delete req.session.pendingSquareOrder;
    return res.json({ ok: true, already: true, receiptUrl: '' });
  }
  const sourceId = String(req.body.source_id || '');
  if (!sourceId) return res.status(400).json({ ok: false, message: '缺少付款卡號資料' });
  const result = await square.createPayment({
    sourceId,
    amountMinor: pending.amountMinor,
    currency: pending.currency,
    orderNo,
  });
  if (!result.ok) {
    return res.status(result.status || 500).json({ ok: false, message: result.message });
  }
  db.prepare("UPDATE orders SET status = 'paid', payment_trade_no = ?, payment_date = ? WHERE id = ?")
    .run(result.paymentId || '', new Date().toISOString().slice(0, 19).replace('T', ' '), order.id);
  delete req.session.pendingSquareOrder;
  res.json({ ok: true, already: false, paymentId: result.paymentId, receiptUrl: result.receiptUrl || '' });
});

// Square Webhook：付款狀態變更通知（選擇性；主要以 createPayment 即時結果為主）
router.post('/checkout/square/webhook', (req, res) => {
  const data = req.body;
  const event = data && (data.type || '');
  const payment = data && data.data && data.data.object && data.data.object.payment;
  if (event === 'payment.completed' && payment) {
    try {
      const order = db.prepare('SELECT * FROM orders WHERE payment_trade_no = ?').get(payment.id);
      if (order && String(payment.status) === 'COMPLETED') {
        db.prepare("UPDATE orders SET status = 'paid', payment_date = ? WHERE id = ?")
          .run(new Date().toISOString().slice(0, 19).replace('T', ' '), order.id);
      }
    } catch (e) {
      console.error('[Square] webhook error:', e);
    }
  }
  res.send('OK');
});

// 買家付款完成返回商店（藍新以 POST 將付款結果送回 ReturnURL；亦保留 GET 供 ClientBack 使用）
router.all('/checkout/return', requireLogin, (req, res) => {
  const body = req.method === 'POST' ? req.body : req.query;
  let order = null;
  // 藍新前台回傳：帶 Status / TradeInfo / TradeSha，驗證並依 MerchantOrderNo 取得訂單
  if (body && body.TradeInfo && body.TradeSha) {
    const result = parseNewebPayResult(body.TradeInfo, body.TradeSha);
    const merchantOrderNo = result && result.Result && result.Result.MerchantOrderNo;
    if (merchantOrderNo) {
      order = db.prepare('SELECT * FROM orders WHERE order_no = ?').get(merchantOrderNo);
      if (order && order.user_id === req.session.user.id && String(body.Status) === 'SUCCESS' && String(result.Result && result.Result.TradeStatus) === '0') {
        markPaidFromTradeInfo(order.id, result);
      }
    }
  }
  if (!order && body.order) {
    order = db.prepare('SELECT * FROM orders WHERE order_no = ? AND user_id = ?').get(body.order, req.session.user.id);
  }
  if (!order) return res.status(404).render('store/error', { title: '找不到訂單', message: '查無此訂單' });
  const downloads = order.status === 'paid' ? cartLib.orderDownloadItems(order) : [];
  res.render('store/result', { title: '付款結果', order, success: order.status === 'paid', downloads });
});

module.exports = router;
