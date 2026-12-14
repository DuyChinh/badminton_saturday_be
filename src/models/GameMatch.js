const mongoose = require('mongoose');

const SideSchema = new mongoose.Schema(
  {
    member: { type: mongoose.Schema.Types.ObjectId },
    guest: { type: Boolean, default: false },
    team: { type: Number, default: null },
    name: String,
    avatarUrl: String,
    bot: { type: Number, default: null },
    ratingBefore: Number,
    ratingDelta: { type: Number, default: 0 },
    smashes: { type: Number, default: 0 },
    maxSmash: { type: Number, default: 0 },
    winners: { type: Number, default: 0 },
    faults: { type: Number, default: 0 },
  },
  { _id: false }
);

const GameMatchSchema = new mongoose.Schema(
  {
    mode: { type: String, enum: ['pvp', 'bot'], required: true },
    matchType: { type: String, enum: ['singles', 'doubles'], default: 'singles' },
    format: { type: String, default: 'quick' },
    players: { type: [SideSchema], default: [] },
    games: { type: [[Number]], default: [] },
    winner: { type: Number, default: null },
    endedBy: { type: String, enum: ['score', 'forfeit'], default: 'score' },
    longestRally: { type: Number, default: 0 },
  },
  { timestamps: true }
);

GameMatchSchema.index({ 'players.member': 1, createdAt: -1 });

module.exports = mongoose.model('GameMatch', GameMatchSchema);
