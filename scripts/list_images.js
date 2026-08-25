// 抓 soho 首頁與商品總覽，列出所有圖片網址並檢查尺寸
(async () => {
  const urls = [
    'https://soho-site.com/',
    'https://soho-site.com/products/all',
    'https://soho-site.com/products/paper-lights',
  ];
  const found = new Set();
  for (const u of urls) {
    try {
      const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0' } });
      const html = await r.text();
      for (const m of html.matchAll(/https:\/\/shopstore-image\.pages\.dev\/upload\/15535\/[a-z_]+\/[^"'\s]+/g)) {
        found.add(m[0]);
      }
    } catch (e) { console.log('ERR', u, e.message); }
  }
  for (const f of found) console.log(f);
})();
