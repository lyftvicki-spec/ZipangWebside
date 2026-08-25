const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const router = express.Router();
const { db, q, getCategoriesWithChildren, countProducts, getSetting, setSetting, sortSlideNames, getSlideLinks, setSlideLinks, getBrands } = require('../db');
const { requireAdmin, requireSuperAdmin } = require('../auth');
const { webpStorage, brandImgDir } = require('../images');

const uploadsRoot = path.join(__dirname, '..', '..', 'uploads');
const myImagesRoot = path.join(__dirname, '..', '..', 'My images');

const imageDir = path.join(myImagesRoot, 'products');
const fileDir = path.join(uploadsRoot, 'files');
const slidesDir = path.join(myImagesRoot, 'slides');
const catImgDir = path.join(myImagesRoot, 'categories');

// 上傳時即以 sharp 將圖片轉成 WebP（品質 80、限寬 1600），存 .webp；非圖片原樣存放
const upload = multer({
  storage: webpStorage,
  limits: { fileSize: 200 * 1024 * 1024 },
});
const productFields = upload.fields([{ name: 'image', maxCount: 11 }, { name: 'file', maxCount: 5 }]);
const cropUpload = upload.single('crop');
const fileField = upload.single('file');
const filesField = upload.array('files', 20);
const slidesUpload = upload.array('slides', 20);
const catImageUpload = upload.single('cat_image');
const photoUpload = upload.single('image');

function listSlides() {
  const slides = [];
  try {
    const files = sortSlideNames(fs.readdirSync(slidesDir)
      .filter((f) => /\.(jpe?g|png|webp|gif)$/i.test(f)));
    for (const f of files) {
      let size = 0;
      try { size = fs.statSync(path.join(slidesDir, f)).size; } catch (e) {}
      slides.push({ name: f, size });
    }
  } catch (e) {}
  return slides;
}
const brandLogoUpload = upload.single('brand_logo');

// 確保上傳資料夾存在
for (const dir of [imageDir, fileDir, slidesDir, catImgDir, brandImgDir]) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function parseImages(p) {
  if (!p) return [];
  if (p.images) {
    try { return JSON.parse(p.images); } catch (e) { /* fallthrough */ }
  }
  return p.image ? [p.image] : [];
}

// 主管理員可管理全部系列；一般管理員只能管理被指派的系列
function adminSeriesList(user) {
  if (!user) return [];
  if (user.is_super_admin) return db.prepare('SELECT DISTINCT series FROM categories ORDER BY sort').all().map((r) => r.series);
  try {
    const arr = JSON.parse(user.admin_series || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
}

function canManageSeries(user, series) {
  return !!user && user.is_super_admin || adminSeriesList(user).includes(series);
}

function parseBool(v) {
  return v === 'on' || v === '1' || v === 'true' ? 1 : 0;
}

router.use((req, res, next) => {
  res.locals.user = req.session.user;
  res.locals.categories = getCategoriesWithChildren();
  next();
});

// ---------- 管理員專用登入入口 ----------
router.get('/login', (req, res) => {
  if (req.session.user) {
    return res.redirect(req.session.user.is_admin ? '/admin' : '/');
  }
  res.render('auth/login', { title: '管理員登入', next: '/admin', error: null, googleReady: false, facebookReady: false, unverifiedEmail: null });
});

// ---------- 儀表板 ----------
router.get('/', requireAdmin, (req, res) => {
  const stats = {
    products: db.prepare('SELECT COUNT(*) AS c FROM products').get().c,
    activeProducts: db.prepare('SELECT COUNT(*) AS c FROM products WHERE is_active = 1').get().c,
    digitalProducts: db.prepare(`SELECT COUNT(DISTINCT p.id) AS c FROM products p WHERE p.is_digital = 1 OR p.download_price > 0 OR EXISTS (SELECT 1 FROM product_files pf WHERE pf.product_id = p.id)`).get().c,
    members: db.prepare('SELECT COUNT(*) AS c FROM users WHERE is_admin = 0').get().c,
    orders: db.prepare('SELECT COUNT(*) AS c FROM orders').get().c,
    paidOrders: db.prepare("SELECT COUNT(*) AS c FROM orders WHERE status = 'paid'").get().c,
    revenue: db.prepare("SELECT COALESCE(SUM(total),0) AS s FROM orders WHERE status = 'paid'").get().s,
    lowStock: db.prepare("SELECT COUNT(*) AS c FROM products WHERE is_digital = 0 AND stock <= 5").get().c,
  };
  const recentOrders = db.prepare('SELECT o.*, u.name AS user_name FROM orders o JOIN users u ON u.id = o.user_id ORDER BY o.created_at DESC LIMIT 8').all();
  res.render('admin/dashboard', { title: '管理儀表板', stats, recentOrders });
});

// ---------- 品牌管理 ----------
router.get('/brands', requireAdmin, (req, res) => {
  const brands = db.prepare('SELECT b.*, (SELECT COUNT(*) FROM products WHERE brand_id = b.id) AS product_count FROM brands b ORDER BY b.sort, b.id').all();
  const designers = db.prepare('SELECT d.*, b.name AS brand_name, b.logo AS brand_logo FROM designers d LEFT JOIN brands b ON b.id = d.brand_id ORDER BY d.sort, d.id').all();
  res.render('admin/brands', { title: '品牌管理', brands, designers });
});

// ---------- 設計師管理（與品牌一同） ----------
router.post('/designers', requireAdmin, photoUpload, (req, res) => {
  const name = String(req.body.name || '').trim();
  const brandId = parseInt(req.body.brand_id, 10) || 0;
  const designItems = String(req.body.design_items || '').trim();
  const lineUrl = String(req.body.line_url || '').trim();
  const instagramUrl = String(req.body.instagram_url || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!name) {
    req.session.flash = '請輸入設計師名字';
    return res.redirect('/admin/brands');
  }
  const sort = db.prepare('SELECT COALESCE(MAX(sort), -1) + 1 AS s FROM designers').get().s;
  db.prepare('INSERT INTO designers (name, brand_id, design_items, photo, line_url, instagram_url, email, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(name, brandId, designItems, req.file ? req.file.filename : '', lineUrl, instagramUrl, email, sort);
  req.session.flash = '設計師已新增';
  res.redirect('/admin/brands');
});

router.post('/designers/:id/update', requireAdmin, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const name = String(req.body.name || '').trim();
  const brandId = parseInt(req.body.brand_id, 10) || 0;
  const designItems = String(req.body.design_items || '').trim();
  const lineUrl = String(req.body.line_url || '').trim();
  const instagramUrl = String(req.body.instagram_url || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!name) {
    req.session.flash = '請輸入設計師名字';
    return res.redirect('/admin/brands');
  }
  db.prepare('UPDATE designers SET name = ?, brand_id = ?, design_items = ?, line_url = ?, instagram_url = ?, email = ? WHERE id = ?')
    .run(name, brandId, designItems, lineUrl, instagramUrl, email, id);
  req.session.flash = '設計師資料已更新';
  res.redirect('/admin/brands');
});

router.post('/designers/:id/photo', requireAdmin, photoUpload, (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!req.file) {
    req.session.flash = '請選擇設計師相片';
    return res.redirect('/admin/brands');
  }
  const old = db.prepare('SELECT photo FROM designers WHERE id = ?').get(id);
  if (old && old.photo && !String(old.photo).startsWith('/')) {
    try { fs.unlinkSync(path.join(imageDir, old.photo)); } catch (e) { /* 檔案不存在 */ }
  }
  db.prepare('UPDATE designers SET photo = ? WHERE id = ?').run(req.file.filename, id);
  req.session.flash = '設計師相片已更新';
  res.redirect('/admin/brands');
});

router.post('/designers/:id/delete', requireAdmin, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const old = db.prepare('SELECT photo FROM designers WHERE id = ?').get(id);
  db.prepare('DELETE FROM designers WHERE id = ?').run(id);
  if (old && old.photo && !String(old.photo).startsWith('/')) {
    try { fs.unlinkSync(path.join(imageDir, old.photo)); } catch (e) { /* 檔案不存在 */ }
  }
  req.session.flash = '設計師已刪除';
  res.redirect('/admin/brands');
});

