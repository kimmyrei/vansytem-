const mongoose = require('mongoose');

const AttendanceSchema = new mongoose.Schema({
  studentId: { type: String, required: true, trim: true },
  studentName: { type: String, trim: true, default: '' },
  status: { type: String, enum: ['boarded', 'not-boarded', 'dropped-off', 'absent'], required: true },
  recordedAt: { type: Date, default: Date.now }
}, { _id: false });

const DriverDailyReportSchema = new mongoose.Schema({
  driverId: { type: mongoose.Schema.Types.ObjectId, ref: 'Driver', required: true, index: true },
  reportDate: { type: String, required: true }, // YYYY-MM-DD in the driver's local date
  tripStatus: {
    type: String,
    enum: ['not-started', 'on-route-to-school', 'arrived-school', 'on-route-home', 'completed', 'cancelled'],
    default: 'not-started'
  },
  note: { type: String, trim: true, default: '' },
  vehicleIssue: { type: String, trim: true, default: '' },
  attendance: { type: [AttendanceSchema], default: [] }
}, { timestamps: true });

DriverDailyReportSchema.index({ driverId: 1, reportDate: 1 }, { unique: true });
module.exports = mongoose.models.DriverDailyReport || mongoose.model('DriverDailyReport', DriverDailyReportSchema);
