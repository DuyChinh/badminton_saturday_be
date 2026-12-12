const mongoose = require('mongoose');

// One per player (club member or guest): online rating plus bot-ladder progress for the badminton game.
const GameProfileSchema = new mongoose.Schema(
  {
    // Points at a Member or a GameGuest depending on `kind` (older documents have no kind = Member).
    member: { type: mongoose.Schema.Types.ObjectId, refPath: 'kind', required: true, unique: true },
    kind: { type: String, enum: ['Member', 'GameGuest'], default: 'Member' },
    rating: { type: Number, default: 1000 },
    peakRating: { type: Number, default: 1000 },
    wins: { type: Number, default: 0 },
    losses: { type: Number, default: 0 },
    streak: { type: Number, default: 0 },
    bestStreak: { type: Number, default: 0 },
    botLevel: { type: Number, default: 1 },
    botWins: { type: [Number], default: [0, 0, 0, 0] },
    botLosses: { type: Number, default: 0 },
    maxSmash: { type: Number, default: 0 },
    longestRally: { type: Number, default: 0 },
    lastPlayedAt: { type: Date },
  },
  { timestamps: true }
);

GameProfileSchema.index({ rating: -1 });

// Find or create without racing: the game page opens its socket and calls /game/me at the same time.
GameProfileSchema.statics.ensure = async function ensure(memberId, kind = 'Member') {
  try {
    return await this.findOneAndUpdate({ member: memberId }, { $setOnInsert: { member: memberId, kind } }, { upsert: true, new: true });
  } catch (err) {
    if (err.code === 11000) return this.findOne({ member: memberId });
    throw err;
  }
};

module.exports = mongoose.model('GameProfile', GameProfileSchema);
