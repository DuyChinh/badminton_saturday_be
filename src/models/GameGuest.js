const mongoose = require('mongoose');

// A visitor who plays the badminton game with just a display name (no club account).
const GameGuestSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 24 },
    lastSeenAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

module.exports = mongoose.model('GameGuest', GameGuestSchema);
