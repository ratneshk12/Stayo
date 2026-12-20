const mongoose = require("mongoose");
const { MongoStore } = require("connect-mongo");
const cookieSecret = require("./cookieSecret");

// Use the app's MongoDB connection, including when tests connect after importing app.js.
const connection = mongoose.connection;
const clientPromise = new Promise((resolve) => {
  const useClient = () => resolve(connection.getClient());
  if (connection.readyState === 1) useClient();
  else connection.once("connected", useClient);
});

module.exports = {
  name: "stayo.sid",
  secret: process.env.SESSION_SECRET || cookieSecret,
  store: MongoStore.create({ clientPromise }),
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: "auto",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  },
};
