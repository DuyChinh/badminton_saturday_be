const { Server } = require('socket.io');
const Member = require('../models/Member');
const GameGuest = require('../models/GameGuest');
const { verifyGuestToken, verifyMemberToken } = require('./identity');
const GameProfile = require('../models/GameProfile');
const GameMatch = require('../models/GameMatch');
const phys = require('./physics');
const shop = require('./shopCatalog');

// Online badminton: lobby presence, challenges, ranked matchmaking and a server-side umpire.
//
// Coordinates are canonical: player 0 owns x < 0, player 1 owns x > 0. Each client mirrors
// itself so it always sees itself on the left. Every stroke is checked against the server's
// own replay of the previous flight, and the server alone decides where the shuttle landed.

const EMOTES = ['🔥', '👏', '😂', '😱', '💪', '🙏', '😤', '🏸'];
const MAX_SPEED = 56; // perfect jump smash is ~53.5 m/s
const MAX_FAST_LOW = 33; // a fast downward shot needs a high contact point
const MAX_REACH_SLACK = 3.0; // racket reach + lunge + movement during the position-update lag
const DC_GRACE_MS = 20000;
const SERVE_TIMEOUT_MS = 12000;
const INVITE_TTL_MS = 20000;
const REMATCH_WINDOW_MS = 30000;

const players = new Map(); // userId -> player record
const invites = new Map(); // inviteId -> { id, from, to, format, ranked, timer }
const matches = new Map(); // matchId -> Match
const rooms = new Map(); // code -> { code, host, format, ranked, timer }: private rooms joined by code/link
const ROOM_TTL_MS = 15 * 60 * 1000;
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I: easy to read out loud
let queue = []; // userIds waiting for a ranked match
let nsp = null;
let lobbyTimer = null;

const sideSign = (i) => (i === 0 ? -1 : 1);
const rid = () => Math.random().toString(36).slice(2, 10);

function publicPlayer(p) {
  return { userId: p.userId, name: p.name, avatarUrl: p.avatarUrl, rating: p.rating, status: p.status, guest: p.kind === 'GameGuest', gear: p.gear || shop.STARTER };
}

function broadcastLobby() {
  if (lobbyTimer) return;
  lobbyTimer = setTimeout(() => {
    lobbyTimer = null;
    const list = [...players.values()].filter((p) => p.connected).map(publicPlayer);
    nsp.to('lobby').emit('lobby', { players: list, queue: queue.length, matches: matches.size });
  }, 300);
}

function setStatus(p, status, matchId = null) {
  p.status = status;
  p.matchId = matchId;
  broadcastLobby();
}

// Free for a challenge: idle, or hosting a room (the room closes when a match starts).
const isFree = (p) => p.status === 'idle' || p.status === 'room';

function leaveQueue(p) {
  const before = queue.length;
  queue = queue.filter((id) => id !== p.userId);
  if (queue.length !== before && p.status === 'queue') setStatus(p, 'idle');
}

function newRoomCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 5; i++) c += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
    if (!rooms.has(c)) return c;
  }
}

// Close the room this player hosts (if any). reason goes to the host's page.
function closeRoomOf(userId, reason) {
  for (const r of rooms.values()) {
    if (r.host !== userId) continue;
    clearTimeout(r.timer);
    rooms.delete(r.code);
    const host = players.get(userId);
    if (host) {
      if (reason) host.socket?.emit('room:closed', { code: r.code, reason });
      if (host.status === 'room') setStatus(host, 'idle');
    }
  }
}

function cancelInvitesOf(userId) {
  for (const inv of invites.values()) {
    if (inv.from === userId || inv.to === userId) {
      clearTimeout(inv.timer);
      invites.delete(inv.id);
      for (const uid of [inv.from, inv.to]) {
        const p = players.get(uid);
        if (p?.socket) p.socket.emit('invite:closed', { id: inv.id });
      }
    }
  }
}

const loadProfile = (userId, kind) => GameProfile.ensure(userId, kind);

function eloDelta(ra, rb, scoreA, k = 32) {
  const expected = 1 / (1 + Math.pow(10, (rb - ra) / 400));
  return Math.round(k * (scoreA - expected));
}

