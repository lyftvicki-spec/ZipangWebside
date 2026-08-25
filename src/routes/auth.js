const express = require('express');
const router = express.Router();
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { db } = require('../db');
const { sendVerificationEmail, sendResetEmail, isConfigured } = require('../lib/mailer');
const { googleReady, facebookReady } = require('../lib/oauth');

router.get('/login', (req, res) => {
  if (req.session.user) return res.redirect(req.session.user.is_admin ? '/admin' : '/');
  res.render('auth/login', {
    title: '會員登入',
    next: req.query.next || '/',
    error: req.query.error || null,
    msg: req.query.msg || null,
    googleReady, facebookReady,
  });
});

router.post('/login', (req, res) => {
  const { email, password, next } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').trim());
  const safeNext = String(next || '/');
  if (!user || !bcrypt.compareSync(String(password || ''), user.password_hash)) {
    return res.status(401).render('auth/login', { title: '會員登入', next: safeNext, error: '帳號或密碼錯誤', googleReady, facebookReady });
  }
  if (user.status === 'banned') {
    return res.status(403).render('auth/login', { title: '會員登入', next: safeNext, error: '此帳號已被停用，請聯繫管理員', googleReady, facebookReady });
  }
  if (!user.is_verified && !user.is_admin) {
    return res.status(403).render('auth/login', {
      title: '會員登入', next: safeNext,
      error: '尚未完成 Email 驗證，請至信箱點擊驗證信，或重新發送驗證信',
      unverifiedEmail: user.email, googleReady, facebookReady,
    });
  }
  req.session.user = { id: user.id, email: user.email, name: user.name, last_name: user.last_name || '', is_admin: !!user.is_admin, is_super_admin: !!user.is_super_admin, admin_series: (user.admin_series || '[]') };
  const target = user.is_admin ? (safeNext.startsWith('/admin') ? safeNext : '/admin') : safeNext;
  res.redirect(target);
});

router.get('/register', (req, res) => {
  if (req.session.user) return res.redirect('/');
  res.render('auth/register', { title: '會員註冊', error: null, form: {}, googleReady, facebookReady });
});

router.post('/register', async (req, res) => {
  const { email, password, password2, name, last_name, phone, phone_code, country, region, city, zip, address, address2 } = req.body;
  const email2 = String(email || '').trim().toLowerCase();
  const name2 = String(name || '').trim();
  const lastName2 = String(last_name || '').trim();
  const country2 = String(country || '').trim();
  const region2 = String(region || '').trim();
  const city2 = String(city || '').trim();
  const zip2 = String(zip || '').trim();
  const address2_ = String(address2 || '').trim();
  const phoneFull = String(phone_code || '+886') + String(phone || '').trim();

  const renderError = (error) =>
    res.status(400).render('auth/register', { title: '會員註冊', error, form: req.body, googleReady, facebookReady });

  // 密碼規則：至少8字，含大小寫、數字、符號
  const pw = String(password || '');
  const pwRules = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email2)) return renderError('請輸入有效的 Email');
  if (pw.length < 8) return renderError('密碼需至少 8 個字元');
  if (!pwRules.test(pw)) return renderError('密碼需同時包含英文大小寫、數字與符號');
  if (password !== password2) return renderError('兩次輸入的密碼不一致');
  if (!name2 && !lastName2) return renderError('請填寫姓名（姓或名字至少一項）');
  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email2);
  if (exists) return renderError('此 Email 已註冊過');

  const verifyToken = crypto.randomBytes(24).toString('hex');
  const hash = bcrypt.hashSync(String(password), 10);
  db.prepare('INSERT INTO users (email, password_hash, name, last_name, phone, country, region, city, zip, address, address2, is_verified, verify_token) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)')
    .run(email2, hash, name2, lastName2, phoneFull, country2, region2, city2, zip2, String(address || '').trim(), address2_, verifyToken);

  const result = await sendVerificationEmail(email2, verifyToken);
  res.render('auth/verify', {
    title: '請驗證 Email',
    email: email2,
    devLink: result.sent ? null : result.link,
    smtpConfigured: isConfigured,
    error: null,
  });
});

