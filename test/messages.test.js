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
const { issueCode } = require("../utils/demoHost");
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

function signedCookie({ response }, name = "stayo.chat") {
  const cookie = response.headers.getSetCookie().find(line => line.startsWith(name + "="));
  assert.ok(cookie?.startsWith(name + "=s%3A"), "Expected a signed " + name + " cookie");
  assert.ok(cookie.split("; ").includes("Path=/"));
  assert.ok(cookie.split("; ").includes("HttpOnly"));
  return cookie.split(";")[0];
}

async function startChat(title) {
  const username = "host_" + randomUUID().slice(0, 8);
  const credentials = { username, email: username + "@example.org", password: randomUUID() };
  const signup = await request("/signup", null, {
    ...credentials, rememberMe: "on",
  }, 303);
  assert.equal(signup.response.headers.get("location"), "/");
  const host = signedCookie(signup, "stayo.sid");
  const listing = { title, location: "Shimla", country: "India", price: 900, description: "Hill view" };
  const published = await request("/listings", host, { listing }, 303);
  assert.doesNotMatch(published.response.headers.get("set-cookie") ?? "", /stayo\.chat/);
  const guest = signedCookie(await request("/messages"));
  assert.notEqual(host, guest);
  const { id: listingId } = await Listing.findOne({ title });
  return { host, guest, listingId, credentials };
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
  const { host, guest, listingId, credentials } = await startChat(title);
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

  // A fresh session for the same host can still reply without the original browser cookies.
  const login = await request("/login", null, credentials, 303);
  const secondSession = signedCookie(login, "stayo.sid");
  assert.notEqual(secondSession, host);
  await send(secondSession, { threadId, text: "Yes, both cars fit." });
  const guestInbox = await api(guest, "/inbox");
  assert.equal(guestInbox.threads[0].role, "guest");
  assert.equal(guestInbox.threads[0].unread, 1);
  const { messages } = await api(guest, path);
  assert.deepEqual(messages.map(m => [m.text, m.mine]), [
    ["Is parking available?", true], ["For two cars?", true], ["Yes, both cars fit.", false],
  ]);
});

test("account messages stay separate from a guest inbox on the same browser after logout", async () => {
  const { guest, listingId } = await startChat("Forest home");
  const original = await send(guest, { listingId, text: "Guest question" });
  const user = { username: "traveller", email: "traveller@example.org", password: randomUUID() };
  const signup = await request("/signup", guest, user, 303);
  const account = guest + "; " + signedCookie(signup, "stayo.sid");
  assert.deepEqual((await api(account, "/inbox")).threads, []);
  await request("/messages/threads/" + original.threadId, account, undefined, 404);
  const privateChat = await send(account, { listingId, text: "Account question" });
  assert.notEqual(privateChat.threadId, original.threadId);
  await request("/logout", account, {}, 303);
  assert.deepEqual((await api(account, "/inbox")).threads.map(t => t.id), [original.threadId]);
  await request("/messages/threads/" + privateChat.threadId, account, undefined, 404);
  const login = await request("/login", null, user, 303);
  const inbox = await api(signedCookie(login, "stayo.sid"), "/inbox");
  assert.deepEqual(inbox.threads.map(t => t.id), [privateChat.threadId]);
});

test("two guests at one listing have separate conversations, ordered by last activity for the host", async () => {
  const { host, guest, listingId } = await startChat("Lake villa");
  const other = signedCookie(await request("/messages"));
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

test("local sample host can reply using a one-time link without replacing an active guest inbox", async () => {
  const sample = await Listing.create({
    title: "Sample home", location: "Goa", country: "India", price: 500, description: "Beach view",
  });
  const guest = signedCookie(await request("/messages"));
  const { threadId } = await send(guest, { listingId: sample.id, text: "Is it near the beach?" });
  const link = "/messages/host/" + await issueCode();
  await request(link, guest, undefined, 409);
  const result = await request(link, null, undefined, 303);
  assert.equal(result.response.headers.get("location"), "/messages");
  assert.equal(result.response.headers.get("referrer-policy"), "no-referrer");
  await request(link, null, undefined, 410);
  const host = signedCookie(result);
  const inbox = await api(host, "/inbox");
  assert.deepEqual(inbox.threads.map(item => item.id), [threadId]);
  await send(host, { threadId, text: "Five minutes on foot." });
  assert.equal((await api(guest, "/unread")).unread, 1);

  const expired = "/messages/host/" + await issueCode();
  await mongoose.connection.db.collection("demoHostLinks").updateMany({}, { $set: { expiresAt: new Date(0) } });
  await request(expired, null, undefined, 410);
});

test("a live update prompts the host to reload without streaming message text", async () => {
  const { host, guest, listingId } = await startChat("Live updates");
  const stream = await fetch(origin + "/messages/stream", {
    headers: { cookie: host }, signal: AbortSignal.timeout(5000),
  });
  const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader();
  try {
    assert.match(stream.headers.get("content-type"), /text\/event-stream/);
    assert.equal((await reader.read()).value, ": ready\n\n");
    await send(guest, { listingId, text: "Hello from a guest" });
    assert.equal((await reader.read()).value, "data: changed\n\n");
  } finally {
    await reader.cancel();
  }
});