// ------------------------------------------------------------------ match

class Match {
  // `a` is the Home player (Chủ nhà / Chủ phòng): keeps their chosen shirt.
  // `b` is the Away player: automatically switched to their 2nd shirt (or contrasting color) if shirts clash!
  constructor(a, b, format, ranked) {
    this.id = rid();
    this.ranked = ranked;
    this.formatId = phys.FORMATS[format] ? format : 'quick';
    const swapped = Math.random() < 0.5;
    this.p = swapped ? [b, a] : [a, b];
    this.homeIdx = swapped ? 1 : 0;
    const kits = shop.resolveMatchKits(a.gear || shop.STARTER, b.gear || shop.STARTER, b.owned || []);
    this.matchGear = swapped ? [kits.away, kits.home] : [kits.home, kits.away];
    this.awaySwapped = kits.awaySwapped;
    this.score = phys.createScore(this.formatId, Math.random() < 0.5 ? 0 : 1);
    this.phase = 'countdown';
    this.seq = 0;
    this.flight = null;
    this.hits = 0;
    this.longestRally = 0;
    this.stats = [0, 1].map(() => ({ smashes: 0, maxSmash: 0, winners: 0, errors: 0 }));
    this.timers = {};
    this.dcTimers = [null, null];
    this.rematch = new Set();
    this.result = null;
    this.revives = new Map(); // `${playerIdx}:${gameNo}` -> used
    matches.set(this.id, this);
  }

  // Revive: one bottle per player per game, only between rallies, paid in coins.
  async onRevive(pl, reply) {
    const i = this.idx(pl);
    if (i < 0 || this.phase === 'over') return reply({ ok: false, message: 'Trận đã kết thúc' });
    if (this.phase === 'rally') return reply({ ok: false, message: 'Chỉ uống được khi cầu đã chết' });
    const key = `${i}:${this.score.history.length}`;
    if (this.revives.has(key)) return reply({ ok: false, message: 'Mỗi ván chỉ được 1 chai Revive' });
    this.revives.set(key, true);
    try {
      const prof = await loadProfile(pl.userId, pl.kind);
      if (this.phase === 'over' || this.phase === 'rally') {
        this.revives.delete(key);
        return reply({ ok: false, message: this.phase === 'over' ? 'Trận đã kết thúc' : 'Chỉ uống được khi cầu đã chết' });
      }
      const upd = await GameProfile.findOneAndUpdate({ _id: prof._id, coins: { $gte: shop.REVIVE_PRICE } }, { $inc: { coins: -shop.REVIVE_PRICE } }, { new: true });
      if (!upd) {
        this.revives.delete(key);
        return reply({ ok: false, message: `Cần ${shop.REVIVE_PRICE} xu để mua Revive` });
      }
      if (this.phase === 'over') {
        await GameProfile.findByIdAndUpdate(prof._id, { $inc: { coins: shop.REVIVE_PRICE } });
        this.revives.delete(key);
        return reply({ ok: false, message: 'Trận đã kết thúc' });
      }
      reply({ ok: true, coins: upd.coins });
      this.emitBoth('match:revive', { from: i });
    } catch {
      this.revives.delete(key);
      reply({ ok: false, message: 'Lỗi máy chủ, thử lại nhé' });
    }
  }

  idx(p) {
    return this.p[0].userId === p.userId ? 0 : this.p[1].userId === p.userId ? 1 : -1;
  }

  emit(i, ev, data) {
    const s = this.p[i].socket;
    if (s) s.emit(ev, data);
  }

  emitBoth(ev, data) {
    this.emit(0, ev, data);
    this.emit(1, ev, data);
  }

  clear(name) {
    if (this.timers[name]) clearTimeout(this.timers[name]);
    this.timers[name] = null;
  }

  later(name, ms, fn) {
    this.clear(name);
    this.timers[name] = setTimeout(() => {
      this.timers[name] = null;
      fn();
    }, ms);
  }

