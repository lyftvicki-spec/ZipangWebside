// 重試失敗的分類圖，並處理無結果的換關鍵字
const fs = require('node:fs');
const path = require('node:path');

const DEST = path.join(__dirname, '..', 'uploads', 'categories');

const RETRY = [
  ['print-pet-lightbox', 'night light lamp'],
  ['print-magnet', 'fridge magnet'],
  ['laser-magnet', 'laser engraving'],
  ['laser-model', 'wooden miniature model'],
  ['resin-art', 'epoxy resin art'],
  ['file-3dprint', '3D printing'],
  ['file-laser', 'laser cutting'],
  ['ceramic-vase', 'vase ceramic'],
  ['ceramic-bowl', 'bowl ceramic'],
  ['ceramic-tea', 'tea pot ceramic'],
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function download(url, dest) {
  const r = await fetch(url, { headers: { 'User-Agent': 'ZipanguImport/1.0' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
}

async function findImage(keyword) {
  const api = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrsearch=' +
    encodeURIComponent(keyword) + '&gsrlimit=1&prop=imageinfo&iiprop=url&iiurlwidth=900&origin=*';
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const r = await fetch(api, { headers: { 'User-Agent': 'ZipanguImport/1.0' } });
      if (r.status === 429) { await sleep(6000 * attempt); continue; }
      if (!r.ok) return null;
      const j = await r.json();
      if (!j.query || !j.query.pages) return null;
      const page = Object.values(j.query.pages)[0];
      if (!page.imageinfo || !page.imageinfo[0]) return null;
      return page.imageinfo[0].thumburl || page.imageinfo[0].url || null;
    } catch (e) { await sleep(3000 * attempt); }
  }
  return null;
}

(async () => {
  const results = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'category_images.json'), 'utf8'));
  for (const [slug, kw] of RETRY) {
    if (results[slug]) continue;
    try {
      const url = await findImage(kw);
      if (!url) { console.log('仍無結果: ' + slug); continue; }
      const ext = (url.split('?')[0].match(/\.(jpg|jpeg|png|gif|webp)$/i) || ['.jpg'])[0].toLowerCase();
      const dest = path.join(DEST, slug + ext);
      await download(url, dest);
      results[slug] = slug + ext;
      console.log('OK: ' + slug + ' <= ' + kw);
    } catch (e) { console.log('失敗: ' + slug + ' ' + e.message); }
    await sleep(5000);
  }
  fs.writeFileSync(path.join(__dirname, '..', 'data', 'category_images.json'), JSON.stringify(results, null, 2), 'utf8');
  const ok = Object.values(results).filter(Boolean).length;
  console.log('完成: ' + ok + '/19');
})().catch((e) => { console.error(e); process.exit(1); });
