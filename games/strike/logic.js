// Arena Strike rules: weapons, damage falloff, A* navigation, line of sight, spawns, ammo. Pure: no DOM, no Three.js.
export const TUNING = {
  cell: 2,                 // m per map grid cell
  wallH: 3.2, crateH: 1.3,
  eye: 1.6, speed: 6, jump: 6, gravity: 18, radius: 0.55,
  hp: 100, respawn: 2.5,
  tdmLimit: 30, ffaLimit: 20, timeLimit: 360,
  headMult: 1.5, sniperHeadMult: 2,
  bot: {
    reaction: { easy: 0.75, normal: 0.42, hard: 0.22 },
    accuracy: { easy: 0.35, normal: 0.55, hard: 0.75 },  // chance a shot is on target at mid range
    strafe: { easy: 0.3, normal: 0.6, hard: 0.9 },
    sight: 42,
  },
};

export const WEAPONS = [
  { id: 'smg',     name: 'SMG',     dmg: 15, rate: 0.085, spread: 0.035, mag: 30, reserve: 150, reload: 1.6, near: 10, far: 28, min: 0.5, pellets: 1, zoom: 1.3, recoil: 0.012, cost: 0 },
  { id: 'rifle',   name: 'Rifle',   dmg: 26, rate: 0.13,  spread: 0.016, mag: 25, reserve: 100, reload: 2.0, near: 20, far: 55, min: 0.6, pellets: 1, zoom: 1.8, recoil: 0.02, cost: 0 },
  { id: 'shotgun', name: 'Shotgun', dmg: 13, rate: 0.8,   spread: 0.09,  mag: 6,  reserve: 30,  reload: 2.4, near: 4,  far: 14, min: 0.2, pellets: 8, zoom: 1.2, recoil: 0.06, cost: 150 },
  { id: 'sniper',  name: 'Sniper',  dmg: 80, rate: 1.2,   spread: 0.002, mag: 5,  reserve: 20,  reload: 2.8, near: 60, far: 90, min: 0.9, pellets: 1, zoom: 4,   recoil: 0.08, cost: 250 },
];

// Maps: # wall, c crate (low cover), S spawn, . floor. 24 x 24 cells.
export const MAPS = [
  { id: 'warehouse', name: 'Warehouse', cost: 0, grid: [
    '########################', '#S....c.......c......S.#', '#.....c...........c....#', '#..###....####....###..#', '#..#..........c.....#..#',
    '#..#..cc....c.......#..#', '#.......#......#.......#', '#S...c..#..cc..#..c...S#', '#.......#......#.......#', '#..####..........####..#',
    '#.........c....c.......#', '#...c....##..##....c...#', '#...c....##..##....c...#', '#.........c....c.......#', '#..####..........####..#',
    '#.......#......#.......#', '#S...c..#..cc..#..c...S#', '#.......#......#.......#', '#..#.......c...cc...#..#', '#..#..c.............#..#',
    '#..###....####....###..#', '#....c...........c.....#', '#.S.....c......c.....S.#', '########################'] },
  { id: 'rooftops', name: 'Rooftops', cost: 120, grid: [
    '########################', '#S.......#....#.......S#', '#..cc....#....#....cc..#', '#........#....#........#', '#...c..........c.......#',
    '####..####....####..####', '#......#........#......#', '#..c...#..c..c..#...c..#', '#S.....#........#.....S#', '#......####..####......#',
    '#..c................c..#', '#.......cc....cc.......#', '#.......cc....cc.......#', '#..c................c..#', '#......####..####......#',
    '#S.....#........#.....S#', '#..c...#..c..c..#...c..#', '#......#........#......#', '####..####....####..####', '#...c..........c.......#',
    '#........#....#........#', '#..cc....#....#....cc..#', '#S.......#....#.......S#', '########################'] },
  { id: 'courtyard', name: 'Courtyard', cost: 200, grid: [
    '########################', '#S.........##.........S#', '#..c.......##.......c..#', '#....###........###....#', '#....#..............#..#',
    '#....#..c........c..#..#', '#S.....................#', '#..........c..c.......S#', '###....##........##..###', '#......#..........#....#',
    '#..c......######......c#', '#.........#....#.......#', '#.........#....#.......#', '#c......######......c..#', '#....#..........#......#',
    '###..##........##....###', '#S.......c..c..........#', '#.....................S#', '#..#..c........c..#....#', '#..#..............#....#',
    '#....###........###....#', '#..c.......##.......c..#', '#S.........##.........S#', '########################'] },
];

