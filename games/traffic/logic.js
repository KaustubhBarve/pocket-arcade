// Traffic Rush rules: car physics, traffic spawner, near misses, crashes, time attack. Pure: no DOM.
export const TUNING = {
  lanes: 4,
  laneWidth: 3.6,
  nearMiss: 2.0,           // m of side gap that counts as a near miss (GTR-1); adjacent-lane passes (1.4-1.7 m) count
  nearMissScore: 120,
  hitInset: 0.15,          // m shaved off each side of the crash boxes
  nitroPerMiss: 0.18,
  nitroDrain: 0.28,        // per second while boosting
  nitroBoost: 1.35,        // top speed multiplier
  brake: 26,               // m/s^2
  spawnAhead: 220,
  rowGap: [20, 32],        // m between traffic rows, shrinks with distance
  firstRow: 28,            // m ahead of the start line: traffic is in view from the first second
  startSpeed: 22,          // m/s at the start of a run (~80 km/h)
  maxTraffic: 40,
  trafficSpeed: [14, 24],  // m/s for same-direction traffic
  checkpointEvery: 1500,   // m (time attack)
  startTime: 45,           // s
  checkpointBonus: [30, 28, 26, 24, 22, 20, 18],
  minBonus: 15,
  speedBonusAt: 33,        // m/s (~120 km/h): distance score doubles above this
};

export const CARS = [
  { id: 'coupe',  name: 'Coupe',  cost: 0,   top: 46, accel: 9,  handling: 11, nitro: 1.0, color: 0xd0141f, len: 4.3, wid: 1.9 },
  { id: 'muscle', name: 'Muscle', cost: 400, top: 52, accel: 11, handling: 10, nitro: 1.2, color: 0x1f3f8f, len: 4.7, wid: 2.0 },
  { id: 'hyper',  name: 'Hyper',  cost: 1200, top: 60, accel: 13, handling: 13, nitro: 1.4, color: 0xffb703, len: 4.5, wid: 2.0 },
];
export const UPGRADES = {
  speed:    { name: 'Top speed', max: 5, costs: [60, 110, 180, 270, 380], per: 0.05 },
  handling: { name: 'Handling',  max: 5, costs: [50, 90, 150, 230, 330], per: 0.08 },
  nitro:    { name: 'Nitro',     max: 5, costs: [50, 90, 150, 230, 330], per: 0.12 },
};
// Traffic models (sizes match the meshes in cars.js). colors omitted = general car palette. w = spawn weight.
export const TRAFFIC = [
  { id: 'car',   len: 4.3, wid: 1.85, h: 1.45, w: 0.3 },
  { id: 'hatch', len: 3.9, wid: 1.8, h: 1.45, w: 0.17 },
  { id: 'suv',   len: 4.6, wid: 1.95, h: 1.8, w: 0.18 },
  { id: 'van',   len: 5.2, wid: 2.0, h: 2.25, w: 0.13, colors: [0xf4f4f2, 0xd9dadc, 0x264653, 0x9c2f2f] },
  { id: 'truck', len: 9.0, wid: 2.4, h: 3.6, w: 0.12, colors: [0xe76f51, 0x2a9d8f, 0xe9c46a, 0x1d3557] },
  { id: 'bus',   len: 11,  wid: 2.5, h: 3.1, w: 0.1, colors: [0xf4a261, 0xffd60a, 0xc1121f] },
];
export function pickTraffic(roll) {
  for (const t of TRAFFIC) { if (roll < t.w) return t; roll -= t.w; }
  return TRAFFIC[0];
}
export const TIMES = ['Day', 'Sunset', 'Night'];

export const CONTENT = {
  modes: 2, cars: CARS.length, unlocks: CARS.length - 1, upgradeTracks: 3, upgradeLevels: 5, enemyTypes: TRAFFIC.length, times: TIMES.length,
  callouts: ['NEAR MISS', 'COMBO x', 'CHECKPOINT', 'NITRO!', 'CRASH'],
};
export const FEEDBACK = { nearMiss: ['float-number', 'callout', 'particles'], crash: ['particles', 'shake', 'flash', 'callout', 'hit-stop', 'explosion'], nitro: ['particles', 'fov-kick'] };

