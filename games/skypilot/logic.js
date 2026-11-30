// Sky Pilot rules: arcade flight model, landings, rings, missions, island terrain. Pure: no DOM, no Three.js.
import { mulberry32 } from '../../lib/rng.js';
import { clamp } from '../../lib/vec.js';

export const TUNING = {
  g: 9.81,
  maxTouchdownVs: 3.2,     // m/s sink rate allowed at touchdown (GSP-2)
  maxTouchdownRoll: 0.3,   // rad
  crashSpeedTerrain: 12,   // m/s: touching terrain off-runway faster than this is a crash
  pitchRate: 0.9, rollRate: 2.6, maxRoll: 1.2, maxPitch: 0.6, // bank 1.2 rad: ~80 m turn radius at cruise, rings are passable
  stallDrop: 0.35,         // rad/s nose drop while stalled
  stallRecover: 0.25,      // rad/s nose-up once flying speed is back after a stall (hands off)
  pathPull: 2.0,           // how quickly vertical speed follows the nose
  flapStall: 0.85, flapDrag: 0.6, gearDrag: 0.35,
  maxExcessLift: 1.0,      // m/s^2 of lift above weight that can turn into climb at zero pitch
  groundFriction: 0.6, wheelBrake: 6,
  worldSize: 3000, terrainRes: 128,
};

export const PLANES = [
  { id: 'prop', name: 'Light Prop', stall: 22, thrust: 9,  cd: 0.0034, color: 0xffffff, accent: 0xe63946, unlock: 0 },
  { id: 'jet',  name: 'Jet',        stall: 42, thrust: 27, cd: 0.0026, color: 0xd9dde6, accent: 0x1d4ed8, unlock: 5 },
];
// Lift coefficient chosen so lift equals weight at 1.3 x stall speed, flaps up, wings level.
export const liftCoeff = (pl) => TUNING.g / (1.3 * pl.stall) ** 2;

export const RUNWAYS = {
  A: { x: -700, z: 300, yaw: 0, len: 1100, wid: 40, name: 'Airport A', pad: [150, 200] }, // pad: flat margin [along, across] for apron and hangars
  B: { x: 750, z: -600, yaw: Math.PI / 2, len: 520, wid: 30, name: 'Airport B', pad: [120, 150] },
};

export const MISSIONS = [
  { name: 'First flight',   brief: 'Take off, climb to 120 m, then fly the 3 rings.', start: 'A', steps: [{ t: 'alt', h: 120 }, { t: 'rings', set: 3 }] },
  { name: 'Ring practice',  brief: 'Fly through all 6 rings.', start: 'air', steps: [{ t: 'rings', set: 0 }] },
  { name: 'Visit B',        brief: 'Land on the runway at Airport B.', start: 'airB', steps: [{ t: 'land', rw: 'B' }] },
  { name: 'Ring sprint',    brief: '8 rings in 120 seconds.', start: 'air', steps: [{ t: 'rings', set: 1, time: 120 }] },
  { name: 'Crosswind',      brief: 'Land at A in a strong crosswind.', start: 'airA', wind: 7, steps: [{ t: 'land', rw: 'A' }] },
  { name: 'Short field',    brief: 'Land on short runway B and stop.', start: 'airB', steps: [{ t: 'land', rw: 'B', stop: true }] },
  { name: 'Departure',      brief: 'Take off, then fly the 6 rings.', start: 'A', steps: [{ t: 'alt', h: 100 }, { t: 'rings', set: 0 }] },
  { name: 'Delivery',       brief: 'Fly the rings, then land at B.', start: 'air', steps: [{ t: 'rings', set: 2 }, { t: 'land', rw: 'B' }] },
  { name: 'Storm run',      brief: 'Timed rings, then a crosswind landing at A.', start: 'air', wind: 6, steps: [{ t: 'rings', set: 1, time: 130 }, { t: 'land', rw: 'A' }] },
  { name: 'Grand tour',     brief: 'Take off at A, fly the rings, land at B.', start: 'A', steps: [{ t: 'alt', h: 120 }, { t: 'rings', set: 0 }, { t: 'land', rw: 'B' }] },
];
export const RING_SETS = [
  // Gentle courses: at most 36 degrees per leg, legs of ~500 m, first ring 400+ m from where it is entered (unit-tested),
  // so even a shallow-banking pilot can line up for the next ring.
  [[-450, 180, 850], [-82, 200, 1159], [391, 190, 1242], [842, 180, 1078], [1151, 170, 710], [1234, 160, 237]], // clockwise arc along the north and east coast
  [[-959, 210, -50], [-804, 230, 426], [-400, 220, 719], [100, 200, 719], [504, 230, 426], [659, 240, -50], [504, 210, -526], [100, 200, -819]], // 8 sides of a decagon around the peaks
  [[-500, 200, -230], [80, 210, -75], [678, 190, -127]], // a gentle line south of the peaks toward Airport B
  [[-600, 190, 960], [-303, 215, 1228], [94, 240, 1277]], // mission 1: straight ahead of runway A, then two gentle right turns
];