router.get('/verify', (req, res) => {
  const token = String(req.query.token || '');
  if (!token) return res.render('auth/verify_result', { title: '驗證失敗', ok: false, message: '缺少驗證參數' });
  const user = db.prepare('SELECT * FROM users WHERE verify_token = ?').get(token);
  if (!user) return res.render('auth/verify_result', { title: '驗證失敗', ok: false, message: '驗證連結無效或已失效' });
  db.prepare('UPDATE users SET is_verified = 1, verify_token = \'\' WHERE id = ?').run(user.id);
  res.render('auth/verify_result', { title: '驗證成功', ok: true, message: 'Email 驗證成功，請登入使用' });
});

router.post('/verify/resend', async (req, res) => {
  const email2 = String(req.body.email || '').trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email2);
  if (!user) return res.status(404).render('auth/verify', { title: '請驗證 Email', email: email2, devLink: null, smtpConfigured: isConfigured, error: '查無此 Email' });
  if (user.is_verified) return res.render('auth/verify', { title: '請驗證 Email', email: email2, devLink: null, smtpConfigured: isConfigured, error: '此 Email 已完成驗證' });
  const verifyToken = crypto.randomBytes(24).toString('hex');
  db.prepare('UPDATE users SET verify_token = ? WHERE id = ?').run(verifyToken, user.id);
  const result = await sendVerificationEmail(email2, verifyToken);
  res.render('auth/verify', {
    title: '請驗證 Email',
    email: email2,
    devLink: result.sent ? null : result.link,
    smtpConfigured: isConfigured,
    error: null,
  });
});

router.get('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/'));
});

router.get('/forgot', (req, res) => {
  res.render('auth/forgot', { title: '忘記密碼', error: null, success: null, devLink: null, email: '' });
});

router.post('/forgot', async (req, res) => {
  const email2 = String(req.body.email || '').trim().toLowerCase();
  const render = (error, success, devLink) =>
    res.render('auth/forgot', { title: '忘記密碼', error, success, devLink, email: email2 });

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email2)) return render('請輸入有效的 Email', null, null);
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email2);
  if (!user || user.provider !== 'email') {
    return render(null, '若此 Email 已註冊，重設連結已寄出；若為社群登入帳號請直接使用社群帳號登入。', null);
  }
  const resetToken = crypto.randomBytes(24).toString('hex');
  db.prepare('UPDATE users SET reset_token = ? WHERE id = ?').run(resetToken, user.id);
  const result = await sendResetEmail(email2, resetToken);
  render(null, '重設密碼信已寄出，請至信箱點擊連結。', result.sent ? null : result.link);
});

router.get('/reset', (req, res) => {
  const token = String(req.query.token || '');
  const user = token ? db.prepare('SELECT * FROM users WHERE reset_token = ?').get(token) : null;
  if (!user) {
    return res.render('auth/reset', { title: '重設密碼', error: '重設連結無效或已失效，請重新申請', token: '' });
  }
  res.render('auth/reset', { title: '重設密碼', error: null, token });
});

router.post('/reset', (req, res) => {
  const { token, password, password2 } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE reset_token = ?').get(String(token || ''));
  if (!user) {
    return res.render('auth/reset', { title: '重設密碼', error: '重設連結無效或已失效，請重新申請', token: '' });
  }
  const pw = String(password || '');
  const pwRules = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
  if (pw.length < 8) return res.render('auth/reset', { title: '重設密碼', error: '密碼需至少 8 個字元', token });
  if (!pwRules.test(pw)) return res.render('auth/reset', { title: '重設密碼', error: '密碼需同時包含英文大小寫、數字與符號', token });
  if (password !== password2) return res.render('auth/reset', { title: '重設密碼', error: '兩次輸入的密碼不一致', token });
  const hash = bcrypt.hashSync(pw, 10);
  db.prepare('UPDATE users SET password_hash = ?, reset_token = \'\' WHERE id = ?').run(hash, user.id);
  res.redirect('/login?msg=密碼已重設成功，請使用新密碼登入');
});

module.exports = router;