  stateFor(i) {
    return {
      id: this.id,
      you: i,
      home: this.homeIdx,
      awaySwapped: this.awaySwapped,
      ranked: this.ranked,
      format: this.formatId,
      players: this.p.map((pl, idx) => ({ ...publicPlayer(pl), gear: this.matchGear?.[idx] || pl.gear || shop.STARTER, isHome: idx === this.homeIdx })),
      points: this.score.points,
      games: this.score.games,
      history: this.score.history,
      server: this.score.server,
      phase: this.phase,
    };
  }

  start() {
    for (const pl of this.p) {
      leaveQueue(pl);
      cancelInvitesOf(pl.userId);
      closeRoomOf(pl.userId, null);
      setStatus(pl, 'match', this.id);
    }
    this.emit(0, 'match:start', this.stateFor(0));
    this.emit(1, 'match:start', this.stateFor(1));
    this.later('serve', 3300, () => this.serve());
  }

  serve() {
    if (this.phase === 'over') return;
    this.phase = 'serve';
    this.flight = null;
    this.p.forEach((pl) => {
      pl.lastPos = null;
    });
    this.hits = 0;
    this.seq++;
    this.courts = phys.serviceCourts(this.score.server, this.score.points[this.score.server]);
    this.emitBoth('match:serve', { server: this.score.server, seq: this.seq, points: this.score.points, games: this.score.games });
    this.later('serveTimeout', SERVE_TIMEOUT_MS, () => {
      this.awardPoint(1 - this.score.server, { reason: 'delay', hitter: this.score.server, landX: null, landZ: null, margin: null, line: null });
    });
  }

  onHit(pl, h) {
    const i = this.idx(pl);
    if (i < 0 || !h || typeof h !== 'object') return;
    const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    let vx = num(h.vx);
    let vy = num(h.vy);
    let vz = num(h.vz) ?? 0;
    if (vx == null || vy == null) return;
    let x;
    let y;
    let z;
    let isServe = false;

    if (this.phase === 'serve') {
      if (i !== this.score.server || !h.serve) return;
      x = num(h.x);
      y = num(h.y);
      z = num(h.z) ?? 0;
      if (x == null || y == null) return;
      const d = x * sideSign(i);
      if (d < 1.0 || d > 7.4 || y < 0.4 || y > 1.6) return;
      // served from the correct (right or left) service court
      if (z * this.courts.standSign < -0.25 || Math.abs(z) > 3.2) return;
      isServe = true;
      this.clear('serveTimeout');
    } else if (this.phase === 'rally' && this.flight) {
      if (this.flight.hitter === i || h.seq !== this.seq) return;
      const k = Math.floor(num(h.tick) ?? -1);
      const sim = this.flight.sim;
      if (k < 1 || k > sim.ticks || sim.nets[k]) return; // already down, or never playable
      x = sim.xs[k];
      y = sim.ys[k];
      z = sim.zs[k];
      if (x * sideSign(i) <= 0 || y <= 0) return; // can't reach over the net
    } else {
      return;
    }

    // Plausibility checks: a modified client must not be able to hit from anywhere or smash from the floor.
    const pos = pl.lastPos;
    if (!isServe && pos && Math.hypot(pos.x - x, pos.z - z) > MAX_REACH_SLACK) return;
    let speed = Math.hypot(vx, vy, vz);
    const cap = vy < 0 && y < 2.0 ? MAX_FAST_LOW : MAX_SPEED;
    if (speed > cap) {
      vx *= cap / speed;
      vy *= cap / speed;
      vz *= cap / speed;
      speed = cap;
    }
    this.clear('land');
    this.seq++;
    this.phase = 'rally';
    this.hits++;
    const sim = phys.simulateFlight(x, y, z, vx, vy, vz);
    const shot = typeof h.shot === 'string' ? h.shot.slice(0, 16) : 'clear';
    this.flight = { hitter: i, sim, serve: isServe, serveTarget: isServe ? this.courts.targetSign : null, shot };
    if (shot === 'smash' || shot === 'jumpSmash') {
      this.stats[i].smashes++;
      const kmh = Math.min(360, Math.round(speed * 3.6 * 1.85));
      this.stats[i].maxSmash = Math.max(this.stats[i].maxSmash, kmh);
    }
    this.emitBoth('match:hit', {
      seq: this.seq,
      hitter: i,
      x,
      y,
      z,
      vx,
      vy,
      vz,
      shot,
      style: h.style === 'under' ? 'under' : 'over',
      kind: h.kind === 'soft' ? 'soft' : 'power',
      speed: Math.min(MAX_SPEED, speed),
      perfect: !!h.perfect,
      serve: isServe,
      lag: Math.round((this.p[i].rtt || 100) / 2),
    });
    const grace = 220 + Math.max(this.p[0].rtt || 100, this.p[1].rtt || 100) / 2;
    this.later('land', sim.ticks * phys.DT * 1000 + grace, () => this.resolve());
  }

