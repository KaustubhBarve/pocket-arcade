// Squad Gates rules: gate maths, level generator, enemies, bosses, upgrades. Pure: no DOM, no Three.js.
import { mulberry32, irange, pick } from '../../lib/rng.js';

export const TUNING = {
  laneHalf: 4.6,          // m from centre to lane edge
  runSpeed: 10,           // m/s
  steer: 0.035,           // lane metres per CSS px of drag
  bulletSpeed: 45,
  bulletRange: 22,
  maxBullets: 400,
  maxVisible: 300,
  squadHalf: 3.7,         // widest the formation may get (m from its centre), keeps a big squad on the lane
  shootersPerVolley: 5,   // bullets per volley are capped; damage scales with squad size instead
  gateRate: 3,            // front-rank bullets per second that can hit gates (each hit is +1), independent of fire-rate upgrades
  gateRange: 6,           // ...and only while the gate is this close to the muzzle, so shooting a red gate only softens it
  baseFireRate: 3,        // volleys per second
  baseDamage: 2.2,
  startSquad: 5,
  contactRadius: 1.1,
  levels: 30,
  hpMult: { easy: 0.7, normal: 1, hard: 1.35 },
  upgrades: {
    fireRate: { name: 'Fire rate',   max: 8, costs: [30, 50, 80, 120, 170, 230, 300, 400], per: 0.35 },
    damage:   { name: 'Damage',      max: 8, costs: [30, 50, 80, 120, 170, 230, 300, 400], per: 0.25 },
    squad:    { name: 'Start squad', max: 8, costs: [25, 45, 70, 100, 140, 190, 250, 330], per: 2 },
  },
};

export const ENEMY_TYPES = {
  grunt:  { name: 'Grunt',  hp: 4,  speed: 2.5, power: 1, scale: 1,   color: 0xd94c4c },
  runner: { name: 'Runner', hp: 2,  speed: 6,   power: 1, scale: 0.85, color: 0xff9b3d },
  brute:  { name: 'Brute',  hp: 18, speed: 1.6, power: 5, scale: 1.8, color: 0x8e3b9e },
  shield: { name: 'Shield', hp: 10, speed: 0,   power: 3, scale: 1.3, color: 0x4a5568 },
};
export const BOSS_TYPES = [
  { id: 'giant',   name: 'Giant',      hp: 160, speed: 1.2, color: 0xb83232, crush: 3 },
  { id: 'walker',  name: 'Iron Walker', hp: 240, speed: 0.9, color: 0x5a6b7d, crush: 4 },
  { id: 'colossus', name: 'Colossus',  hp: 360, speed: 0.7, color: 0x2f2a44, crush: 6 },
];

export const CONTENT = {
  levels: TUNING.levels, enemyTypes: Object.keys(ENEMY_TYPES).length, bosses: BOSS_TYPES.length, gateKinds: 3,
  upgradeTracks: 3, upgradeLevels: 8, unlocks: TUNING.levels,
  callouts: ['+N!', 'BOSS!', 'LEVEL CLEAR', 'BOOM', 'SQUAD LOST'],
};
// Coins dropped by each kill (they fly to the HUD counter during the run).
export const KILL_COINS = { grunt: 1, runner: 1, brute: 5, shield: 3, barrel: 3 };
// Biomes cycle every 2 levels so the scenery changes often.
export const BIOMES = ['Meadow', 'Desert', 'Snowfield', 'Bay Bridge'];
export const biomeOf = (n) => Math.floor((n - 1) / 2) % BIOMES.length;
export const FEEDBACK = { bulletHit: ['particles', 'flash'], enemyKill: ['particles', 'knockback'], barrel: ['particles', 'shake', 'callout'], gate: ['float-number', 'particles', 'callout'] };

// GSG-1: gate maths. Squad never drops below 0.
export function applyGate(squad, gate) {
  let n = squad;
  if (gate.kind === 'x') n = squad * gate.value;
  else n = squad + gate.value; // '+' and '-' both store a signed value
  return Math.max(0, Math.floor(n));
}
// GSG-2: a bullet hit adds exactly 1 (a −3 gate becomes −2, then −1, 0, +1…). × gates are glass and cannot be shot.
export function hitGate(gate) {
  if (gate.kind === 'x') return gate;
  gate.value += 1;
  gate.kind = gate.value >= 0 ? '+' : '-';
  return gate;
}

export function upgradeCost(key, level) { return TUNING.upgrades[key].costs[level] ?? Infinity; }
export function squadStats(up = {}) {
  const U = TUNING.upgrades;
  return {
    fireRate: TUNING.baseFireRate * (1 + (up.fireRate || 0) * U.fireRate.per),
    damage: TUNING.baseDamage * (1 + (up.damage || 0) * U.damage.per),
    start: TUNING.startSquad + (up.squad || 0) * U.squad.per,
  };
}
// Damage of one volley bullet: the whole squad's firepower is spread across the visible bullets.
export function bulletDamage(squad, stats) {
  const shooters = Math.min(squad, TUNING.shootersPerVolley);
  return shooters ? (stats.damage * Math.max(squad, 1) ** 0.5) / shooters : 0;
}
export const squadDps = (squad, stats) => bulletDamage(squad, stats) * Math.min(squad, TUNING.shootersPerVolley) * stats.fireRate;
// The boss always survives ~9 s of the squad's fire, enough to land at least two slams.
export const bossHp = (base, squad, stats) => Math.max(base, 9 * squadDps(squad, stats));
// A boss slam or a big enemy costs a share of the squad, never less than the flat crush/power value.
export const slamLoss = (squad, crush) => Math.max(crush, Math.ceil(squad * 0.15));
export const contactLoss = (squad, power) => Math.max(power, Math.ceil(squad * 0.04 * power));

