const mongoose = require("mongoose");
const Listing = require("../models/listing");
const { Thread } = require("../models/chat");
const { localDemo, chatKey, demoToken, setChatCookie } = require("./chatIdentity");
const { browserKey, newBrowserToken } = require("./service-request-browser");

function links() {
  return mongoose.connection.db.collection("demoHostLinks");
}

async function issueCode() {
  const code = newBrowserToken();
  await links().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await links().insertOne({ _id: browserKey(code), expiresAt: new Date(Date.now() + 5 * 60_000) });
  return code;
}

async function redeem(req, res) {
  res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  const { code } = req.params;
  if (req.method !== "GET" || !localDemo(req) ||
      !["localhost", "127.0.0.1", "[::1]"].includes(req.hostname) ||
      !["localhost", "127.0.0.1", "::1"].includes(mongoose.connection.host) ||
      !/^[a-f0-9]{64}$/.test(code)) {
    return res.sendStatus(404);
  }

  const current = chatKey(req);
  const token = demoToken();
  if (current && current !== browserKey(token)) {
    const [listing, thread] = await Promise.all([
      Listing.exists({ chatHostKey: current }),
      Thread.exists({ $or: [{ guestKey: current }, { hostKey: current }] }),
    ]);
    if (listing || thread) {
      return res.status(409).send("This browser already has an active inbox. Open the link in another browser or a private window.");
    }
  }

  // Atomically claim the link. Expiration must hold even before MongoDB's TTL cleanup.
  const result = await links().deleteOne({ _id: browserKey(code), expiresAt: { $gt: new Date() } });
  if (!result.deletedCount) return res.status(410).send("This link has expired or was already used.");
  setChatCookie(req, res, token);
  res.redirect(303, "/messages");
}

module.exports = { issueCode, redeem };
