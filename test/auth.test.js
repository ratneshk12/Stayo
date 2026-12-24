const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { randomUUID } = require("node:crypto");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const mongoose = require("mongoose");

const database = "stayo_auth_test_" + randomUUID();
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/" + database;
process.env.STAYO_DB_NAME = database;
process.env.COOKIE_SECRET = randomUUID();
process.env.NODE_ENV = "test";
process.env.VERCEL = "";
const app = require("../app");
const User = require("../models/user");
const Listing = require("../models/listing");
const providers = require("../config/authProviders");
const codes = require("../models/signInCode");
let server, origin;

before(async () => {
  await mongoose.connect(process.env.MONGODB_URI, { directConnection: true, serverSelectionTimeoutMS: 5000 });
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = "http://127.0.0.1:" + server.address().port;
});

after(async () => {
  try {
    if (server) await server[Symbol.asyncDispose]();
    const db = mongoose.connection;
    if (db.readyState === 1 && db.name === database && db.host === "127.0.0.1") await db.dropDatabase();
  } finally {
    await mongoose.disconnect();
  }
});

async function request(path, status, { cookie, data, form, headers = {} } = {}) {
  if (cookie) headers.cookie = cookie;
  if (data) headers["Content-Type"] = "application/json";
  const response = await fetch(origin + path, {
    method: data || form ? "POST" : "GET", headers, redirect: "manual",
    body: data ? JSON.stringify(data) : form instanceof FormData ? form : form ? new URLSearchParams(form) : undefined,
  });
  assert.equal(response.status, status, path);
  return response;
}

function session(response) {
  const header = response.headers.getSetCookie().find(item => item.startsWith("stayo.sid="));
  assert.ok(header?.includes("HttpOnly") && header.includes("SameSite=Lax"));
  return header.split(";")[0];
}

const credentials = username => ({ username, email: username + "@example.test", password: randomUUID() });

test("email codes create an account, require the requesting session and work only once", async t => {
  const original = providers.sendCode;
  t.after(() => { providers.sendCode = original; });
  let code;
  const email = "otp@example.test";
  providers.sendCode = async (to, value) => { assert.equal(to, email); code = value; };
  const sent = await request("/auth/otp", 303, { form: { email, returnTo: "/wishlist" } });
  const cookie = session(sent);
  assert.match(code, /^\d{6}$/);
  assert.equal(sent.headers.get("location"), "/auth/otp?verify=1");
  const page = await (await request("/auth/otp?verify=1", 200, { cookie })).text();
  assert.match(page, /autocomplete="one-time-code"/);
  const verify = token => request("/auth/otp/verify", 303, { cookie: token, form: { code } });
  assert.equal((await verify()).headers.get("location"), "/auth/otp?verify=1");
  const signed = await verify(cookie);
  assert.equal(signed.headers.get("location"), "/wishlist");
  await request("/listings/new", 200, { cookie: session(signed) });
  assert.ok(await User.exists({ email, emailVerified: true }));
  assert.equal((await verify(cookie)).headers.get("location"), "/auth/otp?verify=1");
  await request("/login", 401, { data: { contact: email, password: randomUUID() } });
});

test("email codes expire, stop after five guesses and cannot be consumed twice concurrently", async () => {
  const session = {};
  const email = "code@example.test";
  let code;
  const issue = () => codes.issue(session, email, async (_, value) => { code = value; });
  await issue();
  const wrong = code === "111111" ? "222222" : "111111";
  for (let i = 0; i < 5; i++) assert.equal(await codes.consume(session, wrong), null);
  assert.equal(await codes.consume(session, code), null);
  await issue();
  await mongoose.model("SignInCode").updateOne({ _id: session.codeId }, { expiresAt: new Date(0) });
  assert.equal(await codes.consume(session, code), null);
  await issue();
  const results = await Promise.all([codes.consume({ ...session }, code), codes.consume({ ...session }, code)]);
  assert.equal(results.filter(Boolean).length, 1);
});

