const jwt = require('jsonwebtoken');
const config = require('../config');

// Guest tokens use their own secret, so the general auth middleware (members, admins,
// payments, ...) rejects them: a guest can only ever reach the game.
const guestSecret = () => `${config.JWT_SECRET}:game-guest`;

const signGuestToken = (guest) => jwt.sign({ id: String(guest._id), role: 'guest' }, guestSecret(), { expiresIn: '365d' });

const verifyGuestToken = (token) => {
  const d = jwt.verify(token, guestSecret());
  if (d.role !== 'guest') throw new Error('not a guest token');
  return String(d.id);
};

const verifyMemberToken = (token) => {
  const d = jwt.verify(token, config.JWT_SECRET);
  if (d.role !== 'user') throw new Error('not a member token');
  return String(d.id);
};

// Lower-case and strip diacritics, so "Đoàn Duy Chinh" and "doan duy chinh" collide.
const nameKey = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

module.exports = { signGuestToken, verifyGuestToken, verifyMemberToken, nameKey };
