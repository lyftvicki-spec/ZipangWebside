// 將既有上傳圖片轉成 WebP（品質 80，限寬 1600），並同步更新資料庫引用。
// 用法：node scripts/optimize-images.js
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const sharp = require('sharp');

const root = path.join(__dirname, '..');
const dbPath = path.join(root, 'data', 'store.db');
const db = new DatabaseSync(dbPath);

const QUALITY = 80;
const MAX_WIDTH = 1600;
const IS_IMG = /\.(jpe?g|png|gif)$/i;

async function convertFile(absPath) {
  const ext = path.extname(absPath).toLowerCase();
  if (ext === '.webp') return null;
  const base = path.basename(absPath, ext);
  const newAbs = path.join(path.dirname(absPath), base + '.webp');
  const oldName = path.basename(absPath);
  try {
    await sharp(absPath, { failOn: 'none' })
      .rotate()
      .resize({ width: MAX_WIDTH, withoutEnlargement: true })
      .webp({ quality: QUALITY })
      .toFile(newAbs);
  } catch (e) {
    console.log('  跳過（非圖片）:', oldName, '-', e.message);
    return null;
  }
  if (!fs.existsSync(newAbs)) return null;
  let removed = false;
  for (let i = 0; i < 5; i++) {
    try { fs.unlinkSync(absPath); removed = true; break; } catch (e) { await new Promise((r) => setTimeout(r, 300)); }
  }
  if (!removed) console.log('  警告：無法刪除原檔（稍後可再清），但已轉成:', oldName);
  return { old: oldName, nw: path.basename(newAbs), size: fs.statSync(newAbs).size };
}

async function main() {
  const dirs = {
    products: path.join(root, 'uploads', 'products'),
    categories: path.join(root, 'uploads', 'categories'),
    slides: path.join(root, 'uploads', 'slides'),
  };
  const map = {};
  let cnt = 0, saved = 0;

  for (const dir of Object.values(dirs)) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!IS_IMG.test(f)) continue;
      const r = await convertFile(path.join(dir, f));
      if (r) { map[r.old] = r.nw; cnt++; saved += r.size; }
    }
  }

  // --- products.image / products.images ---
  const updP = db.prepare('UPDATE products SET image = ?, images = ? WHERE id = ?');
  let pUpd = 0;
  for (const p of db.prepare('SELECT id, image, images FROM products').all()) {
    let img = map[p.image] || p.image;
    let arr = [];
    try { arr = JSON.parse(p.images || '[]'); } catch (e) {}
    arr = arr.map((x) => map[x] || x);
    const nimg = JSON.stringify(arr);
    if (img !== p.image || nimg !== (p.images || '[]')) {
      updP.run(img, nimg, p.id);
      pUpd++;
    }
  }

  // --- categories.cat_image（存的是 /uploads/categories/xxx.jpg）
  const updC = db.prepare('UPDATE categories SET cat_image = ? WHERE id = ?');
  let cUpd = 0;
  for (const c of db.prepare('SELECT id, cat_image FROM categories').all()) {
    if (!c.cat_image) continue;
    const name = path.basename(c.cat_image);
    if (map[name]) {
      updC.run('/uploads/categories/' + map[name], c.id);
      cUpd++;
    }
  }

  // --- legacy category_images.json（一併更新，保持一致）
  const jsonPath = path.join(root, 'data', 'category_images.json');
  if (fs.existsSync(jsonPath)) {
    try {
      const j = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
      let changed = false;
      for (const k of Object.keys(j)) {
        if (map[j[k]]) { j[k] = map[j[k]]; changed = true; }
      }
      if (changed) fs.writeFileSync(jsonPath, JSON.stringify(j, null, 2), 'utf8');
    } catch (e) { console.log('category_images.json 更新失敗', e.message); }
  }

  console.log('已轉換檔案數:', cnt);
  console.log('products 更新:', pUpd);
  console.log('categories 更新:', cUpd);
  console.log('WebP 檔案合計節省後大小約:', saved ? (saved / 1024).toFixed(0) + ' KB' : 'n/a');
}

main().catch((e) => { console.error(e); process.exit(1); });