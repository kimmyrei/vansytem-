'use strict';

// All public API URLs are rewritten to this single Vercel Function.
// Each handler retains its own server-side authentication and validation.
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

function readRoute(req) {
  const queryValue = req.query && req.query.__apiRoute;
  if (Array.isArray(queryValue)) return String(queryValue[0] || '');
  if (queryValue) return String(queryValue);

  // Fallback for local adapters that do not populate req.query automatically.
  try {
    const url = new URL(req.url || '/', 'https://vercel.local');
    return url.searchParams.get('__apiRoute') || '';
  } catch (_) {
    return '';
  }
}

module.exports = async function apiDispatcher(req, res) {
  res.setHeader('Cache-Control', 'no-store, private');
  const route = readRoute(req);
  const handler = handlers[route];

  if (!handler) {
    return res.status(404).json({
      success: false,
      message: 'API endpoint tidak ditemui.'
    });
  }

  // Remove only the internal rewrite selector. Preserve all original query
  // parameters such as ?action=..., ?limit=... and other endpoint arguments.
  if (req.query && typeof req.query === 'object') {
    const cleanQuery = { ...req.query };
    delete cleanQuery.__apiRoute;
    req.query = cleanQuery;
  }

  try {
    return await handler(req, res);
  } catch (error) {
    console.error('API dispatcher error:', route, error && error.message);
    if (!res.headersSent) {
      return res.status(500).json({
        success: false,
        message: 'Permintaan tidak dapat diproses. Sila cuba lagi.'
      });
    }
  }
};
