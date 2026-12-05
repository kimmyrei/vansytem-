const { connectToDatabase } = require('../_db');
const { logout } = require('../_auth');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed.' });
  }
  try {
    const { db } = await connectToDatabase();
    return logout(db, req, res);
  } catch (error) {
    console.error('Logout error:', error.message);
    return res.status(500).json({ success: false, message: 'Unable to end session. Please close the browser after signing out.' });
  }
};