export const CONTENT = {
  missions: MISSIONS.length, planes: PLANES.length, unlocks: MISSIONS.length - 1 + 1, upgradeTracks: 0, upgradeLevels: 0, enemyTypes: 3,
  callouts: ['RING!', 'STALL', 'NICE LANDING', 'MISSION COMPLETE', 'TOO FAST'],
};
export const FEEDBACK = { ring: ['particles', 'callout', 'float-number'], crash: ['particles', 'shake', 'flash', 'callout'], landing: ['particles', 'callout'] };

export function createPlane(pl, x, y, z, yaw, speed = 0) {
  return { x, y, z, yaw, pitch: 0, roll: 0, speed, vy: 0, flaps: 0, gear: 1, onGround: y <= 0.01, crashed: false, stalled: false, plane: pl };
}

// One fixed physics step (GSP-4: only ever called at 1/60 s). ground(x, z) gives terrain height.
export function stepPlane(p, input, dt, ground = () => 0, wind = 0) {
  const T = TUNING, pl = p.plane;
  if (p.crashed) return p;
  p.roll += (clamp(input.roll, -1, 1) * T.maxRoll - p.roll) * Math.min(1, T.rollRate * dt);
  p.pitch = clamp(p.pitch + clamp(input.pitch, -1, 1) * T.pitchRate * dt, p.onGround ? 0 : -T.maxPitch, T.maxPitch);
  p.stalled = !p.onGround && p.speed < stallSpeed(p);
  if (p.stalled) { p.pitch = Math.max(-T.maxPitch, p.pitch - T.stallDrop * dt); p.recover = true; }
  else if (p.recover) { // gentle auto-recovery after a stall: the nose eases back up unless the pilot takes over
    if (Math.abs(input.pitch) > 0.05 || p.pitch >= -0.04) p.recover = false;
    else p.pitch = Math.min(-0.04, p.pitch + T.stallRecover * dt);
  }
  const drag = pl.cd * (1 + p.flaps * T.flapDrag + p.gear * T.gearDrag) * p.speed * p.speed;
  let acc = input.throttle * pl.thrust - drag - T.g * Math.sin(p.pitch);
  if (p.onGround) acc -= T.groundFriction + (input.throttle < 0.05 ? T.wheelBrake : 0);
  p.speed = Math.max(0, p.speed + acc * dt);
  const lift = liftAccel(p);
  const flying = Math.min(1, (p.speed / pl.stall) ** 4);
  const target = p.speed * Math.sin(p.pitch) * flying;
  // Excess lift is capped so pitch sets the climb and throttle sets the speed (level cruise sits near 0 degrees);
  // with flaps down there is no excess at all, so flaps never make the plane balloon upward.
  p.vy += (clamp(lift - T.g, -T.g, p.flaps ? 0 : T.maxExcessLift) + (target - p.vy) * T.pathPull) * dt;
  if (!p.onGround || p.speed > pl.stall * 0.9) p.yaw -= (T.g * Math.tan(p.roll) / Math.max(p.speed, 12)) * dt * (p.onGround ? 0 : 1);
  if (p.onGround) { p.yaw -= clamp(input.roll, -1, 1) * 0.5 * dt * Math.min(1, p.speed / 10); p.roll = 0; }
  const hs = p.speed * Math.cos(p.pitch);
  p.x += Math.sin(p.yaw) * hs * dt + wind * dt * (p.onGround ? 0 : 1);
  p.z += Math.cos(p.yaw) * hs * dt;
  p.y += p.vy * dt;
  const gy = ground(p.x, p.z);
  if (p.y <= gy) {
    p.touchdownVs = -p.vy;
    p.y = gy;
    if (p.vy < 0) p.vy = 0;
    p.onGround = true;
  } else if (p.y > gy + 0.5) p.onGround = false;
  return p;
}

