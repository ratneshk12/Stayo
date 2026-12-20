const { test } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const app = require("../classroom/server");

test("classroom sessions remember names and show each flash once", async (t) => {
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server[Symbol.asyncDispose]());
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const home = await fetch(origin);
  assert.match(await home.text(), /href="\/sessions"/);
  assert.equal(home.headers.get("set-cookie"), null);

  async function submit(path, cookie, name) {
    const response = await fetch(origin + path, {
      method: "POST", redirect: "manual", headers: cookie ? { cookie } : {},
      body: new URLSearchParams({ name }),
    });
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("location"), "/sessions");
    return response.headers.get("set-cookie");
  }

  async function page(cookie) {
    const response = await fetch(origin + "/sessions", { headers: { cookie } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return response.text();
  }

  const issued = await submit("/sessions", null, "  Asha  ");
  assert.match(issued, /^classroom\.sid=s%3A/);
  for (const attribute of ["Path=/sessions", "HttpOnly", "SameSite=Lax", "Expires="]) {
    assert.ok(issued.includes(attribute), attribute);
  }
  const cookie = issued.split(";")[0];
  assert.match(await page(cookie + "x"), /Hello, Guest!/);
  assert.match(await page(cookie), /Name saved for this session/);
  const refreshed = await page(cookie);
  assert.match(refreshed, /Hello, Asha!/);
  assert.match(refreshed, /<strong>2<\/strong>/);
  assert.doesNotMatch(refreshed, /Name saved/);

  await submit("/sessions", cookie, "  ");
  const invalid = await page(cookie);
  assert.match(invalid, /role="alert">Enter a name/);
  assert.match(invalid, /Hello, Asha!/);
  assert.doesNotMatch(await page(cookie), /Enter a name/);

  const fresh = (await submit("/sessions/reset", cookie, "")).split(";")[0];
  assert.notEqual(fresh, cookie);
  assert.match(await page(cookie), /Hello, Guest!/);
  const reset = await page(fresh);
  assert.match(reset, /Started a new session/);
  assert.match(reset, /Hello, Guest!/);
  assert.match(reset, /<strong>1<\/strong>/);
});
