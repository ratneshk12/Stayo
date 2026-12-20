const express = require("express");
const Review = require("../models/review");
const ExpressError = require("../utils/ExpressError");
const wrapAsync = require("../utils/wrapAsync");

const readMultipartBody = express.raw({
  type: "multipart/form-data",
  limit: Review.MAX_PHOTO_BYTES + 64 * 1024,
  inflate: false,
});
const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function imageType(bytes) {
  if (bytes.length >= 12 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(pngHeader) && bytes.toString("ascii", 12, 16) === "IHDR") return "image/png";
  if (bytes.length >= 16 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP" &&
      ["VP8 ", "VP8L", "VP8X"].includes(bytes.toString("ascii", 12, 16))) return "image/webp";
}

const parseReviewForm = wrapAsync(async (req, res, next) => {
  if (!req.is("multipart/form-data")) return next();
  let form;
  try {
    form = await new Response(req.body, { headers: { "content-type": req.get("content-type") } }).formData();
  } catch {
    throw new ExpressError(400, "The review form upload could not be read.");
  }

  const photoFiles = form.getAll("review[photo]");
  if (photoFiles.length > 1 || (typeof photoFiles[0] === "string" && photoFiles[0] !== "")) {
    throw new ExpressError(400, "Choose one photo for your review.");
  }
  const file = photoFiles[0];
  if (file && (file.size || file.name)) {
    if (file.size > Review.MAX_PHOTO_BYTES) throw new ExpressError(413, "Review photos must be 5 MB or smaller.");
    const bytes = Buffer.from(await file.arrayBuffer());
    const contentType = imageType(bytes);
    if (!contentType) throw new ExpressError(400, "Choose a JPEG, PNG, or WebP photo.");
    res.locals.reviewPhoto = { bytes, contentType };
  }

  req.body = {
    review: { rating: form.get("review[rating]"), comment: form.get("review[comment]") },
    experience: { title: form.get("experience[title]") },
  };
  next();
});

module.exports = [readMultipartBody, parseReviewForm];
