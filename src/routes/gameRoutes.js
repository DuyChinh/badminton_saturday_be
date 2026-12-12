const express = require('express');
const router = express.Router();
const gameController = require('../controllers/gameController');
const { verifyGuestToken, verifyMemberToken } = require('../game/identity');

// Who is playing: a club member (normal login token) or a guest (X-Game-Guest header).
// Admin tokens are ignored, so an admin can still play as a guest. Failures answer 403, not 401,
// because the site logs the user out on any 401.
const player = (req, res, next) => {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    try {
      req.player = { id: verifyMemberToken(auth.slice(7)), kind: 'Member' };
      return next();
    } catch {
      /* not a member token: try the guest one */
    }
  }
  const g = req.headers['x-game-guest'];
  if (g) {
    try {
      req.player = { id: verifyGuestToken(String(g)), kind: 'GameGuest' };
      return next();
    } catch {
      return res.status(403).json({ code: 'GUEST_INVALID', message: 'Hồ sơ khách không hợp lệ, hãy đặt tên lại' });
    }
  }
  return res.status(403).json({ code: 'NO_PLAYER', message: 'Hãy đăng nhập hoặc đặt tên để chơi' });
};

// Same, but never refuses: anyone (or an admin token) passes, with req.player only if known.
const maybePlayer = (req, res, next) => {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    try {
      req.player = { id: verifyMemberToken(auth.slice(7)), kind: 'Member' };
      return next();
    } catch {
      /* fall through */
    }
  }
  const g = req.headers['x-game-guest'];
  if (g) {
    try {
      req.player = { id: verifyGuestToken(String(g)), kind: 'GameGuest' };
    } catch {
      /* ignore */
    }
  }
  return next();
};

router.get('/leaderboard', gameController.leaderboard);
router.get('/shop', maybePlayer, gameController.shop);
router.post('/shop/buy', player, gameController.buy);
router.post('/shop/equip', player, gameController.equip);
router.post('/revive', player, gameController.revive);
router.post('/guest', gameController.guest);
router.get('/me', player, gameController.me);
router.post('/nickname', player, gameController.nickname);
router.post('/bot-result', player, gameController.botResult);

module.exports = router;
