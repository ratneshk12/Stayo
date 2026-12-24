const { randomBytes } = require("node:crypto");
const { promisify } = require("node:util");
const { rateLimit } = require("express-rate-limit");
const User = require("../models/user");
const codes = require("../models/signInCode");
const providers = require("../config/authProviders");
const { safeReturnTo } = require("../middleware/auth");
const { redirectWithFlash } = require("../utils/notices");

const nonce = () => randomBytes(32).toString("hex");
const fail = (req, res, message) =>
  redirectWithFlash(req, res, req.user ? "/" : "/login", "error", message);

// Never merge accounts on the strength of a matching, previously unverified email.
async function resolveUser(req, email, googleId, profile) {
  const identity = googleId ? { googleId, ...profile } : { emailVerified: true };
  if (req.user) {
    const filter = { _id: req.user._id, email };
    if (googleId) filter.$or = [{ googleId }, { googleId: { $exists: false } }];
    return User.findOneAndUpdate(filter, identity, { returnDocument: "after" });
  }
  if (googleId) {
    const linked = await User.findOneAndUpdate({ googleId }, profile, { returnDocument: "after" });
    if (linked) return linked;
  }
  const existing = await User.findOne({ email });
  if (existing) return !googleId && existing.emailVerified ? existing : null;
  return User.create({
    username: "guest_" + randomBytes(6).toString("hex"), email,
    ...identity,
  });
}

module.exports = function passwordless(signIn) {
  const router = require("express").Router();
  const limit = rateLimit({ windowMs: 15 * 60000, limit: 30 });
  const sendLimit = rateLimit({ windowMs: 15 * 60000, limit: 6 });
  const emailLimit = rateLimit({
    windowMs: 60000, limit: 1, keyGenerator: req => req.otpEmail,
    message: "Please wait a minute before requesting another code.",
  });
  router.use((req, res, next) => {
    res.set({ "Cache-Control": "private, no-store", "Referrer-Policy": "same-origin" });
    next();
  });

  async function finish(req, res, email, googleId, profile) {
    let user;
    try {
      user = await resolveUser(req, email, googleId, profile);
    } catch (err) {
      if (err.code !== 11000) throw err;
    }
    if (!user) return fail(req, res, req.user
      ? "Use the same email as your Stayo account. The sign-in method must be unlinked."
      : "Sign in using your original method first. Then enable this option in the account menu.");
    if (req.user) return redirectWithFlash(req, res, "/", "success",
      googleId ? "Google sign-in enabled." : "Email OTP enabled.");
    return signIn(req, res, user, "Welcome to Stayo!");
  }

  router.post("/google", limit, async (req, res) => {
    if (!providers.google) return fail(req, res, "Google sign-in is unavailable.");
    const state = nonce();
    const challenge = nonce();
    req.session.returnTo = safeReturnTo(req.body?.returnTo) || "/";
    req.session.google = { state, challenge, expires: Date.now() + 600000 };
    await promisify(req.session.save).call(req.session);
    res.redirect(303, providers.google.generateAuthUrl({
      scope: ["openid", "email", "profile"], state, nonce: challenge, prompt: "select_account",
    }));
  });

  router.get("/google/callback", limit, async (req, res) => {
    res.set("Referrer-Policy", "no-referrer");
    const flow = req.session.google;
    delete req.session.google;
    const { code, state } = req.query;
    const failure = () => fail(req, res, "Google sign-in could not be completed. Please try again.");
    if (!providers.google || !flow || flow.state !== state || flow.expires <= Date.now() ||
        typeof code !== "string" || !code) return failure();
    let profile;
    try {
      const { tokens } = await providers.google.getToken(code);
      const ticket = await providers.google.verifyIdToken({
        idToken: tokens.id_token, audience: process.env.GOOGLE_CLIENT_ID,
      });
      profile = ticket.getPayload();
    } catch {
      return failure();
    }
    if (profile?.nonce !== flow.challenge || profile.email_verified !== true ||
        !profile.sub || typeof profile.email !== "string") return failure();
    const name = typeof profile.name === "string" ? profile.name.trim() : "";
    const details = { googlePhoto: null };
    if (name) details.googleName = name;
    if (typeof profile.picture === "string" && URL.canParse(profile.picture)) {
      const photo = new URL(profile.picture);
      if (photo.protocol === "https:" && photo.hostname.endsWith(".googleusercontent.com")) {
        details.googlePhoto = photo.href;
      }
    }
    return finish(req, res, profile.email.trim().toLowerCase(), profile.sub, details);
  });

  router.get("/otp", (req, res) => {
    res.render("users/otp", {
      verifying: Boolean(req.session.codeId && req.query.verify),
      returnTo: safeReturnTo(req.query.returnTo) || res.locals.returnTo,
    });
  });

  router.post("/otp", sendLimit, async (req, res, next) => {
    if (!providers.sendCode) return fail(req, res, "Email sign-in is unavailable.");
    const input = req.user ? (await User.findById(req.user._id))?.email : req.body?.email;
    if (typeof input !== "string" || input.length > 254 ||
        !/^[a-z0-9._%+\-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(input.trim())) {
      return redirectWithFlash(req, res, "/auth/otp", "error", "Enter a valid email address.");
    }
    req.otpEmail = input.trim().toLowerCase();
    next();
  }, emailLimit, async (req, res) => {
    req.session.returnTo = safeReturnTo(req.body?.returnTo) || "/";
    try {
      await codes.issue(req.session, req.otpEmail, providers.sendCode);
    } catch {
      return fail(req, res, "We couldn't send the code. Please try again later.");
    }
    return redirectWithFlash(req, res, "/auth/otp?verify=1", "success", "Check your email for the six-digit code.");
  });

  router.post("/otp/verify", limit, async (req, res) => {
    const email = await codes.consume(req.session, req.body?.code);
    if (!email) return redirectWithFlash(req, res, "/auth/otp?verify=1", "error",
      "Invalid or expired code. Try again or request a new code.");
    return finish(req, res, email);
  });
  return router;
};
