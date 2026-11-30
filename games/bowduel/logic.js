// Bow Duel rules: arrow flight, ragdolls, damage, bot aim, upgrades. Pure: no DOM.
export const TUNING = {
  gravity: 900,            // world units / s^2 (y grows downward)
  arrowSpeedMax: 1250,
  arrowSpeedMin: 350,
  maxDrag: 160,            // CSS px of pull for full power
  baseHp: 100,
  baseDamage: 26,
  headMult: 2,
  limbMult: 0.7,
  reload: 0.55,            // s between player shots
  coinsPerKill: 10,
  coinsPerWave: 4,         // extra coins per wave number
  headshotBonus: 5,
  upgrades: {
    hp:     { name: 'Max HP',      max: 5, costs: [20, 40, 70, 110, 160], per: 25 },
    damage: { name: 'Arrow damage', max: 5, costs: [25, 45, 75, 115, 170], per: 6 },
    multi:  { name: 'Multi-arrow', max: 2, costs: [120, 260], per: 1 },
    heal:   { name: 'Heal per wave', max: 5, costs: [15, 30, 55, 85, 120], per: 0.1 },
  },
  // Arrow types are unlocked with coins and chosen on the hub.
  arrows: [
    { id: 'wood',    name: 'Wood',      cost: 0,   dmg: 1,    grav: 1,   color: '#d9b77a' },
    { id: 'heavy',   name: 'Heavy',     cost: 90,  dmg: 1.5,  grav: 1.5, color: '#9aa3b5', knock: 2 },
    { id: 'fire',    name: 'Fire',      cost: 160, dmg: 0.8,  grav: 1,   color: '#ff7a2a', burn: 6 },
    { id: 'blast',   name: 'Blast',     cost: 260, dmg: 0.9,  grav: 1.1, color: '#ff3355', splash: 70 },
  ],
  bot: {
    aimError: { easy: 0.2, normal: 0.11, hard: 0.055 }, // radians at wave 1
    errorDecay: 0.07,          // fraction removed per wave
    minErrorFactor: 0.25,
    cooldown: { easy: 3.1, normal: 2.3, hard: 1.6 },
    cooldownDecay: 0.05,
  },
};

// Enemy archer looks by wave. A boss appears every 5th wave. Each tier adds armour and gear.
// color = tunic, pants = legs, hat = headgear, armor 0..3 = plates drawn, cape = cloth behind.
export const ENEMIES = [
  { name: 'Recruit', skin: '#e8b48a',  color: '#9a7350', pants: '#4a3a2c', hat: 'cap',    armor: 0, hp: 70,  dmg: 14 },
  { name: 'Hunter', skin: '#c98e62',   color: '#3f6b3a', pants: '#3a3328', hat: 'hood',   armor: 0, cape: '#2f5530', hp: 90,  dmg: 17 },
  { name: 'Veteran', skin: '#f0c39a',  color: '#5a6878', pants: '#2f3540', hat: 'helmet', armor: 1, hp: 115, dmg: 20 },
  { name: 'Champion', skin: '#d9a074', color: '#9a2f34', pants: '#3a2a2a', hat: 'plume',  armor: 2, cape: '#7a1f2a', trim: '#e6b84a', hp: 140, dmg: 23 },
  { name: 'Warlord', skin: '#a08c88',  color: '#433a4c', pants: '#26222c', hat: 'horns',  armor: 3, cape: '#6a1820', trim: '#d9573a', hp: 260, dmg: 28, boss: true },
];

export const CONTENT = {
  modes: 2, enemyTypes: ENEMIES.length, upgradeTracks: 4, upgradeLevels: 5, unlocks: TUNING.arrows.length - 1,
  callouts: ['HEADSHOT!', 'WAVE CLEARED', 'BOSS WAVE', 'DOUBLE KILL', 'NEW BEST'],
};
export const FEEDBACK = { arrowHit: ['particles', 'float-number', 'ragdoll-stagger', 'flash'], headshot: ['particles', 'callout', 'shake', 'ragdoll-stagger', 'hit-stop', 'helmet-pop'], death: ['ragdoll-collapse', 'particles', 'callout', 'slow-mo', 'arrow-pin'] };

export function enemyForWave(wave) {
  if (wave % 5 === 0) {
    const b = ENEMIES[4];
    return { ...b, hp: b.hp + wave * 12, dmg: b.dmg + wave };
  }
  const t = ENEMIES[Math.min(3, Math.floor((wave - 1) / 3))];
  return { ...t, hp: t.hp + wave * 6, dmg: t.dmg + Math.floor(wave / 2) };
}

