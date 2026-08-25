// 依分類主題從 Wikimedia Commons 下載近似圖片到 uploads/categories/
const fs = require('node:fs');
const path = require('node:path');

const DEST = path.join(__dirname, '..', 'uploads', 'categories');
if (!fs.existsSync(DEST)) fs.mkdirSync(DEST, { recursive: true });

const TARGETS = [
  ['paper-hanging', 'paper craft hanging ornament'],
  ['paper-model', 'paper model craft'],
  ['print-portrait-lightbox', 'LED lightbox art'],
  ['print-pet-lightbox', 'pet night light silhouette'],
  ['print-portrait-sculpture', 'portrait bust sculpture'],
  ['print-magnet', 'fridge magnets'],
  ['laser-temple', 'temple architecture asia'],
  ['laser-magnet', 'wooden fridge magnet'],
  ['laser-model', 'laser cut wooden model'],
  ['laser-toy', 'wooden toy'],
  ['resin-art', 'resin painting art'],
  ['resin-sculpture', 'resin sculpture'],
  ['resin-vessel', 'epoxy resin bowl'],
  ['file-paper', 'paper cutting art'],
  ['file-3dprint', '3D printer'],
  ['file-laser', 'laser engraving wood'],
  ['ceramic-vase', 'ceramic vase'],
  ['ceramic-bowl', 'ceramic bowl'],
  ['ceramic-tea', 'ceramic tea set'],
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function findImage(keyword) {
  const api = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrsearch=' +
    encodeURIComponent(keyword) + '&gsrlimit=1&prop=imageinfo&iiprop=url&iiurlwidth=900&origin=*';
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const r = await fetch(api, { headers: { 'User-Agent': 'ZipanguImport/1.0' } });
      if (r.status === 429) { await sleep(3000 * attempt); continue; }
      if (!r.ok) return null;
      const j = await r.json();
      if (!j.query || !j.query.pages) return null;
      const page = Object.values(j.query.pages)[0];
      if (!page.imageinfo || !page.imageinfo[0]) return null;
      return page.imageinfo[0].thumburl || page.imageinfo[0].url || null;
    } catch (e) { await sleep(2000 * attempt); }
  }
  return null;
}

async function download(url, dest) {
  const r = await fetch(url, { headers: { 'User-Agent': 'ZipanguImport/1.0' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
}

(async () => {
  const results = {};
  for (const [slug, kw] of TARGETS) {
    try {
      const url = await findImage(kw);
      if (!url) { console.log('無結果: ' + slug + ' (' + kw + ')'); results[slug] = null; continue; }
      const ext = (url.split('?')[0].match(/\.(jpg|jpeg|png|gif|webp)$/i) || ['.jpg'])[0].toLowerCase();
      const dest = path.join(DEST, slug + ext);
      await download(url, dest);
      results[slug] = slug + ext;
      console.log('OK: ' + slug + ' <= ' + kw + ' (' + url.split('/').pop().slice(0, 40) + ')');
    } catch (e) { console.log('失敗: ' + slug + ' ' + e.message); results[slug] = null; }
    await sleep(1500);
  }
  fs.writeFileSync(path.join(__dirname, '..', 'data', 'category_images.json'), JSON.stringify(results, null, 2), 'utf8');
  const ok = Object.values(results).filter(Boolean).length;
  console.log('\n完成: ' + ok + '/' + TARGETS.length + ' 已寫入 data/category_images.json');
})().catch((e) => { console.error(e); process.exit(1); });
