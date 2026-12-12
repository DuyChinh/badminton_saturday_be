// Shuttle physics, line calls and scoring shared by the bot mode and online mode.
// Units are metres and seconds. x runs along the court (net at x = 0, the left/near player
// owns x < 0), y is height, z runs across the court. A player facing +x has +z on the right.
//
// KEEP IN SYNC with badminton_saturday/src/game/physics.js (frontend): the server replays
// every flight with the same step function to judge the rally, so any change to
// DT, GRAVITY, DRAG, NET_H, the court lines or stepShuttle must be made in both files.

const DT = 1 / 120;
const GRAVITY = 9.8;
const DRAG = 0.215; // quadratic drag: terminal velocity ~ 6.75 m/s like a real feather shuttle
const NET_H = 1.55;
const HALF = 6.7; // back boundary line, measured from the net
const SHORT_SERVICE = 1.98;
const DOUBLES_LONG_SERVICE = 5.94;
const SINGLES_Z = 2.59; // singles sideline, measured from the centre line
const DOUBLES_Z = 3.05;
const LINE_TOLERANCE = 0.02; // the line is in
const MAX_FLIGHT_TICKS = 120 * 10;

function stepShuttle(s) {
  const speed = Math.sqrt(s.vx * s.vx + s.vy * s.vy + s.vz * s.vz);
  const k = DRAG * speed;
  s.vx -= k * s.vx * DT;
  s.vy -= (GRAVITY + k * s.vy) * DT;
  s.vz -= k * s.vz * DT;
  const px = s.x;
  const py = s.y;
  s.x += s.vx * DT;
  s.y += s.vy * DT;
  s.z += s.vz * DT;
  if (!s.net && ((px < 0 && s.x >= 0) || (px > 0 && s.x <= 0))) {
    const f = px / (px - s.x);
    const yc = py + (s.y - py) * f;
    if (yc < NET_H) {
      s.net = true;
      s.x = px > 0 ? 0.04 : -0.04;
      s.vx = -s.vx * 0.06;
      s.vz *= 0.3;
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
function simulateFlight(x, y, z, vx, vy, vz, maxTicks = MAX_FLIGHT_TICKS) {
  const s = { x, y, z, vx, vy, vz, net: false, landed: false };
  const xs = [x];
  const ys = [y];
  const zs = [z];
  const nets = [false];
  let apex = y;
  let t = 0;
  while (!s.landed && t < maxTicks) {
    stepShuttle(s);
    t++;
    if (s.y > apex) apex = s.y;
    xs.push(s.x);
    ys.push(s.y);
    zs.push(s.z);
    nets.push(s.net);
  }
  return { ticks: t, x: s.x, z: s.z, net: s.net, apex, xs, ys, zs, nets };
}

// +z is on the right of player 0 (facing +x); player 1 faces -x so their right is -z.
const rightSign = (i) => (i === 0 ? 1 : -1);

// Singles service courts: even score serves from the right court, odd from the left, and the
// serve must land in the diagonally opposite court. Returns the z sign of both courts.
function serviceCourts(server, serverPoints) {
  const standSign = rightSign(server) * (serverPoints % 2 === 0 ? 1 : -1);
  return { standSign, targetSign: -standSign };
}

// Who wins the rally once the shuttle lands. hitter: 0 = near/left player, 1 = far/right.
// serveTarget: the z sign of the service court the serve must land in, or null in a rally.
// margin < 0 means inside the court by that much, > 0 means out by that much.
function judgeLanding(landX, landZ, net, hitter, serveTarget = null) {
  const hitterSign = hitter === 0 ? -1 : 1;
  const fault = (reason, margin, line) => ({ winner: 1 - hitter, reason, margin, line });
  if (net || landX === 0 || Math.sign(landX) === hitterSign) return fault('net', null, null);
  const d = Math.abs(landX);
  const az = Math.abs(landZ);
  const T = LINE_TOLERANCE;
  const isServe = serveTarget != null;
  const zIn = isServe ? landZ * serveTarget : null; // distance into the correct service court
  const outs = [];
  if (d > HALF + T) outs.push(['out', d - HALF, 'back']);
  if (az > SINGLES_Z + T) outs.push(['out', az - SINGLES_Z, 'side']);
  if (isServe && d < SHORT_SERVICE - T) outs.push(['short', SHORT_SERVICE - d, 'short']);
  if (isServe && zIn < -T) outs.push(['wrongCourt', -zIn, 'centre']);
  if (outs.length) {
    outs.sort((a, b) => b[1] - a[1]);
    return fault(outs[0][0], outs[0][1], outs[0][2]);
  }
  const dists = [
    [HALF - d, 'back'],
    [SINGLES_Z - az, 'side'],
  ];
  if (isServe) dists.push([d - SHORT_SERVICE, 'short'], [zIn, 'centre']);
  dists.sort((a, b) => a[0] - b[0]);
  return { winner: hitter, reason: 'in', margin: -dists[0][0], line: dists[0][1] };
}

// ---------------------------------------------------------------- scoring

const FORMATS = {
  quick: { id: 'quick', points: 11, cap: 15, gamesToWin: 1, label: '1 ván · 11 điểm' },
  standard: { id: 'standard', points: 21, cap: 30, gamesToWin: 1, label: '1 ván · 21 điểm' },
  bo3: { id: 'bo3', points: 11, cap: 15, gamesToWin: 2, label: 'Thắng 2/3 ván · 11 điểm' },
};

function createScore(formatId = 'quick', firstServer = 0) {
  const format = FORMATS[formatId] || FORMATS.quick;
  return {
    format,
    points: [0, 0],
    games: [0, 0],
    history: [],
    server: firstServer,
    over: false,
    winner: null,
    intervalTaken: false,
    streak: { who: null, n: 0 },
  };
}

// Rally-point scoring: the rally winner scores and serves next.
function addPoint(sc, w) {
  const f = sc.format;
  sc.points[w]++;
  sc.server = w;
  if (sc.streak.who === w) sc.streak.n++;
  else sc.streak = { who: w, n: 1 };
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

function pointStatus(sc, i) {
  if (sc.over) return null;
  const f = sc.format;
  const a = sc.points[i] + 1;
  const b = sc.points[1 - i];
  const wouldWin = (a >= f.points && a - b >= 2) || a >= f.cap;
  if (!wouldWin) return null;
  return sc.games[i] + 1 >= f.gamesToWin ? 'match' : 'game';
}

module.exports = {
  DT,
  GRAVITY,
  DRAG,
  NET_H,
  HALF,
  SHORT_SERVICE,
  SINGLES_Z,
  DOUBLES_Z,
  MAX_FLIGHT_TICKS,
  stepShuttle,
  simulateFlight,
  rightSign,
  serviceCourts,
  judgeLanding,
  FORMATS,
  createScore,
  addPoint,
  pointStatus,
};
