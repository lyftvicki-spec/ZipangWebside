const passport = require('passport');
const { db } = require('../db');

const googleReady = !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
const facebookReady = !!(process.env.FACEBOOK_APP_ID && process.env.FACEBOOK_APP_SECRET);

function findOrCreateByProvider(profile) {
  const provider = profile.provider; // 'google' | 'facebook'
  const providerId = String(profile.id);
  const email = profile.email || '';
  const name = profile.name || '會員';
  const avatar = profile.photo || '';

  let user = db.prepare('SELECT * FROM users WHERE provider = ? AND provider_id = ?').get(provider, providerId);
  if (user) return user;

  // 已存在同 Email 帳號則綁定社群，否則建立新帳號
  if (email) {
    user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (user) {
      db.prepare('UPDATE users SET provider = ?, provider_id = ?, avatar = ? WHERE id = ?')
        .run(provider, providerId, avatar || user.avatar, user.id);
      return db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
    }
  }
  db.prepare('INSERT INTO users (email, password_hash, name, provider, provider_id, is_verified, avatar) VALUES (?, ?, ?, ?, ?, 1, ?)')
    .run(email || `${provider}_${providerId}@social.local`, '', name, provider, providerId, avatar);
  return db.prepare('SELECT * FROM users WHERE provider = ? AND provider_id = ?').get(provider, providerId);
}

function login(req, res) {
  const user = findOrCreateByProvider(req.user);
  if (user.status === 'banned') {
    return res.redirect('/login?error=此帳號已被停用，請聯繫管理員');
  }
  req.session.user = { id: user.id, email: user.email, name: user.name, last_name: user.last_name || '', is_admin: !!user.is_admin, is_super_admin: !!user.is_super_admin, admin_series: (user.admin_series || '[]') };
  res.redirect(user.is_admin ? '/admin' : '/');
}

function setupPassport() {
  if (googleReady) {
    const GoogleStrategy = require('passport-google-oauth20').Strategy;
    passport.use(new GoogleStrategy(
      {
        clientID: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        callbackURL: `${process.env.BASE_URL || 'http://localhost:3000'}/auth/google/callback`,
      },
      (accessToken, refreshToken, profile, done) => {
        const email = profile.emails && profile.emails[0] ? profile.emails[0].value : '';
        const photo = profile.photos && profile.photos[0] ? profile.photos[0].value : '';
        done(null, {
          provider: 'google',
          id: profile.id,
          email,
          name: profile.displayName || '',
          photo,
        });
      }
    ));
  }
  if (facebookReady) {
    const FacebookStrategy = require('passport-facebook').Strategy;
    passport.use(new FacebookStrategy(
      {
        clientID: process.env.FACEBOOK_APP_ID,
        clientSecret: process.env.FACEBOOK_APP_SECRET,
        callbackURL: `${process.env.BASE_URL || 'http://localhost:3000'}/auth/facebook/callback`,
        profileFields: ['id', 'displayName', 'emails', 'photos'],
      },
      (accessToken, refreshToken, profile, done) => {
        const email = profile.emails && profile.emails[0] ? profile.emails[0].value : '';
        const photo = profile.photos && profile.photos[0] ? profile.photos[0].value : '';
        done(null, {
          provider: 'facebook',
          id: profile.id,
          email,
          name: profile.displayName || '',
          photo,
        });
      }
    ));
  }
}

module.exports = { setupPassport, googleReady, facebookReady, login };
