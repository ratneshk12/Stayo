const { promisify } = require("node:util");

async function redirectWithFlash(req, res, path, type, message, form) {
  // Show only the latest submission. A previous form may have redirected
  // without the browser following it, even to the same destination.
  if (req.session.flashTarget) {
    req.flash("success");
    req.flash("error");
    delete req.session.authForm;
  }
  req.session.flashTarget = path;
  req.flash(type, "%s", message);
  if (form) req.session.authForm = form;
  // Finish writing to MongoDB before the browser follows the redirect.
  await promisify(req.session.save).call(req.session);
  // The login dialog navigates only after successful authentication. A fetch
  // following the redirect itself would consume the welcome message.
  if (req.path === "/login" && req.xhr && type === "success") return res.json({ redirectTo: path });
  res.redirect(303, path);
}

function flashLocals(req, res, next) {
  // Assets, API requests and unrelated pages must not consume the message.
  if (req.method === "GET" && req.session.flashTarget === req.originalUrl) {
    res.locals.flash = req.flash();
    res.locals.authForm = req.session.authForm;
    delete req.session.authForm;
    res.locals.inlineFlash = ["/login", "/signup", "/forgot-password", "/reset-password"].includes(req.path);
    delete req.session.flashTarget;
    res.set("Cache-Control", "private, no-store");
  }
  next();
}

module.exports = { flashLocals, redirectWithFlash };
