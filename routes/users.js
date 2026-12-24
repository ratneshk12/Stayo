const router = require("express").Router();
const { promisify } = require("node:util");
const { parsePhoneNumberFromString } = require("libphonenumber-js/max");
const { rateLimit } = require("express-rate-limit");
const { errors } = require("passport-local-mongoose");
const mongoose = require("mongoose");
const User = require("../models/user");
const passport = require("../config/passport");
const { safeReturnTo } = require("../middleware/auth");
const { redirectWithFlash } = require("../utils/notices");

const limitAttempts = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: "Too many attempts. Please try again in 15 minutes.",
});

function normalizePhone(input) {
  if (typeof input !== "string" || input.length > 32 || !/^\+?[\d ().-]+$/.test(input.trim())) return null;
  const phone = parsePhoneNumberFromString(input.trim(), { defaultCountry: "IN", extract: false });
  return phone?.isValid() ? phone.number : null;
}

function showForm(req, res) {
  res.set("Cache-Control", "private, no-store");
  if (req.isAuthenticated()) return res.redirect("/");
  const returnTo = safeReturnTo(req.query.returnTo) || res.locals.returnTo;
  res.render(req.route.path === "/signup" ? "users/signup" : "users/login", { returnTo });
}

async function failure(req, res, path, status, message) {
  if (req.is("application/json") || req.accepts(["html", "json"]) === "json") {
    return res.status(status).json({ error: message });
  }
  req.session.returnTo = safeReturnTo(req.body?.returnTo) || res.locals.returnTo;
  return redirectWithFlash(req, res, path, "error", message);
}

async function signIn(req, res, user, message) {
  const destination = safeReturnTo(req.body?.returnTo) || safeReturnTo(req.session.returnTo) || "/";
  // Passport rotates the session ID. Read the pending destination before login.
  await promisify(req.logIn).call(req, user);
  if (req.body?.rememberMe !== "on" && req.body?.rememberMe !== true) {
    req.session.cookie.maxAge = null;
  }
  req.flash("accountChanged", "%s", "1");
  return redirectWithFlash(req, res, destination, "success", message);
}

router.get("/signup", showForm);
router.get("/login", showForm);
router.use("/auth", require("./passwordless")(signIn));

router.post("/signup", limitAttempts, async (req, res) => {
  if (req.isAuthenticated()) return res.redirect(303, "/");
  const { username, email, password, phone } = req.body ?? {};
  if ((username !== undefined && (typeof username !== "string" || !username.trim())) ||
      typeof email !== "string" || typeof password !== "string" || !email.trim() || !password.trim()) {
    return failure(req, res, "/signup", 400, "Enter your email and password.");
  }
  const user = new User({ username, email });
  if (phone !== undefined && phone !== "") {
    const number = normalizePhone(phone);
    if (!number) return failure(req, res, "/signup", 400, "Enter a valid phone number with its country code.");
    user.phone = number;
  }
  try {
    await user.validate();
    await User.register(user, password);
  } catch (err) {
    if (err instanceof errors.UserExistsError || err.code === 11000) {
      return failure(req, res, "/signup", 409, "Those account details are already in use.");
    }
    if (err instanceof mongoose.Error.ValidationError || err instanceof mongoose.Error.ValidatorError) {
      const message = err.errors?.username?.message || err.errors?.email?.message || err.message;
      return failure(req, res, "/signup", 400, message);
    }
    throw err;
  }
  return signIn(req, res, user, "Welcome to Stayo! Your account is ready.");
});

router.post("/login", limitAttempts, (req, res, next) => {
  if (req.isAuthenticated()) return res.redirect(303, "/");
  const { contact, email, phone, password } = req.body ?? {};
  const input = contact ?? email ?? phone;
  if (typeof input !== "string" || !input.trim() || input.length > 254 ||
      typeof password !== "string" || !password.trim() || password.length > 128) {
    return failure(req, res, "/login", 400, "Enter your phone number or email and password.");
  }
  const invalid = "Incorrect phone number, email or password.";
  req.body.contact = input.includes("@") ? input.trim() : normalizePhone(input);
  if (!req.body.contact) return failure(req, res, "/login", 401, invalid);
  return passport.authenticate("local", (err, user) => {
    if (err) return next(err);
    if (!user) {
      return failure(req, res, "/login", 401, invalid).catch(next);
    }
    return signIn(req, res, user, "Welcome back!").catch(next);
  })(req, res, next);
});

router.post("/logout", async (req, res) => {
  await promisify(req.logout).call(req);
  req.flash("accountChanged", "%s", "1");
  return redirectWithFlash(req, res, "/", "success", "You have logged out.");
});

module.exports = router;