export const upgradeCost = (key, level) => TUNING.upgrades[key].costs[level] ?? Infinity;

export function playerStats(up = {}) {
  const U = TUNING.upgrades;
  return {
    hp: TUNING.baseHp + (up.hp || 0) * U.hp.per,
    damage: TUNING.baseDamage + (up.damage || 0) * U.damage.per,
    arrows: 1 + (up.multi || 0),
    heal: (up.heal || 0) * U.heal.per,
  };
}

export function damageFor(part, base) {
  if (part === 'head') return base * TUNING.headMult;
  if (part === 'limb') return base * TUNING.limbMult;
  return base;
}

// Exact constant-acceleration step, so flight matches the analytic parabola (GBW-1).
export function stepArrow(a, dt, g = TUNING.gravity) {
  a.x += a.vx * dt;
  a.y += a.vy * dt + 0.5 * g * dt * dt;
  a.vy += g * dt;
}
export const arrowAt = (x0, y0, vx, vy, t, g = TUNING.gravity) => ({ x: x0 + vx * t, y: y0 + vy * t + 0.5 * g * t * t });

export function botAimError(wave, difficulty) {
  const B = TUNING.bot;
  return B.aimError[difficulty] * Math.max(B.minErrorFactor, 1 - B.errorDecay * (wave - 1));
}
export function botCooldown(wave, difficulty) {
  const B = TUNING.bot;
  return B.cooldown[difficulty] * Math.max(0.5, 1 - B.cooldownDecay * (wave - 1));
}

// Launch angle (radians, y-down screen space) to hit (dx, dy) at speed v. Returns null if out of reach.
export function solveAngle(dx, dy, v, g = TUNING.gravity) {
  const up = -dy, ax = Math.abs(dx);
  const disc = v ** 4 - g * (g * ax * ax + 2 * up * v * v);
  if (disc < 0) return null;
  const th = Math.atan((v * v - Math.sqrt(disc)) / (g * ax)); // low arc
  const vx = Math.cos(th) * v * Math.sign(dx || 1), vy = -Math.sin(th) * v;
  return Math.atan2(vy, vx);
}

// ---------- Ragdoll (verlet) ----------
// Points: 0 head, 1 neck, 2 hip, 3 bowElbow, 4 bowHand, 5 drawElbow, 6 drawHand, 7 frontKnee, 8 frontFoot, 9 backKnee, 10 backFoot, 11 chest
export const BONES = [[0, 1], [1, 11], [11, 2], [1, 3], [3, 4], [1, 5], [5, 6], [2, 7], [7, 8], [2, 9], [9, 10]];
export const HEAD_R = 12;
const TORSO_R = 9.5, LIMB_R = 6;

// Standing pose relative to hip, facing +1 (right) or -1. aim: bow-arm angle; draw 0..1; hurt 0..1 flinches back.
export function poseOffsets(facing, aim, draw = 0, hurt = 0) {
  const f = facing, ax = Math.cos(aim), ay = Math.sin(aim);
  const upx = ax < 0 ? -ay : ay, upy = -Math.abs(ax); // perpendicular to the aim, pointing up
  const lean = -hurt * 9 * f, sx = lean * 0.7, sy = -48 + hurt * 3;
  return [
    [2 * f + lean, -64 + hurt * 3], [sx, sy], [0, 0],
    [sx + ax * 15.5, sy + ay * 15.5], [sx + ax * 31, sy + ay * 31],                                  // bow arm, straight
    [sx + ax * (12 - 23 * draw) + upx * (2 + 3 * draw), sy + ay * (12 - 23 * draw) + upy * (2 + 3 * draw)], // drawing elbow flares back
    [sx + ax * (24 - 23 * draw), sy + ay * (24 - 23 * draw)],                                       // string hand to the chin
    [9 * f, 19 + hurt * 2], [15 * f, 39], [-6 * f, 20 + hurt * 2], [-15 * f, 39],                   // archer's stance
    [lean * 0.35, -24 + hurt * 1.5],
  ];
}

