const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const DATA_DIR = path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'store.db'));

db.exec(`
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name          TEXT NOT NULL,
  last_name     TEXT DEFAULT '',
  phone         TEXT DEFAULT '',
  country       TEXT DEFAULT '',
  address       TEXT DEFAULT '',
  address2      TEXT DEFAULT '',
  region        TEXT DEFAULT '',
  city          TEXT DEFAULT '',
  zip           TEXT DEFAULT '',
  provider      TEXT NOT NULL DEFAULT 'email',
  provider_id   TEXT DEFAULT '',
  is_verified   INTEGER NOT NULL DEFAULT 0,
  verify_token  TEXT DEFAULT '',
  reset_token   TEXT DEFAULT '',
  avatar        TEXT DEFAULT '',
  is_admin      INTEGER NOT NULL DEFAULT 0,
  is_super_admin INTEGER NOT NULL DEFAULT 0,
  admin_series  TEXT NOT NULL DEFAULT '[]',
  status        TEXT NOT NULL DEFAULT 'active',
  created_at    TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS categories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  series      TEXT NOT NULL,
  name        TEXT NOT NULL,
  slug        TEXT UNIQUE NOT NULL,
  sort        INTEGER NOT NULL DEFAULT 0,
  cat_image   TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS products (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id   INTEGER NOT NULL,
  title         TEXT NOT NULL,
  description   TEXT DEFAULT '',
  price         REAL NOT NULL DEFAULT 0,
  stock         INTEGER NOT NULL DEFAULT 0,
  is_digital    INTEGER NOT NULL DEFAULT 0,
  image         TEXT DEFAULT '',
  file_path     TEXT DEFAULT '',
  file_name     TEXT DEFAULT '',
  is_active     INTEGER NOT NULL DEFAULT 1,
  images        TEXT DEFAULT '[]',
  spec          TEXT DEFAULT '',
  dimensions    TEXT DEFAULT '',
  sku           TEXT DEFAULT '',
  material      TEXT DEFAULT '',
  download_price REAL NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  FOREIGN KEY (category_id) REFERENCES categories(id)
);

CREATE TABLE IF NOT EXISTS orders (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  order_no        TEXT UNIQUE NOT NULL,
  user_id         INTEGER NOT NULL,
  total           REAL NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'pending',
  payment_trade_no TEXT DEFAULT '',
  payment_date    TEXT DEFAULT '',
  remark          TEXT DEFAULT '',
  created_at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS order_items (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id   INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  title      TEXT NOT NULL,
  price      REAL NOT NULL,
  qty        INTEGER NOT NULL DEFAULT 1,
  type       TEXT NOT NULL DEFAULT 'physical',
  FOREIGN KEY (order_id) REFERENCES orders(id),
  FOREIGN KEY (product_id) REFERENCES products(id)
);

CREATE TABLE IF NOT EXISTS shipping_methods (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  name            TEXT NOT NULL,
  region          TEXT NOT NULL DEFAULT 'tw',
  fee             REAL NOT NULL DEFAULT 0,
  free_threshold  REAL NOT NULL DEFAULT 0,
  is_active       INTEGER NOT NULL DEFAULT 1,
  sort            INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS downloads (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL,
  order_id     INTEGER NOT NULL,
  product_id   INTEGER NOT NULL,
  downloaded_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  FOREIGN KEY (order_id) REFERENCES orders(id)
);

CREATE TABLE IF NOT EXISTS product_files (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL,
  file_path  TEXT NOT NULL,
  file_name  TEXT NOT NULL,
  file_size  INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  FOREIGN KEY (product_id) REFERENCES products(id)
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS brands (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  name   TEXT NOT NULL,
  logo   TEXT DEFAULT '',
  sort   INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS designers (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT NOT NULL,
  brand_id     INTEGER NOT NULL DEFAULT 0,
  design_items TEXT DEFAULT '',
  photo        TEXT DEFAULT '',
  sort         INTEGER NOT NULL DEFAULT 0
);`);

