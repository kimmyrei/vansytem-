const { ObjectId } = require('mongodb');
const bcrypt = require('bcryptjs');
const { connectToDatabase } = require('../_db');
const { requireDriver } = require('../_auth');

const clean = (value, max = 500) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '';

function malaysiaToday() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const part = (type) => parts.find(item => item.type === type)?.value || '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function isValidFutureOrToday(value) {
  if (!value) return false;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  return date.toISOString().slice(0, 10) >= malaysiaToday();
}

function missingSections(driver) {
  const p = driver.profile || {}, d = driver.documents || {}, v = driver.vehicle || {}, r = driver.route || {};
  const missing = [];
  if (!p.fullName || !p.phone || !p.address || !p.emergencyContactName || !p.emergencyContactPhone) missing.push('profile');
  // A private document-storage upload endpoint is not part of the current deployment.
  // Do not block first-time registration on a public file URL; verify the license details first.
  if (!d.licenseNumber || !d.licenseClass || !isValidFutureOrToday(d.licenseExpiry)) missing.push('documents');
  const capacity = Number(v.capacity);
  if (!v.plateNumber || !Number.isInteger(capacity) || capacity < 1 || capacity > 100 || !isValidFutureOrToday(v.roadTaxExpiry) || !isValidFutureOrToday(v.insuranceExpiry)) missing.push('vehicle');
  if (!r.routeName || !Array.isArray(r.stops) || !r.stops.some(stop => stop.name && stop.address)) missing.push('route');
  return missing;
}

function safeDriver(driver) {
  // Return only data needed by the driver's own dashboard.
  const safe = {
    id: driver._id.toString(),
    email: driver.email || '',
    status: driver.status || 'Inactive',
    verificationStatus: driver.verificationStatus || 'pending',
    profile: {
      fullName: driver.profile?.fullName || '',
      phone: driver.profile?.phone || '',
      address: driver.profile?.address || '',
      emergencyContactName: driver.profile?.emergencyContactName || '',
      emergencyContactPhone: driver.profile?.emergencyContactPhone || '',
      photoUrl: driver.profile?.photoUrl || ''
    },
    documents: {
      licenseNumber: driver.documents?.licenseNumber || '',
      licenseClass: driver.documents?.licenseClass || '',
      licenseExpiry: driver.documents?.licenseExpiry || null,
      licenseFileUrl: driver.documents?.licenseFileUrl || '',
      identityDocumentUrl: driver.documents?.identityDocumentUrl || '',
      otherDocumentUrl: driver.documents?.otherDocumentUrl || ''
    },
    vehicle: {
      plateNumber: driver.vehicle?.plateNumber || '',
      makeModel: driver.vehicle?.makeModel || '',
      capacity: driver.vehicle?.capacity || null,
      roadTaxExpiry: driver.vehicle?.roadTaxExpiry || null,
      insuranceExpiry: driver.vehicle?.insuranceExpiry || null,
      roadTaxFileUrl: driver.vehicle?.roadTaxFileUrl || '',
      insuranceFileUrl: driver.vehicle?.insuranceFileUrl || ''
    },
    route: {
      routeName: driver.route?.routeName || '',
      schools: Array.isArray(driver.route?.schools) ? driver.route.schools.slice(0, 20) : [],
      morningStart: driver.route?.morningStart || '',
      afternoonStart: driver.route?.afternoonStart || '',
      stops: Array.isArray(driver.route?.stops) ? driver.route.stops.slice(0, 100).map((stop, index) => ({ name: stop.name || '', address: stop.address || '', pickupTime: stop.pickupTime || '', order: Number(stop.order || index + 1) })) : [],
      notes: driver.route?.notes || ''
    },
    assignedStudents: Array.isArray(driver.assignedStudents) ? driver.assignedStudents.slice(0, 200).map(student => ({ studentId: String(student.studentId || ''), name: student.name || '', school: student.school || '', pickupAddress: student.pickupAddress || '', guardianName: student.guardianName || '', guardianPhone: student.guardianPhone || '', active: student.active !== false })) : [],
    updateRequired: Boolean(driver.updateRequired),
    mustChangePassword: Boolean(driver.mustChangePassword),
    updateRequestedAt: driver.updateRequestedAt || null,
    lastUpdateCompletedAt: driver.lastUpdateCompletedAt || null
  };
  const missing = missingSections(safe);
  return { driver: safe, missingSections: missing, showUpdateReminder: Boolean(safe.updateRequired || missing.length), updateRequired: Boolean(safe.updateRequired) };
}

