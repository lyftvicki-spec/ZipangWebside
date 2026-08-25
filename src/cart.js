const { db } = require('./db');
const { addCalendarMonths } = require('./download-expiry');

// 購物車存放在 session，格式: { productId: { id, title, price, qty, is_digital, stock } }

function getCart(req) {
  return req.session.cart || [];
}

function addToCart(req, product, qty, type, agreed) {
  qty = Math.max(1, parseInt(qty, 10) || 1);
  type = type === 'download' ? 'download' : 'physical';
  const isDigital = type === 'download' || product.is_digital === 1;
  if (isDigital) {
    if (!(product.download_price > 0)) {
      return { ok: false, msg: '此商品未提供電子檔下載' };
    }
    if (agreed !== '1' && agreed !== 'on' && agreed !== 'true') {
      return { ok: false, msg: '請先勾選同意電子檔版權聲明與使用規範' };
    }
  }
  const price = isDigital ? product.download_price : product.price;
  const cart = getCart(req);
  const key = product.id + ':' + type;
  const existing = cart.find((i) => (i.id + ':' + (i.type || 'physical')) === key);
  if (existing) {
    if (!isDigital && existing.qty + qty > product.stock) return { ok: false, msg: '庫存不足' };
    existing.qty += qty;
  } else {
    if (!isDigital && qty > product.stock) return { ok: false, msg: '庫存不足' };
    cart.push({ id: product.id, type, title: product.title, price, qty, is_digital: isDigital ? 1 : 0, stock: product.stock });
  }
  req.session.cart = cart;
  return { ok: true };
}

function setCartQty(req, productId, qty, type) {
  const cart = getCart(req);
  const key = productId + ':' + (type === 'download' ? 'download' : 'physical');
  const item = cart.find((i) => (i.id + ':' + (i.type || 'physical')) === key);
  if (!item) return { ok: false, msg: '購物車內無此商品' };
  qty = parseInt(qty, 10);
  if (qty < 1) return removeFromCart(req, productId, type);
  if (!item.is_digital && qty > item.stock) return { ok: false, msg: '庫存不足' };
  item.qty = qty;
  req.session.cart = cart;
  return { ok: true };
}

function removeFromCart(req, productId, type) {
  const key = productId + ':' + (type === 'download' ? 'download' : 'physical');
  req.session.cart = getCart(req).filter((i) => (i.id + ':' + (i.type || 'physical')) !== key);
  return { ok: true };
}

function cartTotal(cart) {
  return cart.reduce((sum, i) => sum + i.price * i.qty, 0);
}

// 電子檔下載期限：付款後 3 個月內有效
const DL_VALID_MONTHS = 3;

function dlDeadline(order) {
  const base = order.payment_date || order.created_at;
  if (!base) return null;
  const d = new Date(base);
  if (isNaN(d.getTime())) return null;
  return addCalendarMonths(d, DL_VALID_MONTHS);
}

// 訂單中可下載的項目（含下載期限與檔案清單）
function orderDownloadItems(order) {
  const items = db.prepare(`
    SELECT oi.id, oi.product_id, oi.title, oi.price, oi.type, p.is_digital AS p_digital
    FROM order_items oi JOIN products p ON p.id = oi.product_id
    WHERE oi.order_id = ?
  `).all(order.id);
  const deadline = dlDeadline(order);
  return items
    .filter((i) => i.type === 'download' || i.p_digital === 1)
    .map((i) => {
      const files = db.prepare('SELECT id, file_name, file_size FROM product_files WHERE product_id = ? ORDER BY id').all(i.product_id);
      return {
        id: i.id,
        product_id: i.product_id,
        title: i.title,
        price: i.price,
        files,
        fileCount: files.length,
        deadline,
        expired: deadline ? deadline.getTime() < Date.now() : false
      };
    })
    .filter((i) => i.fileCount > 0);
}

// 建立訂單並扣庫存（數位商品不扣）
function createOrder(req, remark, shipping) {
  const cart = getCart(req);
  if (!cart.length) return { ok: false, msg: '購物車是空的' };
  const subtotal = cartTotal(cart);
  const shippingName = (shipping && shipping.name) || '';
  const shippingFee = shipping && shipping.fee >= 0 ? shipping.fee : 0;
  const total = subtotal + shippingFee;
  const now = new Date();
  const orderNo = 'A' + now.getFullYear() +
    String(now.getMonth() + 1).padStart(2, '0') +
    String(now.getDate()).padStart(2, '0') +
    String(now.getHours()).padStart(2, '0') +
    String(now.getMinutes()).padStart(2, '0') +
    String(now.getSeconds()).padStart(2, '0') + String(now.getMilliseconds()).padStart(3, '0');

  const insertOrder = db.prepare('INSERT INTO orders (order_no, user_id, total, remark, shipping_method, shipping_fee) VALUES (?, ?, ?, ?, ?, ?)');
  const insertItem = db.prepare('INSERT INTO order_items (order_id, product_id, title, price, qty, type) VALUES (?, ?, ?, ?, ?, ?)');
  const decStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?');

  const orderId = insertOrder.run(orderNo, req.session.user.id, total, remark || '', shippingName, shippingFee).lastInsertRowid;

  for (const item of cart) {
    insertItem.run(orderId, item.id, item.title, item.price, item.qty, item.type || 'physical');
    if (!item.is_digital) decStock.run(item.qty, item.id);
  }

  req.session.cart = [];
  return { ok: true, orderId, orderNo, total };
}

module.exports = { getCart, addToCart, setCartQty, removeFromCart, cartTotal, createOrder, dlDeadline, orderDownloadItems };
