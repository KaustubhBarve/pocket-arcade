// City Smash rules: voxel city, block support, tower collapse, destruction %, debris cap, chaos tiers. Pure: no DOM, no Three.js.
import { mulberry32, irange } from '../../lib/rng.js';

export const TUNING = {
  block: 2.5,              // m per voxel (one storey)
  lots: 8,                 // lots per side
  lotSize: 6,              // voxels per lot side
  street: 3,               // voxels between lots
  maxH: 28,
  collapseFrac: 0.25,      // a storey with this share of its footprint (or less) left gives way: everything above falls
  dashCollapseFrac: 0.35,  // a punch through the base is structural: a dash needs less of the storey gone
  maxDebris: 400,
  maxDefenders: 20,
  chaosPerBlock: 0.35,
  chaosDecay: 2,           // per second
  tiers: [0, 150, 400, 800], // chaos thresholds: police, helicopter, tank, jet (GCS-4)
  health: 100, regen: 4,
  speed: 24, boost: 2.2, dashSpeed: 72, dashTime: 0.34, dashRadius: 3.9, dashCooldown: 1.1,
  laserRange: 140, laserRate: 0.08, laserDepth: 3,
  challenges: [
    { pct: 25, time: 150, name: 'Wake-up call' },
    { pct: 50, time: 270, name: 'Rush hour' },
    { pct: 75, time: 390, name: 'Skyline down' },
    { pct: 100, time: 600, name: 'Clean slate' },
  ],
  dmgMult: { easy: 0.6, normal: 1, hard: 1.5 },
  upgrades: {
    dash:   { name: 'Dash radius',  max: 5, costs: [40, 80, 130, 200, 290], per: 0.6 },
    laser:  { name: 'Laser speed',  max: 5, costs: [40, 80, 130, 200, 290], per: 0.15 },
    health: { name: 'Max health',   max: 5, costs: [30, 60, 100, 150, 220], per: 25 },
  },
};

export const DEFENDERS = [
  { id: 'police', name: 'Police car', hp: 30,  speed: 15, range: 55, rate: 0.9, dmg: 2.2, alt: 0,  color: 0x1e3a8a },
  { id: 'heli',   name: 'Helicopter', hp: 60,  speed: 18, range: 70, rate: 0.7, dmg: 3.5, alt: 30, color: 0x334155 },
  { id: 'tank',   name: 'Tank',       hp: 140, speed: 7,  range: 85, rate: 2.2, dmg: 14, alt: 0,  color: 0x4d6b3a },
  { id: 'jet',    name: 'Jet',        hp: 80,  speed: 50, range: 100, rate: 1.6, dmg: 11, alt: 55, color: 0x6b7280 },
];

export const CONTENT = {
  buildings: 60, enemyTypes: DEFENDERS.length, challenges: TUNING.challenges.length, unlocks: TUNING.challenges.length - 1, upgradeTracks: 3, upgradeLevels: 5,
  callouts: ['TOWER DOWN!', 'CHAOS TIER', 'MEGA SMASH', 'TARGET REACHED', 'DEFENDER DOWN'],
};
export const FEEDBACK = { smash: ['particles', 'debris', 'shake', 'hit-stop'], laser: ['particles', 'molten-glow', 'debris'], collapse: ['dust', 'shockwave', 'shake', 'callout'], hurt: ['flash', 'shake', 'direction-arrow'], defender: ['explosion', 'callout', 'float-number'] };

export const pitchOf = () => TUNING.lotSize + TUNING.street;

export function buildCity(seed = 9) {
  const r = mulberry32(seed);
  const T = TUNING, pitch = pitchOf(), W = T.lots * pitch + T.street, H = T.maxH;
  const grid = new Int32Array(W * W * H).fill(-1); // voxel -> block index
  const blocks = [];
  const buildings = [];
  const parks = [];
  const palette = [0xd9d2c5, 0xc9d3dc, 0xb7c0c9, 0xe3d3bb, 0xcfb7a0, 0xbcc6cf, 0xe8dcc8, 0xa9b6c4, 0xd6c2b0, 0xc4ccd2];
  for (let li = 0; li < T.lots; li++) for (let lj = 0; lj < T.lots; lj++) {
    if (r() < 0.06) { parks.push([li, lj]); continue; } // a park instead of a building
    const fw = irange(r, 3, T.lotSize - 1), fd = irange(r, 3, T.lotSize - 1);
    const centre = 1 - Math.hypot(li - T.lots / 2 + 0.5, lj - T.lots / 2 + 0.5) / (T.lots * 0.72);
    const h = Math.max(4, Math.min(H, Math.round(3 + r() * 5 + Math.max(0, centre) ** 1.3 * 19)));
    const x0 = T.street + li * pitch + Math.floor((T.lotSize - fw) / 2), z0 = T.street + lj * pitch + Math.floor((T.lotSize - fd) / 2);
    const color = palette[Math.floor(r() * palette.length)];
    const b = { id: buildings.length, x0, z0, fw, fd, h, color, seed: r(), start: blocks.length, blocks: 0, alive: 0, lv: new Int16Array(h), down: false };
    for (let k = 0; k < h; k++) for (let i = 0; i < fw; i++) for (let j = 0; j < fd; j++) {
      const idx = blocks.length;
      blocks.push({ i: x0 + i, j: z0 + j, k, b: b.id, alive: true });
      grid[((k * W) + z0 + j) * W + x0 + i] = idx;
      b.blocks++; b.alive++; b.lv[k]++;
    }
    buildings.push(b);
  }
  return { W, H, grid, blocks, buildings, parks, total: blocks.length, destroyed: 0 };
}

