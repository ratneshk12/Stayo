const mongoose = require("mongoose");
const { createHmac, randomInt, randomUUID } = require("node:crypto");
const secret = require("../config/cookieSecret");

const Code = mongoose.model("SignInCode", new mongoose.Schema({
  _id: String,
  email: String,
  digest: String,
  remaining: Number,
  expiresAt: { type: Date, expires: 0 },
}));

function digest(id, code) {
  return createHmac("sha256", secret).update(id + ":" + code).digest("hex");
}

async function issue(session, email, send) {
  const id = randomUUID();
  const code = String(randomInt(1000000)).padStart(6, "0");
  if (session.codeId) await Code.deleteOne({ _id: session.codeId });
  await Code.create({
    _id: id, email, digest: digest(id, code), remaining: 5,
    expiresAt: Date.now() + 300000,
  });
  try {
    await send(email, code);
    session.codeId = id;
  } catch (error) {
    await Code.deleteOne({ _id: id });
    throw error;
  }
}

async function consume(session, code) {
  if (!session.codeId || typeof code !== "string" || !/^\d{6}$/.test(code)) return null;
  const filter = { _id: session.codeId, expiresAt: { $gt: new Date() }, remaining: { $gt: 0 } };
  const hash = digest(session.codeId, code);
  // Atomic deletion allows only one successful submission across concurrent requests.
  const match = await Code.findOneAndDelete({ ...filter, digest: hash });
  if (!match) {
    await Code.updateOne({ ...filter, digest: { $ne: hash } }, { $inc: { remaining: -1 } });
    return null;
  }
  delete session.codeId;
  return match.email;
}

module.exports = { issue, consume };