export const CONTENT = {
  modes: 2, weapons: WEAPONS.length, maps: MAPS.length, enemyTypes: 4, unlocks: 4, upgradeTracks: 0, upgradeLevels: 0,
  callouts: ['HEADSHOT', 'DOUBLE KILL', 'KILLING SPREE', 'VICTORY', 'RELOADING'],
};
export const FEEDBACK = { hit: ['hit-marker', 'particles', 'float-number'], hurt: ['damage-direction', 'flash', 'shake'], kill: ['kill-feed', 'callout', 'ragdoll-fall'] };

export function parseMap(m) {
  const h = m.grid.length, w = m.grid[0].length;
  const cells = m.grid.map((row) => row.split(''));
  const spawns = [];
  cells.forEach((row, z) => row.forEach((c, x) => { if (c === 'S') spawns.push({ x, z }); }));
  return { w, h, cells, spawns, blocked: (x, z) => x < 0 || z < 0 || x >= w || z >= h || cells[z][x] === '#' || cells[z][x] === 'c' };
}

// GAS-1: damage with linear falloff between near and far, plus head multiplier.
export function damage(wp, dist, head) {
  const t = Math.max(0, Math.min(1, (dist - wp.near) / Math.max(1e-6, wp.far - wp.near)));
  const fall = 1 - t * (1 - wp.min);
  const hm = head ? (wp.id === 'sniper' ? TUNING.sniperHeadMult : TUNING.headMult) : 1;
  return wp.dmg * fall * hm;
}

// GAS-2: A* on the grid (4-neighbour). Returns [{x,z}...] including start and goal, or null.
export function astar(map, sx, sz, gx, gz) {
  if (map.blocked(gx, gz) || map.blocked(sx, sz)) return null;
  const key = (x, z) => z * map.w + x;
  const open = [{ x: sx, z: sz, g: 0, f: Math.abs(gx - sx) + Math.abs(gz - sz) }];
  const came = new Map(), gScore = new Map([[key(sx, sz), 0]]), closed = new Set();
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
    const cur = open.splice(bi, 1)[0];
    const ck = key(cur.x, cur.z);
    if (cur.x === gx && cur.z === gz) {
      const path = [{ x: gx, z: gz }];
      let k = ck;
      while (came.has(k)) { k = came.get(k); path.unshift({ x: k % map.w, z: Math.floor(k / map.w) }); }
      return path;
    }
    if (closed.has(ck)) continue;
    closed.add(ck);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur.x + dx, nz = cur.z + dz;
      if (map.blocked(nx, nz)) continue;
      const nk = key(nx, nz), g = cur.g + 1;
      if (g < (gScore.get(nk) ?? Infinity)) {
        gScore.set(nk, g); came.set(nk, ck);
        open.push({ x: nx, z: nz, g, f: g + Math.abs(gx - nx) + Math.abs(gz - nz) });
      }
    }
  }
  return null;
}

// GAS-3: line of sight between two world points (x,z in metres) through the grid. Walls and crates block.
export function lineOfSight(map, ax, az, bx, bz) {
  const c = TUNING.cell, d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / (c * 0.25));
  for (let i = 1; i < n; i++) {
    const t = i / n, x = Math.floor((ax + (bx - ax) * t) / c), z = Math.floor((az + (bz - az) * t) / c);
    if (map.cells[z]?.[x] === '#' || map.cells[z]?.[x] === 'c') return false;
  }
  return true;
}

// GAS-4: respawn at the spawn point farthest from any living enemy.
export function pickSpawn(spawns, enemies) {
  let best = spawns[0], bd = -1;
  for (const s of spawns) {
    const d = enemies.length ? Math.min(...enemies.map((e) => Math.hypot(e.x - s.x, e.z - s.z))) : 0;
    if (d > bd) { bd = d; best = s; }
  }
  return best;
}

// GAS-5: ammo counts.
export const createGun = (wp) => ({ wp, mag: wp.mag, reserve: wp.reserve, cool: 0, reloading: 0 });
export function tryFire(g) {
  if (g.reloading > 0 || g.cool > 0 || g.mag <= 0) return false;
  g.mag--; g.cool = g.wp.rate;
  return true;
}
export function startReload(g) {
  if (g.reloading > 0 || g.mag === g.wp.mag || g.reserve <= 0) return false;
  g.reloading = g.wp.reload;
  return true;
}
export function stepGun(g, dt) {
  g.cool = Math.max(0, g.cool - dt);
  if (g.reloading > 0) {
    g.reloading -= dt;
    if (g.reloading <= 0) { const take = Math.min(g.wp.mag - g.mag, g.reserve); g.mag += take; g.reserve -= take; g.reloading = 0; }
  }
}

export const coinsFor = (kills, won) => kills * 4 + (won ? 50 : 10);