module.exports = async function handler(req, res) {
  try {
    const { db } = await connectToDatabase();
    const auth = await requireDriver(db, req, res);
    if (!auth) return;
    const driver = auth.user;
    const action = String(req.query.action || '').trim();

    if (req.method === 'POST' && action === 'change-password') {
      const oldPassword = String(req.body?.oldPassword || '');
      const newPassword = String(req.body?.newPassword || '');
      if (!oldPassword || newPassword.length < 12 || newPassword.length > 128 || Buffer.byteLength(newPassword, 'utf8') > 72) {
        return res.status(400).json({ success: false, message: 'Kata laluan baharu mesti sekurang-kurangnya 12 aksara dan maksimum 72 bait UTF-8.' });
      }
      if (oldPassword === newPassword) {
        return res.status(400).json({ success: false, message: 'Kata laluan baharu mesti berbeza daripada kata laluan semasa.' });
      }
      const passwordMatches = await bcrypt.compare(oldPassword, driver.passwordHash || '');
      if (!passwordMatches) return res.status(401).json({ success: false, message: 'Kata laluan semasa tidak betul.' });
      const passwordHash = await bcrypt.hash(newPassword, 12);
      await db.collection('drivers').updateOne({ _id: driver._id }, { $set: { passwordHash, mustChangePassword: false, passwordChangedAt: new Date(), failedLoginAttempts: 0, lockUntil: null, updatedAt: new Date() } });
      await db.collection('auth_sessions').deleteMany({ role: 'driver', userId: driver._id, _id: { $ne: auth.sessionId } });
      return res.status(200).json({ success: true, message: 'Kata laluan berjaya ditukar. Akaun anda kini boleh digunakan.' });
    }

    if (driver.mustChangePassword && action !== 'me') {
      return res.status(403).json({ success: false, code: 'PASSWORD_CHANGE_REQUIRED', message: 'Sila tukar kata laluan sementara sebelum menggunakan Driver Dashboard.' });
    }

    if (req.method === 'GET' && action === 'me') {
      const assigned = driver.assignedStudents || [];
      const response = safeDriver(driver);
      response.driver.assignedStudents = assigned;
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(200).json({ success: true, ...response });
    }

    // First-time registration (or an admin-requested profile update) must be
    // completed before the driver can access students or daily operations.
    // Existing PATCH actions are reused; no new endpoint or Serverless Function
    // is introduced by this onboarding gate.
    const onboardingPending = missingSections(driver).length > 0 || Boolean(driver.updateRequired);
    const allowedDuringOnboarding = new Set(['profile', 'documents', 'vehicle', 'route', 'complete-update']);
    if (onboardingPending && !allowedDuringOnboarding.has(action)) {
      return res.status(403).json({
        success: false,
        code: 'DRIVER_SETUP_REQUIRED',
        message: 'Lengkapkan pendaftaran pemandu sebelum menggunakan dashboard.',
        missingSections: missingSections(driver)
      });
    }

    if (req.method === 'GET' && action === 'operations-today') {
      const date = malaysiaToday();
      const report = await db.collection('driver_daily_reports').findOne({ driverId: driver._id.toString(), reportDate: date });
      return res.status(200).json({ success: true, reportDate: date, report });
    }

    if (req.method === 'PATCH' && ['profile', 'documents', 'vehicle', 'route'].includes(action)) {
      const body = req.body || {};
      const allowed = {
        profile: ['fullName', 'phone', 'address', 'emergencyContactName', 'emergencyContactPhone', 'photoUrl'],
        documents: ['licenseNumber', 'licenseClass', 'licenseFileUrl', 'identityDocumentUrl', 'otherDocumentUrl'],
        vehicle: ['plateNumber', 'makeModel', 'roadTaxFileUrl', 'insuranceFileUrl'],
        route: ['routeName', 'morningStart', 'afternoonStart', 'notes']
      }[action];
      const section = { ...(driver[action] || {}) };
      for (const field of allowed) {
        if (body[field] === undefined) continue;
        const value = clean(body[field], field.endsWith('Url') ? 1000 : 500);
        if (field.endsWith('Url') && value && !/^https:\/\//i.test(value)) return res.status(400).json({ success: false, message: 'Pautan dokumen mesti menggunakan HTTPS.' });
        section[field] = field === 'plateNumber' ? value.toUpperCase() : value;
      }
      if (action === 'documents' && body.licenseExpiry !== undefined) {
        const date = body.licenseExpiry ? new Date(`${body.licenseExpiry}T00:00:00.000Z`) : null;
        if (date && (Number.isNaN(date.getTime()) || !/^\d{4}-\d{2}-\d{2}$/.test(String(body.licenseExpiry)))) return res.status(400).json({ success: false, message: 'Tarikh lesen tidak sah.' });
        section.licenseExpiry = date;
      }
      if (action === 'vehicle') {
        if (body.capacity !== undefined) {
          const capacity = Number(body.capacity);
          if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100) return res.status(400).json({ success: false, message: 'Kapasiti van mesti antara 1 hingga 100.' });
          section.capacity = capacity;
        }
        for (const field of ['roadTaxExpiry', 'insuranceExpiry']) if (body[field] !== undefined) {
          const date = body[field] ? new Date(`${body[field]}T00:00:00.000Z`) : null;
          if (date && (Number.isNaN(date.getTime()) || !/^\d{4}-\d{2}-\d{2}$/.test(String(body[field])))) return res.status(400).json({ success: false, message: 'Tarikh dokumen kenderaan tidak sah.' });
          section[field] = date;
        }
      }
      if (action === 'route') {
        if (body.schools !== undefined) {
          if (!Array.isArray(body.schools)) return res.status(400).json({ success: false, message: 'Sekolah mesti dihantar sebagai senarai.' });
          section.schools = body.schools.slice(0, 20).map(x => clean(x, 150)).filter(Boolean);
        }
        if (body.stops !== undefined) {
          if (!Array.isArray(body.stops)) return res.status(400).json({ success: false, message: 'Hentian mesti dihantar sebagai senarai.' });
          section.stops = body.stops.slice(0, 100).map((stop, index) => ({ name: clean(stop?.name, 150), address: clean(stop?.address, 500), pickupTime: clean(stop?.pickupTime, 20), order: Number.isInteger(Number(stop?.order)) ? Number(stop.order) : index + 1 })).filter(stop => stop.name || stop.address);
        }
      }
      await db.collection('drivers').updateOne({ _id: driver._id }, { $set: { [action]: section, updatedAt: new Date() } });
      const updated = await db.collection('drivers').findOne({ _id: driver._id });
      return res.status(200).json({ success: true, message: 'Maklumat berjaya disimpan.', ...safeDriver(updated) });
    }

    if (req.method === 'PUT' && action === 'operations-today') {
      const body = req.body || {};
      const statuses = ['not-started', 'on-route-to-school', 'arrived-school', 'on-route-home', 'completed', 'cancelled'];
      if (body.tripStatus && !statuses.includes(body.tripStatus)) return res.status(400).json({ success: false, message: 'Status perjalanan tidak sah.' });
      const assigned = new Map((driver.assignedStudents || []).filter(s => s.active !== false).map(s => [String(s.studentId), s]));
      const attendance = Array.isArray(body.attendance) ? body.attendance.slice(0, 200).flatMap(item => {
        const student = assigned.get(String(item?.studentId || ''));
        if (!student || !['boarded', 'not-boarded', 'dropped-off', 'absent'].includes(item?.status)) return [];
        return [{ studentId: student.studentId, studentName: student.name, status: item.status, recordedAt: new Date() }];
      }) : [];
      const reportDate = clean(body.reportDate, 10) || malaysiaToday();
      if (reportDate !== malaysiaToday()) return res.status(400).json({ success: false, message: 'Laporan pemandu hanya boleh dihantar untuk tarikh hari ini.' });
      const result = await db.collection('driver_daily_reports').updateOne(
        { driverId: driver._id.toString(), reportDate },
        { $set: { tripStatus: body.tripStatus || 'not-started', note: clean(body.note, 1000), vehicleIssue: clean(body.vehicleIssue, 1000), attendance, updatedAt: new Date() }, $setOnInsert: { createdAt: new Date() } },
        { upsert: true }
      );
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(200).json({ success: true, message: 'Laporan operasi harian disimpan.', reportId: result.upsertedId?.toString() || '' });
    }

    if (req.method === 'POST' && action === 'complete-update') {
      const missing = missingSections(driver);
      if (missing.length) return res.status(400).json({ success: false, message: 'Sila lengkapkan semua bahagian wajib dahulu.', missingSections: missing });
      await db.collection('drivers').updateOne({ _id: driver._id }, { $set: { updateRequired: false, lastUpdateCompletedAt: new Date(), updatedAt: new Date() } });
      const updated = await db.collection('drivers').findOne({ _id: driver._id });
      return res.status(200).json({ success: true, message: 'Kemas kini berjaya disahkan.', ...safeDriver(updated) });
    }

    return res.status(405).json({ success: false, message: 'Kaedah atau tindakan tidak disokong.' });
  } catch (error) {
    console.error('Driver API error:', error.message);
    return res.status(500).json({ success: false, message: 'Tidak dapat memproses permintaan pemandu.' });
  }
};