export function createRagdoll(x, y, facing = 1) {
  const off = poseOffsets(facing, facing > 0 ? 0 : Math.PI);
  const pts = off.map(([dx, dy]) => ({ x: x + dx, y: y + dy, ox: x + dx, oy: y + dy }));
  const len = (a, b) => Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y);
  const sticks = BONES.map(([a, b]) => [a, b, len(a, b)]);
  // Push-apart limits so limp limbs fold like joints, not hinges of string.
  const limits = [
    [2, 8, (len(2, 7) + len(7, 8)) * 0.55], [2, 10, (len(2, 9) + len(9, 10)) * 0.55],
    [1, 4, (len(1, 3) + len(3, 4)) * 0.4], [1, 6, (len(1, 5) + len(5, 6)) * 0.4],
    [0, 11, len(0, 11) * 0.85], [1, 2, len(1, 2) * 0.82],
  ];
  return { pts, sticks, limits, pins: [], facing, alive: true, anchor: { x, y } };
}

// Wall-aware ground clamp: a point that ends up inside raised ground (a tower) is pushed back out sideways.
function clampGround(p, ground) {
  const gy = ground(p.x);
  if (p.y <= gy) return 0;
  if (p.y > gy + 6) { // deep inside raised ground = hit its wall: push out to the nearest side
    for (let d = 2; d < 140; d += 2) {
      const sg = ground(p.x - d) > p.y ? -1 : ground(p.x + d) > p.y ? 1 : 0;
      if (sg) { // bisect to the wall face so a body resting against it does not buzz
        let lo = d - 2, hi = d;
        for (let i = 0; i < 8; i++) { const m = (lo + hi) / 2; if (ground(p.x + sg * m) > p.y) hi = m; else lo = m; }
        p.x += sg * hi; p.ox = p.x; return 2; // wall contact
      }
    }
  }
  p.y = gy;
  return 1; // ground contact
}

// Inverse masses: heavy hips and chest, light hands and feet, so blows swing limbs and drag the trunk.
const INV = [1 / 1.5, 1 / 2, 1 / 3, 1, 1, 1, 1, 1 / 1.2, 1, 1 / 1.2, 1, 1 / 2.5];
function solve(A, B, wa, wb, d0, dx, dy, target) {
  const k = (d0 - target) / d0 / (wa + wb);
  A.x += dx * k * wa; A.y += dy * k * wa; B.x -= dx * k * wb; B.y -= dy * k * wb;
}

