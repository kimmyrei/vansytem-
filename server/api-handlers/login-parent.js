const bcrypt = require("bcryptjs");
const { connectToDatabase } = require("../_db");
const { createSession, requireSameOrigin } = require("../_auth");

const DUMMY_PASSWORD_HASH = bcrypt.hashSync("muthaqus-login-dummy-password-never-use", 12);

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed. Use POST only."
    });
  }

  if (!requireSameOrigin(req, res)) return;

  try {
    const data = req.body || {};

    const email = (data.email || "").trim().toLowerCase();
    const password = data.password || "";

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Please enter email and password."
      });
    }

    const { db } = await connectToDatabase();

    await db.collection("parents").createIndex({ email: 1 }, { unique: true, name: "parent_email_unique" });
    const parent = await db.collection("parents").findOne({ email });

    if (!parent) {
      await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
      return res.status(401).json({ success: false, message: "Invalid email or password." });
    }

    const now = new Date();
    if (parent.lockUntil && new Date(parent.lockUntil).getTime() > now.getTime()) {
      return res.status(423).json({ success: false, message: "Terlalu banyak cubaan. Cuba semula selepas 15 minit." });
    }

    const passwordMatch = await bcrypt.compare(password, parent.passwordHash || "");

    if (!passwordMatch) {
      const attempts = Number(parent.failedLoginAttempts || 0) + 1;
      await db.collection("parents").updateOne({ _id: parent._id }, { $set: {
        failedLoginAttempts: attempts,
        lockUntil: attempts >= 5 ? new Date(now.getTime() + 15 * 60 * 1000) : null,
        updatedAt: now
      } });
      return res.status(attempts >= 5 ? 423 : 401).json({ success: false, message: "Invalid email or password." });
    }

    const parentStatus = String(parent.status || "Active").trim().toLowerCase();
    if (parentStatus !== "active") {
      return res.status(403).json({ success: false, message: "Akaun belum aktif atau telah dinyahaktifkan. Sila hubungi pihak pengurusan." });
    }

    await db.collection("parents").updateOne({ _id: parent._id }, { $set: { failedLoginAttempts: 0, lockUntil: null, lastLoginAt: now, updatedAt: now } });
    await createSession(db, req, res, parent, "parent");

    return res.status(200).json({
      success: true,
      message: "Login successful.",
      parent: {
        id: parent._id.toString(),
        name: parent.name,
        phone: parent.phone,
        email: parent.email,
        status: parent.status || "Active",
        role: parent.role || "parent"
      }
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Parent login failed.",
    });
  }
};