  resolve() {
    const f = this.flight;
    if (!f || this.phase !== 'rally') return;
    const j = phys.judgeLanding(f.sim.x, f.sim.z, f.sim.net, f.hitter, f.serveTarget);
    this.awardPoint(j.winner, { reason: j.reason, hitter: f.hitter, landX: f.sim.x, landZ: f.sim.z, margin: j.margin, line: j.line });
  }

  awardPoint(w, info) {
    if (this.phase === 'over' || this.phase === 'point') return;
    this.clear('land');
    this.clear('serveTimeout');
    this.phase = 'point';
    if (info.hitter != null) {
      if (info.reason === 'in') this.stats[info.hitter].winners++;
      else this.stats[info.hitter].errors++;
    }
    this.longestRally = Math.max(this.longestRally, this.hits);
    const res = phys.addPoint(this.score, w);
    const shot = this.flight?.shot;
    const closeCall = info.margin != null && Math.abs(info.margin) < 0.16 && info.reason !== 'net';
    const bigShot = info.reason === 'in' && (shot === 'jumpSmash' || shot === 'smash' || shot === 'slice');
    const replay = closeCall || bigShot || this.hits >= 12;
    this.emitBoth('match:point', {
      winner: w,
      ...info,
      rally: this.hits,
      points: this.score.points,
      games: this.score.games,
      history: this.score.history,
      gameWon: res.gameWon,
      matchWon: res.matchWon,
      interval: res.interval,
    });
    if (res.matchWon) {
      this.later('finish', replay ? 3300 : 1800, () => this.finish('score', null));
      return;
    }
    let pause = replay ? 3800 : 2300;
    if (res.gameWon) pause += 2300;
    if (res.interval) pause += 2500;
    this.later('serve', pause, () => this.serve());
  }

