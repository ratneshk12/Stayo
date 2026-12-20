const { test } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const app = require("../classroom/server");

test("only valid signed city cookies pass the classroom check", async (t) => {
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server[Symbol.asyncDispose]());
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port + "/cookies";

  async function issue(path) {
    const response = await fetch(base + path, { redirect: "manual" });
    assert.equal(response.headers.get("location"), "/cookies/check");
    return response.headers.get("set-cookie").split(";")[0];
  }

  async function check(cookie, expected, city) {
    const headers = cookie ? { cookie } : {};
    const response = await fetch(base + "/check", { headers });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /^application\/json/);
    assert.equal(await response.json(), expected);

    const page = await fetch(base + "/check", {
      headers: { ...headers, Accept: "text/html,application/xhtml+xml,*/*;q=0.8" },
    });
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-type"), /^text\/html/);
    const html = await page.text();
    const result = html.match(/<output\b[^>]*>\s*(true|false)\s*<\/output>/);
    assert.equal(result?.[1], String(expected));
    assert.ok(html.includes(new URL(base).origin));
    if (expected) assert.ok(html.includes("demoCity = " + city));
    else assert.doesNotMatch(html, /demoCity = /);
  }

  const goa = await issue("/set");
  const delhi = await issue("/set?city=delhi");
  const legacy = await fetch(base + "/unsigned", { method: "POST", redirect: "manual" });
  assert.equal(legacy.status, 303);
  assert.equal(legacy.headers.get("location"), "/cookies/result");
  assert.match(legacy.headers.get("set-cookie"), /^demoChange=delhi;/);
  assert.match(goa, /^demoCity=s%3Agoa\./);
  assert.match(delhi, /^demoCity=s%3Adelhi\./);
  await check(undefined, false);
  await check("demoCity=delhi", false);
  await check(goa, true, "goa");
  await check(goa.replace("goa", "delhi"), false);
  await check(delhi, true, "delhi");
});

test("stayo keeps the original city until a signed change is verified", async (t) => {
  const server = require("../app").listen(0, "127.0.0.1");
  t.after(() => server[Symbol.asyncDispose]());
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port + "/cookies";

  function request(path, cookie, form) {
    const headers = { Accept: "text/html" };
    if (cookie) headers.cookie = cookie;
    return fetch(base + path, {
      headers, redirect: "manual", method: form ? "POST" : "GET",
      body: form && new URLSearchParams(form),
    });
  }

  function readCookie(response, name) {
    return response.headers.getSetCookie().find(line => line.startsWith(name + "="))?.split(";")[0];
  }

  const menu = await (await fetch(new URL("/listings/new", base))).text();
  assert.match(menu, /id="wlUserDropdown"/);
  assert.doesNotMatch(menu, /Test cookies|href="\/cookies\b/i);
  const initial = await request("");
  assert.equal(initial.headers.get("location"), "/cookies/check");
  const original = readCookie(initial, "demoCity");
  assert.match(original, /^demoCity=s%3Agoa\./);

  async function tryChange(mode) {
    const attempt = await request("/try", original, { city: "Jaipur", mode });
    assert.equal(attempt.status, 303);
    assert.equal(attempt.headers.get("location"), "/cookies/result");
    assert.equal(readCookie(attempt, "demoCity"), undefined);
    const pending = readCookie(attempt, "demoChange");
    assert.match(pending, mode === "signed" ? /^demoChange=s%3AJaipur\./ : /^demoChange=Jaipur$/);
    const result = await request("/result", original + "; " + pending);
    assert.equal(readCookie(result, "demoChange"), "demoChange=");
    return result;
  }

  const rejected = await tryChange("unsigned");
  assert.equal(rejected.status, 200);
  assert.equal(readCookie(rejected, "demoCity"), undefined);
  assert.match(await rejected.text(), /<output\b[^>]*>\s*false\s*<\/output>/);

  const accepted = await tryChange("signed");
  assert.equal(accepted.status, 303);
  assert.equal(accepted.headers.get("location"), "/cookies/check");
  const updated = readCookie(accepted, "demoCity");
  assert.match(updated, /^demoCity=s%3AJaipur\./);
  const html = await (await request("/check", updated)).text();
  assert.match(html, /<output\b[^>]*>\s*true\s*<\/output>/);
  assert.match(html, /demoCity = Jaipur/);

  const empty = await request("/try", updated, { city: "", mode: "signed" });
  assert.equal(empty.status, 400);
  assert.equal(readCookie(empty, "demoCity"), undefined);
});