// GSG-3: seeded level generator; total enemy HP grows with level number.
export function generateLevel(n, seed = 1234) {
  const r = mulberry32(seed * 1000 + n);
  const length = 230 + n * 6;
  const gates = [], enemies = [], barrels = [];
  const pool = ['grunt', 'grunt', 'runner'];
  if (n >= 3) pool.push('brute');
  if (n >= 6) pool.push('shield');
  const groups = [];
  let i = 0, exp = TUNING.startSquad + n; // expected squad on the best path (players buy start squad as they progress)
  for (let z = 30; z < length - 25; z += 15 + r() * 6, i++) {
    const roll = r();
    if (i % 2 === 0 && roll < 0.8) {
      // gate pair: one good, one bad (side random); occasional × gate
      const good = r() < 0.1 + n * 0.006 ? { kind: 'x', value: n >= 10 && r() < 0.3 ? 3 : 2 } : { kind: '+', value: irange(r, 3, 5 + Math.floor(n * 0.8)) };
      // red gates scale with the squad you are expected to have, so they stay a real loss at the endgame
      const bad = { kind: '-', value: -Math.max(irange(r, 3 + Math.floor(n / 3), 9 + n), Math.round(exp * (0.3 + r() * 0.2))) };
      exp = applyGate(exp, good);
      const left = r() < 0.5;
      gates.push({ z, left: left ? good : bad, right: left ? bad : good, used: false });
      if (good.kind === '+') groups.push(z + 9); // a squad that just grew meets resistance right away
    } else if (roll < 0.78) groups.push(z);
    else barrels.push({ z, x: (r() * 2 - 1) * (TUNING.laneHalf - 1), hp: 3 });
  }
  // Fixed HP budget per level, split across groups and filled exactly, so difficulty always rises (GSG-3).
  const budget = 120 + n * 40;
  const per = budget / Math.max(1, groups.length);
  let left = budget;
  groups.forEach((z, gi) => {
    let g = gi === groups.length - 1 ? left : per;
    while (g > 0.5 && left > 0.5) {
      const type = pick(r, pool);
      const hp = Math.min(Math.round(ENEMY_TYPES[type].hp * (1 + n * 0.12)), Math.ceil(g), Math.ceil(left));
      enemies.push({ type, z: z + r() * 8, x: (r() * 2 - 1) * (TUNING.laneHalf - 0.8), hp });
      g -= hp; left -= hp;
    }
  });
  const bt = BOSS_TYPES[Math.min(2, Math.floor((n - 1) / 10))];
  const boss = { ...bt, hp: Math.round(bt.hp * 1.6 * (1 + (n - 1) * 0.2)) };
  return { n, length, gates, enemies, barrels, boss, theme: biomeOf(n) };
}
export const totalEnemyHp = (lvl) => lvl.enemies.reduce((s, e) => s + e.hp, 0) + lvl.boss.hp;
export const coinsForLevel = (n, squadLeft, won) => (won ? 20 + n * 6 + Math.floor(squadLeft / 2) : 5 + n);

// Formation shape for n soldiers: spacing tightens and soldiers shrink a little as the squad grows; once the
// sunflower would be wider than squadHalf it is squeezed sideways and stretched lengthwise (same area).
export function formationShape(n) {
  const m = Math.min(Math.max(n, 1), TUNING.maxVisible), big = Math.min(1, Math.max(0, (n - TUNING.maxVisible) / 500)); // past 300: wider, bigger soldiers
  const sp = Math.min(0.56, Math.max(0.27, 0.56 - m * 0.001)) * (1 + 0.15 * big);
  const R = sp * Math.sqrt(m) + 0.3, kx = Math.min(1, (TUNING.squadHalf + 0.4 * big) / R);
  return { sp, kx, kz: 1 / kx, rx: R * kx, rz: R / kx, scale: Math.min(1.05, Math.max(0.82, 1.05 - m * 0.0008)) * (1 + 0.15 * big) };
}
// Sunflower formation offsets for n soldiers (visible capped). Soldier i keeps its angle as n changes, so the crowd flows.
export function formation(n) {
  const out = [];
  const m = Math.min(n, TUNING.maxVisible), { sp, kx, kz } = formationShape(m);
  for (let i = 0; i < m; i++) {
    const r = sp * Math.sqrt(i), a = i * 2.39996;
    out.push([Math.cos(a) * r * kx, Math.sin(a) * r * kz]);
  }
  return out;
}
