// 從 soho-site.com 商品詳情頁補齊描述到資料庫
const fs = require('node:fs');
const path = require('node:path');
const { db } = require('../src/db');

const CACHE = path.join(__dirname, '..', 'data', 'soho_products.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function htmlUnescape(s) {
  return String(s)
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;/g, "'");
}

function extractDescription(html) {
  // 主錨點: dsec__description 區塊
  const m = html.match(/<div class="dsec__page dsec__description[^"]*"[^>]*>([\s\S]*?)<div class="dsec__page/);
  if (!m) {
    // 備援: meta description
    const meta = html.match(/<meta name="description" content="([^"]*)"/);
    return meta ? htmlUnescape(meta[1]).trim() : '';
  }
  let text = m[1];
  // 移除影片與圖片標籤(含其內容)
  text = text.replace(/<video[\s\S]*?<\/video>/g, '');
  text = text.replace(/<source[\s\S]*?>/g, '');
  text = text.replace(/<img[\s\S]*?>/g, '');
  // 換行
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/<\/(p|div|li|h1|h2|h3|h4|tr)>/gi, '\n');
  text = text.replace(/<\/td>/gi, ' | ');
  // 剝標籤
  text = text.replace(/<[^>]+>/g, '');
  text = htmlUnescape(text);
  // 清空白
  text = text.replace(/[ \t\u00a0]+/g, ' ');
  text = text.replace(/\n\s*\n+/g, '\n\n').trim();
  return text;
}

async function main() {
  const products = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
  const getByRoute = (route) => db.prepare('SELECT * FROM products WHERE description LIKE ?').all('%' + route + '%');
  let ok = 0, empty = 0, fail = 0;

  for (const p of products) {
    process.stdout.write(`抓取描述: ${p.title} ... `);
    try {
      const res = await fetch(p.route, { headers: { 'User-Agent': 'Mozilla/5.0 (Zipangu-Import/1.0)' } });
      const html = await res.text();
      const desc = extractDescription(html);
      if (!desc) { console.log('(無描述)'); empty++; continue; }

      // 更新對應商品: 依 soho route 存在於描述中的商品
      const matches = getByRoute(p.route);
      if (matches.length === 0) {
        console.log('(資料庫找不到對應商品)'); fail++; continue;
      }
      const productId = matches[0].id;
      db.prepare('UPDATE products SET description = ? WHERE id = ?')
        .run(desc + '\n\n原網站：' + p.route, productId);
      console.log(`✔ 已更新 (#${productId}, ${desc.length} 字元)`);
      ok++;
    } catch (e) {
      console.log('失敗: ' + e.message); fail++;
    }
    await sleep(400);
  }
  console.log(`\n完成: 更新 ${ok}，無描述 ${empty}，失敗 ${fail}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
