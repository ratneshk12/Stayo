const express = require("express");
const app = express();
const mongoose = require("mongoose");
const path = require("path");
const methodOverride = require("method-override");
const ejsMate = require("ejs-mate");
const session = require("express-session");
const flash = require("connect-flash");
const cookieParser = require("cookie-parser");
const localDatabase = require("./config/database");
const mongoUri = process.env.MONGODB_URI || process.env.MONGO_URL ||
  (process.env.VERCEL || process.env.NODE_ENV === "production" ? null : localDatabase);
const cookieSecret = require("./config/cookieSecret");
const sessionOptions = require("./config/session");
const { flashLocals } = require("./utils/notices");
const passport = require("./config/passport");
const { accountLocals, sameOrigin } = require("./middleware/auth");
const ExpressError = require("./utils/ExpressError");
const services = require("./config/services");
const serviceRoutes = require("./routes/services");
const { router: listingRoutes, showListings } = require("./routes/listing");

app.engine("ejs", ejsMate);
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
if (process.env.VERCEL) app.set("trust proxy", 1);

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(methodOverride("_method"));
app.use(express.static(path.join(__dirname, "public")));
// The local cookie exercise uses its own parser and signing key.
if (app.get("env") !== "production") {
  const cookieTest = require("./classroom/routes/cookie");
  app.use("/cookies", (req, res, next) => {
    if (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress)) return next();
    res.locals.cookieTestHome = "/listings";
    return cookieTest(req, res, next);
  });
}
// A serverless import skips the local listener. Connect before the session
// store needs its client and share the cold start across concurrent requests.
let connecting;
async function ensureDatabase() {
  if (mongoose.connection.readyState === 1) return;
  if (!mongoUri) throw new Error("Set MONGODB_URI before starting in production.");
  if (!connecting) {
    connecting = mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 8000,
      maxPoolSize: 10,
    }).finally(() => { connecting = undefined; });
  }
  await connecting;
}

app.use(async (req, res, next) => {
  if (!process.env.VERCEL && app.get("env") !== "production") return next();
  try {
    await ensureDatabase();
  } catch (error) {
    console.error("Database unavailable:", mongoUri ? error.name : "MONGODB_URI missing");
    return next(new ExpressError(503, "Stayo is temporarily unavailable. Please try again in a moment."));
  }
  next();
});
app.use(sameOrigin);
app.use(session(sessionOptions));
app.use(passport.initialize());
app.use(passport.session());
app.use(accountLocals);
app.use(flash());
app.use(flashLocals);
app.use(cookieParser(cookieSecret));
app.locals.services = services;
const providers = require("./config/authProviders");
app.locals.authProviders = {
  get google() { return Boolean(providers.google); },
  get passwordReset() { return Boolean(providers.sendResetLink); },
};
app.get("/", showListings);
app.use("/listings/services", serviceRoutes);
app.use("/listings", listingRoutes);
app.use("/wishlist", require("./routes/wishlist"));
app.use("/messages", require("./routes/messages"));

// About Page
app.get("/about", (req, res) => {
  res.render("pages/about");
});
app.get("/privacy", (req, res) => res.render("pages/privacy"));

app.use(require("./routes/users"));
app.use("/account/photo", require("./routes/avatar"));

const quickPages = {
  "/trips": ["Trips", "Trip bookings are not available yet."],
  "/help": ["Help", "Choose Stays for homes, Moments for experiences, or Concierge for service requests."],
};
for (const [url, [title, description]] of Object.entries(quickPages)) {
  app.get(url, (req, res) => res.render("pages/quick-link", { title, description }));
}

// 404 Fallback
app.use((req, res, next) => {
  next(new ExpressError(404, "Page not found."));
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);

  let statusCode = 500;
  let message = "Something went wrong. Please try again.";
  if (err instanceof ExpressError) {
    ({ statusCode, message } = err);
  } else if (err instanceof mongoose.Error.ValidationError) {
    statusCode = 400;
    message = Object.values(err.errors).map(issue => issue.message).join(" ");
  } else if (err.status >= 400 && err.status < 500) {
    statusCode = err.status;
    if (err.type === "entity.parse.failed" && req.is("application/json")) {
      message = "The request body must contain valid JSON.";
    } else if (err.type === "entity.too.large") {
      message = req.is("multipart/form-data") ? "Photos must be 5 MB or smaller." : "The request is too large.";
    } else {
      message = "The request could not be processed.";
    }
  } else {
    console.error("Request failed:", req.method, req.route?.path, err.name);
  }

  res.status(statusCode).set("Cache-Control", "private, no-store");
  if (req.is("application/json") || req.accepts(["html", "json"]) === "json") {
    return res.json({ error: message });
  }
  const retryPath = ["/login", "/signup", "/forgot-password", "/reset-password"].includes(req.path)
    ? req.path : null;
  res.render("error", { statusCode, message, retryPath });
});

if (require.main === module) {
  ensureDatabase()
    .then(() => {
      console.log("Connected to DB");
      const port = process.env.PORT || 3000;
      app.listen(port, () => console.log("Server is listening on port", port));
    })
    .catch((err) => {
      console.error("Startup failed:", mongoUri ? err.name : err.message);
      process.exitCode = 1;
    });
}

module.exports = app;
