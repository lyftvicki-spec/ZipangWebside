const nodemailer = require('nodemailer');

const isConfigured = !!(process.env.SMTP_USER && process.env.SMTP_PASS);

let transporter = null;
if (isConfigured) {
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 465),
    secure: (process.env.SMTP_SECURE || 'true') === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
}

// 寄送驗證信。回傳 { sent, link }：sent=false 且給 link 表示 SMTP 未設定，直接顯示連結
async function sendVerificationEmail(email, token) {
  const link = `${process.env.BASE_URL || 'http://localhost:3000'}/verify?token=${token}`;
  if (!transporter) return { sent: false, link };
  const from = process.env.MAIL_FROM ? `${process.env.MAIL_FROM} <${process.env.SMTP_USER}>` : process.env.SMTP_USER;
  try {
    await transporter.sendMail({
      from,
      to: email,
      subject: '【Zipangu 日盤古紙木藝創】請驗證您的 Email 信箱',
      text: `親愛的會員您好，\n\n請點擊以下連結完成 Email 驗證：\n${link}\n\n若連結無法點擊，請複製貼上到瀏覽器。\n此信由系統自動寄出，請勿直接回覆。`,
      html: `<div style="max-width:560px;margin:auto;font-family:sans-serif;color:#333">
        <h2 style="color:#AA9135">Zipangu 日盤古紙木藝創</h2>
        <p>親愛的會員您好，</p>
        <p>請點擊下方按鈕完成 Email 驗證：</p>
        <p style="text-align:center;margin:28px 0">
          <a href="${link}" style="background:#AA9135;color:#fff;padding:12px 28px;border-radius:8px;text-decoration:none;display:inline-block">完成驗證</a>
        </p>
        <p style="font-size:12px;color:#888">若連結無法點擊，請複製以下網址貼到瀏覽器：<br>${link}</p>
      </div>`,
    });
    return { sent: true, link };
  } catch (e) {
    console.error('寄信失敗:', e.message);
    return { sent: false, link };
  }
}

// 寄送密碼重設信。回傳 { sent, link }
async function sendResetEmail(email, token) {
  const link = `${process.env.BASE_URL || 'http://localhost:3000'}/reset?token=${token}`;
  if (!transporter) return { sent: false, link };
  const from = process.env.MAIL_FROM ? `${process.env.MAIL_FROM} <${process.env.SMTP_USER}>` : process.env.SMTP_USER;
  try {
    await transporter.sendMail({
      from,
      to: email,
      subject: '【Zipangu 日盤古紙木藝創】重設您的密碼',
      text: `親愛的會員您好，\n\n請點擊以下連結重設您的密碼：\n${link}\n\n若連結無法點擊，請複製貼上到瀏覽器。\n此信由系統自動寄出，請勿直接回覆。`,
      html: `<div style="max-width:560px;margin:auto;font-family:sans-serif;color:#333">
        <h2 style="color:#AA9135">Zipangu 日盤古紙木藝創</h2>
        <p>親愛的會員您好，</p>
        <p>請點擊下方按鈕重設您的密碼：</p>
        <p style="text-align:center;margin:28px 0">
          <a href="${link}" style="background:#AA9135;color:#fff;padding:12px 28px;border-radius:8px;text-decoration:none;display:inline-block">重設密碼</a>
        </p>
        <p style="font-size:12px;color:#888">若連結無法點擊，請複製以下網址貼到瀏覽器：<br>${link}</p>
      </div>`,
    });
    return { sent: true, link };
  } catch (e) {
    console.error('寄信失敗:', e.message);
    return { sent: false, link };
  }
}

module.exports = { sendVerificationEmail, sendResetEmail, isConfigured };