router.post('/brands', requireAdmin, (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) {
    req.session.flash = '請輸入品牌名稱';
    return res.redirect('/admin/brands');
  }
  const sort = db.prepare('SELECT COALESCE(MAX(sort), -1) + 1 AS s FROM brands').get().s;
  db.prepare('INSERT INTO brands (name, sort) VALUES (?, ?)').run(name, sort);
  req.session.flash = '品牌已新增';
  res.redirect('/admin/brands');
});

router.post('/brands/:id/logo', requireAdmin, brandLogoUpload, (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!req.file) {
    req.session.flash = '請選擇 LOGO 圖片';
    return res.redirect('/admin/brands');
  }
  const old = db.prepare('SELECT logo FROM brands WHERE id = ?').get(id);
  if (old && old.logo && !String(old.logo).startsWith('/')) {
    try { fs.unlinkSync(path.join(brandImgDir, old.logo)); } catch (e) { /* 檔案不存在 */ }
  }
  db.prepare('UPDATE brands SET logo = ? WHERE id = ?').run(req.file.filename, id);
  req.session.flash = 'LOGO 已更新';
  res.redirect('/admin/brands');
});

router.post('/brands/:id/delete', requireAdmin, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const used = db.prepare('SELECT COUNT(*) AS c FROM products WHERE brand_id = ?').get(id).c;
  if (used > 0) {
    req.session.flash = '尚有商品使用此品牌，無法刪除';
    return res.redirect('/admin/brands');
  }
  const old = db.prepare('SELECT logo FROM brands WHERE id = ?').get(id);
  db.prepare('DELETE FROM brands WHERE id = ?').run(id);
  if (old && old.logo && !String(old.logo).startsWith('/')) {
    try { fs.unlinkSync(path.join(brandImgDir, old.logo)); } catch (e) { /* 檔案不存在 */ }
  }
  req.session.flash = '品牌已刪除';
  res.redirect('/admin/brands');
});

// ---------- 商品管理 ----------
router.get('/products', requireAdmin, (req, res) => {
  const perPage = 10;
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const allSeries = db.prepare(`
    SELECT c.series, COUNT(p.id) AS n FROM categories c
    LEFT JOIN products p ON p.category_id = c.id
    GROUP BY c.series ORDER BY MIN(c.sort)
  `).all().filter((r) => r.n > 0).map((r) => r.series);
  let seriesList = allSeries;
  if (!req.session.user.is_super_admin) seriesList = seriesList.filter((s) => adminSeriesList(req.session.user).includes(s));
  let currentSeries = String(req.query.series || '').trim();
  if (!seriesList.includes(currentSeries)) currentSeries = seriesList[0] || '';

  const all = db.prepare(`
    SELECT p.*, c.series, c.name AS subcategory
    FROM products p JOIN categories c ON c.id = p.category_id
    ORDER BY p.sort DESC, p.id DESC
  `).all();
  const rows = (req.session.user.is_super_admin ? all : all.filter((r) => seriesList.includes(r.series)))
    .filter((r) => r.series === currentSeries);
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const cur = Math.min(page, totalPages);
  const products = rows.slice((cur - 1) * perPage, cur * perPage);
  res.render('admin/products', { title: '實體商品管理', products, total, perPage, currentPage: cur, pageCount: totalPages, seriesList, currentSeries, user: req.session.user });
});

router.post('/products/:id/totop', requireAdmin, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const back = req.body.from === 'appearance' ? '/admin/appearance' : (req.get('referer') || '/admin/products');
  const product = q.productById.get(id);
  if (!product) {
    req.session.flash = '商品不存在';
    return res.redirect(back);
  }
  if (!req.session.user.is_super_admin) {
    const cat = q.categoryById.get(product.category_id);
    if (!cat || !canManageSeries(req.session.user, cat.series)) {
      req.session.flash = '您沒有權限調整此系列商品的順序';
      return res.redirect(back);
    }
  }
  const all = db.prepare('SELECT id FROM products ORDER BY sort DESC, id DESC').all();
  if (all.length && all[0].id === id) {
    req.session.flash = '此商品已在第一頁最上方';
    return res.redirect(back);
  }
  const idx = all.findIndex((p) => p.id === id);
  if (idx > 0) {
    const cur = all[idx];
    all.splice(idx, 1);
    all.unshift(cur);
    const stmt = db.prepare('UPDATE products SET sort = ? WHERE id = ?');
    const n = all.length;
    all.forEach((p, i) => stmt.run(n - 1 - i, p.id));
    req.session.flash = '已將商品移到第一頁最上方（首頁順序已更新）';
  }
  res.redirect(back);
});

router.post('/products/reorder', requireAdmin, (req, res) => {
  const draggedId = parseInt(req.body.draggedId, 10);
  const page = parseInt(req.body.page, 10) || 1;
  const newOrder = (Array.isArray(req.body.newOrder) ? req.body.newOrder : []).map((n) => parseInt(n, 10));
  if (!draggedId || !newOrder.length || newOrder.indexOf(draggedId) === -1) {
    return res.status(400).json({ ok: false, message: '參數錯誤' });
  }
  if (!req.session.user.is_super_admin) {
    const product = q.productById.get(draggedId);
    const cat = product && q.categoryById.get(product.category_id);
    if (!cat || !canManageSeries(req.session.user, cat.series)) {
      return res.status(403).json({ ok: false, message: '您沒有權限調整此系列商品的順序' });
    }
  }
  const oldGlobal = db.prepare('SELECT id FROM products ORDER BY sort DESC, id DESC').all().map((r) => r.id);
  const k = newOrder.indexOf(draggedId);
  const prevId = k > 0 ? newOrder[k - 1] : null;
  const nextId = k < newOrder.length - 1 ? newOrder[k + 1] : null;
  const newGlobal = oldGlobal.filter((id) => id !== draggedId);
  let insertAt;
  if (prevId !== null) {
    insertAt = newGlobal.indexOf(prevId) + 1;
  } else if (nextId !== null) {
    insertAt = newGlobal.indexOf(nextId);
  } else {
    insertAt = newGlobal.length;
  }
  newGlobal.splice(insertAt, 0, draggedId);
  const stmt = db.prepare('UPDATE products SET sort = ? WHERE id = ?');
  const n = newGlobal.length;
  newGlobal.forEach((id, i) => stmt.run(n - 1 - i, id));
  req.session.flash = '排序已更新';
  res.json({ ok: true });
});

router.post('/products/move', requireAdmin, (req, res) => {
  const id = parseInt(req.body.id, 10);
  const dir = req.body.dir === 'down' ? 'down' : 'up';
  const product = q.productById.get(id);
  if (!product) { req.session.flash = '商品不存在'; return res.redirect(req.get('referer') || '/admin/files'); }
  const cat = q.categoryById.get(product.category_id);
  if (!req.session.user.is_super_admin && !canManageSeries(req.session.user, cat && cat.series)) {
    req.session.flash = '您沒有權限調整此系列商品的順序';
    return res.redirect(req.get('referer') || '/admin/files');
  }
  const siblings = db.prepare(`
    SELECT p.id, p.sort FROM products p
    JOIN categories c ON c.id = p.category_id
    WHERE c.series = ?
      AND (p.is_digital = 1 OR p.download_price > 0 OR EXISTS (SELECT 1 FROM product_files pf WHERE pf.product_id = p.id))
    ORDER BY p.sort DESC, p.id DESC
  `).all(cat && cat.series);
  const idx = siblings.findIndex((x) => x.id === id);
  const swap = dir === 'up' ? idx - 1 : idx + 1;
  if (idx === -1 || swap < 0 || swap >= siblings.length) {
    req.session.flash = dir === 'up' ? '此商品已位於該系列最上方' : '此商品已位於該系列最下方';
    return res.redirect(req.get('referer') || '/admin/files');
  }
  db.prepare('UPDATE products SET sort = ? WHERE id = ?').run(siblings[swap].sort, id);
  db.prepare('UPDATE products SET sort = ? WHERE id = ?').run(siblings[idx].sort, siblings[swap].id);
  req.session.flash = '商品順序已調整';
  res.redirect(req.get('referer') || '/admin/files');
});

