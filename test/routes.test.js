const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const mongoose = require("mongoose");

const database = "stayo_test_" + randomUUID();
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/" + database;
process.env.COOKIE_SECRET = randomUUID();
const app = require("../app");
const Listing = require("../models/listing");
const Review = require("../models/review");
const ServiceRequest = require("../models/service-request");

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

async function request(path, status, { method = "GET", cookie, json, form, accept } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (accept) headers.accept = accept;
  if (json) headers["Content-Type"] = "application/json";
  const response = await fetch(origin + path, {
    method, headers, redirect: "manual", body: json ? JSON.stringify(json) : form,
  });
  assert.equal(response.status, status, method + " " + path);
  return response;
}

function signedCookie(response, name) {
  const value = response.headers.getSetCookie().find(line => line.startsWith(name + "="));
  assert.ok(value?.startsWith(name + "=s%3A"));
  const attributes = value.split("; ");
  const path = name === "stayo.sid" ? "/" : "/listings";
  for (const attribute of ["Path=" + path, "HttpOnly", "SameSite=Lax"]) {
    assert.ok(attributes.includes(attribute), attribute);
  }
  return value.split(";")[0];
}

async function signUp(username) {
  const json = { username, email: username + "@example.org", password: randomUUID(), rememberMe: "on" };
  const response = await request("/signup", 303, { method: "POST", json });
  assert.equal(response.headers.get("location"), "/");
  const cookie = signedCookie(response, "stayo.sid");
  const expires = response.headers.getSetCookie().find(line => line.startsWith("stayo.sid=")).match(/Expires=([^;]+)/)[1];
  assert.ok(Math.abs(Date.parse(expires) - Date.now() - 7 * 86400000) < 60000);
  return cookie;
}

const home = { title: "Hill Home", location: "Shimla", country: "India", price: 900, description: "Hill view" };

test("the homepage renders Explore directly and Home and the logo link back to it", async () => {
  const response = await request("/", 200);
  assert.equal(response.headers.get("location"), null);
  const html = await response.text();
  assert.match(html, /<title>Explore<\/title>/);
  assert.match(html, /<h3[^>]*>Explore stays<\/h3>/);
  assert.match(html, /<a href="\/" class="stayo-brand">/);
  assert.match(html, /<a href="\/"><i[^>]*><\/i>Home<\/a>/);
});

test("browser titles follow the current page while the favicon and navbar brand stay the same", async () => {
  const host = await signUp("page_titles");
  const pages = [
    ["/listings", "Explore"],
    ["/listings?category=homes", "Stays"],
    ["/listings?category=experiences", "Moments"],
    ["/listings?category=services", "Concierge"],
    ["/listings/new?type=home", "Become a host", 200, host],
    ["/listings/new?type=experience", "Share an experience", 200, host],
    ["/listings/new?type=service", "List a service", 200, host],
    ["/listings/services/dining", "Dining &amp; Table Reservations"],
    ["/about", "About"],
    ["/login", "Log in"],
    ["/nonexistent", "Page not found", 404],
  ];
  for (const [path, title, status = 200, cookie] of pages) {
    const page = await (await request(path, status, { cookie })).text();
    const header = page.match(/<header\b[\s\S]*?<\/header>/)?.[0] ?? "";
    assert.equal(page.match(/<title>([^<]*)<\/title>/)?.[1], title, path);
    assert.match(page, /<link\b(?=[^>]*rel="icon")[^>]*href="\/images\/stayo-icon\.svg"/, path);
    assert.match(page, /<link\b(?=[^>]*rel="apple-touch-icon")[^>]*href="\/images\/stayo-app\.png"/, path);
    assert.match(header, /<img\b(?=[^>]*alt="stayo")[^>]*src="\/images\/stayo\.svg"/, path);
    assert.match(page, /<footer\b[\s\S]*?<img\b[^>]*src="\/images\/stayo-icon\.svg"/, path);
    if (path === "/login") assert.match(page, /<main\b[\s\S]*?<img\b[^>]*src="\/images\/stayo\.svg"/);
  }
  for (const asset of ["stayo.svg", "stayo-icon.svg"]) {
    const logo = await request("/images/" + asset, 200);
    assert.match(logo.headers.get("content-type"), /^image\/svg\+xml\b/);
    assert.match(await logo.text(), /<svg\b/);
  }
  const appIcon = await request("/images/stayo-app.png", 200);
  assert.match(appIcon.headers.get("content-type"), /^image\/png\b/);
});

