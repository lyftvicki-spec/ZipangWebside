// 匯入 soho-site.com (Zipangu 日盤古紙木藝創) 商品與圖片
// 用法:
//   node scripts/import_soho.js fetch   # 抓取分類頁並快取到 data/soho_products.json
//   node scripts/import_soho.js import  # 依快取匯入資料庫並下載圖片
const fs = require('node:fs');
const path = require('node:path');

const CACHE = path.join(__dirname, '..', 'data', 'soho_products.json');
const IMG_DIR = path.join(__dirname, '..', 'uploads', 'products');
const BASE = 'https://soho-site.com';

// soho 分類 slug -> 本網站子分類 slug
const CATEGORY_MAP = {
  '3D': 'paper-lights',
  '光影燈箱': 'paper-lights',
  '吊燈': 'paper-lights',
  '客製寵物人像紙雕': 'paper-pet-custom',
  '掛畫紙雕': 'paper-layer',
};

const CATEGORY_URLS = [
  'https://soho-site.com/category/3D',
  'https://soho-site.com/category/%E5%85%89%E5%BD%B1%E7%87%88%E7%AE%B1',
  'https://soho-site.com/category/%E5%90%8A%E7%87%88',
  'https://soho-site.com/category/%E5%AE%A2%E8%A3%BD%E5%AF%B5%E7%89%A9%E4%BA%BA%E5%83%8F%E7%B4%99%E9%9B%95',
  'https://soho-site.com/category/%E6%8E%9B%E7%95%AB%E7%B4%99%E9%9B%95',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function htmlDecode(s) {
  return String(s)
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x27;/g, "'");
}

function extractProducts(html, sourceCategory) {
  const results = [];
  const objRe = /\{\s*show:\s*true[\s\S]*?id:\s*(\d+)[\s\S]*?title:\s*html_decode\("([^"]*)"\)[\s\S]*?route:\s*"([^"]*)"[\s\S]*?price:\s*"([^"]*)"[\s\S]*?special_price:\s*"([^"]*)"[\s\S]*?quantity:\s*(\d+)[\s\S]*?order_out_of_stock:\s*(\d+)[\s\S]*?getFirstPhotoUrl:\s*"([^"]*)"[\s\S]*?soldout_hint:\s*"([^"]*)"[\s\S]*?tag:\s*(\d+)/g;
  let m;
  while ((m = objRe.exec(html)) !== null) {
    results.push({
      soho_id: parseInt(m[1], 10),
      title: htmlDecode(m[2]).trim(),
      route: m[3],
      price: m[4],
      special_price: m[5],
      quantity: parseInt(m[6], 10),
      order_out_of_stock: parseInt(m[7], 10),
      photo_url: m[8],
      soldout_hint: htmlDecode(m[9]),
      tag: parseInt(m[10], 10),
      source_category: sourceCategory,
    });
  }
  return results;
}

async function fetchAll() {
  const all = [];
  for (const url of CATEGORY_URLS) {
    const label = decodeURIComponent(url.split('/category/')[1] || '');
    process.stdout.write(`抓取 ${label} ... `);
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Zipangu-Import/1.0)' } });
      const html = await res.text();
      const found = extractProducts(html, label);
      all.push(...found);
      console.log(`${found.length} 件商品`);
    } catch (e) {
      console.log(`失敗: ${e.message}`);
    }
    await sleep(500);
  }
  const seen = new Set();
  const unique = all.filter((p) => (seen.has(p.route) ? false : (seen.add(p.route), true)));
  fs.mkdirSync(path.dirname(CACHE), { recursive: true });
  fs.writeFileSync(CACHE, JSON.stringify(unique, null, 2));
  console.log(`\n共 ${unique.length} 件商品，已快取至 ${CACHE}`);
}

async function download(url, dest) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Zipangu-Import/1.0)' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
}

async function doImport() {
  if (!fs.existsSync(CACHE)) {
    console.log('請先執行: node scripts/import_soho.js fetch');
    process.exit(1);
  }
  const products = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
  const { db } = require('../src/db');
  const getCat = (slug) => db.prepare('SELECT * FROM categories WHERE slug = ?').get(slug);

  const findByTitle = db.prepare('SELECT id FROM products WHERE title = ?');
  const insert = db.prepare(`
    INSERT INTO products (category_id, title, description, price, stock, is_digital, image)
    VALUES (?, ?, ?, ?, ?, 0, ?)
  `);

  let ok = 0, skip = 0, fail = 0;
  for (const p of products) {
    const catSlug = CATEGORY_MAP[p.source_category];
    const cat = catSlug ? getCat(catSlug) : null;
    if (!cat) { console.log(`✗ 找不到分類 ${p.source_category} -> ${catSlug}，略過 ${p.title}`); fail++; continue; }
    if (findByTitle.get(p.title)) { console.log(`· 已存在，略過: ${p.title}`); skip++; continue; }

    // 圖片: 抓取主圖 (去掉 .webp 後綴，抓原始檔)
    const mainUrl = p.photo_url.replace(/\.webp$/, '');
    const fileName = path.basename(mainUrl);
    let image = '';
    try {
      await download(mainUrl, path.join(IMG_DIR, fileName));
      image = fileName;
    } catch (e) {
      console.log(`  ⚠ 圖片下載失敗 ${fileName}: ${e.message}`);
    }

    const displayPrice = p.special_price && p.special_price !== '' ? p.special_price : p.price;
    const soldout = p.order_out_of_stock === 1 || p.quantity <= 0;
    const desc = `來自 Zipangu 日盤古紙木藝創「${p.source_category}」系列。` +
      (p.soldout_hint ? ` ${p.soldout_hint}。` : '') +
      `\n原網站：${p.route}`;

    insert.run(cat.id, p.title, desc, parseFloat(displayPrice) || 0, soldout ? 0 : p.quantity, image);
    console.log(`✔ 匯入: ${p.title} (NT$${displayPrice}) ${image ? '含圖片' : '無圖片'}`);
    ok++;
    await sleep(200);
  }
  console.log(`\n完成: 匯入 ${ok}，略過 ${skip}，失敗 ${fail}`);
}

const mode = process.argv[2] || 'fetch';
if (mode === 'fetch') {
  fetchAll().catch((e) => { console.error(e); process.exit(1); });
} else if (mode === 'import') {
  doImport().catch((e) => { console.error(e); process.exit(1); });
} else {
  console.log('用法: node scripts/import_soho.js [fetch|import]');
}
