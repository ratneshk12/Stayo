const mongoose = require("mongoose");
const services = require("../config/services");

const serviceRequestSchema = new mongoose.Schema({
  category: { type: String, required: true, enum: [...services.keys()] },
  option: {
    type: String,
    required: true,
    validate: {
      validator(value) { return services.get(this.category)?.options.includes(value); },
      message: "Choose an option for this service.",
    },
  },
  stay: { type: mongoose.Schema.Types.ObjectId, ref: "Listing" },
  offering: { type: mongoose.Schema.Types.ObjectId, ref: "Listing" },
  guestName: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, trim: true, maxlength: 254, match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
  scheduledFor: { type: String, required: true },
  guests: { type: Number, required: true, min: 1, max: 10000, validate: Number.isInteger },
  details: { type: Map, of: String },
  notes: { type: String, trim: true, maxlength: 1000 },
  status: { type: String, enum: ["pending", "confirmed", "rejected"], default: "pending" },
  messages: [{ type: String, trim: true, maxlength: 500 }],
  browserKey: { type: String, select: false, index: true },
}, { timestamps: true });

serviceRequestSchema.statics.recentForBrowser = function (browserKey, filter) {
  if (!browserKey) return [];
  return this.find({ ...filter, browserKey })
    .select("option scheduledFor status messages")
    .sort({ createdAt: -1 }).limit(20).lean();
};

module.exports = mongoose.model("ServiceRequest", serviceRequestSchema);
