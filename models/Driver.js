const mongoose = require('mongoose');

const StopSchema = new mongoose.Schema({
  name: { type: String, trim: true, default: '' },
  address: { type: String, trim: true, default: '' },
  pickupTime: { type: String, trim: true, default: '' },
  order: { type: Number, default: 0 }
}, { _id: true });

const AssignedStudentSchema = new mongoose.Schema({
  studentId: { type: String, trim: true, required: true },
  name: { type: String, trim: true, required: true },
  school: { type: String, trim: true, default: '' },
  pickupAddress: { type: String, trim: true, default: '' },
  guardianName: { type: String, trim: true, default: '' },
  guardianPhone: { type: String, trim: true, default: '' },
  active: { type: Boolean, default: true }
}, { _id: false });

const DriverSchema = new mongoose.Schema({
  // Link this to the authenticated user already stored by your existing login system.
  userId: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true, index: true },
  profile: {
    fullName: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    email: { type: String, trim: true, lowercase: true, default: '' },
    address: { type: String, trim: true, default: '' },
    emergencyContactName: { type: String, trim: true, default: '' },
    emergencyContactPhone: { type: String, trim: true, default: '' },
    photoUrl: { type: String, trim: true, default: '' }
  },
  documents: {
    licenseNumber: { type: String, trim: true, default: '' },
    licenseClass: { type: String, trim: true, default: '' },
    licenseExpiry: { type: Date, default: null },
    licenseFileUrl: { type: String, trim: true, default: '' },
    identityDocumentUrl: { type: String, trim: true, default: '' },
    otherDocumentUrl: { type: String, trim: true, default: '' }
  },
  vehicle: {
    plateNumber: { type: String, trim: true, uppercase: true, default: '' },
    makeModel: { type: String, trim: true, default: '' },
    capacity: { type: Number, min: 1, default: null },
    roadTaxExpiry: { type: Date, default: null },
    insuranceExpiry: { type: Date, default: null },
    roadTaxFileUrl: { type: String, trim: true, default: '' },
    insuranceFileUrl: { type: String, trim: true, default: '' }
  },
  route: {
    routeName: { type: String, trim: true, default: '' },
    schools: [{ type: String, trim: true }],
    morningStart: { type: String, trim: true, default: '' },
    afternoonStart: { type: String, trim: true, default: '' },
    stops: { type: [StopSchema], default: [] },
    notes: { type: String, trim: true, default: '' }
  },
  assignedStudents: { type: [AssignedStudentSchema], default: [] },
  updateRequired: { type: Boolean, default: true },
  updateRequestedAt: { type: Date, default: Date.now },
  lastUpdateCompletedAt: { type: Date, default: null },
  verificationStatus: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' }
}, { timestamps: true });

function getMissingSections(driver) {
  const missing = [];
  const p = driver.profile || {};
  const d = driver.documents || {};
  const v = driver.vehicle || {};
  const r = driver.route || {};

  if (!p.fullName || !p.phone || !p.address) missing.push('profile');
  if (!d.licenseNumber || !d.licenseExpiry || !d.licenseFileUrl) missing.push('documents');
  if (!v.plateNumber || !v.capacity || !v.roadTaxExpiry || !v.insuranceExpiry) missing.push('vehicle');
  if (!r.routeName || !Array.isArray(r.stops) || r.stops.length === 0) missing.push('route');
  return missing;
}

const Driver = mongoose.models.Driver || mongoose.model('Driver', DriverSchema);
module.exports = Driver;
module.exports.getMissingSections = getMissingSections;
