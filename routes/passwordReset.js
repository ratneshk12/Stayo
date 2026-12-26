const router = require("express").Router();
const { createHash, randomBytes } = require("node:crypto");
const { promisify } = require("node:util");
const { rateLimit } = require("express-rate-limit");
const { waitUntil } = require("@vercel/functions");
const User = require("../models/user");
const providers = require("../config/authProviders");
const { safeReturnTo } = require("../middleware/auth");
const { redirectWithFlash } = require("../utils/notices");

const startPath = "/forgot-password";
const resetPath = "/reset-password";
const digest = token => createHash("sha256").update(token).digest("hex");
function fail(req, res, message, path = startPath, invalid) {
  const form = { invalid };
  if (req.route.path === startPath && req.method === "POST") {
    const email = req.body?.email;
    if (typeof email === "string" && email.length <= 254) form.email = email.trim();
  }
  return redirectWithFlash(req, res, path, "error", message, form);
}

const sendLimit = rateLimit({
  windowMs: 15 * 60000, limit: 6,
  handler: (req, res) => fail(req, res, "Too many requests. Please try again in 15 minutes."),
});
const emailLimit = rateLimit({
  windowMs: 60000, limit: 1, keyGenerator: req => req.resetEmail,
  handler: (req, res) => fail(req, res, "Please wait a minute before requesting another link."),
});
const verifyLimit = rateLimit({
  windowMs: 15 * 60000, limit: 30,
  handler: (req, res) => fail(req, res, "Too many attempts. Please try again in 15 minutes."),
});

router.use([startPath, resetPath], (req, res, next) => {
  res.set({ "Cache-Control": "private, no-store", "Referrer-Policy": "same-origin" });
  next();
});

router.get(startPath, (req, res) => {
  res.render("users/forgot-password", {
    step: req.query.sent === "1" ? "sent" : "request",
    minutes: providers.resetMinutes,
    returnTo: safeReturnTo(req.query.returnTo) || res.locals.returnTo,
  });
});

async function sendLink(email) {
  const token = randomBytes(32).toString("hex");
  const resetDigest = digest(token);
  const resetExpiresAt = new Date(Date.now() + providers.resetMinutes * 60000);
  // Previously verified email-only members can set their first password here.
  const user = await User.findOneAndUpdate({
    email, $or: [{ hash: { $ne: null }, salt: { $ne: null } }, { emailVerified: true }],
  }, { $set: { resetDigest, resetExpiresAt } }, { timestamps: false }).select("_id");
  if (!user) return;
  try {
    await providers.sendResetLink(email, token);
  } catch (error) {
    await User.updateOne({ _id: user._id, resetDigest },
      { $unset: { resetDigest: 1, resetExpiresAt: 1 } }, { timestamps: false });
    throw error;
  }
}

router.post(startPath, (req, res, next) => {
  req.session.returnTo = safeReturnTo(req.body?.returnTo) || res.locals.returnTo;
  next();
}, sendLimit, (req, res, next) => {
  if (!providers.sendResetLink) return fail(req, res, "Password reset is temporarily unavailable.");
  const email = req.body?.email;
  if (typeof email !== "string" || email.length > 254 ||
      !/^[a-z0-9.!#$%&'*+/=?^_~{|}-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email.trim())) {
    return fail(req, res, "Enter a valid email address.", startPath, "email");
  }
  req.resetEmail = email.trim().toLowerCase();
  next();
}, emailLimit, (req, res) => {
  // The response is identical regardless of account existence or mail delivery.
  waitUntil(sendLink(req.resetEmail).catch(() => console.error("Could not send a password reset link.")));
  res.redirect(303, startPath + "?sent=1");
});

function validLink(req) {
  const filter = { resetDigest: req.session.resetDigest, resetExpiresAt: { $gt: new Date() } };
  if (req.user) filter._id = req.user._id;
  return filter;
}

function invalidLink(req, res) {
  delete req.session.resetDigest;
  return fail(req, res, "This reset link is invalid or expired. Request a new link.");
}

router.get(resetPath, async (req, res) => {
  const { token } = req.query;
  if (token !== undefined) {
    // Remove the token from the URL before rendering any HTML. Opening the link
    // does not consume it, so mail scanners cannot lock a user out.
    res.set("Referrer-Policy", "no-referrer");
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) return invalidLink(req, res);
    req.session.resetDigest = digest(token);
    await promisify(req.session.save).call(req.session);
    return res.redirect(303, resetPath);
  }
  if (!req.session.resetDigest || !await User.exists(validLink(req))) return invalidLink(req, res);
  res.render("users/forgot-password", { step: "reset" });
});

router.post(resetPath, verifyLimit, async (req, res) => {
  if (!req.session.resetDigest) return invalidLink(req, res);
  const { password, confirmPassword } = req.body ?? {};
  try {
    User.validatePassword(password);
  } catch (error) {
    return fail(req, res, error.message, resetPath, "password");
  }
  if (password !== confirmPassword) return fail(req, res, "Enter the same password in both fields.", resetPath, "confirmPassword");
  const user = await User.findOne(validLink(req)).select("email");
  if (!user) return invalidLink(req, res);
  await user.setPassword(password);
  // Consume the link and end old sessions in the same conditional write.
  const result = await User.updateOne({ ...validLink(req), _id: user._id }, {
    $set: { hash: user.hash, salt: user.salt },
    $unset: { resetDigest: 1, resetExpiresAt: 1 },
    $inc: { sessionVersion: 1 },
  });
  delete req.session.resetDigest;
  if (!result.modifiedCount) return invalidLink(req, res);
  if (providers.sendResetNotice) {
    waitUntil(providers.sendResetNotice(user.email)
      .catch(() => console.error("Could not send the password change notification.")));
  }
  req.flash("accountChanged", "%s", "1");
  return redirectWithFlash(req, res, "/login", "success", "Password reset. Log in with your new password.");
});

module.exports = router;