export const laneX = (i) => (i - (TUNING.lanes - 1) / 2) * TUNING.laneWidth;
export const roadHalf = () => (TUNING.lanes * TUNING.laneWidth) / 2;

export function carStats(car, up = {}) {
  return {
    top: car.top * (1 + (up.speed || 0) * UPGRADES.speed.per),
    accel: car.accel,
    handling: car.handling * (1 + (up.handling || 0) * UPGRADES.handling.per),
    nitro: car.nitro * (1 + (up.nitro || 0) * UPGRADES.nitro.per),
    len: car.len, wid: car.wid,
  };
}
export const upgradeCost = (k, lv) => UPGRADES[k].costs[lv] ?? Infinity;

// GTR-3: axis-aligned box overlap on the road plane. Boxes: { x, z, wid, len } (centre + size).
// Boxes are inset by TUNING.hitInset per side so grazing paint reads as a near miss, not a wreck.
export function overlap(a, b) {
  const k = TUNING.hitInset * 2;
  return Math.abs(a.x - b.x) * 2 < a.wid + b.wid - k && Math.abs(a.z - b.z) * 2 < a.len + b.len - k;
}
// Side gap between two boxes (negative when overlapping sideways).
export const sideGap = (a, b) => Math.abs(a.x - b.x) - (a.wid + b.wid) / 2;

// GTR-1: call each step. Fires once per car, when the player passes it closely without contact.
export function checkNearMiss(player, car) {
  if (car.missed || car.hit) return false;
  const passed = player.z - player.len / 2 > car.z + car.len / 2;
  const prevBehind = car.prevRel === undefined || car.prevRel <= 0;
  car.prevRel = player.z - player.len / 2 - (car.z + car.len / 2);
  if (!passed || !prevBehind) return false;
  const gap = sideGap(player, car);
  if (gap >= -TUNING.hitInset * 2 && gap <= TUNING.nearMiss) { car.missed = true; return true; }
  return false;
}

// GTR-2: choose lanes for a traffic row; never all lanes. Two-way: lanes below lanes/2 are oncoming.
export function spawnRow(rnd, lanes = TUNING.lanes, density = 0.5) {
  const out = [];
  for (let i = 0; i < lanes; i++) if (rnd() < density) out.push(i);
  if (out.length >= lanes) out.splice(Math.floor(rnd() * out.length), 1);
  if (out.length === 0) out.push(Math.floor(rnd() * lanes));
  return out;
}
export const rowGap = (dist) => Math.max(TUNING.rowGap[0], TUNING.rowGap[1] - dist / 250);
export const density = (dist) => Math.min(0.62, 0.45 + dist / 15000);

// GTR-4: bonus seconds for checkpoint i (0-based).
export const checkpointBonus = (i) => TUNING.checkpointBonus[i] ?? TUNING.minBonus;

export function stepCar(p, input, stats, dt) {
  const top = stats.top * (input.nitro ? TUNING.nitroBoost : 1);
  if (input.brake) p.speed = Math.max(0, p.speed - TUNING.brake * dt);
  else if (p.speed < top) p.speed = Math.min(top, p.speed + stats.accel * (input.nitro ? 1.8 : 1) * dt * (1 - (p.speed / top) * 0.6));
  else p.speed = Math.max(top, p.speed - 8 * dt);
  const lat = stats.handling * Math.min(1, p.speed / 15);
  p.vx += (input.steer * lat - p.vx) * Math.min(1, dt * 8);
  p.x += p.vx * dt;
  const lim = roadHalf() - p.wid / 2 - 0.2;
  if (Math.abs(p.x) > lim) { p.x = Math.sign(p.x) * lim; p.vx = 0; p.scrape = true; } else p.scrape = false;
  p.z += p.speed * dt;
}

export const kmh = (ms) => Math.round(ms * 3.6);
export const distanceScore = (dz, speed) => dz * (speed > TUNING.speedBonusAt ? 2 : 1);
export const coinsFor = (score) => Math.floor(score / 150);