// ---------- 舊資料庫遷移 ----------
try { db.exec("ALTER TABLE users ADD COLUMN country TEXT DEFAULT ''"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE users ADD COLUMN address TEXT DEFAULT ''"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE users ADD COLUMN address2 TEXT DEFAULT ''"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE users ADD COLUMN region TEXT DEFAULT ''"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE users ADD COLUMN city TEXT DEFAULT ''"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE users ADD COLUMN zip TEXT DEFAULT ''"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE users ADD COLUMN provider TEXT NOT NULL DEFAULT 'email'"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE users ADD COLUMN provider_id TEXT DEFAULT ''"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE users ADD COLUMN is_verified INTEGER NOT NULL DEFAULT 0"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE users ADD COLUMN verify_token TEXT DEFAULT ''"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE users ADD COLUMN reset_token TEXT DEFAULT ''"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE categories ADD COLUMN cat_image TEXT DEFAULT ''"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE products ADD COLUMN images TEXT DEFAULT '[]'"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE users ADD COLUMN avatar TEXT DEFAULT ''"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE orders ADD COLUMN shipping_method TEXT DEFAULT ''"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE orders ADD COLUMN shipping_fee REAL NOT NULL DEFAULT 0"); } catch (e) { /* 欄位已存在 */ }
// 金流由綠界改為藍新：既有 orders.ecpay_trade_no 更名為 payment_trade_no（新庫 CREATE TABLE 已直接用新名稱）
try { db.exec("ALTER TABLE orders RENAME COLUMN ecpay_trade_no TO payment_trade_no"); } catch (e) { /* 欄位已存在或已是新名稱 */ }
try { db.exec("ALTER TABLE shipping_methods ADD COLUMN region TEXT NOT NULL DEFAULT 'tw'"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE users ADD COLUMN is_super_admin INTEGER NOT NULL DEFAULT 0"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE users ADD COLUMN admin_series TEXT NOT NULL DEFAULT '[]'"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE products ADD COLUMN spec TEXT DEFAULT ''"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE products ADD COLUMN dimensions TEXT DEFAULT ''"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE products ADD COLUMN sku TEXT DEFAULT ''"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE products ADD COLUMN material TEXT DEFAULT ''"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE products ADD COLUMN download_price REAL NOT NULL DEFAULT 0"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE products ADD COLUMN sort INTEGER NOT NULL DEFAULT 0"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE order_items ADD COLUMN type TEXT NOT NULL DEFAULT 'physical'"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE products ADD COLUMN brand_id INTEGER NOT NULL DEFAULT 0"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE users ADD COLUMN last_name TEXT DEFAULT ''"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE designers ADD COLUMN line_url TEXT DEFAULT ''"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE designers ADD COLUMN instagram_url TEXT DEFAULT ''"); } catch (e) { /* 欄位已存在 */ }
try { db.exec("ALTER TABLE designers ADD COLUMN email TEXT DEFAULT ''"); } catch (e) { /* 欄位已存在 */ }
// 既有管理員升級為主管理員
try { db.exec("UPDATE users SET is_super_admin = 1 WHERE is_admin = 1"); } catch (e) {}
db.exec("UPDATE users SET is_verified = 1 WHERE is_verified = 0 AND provider = 'email'");

// ---------- 種子資料：配送方式 ----------
// 舊版預設（郵局寄送/超商取貨）在新增地區欄位後視為待升級，若目前只有舊預設就整批換新
const shipRows = db.prepare('SELECT name FROM shipping_methods').all();
const shipCount = shipRows.length;
const hasNewDefaults = shipRows.some((r) => r.name.includes('7-11') || r.name.includes('ゆうパック') || r.name.includes('USPS'));
if (shipCount > 0 && !hasNewDefaults) {
  db.prepare('DELETE FROM shipping_methods').run();
  console.log('✔ 已清除舊版配送方式，準備寫入新預設');
}
if (db.prepare('SELECT COUNT(*) AS c FROM shipping_methods').get().c === 0) {
  const ins = db.prepare('INSERT INTO shipping_methods (name, region, fee, free_threshold, sort) VALUES (?, ?, ?, ?, ?)');
  const tw = [
    ['7-11 取貨', 60, 0, 0],
    ['郵局寄送', 60, 0, 1],
    ['宅配', 100, 0, 2],
    ['黑貓宅配', 130, 0, 3],
  ];
  const jp = [
    ['日本郵便・ゆうパック', 480, 0, 0],
    ['クロネコヤマト', 520, 0, 1],
    ['佐川急便', 500, 0, 2],
  ];
  const us = [
    ['USPS 國際掛號', 900, 0, 0],
    ['FedEx 國際快遞', 1800, 0, 1],
    ['UPS 國際快遞', 1750, 0, 2],
  ];
  for (const [name, fee, ft, sort] of tw) ins.run(name, 'tw', fee, ft, sort);
  for (const [name, fee, ft, sort] of jp) ins.run(name, 'jp', fee, ft, sort);
  for (const [name, fee, ft, sort] of us) ins.run(name, 'us', fee, ft, sort);
  console.log('✔ 已建立預設配送方式（台灣/日本/美國）');
}

// ---------- 種子資料：五大系列 + 子分類 ----------
const series = [
  { series: '紙雕系列', sub: [
      ['燈飾', 'paper-lights'],
      ['吊飾', 'paper-hanging'],
      ['圖層', 'paper-layer'],
      ['模型', 'paper-model'],
      ['客製寵物紙雕', 'paper-pet-custom'],
  ]},
  { series: '3D列印系列', sub: [
      ['客製化人像燈箱', 'print-portrait-lightbox'],
      ['寵物燈箱', 'print-pet-lightbox'],
      ['人像雕塑', 'print-portrait-sculpture'],
      ['冰箱貼', 'print-magnet'],
  ]},
  { series: '雷雕系列', sub: [
      ['廟宇建築', 'laser-temple'],
      ['冰箱貼', 'laser-magnet'],
      ['模型', 'laser-model'],
      ['玩具', 'laser-toy'],
  ]},
  { series: '環氧樹脂藝術系列', sub: [
      ['圖畫', 'resin-art'],
      ['物體雕塑', 'resin-sculpture'],
      ['器皿', 'resin-vessel'],
  ]},
  { series: '電子檔下載', sub: [
      ['紙雕電子檔', 'file-paper'],
      ['3D列印電子檔', 'file-3dprint'],
      ['雷雕電子檔', 'file-laser'],
  ]},
  { series: '陶瓷器藝品', sub: [
      ['花瓶', 'ceramic-vase'],
      ['碗盤', 'ceramic-bowl'],
      ['茶具', 'ceramic-tea'],
  ]},
];

const catCount = db.prepare('SELECT COUNT(*) AS c FROM categories').get().c;
if (catCount === 0) {
  const ins = db.prepare('INSERT INTO categories (series, name, slug, sort) VALUES (?, ?, ?, ?)');
  let sort = 0;
  for (const s of series) {
    for (const [name, slug] of s.sub) ins.run(s.series, name, slug, sort++);
  }
  console.log('✔ 已建立分類種子資料');
}

// ---------- 種子資料：品牌 ----------
if (db.prepare('SELECT COUNT(*) AS c FROM brands').get().c === 0) {
  db.prepare('INSERT INTO brands (name, logo, sort) VALUES (?, ?, 0)').run('Zipangu 日盤古紙木藝創', '');
  console.log('✔ 已建立預設品牌：Zipangu 日盤古紙木藝創');
}

// ---------- 種子資料：設計師 ----------
if (db.prepare('SELECT COUNT(*) AS c FROM designers').get().c === 0) {
  const insertDesigner = db.prepare('INSERT INTO designers (name, brand_id, design_items, sort) VALUES (?, ?, ?, ?)');
  const brandByName = (n) => (db.prepare('SELECT id FROM brands WHERE name LIKE ? ORDER BY id LIMIT 1').get('%' + n + '%') || {}).id || 0;
  insertDesigner.run('黃愛', brandByName('日盤古'), '紙藝設計', 0);
  insertDesigner.run('蔡臣彥', brandByName('沐享'), '雷雕設計', 1);
  console.log('✔ 已建立預設設計師：黃愛、蔡臣彥');
}

// ---------- 種子資料：預設管理員 ----------
const userCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
if (userCount === 0) {
  const email = process.env.ADMIN_EMAIL || 'admin@example.com';
  const password = process.env.ADMIN_PASSWORD || 'admin123';
  if (process.env.NODE_ENV === 'production' && (email === 'admin@example.com' || password === 'admin123')) {
    throw new Error('正式環境不得建立預設管理員帳號');
  }
  const hash = bcrypt.hashSync(password, 10);
  db.prepare('INSERT INTO users (email, password_hash, name, is_admin, is_super_admin, status) VALUES (?, ?, ?, 1, 1, ?)')
    .run(email, hash, '網站管理員', 'active');
  console.log(`✔ 已建立預設管理員: ${email}`);
}

// ---------- 共用查詢 ----------
const q = {
  categories: db.prepare('SELECT * FROM categories ORDER BY sort'),
  productsByCategory: db.prepare('SELECT p.*, c.series AS series_name FROM products p JOIN categories c ON c.id = p.category_id WHERE p.category_id = ? AND p.is_active = 1 ORDER BY p.created_at DESC'),
  electronicsBySeries: db.prepare('SELECT p.*, c.series AS series_name FROM products p JOIN categories c ON c.id = p.category_id WHERE p.is_active = 1 AND c.series = ? AND (p.download_price > 0 OR p.is_digital = 1) ORDER BY p.sort DESC, p.id DESC'),
  productById: db.prepare('SELECT * FROM products WHERE id = ?'),
  categoryById: db.prepare('SELECT * FROM categories WHERE id = ?'),
  categoryBySlug: db.prepare('SELECT * FROM categories WHERE slug = ?'),
  productActive: db.prepare('SELECT * FROM products WHERE is_active = 1 ORDER BY created_at DESC'),
  featuredProducts: db.prepare(`SELECT p.*, c.series AS series_name, c.name AS category_name FROM products p JOIN categories c ON c.id = p.category_id WHERE p.is_active = 1 ORDER BY p.sort DESC, p.id DESC LIMIT ?`),
  productImageByCategory: db.prepare("SELECT image FROM products WHERE category_id = ? AND is_active = 1 AND image != '' ORDER BY id DESC LIMIT 1"),
  relatedProducts: db.prepare('SELECT * FROM products WHERE is_active = 1 AND id != ? AND category_id = ? ORDER BY created_at DESC LIMIT 8'),
  relatedBySeries: db.prepare('SELECT p.* FROM products p JOIN categories c ON c.id = p.category_id WHERE p.is_active = 1 AND p.id != ? AND c.series = ? AND p.category_id != ? ORDER BY p.created_at DESC LIMIT 8'),
};

function getCategoriesWithChildren() {
  const cats = db.prepare('SELECT * FROM categories ORDER BY sort').all();
  const map = {};
  const roots = [];
  for (const c of cats) {
    if (!map[c.series]) {
      map[c.series] = { series: c.series, children: [] };
      roots.push(map[c.series]);
    }
    map[c.series].children.push(c);
  }
  return roots;
}

function countProducts(categoryId) {
  return db.prepare('SELECT COUNT(*) AS c FROM products WHERE category_id = ? AND is_active = 1').get(categoryId).c;
}

// ---------- 網站設定 (key/value) ----------
function getSetting(key, fallback) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row && row.value !== null && row.value !== '' ? row.value : (fallback !== undefined ? fallback : '');
}

function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, String(value == null ? '' : value));
}

// ---------- 輪播圖排序（檔名前置 NNN_ 決定順序；無 3 碼前置時 banner_ 優先再依字母） ----------
function sortSlideNames(files) {
  return files.sort((a, b) => {
    const na = /^(\d{3})_/.exec(a);
    const nb = /^(\d{3})_/.exec(b);
    if (na && nb) return parseInt(na[1], 10) - parseInt(nb[1], 10);
    if (na) return -1;
    if (nb) return 1;
    return (a.startsWith('banner_') ? -1 : b.startsWith('banner_') ? 1 : 0) || a.localeCompare(b);
  });
}

// ---------- 輪播圖連結（每個輪播相片可設定點擊目標，存於 slide_links 設定） ----------
function getSlideLinks() {
  try { return JSON.parse(getSetting('slide_links', '') || '{}'); } catch (e) { return {}; }
}

function setSlideLinks(map) {
  setSetting('slide_links', JSON.stringify(map || {}));
}

// ---------- 品牌 ----------
function getBrands() {
  return db.prepare('SELECT * FROM brands ORDER BY sort, id').all();
}

module.exports = { db, q, getCategoriesWithChildren, countProducts, getSetting, setSetting, sortSlideNames, getSlideLinks, setSlideLinks, getBrands };