router.post('/products/reorder-series', requireAdmin, (req, res) => {
  const series = String(req.body.series || '').trim();
  const newOrder = (Array.isArray(req.body.newOrder) ? req.body.newOrder : []).map((n) => parseInt(n, 10));
  if (!series || !newOrder.length) return res.status(400).json({ ok: false, message: '參數錯誤' });
  if (new Set(newOrder).size !== newOrder.length || newOrder.some((n) => !Number.isFinite(n))) {
    return res.status(400).json({ ok: false, message: '順序資料不符' });
  }
  if (!req.session.user.is_super_admin && !canManageSeries(req.session.user, series)) {
    return res.status(403).json({ ok: false, message: '您沒有權限調整此系列商品的順序' });
  }
  const oldGlobal = db.prepare(`
    SELECT p.id, c.series AS s FROM products p
    JOIN categories c ON c.id = p.category_id
    WHERE p.is_digital = 1 OR p.download_price > 0 OR EXISTS (SELECT 1 FROM product_files pf WHERE pf.product_id = p.id)
    ORDER BY p.sort DESC, p.id DESC
  `).all();
  const oldSeriesIds = oldGlobal.filter((x) => x.s === series).map((x) => x.id);
  if (newOrder.some((n) => !oldSeriesIds.includes(n))) {
    return res.status(400).json({ ok: false, message: '順序資料不符' });
  }
  const newSeriesOrder = [];
  let pageIdx = 0;
  for (const id of oldSeriesIds) {
    if (newOrder.includes(id)) { newSeriesOrder.push(newOrder[pageIdx]); pageIdx++; }
    else newSeriesOrder.push(id);
  }
  if (newSeriesOrder.length !== oldSeriesIds.length) {
    return res.status(400).json({ ok: false, message: '順序資料不符' });
  }
  const newGlobal = [];
  let si = 0;
  for (const x of oldGlobal) {
    if (x.s === series) { newGlobal.push(newSeriesOrder[si]); si++; }
    else newGlobal.push(x.id);
  }
  const stmt = db.prepare('UPDATE products SET sort = ? WHERE id = ?');
  const n = newGlobal.length;
  newGlobal.forEach((id, i) => stmt.run(n - 1 - i, id));
  res.json({ ok: true });
});

router.get('/products/new', requireAdmin, (req, res) => {
  let cats = db.prepare('SELECT * FROM categories ORDER BY sort').all();
  if (!req.session.user.is_super_admin) {
    const allowed = adminSeriesList(req.session.user);
    cats = cats.filter((c) => allowed.includes(c.series));
  }
  res.render('admin/product_form', { title: '新增商品', product: {}, cats, editing: false, brands: getBrands() });
});

router.get('/products/:id/edit', requireAdmin, (req, res) => {
  const product = q.productById.get(parseInt(req.params.id, 10));
  if (!product) return res.redirect('/admin/products');
  if (!req.session.user.is_super_admin) {
    const cat = q.categoryById.get(product.category_id);
    if (!canManageSeries(req.session.user, cat && cat.series)) {
      req.session.flash = '您沒有權限編輯此系列的商品';
      return res.redirect('/admin/products');
    }
  }
  let cats = db.prepare('SELECT * FROM categories ORDER BY sort').all();
  if (!req.session.user.is_super_admin) {
    const allowed = adminSeriesList(req.session.user);
    cats = cats.filter((c) => allowed.includes(c.series));
  }
  const productFiles = db.prepare('SELECT id, file_name, file_size FROM product_files WHERE product_id = ? ORDER BY id').all(product.id);
  res.render('admin/product_form', { title: '編輯商品', product, cats, editing: true, productFiles, brands: getBrands() });
});

