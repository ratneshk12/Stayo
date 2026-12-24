const Listing = require("../models/listing");
const ExpressError = require("../utils/ExpressError");
const { redirectWithFlash } = require("../utils/notices");

// Return only to ordinary pages on this site, never an external URL, API, or host link.
function safeReturnTo(value) {
  if (typeof value !== "string" || value.length > 2048 || !/^\/(?!\/)/.test(value) ||
      /[\\\u0000-\u001f]/.test(value)) return null;
  const url = new URL(value, "https://stayo.invalid");
  const allowed = /^\/(?:listings(?:\/(?:new|[a-f\d]{24}(?:\/edit)?|services\/[a-z-]+))?|account\/photo|messages|wishlist|about|help|trips)?$/i;
  return allowed.test(url.pathname) ? url.pathname + url.search : null;
}

function accountLocals(req, res, next) {
  res.locals.currentUser = req.user || null;
  res.locals.returnTo = safeReturnTo(req.originalUrl) || safeReturnTo(req.session.returnTo) || "/";
  if (req.user) res.set("Cache-Control", "private, no-store");
  next();
}

function requireLogin(req, res, next) {
  if (req.isAuthenticated()) return next();
  const message = "Please log in to continue.";
  if (req.is("application/json") || (req.method !== "GET" && !req.get("accept")?.includes("text/html")) ||
      req.accepts(["html", "json"]) === "json") {
    return res.status(401).json({ error: message });
  }
  if (req.method === "GET") req.session.returnTo = safeReturnTo(req.originalUrl);
  return redirectWithFlash(req, res, "/login", "error", message);
}

async function requireOwner(req, res, next) {
  const listing = await Listing.findById(req.params.id);
  if (!listing) throw new ExpressError(404, "Listing not found.");
  if (!req.user || !listing.owner?.equals(req.user._id)) {
    throw new ExpressError(403, "Only the owner can change this listing.");
  }
  res.locals.ownedListing = listing;
  next();
}

// Browser forms and fetch requests must come from the same origin as Stayo.
function sameOrigin(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.get("origin");
  const referrer = req.get("referer");
  const expected = req.protocol + "://" + req.get("host");
  const source = origin || (referrer && URL.canParse(referrer) ? new URL(referrer).origin : null);
  if (req.get("sec-fetch-site") === "cross-site" || (source && source !== expected)) {
    return next(new ExpressError(403, "Please submit this form from Stayo."));
  }
  next();
}

module.exports = { requireLogin, requireOwner, accountLocals, safeReturnTo, sameOrigin };
