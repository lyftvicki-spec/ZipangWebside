const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync('J:/My Website/data/store.db');
const u = db.prepare('SELECT id FROM users WHERE email=?').get('vickihoho@gmail.com');
if (!u) { console.log('NO USER'); process.exit(); }
db.prepare("DELETE FROM order_items WHERE product_id = 37 AND order_id IN (SELECT id FROM orders WHERE user_id = ? AND remark = '__dl_test__')").run(u.id);
db.prepare("DELETE FROM orders WHERE user_id = ? AND remark = '__dl_test__'").run(u.id);
const oid = db.prepare("INSERT INTO orders (order_no, user_id, total, status, remark, shipping_fee, payment_date) VALUES (?,?,?,?,?,?,?)")
  .run('DLTEST' + Date.now(), u.id, 550, 'paid', '__dl_test__', 0, new Date().toISOString()).lastInsertRowid;
db.prepare('INSERT INTO order_items (order_id, product_id, title, price, qty, type) VALUES (?,?,?,?,?,?)')
  .run(oid, 37, '海龜', 550, 1, 'download');
console.log('order', oid, 'user', u.id);
const chk = db.prepare('SELECT oi.type, o.status FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.id = ?').get(db.prepare('SELECT MAX(id) AS m FROM order_items').get().m);
console.log(chk);
