const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const mongoose = require("mongoose");

const database = "stayo_chat_test_" + randomUUID();
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/" + database;
process.env.COOKIE_SECRET = randomUUID();
const app = require("../app");
const Listing = require("../models/listing");
let server;
let origin;

before(async () => {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = "http://127.0.0.1:" + server.address().port;
});

after(async () => {
  if (server) await server[Symbol.asyncDispose]();
  try {
    if (mongoose.connection.name === database && mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
    }
  } finally {
    await mongoose.disconnect();
  }
});

async function request(path, cookie, json, status = 200) {
  const method = json ? "POST" : "GET";
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (json) headers["Content-Type"] = "application/json";
  const response = await fetch(origin + path, {
    method, headers, redirect: "manual", body: JSON.stringify(json),
  });
  const body = await response.text();
  if (status === "4xx") assert.ok(response.status >= 400 && response.status < 500, method + " " + path);
  else assert.equal(response.status, status, method + " " + path);
  return { response, body };
}

function chatCookie({ response }) {
  const cookie = response.headers.getSetCookie().find(line => line.startsWith("stayo.chat="));
  assert.match(cookie, /^stayo\.chat=s%3A/);
  assert.ok(cookie.split("; ").includes("Path=/"));
  assert.ok(cookie.split("; ").includes("HttpOnly"));
  return cookie.split(";")[0];
}

async function startChat(title) {
  const listing = { title, location: "Shimla", country: "India", price: 900, description: "Hill view" };
  const host = chatCookie(await request("/listings", null, { listing }, 303));
  const guest = chatCookie(await request("/messages"));
  assert.notEqual(host, guest);
  const { id: listingId } = await Listing.findOne({ title });
  return { host, guest, listingId };
}

async function api(cookie, path, json, status = 200) {
  const { body } = await request("/messages" + path, cookie, json, status);
  // Both browser identities and internal participant keys must stay private.
  assert.doesNotMatch(body, /"\w*(?:key|token|cookie)"\s*:|[a-f0-9]{64}/i);
  return JSON.parse(body);
}

const send = (cookie, data) => api(cookie, "/send", data, 201);

test("guests start a chat and hosts can mark only the messages they have seen as read", async () => {
  const title = "Mountain cottage";
  const { host, guest, listingId } = await startChat(title);
  const inbox = "/inbox?listing=" + listingId;
  const { draft, threads } = await api(guest, inbox);
  assert.deepEqual(threads, []);
  assert.equal(draft.listingId, listingId);
  assert.equal(draft.title, title);

  const { threadId, message } = await send(guest, { listingId, text: "Is parking available?", name: "Asha" });
  assert.equal(message.mine, true);
  assert.ok(Number.isFinite(Date.parse(message.createdAt)));
  assert.equal((await api(guest, inbox)).selectedId, threadId);
  const path = "/threads/" + threadId;
  const second = await send(guest, { threadId, text: "For two cars?" });
  const [thread] = (await api(host, "/inbox")).threads;
  assert.equal(thread.id, threadId);
  assert.equal(thread.listingId, listingId);
  assert.equal(thread.title, title);
  assert.equal(thread.role, "host");
  assert.equal(thread.otherName, "Asha");
  assert.equal(thread.preview, "For two cars?");
  assert.equal(thread.unread, 2);
  assert.equal((await api(guest, "/unread")).unread, 0);

  const read = through => api(host, path + "/read", { through });
  assert.equal((await read(message.id)).ok, true);
  assert.equal((await api(host, "/unread")).unread, 1);
  await read(second.message.id);
  await read(message.id);
  assert.equal((await api(host, "/unread")).unread, 0);

  await send(host, { threadId, text: "Yes, both cars fit." });
  const guestInbox = await api(guest, "/inbox");
  assert.equal(guestInbox.threads[0].role, "guest");
  assert.equal(guestInbox.threads[0].unread, 1);
  const { messages } = await api(guest, path);
  assert.deepEqual(messages.map(m => [m.text, m.mine]), [
    ["Is parking available?", true], ["For two cars?", true], ["Yes, both cars fit.", false],
  ]);
});

test("two guests at one listing have separate conversations, ordered by last activity for the host", async () => {
  const { host, guest, listingId } = await startChat("Lake villa");
  const other = chatCookie(await request("/messages"));
  const first = await send(guest, { listingId, text: "When is check-in?" });
  const second = await send(other, { listingId, text: "Can I bring a pet?" });
  const ids = async cookie => (await api(cookie, "/inbox")).threads.map(thread => thread.id);
  assert.notEqual(first.threadId, second.threadId);
  assert.deepEqual(await ids(host), [second.threadId, first.threadId]);
  assert.deepEqual(await ids(guest), [first.threadId]);
  assert.deepEqual(await ids(other), [second.threadId]);

  const threadId = first.threadId;
  const path = "/messages/threads/" + threadId;
  for (const cookie of [other, undefined, guest + "x"]) {
    const status = cookie === other ? 404 : "4xx";
    await request(path, cookie, undefined, status);
    await request("/messages/send", cookie, { threadId, text: "Unrelated reply" }, status);
    await request(path + "/read", cookie, { through: first.message.id }, status);
  }
  assert.equal((await api(host, "/unread")).unread, 2);
  await send(host, { threadId, text: "After 2pm" });
  assert.deepEqual(await ids(host), [first.threadId, second.threadId]);
  assert.equal((await api(guest, "/threads/" + threadId)).messages.length, 2);
});

test("invalid messages and contacting your own listing do not create conversations", async () => {
  const { host, guest, listingId } = await startChat("City apartment");
  for (const text of ["   \n ", "x".repeat(2001)]) {
    await request("/messages/send", guest, { listingId, text }, 400);
  }
  await request("/messages/send", host, { listingId, text: "Hello" }, 400);
  assert.deepEqual((await api(host, "/inbox")).threads, []);
  assert.deepEqual((await api(guest, "/inbox")).threads, []);
});

test("older messages load chronologically without duplicating the cursor message", async () => {
  const { host, guest, listingId } = await startChat("Garden home");
  const { threadId, message } = await send(guest, { listingId, text: "First" });
  for (let i = 1; i <= 50; i++) await send(guest, { threadId, text: "Message " + i });
  const path = "/threads/" + threadId;
  const latest = await api(host, path);
  assert.equal(latest.hasMore, true);
  assert.deepEqual(latest.messages.map(m => m.text), Array.from({ length: 50 }, (_, i) => "Message " + (i + 1)));
  const older = await api(host, path + "?before=" + latest.messages[0].id);
  assert.equal(older.hasMore, false);
  assert.deepEqual(older.messages.map(m => m.id), [message.id]);
});
