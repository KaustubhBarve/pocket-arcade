// Pitch Clash rules: ball physics with curve, goals, roles, kickoff, match clock. Pure: no DOM, no Three.js.
export const TUNING = {
  halfLen: 30, halfWid: 18,          // pitch is 60 x 36 m, x runs goal to goal
  goalW: 7.3, goalH: 2.4, ballR: 0.22,
  speed: 6.4, sprint: 9.2, accel: 30,
  friction: 0.8,                     // ball rolling deceleration factor per second (multiplicative)
  airDrag: 0.05, gravity: 9.81, bounce: 0.55,
  curve: 9,                          // sideways acceleration at curve = 1 (m/s^2)
  shotMin: 12, shotMax: 27, passSpeed: 14,
  dribbleDist: 0.65, controlR: 0.9,
  tackleR: 1.5, tackleCool: 1.2,
  keeperReach: 2.4, keeperSpeed: 8,
  dribbleSlow: 0.9,                  // carrying the ball costs pace, so defenders can catch a sprinting dribbler
  smother: 3,                        // keeper claims per second when a carrier is within reach
  halfTime: 120,                     // seconds per half (GPC-5)
  aiSkill: { easy: 0.3, normal: 0.48, hard: 0.85 },
  tackleWin: { easy: 0.65, normal: 0.55, hard: 0.4 }, // human standing-tackle success; a miss staggers the tackler
  whiff: 0.25,
  upgrades: {
    power: { name: 'Shot power', max: 5, costs: [40, 80, 130, 190, 260], per: 0.06 },
    pace:  { name: 'Pace',       max: 5, costs: [40, 80, 130, 190, 260], per: 0.04 },
    tackle:{ name: 'Tackling',   max: 5, costs: [30, 60, 100, 150, 210], per: 0.1 },
  },
};

export const CONTENT = {
  modes: 1, enemyTypes: 3, upgradeTracks: 3, upgradeLevels: 5, unlocks: 0,
  callouts: ['GOAL!', 'SAVE!', 'FREE KICK', 'HALF TIME', 'FULL TIME', 'WHAT A CURLER!'],
};
export const FEEDBACK = { goal: ['callout', 'particles', 'shake', 'net-ripple'], save: ['callout', 'particles'], tackle: ['particles', 'stagger'], shot: ['trail', 'power-bar'] };

export function createBall() { return { x: 0, y: TUNING.ballR, z: 0, vx: 0, vy: 0, vz: 0, curve: 0, owner: null, lastTouch: null }; }

// Fixed step. Curve pushes the ball sideways, perpendicular to its ground velocity, while it is moving fast (GPC-2).
export function stepBall(b, dt) {
  const T = TUNING;
  const sp = Math.hypot(b.vx, b.vz);
  if (b.curve && sp > 3) {
    const nx = -b.vz / sp, nz = b.vx / sp; // left of travel direction
    b.vx += nx * b.curve * T.curve * dt;
    b.vz += nz * b.curve * T.curve * dt;
    b.curve *= Math.pow(0.5, dt); // spin fades
  }
  if (b.y > T.ballR + 0.01 || b.vy > 0) {
    b.vy -= T.gravity * dt;
    b.vx *= 1 - T.airDrag * dt; b.vz *= 1 - T.airDrag * dt;
  } else {
    const f = Math.pow(1 - T.friction * 0.6, dt);
    b.vx *= f; b.vz *= f;
    if (Math.hypot(b.vx, b.vz) < 0.05) { b.vx = 0; b.vz = 0; }
  }
  b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
  if (b.y < T.ballR) { b.y = T.ballR; b.vy = Math.abs(b.vy) > 1.5 ? -b.vy * T.bounce : 0; }
  return b;
}

// GPC-1: a goal only when the WHOLE ball is past the line, between the posts and under the bar. Returns +1 (x>0 goal), -1, or 0.
export function goalScored(b) {
  const T = TUNING;
  const inMouth = Math.abs(b.z) < T.goalW / 2 - T.ballR && b.y < T.goalH - T.ballR;
  if (!inMouth) return 0;
  if (b.x - T.ballR > T.halfLen) return 1;
  if (b.x + T.ballR < -T.halfLen) return -1;
  return 0;
}

