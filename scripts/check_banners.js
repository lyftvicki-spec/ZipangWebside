// 檢查 soho 各分類頁的橫幅圖尺寸
const fs = require('node:fs');
const path = require('node:path');

function webpSize(b) {
  if (b.length < 12 || b.toString('ascii', 0, 4) !== 'RIFF') return null;
  const fourcc = b.toString('ascii', 12, 16);
  if (fourcc === 'VP8X') {
    const w = 1 + (b[24] | (b[25] << 8) | (b[26] << 16));
    const h = 1 + (b[27] | (b[28] << 8) | (b[29] << 16));
    return [w, h];
  }
  if (fourcc === 'VP8 ') {
    return [b.readUInt16LE(26), b.readUInt16LE(28)];
  }
  if (fourcc === 'VP8L') {
    const n = b[21] | (b[22] << 8) | (b[23] << 16);
    return [1 + (n & 0x3fff), 1 + ((n >> 14) & 0x3fff)];
  }
  return null;
}
function jpgSize(b) {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const marker = b[i + 1];
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    const len = b.readUInt16BE(i + 2);
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2 || marker === 0xc3) {
      return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    }
    i += 2 + len;
  }
  return null;
}

async function dims(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  const d = url.endsWith('.webp') ? webpSize(buf) : jpgSize(buf);
  return d ? d[0] + 'x' + d[1] + ' ratio ' + (d[0] / d[1]).toFixed(2) : 'unknown';
}

(async () => {
  const slugs = ['paper-lights', 'paper-pet-custom', 'paper-hanging', 'print-portrait-lightbox', 'resin-art', 'laser-temple'];
  for (const slug of slugs) {
    try {
      const res = await fetch('https://soho-site.com/category/' + slug, { headers: { 'User-Agent': 'Mozilla/5.0' } });
      const html = await res.text();
      const og = [...new Set([...html.matchAll(/og:image[^>]*content="([^"]+)"/g)].map(m => m[1]))];
      const banner = [...new Set([...html.matchAll(/upload\/15535\/banner\/[^"'\s]+/g)].map(m => m[0]))];
      console.log('== ' + slug);
      if (og.length) { for (const u of og) console.log('  og      ' + u + ' -> ' + await dims(u)); }
      if (banner.length) { for (const u of banner) console.log('  banner  ' + u + ' -> ' + await dims(u)); }
    } catch (e) { console.log('== ' + slug + ' 失敗: ' + e.message); }
  }
})();