router.post('/products', requireAdmin, productFields, (req, res) => {
  const { category_id, title, description, price, stock, is_digital } = req.body;
  if (!title || !price || !category_id) {
    req.session.flash = '請填寫商品名稱、價格與分類';
    return res.redirect('/admin/products/new');
  }
  // 非主管理員僅能新增自己系列的商品
  if (!req.session.user.is_super_admin) {
    const cat = q.categoryById.get(parseInt(category_id, 10));
    if (!canManageSeries(req.session.user, cat && cat.series)) {
      req.session.flash = '您沒有權限在此系列新增商品';
      return res.redirect('/admin/products/new');
    }
  }
  const images = (req.files && req.files.image ? req.files.image : []).map((f) => f.filename).slice(0, 11);
  const files = (req.files && req.files.file ? req.files.file : []).slice(0, 5);
  const firstFile = files[0] || null;
  const info = db.prepare(`
    INSERT INTO products (category_id, title, description, price, stock, is_digital, image, images, file_path, file_name, spec, dimensions, sku, material, download_price, sort, brand_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    parseInt(category_id, 10),
    String(title).trim(),
    String(description || ''),
    parseFloat(price),
    parseInt(stock, 10) || 0,
    parseBool(is_digital),
    images[0] || '',
    JSON.stringify(images),
    firstFile ? firstFile.filename : '',
    firstFile ? firstFile.originalname : '',
    String(req.body.spec || '').trim(),
    String(req.body.dimensions || '').trim(),
    String(req.body.sku || '').trim(),
    String(req.body.material || '').trim(),
    parseFloat(req.body.download_price) || 0,
    db.prepare('SELECT COALESCE(MAX(sort), 0) AS m FROM products').get().m + 1,
    parseInt(req.body.brand_id, 10) || 0,
  );
  if (files.length) {
    const ins = db.prepare('INSERT INTO product_files (product_id, file_path, file_name, file_size) VALUES (?, ?, ?, ?)');
    for (const f of files) ins.run(info.lastInsertRowid, f.filename, f.originalname, f.size);
  }
  req.session.flash = '商品已新增';
  res.redirect('/admin/products');
});

// 後台裁切圖片：立即上傳至 uploads/products，回傳檔名供表單提交時帶入
router.post('/products/crop', requireAdmin, cropUpload, (req, res) => {
  if (!req.file) return res.status(400).json({ ok: false, message: '沒有收到圖片' });
  res.json({ ok: true, filename: req.file.filename });
});

router.post('/products/:id', requireAdmin, productFields, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = q.productById.get(id);
  if (!existing) return res.redirect('/admin/products');
  if (!req.session.user.is_super_admin) {
    const oldCat = q.categoryById.get(existing.category_id);
    if (!canManageSeries(req.session.user, oldCat && oldCat.series)) {
      req.session.flash = '您沒有權限編輯此系列的商品';
      return res.redirect('/admin/products');
    }
  }

  const { category_id, title, description, price, stock, is_digital } = req.body;
  const files = (req.files && req.files.file ? req.files.file : []).slice(0, 5);
  const firstFile = files[0] || null;

  // 多圖處理：保留的舊圖 + 新上傳圖，最多 10 張；第一張為封面
  const keep = [].concat(req.body.keep || []);
  const cropAdd = [].concat(req.body.crop_add || []);
  const oldImages = parseImages(existing);
  const newUploads = (req.files && req.files.image ? req.files.image : []).map((f) => f.filename);
  let images = oldImages.filter((f) => keep.includes(f)).concat(newUploads).concat(cropAdd).slice(0, 11);
  const mainImage = String(req.body.main_image || '');
  if (mainImage && images.includes(mainImage)) {
    images = [mainImage].concat(images.filter((f) => f !== mainImage));
  }
  const image = images[0] || '';

  db.prepare(`
    UPDATE products SET category_id = ?, title = ?, description = ?, price = ?, stock = ?, is_digital = ?, image = ?, images = ?, file_path = ?, file_name = ?, spec = ?, dimensions = ?, sku = ?, material = ?, download_price = ?, brand_id = ?
    WHERE id = ?
  `).run(
    parseInt(category_id, 10) || existing.category_id,
    String(title || '').trim() || existing.title,
    String(description || ''),
    parseFloat(price) || 0,
    parseInt(stock, 10) || 0,
    parseBool(is_digital),
    image,
    JSON.stringify(images),
    firstFile ? firstFile.filename : existing.file_path,
    firstFile ? firstFile.originalname : existing.file_name,
    String(req.body.spec || '').trim(),
    String(req.body.dimensions || '').trim(),
    String(req.body.sku || '').trim(),
    String(req.body.material || '').trim(),
    parseFloat(req.body.download_price) || 0,
    parseInt(req.body.brand_id, 10) || 0,
    id,
  );

  if (files.length) {
    // 刪除舊檔案
    for (const o of db.prepare('SELECT file_path FROM product_files WHERE product_id = ?').all(id)) {
      try { fs.unlinkSync(path.join(fileDir, o.file_path)); } catch (e) {}
    }
    db.prepare('DELETE FROM product_files WHERE product_id = ?').run(id);
    // 寫入新檔案
    const ins = db.prepare('INSERT INTO product_files (product_id, file_path, file_name, file_size) VALUES (?, ?, ?, ?)');
    for (const f of files) ins.run(id, f.filename, f.originalname, f.size);
    // 清理舊的單檔欄位
    if (existing.file_path && existing.file_path !== firstFile.filename) {
      try { fs.unlinkSync(path.join(fileDir, existing.file_path)); } catch (e) {}
    }
  }
  // 刪除不再保留的舊圖
  const removed = oldImages.filter((f) => !images.includes(f));
  for (const f of removed) {
    try { fs.unlinkSync(path.join(imageDir, f)); } catch (e) {}
  }

  req.session.flash = '商品已更新';
  res.redirect('/admin/products');
});

router.post('/products/:id/delete', requireAdmin, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const p = q.productById.get(id);
  if (p && !req.session.user.is_super_admin) {
    const cat = q.categoryById.get(p.category_id);
    if (!canManageSeries(req.session.user, cat && cat.series)) {
      req.session.flash = '您沒有權限刪除此系列的商品';
      return res.redirect('/admin/products');
    }
  }
  if (p) {
    for (const f of parseImages(p)) {
      try { fs.unlinkSync(path.join(imageDir, f)); } catch (e) {}
    }
    for (const o of db.prepare('SELECT file_path FROM product_files WHERE product_id = ?').all(id)) {
      try { fs.unlinkSync(path.join(uploadsRoot, 'files', o.file_path)); } catch (e) {}
    }
    db.prepare('DELETE FROM product_files WHERE product_id = ?').run(id);
    if (p.file_path) { try { fs.unlinkSync(path.join(uploadsRoot, 'files', p.file_path)); } catch (e) {} }
    db.prepare('DELETE FROM products WHERE id = ?').run(id);
  }
  req.session.flash = '商品已刪除';
  res.redirect('/admin/products');
});

router.post('/products/:id/toggle', requireAdmin, (req, res) => {
  const p = q.productById.get(parseInt(req.params.id, 10));
  if (p && !req.session.user.is_super_admin) {
    const cat = q.categoryById.get(p.category_id);
    if (!canManageSeries(req.session.user, cat && cat.series)) {
      req.session.flash = '您沒有權限操作此系列的商品';
      return res.redirect('/admin/products');
    }
  }
  if (p) db.prepare('UPDATE products SET is_active = ? WHERE id = ?').run(p.is_active ? 0 : 1, p.id);
  res.redirect('/admin/products');
});

// ---------- 電子檔管理 ----------
router.get('/files', requireAdmin, (req, res) => {
  const perPage = 10;
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const seriesList = db.prepare(`
    SELECT c.series FROM categories c
    WHERE EXISTS (
      SELECT 1 FROM products p
      WHERE p.category_id = c.id
        AND (p.is_digital = 1 OR p.download_price > 0 OR EXISTS (SELECT 1 FROM product_files pf WHERE pf.product_id = p.id))
    )
    GROUP BY c.series ORDER BY MIN(c.sort)
  `).all().map((r) => r.series);
  let allowed = seriesList;
  if (!req.session.user.is_super_admin) allowed = adminSeriesList(req.session.user);
  let currentSeries = String(req.query.series || '').trim();
  if (!allowed.includes(currentSeries)) currentSeries = allowed[0] || '';

  const files = db.prepare(`
    SELECT DISTINCT p.id, p.title, p.image, p.is_active, p.price, p.download_price, p.is_digital, c.series
    FROM products p
    JOIN categories c ON c.id = p.category_id
    WHERE p.is_digital = 1 OR p.download_price > 0 OR EXISTS (SELECT 1 FROM product_files pf WHERE pf.product_id = p.id)
    ORDER BY p.sort DESC, p.id DESC
  `).all();
  const list = files.filter((f) => f.series === currentSeries);
  const total = list.length;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const cur = Math.min(page, totalPages);
  const paged = list.slice((cur - 1) * perPage, cur * perPage);

  const addable = db.prepare(`
    SELECT p.id, p.title, p.price, p.download_price, c.series
    FROM products p JOIN categories c ON c.id = p.category_id
    WHERE p.is_active = 1
      AND NOT EXISTS (SELECT 1 FROM product_files pf WHERE pf.product_id = p.id)
    ORDER BY c.series, p.title
  `).all();
  const pfiles = {};
  for (const pf of db.prepare('SELECT product_id, id, file_path, file_name, file_size FROM product_files ORDER BY id').all()) {
    (pfiles[pf.product_id] = pfiles[pf.product_id] || []).push(pf);
  }
  const addableSeries = new Set(seriesList);
  let addableList = addable.filter((f) => addableSeries.has(f.series));
  if (!req.session.user.is_super_admin) {
    addableList = addableList.filter((f) => allowed.includes(f.series));
  }
  res.render('admin/files', {
    title: '電子檔管理',
    seriesList: allowed,
    currentSeries,
    page: cur,
    perPage,
    total,
    totalPages,
    products: paged,
    addable: addableList,
    pfiles,
    user: req.session.user,
  });
});

router.post('/files/add', requireAdmin, filesField, (req, res) => {
  const id = parseInt(req.body.product_id, 10);
  const downloadPrice = Math.max(0, parseFloat(req.body.download_price) || 0);
  const p = q.productById.get(id);
  if (!p) {
    req.session.flash = '請選擇要新增下載的電子檔商品';
    return res.redirect('/admin/files');
  }
  if (!req.session.user.is_super_admin) {
    const cat = q.categoryById.get(p.category_id);
    if (!canManageSeries(req.session.user, cat && cat.series)) {
      req.session.flash = '您沒有權限為此系列商品新增電子檔';
      return res.redirect('/admin/files');
    }
  }
  const uploaded = req.files || [];
  if (!uploaded.length) {
    req.session.flash = '請選擇要上傳的電子檔檔案';
    return res.redirect('/admin/files');
  }
  const ins = db.prepare('INSERT INTO product_files (product_id, file_path, file_name, file_size) VALUES (?, ?, ?, ?)');
  for (const f of uploaded) ins.run(id, f.filename, f.originalname, f.size);
  const first = uploaded[0];
  db.prepare('UPDATE products SET file_path = ?, file_name = ?, download_price = ? WHERE id = ?')
    .run(first.filename, first.originalname, downloadPrice, id);
  req.session.flash = '電子檔上傳完成，共 ' + uploaded.length + ' 個檔案，可繼續為下一個商品上傳';
  res.redirect('/admin/files');
});

router.post('/files/:id/upload', requireAdmin, filesField, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const p = q.productById.get(id);
  if (!p) return res.redirect('/admin/files');
  if (!req.session.user.is_super_admin) {
    const cat = q.categoryById.get(p.category_id);
    if (!canManageSeries(req.session.user, cat && cat.series)) {
      req.session.flash = '您沒有權限上傳此商品的電子檔';
      return res.redirect('/admin/files');
    }
  }
  const uploaded = req.files || [];
  if (!uploaded.length) {
    req.session.flash = '請選擇要上傳的檔案';
    return res.redirect('/admin/files');
  }
  // 移除舊檔案後寫入新檔案（取代）
  const olds = db.prepare('SELECT file_path FROM product_files WHERE product_id = ?').all(id);
  for (const o of olds) {
    try { fs.unlinkSync(path.join(uploadsRoot, 'files', o.file_path)); } catch (e) {}
  }
  db.prepare('DELETE FROM product_files WHERE product_id = ?').run(id);
  const ins = db.prepare('INSERT INTO product_files (product_id, file_path, file_name, file_size) VALUES (?, ?, ?, ?)');
  for (const f of uploaded) ins.run(id, f.filename, f.originalname, f.size);
  const first = uploaded[0];
  db.prepare('UPDATE products SET file_path = ?, file_name = ? WHERE id = ?')
    .run(first.filename, first.originalname, id);
  req.session.flash = '電子檔上傳完成，共 ' + uploaded.length + ' 個檔案';
  res.redirect('/admin/files');
});

router.post('/files/:id/photo', requireAdmin, photoUpload, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const p = q.productById.get(id);
  if (!p) {
    req.session.flash = '商品不存在';
    return res.redirect('/admin/files');
  }
  if (!req.session.user.is_super_admin) {
    const cat = q.categoryById.get(p.category_id);
    if (!canManageSeries(req.session.user, cat && cat.series)) {
      req.session.flash = '您沒有權限設定此商品的封面圖';
      return res.redirect('/admin/files');
    }
  }
  if (!req.file) {
    req.session.flash = '請選擇要上傳的圖片';
    return res.redirect('/admin/files');
  }
  const old = p.image || '';
  let arr = [];
  try { arr = JSON.parse(p.images || '[]'); } catch (e) {}
  arr = arr.filter((f) => f && f !== req.file.filename);
  arr.unshift(req.file.filename);
  if (arr.length > 11) arr = arr.slice(0, 11);
  db.prepare('UPDATE products SET image = ?, images = ? WHERE id = ?').run(req.file.filename, JSON.stringify(arr), id);
  if (old && old !== req.file.filename && !arr.includes(old)) {
    try { fs.unlinkSync(path.join(imageDir, old)); } catch (e) {}
  }
  req.session.flash = '封面圖已更新';
  res.redirect('/admin/files');
});

router.post('/files/:id/delete', requireAdmin, (req, res) => {
  const p = q.productById.get(parseInt(req.params.id, 10));
  if (p) {
    if (!req.session.user.is_super_admin) {
      const cat = q.categoryById.get(p.category_id);
      if (!canManageSeries(req.session.user, cat && cat.series)) {
        req.session.flash = '您沒有權限移除該電子檔';
        return res.redirect('/admin/files');
      }
    }
    for (const o of db.prepare('SELECT file_path FROM product_files WHERE product_id = ?').all(p.id)) {
      try { fs.unlinkSync(path.join(uploadsRoot, 'files', o.file_path)); } catch (e) {}
    }
    db.prepare('DELETE FROM product_files WHERE product_id = ?').run(p.id);
    if (p.file_path) { try { fs.unlinkSync(path.join(uploadsRoot, 'files', p.file_path)); } catch (e) {} }
    db.prepare("UPDATE products SET file_path = '', file_name = '' WHERE id = ?").run(p.id);
  }
  req.session.flash = '電子檔已移除';
  res.redirect('/admin/files');
});

// ---------- 訂單管理 ----------
router.get('/orders', requireSuperAdmin, (req, res) => {
  const status = req.query.status || '';
  let rows;
  if (status) {
    rows = db.prepare('SELECT o.*, u.name AS user_name FROM orders o JOIN users u ON u.id = o.user_id WHERE o.status = ? ORDER BY o.created_at DESC').all(status);
  } else {
    rows = db.prepare('SELECT o.*, u.name AS user_name FROM orders o JOIN users u ON u.id = o.user_id ORDER BY o.created_at DESC').all();
  }
  res.render('admin/orders', { title: '訂單管理', orders: rows, status });
});

router.get('/orders/:id', requireSuperAdmin, (req, res) => {
  const order = db.prepare('SELECT o.*, u.name, u.email FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?').get(parseInt(req.params.id, 10));
  if (!order) return res.redirect('/admin/orders');
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id);
  res.render('admin/order_detail', { title: '訂單 #' + order.order_no, order, items });
});

router.post('/orders/:id/status', requireSuperAdmin, (req, res) => {
  const { status } = req.body;
  if (!['pending', 'paid', 'failed', 'cancelled'].includes(status)) return res.redirect('/admin/orders');
  db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, parseInt(req.params.id, 10));
  req.session.flash = '訂單狀態已更新';
  res.redirect('/admin/orders/' + req.params.id);
});

// ---------- 物流設定 ----------
router.get('/shipping', requireSuperAdmin, (req, res) => {
  const methods = db.prepare('SELECT * FROM shipping_methods ORDER BY sort, id').all();
  res.render('admin/shipping', { title: '物流設定', methods });
});

router.post('/shipping', requireSuperAdmin, (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) {
    req.session.flash = '請填寫配送方式名稱';
    return res.redirect('/admin/shipping');
  }
  db.prepare('INSERT INTO shipping_methods (name, fee, free_threshold, is_active, sort) VALUES (?, ?, ?, ?, ?)')
    .run(name, parseFloat(req.body.fee) || 0, parseFloat(req.body.free_threshold) || 0, parseBool(req.body.is_active), parseInt(req.body.sort, 10) || 0);
  req.session.flash = '配送方式已新增';
  res.redirect('/admin/shipping');
});

router.post('/shipping/:id', requireSuperAdmin, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const m = db.prepare('SELECT * FROM shipping_methods WHERE id = ?').get(id);
  if (!m) return res.redirect('/admin/shipping');
  const name = String(req.body.name || '').trim() || m.name;
  db.prepare('UPDATE shipping_methods SET name = ?, fee = ?, free_threshold = ?, is_active = ?, sort = ? WHERE id = ?')
    .run(name, parseFloat(req.body.fee) || 0, parseFloat(req.body.free_threshold) || 0, parseBool(req.body.is_active), parseInt(req.body.sort, 10) || 0, id);
  req.session.flash = '配送方式已更新';
  res.redirect('/admin/shipping');
});

router.post('/shipping/:id/delete', requireSuperAdmin, (req, res) => {
  db.prepare('DELETE FROM shipping_methods WHERE id = ?').run(parseInt(req.params.id, 10));
  req.session.flash = '配送方式已刪除';
  res.redirect('/admin/shipping');
});

// ---------- 管理員管理（僅主管理員） ----------
router.get('/admins', requireSuperAdmin, (req, res) => {
  const admins = db.prepare('SELECT * FROM users WHERE is_admin = 1 ORDER BY is_super_admin DESC, created_at DESC').all();
  const allSeries = db.prepare('SELECT DISTINCT series FROM categories ORDER BY sort').all().map((r) => r.series);
  res.render('admin/admins', { title: '管理員管理', admins, allSeries });
});

router.post('/admins', requireSuperAdmin, (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const name = String(req.body.name || '').trim();
  const password = String(req.body.password || '');
  const series = JSON.stringify([].concat(req.body.series || []));
  if (!email || !name || !password || password.length < 8) {
    req.session.flash = '請填寫 Email、姓名與至少 8 字元密碼';
    return res.redirect('/admin/admins');
  }
  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (exists) {
    req.session.flash = '此 Email 已存在';
    return res.redirect('/admin/admins');
  }
  db.prepare('INSERT INTO users (email, password_hash, name, is_admin, is_super_admin, admin_series, status, is_verified) VALUES (?, ?, ?, 1, 0, ?, ?, 1)')
    .run(email, bcrypt.hashSync(password, 10), name, series, 'active');
  req.session.flash = '管理員已建立';
  res.redirect('/admin/admins');
});

router.post('/admins/:id', requireSuperAdmin, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const m = db.prepare('SELECT * FROM users WHERE id = ? AND is_admin = 1').get(id);
  if (!m) return res.redirect('/admin/admins');
  if (m.is_super_admin) {
    req.session.flash = '主管理員不可修改';
    return res.redirect('/admin/admins');
  }
  const series = JSON.stringify([].concat(req.body.series || []));
  const password = String(req.body.password || '');
  if (password) {
    db.prepare('UPDATE users SET name = ?, admin_series = ?, password_hash = ?, status = ? WHERE id = ?')
      .run(String(req.body.name || '').trim() || m.name, series, bcrypt.hashSync(password, 10), String(req.body.status || m.status), id);
  } else {
    db.prepare('UPDATE users SET name = ?, admin_series = ?, status = ? WHERE id = ?')
      .run(String(req.body.name || '').trim() || m.name, series, String(req.body.status || m.status), id);
  }
  req.session.flash = '管理員已更新';
  res.redirect('/admin/admins');
});

router.post('/admins/:id/delete', requireSuperAdmin, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const m = db.prepare('SELECT * FROM users WHERE id = ? AND is_admin = 1').get(id);
  if (m && !m.is_super_admin) db.prepare('DELETE FROM users WHERE id = ?').run(id);
  req.session.flash = '管理員已刪除';
  res.redirect('/admin/admins');
});

// ---------- 會員管理 ----------
// 豁免:管理員帳號(愛婕、Vicki 等) + 設計師(email 或設計師會員的電話)本身的重複不標示,
// 因為設計師會註冊會員帳號做購買測試,與設計師信箱／電話相同的會員視為允許。
router.get('/members', requireSuperAdmin, (req, res) => {
  const filter = ['all', 'dup_email', 'dup_phone'].includes(req.query.filter) ? req.query.filter : 'all';

  const adminEmails = ['admin@zipangu.com', 'vickihoho@gmail.com', 'vickihoho@hotmail.com', 'lyftvicki@gmail.com'];
  const designerEmails = db.prepare("SELECT email FROM designers WHERE email != ''").all().map((r) => r.email);
  const exemptEmails = [...new Set([...adminEmails, ...designerEmails])];
  const exemptPhones = db.prepare(`SELECT DISTINCT phone FROM users WHERE phone != '' AND email IN (${exemptEmails.map(() => '?').join(',')})`)
    .all(...exemptEmails).map((r) => r.phone);

  const ph = exemptEmails.map(() => '?').join(',');
  const pe = [...exemptEmails, ...exemptEmails];
  const phNum = exemptPhones.map(() => '?').join(',');
  const peNum = [...exemptPhones, ...exemptPhones];

  const dupEmails = new Set(db.prepare(`
    SELECT id FROM users
    WHERE is_admin = 0 AND email != '' AND email NOT IN (${ph})
      AND email IN (
        SELECT email FROM users
        WHERE is_admin = 0 AND email != '' AND email NOT IN (${ph})
        GROUP BY email HAVING COUNT(*) > 1
      )
  `).all(...pe).map((r) => r.id));

  const dupPhones = new Set(db.prepare(`
    SELECT id FROM users
    WHERE is_admin = 0 AND phone != '' AND email NOT IN (${ph}) AND phone NOT IN (${phNum})
      AND phone IN (
        SELECT phone FROM users
        WHERE is_admin = 0 AND phone != '' AND email NOT IN (${ph}) AND phone NOT IN (${phNum})
        GROUP BY phone HAVING COUNT(*) > 1
      )
  `).all(...[...pe, ...peNum]).map((r) => r.id));

  let members = db.prepare('SELECT * FROM users WHERE is_admin = 0 ORDER BY created_at DESC').all();
  for (const m of members) {
    m.order_count = db.prepare('SELECT COUNT(*) AS c FROM orders WHERE user_id = ?').get(m.id).c;
    m.total_spent = db.prepare("SELECT COALESCE(SUM(total),0) AS s FROM orders WHERE user_id = ? AND status = 'paid'").get(m.id).s;
    m.dup_email = dupEmails.has(m.id);
    m.dup_phone = dupPhones.has(m.id);
  }
  const dupCount = members.reduce((s, m) => s + (m.dup_email || m.dup_phone ? 1 : 0), 0);
  if (filter === 'dup_email') members = members.filter((m) => m.dup_email);
  if (filter === 'dup_phone') members = members.filter((m) => m.dup_phone);
  res.render('admin/members', { title: '會員管理', members, filter, dupCount });
});

router.post('/members/:id/toggle', requireSuperAdmin, (req, res) => {
  const m = db.prepare('SELECT * FROM users WHERE id = ? AND is_admin = 0').get(parseInt(req.params.id, 10));
  if (m) db.prepare("UPDATE users SET status = ? WHERE id = ?").run(m.status === 'active' ? 'banned' : 'active', m.id);
  req.session.flash = '會員狀態已更新';
  res.redirect('/admin/members');
});

// ---------- 網站外觀設定（背景色 + 首頁輪播圖 + 最新上架管理） ----------
router.get('/appearance', requireAdmin, (req, res) => {
  const slides = listSlides();

  const perPage = 10;
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const featuredAll = db.prepare(`
    SELECT DISTINCT p.id AS product_id, p.title, p.image, p.price, p.download_price, p.is_active, p.sort, c.series, c.name AS category_name
    FROM products p JOIN categories c ON c.id = p.category_id
    WHERE p.is_active = 1
    ORDER BY p.sort DESC, p.id DESC
  `).all();
  const total = featuredAll.length;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const cur = Math.min(page, totalPages);
  const featured = featuredAll.slice((cur - 1) * perPage, cur * perPage);

  res.render('admin/appearance', {
    title: '網站外觀設定',
    slides,
    siteBg: getSetting('site_bg', '#faf6f0'),
    heroBg: getSetting('hero_bg', '#141b24'),
    activityNotice: getSetting('activity_notice', ''),
    featured,
    total,
    perPage,
    currentPage: cur,
    pageCount: totalPages,
  });
});

router.post('/appearance', requireAdmin, (req, res) => {
  if (req.body.site_bg !== undefined) setSetting('site_bg', String(req.body.site_bg || '').trim() || '#faf6f0');
  if (req.body.hero_bg !== undefined) setSetting('hero_bg', String(req.body.hero_bg || '').trim() || '#141b24');
  if (req.body.activity_notice !== undefined) setSetting('activity_notice', String(req.body.activity_notice || '').trim());
  req.session.flash = '外觀設定已儲存';
  res.redirect('/admin/appearance');
});

router.post('/appearance/slides/upload', requireAdmin, slidesUpload, (req, res) => {
  if (!req.files || !req.files.length) {
    req.session.flash = '請選擇要上傳的圖片';
    return res.redirect('/admin/appearance');
  }
  req.session.flash = `已上傳 ${req.files.length} 張輪播圖`;
  res.redirect('/admin/appearance');
});

router.post('/appearance/slides/delete', requireAdmin, (req, res) => {
  const name = path.basename(String(req.body.name || '').trim());
  if (name && /\.(jpe?g|png|webp|gif)$/i.test(name)) {
    try { fs.unlinkSync(path.join(slidesDir, name)); } catch (e) {}
  } else if (name) {
    req.session.flash = '輪播圖檔名無效';
    return res.redirect('/admin/appearance');
  }
  req.session.flash = '輪播圖已刪除';
  res.redirect('/admin/appearance');
});

router.post('/appearance/slides/reorder', requireAdmin, (req, res) => {
  const order = [].concat(req.body.order || []).map((v) => String(v).trim()).filter(Boolean);
  let files = [];
  try {
    files = fs.readdirSync(slidesDir).filter((f) => /\.(jpe?g|png|webp|gif)$/i.test(f));
  } catch (e) {}
  const has = new Set(files);
  const finalOrder = order.filter((f) => has.has(f)).concat(files.filter((f) => !order.includes(f)));
  let ok = true;
  for (const f of finalOrder) {
    try { fs.renameSync(path.join(slidesDir, f), path.join(slidesDir, f + '.tmpsort')); } catch (e) { ok = false; }
  }
  if (ok) {
    finalOrder.forEach((f, i) => {
      const idx = String(i + 1).padStart(3, '0');
      const base = f.replace(/^\d{3}_/, '');
      try { fs.renameSync(path.join(slidesDir, f + '.tmpsort'), path.join(slidesDir, idx + '_' + base)); } catch (e) {}
    });
  } else {
    for (const f of finalOrder) {
      try { fs.renameSync(path.join(slidesDir, f + '.tmpsort'), path.join(slidesDir, f)); } catch (e) {}
    }
  }
  req.session.flash = ok ? '輪播次序已更新' : '輪播次序更新失敗';
  res.redirect('/admin/appearance');
});

// ---------- 活動管理（走馬燈文字 + 輪播活動廣告圖與連結） ----------
router.get('/activities', requireAdmin, (req, res) => {
  res.render('admin/activities', {
    title: '活動管理',
    activityNotice: getSetting('activity_notice', ''),
    slides: listSlides(),
    links: getSlideLinks(),
  });
});

router.post('/activities', requireAdmin, (req, res) => {
  if (req.body.activity_notice !== undefined) {
    setSetting('activity_notice', String(req.body.activity_notice || '').trim());
  }
  const hasLinkFields = Object.keys(req.body).some((k) => /^link_/.test(k));
  if (hasLinkFields) {
    const names = listSlides().map((s) => s.name);
    const links = getSlideLinks();
    for (let i = 0; i < names.length; i++) {
      const v = String(req.body['link_' + i] || '').trim();
      if (v) links[names[i]] = v; else delete links[names[i]];
    }
    setSlideLinks(links);
  }
  req.session.flash = '活動設定已儲存';
  res.redirect('/admin/activities');
});

router.post('/activities/slides/upload', requireAdmin, slidesUpload, (req, res) => {
  if (!req.files || !req.files.length) {
    req.session.flash = '請選擇要上傳的圖片';
    return res.redirect('/admin/activities');
  }
  req.session.flash = `已上傳 ${req.files.length} 張活動廣告圖`;
  res.redirect('/admin/activities');
});

router.post('/activities/slides/delete', requireAdmin, (req, res) => {
  const name = path.basename(String(req.body.name || '').trim());
  if (name && /\.(jpe?g|png|webp|gif)$/i.test(name)) {
    try { fs.unlinkSync(path.join(slidesDir, name)); } catch (e) {}
    const links = getSlideLinks();
    delete links[name];
    setSlideLinks(links);
  }
  req.session.flash = '活動廣告圖已刪除';
  res.redirect('/admin/activities');
});

// ---------- 系列與分類管理 ----------
router.get('/categories', requireSuperAdmin, (req, res) => {
  const cats = db.prepare('SELECT * FROM categories ORDER BY sort').all();
  const map = {};
  const series = [];
  for (const c of cats) {
    if (!map[c.series]) {
      map[c.series] = { series: c.series, children: [] };
      series.push(map[c.series]);
    }
    map[c.series].children.push(c);
  }
  res.render('admin/categories', { title: '系列與分類管理', series });
});

router.post('/categories/series', requireSuperAdmin, (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) { req.session.flash = '請輸入系列名稱'; return res.redirect('/admin/categories'); }
  const maxSort = db.prepare('SELECT COALESCE(MAX(sort), -1) AS s FROM categories').get().s;
  db.prepare('INSERT INTO categories (series, name, slug, sort) VALUES (?, ?, ?, ?)')
    .run(name, '未分類', 'series-' + Date.now(), maxSort + 1);
  req.session.flash = `系列「${name}」已建立`;
  res.redirect('/admin/categories');
});

router.post('/categories/series/delete', requireSuperAdmin, (req, res) => {
  const series = String(req.body.series || '').trim();
  if (!series) { req.session.flash = '參數錯誤'; return res.redirect('/admin/categories'); }
  const count = db.prepare('SELECT COUNT(*) AS c FROM products p JOIN categories c ON c.id = p.category_id WHERE c.series = ?').get(series).c;
  if (count > 0) {
    req.session.flash = `此系列底下有 ${count} 個商品，無法刪除，請先移動或刪除商品`;
    return res.redirect('/admin/categories');
  }
  for (const c of db.prepare('SELECT * FROM categories WHERE series = ?').all(series)) {
    if (c.cat_image) { try { fs.unlinkSync(path.join(catImgDir, path.basename(c.cat_image))); } catch (e) {} }
  }
  db.prepare('DELETE FROM categories WHERE series = ?').run(series);
  req.session.flash = `系列「${series}」已刪除`;
  res.redirect('/admin/categories');
});

router.post('/categories/series/rename', requireSuperAdmin, (req, res) => {
  const old = String(req.body.series || '').trim();
  const name = String(req.body.name || '').trim();
  if (!old || !name) { req.session.flash = '參數錯誤'; return res.redirect('/admin/categories'); }
  db.prepare('UPDATE categories SET series = ? WHERE series = ?').run(name, old);
  req.session.flash = '系列已改名';
  res.redirect('/admin/categories');
});

router.post('/categories/sub', requireSuperAdmin, (req, res) => {
  const series = String(req.body.series || '').trim();
  const name = String(req.body.name || '').trim();
  if (!series || !name) { req.session.flash = '請輸入系列與子分類名稱'; return res.redirect('/admin/categories'); }
  const maxSort = db.prepare('SELECT COALESCE(MAX(sort), -1) AS s FROM categories WHERE series = ?').get(series).s;
  db.prepare('INSERT INTO categories (series, name, slug, sort) VALUES (?, ?, ?, ?)')
    .run(series, name, 'sub-' + Date.now(), maxSort + 1);
  req.session.flash = `子分類「${name}」已新增`;
  res.redirect('/admin/categories');
});

router.post('/categories/sub/rename', requireSuperAdmin, (req, res) => {
  const id = parseInt(req.body.id, 10);
  const name = String(req.body.name || '').trim();
  if (!id || !name) { req.session.flash = '參數錯誤'; return res.redirect('/admin/categories'); }
  db.prepare('UPDATE categories SET name = ? WHERE id = ?').run(name, id);
  req.session.flash = '子分類已改名';
  res.redirect('/admin/categories');
});

router.post('/categories/sub/delete', requireSuperAdmin, (req, res) => {
  const id = parseInt(req.body.id, 10);
  const c = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  if (!c) { req.session.flash = '參數錯誤'; return res.redirect('/admin/categories'); }
  const count = db.prepare('SELECT COUNT(*) AS c FROM products WHERE category_id = ?').get(id).c;
  if (count > 0) {
    req.session.flash = `此分類底下有 ${count} 個商品，無法刪除，請先移動或刪除商品`;
    return res.redirect('/admin/categories');
  }
  if (c.cat_image) { try { fs.unlinkSync(path.join(catImgDir, path.basename(c.cat_image))); } catch (e) {} }
  db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  req.session.flash = '子分類已刪除';
  res.redirect('/admin/categories');
});

router.post('/categories/sub/move', requireSuperAdmin, (req, res) => {
  const id = parseInt(req.body.id, 10);
  const dir = req.body.dir === 'down' ? 'down' : 'up';
  if (!id) { req.session.flash = '參數錯誤'; return res.redirect('/admin/categories'); }
  const siblings = db.prepare('SELECT id, sort FROM categories WHERE series = (SELECT series FROM categories WHERE id = ?) ORDER BY sort, id').all(id);
  const idx = siblings.findIndex((x) => x.id === id);
  const swap = dir === 'up' ? idx - 1 : idx + 1;
  if (idx === -1 || swap < 0 || swap >= siblings.length) {
    req.session.flash = dir === 'up' ? '此子分類已位於最上方' : '此子分類已位於最下方';
    return res.redirect('/admin/categories');
  }
  db.prepare('UPDATE categories SET sort = ? WHERE id = ?').run(siblings[swap].sort, id);
  db.prepare('UPDATE categories SET sort = ? WHERE id = ?').run(siblings[idx].sort, siblings[swap].id);
  req.session.flash = '子分類順序已調整';
  res.redirect('/admin/categories');
});

// 拖拉排序子分類：接收該系列目前完整 id 順序，依序重寫 sort
router.post('/categories/sub/reorder', requireSuperAdmin, (req, res) => {
  const series = String(req.body.series || '').trim();
  const newOrder = (Array.isArray(req.body.newOrder) ? req.body.newOrder : []).map((n) => parseInt(n, 10));
  if (!series || !newOrder.length || new Set(newOrder).size !== newOrder.length) {
    return res.status(400).json({ ok: false, message: '參數錯誤' });
  }
  const current = db.prepare('SELECT id FROM categories WHERE series = ? ORDER BY sort, id').all(series).map((r) => r.id);
  if (newOrder.length !== current.length || newOrder.some((n) => !current.includes(n))) {
    return res.status(400).json({ ok: false, message: '順序資料不符' });
  }
  const stmt = db.prepare('UPDATE categories SET sort = ? WHERE id = ?');
  newOrder.forEach((id, i) => stmt.run(i, id));
  res.json({ ok: true });
});

router.post('/categories/sub/image', requireSuperAdmin, catImageUpload, (req, res) => {
  const id = parseInt(req.body.id, 10);
  const c = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  if (!c) { req.session.flash = '參數錯誤'; return res.redirect('/admin/categories'); }
  if (req.file) {
    if (c.cat_image) { try { fs.unlinkSync(path.join(catImgDir, path.basename(c.cat_image))); } catch (e) {} }
    db.prepare('UPDATE categories SET cat_image = ? WHERE id = ?').run('/uploads/categories/' + req.file.filename, id);
    req.session.flash = '分類圖片已更新';
  } else {
    req.session.flash = '請選擇圖片';
  }
  res.redirect('/admin/categories');
});

// ---------- 金流管理 ----------
const ENV_PATH = path.join(__dirname, '..', '..', '.env');
const ENV_KEYS = [
  'NEWEBPAY_MODE', 'NEWEBPAY_MERCHANT_ID', 'NEWEBPAY_HASH_KEY', 'NEWEBPAY_HASH_IV',
  'SQUARE_MODE', 'SQUARE_ACCESS_TOKEN', 'SQUARE_LOCATION_ID', 'SQUARE_APPLICATION_ID', 'SQUARE_WEBHOOK_SIGNATURE_KEY',
];

function readEnv() {
  try {
    return fs.readFileSync(ENV_PATH, 'utf8');
  } catch (e) {
    return '';
  }
}

function envValue(key) {
  const m = readEnv().split('\n').find((l) => /^\s*[A-Za-z_]+\s*=/.test(l) && l.split('=')[0].trim() === key);
  if (!m) return '';
  const v = m.replace(/^[^=]*=\s*/, '').trim().replace(/^["']|["']$/g, '');
  return v;
}

function writeEnv(updates) {
  let content = readEnv();
  for (const [key, val] of Object.entries(updates)) {
    const safeVal = String(val || '').trim();
    const re = new RegExp(`^(${key}\\s*=)[^\\r\\n]*`, 'm');
    if (re.test(content)) {
      content = content.replace(re, `$1${safeVal}`);
    } else {
      content += (content.endsWith('\n') ? '' : '\n') + `${key}=${safeVal}\n`;
    }
  }
  fs.writeFileSync(ENV_PATH, content, 'utf8');
}

// 清除記憶體快取的 dotenv 值，讓後續請求讀到新設定
function reloadEnv() {
  try {
    const dotenv = require('dotenv');
    const parsed = dotenv.parse(fs.readFileSync(ENV_PATH, 'utf8'));
    for (const [k, v] of Object.entries(parsed)) process.env[k] = v;
  } catch (e) {}
}

router.get('/payments', requireSuperAdmin, (req, res) => {
  const newebpayConfigured = !!(envValue('NEWEBPAY_MERCHANT_ID') && envValue('NEWEBPAY_HASH_KEY') && envValue('NEWEBPAY_HASH_IV'));
  const squareConfigured = !!(envValue('SQUARE_ACCESS_TOKEN') && envValue('SQUARE_LOCATION_ID') && envValue('SQUARE_APPLICATION_ID'));
  res.render('admin/payments', {
    title: '金流管理',
    newebpay: {
      mode: envValue('NEWEBPAY_MODE') || 'stage',
      merchantId: envValue('NEWEBPAY_MERCHANT_ID'),
      hashKey: envValue('NEWEBPAY_HASH_KEY'),
      hashIv: envValue('NEWEBPAY_HASH_IV'),
      configured: newebpayConfigured,
    },
    square: {
      mode: envValue('SQUARE_MODE') || 'sandbox',
      accessToken: envValue('SQUARE_ACCESS_TOKEN'),
      locationId: envValue('SQUARE_LOCATION_ID'),
      applicationId: envValue('SQUARE_APPLICATION_ID'),
      webhookSignatureKey: envValue('SQUARE_WEBHOOK_SIGNATURE_KEY'),
      configured: squareConfigured,
    },
  });
});

router.post('/payments', requireSuperAdmin, (req, res) => {
  const b = req.body || {};
  const newebpayMode = b.newebpay_mode === 'production' ? 'production' : 'stage';
  const squareMode = b.square_mode === 'production' ? 'production' : 'sandbox';

  if (b.save_newebpay) {
    writeEnv({
      NEWEBPAY_MODE: newebpayMode,
      NEWEBPAY_MERCHANT_ID: String(b.newebpay_merchant_id || '').trim(),
      NEWEBPAY_HASH_KEY: String(b.newebpay_hash_key || '').trim(),
      NEWEBPAY_HASH_IV: String(b.newebpay_hash_iv || '').trim(),
    });
    reloadEnv();
    req.session.flash = '藍新設定已儲存';
    return res.redirect('/admin/payments');
  }
  if (b.save_square) {
    writeEnv({
      SQUARE_MODE: squareMode,
      SQUARE_ACCESS_TOKEN: String(b.square_access_token || '').trim(),
      SQUARE_LOCATION_ID: String(b.square_location_id || '').trim(),
      SQUARE_APPLICATION_ID: String(b.square_application_id || '').trim(),
      SQUARE_WEBHOOK_SIGNATURE_KEY: String(b.square_webhook_signature_key || '').trim(),
    });
    reloadEnv();
    req.session.flash = 'Square 設定已儲存';
    return res.redirect('/admin/payments');
  }
  req.session.flash = '請選擇要儲存的設定';
  res.redirect('/admin/payments');
});

module.exports = router;
