const express = require('express');
const router = express.Router();
const gameController = require('../controllers/gameController');
const authMiddleware = require('../middleware/authMiddleware');

const membersOnly = (req, res, next) => {
  if (req.user?.role !== 'user') return res.status(403).json({ message: 'Chỉ thành viên CLB mới lưu được thành tích' });
  next();
};

router.get('/leaderboard', gameController.leaderboard);
router.get('/me', authMiddleware, membersOnly, gameController.me);
router.post('/bot-result', authMiddleware, membersOnly, gameController.botResult);

module.exports = router;
