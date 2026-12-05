'use strict';

// Single Vercel Function dispatcher. Public API paths are rewritten to /api
// with the original logical endpoint in the __apiRoute query parameter.
const handlers = {
  'add-student': require('../server/api-handlers/add-student'),
  'admin-dashboard': require('../server/api-handlers/admin-dashboard'),
  'admin-drivers': require('../server/api-handlers/admin-drivers'),
  'admin-parents': require('../server/api-handlers/admin-parents'),
  'admin-payments': require('../server/api-handlers/admin-payments'),
  'admin-students': require('../server/api-handlers/admin-students'),
  'driver': require('../server/api-handlers/driver'),
  'login-driver': require('../server/api-handlers/login-driver'),
  'login-parent': require('../server/api-handlers/login-parent'),
  'logout': require('../server/api-handlers/logout'),
  'parent-dashboard': require('../server/api-handlers/parent-dashboard'),
  'register-parent': require('../server/api-handlers/register-parent'),
  'update-payment-status': require('../server/api-handlers/update-payment-status'),
  'update-student-status': require('../server/api-handlers/update-student-status'),
  'upload-payment': require('../server/api-handlers/upload-payment')
};

function getQueryValue(value) {
  if (Array.isArray(value)) return String(value[0] || '');
  return value == null ? '' : String(value);
}

function getRoute(req) {
  const fromQuery = getQueryValue(req.query && req.query.__apiRoute);
  if (fromQuery) return fromQuery;

  try {
    const url = new URL(req.url || '/', 'https://vansytem.invalid');
    return url.searchParams.get('__apiRoute') || '';
  } catch (_) {
    return '';
  }
}

module.exports = async function apiDispatcher(req, res) {
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const route = getRoute(req);

  // This endpoint requires no database. Use it after deployment to verify
  // that /api/* rewrites reach the shared function correctly.
  if (route === 'health') {
    return res.status(200).json({
      success: true,
      service: 'vansytem-api',
      router: 'shared-function-v2',
      message: 'API route is connected.'
    });
  }

  const handler = handlers[route];
  if (!handler) {
    return res.status(404).json({
      success: false,
      message: 'API endpoint tidak ditemui.',
      route: route || null
    });
  }

  if (req.query && typeof req.query === 'object') {
    const cleanQuery = { ...req.query };
    delete cleanQuery.__apiRoute;
    req.query = cleanQuery;
  }

  try {
    return await handler(req, res);
  } catch (error) {
    console.error('Van System API dispatcher error:', route, error && error.message);
    if (!res.headersSent) {
      return res.status(500).json({
        success: false,
        message: 'Permintaan API gagal diproses. Semak Function Logs di Vercel.'
      });
    }
  }
};
