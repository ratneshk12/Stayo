const mongoose = require("mongoose");
const initData = require("./data.js");
const Listing = require("../models/listing.js");

const mongoURI = require("../config/database");

async function initDB() {
  try {
    await mongoose.connect(mongoURI);
    await Listing.deleteMany({});
    await Listing.insertMany(initData.data);
    console.log("Seeded count:", initData.data.length);
  } catch (err) {
    console.error(err);
  } finally {
    await mongoose.connection.close();
  }
}

initDB();