test("category tabs keep the selected listing filter when searching", async () => {
  for (const [key, label] of Object.entries({ all: "Explore", homes: "Stays", experiences: "Moments", services: "Concierge" })) {
    const url = key === "all" ? "/listings" : "/listings?category=" + key;
    const html = await (await request(url, 200)).text();
    const nav = html.match(/<nav\b[\s\S]*?<\/nav>/)[0];
    const active = nav.match(/<a\b[^>]*aria-current="page"[^>]*>[\s\S]*?<\/a>/g);
    assert.equal(active?.length, 1);
    assert.ok(active[0].includes(`href="${url}"`));
    assert.ok(active[0].includes(`<span>${label}</span>`));
    assert.ok(html.includes(`<title>${label}</title>`));
    const search = html.match(/<form\b[^>]*id="wlSearchForm"[\s\S]*?<\/form>/)[0];
    assert.equal(search.match(/name="category" value="([^"]+)"/)?.[1] ?? "all", key);
  }
});

test("wishlist renders only saved listings, once each in the requested order", async t => {
  const fixtures = await Listing.insertMany([home, { type: "experience", title: "Lake walk" }, { ...home, title: "Other stay" }]);
  t.after(async () => Listing.deleteMany({ _id: { $in: fixtures.map(item => item._id) } }));
  const [stay, walk] = fixtures;
  const heartIds = html => [...html.matchAll(/<button\b(?=[^>]*class="[^"]*\bheart\b)[^>]*data-id="([^"]+)"/g)]
    .map(match => match[1]);

  const page = await (await request("/wishlist", 200)).text();
  assert.match(page, /<title>Wishlist<\/title>/);
  assert.deepEqual(heartIds(page), []);
  assert.equal((await request("/listings?saved=1", 302)).headers.get("location"), "/wishlist");
  assert.ok(heartIds(await (await request("/listings", 200)).text()).includes(stay.id));
  assert.deepEqual(heartIds(await (await request("/listings/" + stay.id, 200)).text()), [stay.id]);

  const items = (ids, status) => request("/wishlist/items", status, { method: "POST", json: { ids } });
  const missing = new mongoose.Types.ObjectId().toString();
  const cards = await (await items([walk.id, missing, stay.id, walk.id], 200)).text();
  assert.doesNotMatch(cards, /<html\b/i);
  assert.deepEqual(heartIds(cards), [walk.id, stay.id]);
  await items([stay.id, "invalid"], 400);
  await items(stay.id, 400);
});

test("listing titles are escaped on detail, edit and stay services pages", async () => {
  const host = await signUp("lake_host");
  const title = "Lake & <Hill>";
  await request("/listings", 303, { method: "POST", cookie: host, json: { listing: { ...home, title } } });
  const listing = await Listing.findOne({ title });
  const url = "/listings/" + listing.id;
  for (const [path, prefix, cookie] of [
    [url, ""],
    [url + "/edit", "Edit ", host],
    ["/listings?category=services&stay=" + listing.id, "Concierge for "],
  ]) {
    const page = await (await request(path, 200, { cookie })).text();
    assert.ok(page.includes(`<title>${prefix}Lake &amp; &lt;Hill&gt;</title>`), path);
    assert.match(page, /rel="icon" href="\/images\/stayo-icon\.svg"/);
  }
});

