const { Passport } = require("passport");
const { Strategy: LocalStrategy } = require("passport-local");
const User = require("../models/user");

const passport = new Passport();
passport.use(new LocalStrategy({ usernameField: "contact" }, User.authenticate()));

// Keep only the database ID in the session, never credentials or a user document.
passport.serializeUser((user, done) => done(null, user.id));
passport.deserializeUser(async (id, done) => {
  try {
    const user = await User.findById(id).select("username googleName googlePhoto avatarVersion +googleId");
    done(null, user || false);
  } catch (error) {
    done(error);
  }
});

module.exports = passport;
