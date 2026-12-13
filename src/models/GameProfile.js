const mongoose = require('mongoose');
const shop = require('../game/shopCatalog');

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
    // Wins per bot level (5 levels). Bot wins add a little rating, capped per day.
    botWins: { type: [Number], default: [0, 0, 0, 0, 0] },
    botPointsDay: { type: String, default: '' },
    botPointsToday: { type: Number, default: 0 },
    lastBotAt: { type: Date },
    // Coins won in matches, spent in the shop (src/game/shopCatalog.js) and on Revive.
    coins: { type: Number, default: 300, min: 0 },
    coinsDay: { type: String, default: '' },
    botCoinsToday: { type: Number, default: 0 },
    onlineCoinsToday: { type: Number, default: 0 },
    owned: { type: [String], default: [] },
    equipped: {
      racket: { type: String, default: 'basic-racket' },
      shoes: { type: String, default: 'basic-shoes' },
      shirt: { type: String, default: 'basic-shirt' },
      shirtAlt: { type: String, default: 'starter-shirt-navy' },
      shorts: { type: String, default: 'basic-shorts' },
    },
    // Optional in-game name for members (guests already pick their own name).
    nickname: { type: String, trim: true, maxlength: 20 },
    botLosses: { type: Number, default: 0 },
    maxSmash: { type: Number, default: 0 },
    longestRally: { type: Number, default: 0 },
    lastPlayedAt: { type: Date },
  },
  { timestamps: true }
);

GameProfileSchema.index({ rating: -1 });

// Find or create without racing: the game page opens its socket and calls /game/me at the same time.
// Every brand-new player receives 2 random contrasting starter shirts so players rarely clash colors!
GameProfileSchema.statics.ensure = async function ensure(memberId, kind = 'Member') {
  try {
    const { shirt, shirtAlt } = shop.randomStarterShirts();
    return await this.findOneAndUpdate(
      { member: memberId },
      {
        $setOnInsert: {
          member: memberId,
          kind,
          owned: [shirt, shirtAlt],
          equipped: {
            racket: shop.STARTER.racket,
            shoes: shop.STARTER.shoes,
            shirt,
            shirtAlt,
            shorts: shop.STARTER.shorts,
          },
        },
      },
      { upsert: true, new: true }
    );
  } catch (err) {
    if (err.code === 11000) return this.findOne({ member: memberId });
    throw err;
  }
};

// Bot ladder went from 4 to 5 levels with a new easiest level 1: shift old win counts up one.
// Today's coin counters (Vietnam time), reset on a new day. Returns the profile.
GameProfileSchema.methods.coinDay = function coinDay() {
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
  if (this.coinsDay !== day) {
    this.coinsDay = day;
    this.botCoinsToday = 0;
    this.onlineCoinsToday = 0;
  }
  return this;
};

GameProfileSchema.statics.migrateBotLevels = function migrateBotLevels() {
  return this.updateMany({ 'botWins.4': { $exists: false } }, [{ $set: { botWins: { $concatArrays: [[0], { $slice: [{ $ifNull: ['$botWins', []] }, 4] }] } } }]);
};

module.exports = mongoose.model('GameProfile', GameProfileSchema);
