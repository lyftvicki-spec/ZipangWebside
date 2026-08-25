const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const path = require('node:path');
const fs = require('node:fs');
require('dotenv').config();

const storeRoutes = require('./routes/store');
const authRoutes = require('./routes/auth');
const oauthRoutes = require('./routes/oauth');
const accountRoutes = require('./routes/account');
const checkoutRoutes = require('./routes/checkout');
const adminRoutes = require('./routes/admin');
const { getSetting } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const isProduction = process.env.NODE_ENV === 'production';

function requireProductionConfig() {
  if (!isProduction) return;
  const required = ['SESSION_SECRET', 'BASE_URL', 'NEWEBPAY_MERCHANT_ID', 'NEWEBPAY_HASH_KEY', 'NEWEBPAY_HASH_IV', 'ADMIN_EMAIL', 'ADMIN_PASSWORD'];
  const missing = required.filter((key) => !String(process.env[key] || '').trim());
  if (missing.length) throw new Error(`正式環境缺少必要設定：${missing.join(', ')}`);
  if (String(process.env.SESSION_SECRET).length < 32) throw new Error('正式環境 SESSION_SECRET 至少需 32 字元');
  if (!/^https:\/\//i.test(process.env.BASE_URL)) throw new Error('正式環境 BASE_URL 必須是 HTTPS 網址');
  if (process.env.NEWEBPAY_MODE !== 'production') throw new Error('正式環境 NEWEBPAY_MODE 必須設為 production');
  if (process.env.ADMIN_EMAIL === 'admin@example.com' || process.env.ADMIN_PASSWORD === 'admin123') throw new Error('正式環境不得使用預設管理員帳密');
}
requireProductionConfig();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'blob:', 'https://www.google.com', 'https://fonts.gstatic.com'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      scriptSrc: ["'self'", "'unsafe-inline'", 'https://translate.google.com'],
      frameSrc: ["'self'", 'https://translate.google.com'],
      connectSrc: ["'self'", 'https://translate.googleapis.com'],
      // 允許同源頁面（如 Admin.html）以 iframe 嵌入後台預覽
      frameAncestors: ["'self'"],
    },
  },
  frameguard: false,
  crossOriginEmbedderPolicy: false,
}));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use('/uploads', express.static(path.join(__dirname, '..', 'My images')));

// 後台入口頁：由本站同源提供，iframe 預覽才不會被 X-Frame-Options 封鎖
app.get('/Admin.html', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'Admin.html'));
});

app.use(session({
  secret: process.env.SESSION_SECRET || 'dev-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 7 * 24 * 60 * 60 * 1000, httpOnly: true, sameSite: 'lax', secure: isProduction },
}));

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false });
const adminLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false });
app.use(['/login', '/register', '/forgot', '/reset', '/verify/resend'], authLimiter);
app.use('/admin', adminLimiter);

// 快閃訊息與全域預設值（要先於 403/404 錯誤頁，因為 store/error 的 header 需要 categories 等）
app.use((req, res, next) => {
  res.locals.flash = req.session.flash;
  res.locals.user = req.session.user || null;
  res.locals.siteBg = getSetting('site_bg', '#faf6f0');
  res.locals.heroBg = getSetting('hero_bg', '#141b24');
  res.locals.activityNotice = getSetting('activity_notice', '');
  res.locals.categories = [];
  res.locals.cartCount = 0;
  res.locals.brands = [];
  delete req.session.flash;
  next();
});

// 藍新通知與付款回傳由外部送出；其餘變更操作必須由本站表單或 AJAX 發出。
app.use((req, res, next) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) || ['/checkout/newebpay/notify', '/checkout/return'].includes(req.path)) return next();
  const origin = req.get('origin');
  const referer = req.get('referer');
  const expectedHost = String(req.get('host') || '').toLowerCase();
  const sameHost = (value) => {
    // 字面 "null" 代表來自 file://、sandbox 或部分情境，並非有效跨站來源，一律視為同站放行
    if (!value || value === 'null') return true;
    try { return new URL(value).host.toLowerCase() === expectedHost; } catch (e) { return false; }
  };
  if (origin && !sameHost(origin)) {
    return res.status(403).render('store/error', { title: '請求遭拒', message: '無法驗證此操作的來源' });
  }
  if (referer && !sameHost(referer)) {
    return res.status(403).render('store/error', { title: '請求遭拒', message: '無法驗證此操作的來源' });
  }
  return next();
});

app.get('/health', (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.send('ok');
});

app.use('/', storeRoutes);
app.use('/', authRoutes);
app.use('/', oauthRoutes);
app.use('/', accountRoutes);
app.use('/', checkoutRoutes);
app.use('/admin', adminRoutes);

app.use((req, res) => res.status(404).render('store/error', { title: '頁面不存在', message: '您要尋找的頁面不存在' }));

// 確保上傳資料夾存在
for (const dir of ['uploads/products', 'uploads/files', 'My images/products', 'My images/slides', 'My images/categories', 'My images/brands', 'data']) {
  if (!fs.existsSync(path.join(__dirname, '..', dir))) fs.mkdirSync(path.join(__dirname, '..', dir), { recursive: true });
}

app.listen(PORT, () => {
  console.log(`Zipangu 日盤古紙木藝創網站已啟動: http://localhost:${PORT}`);
  console.log(`管理後台: http://localhost:${PORT}/admin`);
});
