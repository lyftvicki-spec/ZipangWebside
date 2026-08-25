// 下載 soho-site.com 的寬幅首頁橫幅圖(適合輪播)到 uploads/slides/
const fs = require('node:fs');
const path = require('node:path');

const DEST = path.join(__dirname, '..', 'uploads', 'slides');
const BASE = 'https://shopstore-image.pages.dev/upload/15535/home_block/';

const FILES = [
  '15535_68982361ebabc.png.webp',
  '15535_6898236cc21bf.png.webp',
  '15535_689823968514d.png.webp',
  '15535_6898239d42264.png.webp',
  '15535_689823a998e80.png.webp',
  '15535_689823b131dc2.png.webp',
  '15535_689825b704fa1.png.webp',
  '15535_689825c319181.png.webp',
  '15535_68982642e6051.png.webp',
  '15535_689827aa67db5.png.webp',
  '15535_689827af7cd26.png.webp',
  '15535_689827c39a389.png.webp',
  '15535_689827cf97b81.png.webp',
  '15535_689827d64701d.png.webp',
  '15535_689827dbc93b6.png.webp',
  '15535_689833ea04a28.png.webp',
  '15535_689834c6e34f2.png.webp',
];

if (!fs.existsSync(DEST)) fs.mkdirSync(DEST, { recursive: true });

async function download(url, dest) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Zipangu-Import/1.0)' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}

(async () => {
  let ok = 0, fail = 0;
  for (const f of FILES) {
    try {
      await download(BASE + f, path.join(DEST, f));
      ok++;
      process.stdout.write('.');
    } catch (e) { fail++; console.log(`\n失敗 ${f}: ${e.message}`); }
  }
  console.log(`\n完成: 下載 ${ok}/${FILES.length} 到 ${DEST}`);
})().catch((e) => { console.error(e); process.exit(1); });
