const express = require('express');
const passport = require('passport');
const router = express.Router();
const { setupPassport, googleReady, facebookReady, login } = require('../lib/oauth');

setupPassport();

if (googleReady) {
  router.get('/auth/google', passport.authenticate('google', { scope: ['profile', 'email'] }));
  router.get('/auth/google/callback', passport.authenticate('google', { session: false, failureRedirect: '/login?error=Google 登入失敗' }), login);
}

if (facebookReady) {
  router.get('/auth/facebook', passport.authenticate('facebook', { scope: ['email'] }));
  router.get('/auth/facebook/callback', passport.authenticate('facebook', { session: false, failureRedirect: '/login?error=Facebook 登入失敗' }), login);
}

module.exports = router;