// One fixed step. pose: offsets array or null (dead = limp). ground(x) returns ground y at x.
// Limp bodies fall heavier, slide with friction and go to sleep once still, so corpses settle with no jitter.
export function stepRagdoll(r, dt, { gravity = TUNING.gravity, pose = null, poseK = 0.22, ground = () => 1e9, damping = pose ? 0.985 : 0.995 } = {}) {
  const P = r.pts;
  if (!pose && r.asleep) return;
  for (const p of P) {
    const vx = (p.x - p.ox) * damping, vy = (p.y - p.oy) * damping;
    p.ox = p.x; p.oy = p.y;
    p.x += vx; p.y += vy + gravity * dt * dt * (pose ? 0.2 : 1.3);
  }
  if (pose) {
    // Muscles: pull each point toward the pose; the hip is pulled toward the anchor.
    const hip = P[2];
    hip.x += (r.anchor.x - hip.x) * poseK; hip.y += (r.anchor.y - hip.y) * poseK;
    P.forEach((p, i) => {
      if (i === 2) return;
      p.x += (hip.x + pose[i][0] - p.x) * poseK;
      p.y += (hip.y + pose[i][1] - p.y) * poseK;
    });
  } else {
    // Knees only bend forward, relative to the torso's own facing.
    const n = P[1], h = P[2], tl = Math.hypot(n.x - h.x, n.y - h.y) || 1;
    const fx = -((n.y - h.y) / tl) * r.facing, fy = ((n.x - h.x) / tl) * r.facing;
    for (const [k, ft] of [[7, 8], [9, 10]]) {
      const K = P[k], F = P[ft], d = (K.x - (h.x + F.x) / 2) * fx + (K.y - (h.y + F.y) / 2) * fy;
      if (d < 0) { K.x -= fx * d * 0.5; K.y -= fy * d * 0.5; }
    }
  }
  for (const [a, b, min] of r.limits || []) {
    const A = P[a], B = P[b], dx = B.x - A.x, dy = B.y - A.y, d = Math.hypot(dx, dy) || 1e-6;
    if (d < min) solve(A, B, INV[a], INV[b], d, dx, dy, min);
  }
  const touch = new Array(P.length).fill(0);
  for (let it = 0; it < 8; it++) {
    for (const [a, b, L] of r.sticks) {
      const A = P[a], B = P[b], dx = B.x - A.x, dy = B.y - A.y;
      solve(A, B, INV[a], INV[b], Math.hypot(dx, dy) || 1e-6, dx, dy, L);
    }
    P.forEach((p, i) => { const c = clampGround(p, ground); if (c) touch[i] = c; });
  }
  // friction once per step, then pins last so nothing fights them afterwards
  const grounded = touch.some(Boolean) || r.pins.length > 0; // a pin counts as contact
  P.forEach((p, i) => {
    if (touch[i] === 1) { // static friction locks slow contacts, kinetic friction lets real slides finish quickly
      const vx = p.x - p.ox;
      p.ox = Math.abs(vx) < 0.6 ? p.x : p.ox + vx * 0.5;
      const vy = p.y - p.oy;
      if (!pose && vy > 3) { p.oy = p.y + vy * 0.3; r.impact = Math.max(r.impact || 0, vy); } // hard landing bounces
      else if (vy > 0) p.oy = p.y;
    } else if (touch[i] === 2) { // rough stone wall: same friction, along the wall
      const vy = p.y - p.oy;
      p.oy = Math.abs(vy) < 0.6 ? p.y : p.oy + vy * 0.5;
    } else if (grounded && !pose) { p.ox += (p.x - p.ox) * 0.12; p.oy += (p.y - p.oy) * 0.12; } // body in contact loses energy fast
  });
  for (const pin of r.pins) { const p = P[pin.i]; p.x = pin.x; p.y = pin.y; p.ox = p.x; p.oy = p.y; }
  for (const p of P) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) { p.x = r.anchor.x; p.y = r.anchor.y; p.ox = p.x; p.oy = p.y; }
  }
  if (!pose) {
    // Soft settle: once lying in contact for 0.3 s, ease velocity out over 0.5 s (x1.0 -> x0.8 per step),
    // then sleep only when truly still, so a body never freezes mid-motion. Hard cap 4 s.
    r.limp = (r.limp || 0) + dt;
    r.lying = grounded ? (r.lying || 0) + dt : Math.max(0, (r.lying || 0) - dt);
    const k = 1 - 0.2 * Math.max(0, Math.min(1, (r.lying - 0.3) / 0.5));
    let v = 0;
    for (const p of P) { p.ox = p.x - (p.x - p.ox) * k; p.oy = p.y - (p.y - p.oy) * k; v = Math.max(v, Math.abs(p.x - p.ox), Math.abs(p.y - p.oy)); }
    r.still = v < 0.12 ? (r.still || 0) + dt : 0;
    if (r.still > 0.3 || r.limp > 4) { r.asleep = true; for (const p of P) { p.ox = p.x; p.oy = p.y; } }
  } else r.asleep = false;
}

export function impulse(r, idx, ix, iy) {
  const p = r.pts[idx];
  r.asleep = false; r.still = 0; r.lying = 0; if (r.limp > 3) r.limp = 3;
  p.ox -= ix; p.oy -= iy;
}

// Verlet velocity is stored as a displacement per step; slow motion rescales it (k < 1 slows, 1/k restores).
export function scaleVelocity(r, k) {
  if (r.asleep) return;
  for (const p of r.pts) { p.ox = p.x - (p.x - p.ox) * k; p.oy = p.y - (p.y - p.oy) * k; }
}

function segDist2(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  const cx = ax + dx * t, cy = ay + dy * t;
  return [(px - cx) ** 2 + (py - cy) ** 2, t];
}

// Arrow tip vs body. Returns { part, idx, bone, t } (bone index into BONES, t along it) or null.
export function hitTest(r, x, y) {
  const P = r.pts, h = P[0];
  if ((x - h.x) ** 2 + (y - h.y) ** 2 < HEAD_R ** 2) return { part: 'head', idx: 0, bone: 0, t: 0 };
  for (const bone of [1, 2]) {
    const [a, b] = BONES[bone];
    const d = segDist2(x, y, P[a].x, P[a].y, P[b].x, P[b].y);
    if (d[0] < TORSO_R ** 2) return { part: 'body', idx: d[1] < 0.5 ? a : b, bone, t: d[1] };
  }
  for (let i = 3; i < BONES.length; i++) {
    const [a, b] = BONES[i];
    const d = segDist2(x, y, P[a].x, P[a].y, P[b].x, P[b].y);
    if (d[0] < LIMB_R ** 2) return { part: 'limb', idx: b, bone: i, t: d[1] };
  }
  return null;
}

export const coinsForKill = (wave, head) => TUNING.coinsPerKill + wave * TUNING.coinsPerWave + (head ? TUNING.headshotBonus : 0);
