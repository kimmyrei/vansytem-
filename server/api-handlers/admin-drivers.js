const bcrypt = require('bcryptjs');
const { ObjectId } = require('mongodb');
const { connectToDatabase } = require('../_db');
const { requireAdmin } = require('../_auth');

const clean = (value, max = 240) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

function publicDriver(driver) {
  // Whitelist fields; never spread database documents into API responses.
  return {
    id: driver._id.toString(),
    email: driver.email || '',
    status: driver.status || 'Inactive',
    verificationStatus: driver.verificationStatus || 'pending',
    updateRequired: Boolean(driver.updateRequired),
    updateRequestedAt: driver.updateRequestedAt || null,
    lastUpdateCompletedAt: driver.lastUpdateCompletedAt || null,
    createdAt: driver.createdAt || null,
    updatedAt: driver.updatedAt || null,
    profile: {
      fullName: driver.profile?.fullName || '',
      email: driver.profile?.email || driver.email || '',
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
      schools: Array.isArray(driver.route?.schools) ? driver.route.schools : [],
      morningStart: driver.route?.morningStart || '',
      afternoonStart: driver.route?.afternoonStart || '',
      stops: Array.isArray(driver.route?.stops) ? driver.route.stops : [],
      notes: driver.route?.notes || ''
    },
    assignedStudents: Array.isArray(driver.assignedStudents) ? driver.assignedStudents.slice(0, 200).map(student => ({ studentId: String(student.studentId || ''), name: student.name || '', school: student.school || '', pickupAddress: student.pickupAddress || '', guardianName: student.guardianName || '', guardianPhone: student.guardianPhone || '', active: student.active !== false })) : []
  };
}

async function loadDrivers(db) {
  const [drivers, students] = await Promise.all([
    db.collection('drivers').find({}).sort({ createdAt: -1 }).limit(500).toArray(),
    db.collection('students').find({ status: { $in: ['Active', 'Accepted'] } }, { projection: { name: 1, school: 1, parentName: 1, parentPhone: 1, homeAddress: 1, pickupLocation: 1, status: 1 } }).sort({ name: 1 }).limit(1000).toArray()
  ]);
  return { drivers: drivers.map(publicDriver), students: students.map(s => ({ id: s._id.toString(), name: s.name || '', school: s.school || '', parentName: s.parentName || '', parentPhone: s.parentPhone || '', pickupAddress: s.pickupLocation || s.homeAddress || '' })) };
}