test("both Become a host links lead to the home form and require sign-in", async () => {
  const page = await (await request("/listings", 200)).text();
  const links = page.match(/<a\b[^>]*>[\s\S]*?<\/a>/g).filter(link => link.includes("Become a host"));
  assert.equal(links.length, 2);
  for (const link of links) assert.match(link, /href="\/listings\/new\?type=home"/);
  assert.doesNotMatch(page, /What would you like to host/);

  for (const path of ["/listings/new", "/listings/new?type=home", "/listings/new?type=experience", "/listings/new?type=service"]) {
    assert.equal((await request(path, 303)).headers.get("location"), "/login");
  }
  const cookie = await signUp("new_host");
  const form = await (await request("/listings/new?type=home", 200, { cookie })).text();
  assert.match(form, /List your space/);
  assert.match(form, /type="hidden" name="listing\[type\]" value="home"/);
});

test("listing CRUD flashes once in the originating session, only on the target page", async () => {
  const cookie = await signUp("hill_host");
  const form = await request("/listings/new", 200, { cookie });
  assert.equal(form.headers.get("set-cookie"), null);
  await request("/listings", 401, { method: "POST", json: { listing: home } });
  const created = await request("/listings", 303, { method: "POST", cookie, json: { listing: home } });
  assert.doesNotMatch(created.headers.get("set-cookie") ?? "", /listingNotice|published|stayo\.chat/);
  const sessionId = decodeURIComponent(cookie.split("=")[1]).slice(2).split(".")[0];
  const session = await mongoose.connection.collection("sessions").findOne({ _id: sessionId });
  assert.ok(session.expires > new Date());
  for (const invalid of [undefined, "listingNotice=created", cookie + "x"]) {
    const page = await request("/listings", 200, { cookie: invalid });
    assert.doesNotMatch(await page.text(), /Listing published successfully/);
  }
  assert.doesNotMatch(await (await request("/about", 200, { cookie })).text(), /Listing published successfully/);
  await request("/listings", 200, { method: "HEAD", cookie });
  const index = await request(created.headers.get("location"), 200, { cookie });
  assert.match(index.headers.get("cache-control"), /no-store/);
  assert.match(await index.text(), /alert-success[\s\S]+Listing published successfully[\s\S]+data-bs-dismiss="alert"/);
  assert.doesNotMatch(await (await request("/listings", 200, { cookie })).text(), /Listing published successfully/);
  const listing = await Listing.findOne({ title: home.title });
  const url = "/listings/" + listing.id;
  const other = await signUp("other_host");
  await request(url + "/edit", 403, { cookie: other });
  await request(url, 403, { method: "PUT", cookie: other, json: { listing: { ...home, price: 1 } } });
  await request(url, 403, { method: "DELETE", cookie: other });
  assert.equal((await Listing.findById(listing.id)).price, home.price);
  await request(url + "/edit", 200, { cookie });
  await request(url + "?_method=PUT", 303, { method: "POST", cookie, json: { listing: { ...home, price: 950 } } });
  assert.equal((await Listing.findById(listing.id)).price, 950);
  await request(url + "/reviews", 200, { cookie });
  assert.match(await (await request(url, 200, { cookie })).text(), /Listing updated successfully/);
  await request(url, 303, { method: "DELETE", cookie });
  assert.equal(await Listing.findById(listing.id), null);
  assert.match(await (await request("/listings", 200, { cookie })).text(), /Listing deleted successfully/);
});

test("missing listings and invalid login forms flash errors for browsers while API errors keep their status", async () => {
  const url = "/listings/" + new mongoose.Types.ObjectId();
  await request(url, 404, { accept: "application/json" });
  const missing = await request(url, 303, { accept: "text/html" });
  assert.equal(missing.headers.get("location"), "/listings");
  const cookie = signedCookie(missing, "stayo.sid");
  const html = await (await request("/listings", 200, { cookie })).text();
  assert.match(html, /alert-danger[\s\S]+role="alert"[\s\S]+Listing not found/);
  assert.doesNotMatch(await (await request("/listings", 200, { cookie })).text(), /Listing not found/);

  await request("/login", 400, { method: "POST", json: {} });
  const invalid = await request("/login", 303, { method: "POST", form: new URLSearchParams({ contact: "" }), cookie });
  assert.equal(invalid.headers.get("location"), "/login");
  assert.match(await (await request("/login", 200, { cookie })).text(), /Enter your phone number or email and password/);
  assert.doesNotMatch(await (await request("/login", 200, { cookie })).text(), /Enter your phone number or email and password/);
});

