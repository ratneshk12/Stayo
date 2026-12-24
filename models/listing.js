const mongoose = require("mongoose");
const Schema = mongoose.Schema;
const services = require("../config/services");
const ServiceRequest = require("./service-request");
const Review = require("./review");

const reviewSchema = new Schema({
  rating: {
    type: Number,
    required: true,
    min: 1,
    max: 5,
    validate: [Number.isInteger, "Rating must be a whole number."],
  },
  description: { type: String, required: true, trim: true, maxlength: 500 },
  createdAt: { type: Date, default: Date.now },
}, { _id: false });

const listingSchema = new Schema({
  // Listings created before accounts remain viewable without an owner.
  owner: { type: Schema.Types.ObjectId, ref: "User", immutable: true },
  chatHostKey: { type: String, immutable: true, select: false },
  type: { type: String, enum: ["home", "experience", "service"], default: "home" },
  serviceCategory: { type: String, enum: [...services.keys()] },
  serviceCapacity: { type: Number, min: 1, max: 10000, validate: Number.isInteger },
  servicePackage: { type: String, trim: true, maxlength: 1000 },
  reviews: { type: [reviewSchema], default: undefined },
  title: {
    type: String,
    required: [true, "Please enter a title."],
    trim: true,
  },
  description: {
    type: String,
    trim: true,
    required: [needsListingDetails, "Please enter a description."],
  },
  price: {
    type: Number,
    required: [needsListingDetails, "Please enter a price per night."],
    min: [0, "Price must be zero or greater."],
    cast: "Please enter a valid price per night.",
    validate: [Number.isFinite, "Please enter a valid price per night."],
  },
  image: {
    type: String,
    trim: true,
    set: (value) => (typeof value === "string" && !value.trim() ? undefined : value),
    validate: {
      validator(value) {
        if (!URL.canParse(value)) return false;
        return ["http:", "https:"].includes(new URL(value).protocol);
      },
      message: "Please enter an image URL starting with http:// or https://.",
    },
  },
  location: {
    type: String,
    trim: true,
    required: [needsListingDetails, "Please enter a location."],
  },
  country: {
    type: String,
    trim: true,
    required: [needsListingDetails, "Please enter a country."],
  },
});

function needsListingDetails() {
  return this.type !== "experience";
}

listingSchema.virtual("stayRequests", {
  ref: "ServiceRequest",
  localField: "_id",
  foreignField: "stay",
});

listingSchema.virtual("listingReviews", {
  ref: "Review",
  localField: "_id",
  foreignField: "listing",
});

listingSchema.statics.findWithServiceRequests = async function (id, browserKey) {
  const listing = await this.findById(id).select("+chatHostKey");
  if (listing && browserKey && (!listing.type || listing.type === "home")) {
    await listing.populate({
      path: "stayRequests",
      match: { browserKey },
      select: "stay option scheduledFor status messages",
      options: { sort: { createdAt: -1 }, limit: 20 },
    });
  }
  return listing;
};

// Only clean up linked records when the owner-filtered delete succeeded.
listingSchema.post("findOneAndDelete", async function (listing) {
  if (!listing) return;

  const { session } = this.getOptions();
  await ServiceRequest.deleteMany({
    $or: [{ stay: listing._id }, { offering: listing._id }],
  }, { session });
  await Review.deleteMany({ listing: listing._id }, { session });
});

const Listing = mongoose.model("Listing", listingSchema);
module.exports = Listing;
