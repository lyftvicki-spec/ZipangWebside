const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const router = express.Router();
const { db } = require('../db');
const { requireLogin } = require('../auth');
const cartLib = require('../cart');

router.get('/account', requireLogin, (req, res) => {
  const orders = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC').all(req.session.user.id);
  const files = db.prepare(`
    SELECT p.id AS product_id, p.title,
           (SELECT COUNT(*) FROM product_files pf WHERE pf.product_id = p.id) AS file_count,
           MAX(o.payment_date) AS last_payment_date
    FROM orders o
    JOIN order_items oi ON oi.order_id = o.id
    JOIN products p ON p.id = oi.product_id
    WHERE o.user_id = ? AND o.status = 'paid'
      AND EXISTS (SELECT 1 FROM product_files pf WHERE pf.product_id = p.id)
      AND (p.is_digital = 1 OR oi.type = 'download')
    GROUP BY p.id
    ORDER BY o.created_at DESC
  `).all(req.session.user.id);
  const now = Date.now();
  for (const f of files) {
    const deadline = cartLib.dlDeadline({ payment_date: f.last_payment_date });
    f.deadline = deadline;
    f.expired = !deadline || deadline.getTime() < now;
  }
  // 若是設計師，顯示其可自行填寫的聯絡資料
  const designer = db.prepare('SELECT * FROM designers WHERE LOWER(email) = ?').get(String(req.session.user.email || '').toLowerCase());
  res.render('account/index', { title: '我的帳戶', orders, files, designer });
});

// 設計師自行更新自己的 LINE / Instagram 連結
router.post('/account/designer-contact', requireLogin, (req, res) => {
  const email = String(req.session.user.email || '').toLowerCase();
  const designer = db.prepare('SELECT id FROM designers WHERE LOWER(email) = ?').get(email);
  if (!designer) {
    req.session.flash = '找不到符合此帳號的設計師資料';
    return res.redirect('/account');
  }
  const lineUrl = String(req.body.line_url || '').trim();
  const instagramUrl = String(req.body.instagram_url || '').trim();
  db.prepare('UPDATE designers SET line_url = ?, instagram_url = ? WHERE id = ?').run(lineUrl, instagramUrl, designer.id);
  req.session.flash = '聯絡資料已更新';
  res.redirect('/account');
});

router.get('/account/orders', requireLogin, (req, res) => {
  const orders = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC').all(req.session.user.id);
  const itemsByOrder = {};
  const downloadsByOrder = {};
  for (const o of orders) {
    itemsByOrder[o.id] = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(o.id);
    downloadsByOrder[o.id] = o.status === 'paid' ? cartLib.orderDownloadItems(o) : [];
  }
  res.render('account/orders', { title: '我的訂單', orders, itemsByOrder, downloadsByOrder });
});

// 可下載的訂單（驗證購買資格與下載期限）
function getEligibleOrder(userId, productId) {
  const order = db.prepare(`
    SELECT o.id AS order_id, o.payment_date, o.created_at
    FROM orders o
    JOIN order_items oi ON oi.order_id = o.id
    JOIN products p ON p.id = oi.product_id
    WHERE o.user_id = ? AND o.status = 'paid' AND oi.product_id = ?
      AND (p.is_digital = 1 OR oi.type = 'download')
    LIMIT 1
  `).get(userId, productId);
  if (!order) return { error: 403, title: '尚未購買', message: '請先完成此商品（電子檔下載）的付款後才能下載' };
  const deadline = cartLib.dlDeadline(order);
  if (deadline && deadline.getTime() < Date.now()) {
    return { error: 403, title: '下載已逾期', message: '此電子檔的下載期限為付款後 3 個月內，目前已超過期限，請聯繫賣家' };
  }
  return { order, deadline };
}

// 下載頁：列出此商品的電子檔清單
router.get('/account/download/:productId', requireLogin, (req, res) => {
  const productId = parseInt(req.params.productId, 10);
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
  const files = db.prepare('SELECT id, file_name, file_size FROM product_files WHERE product_id = ? ORDER BY id').all(productId);
  if (!product || files.length === 0) {
    return res.status(404).render('store/error', { title: '無法下載', message: '此商品沒有提供電子檔' });
  }
  const eligible = getEligibleOrder(req.session.user.id, productId);
  if (eligible.error) {
    return res.status(eligible.error).render('store/error', { title: eligible.title, message: eligible.message });
  }
  res.render('account/download', {
    title: '電子檔下載',
    product,
    files,
    deadline: eligible.deadline,
    expired: eligible.deadline ? eligible.deadline.getTime() < Date.now() : false,
  });
});

// 下載單一電子檔
router.get('/download/:productId/:fileId', requireLogin, (req, res) => {
  const productId = parseInt(req.params.productId, 10);
  const fileId = parseInt(req.params.fileId, 10);
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
  const file = db.prepare('SELECT * FROM product_files WHERE id = ? AND product_id = ?').get(fileId, productId);
  if (!product || !file) {
    return res.status(404).render('store/error', { title: '無法下載', message: '此商品沒有提供電子檔' });
  }
  const eligible = getEligibleOrder(req.session.user.id, productId);
  if (eligible.error) {
    return res.status(eligible.error).render('store/error', { title: eligible.title, message: eligible.message });
  }
  const abs = path.join(__dirname, '..', '..', 'uploads', 'files', file.file_path);
  if (!fs.existsSync(abs)) {
    return res.status(404).render('store/error', { title: '檔案遺失', message: '電子檔不存在，請聯繫賣家' });
  }
  db.prepare('INSERT INTO downloads (user_id, order_id, product_id) VALUES (?, ?, ?)')
    .run(req.session.user.id, eligible.order.order_id, productId);
  res.download(abs, file.file_name || file.file_path);
});

// 電子檔下載（相容：下載主要電子檔）
router.get('/download/:productId', requireLogin, (req, res) => {
  const productId = parseInt(req.params.productId, 10);
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
  const file = db.prepare('SELECT * FROM product_files WHERE product_id = ? ORDER BY id LIMIT 1').get(productId);
  if (!product || !file) {
    return res.status(404).render('store/error', { title: '無法下載', message: '此商品沒有提供電子檔' });
  }
  const eligible = getEligibleOrder(req.session.user.id, productId);
  if (eligible.error) {
    return res.status(eligible.error).render('store/error', { title: eligible.title, message: eligible.message });
  }
  const abs = path.join(__dirname, '..', '..', 'uploads', 'files', file.file_path);
  if (!fs.existsSync(abs)) {
    return res.status(404).render('store/error', { title: '檔案遺失', message: '電子檔不存在，請聯繫賣家' });
  }
  db.prepare('INSERT INTO downloads (user_id, order_id, product_id) VALUES (?, ?, ?)')
    .run(req.session.user.id, eligible.order.order_id, productId);
  res.download(abs, file.file_name || file.file_path);
});

module.exports = router;
