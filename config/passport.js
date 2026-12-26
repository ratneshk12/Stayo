const { Passport } = require("passport");
const { Strategy: LocalStrategy } = require("passport-local");
const User = require("../models/user");

const passport = new Passport();
passport.use(new LocalStrategy({ usernameField: "contact" }, User.authenticate()));

// A reset increments the version, invalidating outstanding logins on every device.
passport.serializeUser((user, done) => done(null, { id: user.id, version: user.sessionVersion }));
passport.deserializeUser(async (identity, done) => {
  try {
    // Sessions created before password recovery stored just the user ID.
    const { id, version } = typeof identity === "string" ? { id: identity, version: 0 } : identity;
    const user = await User.findById(id).select("username firstName lastName googleName googlePhoto avatarVersion sessionVersion +googleId");
    done(null, user && user.sessionVersion === version ? user : false);
  } catch (error) {
    done(error);
  }
});

module.exports = passport;
