const mongoose = require("mongoose");
const { randomBytes } = require("node:crypto");
const passportLocalMongoose = require("passport-local-mongoose").default;

const userSchema = new mongoose.Schema({
  firstName: { type: String, trim: true, maxlength: 60 },
  lastName: { type: String, trim: true, maxlength: 60 },
  privacyAcceptedAt: { type: Date, select: false },
  googleId: { type: String, unique: true, sparse: true, select: false },
  googleName: { type: String, trim: true },
  googlePhoto: String,
  avatar: { type: Buffer, select: false },
  avatarVersion: String,
  emailVerified: { type: Boolean, default: false },
  sessionVersion: { type: Number, default: 0 },
  resetDigest: { type: String, select: false, index: { sparse: true } },
  resetExpiresAt: { type: Date, select: false },
  phone: { type: String, unique: true, sparse: true, match: /^\+[1-9]\d{6,14}$/ },
  username: {
    default: () => "guest_" + randomBytes(6).toString("hex"),
    type: String, required: true, trim: true, lowercase: true, unique: true,
    match: [/^[a-z0-9_-]{3,30}$/, "Use 3–30 letters, numbers, underscores or hyphens for your username."],
  },
  email: {
    type: String, required: true, trim: true, lowercase: true, unique: true,
    maxlength: [254, "Use an email address of at most 254 characters."],
    match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a valid email address."],
  },
}, {
  timestamps: true,
  toJSON: { transform: (_doc, value) => {
    delete value.hash;
    delete value.salt;
    delete value.resetDigest;
    delete value.resetExpiresAt;
    return value;
  } },
});

function validatePassword(password) {
  if (typeof password !== "string" || password.length > 128 ||
      !password.trim() || Array.from(password).length < 15) {
    throw new mongoose.Error.ValidatorError({ path: "password", message: "Use a password of 15 to 128 characters." });
  }
}
userSchema.statics.validatePassword = validatePassword;

// The plugin generates a fresh random salt for each password. MongoDB stores
// the salt and derived hash. Neither field is selected on normal user queries.
userSchema.plugin(passportLocalMongoose, {
  usernameLowerCase: true,
  usernameField: "email",
  usernameQueryFields: ["phone"],
  digestAlgorithm: "sha256",
  iterations: 600000,
  keylen: 32,
  saltlen: 32,
  passwordValidator: validatePassword,
});

module.exports = mongoose.model("User", userSchema);