// Ball leaves play (not a goal): returns 'side' | 'end' | null.
export function outOfPlay(b) {
  const T = TUNING;
  if (Math.abs(b.z) - T.ballR > T.halfWid) return 'side';
  if (Math.abs(b.x) - T.ballR > T.halfLen && !goalScored(b)) return 'end';
  return null;
}

// Teams: three players each, exactly one keeper (GPC-3). dir = +1 means this team attacks the x>0 goal.
export function createTeams() {
  const mk = (team, role, i) => ({ team, role, i, x: 0, z: 0, vx: 0, vz: 0, face: 0, tackleCool: 0, stun: 0 });
  return [
    { id: 0, dir: 1, score: 0, players: [mk(0, 'keeper', 0), mk(0, 'attacker', 1), mk(0, 'support', 2)] },
    { id: 1, dir: -1, score: 0, players: [mk(1, 'keeper', 0), mk(1, 'attacker', 1), mk(1, 'support', 2)] },
  ];
}
export const keepers = (team) => team.players.filter((p) => p.role === 'keeper');

// GPC-4: reset to kickoff shape; the team that conceded gets the ball.
export function kickoff(teams, ball, toTeam) {
  const T = TUNING;
  for (const t of teams) {
    const back = -t.dir;
    for (const p of t.players) {
      if (p.role === 'keeper') { p.x = back * (T.halfLen - 1.2); p.z = 0; }
      else if (p.role === 'attacker') { p.x = back * (t.id === toTeam ? 0.8 : 9); p.z = t.id === toTeam ? 0 : -3; }
      else { p.x = back * 12; p.z = 6; }
      p.vx = p.vz = 0; p.face = t.dir > 0 ? 0 : Math.PI; p.stun = 0;
    }
  }
  Object.assign(ball, createBall());
  const taker = teams[toTeam].players.find((p) => p.role === 'attacker');
  ball.x = taker.x + teams[toTeam].dir * 0.7;
  ball.owner = taker; ball.lastTouch = toTeam;
  return taker;
}

// GPC-5: match clock with half-time switch. tick returns 'half', 'end' or null.
export function createClock() { return { half: 1, t: 0 }; }
export function tickClock(c, dt, teams) {
  if (c.half > 2) return null;
  c.t += dt;
  if (c.t < TUNING.halfTime) return null;
  if (c.half === 1) {
    c.half = 2; c.t = 0;
    for (const t of teams) t.dir = -t.dir; // switch ends
    return 'half';
  }
  c.half = 3;
  return 'end';
}

// Shot velocity toward a target with power 0..1, lift 0..1 and curve -1..1.
export function shotVelocity(fromX, fromZ, toX, toZ, power, lift = 0.15, mult = 1) {
  const T = TUNING;
  const s = (T.shotMin + (T.shotMax - T.shotMin) * power) * mult;
  const dx = toX - fromX, dz = toZ - fromZ, d = Math.hypot(dx, dz) || 1;
  return { vx: (dx / d) * s, vz: (dz / d) * s, vy: 2 + lift * 7 * power };
}

// Tackle from behind: the tackler is behind the ball carrier's facing direction (gives a free kick).
export function fromBehind(tackler, carrier) {
  const a = Math.atan2(tackler.z - carrier.z, tackler.x - carrier.x);
  let d = a - carrier.face; d = Math.atan2(Math.sin(d), Math.cos(d));
  return Math.abs(d) > (Math.PI * 2) / 3;
}

// Where the ball will cross the keeper's line (x = lineX), or null if it isn't heading there.
export function predictCross(b, lineX) {
  if (Math.abs(b.vx) < 0.5 || Math.sign(lineX - b.x) !== Math.sign(b.vx)) return null;
  const t = (lineX - b.x) / b.vx;
  return { z: b.z + b.vz * t, t };
}

export const upgradeCost = (k, lv) => TUNING.upgrades[k].costs[lv] ?? Infinity;
// Leaderboard score for a finished match (goals + winning margin).
export const matchScore = (gf, ga) => gf * 100 + Math.max(0, gf - ga) * 50;
export const coinsFor = (gf, ga) => 20 + gf * 15 + (gf > ga ? 50 : gf === ga ? 20 : 0);
