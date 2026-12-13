const mongoose = require('mongoose');

const MemberSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true
  },
  memberCode: {
    type: String,
    required: true,
    unique: true,
    uppercase: true,
    trim: true
  },
  amountDue: {
    type: Number,
    default: 0,
    min: 0
  },
  paymentStatus: {
    type: String,
    enum: ['unpaid', 'paid'],
    default: 'paid'
  },
  weekLabel: {
    type: String,
    default: ''
  },
  note: {
    type: String,
    default: ''
  },
  username: {
    type: String,
    unique: true,
    sparse: true,
    trim: true,
    lowercase: true
  },
  password: {
    type: String
  },
  isFirstLogin: {
    type: Boolean,
    default: true
  },
  avatarUrl: {
    type: String,
    default: ''
  },
  avatarPublicId: {
    type: String,
    default: ''
  },
  spinCount: {
    type: Number,
    default: 0
  },
  customSpinsPerWeek: {
    type: Number,
    default: null
  },
  lastSpinDate: {
    type: Date
  },
  luckySpinLockUntil: {
    type: Date,
    default: null
  },
  luckyDraw: {
    type: {
      originalAmountDue: { type: Number, default: null },
      totalDiscount: { type: Number, default: 0 },
      discountedTo: { type: Number, default: null },
      lastPrizeId: { type: String, default: null },
      lastDiscount: { type: Number, default: 0 },
      historyIds: { type: [mongoose.Schema.Types.ObjectId], default: [] },
      gameType: { type: String, default: null },
      cancelled: { type: Boolean, default: false },
      weekKey: { type: String, default: '' }
    },
    default: null
  }
}, {
  timestamps: true,
  toJSON: {
    transform: (_doc, ret) => {
      delete ret.password;
      return ret;
    }
  }
});

module.exports = mongoose.model('Member', MemberSchema);
