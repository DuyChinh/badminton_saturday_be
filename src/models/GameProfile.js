const mongoose = require('mongoose');

// One per member: online rating plus bot-ladder progress for the badminton mini game.
const GameProfileSchema = new mongoose.Schema(
  {
    member: { type: mongoose.Schema.Types.ObjectId, ref: 'Member', required: true, unique: true },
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
GameProfileSchema.statics.ensure = async function ensure(memberId) {
  try {
    return await this.findOneAndUpdate({ member: memberId }, { $setOnInsert: { member: memberId } }, { upsert: true, new: true });
  } catch (err) {
    if (err.code === 11000) return this.findOne({ member: memberId });
    throw err;
  }
};

module.exports = mongoose.model('GameProfile', GameProfileSchema);
