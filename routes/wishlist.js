const express = require("express");
const mongoose = require("mongoose");
const Listing = require("../models/listing");
const ExpressError = require("../utils/ExpressError");
const wrapAsync = require("../utils/wrapAsync");

const router = express.Router();

router.get("/", (req, res) => {
  res.render("listings/index", {
    isWishlist: true, allListings: [], category: "all", serviceStay: null,
  });
});

// The browser stores only IDs. Fetch current prices and skip deleted listings.
router.post("/items", wrapAsync(async (req, res) => {
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || !ids.every(id => typeof id === "string" && mongoose.isObjectIdOrHexString(id))) {
    throw new ExpressError(400, "Invalid wishlist listing IDs.");
  }
  const uniqueIds = [...new Set(ids.map(id => id.toLowerCase()))];
  const listings = await Listing.find({ _id: { $in: uniqueIds } })
    .select("title image location country type price reviews.rating")
    .populate({ path: "listingReviews", select: "listing rating initial" });
  const byId = new Map(listings.map(listing => [listing.id, listing]));
  res.set("Cache-Control", "private, no-store");
  res.render("listings/cards", { allListings: uniqueIds.map(id => byId.get(id)).filter(Boolean) });
}));

module.exports = router;