  async finish(endedBy, loserIdx) {
    if (this.phase === 'over') return;
    this.phase = 'over';
    Object.keys(this.timers).forEach((k) => this.clear(k));
    this.dcTimers.forEach((t) => t && clearTimeout(t));
    const winner = endedBy === 'forfeit' ? 1 - loserIdx : this.score.winner;
    const [a, b] = this.p;
    let profiles = null;
    try {
      profiles = await Promise.all(this.p.map((pl) => loadProfile(pl.userId, pl.kind)));
      a.rating = profiles[0].rating;
      b.rating = profiles[1].rating;
    } catch {
      /* fall back to in-memory ratings if DB lookup fails */
    }
    let deltas = [0, 0];
    if (this.ranked) {
      const d0 = eloDelta(a.rating, b.rating, winner === 0 ? 1 : 0);
      deltas = [d0, -d0];
    }
    const result = {
      winner,
      endedBy,
      ranked: this.ranked,
      deltas,
      ratings: [a.rating + deltas[0], b.rating + deltas[1]],
      games: this.score.history,
      points: this.score.points,
      stats: this.stats,
      longestRally: this.longestRally,
    };
    this.result = result;
    this.emitBoth('match:over', result);

    for (const pl of this.p) {
      if (pl.matchId === this.id) setStatus(pl, pl.connected ? 'idle' : 'offline');
      if (!pl.connected) players.delete(pl.userId);
    }
    this.later('cleanup', REMATCH_WINDOW_MS, () => matches.delete(this.id));

    const coinsGot = [0, 0];
    // No coins for a walkover before a real match was played (stops farming with a second account).
    const pointsPlayed = [...this.score.history, this.score.points].reduce((n, g) => n + (g?.[0] || 0) + (g?.[1] || 0), 0);
    const playedEnough = endedBy !== 'forfeit' || pointsPlayed >= 6;
    try {
      await Promise.all(
        this.p.map(async (pl, i) => {
          const prof = profiles ? profiles[i] : await loadProfile(pl.userId, pl.kind);
          const won = winner === i;
          const nextRating = this.ranked ? prof.rating + deltas[i] : prof.rating;
          if (this.ranked) pl.rating = nextRating;

          let got = 0;
          const setFields = { lastPlayedAt: new Date() };
          const incFields = {};
          const maxFields = {
            maxSmash: this.stats[i].maxSmash,
            longestRally: this.longestRally,
          };

          if (this.ranked && deltas[i] !== 0) {
            incFields.rating = deltas[i];
            maxFields.peakRating = nextRating;
          }

          if (won && playedEnough) {
            const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
            const isNewDay = prof.coinsDay !== today;
            const prevOnlineToday = isNewDay ? 0 : (prof.onlineCoinsToday || 0);
            const want = this.ranked ? shop.ONLINE_COINS.ranked : shop.ONLINE_COINS.friendly;
            got = Math.max(0, Math.min(want, shop.ONLINE_COINS_DAILY_CAP - prevOnlineToday));
            coinsGot[i] = got;
            if (isNewDay) {
              setFields.coinsDay = today;
              setFields.botCoinsToday = 0;
              setFields.onlineCoinsToday = got;
            } else if (got > 0) {
              incFields.onlineCoinsToday = got;
            }
            if (got > 0) incFields.coins = got;
          }

          if (won) {
            const nextStreak = Math.max(0, prof.streak || 0) + 1;
            incFields.wins = 1;
            setFields.streak = nextStreak;
            maxFields.bestStreak = nextStreak;
          } else {
            incFields.losses = 1;
            setFields.streak = 0;
          }

          const updateDoc = { $set: setFields, $max: maxFields };
          if (Object.keys(incFields).length) updateDoc.$inc = incFields;

          // Atomic update so concurrent onRevive coin refunds are never overwritten by a stale prof.save()
          const updatedProf = await GameProfile.findByIdAndUpdate(prof._id, updateDoc, { new: true });
          this.emit(i, 'match:coins', { gained: coinsGot[i], coins: updatedProf ? updatedProf.coins : prof.coins + got });
        })
      );
      await GameMatch.create({
        mode: 'pvp',
        format: this.formatId,
        players: this.p.map((pl, i) => ({
          member: pl.userId,
          guest: pl.kind === 'GameGuest',
          name: pl.name,
          avatarUrl: pl.avatarUrl,
          ratingBefore: pl.rating - deltas[i],
          ratingDelta: deltas[i],
          smashes: this.stats[i].smashes,
          maxSmash: this.stats[i].maxSmash,
          winners: this.stats[i].winners,
          faults: this.stats[i].errors,
        })),
        games: this.score.history.length ? this.score.history : [this.score.points],
        winner,
        endedBy,
        longestRally: this.longestRally,
      });
      broadcastLobby();
    } catch (err) {
      console.error('⚠️ Saving game match failed:', err.message);
    }
  }

  onDisconnect(pl) {
    const i = this.idx(pl);
    if (i < 0 || this.phase === 'over') return;
    this.emit(1 - i, 'match:opponent-offline', { seconds: DC_GRACE_MS / 1000 });
    this.dcTimers[i] = setTimeout(() => this.finish('forfeit', i), DC_GRACE_MS);
  }

  onReconnect(pl) {
    const i = this.idx(pl);
    if (i < 0) return;
    if (this.dcTimers[i]) clearTimeout(this.dcTimers[i]);
    this.dcTimers[i] = null;
    if (this.phase === 'over') return;
    this.emit(i, 'match:start', { ...this.stateFor(i), resumed: true });
    this.emit(1 - i, 'match:opponent-online', {});
    // Restart the rally cleanly for both.
    if (this.phase === 'rally' || this.phase === 'serve') {
      this.clear('land');
      this.clear('serveTimeout');
      this.phase = 'point';
      this.later('serve', 2500, () => this.serve());
    }
  }

