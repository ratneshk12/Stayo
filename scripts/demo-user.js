const { randomBytes } = require("node:crypto");
const mongoose = require("mongoose");
const localDatabase = require("../config/database");

async function main() {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URL || localDatabase;
  if (process.env.NODE_ENV === "production" || process.env.VERCEL || uri !== localDatabase) {
    throw new Error("Demo accounts are available only in the local development database.");
  }

  const User = require("../models/user");
  await mongoose.connect(localDatabase, { directConnection: true, serverSelectionTimeoutMS: 5000 });
  const username = "demo_" + randomBytes(6).toString("hex");
  const password = randomBytes(18).toString("base64url");
  await User.register({ username, email: username + "@example.test" }, password);

  console.log("Created a local demo user. Keep these credentials private.");
  console.log("Email:", username + "@example.test");
  console.log("Password:", password);
}

main().catch(error => {
  console.error("Could not create a demo user.", error.message);
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
