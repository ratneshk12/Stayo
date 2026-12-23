const mongoose = require("mongoose");
const localDatabase = require("../config/database");

async function main() {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URL || localDatabase;
  if (process.env.NODE_ENV === "production" || process.env.VERCEL || uri !== localDatabase) {
    throw new Error("The demo host inbox requires the local development database.");
  }
  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid server port.");

  const { issueCode } = require("../utils/demoHost");
  await mongoose.connect(localDatabase, { directConnection: true, serverSelectionTimeoutMS: 5000 });
  const code = await issueCode();
  console.log("Open this private link in another browser or a private window. It works once for 5 minutes.");
  console.log(`http://127.0.0.1:${port}/messages/host/${code}`);
}

main().catch(error => {
  console.error("Could not create the host link.", error.message);
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
