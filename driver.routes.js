const express = require('express');
const mongoose = require('mongoose');
const DefaultDriver = require('../models/Driver');
const DefaultDailyReport = require('../models/DriverDailyReport');
const { getMissingSections } = require('../models/Driver');

/**
 * Create this router with the authentication middleware used by your existing app.
 * requireAuth must populate req.user with _id (or id). requireAdmin must reject non-admin users.
 */
module.exports = function createDriverRouter({
  Driver = DefaultDriver,
  DriverDailyReport = DefaultDailyReport,
  requireAuth,
  requireAdmin
} = {}) {
  if (typeof requireAuth !== 'function') {
    throw new Error('createDriverRouter requires your existing requireAuth middleware.');
  }

  const router = express.Router();
  router.use(requireAuth);

  const getUserId = (req) => req.user && (req.user._id || req.user.id);
  const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const validUrl = (value) => !value || /^https?:\/\//i.test(value);
  const cleanString = (value, max = 500) => typeof value === 'string' ? value.trim().slice(0, max) : '';

  async function getOrCreateDriver(req) {
    const userId = getUserId(req);
    if (!userId || !mongoose.isValidObjectId(userId)) {
      const error = new Error('Authenticated user ID is missing or invalid.');
      error.status = 401;
      throw error;
    }
    let driver = await Driver.findOne({ userId });
    if (!driver) {
      driver = await Driver.create({
        userId,
        profile: {
          fullName: cleanString(req.user.name || req.user.fullName || ''),
          email: cleanString(req.user.email || '')
        }
      });
    }
    return driver;
  }

  function safeDriver(driver) {
    const obj = driver.toObject ? driver.toObject() : driver;
    const missingSections = getMissingSections(obj);
    return {
      driver: obj,
      missingSections,
      showUpdateReminder: Boolean(obj.updateRequired || missingSections.length),
      updateRequired: Boolean(obj.updateRequired)
    };
  }

  router.get('/me', asyncRoute(async (req, res) => {
    const driver = await getOrCreateDriver(req);
    res.json({ success: true, ...safeDriver(driver) });
  }));

  router.patch('/profile', asyncRoute(async (req, res) => {
    const driver = await getOrCreateDriver(req);
    const body = req.body || {};
    const fields = ['fullName', 'phone', 'email', 'address', 'emergencyContactName', 'emergencyContactPhone', 'photoUrl'];
    for (const field of fields) {
      if (body[field] !== undefined) {
        if (field.endsWith('Url') && !validUrl(body[field])) return res.status(400).json({ success: false, message: `${field} mestilah URL http/https yang sah.` });
        driver.profile[field] = cleanString(body[field], 500);
      }
    }
    await driver.save();
    res.json({ success: true, message: 'Profil berjaya dikemas kini.', ...safeDriver(driver) });
  }));

  router.patch('/documents', asyncRoute(async (req, res) => {
    const driver = await getOrCreateDriver(req);
    const body = req.body || {};
    const fields = ['licenseNumber', 'licenseClass', 'licenseFileUrl', 'identityDocumentUrl', 'otherDocumentUrl'];
    for (const field of fields) {
      if (body[field] !== undefined) {
        if (field.endsWith('Url') && !validUrl(body[field])) return res.status(400).json({ success: false, message: `${field} mestilah URL http/https yang sah.` });
        driver.documents[field] = cleanString(body[field], 1000);
      }
    }
    if (body.licenseExpiry !== undefined) {
      const date = body.licenseExpiry ? new Date(body.licenseExpiry) : null;
      if (date && Number.isNaN(date.getTime())) return res.status(400).json({ success: false, message: 'Tarikh tamat lesen tidak sah.' });
      driver.documents.licenseExpiry = date;
    }
    await driver.save();
    res.json({ success: true, message: 'Dokumen berjaya dikemas kini.', ...safeDriver(driver) });
  }));

  router.patch('/vehicle', asyncRoute(async (req, res) => {
    const driver = await getOrCreateDriver(req);
    const body = req.body || {};
    const stringFields = ['plateNumber', 'makeModel', 'roadTaxFileUrl', 'insuranceFileUrl'];
    for (const field of stringFields) {
      if (body[field] !== undefined) {
        if (field.endsWith('Url') && !validUrl(body[field])) return res.status(400).json({ success: false, message: `${field} mestilah URL http/https yang sah.` });
        driver.vehicle[field] = cleanString(body[field], 1000);
      }
    }
    if (body.capacity !== undefined) {
      const capacity = Number(body.capacity);
      if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100) return res.status(400).json({ success: false, message: 'Kapasiti van mestilah nombor antara 1 hingga 100.' });
      driver.vehicle.capacity = capacity;
    }
    for (const field of ['roadTaxExpiry', 'insuranceExpiry']) {
      if (body[field] !== undefined) {
        const date = body[field] ? new Date(body[field]) : null;
        if (date && Number.isNaN(date.getTime())) return res.status(400).json({ success: false, message: `Tarikh ${field} tidak sah.` });
        driver.vehicle[field] = date;
      }
    }
    await driver.save();
    res.json({ success: true, message: 'Maklumat van berjaya dikemas kini.', ...safeDriver(driver) });
  }));

  router.patch('/route', asyncRoute(async (req, res) => {
    const driver = await getOrCreateDriver(req);
    const body = req.body || {};
    if (body.routeName !== undefined) driver.route.routeName = cleanString(body.routeName, 150);
    if (body.schools !== undefined) {
      if (!Array.isArray(body.schools)) return res.status(400).json({ success: false, message: 'Schools mestilah senarai.' });
      driver.route.schools = body.schools.slice(0, 20).map((x) => cleanString(x, 150)).filter(Boolean);
    }
    if (body.morningStart !== undefined) driver.route.morningStart = cleanString(body.morningStart, 20);
    if (body.afternoonStart !== undefined) driver.route.afternoonStart = cleanString(body.afternoonStart, 20);
    if (body.notes !== undefined) driver.route.notes = cleanString(body.notes, 1000);
    if (body.stops !== undefined) {
      if (!Array.isArray(body.stops)) return res.status(400).json({ success: false, message: 'Stops mestilah senarai.' });
      driver.route.stops = body.stops.slice(0, 100).map((stop, index) => ({
        name: cleanString(stop.name, 150),
        address: cleanString(stop.address, 500),
        pickupTime: cleanString(stop.pickupTime, 20),
        order: Number.isInteger(Number(stop.order)) ? Number(stop.order) : index + 1
      })).filter((stop) => stop.name || stop.address).sort((a, b) => a.order - b.order);
    }
    await driver.save();
    res.json({ success: true, message: 'Laluan dan jadual berjaya dikemas kini.', ...safeDriver(driver) });
  }));

  router.get('/students', asyncRoute(async (req, res) => {
    const driver = await getOrCreateDriver(req);
    res.json({ success: true, students: driver.assignedStudents.filter((student) => student.active) });
  }));

  router.put('/operations/today', asyncRoute(async (req, res) => {
    const driver = await getOrCreateDriver(req);
    const body = req.body || {};
    const allowedStatuses = ['not-started', 'on-route-to-school', 'arrived-school', 'on-route-home', 'completed', 'cancelled'];
    if (body.tripStatus && !allowedStatuses.includes(body.tripStatus)) return res.status(400).json({ success: false, message: 'Status perjalanan tidak sah.' });

    const assigned = new Map(driver.assignedStudents.filter((s) => s.active).map((s) => [String(s.studentId), s]));
    const attendance = Array.isArray(body.attendance) ? body.attendance.slice(0, 200).map((item) => {
      const student = assigned.get(String(item.studentId));
      if (!student) return null;
      if (!['boarded', 'not-boarded', 'dropped-off', 'absent'].includes(item.status)) return null;
      return { studentId: student.studentId, studentName: student.name, status: item.status, recordedAt: new Date() };
    }).filter(Boolean) : [];

    const reportDate = cleanString(body.reportDate, 10) || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(reportDate)) return res.status(400).json({ success: false, message: 'Tarikh laporan mestilah YYYY-MM-DD.' });
    const report = await DriverDailyReport.findOneAndUpdate(
      { driverId: driver._id, reportDate },
      {
        $set: {
          tripStatus: body.tripStatus || 'not-started',
          note: cleanString(body.note, 1000),
          vehicleIssue: cleanString(body.vehicleIssue, 1000),
          attendance
        }
      },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    );
    res.json({ success: true, message: 'Laporan operasi harian disimpan.', report });
  }));

  router.get('/operations/today', asyncRoute(async (req, res) => {
    const driver = await getOrCreateDriver(req);
    const reportDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' });
    const report = await DriverDailyReport.findOne({ driverId: driver._id, reportDate });
    res.json({ success: true, reportDate, report });
  }));

  router.post('/complete-update', asyncRoute(async (req, res) => {
    const driver = await getOrCreateDriver(req);
    const missingSections = getMissingSections(driver);
    if (missingSections.length) {
      return res.status(400).json({ success: false, message: 'Sila lengkapkan semua bahagian wajib dahulu.', missingSections });
    }
    driver.updateRequired = false;
    driver.lastUpdateCompletedAt = new Date();
    await driver.save();
    res.json({ success: true, message: 'Terima kasih. Maklumat pemandu telah ditandakan lengkap.', ...safeDriver(driver) });
  }));

  // Admin routes are optional. Supply your existing admin-role middleware when mounting this router.
  if (typeof requireAdmin === 'function') {
    router.get('/admin/all', requireAdmin, asyncRoute(async (req, res) => {
      const drivers = await Driver.find().sort({ updatedAt: -1 }).limit(500);
      res.json({ success: true, drivers: drivers.map((driver) => ({ ...safeDriver(driver), _id: driver._id })) });
    }));

    router.post('/admin/:driverId/request-update', requireAdmin, asyncRoute(async (req, res) => {
      if (!mongoose.isValidObjectId(req.params.driverId)) return res.status(400).json({ success: false, message: 'ID pemandu tidak sah.' });
      const driver = await Driver.findByIdAndUpdate(req.params.driverId, {
        $set: { updateRequired: true, updateRequestedAt: new Date() }
      }, { new: true });
      if (!driver) return res.status(404).json({ success: false, message: 'Pemandu tidak dijumpai.' });
      res.json({ success: true, message: 'Permintaan kemas kini dihantar kepada pemandu.', driver });
    }));

    router.put('/admin/:driverId/students', requireAdmin, asyncRoute(async (req, res) => {
      if (!mongoose.isValidObjectId(req.params.driverId)) return res.status(400).json({ success: false, message: 'ID pemandu tidak sah.' });
      if (!Array.isArray(req.body.students)) return res.status(400).json({ success: false, message: 'Students mestilah senarai.' });
      const students = req.body.students.slice(0, 200).map((s) => ({
        studentId: cleanString(String(s.studentId || ''), 100),
        name: cleanString(s.name, 150),
        school: cleanString(s.school, 150),
        pickupAddress: cleanString(s.pickupAddress, 500),
        guardianName: cleanString(s.guardianName, 150),
        guardianPhone: cleanString(s.guardianPhone, 40),
        active: s.active !== false
      })).filter((s) => s.studentId && s.name);
      const driver = await Driver.findByIdAndUpdate(req.params.driverId, { $set: { assignedStudents: students } }, { new: true, runValidators: true });
      if (!driver) return res.status(404).json({ success: false, message: 'Pemandu tidak dijumpai.' });
      res.json({ success: true, message: 'Senarai pelajar berjaya dikemas kini.', students: driver.assignedStudents });
    }));
  }

  router.use((err, req, res, next) => {
    console.error('[Driver API]', err);
    const status = err.status || 500;
    res.status(status).json({ success: false, message: status === 500 ? 'Ralat pelayan. Sila cuba lagi.' : err.message });
  });

  return router;
};
