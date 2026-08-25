function requireLogin(req, res, next) {
  if (!req.session.user) return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
  next();
}

function requireAdmin(req, res, next) {
  if (!req.session.user) return res.redirect('/admin/login?next=' + encodeURIComponent(req.originalUrl));
  if (!req.session.user.is_admin) return res.status(403).render('store/error', { title: '無權限', message: '此頁面需要管理員權限', user: req.session.user });
  next();
}

function requireSuperAdmin(req, res, next) {
  if (!req.session.user) return res.redirect('/admin/login?next=' + encodeURIComponent(req.originalUrl));
  if (!req.session.user.is_super_admin) {
    return res.status(403).render('store/error', { title: '無權限', message: '此功能僅限主管理員使用', user: req.session.user });
  }
  next();
}

module.exports = { requireLogin, requireAdmin, requireSuperAdmin };
