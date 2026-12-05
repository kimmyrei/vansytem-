const crypto = require('crypto');
const { ObjectId } = require('mongodb');

const COOKIE_NAME = 'muthaqus_session';
const SESSION_HOURS = 12;
const ROLE_COLLECTIONS = {
  admin: 'admins',
  parent: 'parents',
  driver: 'drivers'
};

function parseCookies(req) {
  const header = String(req.headers?.cookie || '');
  const cookies = {};
  header.split(';').forEach((part) => {
    const index = part.indexOf('=');
    if (index < 0) return;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!key) return;
    try { cookies[key] = decodeURIComponent(value); }
    catch { cookies[key] = value; }
  });
  return cookies;
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function setSessionCookie(req, res, token, maxAge) {
  const forwardedProto = String(req.headers?.['x-forwarded-proto'] || '').split(',')[0].trim();
  const secure = forwardedProto === 'https' || process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
  const cookie = `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
  res.setHeader('Set-Cookie', cookie);
  res.setHeader('Cache-Control', 'no-store, private');
}

function clearSessionCookie(req, res) {
  setSessionCookie(req, res, '', 0);
}

function isSameOrigin(req) {
  // Vercel may expose both the original Host and a forwarded host. Prefer
  // neither exclusively: accept only an exact match against one of the
  // request's host headers so custom domains and deployment aliases work.
  const source = req.headers?.origin || req.headers?.referer;
  if (!source || String(source).toLowerCase() === 'null') return false;

  try {
    const parsed = new URL(source);
    if (!['http:', 'https:'].includes(parsed.protocol)) return false;

    const requestHosts = [
      req.headers?.host,
      req.headers?.['x-forwarded-host'],
      req.headers?.['x-original-host']
    ]
      .flatMap(value => String(value || '').split(','))
      .map(value => value.trim().toLowerCase())
      .filter(Boolean);

    return requestHosts.includes(parsed.host.toLowerCase());
  } catch {
    return false;
  }
}

async function createSession(db, req, res, user, role) {
  if (!ROLE_COLLECTIONS[role] || !user?._id) throw new Error('Invalid session account.');
  const token = crypto.randomBytes(32).toString('base64url');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_HOURS * 60 * 60 * 1000);

  try {
    await db.collection('auth_sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await db.collection('auth_sessions').createIndex({ tokenHash: 1 }, { unique: true });
  } catch (error) {
    // Index creation can be unavailable to restricted database users; session validation still checks expiry.
  }

  await db.collection('auth_sessions').insertOne({
    tokenHash: sha256(token),
    userId: user._id,
    role,
    createdAt: now,
    expiresAt,
    lastSeenAt: now
  });
  setSessionCookie(req, res, token, SESSION_HOURS * 60 * 60);
  return { expiresAt: expiresAt.toISOString(), role };
}

async function getAuthenticatedUser(db, req, res, allowedRoles, options = {}) {
  const roles = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];
  const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(String(req.method || '').toUpperCase());
  if (isMutation && options.checkOrigin !== false && !isSameOrigin(req)) {
    res.status(403).json({ success: false, message: 'Permintaan ditolak kerana asal permintaan tidak sah. Muat semula halaman dan cuba lagi.' });
    return null;
  }

  const token = parseCookies(req)[COOKIE_NAME];
  if (!token || token.length < 40 || token.length > 200) {
    res.status(401).json({ success: false, message: 'Sesi tidak sah atau telah tamat. Sila log masuk semula.' });
    return null;
  }

  const session = await db.collection('auth_sessions').findOne({
    tokenHash: sha256(token),
    expiresAt: { $gt: new Date() }
  });
  if (!session || !roles.includes(session.role)) {
    res.status(401).json({ success: false, message: 'Sesi tidak sah atau tidak mempunyai kebenaran.' });
    return null;
  }

  const collectionName = ROLE_COLLECTIONS[session.role];
  let accountId = session.userId;
  if (typeof accountId === 'string' && ObjectId.isValid(accountId)) accountId = new ObjectId(accountId);
  const account = await db.collection(collectionName).findOne({ _id: accountId });
  const rawStatus = String(account?.status || '').trim().toLowerCase();
  // Legacy parent records without a status are treated as active for compatibility.
  // Driver accounts must explicitly be Active; pending/rejected parent accounts are denied.
  const accountStatus = rawStatus || (session.role === 'admin' || session.role === 'parent' ? 'active' : '');
  const isAllowedStatus = session.role === 'admin'
    ? !['inactive', 'disabled', 'rejected', 'suspended'].includes(accountStatus)
    : accountStatus === 'active';
  if (!account || !isAllowedStatus) {
    await db.collection('auth_sessions').deleteOne({ _id: session._id });
    clearSessionCookie(req, res);
    res.status(401).json({ success: false, message: 'Akaun tidak aktif. Sila hubungi pihak pengurusan.' });
    return null;
  }

  res.setHeader('Cache-Control', 'no-store, private');
  req.auth = { role: session.role, user: account, sessionId: session._id, expiresAt: session.expiresAt };
  return req.auth;
}

function requireSameOrigin(req, res) {
  if (isSameOrigin(req)) return true;
  res.status(403).json({ success: false, message: 'Permintaan ditolak kerana asal permintaan tidak sah.' });
  return false;
}

async function requireAdmin(db, req, res) {
  return getAuthenticatedUser(db, req, res, ['admin']);
}

async function requireParent(db, req, res) {
  return getAuthenticatedUser(db, req, res, ['parent']);
}

async function requireDriver(db, req, res) {
  return getAuthenticatedUser(db, req, res, ['driver']);
}

async function logout(db, req, res) {
  if (!requireSameOrigin(req, res)) return;
  const token = parseCookies(req)[COOKIE_NAME];
  if (token) await db.collection('auth_sessions').deleteOne({ tokenHash: sha256(token) });
  clearSessionCookie(req, res);
  return res.status(200).json({ success: true, message: 'Anda telah log keluar.' });
}

module.exports = {
  createSession,
  getAuthenticatedUser,
  requireAdmin,
  requireParent,
  requireDriver,
  logout,
  clearSessionCookie,
  isSameOrigin,
  requireSameOrigin,
  COOKIE_NAME
};
