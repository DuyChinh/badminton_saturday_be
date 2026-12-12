// Server copy of the shuttle model used to judge online rallies.
//
// KEEP IN SYNC with badminton_saturday/src/game/physics.js: both sides must step the
// shuttle identically, or the server's line calls will disagree with what players see.

const DT = 1 / 120;
const GRAVITY = 9.8;
const DRAG = 0.215;
const NET_H = 1.55;
const HALF = 6.7;
const SHORT_SERVICE = 1.98;
const LINE_TOLERANCE = 0.02;
const MAX_FLIGHT_TICKS = 120 * 10;

function stepShuttle(s) {
  const speed = Math.sqrt(s.vx * s.vx + s.vy * s.vy);
  const k = DRAG * speed;
  s.vx -= k * s.vx * DT;
  s.vy -= (GRAVITY + k * s.vy) * DT;
  const px = s.x;
  const py = s.y;
  s.x += s.vx * DT;
  s.y += s.vy * DT;
  if (!s.net && ((px < 0 && s.x >= 0) || (px > 0 && s.x <= 0))) {
    const f = px / (px - s.x);
    const yc = py + (s.y - py) * f;
    if (yc < NET_H) {
      s.net = true;
      s.x = px > 0 ? 0.04 : -0.04;
      s.vx = -s.vx * 0.06;
      s.vy = Math.min(s.vy, 0) * 0.3;
    }
  }
  if (s.y <= 0) {
    s.y = 0;
    s.landed = true;
  }
}

// Full flight from a hit: where and when it lands, plus the state at every tick
// so a later hit can be checked against where the shuttle really was.
function simulateFlight(x, y, vx, vy) {
  const s = { x, y, vx, vy, net: false, landed: false };
  const xs = [x];
  const ys = [y];
  const nets = [false];
  let t = 0;
  while (!s.landed && t < MAX_FLIGHT_TICKS) {
    stepShuttle(s);
    t++;
    xs.push(s.x);
    ys.push(s.y);
    nets.push(s.net);
  }
  return { ticks: t, x: s.x, net: s.net, xs, ys, nets };
}

function judgeLanding(landX, net, hitter, isServe) {
  const hitterSign = hitter === 0 ? -1 : 1;
  if (net || landX === 0 || Math.sign(landX) === hitterSign) {
    return { winner: 1 - hitter, reason: 'net', margin: null, line: null };
  }
  const d = Math.abs(landX);
  if (d > HALF + LINE_TOLERANCE) return { winner: 1 - hitter, reason: 'out', margin: d - HALF, line: HALF };
  if (isServe && d < SHORT_SERVICE - LINE_TOLERANCE) {
    return { winner: 1 - hitter, reason: 'short', margin: SHORT_SERVICE - d, line: SHORT_SERVICE };
  }
  const toBack = HALF - d;
  const toShort = isServe ? d - SHORT_SERVICE : Infinity;
  return { winner: hitter, reason: 'in', margin: -Math.min(toBack, toShort), line: toBack <= toShort ? HALF : SHORT_SERVICE };
}

const FORMATS = {
  quick: { id: 'quick', points: 11, cap: 15, gamesToWin: 1, label: '1 ván · 11 điểm' },
  standard: { id: 'standard', points: 21, cap: 30, gamesToWin: 1, label: '1 ván · 21 điểm' },
  bo3: { id: 'bo3', points: 11, cap: 15, gamesToWin: 2, label: 'Thắng 2/3 ván · 11 điểm' },
};

function createScore(formatId, firstServer) {
  return {
    format: FORMATS[formatId] || FORMATS.quick,
    points: [0, 0],
    games: [0, 0],
    history: [],
    server: firstServer,
    over: false,
    winner: null,
    intervalTaken: false,
  };
}

function addPoint(sc, w) {
  const f = sc.format;
  sc.points[w]++;
  sc.server = w;
  const a = sc.points[w];
  const b = sc.points[1 - w];
  const res = { gameWon: false, matchWon: false, interval: false };
  if ((a >= f.points && a - b >= 2) || a >= f.cap) {
    res.gameWon = true;
    sc.games[w]++;
    sc.history.push([sc.points[0], sc.points[1]]);
    if (sc.games[w] >= f.gamesToWin) {
      sc.over = true;
      sc.winner = w;
      res.matchWon = true;
    } else {
      sc.points = [0, 0];
      sc.intervalTaken = false;
    }
  } else if (!sc.intervalTaken && a === Math.ceil(f.points / 2)) {
    sc.intervalTaken = true;
    res.interval = true;
  }
  return res;
}

module.exports = { DT, NET_H, HALF, simulateFlight, judgeLanding, FORMATS, createScore, addPoint };
