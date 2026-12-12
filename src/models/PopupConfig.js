const mongoose = require('mongoose');

// Single-document config for the site-wide opening popup
const popupConfigSchema = new mongoose.Schema({
  // Which popup the opening slot shows: the game launch announcement or the season wrap-up
  kind: {
    type: String,
    enum: ['game-launch', 'season-result'],
    default: 'game-launch'
  },
  isActive: {
    type: Boolean,
    default: true
  },
  // Optional window; null means open-ended on that side
  startAt: {
    type: Date,
    default: null
  },
  endAt: {
    type: Date,
    default: null
  },
  // Post the popup's "Xem chi tiết" link jumps to (/news?post=<id>); empty = just /news
  postId: {
    type: String,
    default: ''
  }
}, {
  timestamps: true
});

module.exports = mongoose.model('PopupConfig', popupConfigSchema);
