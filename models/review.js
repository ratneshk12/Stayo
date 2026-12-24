const mongoose = require("mongoose");

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const reviewPhotoSchema = new mongoose.Schema({
  contentType: { type: String, required: true, enum: PHOTO_TYPES },
  bytes: {
    type: Buffer,
    required: true,
    select: false,
    validate: (bytes) => bytes.length > 0 && bytes.length <= MAX_PHOTO_BYTES,
  },
}, { _id: false });

const reviewSchema = new mongoose.Schema({
  listing: { type: mongoose.Schema.Types.ObjectId, ref: "Listing", required: true },
  author: { type: mongoose.Schema.Types.ObjectId, ref: "User", immutable: true },
  comment: { type: String, required: true, trim: true, maxlength: 500 },
  rating: {
    type: Number,
    required: true,
    min: 1,
    max: 5,
    validate: [Number.isInteger, "Rating must be a whole number."],
  },
  createdAt: { type: Date, default: Date.now },
  initial: { type: Boolean, default: false },
  browserKey: { type: String, select: false },
  photo: reviewPhotoSchema,
});

reviewSchema.index({ listing: 1, createdAt: -1 });
reviewSchema.statics.MAX_PHOTO_BYTES = MAX_PHOTO_BYTES;

module.exports = mongoose.model("Review", reviewSchema);