  requestRematch(pl) {
    const i = this.idx(pl);
    if (i < 0 || this.phase !== 'over') return;
    this.rematch.add(i);
    this.emit(1 - i, 'match:rematch-requested', {});
    if (this.rematch.size === 2) {
      const [a, b] = this.p;
      if (!a.connected || !b.connected || a.status !== 'idle' || b.status !== 'idle') return;
      matches.delete(this.id);
      new Match(a, b, this.formatId, this.ranked).start();
    }
  }
}

// ------------------------------------------------------------------ matchmaking

function matchmake() {
  if (queue.length < 2) return;
  const now = Date.now();
  const waiting = queue.map((id) => players.get(id)).filter((p) => p && p.connected && p.status === 'queue');
  waiting.sort((x, y) => x.queuedAt - y.queuedAt);
  const used = new Set();
  for (let i = 0; i < waiting.length; i++) {
    const a = waiting[i];
    if (used.has(a.userId)) continue;
    let best = null;
    for (let j = i + 1; j < waiting.length; j++) {
      const b = waiting[j];
      if (used.has(b.userId)) continue;
      const waited = (now - Math.min(a.queuedAt, b.queuedAt)) / 1000;
      const window = 150 + waited * 40;
      const gap = Math.abs(a.rating - b.rating);
      if (gap <= window && (!best || gap < Math.abs(a.rating - best.rating))) best = b;
    }
    if (best) {
      used.add(a.userId);
      used.add(best.userId);
      new Match(a, best, 'quick', true).start();
    }
  }
  queue = queue.filter((id) => !used.has(id));
}

// ------------------------------------------------------------------ wiring

