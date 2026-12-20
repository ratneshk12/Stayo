const express = require("express");
const mongoose = require("mongoose");
const Listing = require("../models/listing");
const Review = require("../models/review");
const readReviewForm = require("../middleware/readReviewForm");
const { readReview } = require("../schema");
const ExpressError = require("../utils/ExpressError");
const wrapAsync = require("../utils/wrapAsync");
const { browserKey, browserToken, rememberBrowser, newBrowserToken } = require("../utils/service-request-browser");
const { redirectWithFlash } = require("../utils/notices");

// Keep the parent listing ID available as req.params.id.
const router = express.Router({ mergeParams: true });

router.get("/", wrapAsync(async (req, res) => {
  const { id } = req.params;
  const listing = await Listing.findById(id).select("reviews").lean();
  if (!listing) throw new ExpressError(404, "Listing not found.");

  const reviews = await Review.find({ listing: id })
    .select("comment rating createdAt photo.contentType")
    .sort({ createdAt: -1, _id: -1 }).lean();
  res.json({
    reviews: [
      ...reviews.map((review) => ({
        id: review._id, rating: review.rating, comment: review.comment, createdAt: review.createdAt,
        photoUrl: review.photo?.contentType ? `/listings/${id}/reviews/${review._id}/photo` : null,
      })),
      ...(listing.reviews ?? []).slice().reverse().map((review) => ({
        rating: review.rating, comment: review.description, createdAt: review.createdAt, photoUrl: null,
      })),
    ],
  });
}));

router.post("/", readReviewForm, wrapAsync(async (req, res) => {
  const { id } = req.params;
  const review = readReview(req.body?.review);
  if (!await Listing.exists({ _id: id })) throw new ExpressError(404, "Listing not found.");
  const token = browserToken(req) ?? newBrowserToken();
  const savedReview = await Review.create({
    ...review, listing: id, photo: res.locals.reviewPhoto, browserKey: browserKey(token),
  });
  if (!await Listing.exists({ _id: id })) {
    await Review.deleteOne({ _id: savedReview._id });
    throw new ExpressError(404, "Listing not found.");
  }
  rememberBrowser(req, res, token);
  if (req.is("application/json") || req.accepts(["html", "json"]) === "json") {
    return res.status(201).json({
      id: savedReview.id,
      rating: savedReview.rating,
      comment: savedReview.comment,
    });
  }
  return redirectWithFlash(req, res, `/listings/${id}`, "success", "Your review was posted.");
}));

router.delete("/:reviewId", wrapAsync(async (req, res) => {
  const { id, reviewId } = req.params;
  const key = browserKey(browserToken(req));
  if (!key || !mongoose.isObjectIdOrHexString(reviewId)) throw new ExpressError(404, "Review not found.");
  const result = await Review.deleteOne({ _id: reviewId, listing: id, browserKey: key });
  if (!result.deletedCount) throw new ExpressError(404, "Review not found.");
  return redirectWithFlash(req, res, `/listings/${id}`, "success", "Your review was deleted.");
}));

router.get("/:reviewId/photo", wrapAsync(async (req, res) => {
  const { id, reviewId } = req.params;
  if (!mongoose.isObjectIdOrHexString(reviewId)) throw new ExpressError(404, "Review photo not found.");
  const review = await Review.findOne({ _id: reviewId, listing: id }).select("+photo.bytes");
  if (!review?.photo?.bytes) throw new ExpressError(404, "Review photo not found.");
  res.set("X-Content-Type-Options", "nosniff");
  res.set("Cache-Control", "no-store");
  res.type(review.photo.contentType).send(review.photo.bytes);
}));

module.exports = router;
