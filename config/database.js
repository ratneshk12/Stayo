const fs = require("node:fs");
const path = require("node:path");

const envFile = path.join(__dirname, "..", ".env");
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const dbName = process.env.STAYO_DB_NAME || "stayo";
module.exports = `mongodb://127.0.0.1:27017/${dbName}`;
