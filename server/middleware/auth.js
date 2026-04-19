/**
 * Diajem Global Black News — Auth Middleware
 */

function requireAuth(req, res, next) {
  if (req.session && req.session.userId) {
    return next();
  }
  const isApiRequest = req.path.startsWith('/api/') || req.xhr ||
    (req.headers.accept && req.headers.accept.includes('application/json'));
  if (isApiRequest) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  res.redirect('/dashboard/login.html');
}

module.exports = { requireAuth };
