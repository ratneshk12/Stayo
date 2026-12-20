const express = require("express");
const router = express.Router();

const users = [
  { id: "1", name: "Anaya" },
  { id: "2", name: "Kabir" },
];

router.get("/", (req, res) => {
  res.json(users);
});

router.get("/:id", (req, res) => {
  const user = users.find((user) => user.id === req.params.id);
  if (!user) return res.status(404).json({ error: "User not found." });
  res.json(user);
});

module.exports = router;
