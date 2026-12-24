const { createHmac } = require("node:crypto");
const mongoose = require("mongoose");
const cookieSecret = require("../config/cookieSecret");
const { browserKey, newBrowserToken } = require("./service-request-browser");

function chatKey(req) {
  if (req.user) return browserKey("stayo:chat:user:" + req.user.id);
  const token = req.signedCookies["stayo.chat"];
  if (typeof token === "string" && /^[a-f0-9]{64}$/.test(token)) return browserKey(token);
}

function setChatCookie(req, res, token) {
  res.cookie("stayo.chat", token, {
    httpOnly: true, signed: true, sameSite: "lax", secure: req.secure,
    path: "/", maxAge: 365 * 24 * 60 * 60 * 1000,
  });
  return browserKey(token);
}

function ensureChatKey(req, res) {
  return chatKey(req) || setChatCookie(req, res, newBrowserToken());
}

// Only the local demo has a shared host for listings seeded without an owner.
function localDemo(req) {
  return process.env.NODE_ENV !== "production" && !process.env.VERCEL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(req.hostname) &&
    ["localhost", "127.0.0.1", "::1"].includes(mongoose.connection.host) &&
    ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress);
}

function demoToken() {
  return createHmac("sha256", cookieSecret).update("stayo:local-demo-host").digest("hex");
}

function listingHost(req, listing) {
  return listing.chatHostKey || (localDemo(req) ? browserKey(demoToken()) : null);
}

module.exports = { chatKey, ensureChatKey, setChatCookie, listingHost, localDemo, demoToken };
