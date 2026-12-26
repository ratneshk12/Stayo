const { randomBytes } = require("node:crypto");
const { promisify } = require("node:util");
const { rateLimit } = require("express-rate-limit");
const User = require("../models/user");
const providers = require("../config/authProviders");
const { safeReturnTo } = require("../middleware/auth");
const { redirectWithFlash } = require("../utils/notices");

const nonce = () => randomBytes(32).toString("hex");
const fail = (req, res, message) =>
  redirectWithFlash(req, res, req.user ? "/" : "/login", "error", message);

// Never merge accounts on the strength of a matching, previously unverified email.
async function resolveUser(req, email, googleId, profile) {
  if (req.user) {
    const filter = { _id: req.user._id, email, $or: [{ googleId }, { googleId: { $exists: false } }] };
    return User.findOneAndUpdate(filter, { googleId, ...profile }, { returnDocument: "after" });
  }
  const linked = await User.findOneAndUpdate({ googleId }, profile, { returnDocument: "after" });
  if (linked) return linked;
  if (await User.exists({ email })) return null;
  return User.create({ email, googleId, ...profile });
}

module.exports = function passwordless(signIn) {
  const router = require("express").Router();
  const limit = rateLimit({
    windowMs: 15 * 60000, limit: 30,
    handler: (req, res) => fail(req, res, "Too many Google sign-in attempts. Please try again in 15 minutes."),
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
      ? "Use a Google account with the same email as your Stayo account that isn't linked elsewhere."
      : "Sign in with your password first. Then choose Link Google account in the account menu.");
    if (req.user) return redirectWithFlash(req, res, "/", "success", "Google sign-in enabled.");
    return signIn(req, res, user, "Welcome to Stayo!");
  }

  router.post("/google", limit, async (req, res) => {
    req.session.returnTo = safeReturnTo(req.body?.returnTo) || "/";
    if (!providers.google) return fail(req, res, "Google sign-in is unavailable. Use your password or try again later.");
    const state = nonce();
    const challenge = nonce();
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

  return router;
};