export const cell = (c, i, j, k) => (i < 0 || j < 0 || k < 0 || i >= c.W || j >= c.W || k >= c.H ? -1 : c.grid[(k * c.W + j) * c.W + i]);
export const destructionPct = (c) => (c.destroyed / c.total) * 100; // GCS-1

// GCS-2: supported if on the ground, a block is underneath, or a side neighbour has a block underneath it.
export function isSupported(c, i, j, k) {
  if (k === 0) return true;
  if (cell(c, i, j, k - 1) >= 0) return true;
  for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (cell(c, i + di, j + dj, k) >= 0 && cell(c, i + di, j + dj, k - 1) >= 0) return true;
  return false;
}

function kill(c, id) {
  const bl = c.blocks[id];
  bl.alive = false;
  c.grid[(bl.k * c.W + bl.j) * c.W + bl.i] = -1;
  c.destroyed++;
  const b = c.buildings[bl.b]; // buildings are stored by id: O(1)
  b.alive--; b.lv[bl.k]--;
}

// Removes a block and returns every block that then falls (cascading). Removed blocks count as destroyed.
export function removeBlock(c, idx) {
  const fallen = [];
  const first = c.blocks[idx];
  if (!first?.alive) return fallen;
  const queue = [idx];
  kill(c, idx);
  while (queue.length) {
    const id = queue.pop();
    const { i, j, k } = c.blocks[id];
    for (const [di, dj, dk] of [[0, 0, 1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1]]) {
      const n = cell(c, i + di, j + dj, k + dk);
      if (n < 0) continue;
      const nb = c.blocks[n];
      if (!isSupported(c, nb.i, nb.j, nb.k)) { kill(c, n); fallen.push(n); queue.push(n); }
    }
  }
  return fallen;
}

// Tower collapse: the lowest storey cut down to collapseFrac of its footprint gives way and everything above it
// detaches as one rigid chunk. Returns { level, ids } (ids are killed and counted as destroyed) or null.
export function findCollapse(c, bid, frac = TUNING.collapseFrac) {
  const b = c.buildings[bid];
  const area = b.fw * b.fd;
  let above = b.alive;
  for (let k = 0; k < b.h - 1; k++) {
    above -= b.lv[k];
    if (above <= 0) return null;
    if (b.lv[k] <= area * frac) {
      const ids = [];
      for (let id = b.start; id < b.start + b.blocks; id++) { const bl = c.blocks[id]; if (bl.alive && bl.k > k) ids.push(id); }
      for (const id of ids) kill(c, id);
      return { level: k, ids };
    }
  }
  return null;
}

// GCS-4: defender tier for a chaos value.
export function defenderTier(chaos) {
  let t = 0;
  for (let i = 0; i < TUNING.tiers.length; i++) if (chaos >= TUNING.tiers[i]) t = i;
  return t;
}
export const defenderTarget = (tier) => Math.min(TUNING.maxDefenders, 3 + tier * 4);

// GCS-3: debris list never exceeds the cap; the oldest piece is dropped first.
export function addDebris(list, piece, cap = TUNING.maxDebris) {
  list.push(piece);
  while (list.length > cap) list.shift();
  return list;
}
// Same rule as a fixed ring (the game uses this: no array shifting per frame). Returns the slot to overwrite.
export function debrisSlot(ring, cap = TUNING.maxDebris) {
  const slot = ring.next % cap;
  ring.next++;
  ring.count = Math.min(cap, ring.count + 1);
  return slot;
}

export const upgradeCost = (k, lv) => TUNING.upgrades[k].costs[lv] ?? Infinity;
export const coinsFor = (pct, won) => Math.floor(pct * 2) + (won ? 60 : 0);
