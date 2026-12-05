const bcrypt = require('bcryptjs');
const { connectToDatabase } = require('../_db');
const { createSession, requireSameOrigin } = require('../_auth');

const DUMMY_PASSWORD_HASH = bcrypt.hashSync('muthaqus-driver-dummy-password-never-use', 12);

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ success: false, message: 'Method not allowed.' });
  if (!requireSameOrigin(req, res)) return;
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!email || !password) return res.status(400).json({ success: false, message: 'Masukkan e-mel dan kata laluan.' });

    const { db } = await connectToDatabase();
    const driver = await db.collection('drivers').findOne({ email });
    if (!driver) {
      await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
      return res.status(401).json({ success: false, message: 'E-mel atau kata laluan tidak sah.' });
    }
    const now = new Date();
    if (driver.lockUntil && new Date(driver.lockUntil).getTime() > now.getTime()) return res.status(423).json({ success: false, message: 'Terlalu banyak cubaan. Cuba semula selepas 15 minit.' });
    const validPassword = await bcrypt.compare(password, driver.passwordHash || '');
    if (!validPassword) {
      const attempts = Number(driver.failedLoginAttempts || 0) + 1;
      await db.collection('drivers').updateOne({ _id: driver._id }, { $set: { failedLoginAttempts: attempts, lockUntil: attempts >= 5 ? new Date(now.getTime() + 15 * 60 * 1000) : null, updatedAt: now } });
      return res.status(attempts >= 5 ? 423 : 401).json({ success: false, message: 'E-mel atau kata laluan tidak sah.' });
    }
    if (driver.status !== 'Active') return res.status(403).json({ success: false, message: 'Akaun pemandu tidak aktif. Sila hubungi pentadbir.' });
    await db.collection('drivers').updateOne({ _id: driver._id }, { $set: { failedLoginAttempts: 0, lockUntil: null, lastLoginAt: now, updatedAt: now } });
    await createSession(db, req, res, driver, 'driver');
    return res.status(200).json({
      success: true,
      driver: { id: driver._id.toString(), name: driver.profile?.fullName || driver.name || 'Pemandu', email: driver.email, role: 'driver', mustChangePassword: Boolean(driver.mustChangePassword) }
    });
  } catch (error) {
    console.error('Driver login error:', error.message);
    return res.status(500).json({ success: false, message: 'Log masuk gagal. Sila cuba lagi.' });
  }
};
