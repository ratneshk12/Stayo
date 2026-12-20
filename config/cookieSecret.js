const fs = require("node:fs");
const path = require("node:path");
const { randomBytes } = require("node:crypto");

function getCookieSecret() {
  if (process.env.COOKIE_SECRET) return process.env.COOKIE_SECRET;
  if (process.env.NODE_ENV === "production") {
    throw new Error("Set COOKIE_SECRET before starting in production.");
  }

  // Keep local cookies valid across restarts without committing a secret.
  const file = path.join(__dirname, "..", ".cookie-secret");
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, randomBytes(32).toString("hex"), { flag: "wx", mode: 0o600 });
  }
  const secret = fs.readFileSync(file, "utf8").trim();
  if (!secret) throw new Error("Local cookie secret is empty.");
  return secret;
}

module.exports = getCookieSecret();