module.exports = async function handler(req, res) {
  try {
    const { db } = await connectToDatabase();
    const auth = await requireAdmin(db, req, res);
    if (!auth) return;

    if (req.method === 'GET') {
      const data = await loadDrivers(db);
      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(200).json({ success: true, ...data });
    }

    const body = req.body || {};
    const action = clean(body.action, 50);

    if (req.method === 'POST' && action === 'create') {
      const name = clean(body.name, 150);
      const email = clean(body.email, 160).toLowerCase();
      const phone = clean(body.phone, 40);
      const password = String(body.password || '');
      if (!name || name.length > 150 || email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) {
        return res.status(400).json({ success: false, message: 'Masukkan nama, e-mel sah dan kata laluan sementara 12 aksara dan maksimum 72 bait UTF-8.' });
      }
      const existing = await db.collection('drivers').findOne({ email });
      if (existing) return res.status(409).json({ success: false, message: 'E-mel pemandu sudah berdaftar.' });
      const now = new Date();
      const driver = {
        email,
        passwordHash: await bcrypt.hash(password, 12),
        mustChangePassword: true,
        role: 'driver',
        status: 'Active',
        profile: { fullName: name, email, phone, address: '', emergencyContactName: '', emergencyContactPhone: '', photoUrl: '' },
        documents: { licenseNumber: '', licenseClass: '', licenseExpiry: null, licenseFileUrl: '', identityDocumentUrl: '', otherDocumentUrl: '' },
        vehicle: { plateNumber: '', makeModel: '', capacity: null, roadTaxExpiry: null, insuranceExpiry: null, roadTaxFileUrl: '', insuranceFileUrl: '' },
        route: { routeName: '', schools: [], morningStart: '', afternoonStart: '', stops: [], notes: '' },
        assignedStudents: [],
        updateRequired: true,
        updateRequestedAt: now,
        lastUpdateCompletedAt: null,
        verificationStatus: 'pending',
        failedLoginAttempts: 0,
        lockUntil: null,
        createdAt: now,
        updatedAt: now
      };
      await db.collection('drivers').createIndex({ email: 1 }, { unique: true, sparse: true, name: 'driver_email_unique' });
      const result = await db.collection('drivers').insertOne(driver);
      return res.status(201).json({ success: true, message: 'Akaun pemandu berjaya dicipta.', driverId: result.insertedId.toString() });
    }

    if (req.method === 'POST' && action === 'assign-students') {
      const driverId = clean(body.driverId, 80);
      const ids = Array.isArray(body.studentIds) ? [...new Set(body.studentIds.map(id => clean(id, 40)))] : [];
      if (!ObjectId.isValid(driverId) || ids.length > 200 || ids.some(id => !ObjectId.isValid(id))) return res.status(400).json({ success: false, message: 'Maklumat tugasan tidak sah.' });
      const studentIds = ids.map(id => new ObjectId(id));
      const targetDriver = await db.collection('drivers').findOne({ _id: new ObjectId(driverId) });
      if (!targetDriver) return res.status(404).json({ success: false, message: 'Pemandu tidak ditemui.' });
      const students = studentIds.length ? await db.collection('students').find({ _id: { $in: studentIds }, status: { $in: ['Active', 'Accepted'] } }).toArray() : [];
      if (students.length !== studentIds.length) return res.status(400).json({ success: false, message: 'Sebahagian pelajar tidak aktif atau tidak ditemui.' });
      const occupied = studentIds.length ? await db.collection('drivers').find({ _id: { $ne: new ObjectId(driverId) }, 'assignedStudents.studentId': { $in: ids } }, { projection: { profile: 1, assignedStudents: 1 } }).toArray() : [];
      if (occupied.length) {
        const occupiedNames = occupied.map(item => item.profile?.fullName || item.email).filter(Boolean);
        return res.status(409).json({ success: false, message: `Pelajar yang dipilih telah ditugaskan kepada pemandu lain${occupiedNames.length ? ': ' + occupiedNames.join(', ') : ''}.` });
      }
      const assignedStudents = students.map(s => ({ studentId: s._id.toString(), name: clean(s.name, 150), school: clean(s.school, 150), pickupAddress: clean(s.pickupLocation || s.homeAddress, 500), guardianName: clean(s.parentName, 150), guardianPhone: clean(s.parentPhone, 40), active: true }));
      const result = await db.collection('drivers').updateOne({ _id: new ObjectId(driverId) }, { $set: { assignedStudents, updatedAt: new Date() } });
      if (!result.matchedCount) return res.status(404).json({ success: false, message: 'Pemandu tidak ditemui.' });
      return res.status(200).json({ success: true, message: 'Senarai pelajar pemandu dikemas kini.' });
    }

    if (req.method === 'POST' && action === 'update-transport') {
      const driverId = clean(body.driverId, 80);
      if (!ObjectId.isValid(driverId)) return res.status(400).json({ success: false, message: 'ID pemandu tidak sah.' });
      const target = await db.collection('drivers').findOne({ _id: new ObjectId(driverId) }, { projection: { _id: 1 } });
      if (!target) return res.status(404).json({ success: false, message: 'Pemandu tidak ditemui.' });
      const sourceVehicle = body.vehicle && typeof body.vehicle === 'object' ? body.vehicle : {};
      const sourceRoute = body.route && typeof body.route === 'object' ? body.route : {};
      const plateNumber = clean(sourceVehicle.plateNumber, 20).toUpperCase();
      const makeModel = clean(sourceVehicle.makeModel, 120);
      const capacity = Number(sourceVehicle.capacity);
      const datePattern = /^\d{4}-\d{2}-\d{2}$/;
      const parseDate = value => {
        const text = String(value || '');
        if (!datePattern.test(text)) return null;
        const date = new Date(`${text}T00:00:00.000Z`);
        return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text ? date : null;
      };
      const roadTaxExpiry = parseDate(sourceVehicle.roadTaxExpiry);
      const insuranceExpiry = parseDate(sourceVehicle.insuranceExpiry);
      const roadTaxFileUrl = clean(sourceVehicle.roadTaxFileUrl, 1000);
      const insuranceFileUrl = clean(sourceVehicle.insuranceFileUrl, 1000);
      if (!plateNumber || !Number.isInteger(capacity) || capacity < 1 || capacity > 100 || !roadTaxExpiry || !insuranceExpiry) {
        return res.status(400).json({ success: false, message: 'Lengkapkan nombor pendaftaran, kapasiti (1–100), tarikh road tax dan tarikh insurans yang sah.' });
      }
      if ([roadTaxFileUrl, insuranceFileUrl].some(url => url && !/^https:\/\//i.test(url))) {
        return res.status(400).json({ success: false, message: 'Pautan dokumen hanya dibenarkan menggunakan HTTPS.' });
      }
      const routeName = clean(sourceRoute.routeName, 150);
      const schools = Array.isArray(sourceRoute.schools) ? [...new Set(sourceRoute.schools.slice(0, 20).map(item => clean(item, 150)).filter(Boolean))] : [];
      const morningStart = clean(sourceRoute.morningStart, 5);
      const afternoonStart = clean(sourceRoute.afternoonStart, 5);
      const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
      if ((morningStart && !timePattern.test(morningStart)) || (afternoonStart && !timePattern.test(afternoonStart))) {
        return res.status(400).json({ success: false, message: 'Format waktu laluan tidak sah.' });
      }
      const rawStops = Array.isArray(sourceRoute.stops) ? sourceRoute.stops.slice(0, 100) : [];
      const stops = rawStops.map((stop, index) => ({
        name: clean(stop?.name, 150),
        address: clean(stop?.address, 500),
        pickupTime: clean(stop?.pickupTime, 5),
        order: index + 1
      })).filter(stop => stop.name || stop.address);
      if (!routeName || !stops.length || stops.some(stop => !stop.name || !stop.address || (stop.pickupTime && !timePattern.test(stop.pickupTime)))) {
        return res.status(400).json({ success: false, message: 'Masukkan nama laluan dan sekurang-kurangnya satu hentian yang mempunyai nama serta alamat penuh. Semak juga format waktu.' });
      }
      const vehicle = { plateNumber, makeModel, capacity, roadTaxExpiry, insuranceExpiry, roadTaxFileUrl, insuranceFileUrl };
      const route = { routeName, schools, morningStart, afternoonStart, stops, notes: clean(sourceRoute.notes, 1000) };
      await db.collection('drivers').updateOne(
        { _id: new ObjectId(driverId) },
        { $set: { vehicle, route, transportUpdatedAt: new Date(), updatedAt: new Date() } }
      );
      return res.status(200).json({ success: true, message: 'Maklumat van dan laluan telah ditetapkan oleh Admin.' });
    }

    if (req.method === 'POST' && action === 'request-update') {
      const driverId = clean(body.driverId, 80);
      if (!ObjectId.isValid(driverId)) return res.status(400).json({ success: false, message: 'ID pemandu tidak sah.' });
      const result = await db.collection('drivers').updateOne({ _id: new ObjectId(driverId) }, { $set: { updateRequired: true, updateRequestedAt: new Date(), updatedAt: new Date() } });
      if (!result.matchedCount) return res.status(404).json({ success: false, message: 'Pemandu tidak ditemui.' });
      return res.status(200).json({ success: true, message: 'Permintaan kemas kini dihantar.' });
    }

    if (req.method === 'POST' && action === 'set-status') {
      const driverId = clean(body.driverId, 80);
      const status = clean(body.status, 30);
      if (!ObjectId.isValid(driverId) || !['Active', 'Inactive'].includes(status)) return res.status(400).json({ success: false, message: 'Status atau ID pemandu tidak sah.' });
      await db.collection('drivers').updateOne({ _id: new ObjectId(driverId) }, { $set: { status, updatedAt: new Date() } });
      if (status === 'Inactive') await db.collection('auth_sessions').deleteMany({ role: 'driver', userId: new ObjectId(driverId) });
      return res.status(200).json({ success: true, message: 'Status akaun pemandu dikemas kini.' });
    }

    return res.status(405).json({ success: false, message: 'Kaedah atau tindakan tidak disokong.' });
  } catch (error) {
    if (error && error.code === 11000) return res.status(409).json({ success: false, message: 'E-mel pemandu sudah digunakan.' });
    console.error('Admin drivers API error:', error.message);
    return res.status(500).json({ success: false, message: 'Tidak dapat memproses pengurusan pemandu.' });
  }
};
