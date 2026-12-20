const express = require("express");
const path = require("node:path");
const cookieParser = require("cookie-parser");
const { createHmac } = require("node:crypto");
const localSecret = require("../../config/cookieSecret");
const router = express.Router();

// Both local servers use the same demo key, separate from stayo's cookies.
const demoKey = createHmac("sha256", localSecret).update("classroom/demoCity").digest("hex");
const view = path.join(__dirname, "../views/cookies.ejs");
const cityOptions = { path: "/cookies", httpOnly: true, sameSite: "lax", signed: true };
const trialOptions = { path: "/cookies/result", httpOnly: true, sameSite: "lax" };

router.use(cookieParser(demoKey));
router.use(express.urlencoded({ extended: false }));
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

function isCity(value) {
  return typeof value === "string" && value.length <= 60 && /^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u.test(value);
}

function showTest(req, res, message, attemptedCity) {
  const saved = req.signedCookies.demoCity;
  const verifiedCity = isCity(saved) ? saved : null;
  const valid = !message && verifiedCity !== null;
  if (!message) {
    if (valid) message = "The browser sent this cookie back and the server verified its signature.";
    else if (saved === false) message = "The signature no longer matches. The server rejected this cookie.";
    else if (req.cookies.demoCity !== undefined) message = "This cookie has no signature. The server rejected it.";
    else message = "No cookie received. Reset the test and check that your browser allows cookies.";
  }
  res.render(view, {
    valid, message, verifiedCity,
    proposedCity: attemptedCity || (verifiedCity?.toLowerCase() === "delhi" ? "Goa" : "Delhi"),
    origin: req.protocol + "://" + req.get("host"),
    home: res.locals.cookieTestHome ?? "/",
  });
}

// Start with a real signed cookie, without overwriting an existing or edited one.
router.get("/", (req, res) => {
  if (req.signedCookies.demoCity !== undefined || req.cookies.demoCity !== undefined) {
    return showTest(req, res);
  }
  res.cookie("demoCity", "goa", cityOptions);
  res.redirect("/cookies/check");
});

router.get("/set", (req, res) => {
  const city = req.query.city ?? "goa";
  if (!isCity(city)) return res.status(400).send("Enter a valid city.");
  res.cookie("demoCity", city, cityOptions);
  res.redirect("/cookies/check");
});

router.get("/check", (req, res) => {
  res.vary("Accept");
  if (req.accepts(["json", "html"]) !== "html") {
    return res.json(isCity(req.signedCookies.demoCity));
  }
  showTest(req, res);
});

// Send a short-lived proposal. Only the next request can confirm what the browser returned.
router.post(["/try", "/unsigned"], (req, res) => {
  const legacy = req.path === "/unsigned";
  const mode = legacy ? "unsigned" : req.body?.mode;
  const input = legacy ? "delhi" : req.body?.city;
  const city = typeof input === "string" ? input.trim() : "";
  if (!isCity(city) || !["signed", "unsigned"].includes(mode)) {
    return showTest(req, res.status(400), "Enter a city of up to 60 characters and choose a test.");
  }
  res.cookie("demoChange", city, { ...trialOptions, signed: mode === "signed", maxAge: 60000 });
  res.redirect(303, "/cookies/result");
});

router.get("/result", (req, res) => {
  const signed = req.signedCookies.demoChange;
  const unsigned = req.cookies.demoChange;
  res.clearCookie("demoChange", trialOptions);
  if (isCity(signed)) {
    res.cookie("demoCity", signed, cityOptions);
    return res.redirect(303, "/cookies/check");
  }
  if (signed === false) return showTest(req, res, "Signature mismatch. The saved city is unchanged.");
  if (isCity(unsigned)) {
    return showTest(req, res, "Rejected " + unsigned + " without a signature. The saved city is unchanged.", unsigned);
  }
  showTest(req, res, "No pending change. Run the test again to send a new value.");
});

module.exports = router;