test("review forms show a flash once and keep the author's delete control", async () => {
  const cookie = await signUp("form_reviewer");
  const listing = await Listing.create(home);
  const url = "/listings/" + listing.id;
  const form = new FormData();
  form.set("review[rating]", "5");
  form.set("review[comment]", "Beautiful view");
  const posted = await request(url + "/reviews", 303, { method: "POST", cookie, form });
  assert.equal(posted.headers.get("location"), url);
  assert.doesNotMatch(posted.headers.get("set-cookie") ?? "", /wlServiceBrowser/);
  assert.doesNotMatch(await (await request(url, 200)).text(), /Delete review/);
  const page = await (await request(url, 200, { cookie })).text();
  assert.match(page, /Your review was posted/);
  assert.match(page, /Delete review/);
  const refresh = await (await request(url, 200, { cookie })).text();
  assert.doesNotMatch(refresh, /Your review was posted/);
  assert.match(refresh, /Delete review/);
});

test("nested review routes validate IDs and only allow the signed-in author to delete", async () => {
  const cookie = await signUp("first_reviewer");
  const otherCookie = await signUp("second_reviewer");
  const listing = await Listing.create(home);
  const url = "/listings/" + listing.id;
  const reviews = url + "/reviews";
  await request("/listings/invalid/reviews", 400);
  await request(reviews, 401, { method: "POST", json: { review: { rating: 5, comment: "Anonymous" } } });
  await request(reviews, 400, { method: "POST", cookie, json: { review: { rating: 6, comment: "Invalid" } } });
  const created = await request(reviews, 201, {
    method: "POST", cookie, json: { review: { rating: 5, comment: "Great view" } },
  });
  assert.doesNotMatch(created.headers.get("set-cookie") ?? "", /stayo\.sid|wlServiceBrowser/);
  const { id } = await created.json();
  const target = reviews + "/" + id;
  const data = await (await request(reviews, 200)).json();
  assert.equal(data.reviews[0].id, id);
  assert.match(await (await request(url, 200, { cookie })).text(), /Delete review/);
  assert.doesNotMatch(await (await request(url, 200, { cookie: otherCookie })).text(), /Delete review/);
  const second = await request(reviews, 201, {
    method: "POST", cookie: otherCookie, json: { review: { rating: 4, comment: "Second reviewer" } },
  });
  const otherId = (await second.json()).id;
  const unsigned = cookie.replace("s%3A", "").split(".")[0];
  for (const invalid of [undefined, cookie + "x", unsigned]) {
    await request(target, 401, { method: "DELETE", cookie: invalid });
  }
  await request(target, 403, { method: "DELETE", cookie: otherCookie });
  await request(target + "?_method=DELETE", 303, { method: "POST", cookie });
  assert.match(await (await request(url, 200, { cookie })).text(), /Your review was deleted/);
  await request(reviews + "/" + otherId, 403, { method: "DELETE", cookie });
  assert.equal(await Review.findById(id), null);
  await request(reviews + "/" + otherId, 303, { method: "DELETE", cookie: otherCookie });
  const remaining = await (await request(reviews, 200)).json();
  assert.deepEqual(remaining.reviews, []);
});

