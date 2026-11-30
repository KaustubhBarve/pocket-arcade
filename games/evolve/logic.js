// Evolve Arena rules: levels, sprint, combat arc, XP, bot brain. Pure: no DOM.
import { angleDiff } from '../../lib/vec.js';

export const LEVELS = [
  { name: 'Twig',       xp: 0,    color: '#e8e1c9', weapon: 'stick' },
  { name: 'Club',       xp: 25,   color: '#c7e86b', weapon: 'club' },
  { name: 'Dagger',     xp: 60,   color: '#6be6a3', weapon: 'dagger' },
  { name: 'Sword',      xp: 110,  color: '#5ad1e6', weapon: 'sword' },
  { name: 'Axe',        xp: 180,  color: '#5a8fe6', weapon: 'axe' },
  { name: 'Spear',      xp: 270,  color: '#8f6be6', weapon: 'spear' },
  { name: 'Mace',       xp: 390,  color: '#d56be6', weapon: 'mace' },
  { name: 'Halberd',    xp: 540,  color: '#e66ba8', weapon: 'halberd' },
  { name: 'Scythe',     xp: 730,  color: '#e6756b', weapon: 'scythe' },
  { name: 'Greatsword', xp: 960,  color: '#e6a86b', weapon: 'greatsword' },
  { name: 'Trident',    xp: 1240, color: '#e6d76b', weapon: 'trident' },
  { name: 'Warhammer',  xp: 1580, color: '#ffffff', weapon: 'hammer' },
];

export const TUNING = {
  mapRadius: 1500,
  bots: 15,
  botRespawn: 1.5,       // s; must refill within 3 s (GEA-4)
  orbs: 340,
  botSlowLevel: 7,       // bots at or above this level ...
  botTopGain: 0.5,       // ... get only this share of kill XP, so the leader does not snowball
  graceTime: 12,        // s at the start of a run before bots hunt the player (fair first minute)
  orbKinds: [{ xp: 1, r: 5, color: '#9ff3ff', w: 70 }, { xp: 4, r: 8, color: '#ffe066', w: 25 }, { xp: 12, r: 12, color: '#ff7ad9', w: 5 }],
  sprintMult: 1.65,
  sprintDrain: 16,       // xp per second
  killXpBase: 12,
  killXpShare: 0.5,      // victim XP fraction granted to the killer (GEA-3)
  swingArc: Math.PI * 0.75,
  swingTime: 0.28,
  swingCooldown: 0.65,
  knockback: 420,
  reaction: { easy: 0.55, normal: 0.3, hard: 0.15 },   // bot think interval (s)
  aggression: { easy: 0.35, normal: 0.65, hard: 0.95 },
  breakables: 14,        // barrels and crates that burst into orbs
  breakableHp: 2,        // hits to break
  breakableRespawn: 20,  // s
  breakableOrbs: 5,
  upgrades: {
    magnet: { name: 'Orb magnet',   max: 5, costs: [20, 40, 70, 110, 160], per: 14 },
    swing:  { name: 'Swing speed',  max: 5, costs: [30, 55, 90, 135, 190], per: 0.06 },
    shield: { name: 'Spawn shield', max: 5, costs: [15, 30, 50, 80, 120], per: 1 },
  },
};

export const CONTENT = {
  levels: LEVELS.length, bots: TUNING.bots, enemyTypes: LEVELS.length, upgradeTracks: 3, upgradeLevels: 5, unlocks: 0,
  callouts: ['EVOLVED!', 'KILL', 'DOUBLE KILL', 'REVENGE', 'TOP 1'],
};
export const FEEDBACK = { hit: ['particles', 'knockback', 'float-number', 'flash', 'squash', 'hit-stop', 'shake'], kill: ['particles', 'callout', 'kill-feed', 'shake', 'orb-burst'], break: ['particles', 'shake', 'orb-burst'] };

export const BOT_NAMES = ['Mossback', 'Quillon', 'Brindle', 'Tumbleweed', 'Ostrander', 'Pebblejaw', 'Vexa', 'Dunmore', 'Crickety', 'Sorrel', 'Halvard', 'Nimbleton', 'Grumwick', 'Pippin Ash', 'Thistle', 'Yarrowby', 'Kestrelle', 'Bogwort', 'Lunetta', 'Ferngrim'];

export const levelFor = (xp) => { let l = 0; for (let i = 0; i < LEVELS.length; i++) if (xp >= LEVELS[i].xp) l = i; return l; };
export const radiusFor = (lv) => 18 + lv * 3.2;
export const reachFor = (lv) => 46 + lv * 9 + lv * lv * 0.6; // late tiers grow faster so weapon growth survives the camera zoom-out
export const speedFor = (lv) => 210 - lv * 9;
export const hpFor = (lv) => 100 + lv * 14;
export const damageFor = (lv) => 34 + lv * 6;
export const killXp = (victimXp) => Math.round(TUNING.killXpBase + victimXp * TUNING.killXpShare);
export const coinsFor = (xp, kills) => Math.floor(xp / 12) + kills * 4;

// Sprint drains XP but never below the current level's floor (GEA-2). Returns { xp, sprinting }.
export function applySprint(xp, dt) {
  const floor = LEVELS[levelFor(xp)].xp;
  if (xp <= floor) return { xp, sprinting: false };
  return { xp: Math.max(floor, xp - TUNING.sprintDrain * dt), sprinting: true };
}

// True if target is inside the swing arc and reach (GEA-5).
export function inSwing(ax, ay, facing, lv, tx, ty, tr = 0) {
  const d = Math.hypot(tx - ax, ty - ay);
  if (d > reachFor(lv) + radiusFor(lv) * 0.4 + tr) return false;
  return Math.abs(angleDiff(facing, Math.atan2(ty - ay, tx - ax))) <= TUNING.swingArc / 2;
}

// Bot decision: returns { mode, tx, ty, attack }.
export function botDecide(me, others, orbs, difficulty, rnd = Math.random) {
  const myLv = levelFor(me.xp);
  let threat = null, prey = null, td = Infinity, pd = Infinity;
  for (const o of others) {
    if (o === me || o.dead || o.shield > 0) continue;
    const d = Math.hypot(o.x - me.x, o.y - me.y);
    const ol = levelFor(o.xp);
    if (ol >= myLv + 2 && d < 320 && d < td) { threat = o; td = d; }
    if (ol <= myLv && d < 420 && d < pd) { prey = o; pd = d; }
  }
  if (threat && rnd() > TUNING.aggression[difficulty] * 0.3) return { mode: 'flee', tx: me.x * 2 - threat.x, ty: me.y * 2 - threat.y, attack: false };
  if (prey && rnd() < TUNING.aggression[difficulty]) {
    return { mode: 'attack', tx: prey.x, ty: prey.y, attack: inSwing(me.x, me.y, Math.atan2(prey.y - me.y, prey.x - me.x), myLv, prey.x, prey.y, radiusFor(levelFor(prey.xp))) };
  }
  let best = null, bd = Infinity;
  for (const o of orbs) {
    if (!o.alive) continue;
    const d = (o.x - me.x) ** 2 + (o.y - me.y) ** 2 - o.xp * 900;
    if (d < bd) { bd = d; best = o; }
  }
  if (best && bd < 600 * 600) return { mode: 'orb', tx: best.x, ty: best.y, attack: false };
  return { mode: 'wander', tx: me.x + (rnd() - 0.5) * 600, ty: me.y + (rnd() - 0.5) * 600, attack: false };
}

export const upgradeCost = (k, lv) => TUNING.upgrades[k].costs[lv] ?? Infinity;
