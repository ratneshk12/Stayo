const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const mongoose = require("mongoose");

process.env.COOKIE_SECRET = randomUUID();
const app = require("../app");
const Listing = require("../models/listing");
const Review = require("../models/review");
const ServiceRequest = require("../models/service-request");

const database = "stayo_test_" + randomUUID();
let server;
let origin;

before(async () => {
  await mongoose.connect("mongodb://127.0.0.1:27017/" + database, { serverSelectionTimeoutMS: 5000 });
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

const home = { title: "Hill Home", location: "Shimla", country: "India", price: 900, description: "Hill view" };

test("browser titles follow the current page while the favicon and navbar brand stay the same", async () => {
  const pages = [
    ["/listings", "Explore"],
    ["/listings?category=homes", "Stays"],
    ["/listings?category=experiences", "Moments"],
    ["/listings?category=services", "Concierge"],
    ["/listings/new?type=home", "Become a host"],
    ["/listings/new?type=experience", "Share an experience"],
    ["/listings/new?type=service", "List a service"],
    ["/listings/services/dining", "Dining &amp; Table Reservations"],
    ["/about", "About"],
    ["/login", "Log in"],
    ["/nonexistent", "Page not found", 404],
  ];
  for (const [path, title, status = 200] of pages) {
    const page = await (await request(path, status)).text();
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
  const listing = await Listing.create({ ...home, title: "Lake & <Hill>" });
  const url = "/listings/" + listing.id;
  for (const [path, prefix] of [
    [url, ""],
    [url + "/edit", "Edit "],
    ["/listings?category=services&stay=" + listing.id, "Concierge for "],
  ]) {
    const page = await (await request(path, 200)).text();
    assert.ok(page.includes(`<title>${prefix}Lake &amp; &lt;Hill&gt;</title>`), path);
    assert.match(page, /rel="icon" href="\/images\/stayo-icon\.svg"/);
  }
});

test("both Become a host links open the home listing form directly", async () => {
  const page = await (await request("/listings", 200)).text();
  const links = page.match(/<a\b[^>]*>[\s\S]*?<\/a>/g).filter(link => link.includes("Become a host"));
  assert.equal(links.length, 2);
  for (const link of links) assert.match(link, /href="\/listings\/new\?type=home"/);
  assert.doesNotMatch(page, /What would you like to host/);

  const form = await (await request("/listings/new?type=home", 200)).text();
  assert.match(form, /List your space/);
  assert.match(form, /type="hidden" name="listing\[type\]" value="home"/);
});

test("listing CRUD flashes once in the originating session, only on the target page", async () => {
  const form = await request("/listings/new", 200);
  assert.equal(form.headers.get("set-cookie"), null);
  const created = await request("/listings", 303, { method: "POST", json: { listing: home } });
  const cookie = signedCookie(created, "stayo.sid");
  assert.doesNotMatch(created.headers.get("set-cookie"), /listingNotice|published/);
  const expires = created.headers.getSetCookie().find(line => line.startsWith("stayo.sid=")).match(/Expires=([^;]+)/)[1];
  assert.ok(Math.abs(Date.parse(expires) - Date.now() - 7 * 86400000) < 60000);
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
  await request(url + "/edit", 200);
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
  const invalid = await request("/login", 303, { method: "POST", form: new URLSearchParams({ username: "" }), cookie });
  assert.equal(invalid.headers.get("location"), "/login");
  assert.match(await (await request("/login", 200, { cookie })).text(), /Please enter your username and password/);
  assert.doesNotMatch(await (await request("/login", 200, { cookie })).text(), /Please enter your username and password/);
});

test("review forms show a flash once and keep the browser's delete control", async () => {
  const listing = await Listing.create(home);
  const url = "/listings/" + listing.id;
  const form = new FormData();
  form.set("review[rating]", "5");
  form.set("review[comment]", "Beautiful view");
  const posted = await request(url + "/reviews", 303, { method: "POST", form });
  assert.equal(posted.headers.get("location"), url);
  const cookie = signedCookie(posted, "wlServiceBrowser") + "; " + signedCookie(posted, "stayo.sid");
  const page = await (await request(url, 200, { cookie })).text();
  assert.match(page, /Your review was posted/);
  assert.match(page, /Delete review/);
  const refresh = await (await request(url, 200, { cookie })).text();
  assert.doesNotMatch(refresh, /Your review was posted/);
  assert.match(refresh, /Delete review/);
});

test("nested review routes validate IDs and only allow the signed owner to delete", async () => {
  const listing = await Listing.create(home);
  const url = "/listings/" + listing.id;
  const reviews = url + "/reviews";
  await request("/listings/invalid/reviews", 400);
  await request(reviews, 400, { method: "POST", json: { review: { rating: 6, comment: "Invalid" } } });
  const created = await request(reviews, 201, {
    method: "POST", json: { review: { rating: 5, comment: "Great view" } },
  });
  const cookie = signedCookie(created, "wlServiceBrowser");
  assert.doesNotMatch(created.headers.get("set-cookie"), /stayo\.sid/);
  const { id } = await created.json();
  const target = reviews + "/" + id;
  const data = await (await request(reviews, 200)).json();
  assert.equal(data.reviews[0].id, id);
  assert.match(await (await request(url, 200, { cookie })).text(), /Delete review/);
  const second = await request(reviews, 201, {
    method: "POST", json: { review: { rating: 4, comment: "Second browser" } },
  });
  const otherCookie = signedCookie(second, "wlServiceBrowser");
  const otherId = (await second.json()).id;
  const unsigned = cookie.replace("s%3A", "").split(".")[0];
  for (const invalid of [undefined, cookie + "x", unsigned, otherCookie]) {
    await request(target, 404, { method: "DELETE", cookie: invalid });
  }
  const deleted = await request(target + "?_method=DELETE", 303, { method: "POST", cookie });
  const session = signedCookie(deleted, "stayo.sid");
  assert.match(await (await request(url, 200, { cookie: session })).text(), /Your review was deleted/);
  await request(reviews + "/" + otherId, 404, { method: "DELETE", cookie: session });
  assert.equal(await Review.findById(id), null);
  await request(reviews + "/" + otherId, 303, { method: "DELETE", cookie: otherCookie });
  const remaining = await (await request(reviews, 200)).json();
  assert.deepEqual(remaining.reviews, []);
});

test("experience form, nested photo, and listing deletion cleanup", async () => {
  const form = new FormData();
  form.set("experience[title]", "City walk");
  form.set("review[rating]", "4");
  form.set("review[comment]", "Fun tour");
  const photo = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aV8AAAAASUVORK5CYII=", "base64");
  form.set("review[photo]", new Blob([photo], { type: "image/png" }), "photo.png");
  const created = await request("/listings/experiences", 303, { method: "POST", form });
  const url = created.headers.get("location");
  const cookie = signedCookie(created, "stayo.sid");
  assert.match(await (await request(url, 200, { cookie })).text(), /Thanks for sharing your experience/);
  const { reviews } = await (await request(url + "/reviews", 200)).json();
  const image = await request(reviews[0].photoUrl, 200);
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), photo);
  await request(url, 303, { method: "DELETE" });
  assert.equal(await Review.findById(reviews[0].id), null);
});

test("service publication flashes on the services tab, including its query string", async () => {
  const listing = { ...home, title: "Restaurant", type: "service", serviceCategory: "dining" };
  const created = await request("/listings", 303, { method: "POST", json: { listing } });
  const cookie = signedCookie(created, "stayo.sid");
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
