const mongoose = require('mongoose');
const { nameKey } = require('../game/identity');

// A visitor who plays the badminton game with just a display name (no club account).
// Normalized `nameKey` is unique so typing the same name from any device/browser reuses the same profile.
const GameGuestSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 24 },
    nameKey: { type: String, required: true, unique: true, trim: true },
    lastSeenAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

GameGuestSchema.pre('validate', function syncNameKey() {
  if (this.name) this.nameKey = nameKey(this.name);
});

module.exports = mongoose.model('GameGuest', GameGuestSchema);