function attachGameServer(httpServer) {
  const io = new Server(httpServer, { cors: { origin: '*' } });
  nsp = io.of('/game');

  nsp.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('AUTH_REQUIRED'));
      // A club member's login token, or a guest's game token (different secret).
      let memberId = null;
      try {
        memberId = verifyMemberToken(token);
      } catch {
        /* maybe a guest */
      }
      if (memberId) {
        const member = await Member.findById(memberId).select('name avatarUrl');
        if (!member) return next(new Error('AUTH_REQUIRED'));
        socket.data.user = { id: String(member._id), kind: 'Member', name: member.name, avatarUrl: member.avatarUrl || '' };
        return next();
      }
      const guest = await GameGuest.findById(verifyGuestToken(token)).select('name');
      if (!guest) return next(new Error('AUTH_REQUIRED'));
      socket.data.user = { id: String(guest._id), kind: 'GameGuest', name: guest.name, avatarUrl: '' };
      next();
    } catch {
      next(new Error('AUTH_REQUIRED'));
    }
  });

  nsp.on('connection', async (socket) => {
    const u = socket.data.user;
    let prof;
    try {
      prof = await loadProfile(u.id, u.kind);
    } catch (err) {
      socket.emit('fatal', { message: 'Không tải được hồ sơ game' });
      socket.disconnect(true);
      return;
    }

    let pl = players.get(u.id);
    if (pl?.socket && pl.socket.id !== socket.id) {
      pl.socket.emit('session:replaced');
      const old = pl.socket;
      pl.socket = null;
      old.disconnect(true);
    }
    if (!pl) pl = { userId: u.id, kind: u.kind, status: 'idle', matchId: null, rtt: 120 };
    Object.assign(pl, { gear: shop.equippedOf(prof), owned: prof.owned || [], kind: u.kind, name: (u.kind === 'Member' && prof.nickname) || u.name, avatarUrl: u.avatarUrl, rating: prof.rating, socket, connected: true });
    players.set(u.id, pl);
    socket.join('lobby');

    const active = pl.matchId && matches.get(pl.matchId);
    if (active && active.phase !== 'over') {
      pl.status = 'match';
      active.onReconnect(pl);
    } else if (pl.status !== 'idle') {
      setStatus(pl, 'idle');
    }
    socket.emit('hello', { me: publicPlayer(pl) });
    broadcastLobby();

    socket.on('net:ping', (rtt, ack) => {
      if (typeof rtt === 'number' && Number.isFinite(rtt)) pl.rtt = Math.max(10, Math.min(800, rtt));
      if (typeof ack === 'function') ack(Date.now());
    });

    socket.on('queue:join', (_, ack) => {
      if (pl.status === 'room') closeRoomOf(pl.userId, 'queue');
      if (pl.status !== 'idle') return typeof ack === 'function' && ack({ ok: false });
      pl.queuedAt = Date.now();
      if (!queue.includes(pl.userId)) queue.push(pl.userId);
      setStatus(pl, 'queue');
      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('queue:leave', () => leaveQueue(pl));

    // Bot matches run in the browser; tell the lobby so nobody challenges a busy player.
    socket.on('presence', ({ busy } = {}) => {
      if (busy && pl.status === 'idle') setStatus(pl, 'bot');
      else if (!busy && pl.status === 'bot') setStatus(pl, 'idle');
    });

    socket.on('invite:send', ({ to, format, ranked } = {}, ack) => {
      const reply = (r) => typeof ack === 'function' && ack(r);
      const target = players.get(String(to));
      if (!target || !target.connected || target.userId === pl.userId) return reply({ ok: false, message: 'Người chơi không còn online' });
      if (!isFree(target)) return reply({ ok: false, message: `Người này ${target.status === 'match' ? 'đang thi đấu' : target.status === 'queue' ? 'đang tìm trận' : 'đang đấu máy'}` });
      if (!isFree(pl)) return reply({ ok: false, message: pl.status === 'queue' ? 'Bạn đang tìm trận, hãy huỷ tìm trận trước' : 'Bạn đang bận' });
      for (const inv of invites.values()) if (inv.from === pl.userId) return reply({ ok: false, message: 'Bạn đang chờ một lời mời khác' });
      const inv = { id: rid(), from: pl.userId, to: target.userId, format: phys.FORMATS[format] ? format : 'quick', ranked: ranked !== false };
      inv.timer = setTimeout(() => {
        invites.delete(inv.id);
        pl.socket?.emit('invite:closed', { id: inv.id, reason: 'expired' });
        target.socket?.emit('invite:closed', { id: inv.id, reason: 'expired' });
      }, INVITE_TTL_MS);
      invites.set(inv.id, inv);
      target.socket.emit('invite:received', { id: inv.id, from: publicPlayer(pl), format: inv.format, ranked: inv.ranked, ttl: INVITE_TTL_MS });
      reply({ ok: true, id: inv.id, ttl: INVITE_TTL_MS });
    });

    // ---- private rooms: create, share the code or link, the first person to join plays
    socket.on('room:create', ({ format, ranked } = {}, ack) => {
      const reply = (r) => typeof ack === 'function' && ack(r);
      if (pl.status !== 'idle') return reply({ ok: false, message: 'Bạn đang bận' });
      cancelInvitesOf(pl.userId);
      const room = { code: newRoomCode(), host: pl.userId, format: phys.FORMATS[format] ? format : 'quick', ranked: !!ranked };
      room.timer = setTimeout(() => closeRoomOf(pl.userId, 'expired'), ROOM_TTL_MS);
      rooms.set(room.code, room);
      setStatus(pl, 'room');
      reply({ ok: true, code: room.code, format: room.format, ranked: room.ranked, ttl: ROOM_TTL_MS });
    });

    socket.on('room:close', () => closeRoomOf(pl.userId, null));

    // After a member changes their nickname or finishes a bot match: refresh lobby profile.
    socket.on('me:refresh', async () => {
      try {
        const p2 = await loadProfile(u.id, u.kind);
        pl.name = (u.kind === 'Member' && p2.nickname) || u.name;
        pl.gear = shop.equippedOf(p2);
        pl.owned = p2.owned || [];
        pl.rating = p2.rating;
        broadcastLobby();
      } catch {
        /* keep the old name */
      }
    });

    socket.on('room:join', ({ code } = {}, ack) => {
      const reply = (r) => typeof ack === 'function' && ack(r);
      const room = rooms.get(String(code || '').trim().toUpperCase());
      if (!room) return reply({ ok: false, message: 'Không tìm thấy phòng (sai mã hoặc phòng đã đóng)' });
      if (room.host === pl.userId) return reply({ ok: false, message: 'Đây là phòng của bạn, hãy gửi mã cho bạn bè' });
      const host = players.get(room.host);
      if (!host || !host.connected || host.status !== 'room') {
        closeRoomOf(room.host, null);
        return reply({ ok: false, message: 'Chủ phòng đã rời đi' });
      }
      if (pl.status === 'queue') leaveQueue(pl);
      if (pl.status !== 'idle' && pl.status !== 'queue' && pl.status !== 'bot') return reply({ ok: false, message: 'Bạn đang bận' });
      reply({ ok: true });
      new Match(host, pl, room.format, room.ranked).start();
    });

    socket.on('invite:respond', ({ id, accept } = {}) => {
      const inv = invites.get(id);
      if (!inv || inv.to !== pl.userId) return;
      clearTimeout(inv.timer);
      invites.delete(inv.id);
      const from = players.get(inv.from);
      if (!accept) {
        from?.socket?.emit('invite:closed', { id: inv.id, reason: 'declined', by: pl.name });
        return;
      }
      if (!from || !from.connected || !isFree(from) || !isFree(pl)) {
        socket.emit('invite:closed', { id: inv.id, reason: 'unavailable' });
        from?.socket?.emit('invite:closed', { id: inv.id, reason: 'unavailable' });
        return;
      }
      new Match(from, pl, inv.format, inv.ranked).start();
    });

    socket.on('invite:cancel', ({ id } = {}) => {
      const inv = invites.get(id);
      if (!inv || inv.from !== pl.userId) return;
      clearTimeout(inv.timer);
      invites.delete(inv.id);
      players.get(inv.to)?.socket?.emit('invite:closed', { id: inv.id, reason: 'cancelled' });
    });

    socket.on('match:pos', (d) => {
      const m = pl.matchId && matches.get(pl.matchId);
      if (!m || !d || typeof d !== 'object') return;
      const i = m.idx(pl);
      const opp = m.p[1 - i];
      const x = Number.isFinite(+d.x) ? Math.max(-7.5, Math.min(7.5, +d.x)) : 0;
      const z = Number.isFinite(+d.z) ? Math.max(-3.6, Math.min(3.6, +d.z)) : 0;
      pl.lastPos = { x, z };
      if (opp?.socket) {
        opp.socket.volatile.emit('match:pos', { x, z, y: +d.y || 0, st: +d.st || 0, br: Number.isFinite(+d.br) ? +d.br : 100, sw: d.sw == null ? null : +d.sw, k: d.k === 'soft' ? 'soft' : 'power', sv: d.sv === 'u' ? 'u' : 'o' });
      }
    });

    socket.on('match:hit', (h) => {
      const m = pl.matchId && matches.get(pl.matchId);
      if (m) m.onHit(pl, h);
    });

    socket.on('match:revive', (_, ack) => {
      const reply = (r) => typeof ack === 'function' && ack(r);
      const m = pl.matchId && matches.get(pl.matchId);
      if (!m) return reply({ ok: false, message: 'Không ở trong trận' });
      m.onRevive(pl, reply);
    });

    socket.on('match:emote', (e) => {
      const m = pl.matchId && matches.get(pl.matchId);
      if (!m || !EMOTES.includes(e)) return;
      const now = Date.now();
      if (pl.lastEmote && now - pl.lastEmote < 1500) return;
      pl.lastEmote = now;
      m.emitBoth('match:emote', { from: m.idx(pl), e });
    });

    socket.on('match:leave', () => {
      const m = pl.matchId && matches.get(pl.matchId);
      if (m && m.phase !== 'over') m.finish('forfeit', m.idx(pl));
    });

    socket.on('match:rematch', ({ id } = {}) => {
      const m = matches.get(id);
      if (m) m.requestRematch(pl);
    });

    socket.on('disconnect', () => {
      if (pl.socket !== socket) return;
      pl.socket = null;
      pl.connected = false;
      leaveQueue(pl);
      cancelInvitesOf(pl.userId);
      closeRoomOf(pl.userId, null);
      const m = pl.matchId && matches.get(pl.matchId);
      if (m && m.phase !== 'over') m.onDisconnect(pl);
      else players.delete(pl.userId);
      broadcastLobby();
    });
  });

  setInterval(matchmake, 1000);
  return io;
}

module.exports = { attachGameServer };
