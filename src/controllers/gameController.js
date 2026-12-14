const GameProfile = require('../models/GameProfile');
const GameMatch = require('../models/GameMatch');
const GameGuest = require('../models/GameGuest');
const Member = require('../models/Member');
const { signGuestToken, verifyGuestToken, nameKey } = require('../game/identity');
const shop = require('../game/shopCatalog');

const toInt = (v, lo, hi) => {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
};

const ensureProfile = (player) => GameProfile.ensure(player.id, player.kind);

const cleanName = (v) =>
  String(v || '')
    .replace(/[\u0000-\u001f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

// A chosen name (guest name or member nickname) must not pass as another club member or take
// someone's nickname. selfId: the member choosing it, who may of course use their own name.
// Starter kit + the player's 2 assigned starter shirts are always owned.
const ownedOf = (prof) => {
  const eq = shop.equippedOf(prof);
  return [...new Set([shop.STARTER.racket, shop.STARTER.shoes, shop.STARTER.shorts, eq.shirt, eq.shirtAlt, ...((prof && prof.owned) || [])])];
};
const tooFastForCoins = (prof) => prof.lastBotAt && Date.now() - prof.lastBotAt.getTime() < MIN_BOT_MATCH_MS;

async function nameTakenBy(name, selfId = null) {
  const key = nameKey(name);
  const members = await Member.find().select('name').lean();
  if (members.some((m) => String(m._id) !== String(selfId) && nameKey(m.name) === key)) return 'member';
  const nicks = await GameProfile.find({ nickname: { $exists: true, $ne: '' } }).select('member nickname').lean();
  if (nicks.some((p) => String(p.member) !== String(selfId) && nameKey(p.nickname) === key)) return 'nickname';
  return null;
}

// Rating for beating each bot level (keep in step with BOT_LEVELS[].points in the frontend's ai.js).
const BOT_POINTS = [2, 4, 7, 11, 16];
const BOT_DAILY_CAP = 60;
const MIN_BOT_MATCH_MS = 40 * 1000;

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
          name: r.nickname || r.member.name,
          realName: r.nickname ? r.member.name : undefined,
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
        records: smashKing?.member ? { smash: { name: smashKing.nickname || smashKing.member.name, avatarUrl: smashKing.member.avatarUrl, kmh: smashKing.maxSmash } } : {},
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
      const name = cleanName(req.body?.name);
      if (name.length < 2 || name.length > 20) return res.status(400).json({ message: 'Tên cần từ 2 đến 20 ký tự' });
      const key = nameKey(name);
      if (/\bbot$/.test(key)) return res.status(400).json({ message: 'Tên không được kết thúc bằng chữ "bot" (dành cho máy)' });

      // A guest must not pass as a club member.
      const taken = await nameTakenBy(name);
      if (taken) {
        return res.status(409).json({ code: 'NAME_IS_MEMBER', message: 'Tên này trùng một thành viên CLB. Hãy đăng nhập nếu đó là bạn, hoặc chọn tên khác.' });
      }

      let existing = null;
      const old = req.headers['x-game-guest'];
      if (old) {
        try {
          existing = await GameGuest.findById(verifyGuestToken(String(old)));
        } catch {
          /* stale token: register or resume by name */
        }
      }

      // Case- and accent-insensitive lookup: entering the same guest name from any device/browser
      // always maps to the single existing GameGuest record instead of creating duplicates.
      let matched = await GameGuest.findOne({ nameKey: key });
      if (!matched) {
        // Fallback for any legacy document created before `nameKey` was backfilled.
        const legacy = await GameGuest.find({ nameKey: { $exists: false } }).select('name');
        const hit = legacy.find((g) => nameKey(g.name) === key);
        if (hit) {
          hit.nameKey = key;
          matched = hit;
        }
      }

      let guest = null;
      let resumed = false;
      if (matched) {
        guest = matched;
        // Preserve canonical casing when another device resumes this guest; allow same guest to update casing.
        if (existing && String(existing._id) === String(matched._id)) {
          guest.name = name;
        }
        guest.nameKey = key;
        guest.lastSeenAt = new Date();
        await guest.save();
        resumed = !existing || String(existing._id) !== String(matched._id);
      } else {
        if (!existing) {
          const ip = req.ip || 'x';
          const now = Date.now();
          if (signups.size > 500) {
            for (const [k, ts] of signups) {
              const fresh = ts.filter((t) => now - t < SIGNUP_WINDOW_MS);
              if (fresh.length) signups.set(k, fresh);
              else signups.delete(k);
            }
          }
          const hits = (signups.get(ip) || []).filter((t) => now - t < SIGNUP_WINDOW_MS);
          if (hits.length >= SIGNUP_LIMIT) return res.status(429).json({ message: 'Thử lại sau ít phút nhé' });
          hits.push(now);
          signups.set(ip, hits);
        }

        guest = existing || new GameGuest();
        guest.name = name;
        guest.nameKey = key;
        guest.lastSeenAt = new Date();
        try {
          await guest.save();
        } catch (saveErr) {
          if (saveErr.code === 11000) {
            // Concurrent sign-up with the exact same nameKey: reuse the winner cleanly.
            const winner = await GameGuest.findOne({ nameKey: key });
            if (!winner) throw saveErr;
            guest = winner;
            resumed = true;
          } else {
            throw saveErr;
          }
        }
      }

      await GameProfile.ensure(guest._id, 'GameGuest');
      res.json({ success: true, resumed, token: signGuestToken(guest), guest: { id: String(guest._id), name: guest.name } });
    } catch (error) {
      console.error('Guest error:', error);
      res.status(500).json({ message: 'Lỗi server' });
    }
  },

  // POST /api/game/nickname  { nickname }  (members only; empty clears it)
  nickname: async (req, res) => {
    try {
      if (req.player.kind !== 'Member') return res.status(403).json({ message: 'Khách đổi tên ở mục "Đổi tên"' });
      const nick = cleanName(req.body?.nickname);
      const prof = await ensureProfile(req.player);
      if (!nick) {
        prof.nickname = undefined;
      } else {
        if (nick.length < 2 || nick.length > 20) return res.status(400).json({ message: 'Biệt danh cần từ 2 đến 20 ký tự' });
        if (/\bbot$/.test(nameKey(nick))) return res.status(400).json({ message: 'Biệt danh không được kết thúc bằng chữ "bot" (dành cho máy)' });
        const taken = await nameTakenBy(nick, req.player.id);
        if (taken === 'member') return res.status(409).json({ message: 'Biệt danh trùng tên một thành viên khác trong CLB' });
        if (taken) return res.status(409).json({ message: 'Biệt danh này đã có người dùng' });
        prof.nickname = nick;
      }
      await prof.save();
      res.json({ success: true, nickname: prof.nickname || '' });
    } catch (error) {
      console.error('Nickname error:', error);
      res.status(500).json({ message: 'Lỗi server' });
    }
  },

  // GET /api/game/shop  (catalog for everyone; balance and gear when a player is known)
  shop: async (req, res) => {
    try {
      const out = { success: true, items: shop.CATALOG, caps: shop.CAPS, revivePrice: shop.REVIVE_PRICE, botCoins: shop.BOT_COINS, botCoinsCap: shop.BOT_COINS_DAILY_CAP, onlineCoins: shop.ONLINE_COINS };
      if (req.player) {
        const prof = await ensureProfile(req.player);
        Object.assign(out, { coins: prof.coins, owned: ownedOf(prof), equipped: shop.equippedOf(prof) });
      }
      res.json(out);
    } catch (error) {
      console.error('Shop error:', error);
      res.status(500).json({ message: 'Lỗi server' });
    }
  },

  // POST /api/game/shop/buy  { itemId }  -> buys and equips it
  buy: async (req, res) => {
    try {
      const item = shop.BY_ID.get(String(req.body?.itemId || ''));
      if (!item) return res.status(404).json({ message: 'Không có món đồ này' });
      const prof = await ensureProfile(req.player);
      const owned = ownedOf(prof);
      if (owned.includes(item.id)) return res.status(409).json({ message: 'Bạn đã có món này rồi' });
      // atomic: only succeeds while the balance covers the price, so double clicks cannot overspend
      const upd = await GameProfile.findOneAndUpdate(
        { _id: prof._id, coins: { $gte: item.price }, owned: { $ne: item.id } },
        { $inc: { coins: -item.price }, $addToSet: { owned: item.id }, $set: { [`equipped.${item.type}`]: item.id } },
        { new: true }
      );
      if (!upd) return res.status(400).json({ message: 'Không đủ xu để mua' });
      res.json({ success: true, coins: upd.coins, owned: ownedOf(upd), equipped: shop.equippedOf(upd) });
    } catch (error) {
      console.error('Buy error:', error);
      res.status(500).json({ message: 'Lỗi server' });
    }
  },

  // POST /api/game/shop/equip  { itemId, slot? }
  // For shirts: slot can be 'shirt' (Áo chính / Sân nhà) or 'shirtAlt' (Áo phụ / Sân khách).
  equip: async (req, res) => {
    try {
      const item = shop.BY_ID.get(String(req.body?.itemId || ''));
      if (!item) return res.status(404).json({ message: 'Không có món đồ này' });
      const prof = await ensureProfile(req.player);
      const owned = ownedOf(prof);
      if (!owned.includes(item.id) && item.price > 0) return res.status(403).json({ message: 'Bạn chưa sở hữu món này' });

      const cur = shop.equippedOf(prof);
      if (item.type === 'shirt') {
        const targetSlot = req.body?.slot === 'shirtAlt' ? 'shirtAlt' : 'shirt';
        const otherSlot = targetSlot === 'shirt' ? 'shirtAlt' : 'shirt';
        // If picking the shirt already in the other slot, swap them cleanly so both shirts remain distinct!
        if (cur[otherSlot] === item.id) {
          prof.set(`equipped.${otherSlot}`, cur[targetSlot]);
        }
        prof.set(`equipped.${targetSlot}`, item.id);
        if (!prof.owned.includes(item.id)) prof.owned.push(item.id);
      } else {
        prof.set(`equipped.${item.type}`, item.id);
      }
      await prof.save();
      res.json({ success: true, owned: ownedOf(prof), equipped: shop.equippedOf(prof) });
    } catch (error) {
      console.error('Equip error:', error);
      res.status(500).json({ message: 'Lỗi server' });
    }
  },

  // POST /api/game/revive  (bot matches; online matches buy it over the socket)
  revive: async (req, res) => {
    try {
      const prof = await ensureProfile(req.player);
      const upd = await GameProfile.findOneAndUpdate({ _id: prof._id, coins: { $gte: shop.REVIVE_PRICE } }, { $inc: { coins: -shop.REVIVE_PRICE } }, { new: true });
      if (!upd) return res.status(400).json({ message: `Cần ${shop.REVIVE_PRICE} xu để mua Revive` });
      res.json({ success: true, coins: upd.coins });
    } catch (error) {
      console.error('Revive error:', error);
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
      const level = toInt(req.body.level, 1, BOT_POINTS.length);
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
      const matchType = req.body.matchType === 'doubles' ? 'doubles' : 'singles';
      const cleanBot = (v, fb) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 60) : '') || fb;
      const botName = cleanBot(req.body.botName, `Bot cấp ${level}`);
      const partnerName = cleanBot(req.body.partnerName, `Đồng đội bot`);
      const partnerLevel = toInt(req.body.partnerLevel ?? level, 1, BOT_POINTS.length);
      const oppNames = Array.isArray(req.body.opponentNames)
        ? req.body.opponentNames.slice(0, 2).map((n, i) => cleanBot(n, `Bot cấp ${level} #${i + 1}`))
        : [botName, `Bot cấp ${level} #2`];

      const prof = await ensureProfile(req.player);
      let gained = 0;
      let capped = false;
      if (won) {
        const wins = [...prof.botWins];
        while (wins.length < BOT_POINTS.length) wins.push(0);
        wins[level - 1] = (wins[level - 1] || 0) + 1;
        prof.botWins = wins;
        // Rating from bot wins: more for harder levels, capped per day (Vietnam time), and none for
        // results posted faster than a real match could be played.
        const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
        if (prof.botPointsDay !== day) {
          prof.botPointsDay = day;
          prof.botPointsToday = 0;
        }
        const tooFast = prof.lastBotAt && Date.now() - prof.lastBotAt.getTime() < MIN_BOT_MATCH_MS;
        gained = tooFast ? 0 : Math.max(0, Math.min(BOT_POINTS[level - 1], BOT_DAILY_CAP - prof.botPointsToday));
        capped = gained < BOT_POINTS[level - 1];
        if (gained > 0) {
          prof.botPointsToday += gained;
          prof.rating += gained;
          prof.peakRating = Math.max(prof.peakRating, prof.rating);
        }
        if (level >= prof.botLevel) prof.botLevel = Math.min(BOT_POINTS.length, level + 1);
      } else {
        prof.botLosses++;
      }
      // Coins for a win: by level, capped per day; same anti-spam rule as rating.
      let coinsGained = 0;
      if (won && !tooFastForCoins(prof)) {
        prof.coinDay();
        coinsGained = Math.max(0, Math.min(shop.BOT_COINS[level - 1], shop.BOT_COINS_DAILY_CAP - prof.botCoinsToday));
        prof.botCoinsToday += coinsGained;
        prof.coins += coinsGained;
      }
      // Only stamp lastBotAt on wins so a quick loss doesn't block rewards on the next legitimate win.
      if (won) prof.lastBotAt = new Date();
      prof.maxSmash = Math.max(prof.maxSmash, stats.maxSmash);
      prof.longestRally = Math.max(prof.longestRally, longestRally);
      prof.lastPlayedAt = new Date();
      await prof.save();

      const matchPlayers = matchType === 'doubles'
        ? [
            { member: req.player.id, guest: req.player.kind === 'GameGuest', team: 0, smashes: stats.smashes, maxSmash: stats.maxSmash, winners: stats.winners, faults: stats.errors },
            { bot: level, team: 1, name: oppNames[0] || botName },
            { bot: partnerLevel, team: 0, name: partnerName },
            { bot: level, team: 1, name: oppNames[1] || `Bot cấp ${level} #2` },
          ]
        : [
            { member: req.player.id, guest: req.player.kind === 'GameGuest', team: 0, smashes: stats.smashes, maxSmash: stats.maxSmash, winners: stats.winners, faults: stats.errors },
            { bot: level, team: 1, name: botName },
          ];

      await GameMatch.create({
        mode: 'bot',
        matchType,
        format: ['quick', 'standard', 'bo3'].includes(req.body.format) ? req.body.format : 'quick',
        players: matchPlayers,
        games,
        winner: won ? 0 : 1,
        longestRally,
      });

      res.json({ success: true, profile: prof, gained, capped, rating: prof.rating, coinsGained, coins: prof.coins });
    } catch (error) {
      console.error('Bot result error:', error);
      res.status(500).json({ message: 'Lỗi server' });
    }
  },
};

module.exports = gameController;
