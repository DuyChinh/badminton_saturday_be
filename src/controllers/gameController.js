const GameProfile = require('../models/GameProfile');
const GameMatch = require('../models/GameMatch');
const GameGuest = require('../models/GameGuest');
const Member = require('../models/Member');
const { signGuestToken, verifyGuestToken, nameKey } = require('../game/identity');

const toInt = (v, lo, hi) => {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
};

const ensureProfile = (player) => GameProfile.ensure(player.id, player.kind);

// Guest sign-ups per IP, to keep the collection from being flooded.
const signups = new Map();
const SIGNUP_LIMIT = 20;
const SIGNUP_WINDOW_MS = 60 * 60 * 1000;

// Fastest smash the model can produce (perfect jump smash, full stamina), in displayed km/h.
const MAX_SMASH_KMH = 360;

const gameController = {
  // GET /api/game/leaderboard
  leaderboard: async (req, res) => {
    try {
      const rows = await GameProfile.find({ $or: [{ wins: { $gt: 0 } }, { losses: { $gt: 0 } }] })
        .sort({ rating: -1, wins: -1 })
        .limit(50)
        .populate('member', 'name avatarUrl');
      const data = rows
        .filter((r) => r.member)
        .map((r) => ({
          memberId: r.member._id,
          guest: r.kind === 'GameGuest',
          name: r.member.name,
          avatarUrl: r.member.avatarUrl,
          rating: r.rating,
          peakRating: r.peakRating,
          wins: r.wins,
          losses: r.losses,
          streak: r.streak,
          bestStreak: r.bestStreak,
          maxSmash: r.maxSmash,
          botLevel: r.botLevel,
        }));
      const smashKing = await GameProfile.findOne({ maxSmash: { $gt: 0 } }).sort({ maxSmash: -1 }).populate('member', 'name avatarUrl');
      res.json({
        success: true,
        data,
        records: smashKing?.member ? { smash: { name: smashKing.member.name, avatarUrl: smashKing.member.avatarUrl, kmh: smashKing.maxSmash } } : {},
      });
    } catch (error) {
      console.error('Leaderboard error:', error);
      res.status(500).json({ message: 'Lỗi server' });
    }
  },

  // POST /api/game/guest  { name }  (+ X-Game-Guest to rename an existing guest)
  // Gives a visitor a game-only identity so their results are stored like a member's.
  guest: async (req, res) => {
    try {
      const name = String(req.body?.name || '')
        .replace(/[\u0000-\u001f<>]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (name.length < 2 || name.length > 20) return res.status(400).json({ message: 'Tên cần từ 2 đến 20 ký tự' });
      const key = nameKey(name);
      if (/\bbot$/.test(key)) return res.status(400).json({ message: 'Tên không được kết thúc bằng chữ "bot" (dành cho máy)' });

      // A guest must not pass as a club member.
      const members = await Member.find().select('name').lean();
      if (members.some((m) => nameKey(m.name) === key)) {
        return res.status(409).json({ code: 'NAME_IS_MEMBER', message: 'Tên này trùng một thành viên CLB. Hãy đăng nhập nếu đó là bạn, hoặc chọn tên khác.' });
      }

      let existing = null;
      const old = req.headers['x-game-guest'];
      if (old) {
        try {
          existing = await GameGuest.findById(verifyGuestToken(String(old)));
        } catch {
          /* stale token: register a new guest */
        }
      }
      if (!existing) {
        const ip = req.ip || 'x';
        const now = Date.now();
        const hits = (signups.get(ip) || []).filter((t) => now - t < SIGNUP_WINDOW_MS);
        if (hits.length >= SIGNUP_LIMIT) return res.status(429).json({ message: 'Thử lại sau ít phút nhé' });
        hits.push(now);
        signups.set(ip, hits);
      }

      const guest = existing || new GameGuest();
      guest.name = name;
      guest.lastSeenAt = new Date();
      await guest.save();
      await GameProfile.ensure(guest._id, 'GameGuest');
      res.json({ success: true, token: signGuestToken(guest), guest: { id: String(guest._id), name: guest.name } });
    } catch (error) {
      console.error('Guest error:', error);
      res.status(500).json({ message: 'Lỗi server' });
    }
  },

  // GET /api/game/me
  me: async (req, res) => {
    try {
      const prof = await ensureProfile(req.player);
      const rank = (await GameProfile.countDocuments({ rating: { $gt: prof.rating }, $or: [{ wins: { $gt: 0 } }, { losses: { $gt: 0 } }] })) + 1;
      const recent = await GameMatch.find({ 'players.member': req.player.id }).sort({ createdAt: -1 }).limit(10).lean();
      res.json({ success: true, profile: prof, rank: prof.wins + prof.losses > 0 ? rank : null, recent });
    } catch (error) {
      console.error('Game profile error:', error);
      res.status(500).json({ message: 'Lỗi server' });
    }
  },

  // POST /api/game/bot-result
  // Bot results never touch the online rating: they only unlock the next bot and feed personal records.
  botResult: async (req, res) => {
    try {
      const level = toInt(req.body.level, 1, 4);
      const won = !!req.body.won;
      const points = Array.isArray(req.body.points) ? req.body.points.slice(0, 2).map((v) => toInt(v, 0, 30)) : [0, 0];
      const games = Array.isArray(req.body.games) ? req.body.games.slice(0, 3).map((g) => (Array.isArray(g) ? g.slice(0, 2).map((v) => toInt(v, 0, 30)) : [0, 0])) : [points];
      const s = req.body.stats || {};
      const stats = {
        smashes: toInt(s.smashes, 0, 999),
        maxSmash: toInt(s.maxSmash, 0, MAX_SMASH_KMH),
        winners: toInt(s.winners, 0, 999),
        errors: toInt(s.errors, 0, 999),
      };
      const longestRally = toInt(req.body.longestRally, 0, 999);
      // The bot's display name for match history (a joke name, or a club member's name + " bot").
      const rawName = typeof req.body.botName === 'string' ? req.body.botName.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 60) : '';
      const botName = rawName || `Bot cấp ${level}`;

      const prof = await ensureProfile(req.player);
      if (level > prof.botLevel) return res.status(400).json({ message: 'Cấp độ này chưa được mở khoá' });
      let unlocked = null;
      if (won) {
        const wins = [...prof.botWins];
        wins[level - 1] = (wins[level - 1] || 0) + 1;
        prof.botWins = wins;
        if (level === prof.botLevel && level < 4) {
          prof.botLevel = level + 1;
          unlocked = level + 1;
        }
      } else {
        prof.botLosses++;
      }
      prof.maxSmash = Math.max(prof.maxSmash, stats.maxSmash);
      prof.longestRally = Math.max(prof.longestRally, longestRally);
      prof.lastPlayedAt = new Date();
      await prof.save();

      await GameMatch.create({
        mode: 'bot',
        format: ['quick', 'standard', 'bo3'].includes(req.body.format) ? req.body.format : 'quick',
        players: [
          { member: req.player.id, guest: req.player.kind === 'GameGuest', smashes: stats.smashes, maxSmash: stats.maxSmash, winners: stats.winners, faults: stats.errors },
          { bot: level, name: botName },
        ],
        games,
        winner: won ? 0 : 1,
        longestRally,
      });

      res.json({ success: true, profile: prof, unlocked });
    } catch (error) {
      console.error('Bot result error:', error);
      res.status(500).json({ message: 'Lỗi server' });
    }
  },
};

module.exports = gameController;