// Flaps lower the stall speed (and add drag) instead of adding lift.
export const stallSpeed = (p) => p.plane.stall * (p.flaps ? TUNING.flapStall : 1);

export function liftAccel(p) {
  const pl = p.plane;
  const k = Math.cos(p.roll * 0.62); // arcade: steep banks only sink gently
  let l = liftCoeff(pl) * p.speed * p.speed * k;
  if (p.flaps) l = Math.max(l, Math.min(TUNING.g * k, l / TUNING.flapStall ** 2)); // flaps: weight is carried down to a lower stall speed, never more
  if (p.speed < stallSpeed(p)) l *= 0.5;
  return l;
}

// GSP-2: a landing counts only if sink rate, gear and runway all check out.
export function touchdownOk({ vs, gear, onRunway, roll = 0 }) {
  return vs < TUNING.maxTouchdownVs && gear === 1 && onRunway && Math.abs(roll) < TUNING.maxTouchdownRoll;
}

export function onRunway(rw, x, z) {
  const dx = x - rw.x, dz = z - rw.z;
  const c = Math.cos(rw.yaw), s = Math.sin(rw.yaw);
  const along = dx * s + dz * c, across = dx * c - dz * s;
  return Math.abs(along) <= rw.len / 2 && Math.abs(across) <= rw.wid / 2;
}

// GSP-3: true when the segment a->b crosses the ring's plane inside its radius. Ring faces along `yaw`.
export function ringCrossed(a, b, ring) {
  const nx = Math.sin(ring.yaw), nz = Math.cos(ring.yaw);
  const da = (a.x - ring.x) * nx + (a.z - ring.z) * nz;
  const db = (b.x - ring.x) * nx + (b.z - ring.z) * nz;
  if (da === db || Math.sign(da) === Math.sign(db)) return false;
  const t = da / (da - db);
  const px = a.x + (b.x - a.x) * t, py = a.y + (b.y - a.y) * t, pz = a.z + (b.z - a.z) * t;
  return Math.hypot(px - ring.x, py - ring.y, pz - ring.z) <= ring.r;
}

// Each ring faces along the leg flown into it (from the previous ring, or from where the course is entered), so a
// plane flying straight at it gets the full opening; the turn to the next ring happens after the pass.
// from = { x, z } where the course is entered (the plane's position when the ring step starts).
export function buildRings(set, from = null) {
  const pts = RING_SETS[set];
  const bearing = (a, b) => Math.atan2(b[0] - a[0], b[2] - a[2]);
  return pts.map(([x, y, z], i) => {
    const prev = i ? pts[i - 1] : from ? [from.x, 0, from.z] : null, next = pts[i + 1];
    const yaw = prev ? bearing(prev, pts[i]) : bearing(pts[i], next);
    return { x, y, z, yaw, r: 26, done: false };
  });
}