test("Google checks state, nonce and verified email before account creation and repeat login", async t => {
  const original = providers.google;
  t.after(() => { providers.google = original; });
  let flow;
  const profile = { sub: "google-123", email: "oauth@example.test", email_verified: true,
    picture: "https://lh3.googleusercontent.com/sample" };
  providers.google = {
    generateAuthUrl(options) { flow = options; return "https://accounts.google.com/"; },
    async getToken() { return { tokens: { id_token: "test-token" } }; },
    async verifyIdToken() { return { getPayload: () => profile }; },
  };
  async function attempt(mode) {
    const start = await request("/auth/google", 303, { form: { returnTo: "/wishlist" } });
    profile.nonce = mode === "nonce" ? "wrong" : flow.nonce;
    profile.email_verified = mode !== "email";
    const state = mode === "state" ? "wrong" : flow.state;
    return request("/auth/google/callback?code=sample&state=" + state, 303, { cookie: session(start) });
  }
  for (const mode of ["state", "nonce", "email"]) {
    assert.equal((await attempt(mode)).headers.get("location"), "/login");
  }
  assert.equal(await User.countDocuments({ email: profile.email }), 0);
  for (const name of ["Asha Rao", "Asha & Raj", ""]) {
    profile.name = name;
    const login = await attempt();
    assert.ok(flow.scope.includes("profile"));
    assert.equal(login.headers.get("location"), "/wishlist");
    const page = await (await request("/listings/new", 200, { cookie: session(login) })).text();
    assert.ok(page.includes(name === "Asha Rao" ? "Asha Rao" : "Asha &amp; Raj"));
    assert.ok(page.includes(profile.picture));
    assert.doesNotMatch(page, /Link Google account|google-123/);
  }
  assert.equal(await User.countDocuments({ googleId: profile.sub }), 1);
});

test("uploaded avatars override Google photos, remain private and can be removed", async () => {
  const data = credentials("photo_user");
  const cookie = session(await request("/signup", 303, { form: data }));
  const googlePhoto = "https://lh3.googleusercontent.com/portrait";
  await User.updateOne({ email: data.email }, { googlePhoto });
  const page = async () => (await request("/account/photo", 200, { cookie })).text();
  assert.ok((await page()).includes(googlePhoto));
  const upload = async bytes => {
    const form = new FormData();
    form.append("photo", new Blob([bytes], { type: "image/png" }), "photo.png");
    return request("/account/photo", 303, { cookie, form });
  };
  await upload("invalid");
  assert.match(await page(), /Choose one valid/);
  const sharp = require("sharp");
  await upload(await sharp({ create: { width: 32, height: 16, channels: 3, background: "red" } }).png().toBuffer());
  const html = await page();
  assert.ok(!html.includes(googlePhoto));
  const url = html.match(/src="(\/account\/photo\/image\/[^"]+)"/)[1];
  const image = await request(url, 200, { cookie });
  assert.equal(image.headers.get("content-type"), "image/webp");
  const meta = await sharp(Buffer.from(await image.arrayBuffer())).metadata();
  assert.deepEqual([meta.width, meta.height], [192, 192]);
  await request(url, 404);
  const other = session(await request("/signup", 303, { form: credentials("another_photo") }));
  await request(url, 404, { cookie: other });
  await request("/account/photo/remove", 303, { cookie, form: {} });
  assert.ok((await page()).includes(googlePhoto));
  await request(url, 404, { cookie });
  await request("/logout", 303, { cookie, form: {} });
  assert.doesNotMatch(await (await request("/", 200, { cookie })).text(), /googleusercontent|\/account\/photo/);
});

test("signup validates input, rejects duplicate identities and saves distinct salted password hashes", async () => {
  const data = credentials("Asha");
  await request("/signup", 400, { data: { ...data, username: { bad: true } } });
  await request("/signup", 400, { data: { ...data, email: "invalid" } });
  await request("/signup", 400, { data: { ...data, password: "tiny" } });
  await request("/signup", 303, { data });
  await request("/signup", 409, { data: { ...credentials("other"), email: data.email.toUpperCase() } });
  await request("/signup", 409, { data: { ...credentials("other"), username: "asha" } });
  await request("/signup", 303, { data: { ...credentials("Ravi"), password: data.password } });
  const users = await User.collection.find({ username: { $in: ["asha", "ravi"] } }).toArray();
  assert.equal(users.length, 2);
  assert.notEqual(users[0].salt, users[1].salt);
  assert.notEqual(users[0].hash, users[1].hash);
  for (const user of users) {
    assert.match(user.hash, /^[0-9a-f]{64}$/);
    assert.match(user.salt, /^[0-9a-f]{64}$/);
    assert.ok(!("password" in user));
    assert.ok(!JSON.stringify(user).includes(data.password));
    const normal = await User.findById(user._id).lean();
    assert.ok(!("salt" in normal) && !("hash" in normal));
  }
});

test("an existing account must link Google explicitly before the same email can sign in", async t => {
  const original = providers.google;
  t.after(() => { providers.google = original; });
  const data = credentials("linked_host");
  const cookie = session(await request("/signup", 303, { form: data }));
  let flow;
  providers.google = {
    generateAuthUrl(options) { flow = options; return "https://accounts.google.com/"; },
    async getToken() { return { tokens: { id_token: "test" } }; },
    async verifyIdToken() { return { getPayload: () => ({
      email: data.email, email_verified: true, nonce: flow.nonce, sub: "linked-user", name: "Ravi Kumar",
    }) }; },
  };
  async function google(sid) {
    const start = await request("/auth/google", 303, { cookie: sid, form: {} });
    return request("/auth/google/callback?code=test&state=" + flow.state, 303, { cookie: sid || session(start) });
  }
  assert.equal((await google()).headers.get("location"), "/login");
  assert.equal((await google(cookie)).headers.get("location"), "/");
  const linkedPage = await (await request("/", 200, { cookie })).text();
  assert.match(linkedPage, /Ravi Kumar/);
  assert.doesNotMatch(linkedPage, /Link Google account/);
  const signed = await google();
  const page = await (await request("/listings/new", 200, { cookie: session(signed) })).text();
  assert.match(page, /linked_host/);
  assert.equal(await User.countDocuments({ email: data.email }), 1);
});

