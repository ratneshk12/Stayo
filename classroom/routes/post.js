const express = require("express");
const router = express.Router();

const posts = [
  { id: "1", userId: "1", title: "A weekend in Shimla" },
  { id: "2", userId: "2", title: "Exploring Jaipur" },
];

router.get("/", (req, res) => {
  res.json(posts);
});

router.get("/:id", (req, res) => {
  const post = posts.find((post) => post.id === req.params.id);
  if (!post) return res.status(404).json({ error: "Post not found." });
  res.json(post);
});

module.exports = router;