test("experience form, nested photo, and listing deletion cleanup", async () => {
  const cookie = await signUp("experience_host");
  const form = new FormData();
  form.set("experience[title]", "City walk");
  form.set("review[rating]", "4");
  form.set("review[comment]", "Fun tour");
  const photo = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aV8AAAAASUVORK5CYII=", "base64");
  form.set("review[photo]", new Blob([photo], { type: "image/png" }), "photo.png");
  const created = await request("/listings/experiences", 303, { method: "POST", cookie, form });
  const url = created.headers.get("location");
  assert.doesNotMatch(created.headers.get("set-cookie") ?? "", /wlServiceBrowser|stayo\.chat/);
  assert.match(await (await request(url, 200, { cookie })).text(), /Thanks for sharing your experience/);
  const { reviews } = await (await request(url + "/reviews", 200)).json();
  const image = await request(reviews[0].photoUrl, 200);
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), photo);
  await request(url, 303, { method: "DELETE", cookie });
  assert.equal(await Review.findById(reviews[0].id), null);
});

test("service publication flashes on the services tab, including its query string", async () => {
  const cookie = await signUp("restaurant_host");
  const listing = { ...home, title: "Restaurant", type: "service", serviceCategory: "dining" };
  const created = await request("/listings", 303, { method: "POST", cookie, json: { listing } });
  const destination = created.headers.get("location");
  assert.equal(destination, "/listings?category=services");
  assert.doesNotMatch(await (await request("/listings", 200, { cookie })).text(), /Listing published successfully/);
  assert.match(await (await request(destination, 200, { cookie })).text(), /Listing published successfully/);
});

test("service routes keep the signed browser identity", async () => {
  const url = "/listings/services/dining";
  const cookie = signedCookie(await request(url, 200), "wlServiceBrowser");
  const created = await request(url, 303, {
    method: "POST", cookie, json: { request: {
      option: "Table reservation", scheduledFor: "2030-05-01T19:00", guests: 2,
      guestName: "Guest", email: "guest@example.org",
    } },
  });
  assert.equal(signedCookie(created, "wlServiceBrowser"), cookie);
  const both = cookie + "; " + signedCookie(created, "stayo.sid");
  assert.match(await (await request(url, 200, { cookie: both })).text(), /Request submitted\. Availability is pending/);
  const service = await ServiceRequest.findOne({ category: "dining" });
  const target = "/listings/services/requests/" + service.id;
  const confirm = { method: "POST", json: { action: "confirm" } };
  await request(target, 404, { ...confirm, cookie: cookie + "x" });
  await request(target, 303, { ...confirm, cookie: both });
  assert.match(await (await request(url, 200, { cookie: both })).text(), /Request marked as confirmed/);
  assert.equal((await ServiceRequest.findById(service.id)).status, "confirmed");
});

test("service requests follow the account across logins and stay private on a shared browser", async () => {
  const url = "/listings/services/dining";
  const guest = signedCookie(await request(url, 200), "wlServiceBrowser");
  const credentials = { username: "diner", email: "diner@example.org", password: randomUUID() };
  const signup = await request("/signup", 303, { method: "POST", cookie: guest, json: credentials });
  const account = guest + "; " + signedCookie(signup, "stayo.sid");
  const created = await request(url, 303, {
    method: "POST", cookie: account, json: { request: {
      option: "Table reservation", scheduledFor: "2030-05-02T19:00", guests: 2,
      guestName: "Diner", email: credentials.email,
    } },
  });
  assert.doesNotMatch(created.headers.get("set-cookie") ?? "", /wlServiceBrowser/);
  const service = await ServiceRequest.findOne({ email: credentials.email });
  const target = "/listings/services/requests/" + service.id;
  await request("/logout", 303, { method: "POST", cookie: account });
  for (const cookie of [account, guest + "; " + await signUp("another_diner")]) {
    assert.ok(!(await (await request(url, 200, { cookie })).text()).includes(target));
    await request(target, 404, { method: "POST", cookie, json: { action: "delete" } });
  }
  const login = await request("/login", 303, { method: "POST", json: credentials });
  const cookie = signedCookie(login, "stayo.sid");
  assert.ok((await (await request(url, 200, { cookie })).text()).includes(target));
  await request(target, 303, { method: "POST", cookie, json: { action: "delete" } });
});