// Island heightmap: seeded value noise under a radial mask, flattened at both runways.
export function makeTerrain(seed = 3) {
  const N = TUNING.terrainRes, S = TUNING.worldSize, r = mulberry32(seed);
  const octave = (G) => {
    const grid = Array.from({ length: G * G }, () => r());
    return (u, v) => {
      const x = u * (G - 1), y = v * (G - 1), i = Math.min(G - 2, Math.floor(x)), j = Math.min(G - 2, Math.floor(y)), fx = x - i, fy = y - j;
      const sm = (t) => t * t * (3 - 2 * t);
      const a = grid[j * G + i], b = grid[j * G + i + 1], c = grid[(j + 1) * G + i], d = grid[(j + 1) * G + i + 1];
      return a + (b - a) * sm(fx) + (c - a) * sm(fy) + (a - b - c + d) * sm(fx) * sm(fy);
    };
  };
  const noise = octave(9), detail = octave(29), coast = octave(13);
  const h = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = i / (N - 1), v = j / (N - 1), x = (u - 0.5) * S, z = (v - 0.5) * S;
    const a = Math.atan2(z, x);
    // wobbly coastline: bays and headlands instead of a round blob
    const d = Math.hypot(x, z) / (S * 0.42) * (1 + 0.07 * Math.sin(3 * a + 1) + 0.05 * Math.sin(7 * a + 2) + (coast(u, v) - 0.5) * 0.3);
    const mask = clamp(1 - d * d, -1, 1);
    const ridge = 1 - Math.abs(detail(u, v) * 2 - 1);
    let y = mask * (30 + noise(u, v) * 170 * Math.max(0, mask) + ridge * 45 * Math.max(0, mask)) - 12;
    for (const rw of Object.values(RUNWAYS)) {
      const dx = x - rw.x, dz = z - rw.z, c = Math.cos(rw.yaw), s = Math.sin(rw.yaw);
      const along = Math.abs(dx * s + dz * c) - rw.len / 2 - rw.pad[0], across = Math.abs(dx * c - dz * s) - rw.wid / 2 - rw.pad[1];
      const k = clamp(Math.max(along, across) / 200, 0, 1);
      y = 8 * (1 - k) + y * k;
      // approach corridor: terrain under the glide path into the landing end stays at least 25 m below it
      const al = dx * s + dz * c, ac = Math.abs(dx * c - dz * s), dist = -rw.len / 2 - al;
      if (dist > -50 && dist < 1900) {
        const cap = Math.max(8, 8 + dist * APPROACH.slope - 25), ks = clamp((ac - 75) / 150, 0, 1), ke = clamp((dist - 1750) / 150, 0, 1);
        if (y > cap) y = cap + (y - cap) * Math.max(ks, ke);
      }
    }
    h[j * N + i] = y;
  }
  const height = (x, z) => {
    const u = clamp((x / S + 0.5) * (N - 1), 0, N - 1.001), v = clamp((z / S + 0.5) * (N - 1), 0, N - 1.001);
    const i = Math.floor(u), j = Math.floor(v), fx = u - i, fy = v - j;
    const a = h[j * N + i], b = h[j * N + i + 1], c = h[(j + 1) * N + i], d = h[(j + 1) * N + i + 1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  return { N, S, h, height };
}

// Approach start for the landing missions: on a ~3.5 degree path to a point 300 m past the threshold, trimmed so the
// plane holds that path hands-off (gear up, throttle 0.35, nose 0.06 rad down).
export const APPROACH = { dist: 1400, slope: 0.061, throttle: 0.35, pitch: -0.06, speedK: 1.4 };
export function approachPlane(pl, rw) {
  const back = rw.len / 2 + APPROACH.dist, h = (APPROACH.dist + 300) * APPROACH.slope;
  const p = createPlane(pl, rw.x - Math.sin(rw.yaw) * back, 8 + h, rw.z - Math.cos(rw.yaw) * back, rw.yaw, pl.stall * APPROACH.speedK);
  p.gear = 0; p.pitch = APPROACH.pitch;
  return p;
}

export const missionCoins = (i, stars) => 40 + i * 15 + stars * 20;
export const unlockedPlanes = (done) => PLANES.filter((p) => done >= p.unlock);
