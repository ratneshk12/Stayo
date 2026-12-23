const mongoose = require("mongoose");
const { Schema } = mongoose;

const threadSchema = new Schema({
  listing: { type: Schema.Types.ObjectId, ref: "Listing", required: true },
  title: { type: String, required: true },
  hostKey: { type: String, required: true },
  guestKey: { type: String, required: true },
  guestName: { type: String, default: "Guest", maxlength: 50 },
});
threadSchema.index({ listing: 1, guestKey: 1, hostKey: 1 }, { unique: true });
threadSchema.index({ hostKey: 1 });
threadSchema.index({ guestKey: 1 });

const messageSchema = new Schema({
  thread: { type: Schema.Types.ObjectId, ref: "ChatThread", required: true },
  recipient: { type: String, required: true },
  text: { type: String, required: true, trim: true, maxlength: 2000 },
  createdAt: { type: Date, default: Date.now },
  readAt: { type: Date, default: null },
});
messageSchema.index({ thread: 1, _id: -1 });
messageSchema.index({ recipient: 1, readAt: 1, thread: 1 });

module.exports = {
  Thread: mongoose.model("ChatThread", threadSchema),
  Message: mongoose.model("ChatMessage", messageSchema),
};
