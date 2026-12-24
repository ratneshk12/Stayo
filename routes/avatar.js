const express = require("express");
const sharp = require("sharp");
const { randomUUID } = require("node:crypto");
const { requireLogin } = require("../middleware/auth");
const { redirectWithFlash } = require("../utils/notices");
const User = require("../models/user");

const router = express.Router();
const maxBytes = 5 * 1024 * 1024;
const upload = express.raw({ type: "multipart/form-data", limit: maxBytes + 65536, inflate: false });

router.get("/image/:version", async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  if (!req.user || req.params.version !== req.user.avatarVersion) return res.sendStatus(404);
  const user = await User.findOne({ _id: req.user._id, avatarVersion: req.params.version }).select("avatar");
  if (!user?.avatar) return res.sendStatus(404);
  res.set("X-Content-Type-Options", "nosniff").type("image/webp").send(Buffer.from(user.avatar));
});

router.use(requireLogin);
router.get("/", (req, res) => res.render("users/photo"));

router.post("/", upload, async (req, res) => {
  let avatar;
  try {
    if (!Buffer.isBuffer(req.body)) throw new Error();
    const body = await new Response(req.body, { headers: { "content-type": req.get("content-type") } }).formData();
    const files = body.getAll("photo");
    if (files.length !== 1 || !files[0].size || files[0].size > maxBytes) throw new Error();
    const input = sharp(Buffer.from(await files[0].arrayBuffer()), { limitInputPixels: 40000000 });
    if (!["jpeg", "png", "webp"].includes((await input.metadata()).format)) throw new Error();
    avatar = await input.rotate().resize(192, 192, { fit: "cover" }).webp({ quality: 85 }).toBuffer();
  } catch {
    return redirectWithFlash(req, res, "/account/photo", "error", "Choose one valid JPG, PNG or WebP photo up to 5 MB.");
  }
  await User.updateOne({ _id: req.user._id }, { $set: { avatar, avatarVersion: randomUUID() } });
  return redirectWithFlash(req, res, "/account/photo", "success", "Your profile photo was updated.");
});

router.post("/remove", async (req, res) => {
  await User.updateOne({ _id: req.user._id }, { $unset: { avatar: 1, avatarVersion: 1 } });
  return redirectWithFlash(req, res, "/account/photo", "success", "Your uploaded photo was removed.");
});

module.exports = router;
