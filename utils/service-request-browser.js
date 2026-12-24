const { createHash, randomBytes } = require("node:crypto");

function browserToken(req) {
  if (req.user) return "stayo:service:user:" + req.user.id;
  const token = req.signedCookies.wlServiceBrowser;
  if (typeof token === "string" && /^[a-f0-9]{64}$/.test(token)) return token;
}

function browserKey(token) {
  return token && createHash("sha256").update(token).digest("hex");
}

function rememberBrowser(req, res, token) {
  if (req.user) return;
  res.cookie("wlServiceBrowser", token, {
    path: "/listings", signed: true, httpOnly: true, sameSite: "lax", secure: req.secure,
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
}

function newBrowserToken() {
  return randomBytes(32).toString("hex");
}

module.exports = { browserToken, browserKey, rememberBrowser, newBrowserToken };
