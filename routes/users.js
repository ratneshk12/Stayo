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
  handler: (req, res) => failure(req, res, 429, "Too many attempts. Please try again in 15 minutes.", formValues(req)),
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

// Carry only display fields to the next matching form, never the entire request.
function formValues(req) {
  const text = (value, max = 254) => {
    const trimmed = typeof value === "string" ? value.trim() : "";
    return trimmed.length <= max ? trimmed : "";
  };
  const { contact, email, phone, rememberMe, firstName, lastName, privacyAccepted } = req.body ?? {};
  if (req.route.path === "/signup") {
    return {
      firstName: text(firstName, 60), lastName: text(lastName, 60),
      email: text(email), phone: text(phone, 32), privacyAccepted: privacyAccepted === "on",
    };
  }
  return { contact: text(contact ?? email ?? phone), rememberMe: rememberMe === "on" || rememberMe === true };
}

async function failure(req, res, status, message, form) {
  if (req.is("application/json") || req.accepts(["html", "json"]) === "json") {
    return res.status(status).json({ error: message });
  }
  req.session.returnTo = safeReturnTo(req.body?.returnTo) || res.locals.returnTo;
  return redirectWithFlash(req, res, req.route.path, "error", message, form);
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
router.use(require("./passwordReset"));
router.use("/auth", require("./passwordless")(signIn));

router.post("/signup", limitAttempts, async (req, res) => {
  if (req.isAuthenticated()) return res.redirect(303, "/");
  const { username, password, phone, firstName, lastName, confirmPassword, privacyAccepted, formVersion } = req.body ?? {};
  const form = formValues(req);
  // Browser submissions always use the full form. Legacy clients may still
  // register with just their email, password and optional phone number.
  const fullSignup = (!req.is("application/json") && req.accepts(["json", "html"]) === "html") ||
    formVersion === "2" || formVersion === 2 ||
    [firstName, lastName, confirmPassword, privacyAccepted].some(value => value !== undefined);
  const invalid = (field, message) => failure(req, res, 400, message, { ...form, invalid: field });
  if (username !== undefined && (typeof username !== "string" || !username.trim())) {
    return failure(req, res, 400, "Enter a valid username.", form);
  }
  if (fullSignup && !form.firstName) return invalid("firstName", "Enter your first name using up to 60 characters.");
  if (fullSignup && !form.lastName) return invalid("lastName", "Enter your last name using up to 60 characters.");
  if (!form.email) return invalid("email", "Enter a valid email address.");
  const user = new User({ username, email: form.email });
  if (phone !== undefined && (typeof phone !== "string" || phone.trim())) {
    const number = normalizePhone(form.phone);
    if (!number) return invalid("phone", "Enter a valid phone number or leave it blank.");
    user.phone = number;
  }
  try {
    await user.validate();
    User.validatePassword(password);
    if (fullSignup) {
      if (password !== confirmPassword) return invalid("confirmPassword", "Enter the same password in both fields.");
      if (!form.privacyAccepted) return invalid("privacyAccepted", "Accept the privacy policy to create your account.");
      user.firstName = form.firstName;
      user.lastName = form.lastName;
      user.privacyAcceptedAt = new Date();
    }
    await User.register(user, password);
  } catch (err) {
    if (err instanceof errors.UserExistsError || err.code === 11000) {
      return failure(req, res, 409, "Those account details are already in use. Log in or reset your password.", form);
    }
    if (err instanceof mongoose.Error.ValidationError || err instanceof mongoose.Error.ValidatorError) {
      const issue = err.errors?.username || err.errors?.email || err;
      return invalid(issue.path, issue.message);
    }
    throw err;
  }
  return signIn(req, res, user, "Welcome to Stayo! Your account is ready.");
});

router.post("/login", limitAttempts, (req, res, next) => {
  if (req.isAuthenticated()) return req.xhr ? res.json({ redirectTo: "/" }) : res.redirect(303, "/");
  const password = req.body?.password;
  const form = formValues(req);
  if (!form.contact || typeof password !== "string" || !password.trim() || password.length > 128) {
    return failure(req, res, 400, "Enter your phone number or email and password.",
      { ...form, invalid: form.contact ? "password" : "contact" });
  }
  req.body.contact = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contact) ? form.contact : normalizePhone(form.contact);
  if (!req.body.contact) {
    return failure(req, res, 401, "Enter a valid phone number or email address.", { ...form, invalid: "contact" });
  }
  return passport.authenticate("local", (err, user) => {
    if (err) return next(err);
    if (!user) {
      return failure(req, res, 401, "Incorrect phone number, email or password. Check your details or reset your password.", form).catch(next);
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
