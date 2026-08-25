const fs = require('node:fs');
const path = require('node:path');
const DEST = path.join(__dirname, '..', 'uploads', 'categories');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const kw = '3D printer';
  const api = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrsearch=' + encodeURIComponent(kw) + '&gsrlimit=1&prop=imageinfo&iiprop=url&iiurlwidth=900&origin=*';
  let url = null;
  for (let a = 1; a <= 8; a++) {
    try {
      const r = await fetch(api, { headers: { 'User-Agent': 'ZipanguImport/1.0' } });
      if (r.status === 429) { await sleep(8000); continue; }
      const j = await r.json();
      const page = j.query && j.query.pages ? Object.values(j.query.pages)[0] : null;
      if (page && page.imageinfo) url = page.imageinfo[0].thumburl || page.imageinfo[0].url;
      break;
    } catch (e) { await sleep(5000); }
  }
  if (!url) { console.log('file-3dprint 仍失敗'); process.exit(0); }
  const ext = (url.split('?')[0].match(/\.(jpg|jpeg|png|gif|webp)$/i) || ['.jpg'])[0].toLowerCase();
  const dest = path.join(DEST, 'file-3dprint' + ext);
  const dr = await fetch(url, { headers: { 'User-Agent': 'ZipanguImport/1.0' } });
  if (!dr.ok) { console.log('下載失敗', dr.status); process.exit(0); }
  fs.writeFileSync(dest, Buffer.from(await dr.arrayBuffer()));
  const results = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'category_images.json'), 'utf8'));
  results['file-3dprint'] = 'file-3dprint' + ext;
  fs.writeFileSync(path.join(__dirname, '..', 'data', 'category_images.json'), JSON.stringify(results, null, 2), 'utf8');
  console.log('OK: file-3dprint <=', url);
})();
