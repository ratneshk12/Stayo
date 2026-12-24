const express = require("express");
const mongoose = require("mongoose");
const Listing = require("../models/listing");
const Review = require("../models/review");
const { requireLogin, requireOwner } = require("../middleware/auth");
const readReviewForm = require("../middleware/readReviewForm");
const { validateListing, readReview, readExperienceTitle } = require("../schema");
const ExpressError = require("../utils/ExpressError");
const wrapAsync = require("../utils/wrapAsync");
const { browserKey, browserToken } = require("../utils/service-request-browser");
const { redirectWithFlash } = require("../utils/notices");
const { chatKey, ensureChatKey, listingHost } = require("../utils/chatIdentity");

const router = express.Router();

function missingListing(req, res, message = "Listing not found.") {
  if (!req.is("application/json") && req.accepts(["json", "html"]) === "html") {
    return redirectWithFlash(req, res, "/listings", "error", message);
  }
  throw new ExpressError(404, message);
}

router.param("id", (req, res, next, id) => {
  if (!mongoose.isObjectIdOrHexString(id)) {
    return next(new ExpressError(400, "Invalid listing ID."));
  }
  next();
});

router.use("/:id/reviews", require("./review"));

// Shared by the homepage and the listings index.
const showListings = wrapAsync(async (req, res) => {
  // Keep the original mobile Wishlist link working.
  if (req.query.saved === "1") {
    const params = new URLSearchParams();
    for (const name of ["q", "max"]) {
      if (typeof req.query[name] === "string") params.set(name, req.query[name]);
    }
    return res.redirect(params.size ? "/wishlist?" + params : "/wishlist");
  }
  const filters = new Map([
    ["homes", { $or: [{ type: "home" }, { type: { $exists: false } }] }],
    ["experiences", { type: "experience" }],
    ["services", { type: "service" }],
  ]);
  const category = filters.has(req.query.category) ? req.query.category : "all";
  const stayId = category === "services" ? req.query.stay : undefined;
  if (stayId !== undefined && !mongoose.isObjectIdOrHexString(stayId)) {
    throw new ExpressError(400, "Invalid stay.");
  }
  const [allListings, serviceStay] = await Promise.all([
    Listing.find(filters.get(category) ?? {}),
    stayId ? Listing.findOne({ _id: stayId, ...filters.get("homes") }) : null,
  ]);
  if (stayId && !serviceStay) throw new ExpressError(404, "Stay not found.");
  if (allListings.length) {
    await Listing.populate(allListings, {
      path: "listingReviews", select: "listing rating initial",
    });
  }
  res.render("listings/index", { allListings, category, serviceStay, isWishlist: false });
});

router.get("/", showListings);

// New Route - Form to create listing
router.get("/new", requireLogin, (req, res) => {
  if (req.query.type === "experience") return res.render("listings/new-experience");
  const type = req.query.type === "service" ? "service" : "home";
  res.render("listings/new", { type });
});

// Show Route - Single Listing
router.get("/:id", wrapAsync(async (req, res) => {
  const { id } = req.params;
  const key = browserKey(browserToken(req));
  const listing = await Listing.findWithServiceRequests(id, key);
  if (!listing) return missingListing(req, res);
  res.set("Cache-Control", "private, no-store");
  await listing.populate({
    path: "listingReviews", select: "listing author comment rating photo.contentType",
    options: { sort: { createdAt: -1, _id: -1 } },
  });
  const host = listingHost(req, listing);
  res.render("listings/show", {
    listing, serviceRequests: listing.stayRequests ?? [],
    canMessage: Boolean(host), isChatHost: host === chatKey(req),
  });
}));

async function addListing(req, res) {
  const listing = res.locals.validatedListing;
  listing.owner = req.user._id;
  listing.chatHostKey = ensureChatKey(req, res);
  await listing.save();
  const destination = listing.type === "service" ? "/listings?category=services" : "/listings";
  return redirectWithFlash(req, res, destination, "success", "Listing published successfully.");
}

router.post("/", requireLogin, validateListing, wrapAsync(addListing));

router.post("/experiences", requireLogin, readReviewForm, wrapAsync(async (req, res) => {
  const title = readExperienceTitle(req.body?.experience?.title);
  const review = readReview(req.body?.review);
  const listing = new Listing({ type: "experience", title, owner: req.user._id, chatHostKey: ensureChatKey(req, res) });
  await listing.validate();
  const savedReview = await Review.create({
    ...review, listing: listing._id, author: req.user._id, initial: true, photo: res.locals.reviewPhoto,
  });
  try {
    await listing.save();
  } catch (error) {
    await Review.deleteOne({ _id: savedReview._id, listing: listing._id, author: req.user._id });
    throw error;
  }
  return redirectWithFlash(req, res, `/listings/${listing.id}`, "success", "Thanks for sharing your experience!");
}));

// Edit Route - Form to edit listing
router.get("/:id/edit", requireLogin, requireOwner, (req, res) => {
  const listing = res.locals.ownedListing;
  if (listing.type === "experience" && listing.price == null) {
    return res.render("listings/new-experience", { listing });
  }
  res.render("listings/edit", { listing });
});

router.put("/:id/experience", requireLogin, requireOwner, wrapAsync(async (req, res) => {
  const { id } = req.params;
  const title = readExperienceTitle(req.body?.experience?.title);
  const result = await Listing.updateOne(
    { _id: id, owner: req.user._id, type: "experience" }, { $set: { title } }, { runValidators: true },
  );
  if (!result.matchedCount) return missingListing(req, res, "Experience not found.");
  return redirectWithFlash(req, res, `/listings/${id}`, "success", "Listing updated successfully.");
}));

// Update Route - Update listing
router.put("/:id", requireLogin, requireOwner, validateListing, wrapAsync(async (req, res) => {
  const { id } = req.params;
  const { _id, type, reviews, owner, chatHostKey, ...fields } = res.locals.validatedListing.toObject();
  const update = { $set: fields };
  const unset = {};
  if (fields.image === undefined) unset.image = 1;
  if (fields.serviceCategory && fields.serviceCategory !== "events") {
    unset.serviceCapacity = 1;
    unset.servicePackage = 1;
  }
  if (Object.keys(unset).length) update.$unset = unset;
  const filter = { _id: id, owner: req.user._id };
  if (fields.serviceCategory) filter.type = "service";
  const listing = await Listing.findOneAndUpdate(filter, update, { runValidators: true });
  if (!listing) return missingListing(req, res);
  return redirectWithFlash(req, res, `/listings/${id}`, "success", "Listing updated successfully.");
}));

async function deleteListing(req, res) {
  const { id } = req.params;
  const listing = await Listing.findOneAndDelete({ _id: id, owner: req.user._id });
  if (!listing) return missingListing(req, res);
  return redirectWithFlash(req, res, "/listings", "success", "Listing deleted successfully.");
}

router.delete("/:id", requireLogin, requireOwner, wrapAsync(deleteListing));

module.exports = { router, showListings };
