const express = require("express");
const session = require("express-session");
const flash = require("connect-flash");
const { createHmac } = require("node:crypto");
const localSecret = require("../../config/cookieSecret");
const router = express.Router();
const nameLimit = 60;
const defaultName = "Guest";

// The local classroom uses its own in-memory store, cleared on restart.
router.use(session({
  name: "classroom.sid",
  secret: createHmac("sha256", localSecret).update("classroom/session").digest("hex"),
  resave: false,
  saveUninitialized: false,
  cookie: { path: "/sessions", httpOnly: true, sameSite: "lax", maxAge: 30 * 60 * 1000 },
}));
router.use(flash());
router.use(express.urlencoded({ extended: false }));

router.get("/", (req, res) => {
  req.session.views = (req.session.views || 0) + 1;
  res.locals.success = req.flash("success");
  res.locals.error = req.flash("error");
  res.set("Cache-Control", "no-store");
  res.render("sessions", { name: req.session.name || defaultName, views: req.session.views, nameLimit });
});

router.post("/", (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  if (!name || name.length > nameLimit) {
    req.flash("error", "Enter a name between 1 and %d characters.", nameLimit);
  } else {
    req.session.name = name;
    req.flash("success", "Name saved for this session. Welcome, %s!", name);
  }
  res.redirect(303, "/sessions");
});

router.post("/reset", (req, res, next) => {
  req.session.regenerate((err) => {
    if (err) return next(err);
    req.flash("success", "Started a new session. Welcome, %s!", defaultName);
    res.redirect(303, "/sessions");
  });
});

module.exports = router;