test("signup returns to the requested page and logout invalidates the old session", async () => {
  const target = "/listings/new?type=service";
  const blocked = await request(target, 303);
  assert.equal(blocked.headers.get("location"), "/login");
  const guest = session(blocked);
  const signupForm = await (await request("/signup", 200, { cookie: guest })).text();
  assert.match(signupForm, /<form action="\/signup" method="POST"/);
  assert.ok(signupForm.includes('name="returnTo" value="' + target + '"'));
  const data = credentials("host_login");
  const signup = await request("/signup", 303, { cookie: guest, form: data });
  assert.equal(signup.headers.get("location"), target);
  assert.doesNotMatch(signup.headers.get("set-cookie"), /Expires=/);
  const cookie = session(signup);
  assert.notEqual(cookie, guest);
  const page = await (await request(target, 200, { cookie })).text();
  assert.match(page, /host_login/);
  assert.match(page, /action="\/logout"/);
  assert.match(page, /account-session\.js" defer data-changed/);
  assert.doesNotMatch(await (await request(target, 200, { cookie })).text(), /defer data-changed/);
  assert.ok(!page.includes(data.password));
  await request(target, 303, { cookie: guest });
  await request("/logout", 404, { cookie });
  await request("/logout", 303, { cookie, form: {} });
  await request(target, 303, { cookie });

  const wrong = await request("/login", 401, { data: { ...data, password: randomUUID() } });
  const missing = await request("/login", 401, { data: credentials("unknown") });
  assert.deepEqual(await wrong.json(), await missing.json());
  await request("/login", 400, { data: { contact: data.email } });
  const login = await request("/login", 303, {
    form: { contact: data.email.toUpperCase(), password: data.password, returnTo: "//outside.test" },
  });
  assert.equal(login.headers.get("location"), "/");
  assert.doesNotMatch(login.headers.get("set-cookie"), /Expires=/);
  await request(target, 200, { cookie: session(login) });
});

test("foreign form origins are rejected and old listings cannot be claimed", async () => {
  const data = credentials("guest_user");
  await request("/signup", 403, { form: data, headers: { origin: "https://outside.test" } });
  const cookie = session(await request("/signup", 303, { form: data, headers: { origin } }));
  const stay = await Listing.create({ title: "Old home", type: "home", location: "Goa", country: "India", price: 900, description: "Quiet stay" });
  const path = "/listings/" + stay.id;
  const page = await (await request(path, 200, { cookie })).text();
  assert.doesNotMatch(page, /Delete this listing/);
  await request(path + "/edit", 403, { cookie });
  await request(path + "?_method=DELETE", 403, { cookie, form: {} });
  assert.ok(await Listing.exists({ _id: stay._id }));
});

test("local demo credentials support normal Passport login and the demo command refuses production", async () => {
  const script = require.resolve("../scripts/demo-user");
  const run = promisify(execFile);
  const { stdout } = await run(process.execPath, [script]);
  const email = stdout.match(/Email: (\S+)/)?.[1];
  const password = stdout.match(/Password: (\S+)/)?.[1];
  assert.ok(email && password);
  const response = await request("/login", 303, { data: { email, password, rememberMe: "on" } });
  assert.match(response.headers.get("set-cookie"), /Expires=/);
  await request("/listings/new", 200, { cookie: session(response) });
  await assert.rejects(run(process.execPath, [script], {
    env: { ...process.env, NODE_ENV: "production" },
  }), /local development database/);
});

test("password login accepts registered phones and email, never a username", async () => {
  const email = "phone@example.test";
  const password = randomUUID();
  await request("/signup", 400, { data: { phone: "123", email, password } });
  await request("/signup", 303, { form: { phone: "98765 43210", email, password } });
  const user = await User.findOne({ email });
  assert.equal(user.phone, "+919876543210");
  await request("/signup", 409, { data: { phone: "+91 9876543210", email: "different@example.test", password } });
  for (const contact of [email, "+91 98765 43210", "9876543210"]) {
    const response = await request("/login", 303, { form: { contact, password } });
    await request("/listings/new", 200, { cookie: session(response) });
  }
  await request("/login", 401, { data: { contact: user.username, password } });
  await request("/login", 401, { data: { contact: user.phone, password: randomUUID() } });
});
