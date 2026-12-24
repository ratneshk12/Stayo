const router = require("express").Router();
const mongoose = require("mongoose");
const { EventEmitter } = require("node:events");
const { Thread, Message } = require("../models/chat");
const Listing = require("../models/listing");
const ExpressError = require("../utils/ExpressError");
const { chatKey, ensureChatKey, listingHost } = require("../utils/chatIdentity");
const { redeem } = require("../utils/demoHost");

const updates = new EventEmitter();
const pageSize = 50;

function objectId(value) {
  if (typeof value !== "string" || !mongoose.isObjectIdOrHexString(value)) {
    throw new ExpressError(400, "Invalid ID.");
  }
  return new mongoose.Types.ObjectId(value);
}

function membership(key) {
  return { $or: [{ hostKey: key }, { guestKey: key }] };
}

async function findThread(id, key) {
  const thread = await Thread.findOne({ _id: objectId(id), ...membership(key) }).lean();
  if (!thread) throw new ExpressError(404, "Conversation unavailable.");
  return thread;
}

async function findListing(req, id) {
  const listing = await Listing.findById(objectId(id)).select("title +chatHostKey").lean();
  const hostKey = listing && listingHost(req, listing);
  if (!hostKey) throw new ExpressError(404, "This listing is unavailable for messaging.");
  return { listing: listing._id, title: listing.title, hostKey };
}

function presentMessage(message, key) {
  return {
    id: message._id, text: message.text, createdAt: message.createdAt,
    mine: message.recipient !== key,
  };
}

router.use((req, res, next) => {
  res.set("Cache-Control", "private, no-store, no-transform");
  next();
});

router.get("/host/:code", redeem);
router.get("/", (req, res) => {
  ensureChatKey(req, res);
  res.render("messages/index", { isMessages: true });
});

router.get("/unread", async (req, res) => {
  const key = chatKey(req);
  const unread = key ? await Message.countDocuments({ recipient: key, readAt: null }) : 0;
  res.json({ unread, active: Boolean(key) });
});

router.use((req, res, next) => {
  req.chatKey = chatKey(req);
  if (!req.chatKey) throw new ExpressError(401, "Reopen Messages with cookies enabled.");
  if (req.method === "POST") {
    if (!req.is("application/json")) throw new ExpressError(415, "Expected JSON.");
    if (req.get("origin") && req.get("origin") !== req.protocol + "://" + req.get("host")) {
      throw new ExpressError(403, "Please send messages from Stayo.");
    }
  }
  next();
});

// Only signal changes. Each open tab fetches its own data with its current cookie.
router.get("/stream", (req, res) => {
  if (process.env.VERCEL || req.method === "HEAD") return res.sendStatus(204);
  res.set({ "Content-Type": "text/event-stream", "X-Accel-Buffering": "no" });
  const notify = () => res.write("data: changed\n\n");
  updates.on(req.chatKey, notify);
  const timer = setInterval(() => res.write(": keep-alive\n\n"), 20000);
  res.on("close", () => {
    clearInterval(timer);
    updates.off(req.chatKey, notify);
  });
  res.write(": ready\n\n");
});

router.get("/inbox", async (req, res) => {
  const key = req.chatKey;
  const threads = await Thread.find(membership(key)).lean();
  const byId = new Map(threads.map(thread => [String(thread._id), thread]));
  const summaries = threads.length ? await Message.aggregate([
    { $match: { thread: { $in: threads.map(thread => thread._id) } } },
    { $sort: { _id: -1 } },
    { $group: {
      _id: "$thread", latest: { $first: "$_id" }, updatedAt: { $first: "$createdAt" },
      preview: { $first: "$text" },
      unread: { $sum: { $cond: [{ $and: [
        { $eq: ["$recipient", key] }, { $eq: ["$readAt", null] },
      ] }, 1, 0] } },
    } },
    { $sort: { latest: -1 } },
  ]) : [];
  const result = {
    threads: summaries.map(({ _id, updatedAt, preview, unread }) => {
      const thread = byId.get(String(_id));
      const host = thread.hostKey === key;
      return {
        id: _id, title: thread.title, listingId: thread.listing,
        role: host ? "host" : "guest", otherName: host ? thread.guestName : "Host",
        updatedAt, preview, unread,
      };
    }),
  };
  if (req.query.listing !== undefined) {
    const { listing, title, hostKey } = await findListing(req, req.query.listing);
    const existing = threads.find(item => item.listing.equals(listing) &&
      item.guestKey === key && item.hostKey === hostKey);
    if (existing) result.selectedId = existing._id;
    else if (hostKey !== key) result.draft = { listingId: listing, title };
  }
  res.json(result);
});

router.post("/send", async (req, res) => {
  const { threadId, listingId, text, name = "" } = req.body ?? {};
  if (typeof text !== "string" || !text.trim() || text.trim().length > 2000) {
    throw new ExpressError(400, "Write a message of up to 2,000 characters.");
  }
  if (typeof name !== "string" || name.trim().length > 50) {
    throw new ExpressError(400, "Enter a name of up to 50 characters.");
  }
  const key = req.chatKey;
  let thread;
  if (threadId !== undefined) {
    thread = await findThread(threadId, key);
  } else {
    const { listing, hostKey, title } = await findListing(req, listingId);
    if (hostKey === key) throw new ExpressError(400, "You host this listing.");
    thread = await Thread.findOneAndUpdate(
      { listing, hostKey, guestKey: key },
      { $setOnInsert: { title, guestName: name.trim() || "Guest" } },
      { upsert: true, returnDocument: "after", runValidators: true },
    ).lean();
  }
  const recipient = thread.hostKey === key ? thread.guestKey : thread.hostKey;
  const message = await Message.create({ thread: thread._id, recipient, text });
  res.status(201).json({ threadId: thread._id, message: presentMessage(message, key) });
  updates.emit(recipient);
  updates.emit(key);
});

router.get("/threads/:id", async (req, res) => {
  const thread = await findThread(req.params.id, req.chatKey);
  const filter = { thread: thread._id };
  if (req.query.before !== undefined) filter._id = { $lt: objectId(req.query.before) };
  const page = await Message.find(filter).sort({ _id: -1 }).limit(pageSize + 1).lean();
  res.json({
    hasMore: page.length > pageSize,
    messages: page.slice(0, pageSize).reverse().map(item => presentMessage(item, req.chatKey)),
  });
});

router.post("/threads/:id/read", async (req, res) => {
  const thread = await findThread(req.params.id, req.chatKey);
  const through = objectId(req.body?.through);
  if (!await Message.exists({ _id: through, thread: thread._id })) {
    throw new ExpressError(400, "Message unavailable.");
  }
  const result = await Message.updateMany(
    { thread: thread._id, recipient: req.chatKey, readAt: null, _id: { $lte: through } },
    { $set: { readAt: new Date() } },
  );
  res.json({ ok: true });
  if (result.modifiedCount) updates.emit(req.chatKey);
});

router.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof ExpressError) return res.status(err.statusCode).json({ error: err.message });
  console.error("Messages request failed:", err.name);
  res.status(500).json({ error: "Could not load messages. Please try again." });
});

module.exports = router;
