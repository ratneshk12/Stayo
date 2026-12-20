const { promisify } = require("node:util");

async function redirectWithFlash(req, res, path, type, message) {
  // A newer redirect to a different page supersedes an unfollowed redirect.
  if (req.session.flashTarget && req.session.flashTarget !== path) req.flash();
  req.session.flashTarget = path;
  req.flash(type, "%s", message);
  // Finish writing to MongoDB before the browser follows the redirect.
  await promisify(req.session.save).call(req.session);
  res.redirect(303, path);
}

function flashLocals(req, res, next) {
  // Assets, API requests and unrelated pages must not consume the message.
  if (req.method === "GET" && req.session.flashTarget === req.originalUrl) {
    res.locals.flash = req.flash();
    delete req.session.flashTarget;
    res.set("Cache-Control", "private, no-store");
  }
  next();
}

module.exports = { flashLocals, redirectWithFlash };
