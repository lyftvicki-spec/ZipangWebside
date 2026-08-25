const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const router = express.Router();
const { db, q, getCategoriesWithChildren, countProducts, getSetting, sortSlideNames, getSlideLinks, getBrands } = require('../db');
const currency = require('../currency');

const SLIDES_DIR = path.join(__dirname, '..', '..', 'My images', 'slides');

function getSlides() {
  let slides = [];
  try {
    const files = sortSlideNames(fs.readdirSync(SLIDES_DIR)
      .filter((f) => /\.(jpe?g|png|webp|gif)$/i.test(f)));
    const links = getSlideLinks();
    slides = files.map((f) => ({
      src: '/uploads/slides/' + f, title: null, sub_name: null, price: null, link: links[f] || null,
    }));
  } catch (e) { /* 資料夾不存在時沿用商品照 */ }
  if (slides.length === 0) {
    slides = db.prepare(`
      SELECT p.id, p.title, p.image, p.price, c.name AS sub_name
      FROM products p JOIN categories c ON c.id = p.category_id
      WHERE p.is_active = 1 AND p.image != '' AND c.series = '紙雕系列'
      ORDER BY p.id DESC LIMIT 8
    `).all().map((p) => ({
      src: '/uploads/products/' + p.image,
      title: p.title, sub_name: p.sub_name, price: p.price, link: '/product/' + p.id,
    }));
  }
  return slides;
}

router.use((req, res, next) => {
  res.locals.categories = getCategoriesWithChildren();
  res.locals.cartCount = (req.session.cart || []).reduce((s, i) => s + i.qty, 0);
  res.locals.user = req.session.user || null;
  res.locals.siteBg = getSetting('site_bg', '#faf6f0');
  res.locals.heroBg = getSetting('hero_bg', '#141b24');
  res.locals.brands = getBrands();
  const cur = currency.detectCurrency(req.headers['accept-language']);
  res.locals.currency = cur;
  res.locals.fxFactor = currency.fxFactor(cur);
  res.locals.fmtPrice = (ntd) => currency.fmtPrice(ntd, cur);
  next();
});

router.get('/', (req, res) => {
  const featured = q.featuredProducts.all(8);
  const slides = getSlides();
  const categories = getCategoriesWithChildren();
  for (const s of categories) {
    for (const c of s.children) {
      const row = q.productImageByCategory.get(c.id);
      const img = c.cat_image || (row ? row.image : '') || '';
      c.image = img.startsWith('/') ? img : '/uploads/products/' + img;
    }
  }
  res.render('store/home', { title: '首頁', featured, slides, categories, activityNotice: getSetting('activity_notice', '') });
});

router.get('/activities', (req, res) => {
  res.render('store/activities', { title: '活動' });
});

router.get('/about', (req, res) => {
  const designers = db.prepare('SELECT d.*, b.name AS brand_name, b.logo AS brand_logo FROM designers d LEFT JOIN brands b ON b.id = d.brand_id ORDER BY d.sort, d.id LIMIT 8').all();
  res.render('store/about', { title: '關於我們', designers });
});

router.get('/designers', (req, res) => {
  const designers = db.prepare('SELECT d.*, b.name AS brand_name, b.logo AS brand_logo FROM designers d LEFT JOIN brands b ON b.id = d.brand_id ORDER BY d.sort, d.id').all();
  res.render('store/designers', { title: '設計師', designers });
});

router.get('/returns', (req, res) => {
  res.render('store/returns', { title: '退換貨政策' });
});

router.get('/policy', (req, res) => {
  res.render('store/policy', { title: '服務條款及隱私政策' });
});

const ELEC_BY_SLUG = {
  'file-paper': '紙雕系列',
  'file-3dprint': '3D列印系列',
  'file-laser': '雷雕系列',
};

router.get('/category/:slug', (req, res) => {
  const cat = q.categoryBySlug.get(req.params.slug);
  if (!cat) return res.status(404).render('store/error', { title: '找不到分類', message: '此分類不存在' });
  const isElecCat = !!ELEC_BY_SLUG[cat.slug];
  const allProducts = isElecCat
    ? q.electronicsBySeries.all(ELEC_BY_SLUG[cat.slug])
    : q.productsByCategory.all(cat.id);
  const total = allProducts.length;
  let products = allProducts;
  let totalPages = 1;
  let page = 1;
  if (isElecCat) {
    const perPage = 8;
    page = Math.max(1, parseInt(req.query.page, 10) || 1);
    totalPages = Math.max(1, Math.ceil(total / perPage));
    page = Math.min(page, totalPages);
    products = allProducts.slice((page - 1) * perPage, page * perPage);
  }
  res.render('store/category', { title: cat.series + ' › ' + cat.name, category: cat, products, isElecCat, total, totalPages, page });
});

router.get('/product/:id', (req, res) => {
  const product = q.productById.get(req.params.id);
  if (!product || !product.is_active) return res.status(404).render('store/error', { title: '找不到商品', message: '此商品不存在或已下架' });
  const cat = q.categoryById.get(product.category_id);
  const sameCat = q.relatedProducts.all(product.id, product.category_id);
  const sameSeries = q.relatedBySeries.all(product.id, cat && cat.series, product.category_id);
  const seen = new Set([product.id]);
  const related = [];
  for (const p of [...sameCat, ...sameSeries]) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    related.push(p);
    if (related.length >= 8) break;
  }
  res.render('store/product', { title: product.title, product, category: cat, related, elecOnly: req.query.elec === '1' });
});

router.get('/search', (req, res) => {
  const kw = (req.query.q || '').trim();
  if (!kw) return res.render('store/search', { title: '搜尋', keyword: '', results: [] });
  const like = `%${kw}%`;
  const results = db.prepare('SELECT * FROM products WHERE is_active = 1 AND (title LIKE ? OR description LIKE ?) ORDER BY created_at DESC').all(like, like);
  res.render('store/search', { title: `搜尋「${kw}」`, keyword: kw, results });
});

module.exports = router;
