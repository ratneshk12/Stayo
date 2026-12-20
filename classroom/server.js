const express = require("express");
const path = require("node:path");
const userRoutes = require("./routes/user");
const postRoutes = require("./routes/post");
const cookieRoutes = require("./routes/cookie");
const sessionRoutes = require("./routes/session");

const app = express();
app.set("views", path.join(__dirname, "views"));
app.set("view engine", "ejs");
app.use("/images", express.static(path.join(__dirname, "../public/images")));

app.get("/", (req, res) => {
  res.send(`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8">
        <title>Express Classroom · stayo</title>
        <link rel="icon" href="/images/stayo.svg" type="image/svg+xml">
      </head>
      <body>
        <h1><img src="/images/stayo.svg" alt="" width="30" height="30">
          <span style="font: 500 24px system-ui, sans-serif; letter-spacing: -0.035em; color: #bc1749">stayo</span> · Express Classroom</h1>
        <a href="/users">Users</a> | <a href="/posts">Posts</a> | <a href="/cookies">Test a signed cookie</a>
        | <a href="/sessions">Sessions and flash messages</a>
      </body>
    </html>`);
});

app.use("/users", userRoutes);
app.use("/posts", postRoutes);
app.use("/cookies", cookieRoutes);
app.use("/sessions", sessionRoutes);

if (require.main === module) {
  app.listen(8080, "127.0.0.1", () => {
    console.log("Classroom is running at http://127.0.0.1:8080");
  });
}

module.exports = app;
