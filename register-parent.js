const bcrypt = require("bcryptjs");
const { connectToDatabase } = require("../_db");
const { requireSameOrigin } = require("../_auth");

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

    const name = (data.name || "").trim();
    const phone = (data.phone || "").trim();
    const email = (data.email || "").trim().toLowerCase();
    const password = data.password || "";

    if (!name || !phone || !email || !password) {
      return res.status(400).json({ success: false, message: "Please fill in all required fields." });
    }
    if (name.length > 150 || phone.length > 40 || email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, message: "Please enter valid name, phone and email details." });
    }
    if (password.length < 12 || Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({ success: false, message: "Password must be at least 12 characters and no more than 72 UTF-8 bytes." });
    }

    const { db } = await connectToDatabase();
    const parents = db.collection("parents");
    await parents.createIndex({ email: 1 }, { unique: true, name: "parent_email_unique" });

    const existingParent = await parents.findOne({ email });

    if (existingParent) {
      return res.status(409).json({
        success: false,
        message: "This email is already registered."
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const newParent = {
      name,
      phone,
      email,
      passwordHash,
      status: "Active",
      role: "parent",
      createdAt: new Date(),
      updatedAt: new Date()
    };

    const result = await parents.insertOne(newParent);

    return res.status(200).json({
      success: true,
      message: "Parent registered successfully.",
      parentId: result.insertedId
    });
  } catch (error) {
    if (error && error.code === 11000) return res.status(409).json({ success: false, message: "This email is already registered." });
    console.error("Parent registration error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Parent registration failed.",
    });
  }
};
