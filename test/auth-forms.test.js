const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { randomUUID } = require("node:crypto");
const mongoose = require("mongoose");

const database = "stayo_auth_forms_test_" + randomUUID();
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/" + database;
process.env.STAYO_DB_NAME = database;
process.env.COOKIE_SECRET = randomUUID();
process.env.NODE_ENV = "test";
process.env.VERCEL = "";
process.env.SMTP_PASS = "";
const app = require("../app");
const User = require("../models/user");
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

async function request(path, status, { cookie, form, ajax } = {}) {
  const headers = ajax ? { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" } : { Accept: "text/html" };
  if (cookie) headers.cookie = cookie;
  const response = await fetch(origin + path, {
    method: form ? "POST" : "GET", headers, redirect: "manual",
    body: form ? new URLSearchParams(form) : undefined,
  });
  assert.equal(response.status, status, path);
  return response;
}

const session = response => response.headers.getSetCookie().find(item => item.startsWith("stayo.sid=")).split(";")[0];
const page = async (path, cookie) => (await request(path, 200, { cookie })).text();
function signup(email) {
  const password = randomUUID();
  return { formVersion: "2", email, firstName: " Asha ", lastName: " Rao ", password, confirmPassword: password, privacyAccepted: "on" };
}

test("full signup requires both names, matching passwords and privacy consent before saving", async () => {
  const form = signup("member@example.test");
  for (const [field, message] of [
    ["firstName", /first name/i], ["lastName", /last name/i],
    ["confirmPassword", /same password/i], ["privacyAccepted", /privacy policy/i],
  ]) {
    const invalid = { ...form, [field]: field === "confirmPassword" ? randomUUID() : " " };
    const response = await request("/signup", 400, { ajax: true, form: invalid });
    assert.match((await response.json()).error, message);
  }
  assert.equal(await User.exists({ email: form.email }), null);
  const signupPage = await page("/signup");
  assert.match(signupPage, /name="formVersion" value="2"/);
  assert.match(signupPage, /href="\/privacy"/);
  await request("/privacy", 200);
  const response = await request("/signup", 303, { form: { ...form, phone: "98765 43210", returnTo: "/wishlist" } });
  assert.equal(response.headers.get("location"), "/wishlist");
  const user = await User.collection.findOne({ email: form.email });
  assert.equal(user.firstName, "Asha");
  assert.equal(user.lastName, "Rao");
  assert.ok(user.privacyAcceptedAt instanceof Date);
  assert.ok(!JSON.stringify(user).includes(form.password));
  const duplicate = async data => (await request("/signup", 409, { ajax: true, form: data })).json();
  const sameEmail = await duplicate(form);
  assert.match(sameEmail.error, /already in use/i);
  assert.deepEqual(await duplicate({ ...signup("other@example.test"), phone: "9876543210" }), sameEmail);
});

test("form errors appear once on the matching page and restore only escaped, nonsecret values", async () => {
  const signupForm = { ...signup("retry@example.test"), firstName: " Asha <Ray> ", confirmPassword: randomUUID() };
  for (const [path, other, form, retained, checked] of [
    ["/signup", "/login", signupForm, "Asha &lt;Ray&gt;", "privacyAccepted"],
    ["/login", "/signup", { contact: " <Ray> ", rememberMe: "on", password: randomUUID() }, "&lt;Ray&gt;", "rememberMe"],
  ]) {
    const response = await request(path, 303, { form: { ...form, returnTo: "/listings/new" } });
    assert.equal(response.headers.get("location"), path);
    const cookie = session(response);
    const id = decodeURIComponent(cookie.split("=")[1]).slice(2).split(".")[0];
    const stored = await mongoose.connection.collection("sessions").findOne({ _id: id });
    assert.doesNotMatch(await page(other, cookie), /auth-notices|&lt;Ray&gt;/);
    const html = await page(path, cookie);
    const main = html.match(/<main\b[\s\S]*?<\/main>/)[0];
    assert.equal(main.match(/alert alert-danger/g)?.length, 1);
    assert.match(html, /auth-notices[\s\S]+role="alert"/);
    assert.match(html, /aria-invalid="true"/);
    assert.ok(html.includes('value="' + retained + '"'));
    assert.match(html, new RegExp('name="' + checked + '"[^>]+checked'));
    assert.match(html, /name="returnTo" value="\/listings\/new"/);
    assert.doesNotMatch(html, /<Ray>/);
    for (const secret of [form.password, form.confirmPassword].filter(Boolean)) {
      assert.ok(!html.includes(secret) && !JSON.stringify(stored.session).includes(secret));
    }
    assert.doesNotMatch(await page(path, cookie), /auth-notices|&lt;Ray&gt;/);
  }
});

test("modal login returns generic JSON errors and preserves the welcome message for navigation", async () => {
  const form = signup("modal@example.test");
  await request("/signup", 303, { form });
  const login = (status, contact, password) => request("/login", status, {
    ajax: true, form: { contact, password, returnTo: "/listings/new" },
  });
  const wrong = await (await login(401, form.email, randomUUID())).json();
  assert.match(wrong.error, /incorrect/i);
  assert.deepEqual(await (await login(401, "unknown@example.test", form.password)).json(), wrong);
  const response = await login(200, form.email, form.password);
  assert.deepEqual(await response.json(), { redirectTo: "/listings/new" });
  const cookie = session(response);
  assert.match(await page("/listings/new", cookie), /Welcome back!/);
  assert.doesNotMatch(await page("/listings/new", cookie), /Welcome back!/);
});

// Last because login and signup share one in-memory rate limit per client.
test("throttled requests return a JSON error for the modal and an inline error for the form", async () => {
  const tryLogin = status => request("/login", status, { ajax: true, form: {} });
  const start = await tryLogin(400);
  const remaining = Number(start.headers.get("ratelimit-remaining"));
  for (let i = 0; i < remaining; i++) await tryLogin(400);
  const blocked = await tryLogin(429);
  assert.match((await blocked.json()).error, /too many attempts/i);
  const response = await request("/login", 303, { form: {} });
  assert.equal(response.headers.get("location"), "/login");
  assert.match(await page("/login", session(response)), /auth-notices[\s\S]+Too many attempts/i);
});
