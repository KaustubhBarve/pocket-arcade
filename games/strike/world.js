// Arena Strike environments. Each map has its own art direction:
//   warehouse = rain-slick container yard at dusk, rooftops = city roof at blue hour, courtyard = sunlit desert compound.
// Walls are instanced boxes with world-UV PBR materials, per-instance tint, varied heights, caps, base trims and AO strips;
// props, decals and skyline are instanced (about 25 draw calls for a whole map).
import { THREE } from '../../lib/scene3d.js';
import { pbrTex, canvasTex } from '../../lib/look.js';
import { bakeTex, triMat, colorize, merge, rbox, hash, vnoise, fbm, sstep, box, limb } from './kit.js';

export const LOOKS = {
  warehouse: { time: 18.55, clouds: 0.62, hemi: 0.75, fog: [26, 150], exposure: 1.2, bloom: { strength: 0.75, threshold: 0.95, radius: 0.8 }, grade: { saturation: 1.12, contrast: 1.1, warmth: 0.12 }, cloudShade: 0x5a5560, vmEnv: 0.9, vmFill: 0.3 },
  rooftops: { time: 19.45, clouds: 0.45, hemi: 1.35, fog: [40, 260], exposure: 1.38, stars: 0.4, bloom: { strength: 0.8, threshold: 1.0, radius: 0.8 }, grade: { saturation: 1.12, contrast: 1.14, warmth: 0.1 }, cloudShade: 0x3a3048, vmEnv: 2, vmFill: 0.45 },
  courtyard: { time: 16.7, clouds: 0.4, hemi: 0.7, fog: [45, 220], exposure: 1.05, bloom: { strength: 0.55, threshold: 1.05, radius: 0.7 }, grade: { saturation: 1.16, contrast: 1.17, warmth: 0.26 }, cloudShade: 0x9aa4b4, vmEnv: 1, vmFill: 0.12 },
};

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
const texMemo = new WeakMap();
function memo(s, key, f) { if (!texMemo.has(s)) texMemo.set(s, new Map()); const m = texMemo.get(s); if (!m.has(key)) m.set(key, f()); return m.get(key); }
// Colour varied in brightness by +-amt and a touch of hue, deterministic per r (0..1).
export function vary(hex, r, amt = 0.08) { _c.set(hex); const k = 1 + (r - 0.5) * 2 * amt; _c.offsetHSL((r - 0.5) * 0.02, 0, 0); _c.multiplyScalar(k); return _c.getHex(); }

// ---------- custom textures ----------
const T = {
  corrugated: (s) => bakeTex(s, 'corr', 256, (u, v, o) => {
    const rib = 0.5 + 0.5 * Math.cos(u * Math.PI * 2 * 10), grime = fbm(u, v, 4, 4, 3), streak = vnoise(u, v, 48, 3, 5);
    const rust = sstep(0.62, 0.78, fbm(u, v * 0.5, 3, 4, 9) * 0.7 + streak * 0.45);
    const l = 0.72 + rib * 0.18 + (grime - 0.5) * 0.25 - sstep(0.3, 0, v) * 0.12 * streak;
    o.c = [l * (1 - rust * 0.2) + rust * 0.18, l * (1 - rust * 0.45), l * (1 - rust * 0.6)];
    o.h = rib * 1.4; o.ro = 0.45 + rust * 0.4 + grime * 0.1;
    const seam = (v * 2) % 1; if (seam < 0.012) { o.c = o.c.map((x) => x * 0.4); o.h = -0.5; }
  }, { normal: 2.5 }),
  crate: (s) => bakeTex(s, 'crate', 256, (u, v, o) => {
    const f = 0.1, inFrame = u < f || u > 1 - f || v < f || v > 1 - f;
    const d1 = Math.abs(u - v), d2 = Math.abs(u - (1 - v)), brace = !inFrame && Math.min(d1, d2) < 0.07 && ((d1 < 0.07 && true) || false);
    const plank = Math.floor(v * 5), py = (v * 5) % 1, id = hash(plank, 1, 4);
    const grain = vnoise(u + id, v, 3, 90, 7), ring = 0.5 + 0.5 * Math.sin((u * 3 + fbm(u, v, 2, 3, plank) * 4) * 18);
    let l = 0.62 + id * 0.25 + grain * 0.18 + ring * 0.08;
    o.h = grain * 0.3;
    if (inFrame || brace) { l = 0.78 + grain * 0.15; o.h = 1.2; if (u < 0.008 || u > 0.992 || v < 0.008 || v > 0.992) { l *= 0.5; o.h = 0.4; } }
    else if (py < 0.03) { l *= 0.35; o.h = -0.6; }
    const nail = (inFrame && (Math.hypot((u * 10) % 1 - 0.5, (v * 10) % 1 - 0.5) < 0.12) && (u < f || u > 1 - f) && (v < f || v > 1 - f));
    if (nail) { o.c = [0.35, 0.33, 0.3]; o.h = 1.5; o.ro = 0.4; return; }
    o.c = [0.72 * l, 0.5 * l, 0.31 * l]; o.ro = 0.78;
  }, { normal: 2.2 }),
  shutter: (s) => bakeTex(s, 'shutter', 128, (u, v, o) => {
    const fr = u < 0.06 || u > 0.94 || v > 0.94, slat = (v * 18) % 1, hz = ((u + v) * 7) % 1 < 0.5;
    if (fr) { o.c = hz ? [0.85, 0.65, 0.1] : [0.08, 0.08, 0.08]; o.h = 1; o.ro = 0.6; return; }
    const g = fbm(u, v, 4, 3, 2), l = 0.45 + (slat < 0.5 ? 0.1 : 0) + (g - 0.5) * 0.2 - (v < 0.1 ? 0.15 : 0);
    o.c = [l * 0.82, l * 0.86, l * 0.9]; o.h = Math.sin(slat * Math.PI) * 0.8; o.ro = 0.5;
  }, { normal: 2 }),
  hazard: (s) => bakeTex(s, 'hazard', 128, (u, v, o) => {
    const st = ((u * 4 + v * 1) % 1) < 0.5, w = fbm(u, v, 8, 3, 6);
    o.c = st ? [0.9, 0.68, 0.08] : [0.06, 0.06, 0.06]; o.ro = 0.7;
    o.a = 0.85 * sstep(0.2, 0.45, w + 0.2);
  }, { normal: 0 }),
  hole: (s) => bakeTex(s, 'hole2', 128, (u, v, o) => {
    const d = Math.hypot(u - 0.5, v - 0.5) * 2, a = Math.atan2(v - 0.5, u - 0.5), jag = 0.75 + 0.25 * vnoise(a / 6.283 + 0.5, 0.5, 9, 1, 3);
    const core = 0.15 + 0.03 * jag, chip = 0.3 + 0.12 * jag; // dark bore, chipped rim, pale dust halo
    if (d < core) { o.c = [0.03, 0.03, 0.03]; o.h = -1; o.a = 1; }
    else if (d < chip) { const t = (d - core) / (chip - core); o.c = [0.2 + 0.3 * t, 0.19 + 0.29 * t, 0.18 + 0.27 * t]; o.h = -0.4 * (1 - t); o.a = 0.9 - 0.3 * t; }
    else { const t = (d - chip) / (1 - chip), sm = 1 - t * t * (3 - 2 * t); o.c = [0.78, 0.75, 0.7]; o.h = 0.1 * sm; o.a = 0.42 * sm * (0.7 + 0.3 * vnoise(u, v, 12, 12, 7)); }
    o.ro = 0.95;
  }, { normal: 1 }),
  leaf: (s) => bakeTex(s, 'leaf', 128, (u, v, o) => {
    const dc = Math.abs(u - 0.5), env = 0.46 * Math.sin(Math.PI * Math.min(1, v * 1.04)), cut = ((v * 20 + dc * 6) % 1) < 0.22 && dc > 0.05;
    o.a = dc < 0.025 ? 1 : (dc < env && !cut ? 1 : 0);
    const l = 0.55 + 0.35 * v + vnoise(u, v, 8, 30, 3) * 0.15;
    o.c = dc < 0.025 ? [0.42 * l, 0.38 * l, 0.18 * l] : [0.26 * l, 0.44 * l, 0.12 * l]; o.ro = 0.6; o.h = (0.5 - dc) * 2;
  }, { normal: 1 }),
  fabric: (s) => bakeTex(s, 'fabric', 128, (u, v, o) => {
    const wv = (Math.sin(u * 6.283 * 32) * Math.sin(v * 6.283 * 32)) * 0.5 + 0.5, g = fbm(u, v, 4, 3, 1);
    const l = 0.75 + wv * 0.12 + (g - 0.5) * 0.3; o.c = [l, l * 0.93, l * 0.8]; o.h = wv * 0.5 + g; o.ro = 0.95;
  }, { normal: 1.5 }),
  stripes: (s) => bakeTex(s, 'awning', 128, (u, v, o) => {
    const st = Math.floor(u * 8) % 2 === 0, g = fbm(u, v, 4, 3, 5), l = 0.85 + (g - 0.5) * 0.25;
    o.c = st ? [0.75 * l, 0.16 * l, 0.12 * l] : [0.92 * l, 0.88 * l, 0.8 * l]; o.ro = 0.9; o.h = g;
  }, { normal: 1 }),
  ac: (s) => bakeTex(s, 'ac', 128, (u, v, o) => {
    const fin = (u * 24) % 1, edge = u < 0.04 || u > 0.96 || v < 0.05 || v > 0.95, grill = v > 0.15 && v < 0.85 && u > 0.1 && u < 0.9;
    const g = fbm(u, v, 4, 3, 8), l = 0.7 + (g - 0.5) * 0.2;
    o.c = [l * 0.92, l * 0.94, l * 0.95]; o.ro = 0.5; o.h = edge ? 1 : 0;
    if (grill && !edge) { o.c = o.c.map((x) => x * (fin < 0.5 ? 0.35 : 0.8)); o.h = fin < 0.5 ? -0.5 : 0.3; }
  }, { normal: 2 }),
  windowStrip: (s) => bakeTex(s, 'winstrip', 128, (u, v, o) => {
    const cx = Math.floor(u * 4), fx = (u * 4) % 1, frame = fx < 0.08 || fx > 0.92 || v < 0.1 || v > 0.9, mull = Math.abs(v - 0.5) < 0.03;
    if (frame || mull) { o.c = [0.12, 0.12, 0.13]; o.ro = 0.5; o.h = 1; return; }
    const lit = hash(cx, 0, 3), t = 0.55 + 0.45 * lit, dirt = fbm(u, v, 6, 3, 2);
    o.c = [0.25 * t, 0.2 * t, 0.12 * t]; o.e = [1.0 * t * (0.8 + dirt * 0.3), 0.62 * t, 0.28 * t]; o.ro = 0.15;
  }, { normal: 1, emissive: true }),
  door: (s) => bakeTex(s, 'wooddoor', 128, (u, v, o) => {
    const fr = u < 0.07 || u > 0.93 || v > 0.95, pl = (u * 5) % 1, g = vnoise(u, v, 6, 60, 2);
    const l = 0.55 + g * 0.25; o.c = fr ? [0.3, 0.2, 0.12] : [0.5 * l, 0.33 * l, 0.2 * l]; o.h = fr ? 1 : (pl < 0.06 ? -0.6 : g * 0.3); o.ro = 0.8;
    if (Math.hypot(u - 0.82, v - 0.45) < 0.035) { o.c = [0.55, 0.45, 0.2]; o.ro = 0.3; o.h = 1.2; }
  }, { normal: 2 }),
  puddle: (s) => bakeTex(s, 'puddle', 128, (u, v, o) => {
    const n = fbm(u, v, 3, 4, 11), d = Math.hypot(u - 0.5, v - 0.5) * 2;
    o.c = [0.02, 0.025, 0.03]; o.a = sstep(0.95, 0.55, d + (n - 0.5) * 0.7) * 0.85; o.ro = 0.05; o.h = 0;
  }, { normal: 0 }),
  paint: (s) => bakeTex(s, 'paint', 64, (u, v, o) => {
    const w = fbm(u * 1, v, 8, 3, 4); o.c = [0.95, 0.75, 0.1]; o.a = 0.9 * sstep(0.25, 0.45, w); o.ro = 0.6;
  }, { normal: 0 }),
  sanddrift: (s) => bakeTex(s, 'sanddrift', 128, (u, v, o) => {
    const n = fbm(u, v, 3, 4, 21); o.c = [0.82, 0.7, 0.5]; o.a = sstep(0.0, 0.7, v + (n - 0.5) * 0.6) * 0.9 * sstep(0, 0.15, Math.min(u, 1 - u)); o.ro = 0.95; o.h = v;
  }, { normal: 0 }),
};
const tex = (s, k) => memo(s, k, () => T[k](s));
export const holeTex = (s) => tex(s, 'hole');
const ptex = (s, kind, opts) => memo(s, kind + JSON.stringify(opts), () => pbrTex(s, kind, opts));

// Gradient (alpha) used by AO strips and light cones.
const gradTex = (s, kind) => memo(s, 'grad' + kind, () => {
  const t = canvasTex(s, 4, 64, (g, w, h) => { // grey levels: alphaMap reads the green channel
    const gr = g.createLinearGradient(0, 0, 0, h);
    if (kind === 'ao') { gr.addColorStop(0, '#bfbfbf'); gr.addColorStop(0.35, '#4d4d4d'); gr.addColorStop(1, '#000'); }
    else { gr.addColorStop(0, '#000'); gr.addColorStop(0.12, '#9a9a9a'); gr.addColorStop(0.45, '#5a5a5a'); gr.addColorStop(1, '#000'); }
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  t.colorSpace = THREE.NoColorSpace;
  return t;
});

export function buildWorld(s, map, id, C) {
  const group = new THREE.Group();
  const owned = []; // geometries and materials to dispose on rebuild
  const G = (g) => (owned.push(g), g), M = (m) => (owned.push(m), m);
  const W = map.w * C, H = map.h * C, cx = W / 2, cz = H / 2;
  const cell = (x, z) => map.cells[z]?.[x];
  const isWall = (x, z) => cell(x, z) === '#';
  const border = (x, z) => x === 0 || z === 0 || x === map.w - 1 || z === map.h - 1;
  const rnd = (() => { let a = id.length * 7919 + 13; return () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296); })();
  const props = []; // collision circles {x, z, r}
  const std = (P, o) => triMat(s, P, o);

  function inst(geo, mat, list, { cast = true, recv = true, order } = {}) {
    if (!list.length) return null;
    if (!mat.isShaderMaterial && !mat.isMeshBasicMaterial) colorize(geo);
    const m = new THREE.InstancedMesh(geo, mat, list.length);
    const colored = true;
    list.forEach((it, i) => {
      _q.setFromEuler(_e.set(it.rx || 0, it.ry || 0, it.rz || 0));
      const sc = it.s ?? 1;
      _m.compose(_p.set(...it.p), _q, typeof sc === 'number' ? _s.setScalar(sc) : _s.set(...sc));
      m.setMatrixAt(i, _m);
      if (colored) m.setColorAt(i, _c.set(it.c ?? 0xffffff));
    });
    m.castShadow = cast; m.receiveShadow = recv;
    if (order !== undefined) m.renderOrder = order;
    m.computeBoundingSphere();
    group.add(m);
    return m;
  }

  // ---- wall heights: one height per connected interior block ----
  const look = { warehouse: { bh: 5.2, hs: [3.0, 3.6, 4.3] }, rooftops: { bh: 1.15, hs: [3.0, 3.7, 4.6] }, courtyard: { bh: 4.4, hs: [2.8, 3.3, 4.0] } }[id];
  const hgt = map.cells.map((r) => r.map(() => 0));
  const seen = new Set();
  map.cells.forEach((row, z) => row.forEach((c, x) => {
    if (c !== '#' || seen.has(z * map.w + x)) return;
    if (border(x, z)) { hgt[z][x] = look.bh; return; }
    const comp = [[x, z]], h = look.hs[Math.floor(hash(x, z, 5) * look.hs.length)];
    seen.add(z * map.w + x);
    for (let i = 0; i < comp.length; i++) {
      const [a, b] = comp[i]; hgt[b][a] = h;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = a + dx, nz = b + dz, k = nz * map.w + nx;
        if (isWall(nx, nz) && !border(nx, nz) && !seen.has(k)) { seen.add(k); comp.push([nx, nz]); }
      }
    }
  }));
  map.cells.forEach((row, z) => row.forEach((c, x) => {
    if (c !== '#') return;
    if (!border(x, z)) { if (hash(x, z, 77) < 0.3) hgt[z][x] += 0.7; return; }
    if (id === 'warehouse' && hash(Math.floor(x / 4), Math.floor(z / 4), 13) < 0.4) hgt[z][x] += 1.2;
    if (id === 'courtyard' && (x === 0 || x === map.w - 1) && (z === 0 || z === map.h - 1 || z === map.h / 2)) hgt[z][x] += 1.8;
  }));

  // ---- faces of walls / cover that look onto open floor ----
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const faces = [], coverFaces = [];
  map.cells.forEach((row, z) => row.forEach((c, x) => {
    if (c !== '#' && c !== 'c') return;
    for (const [dx, dz] of DIRS) {
      const n = cell(x + dx, z + dz);
      if (n === undefined || n === '#' || n === 'c') continue;
      const f = { x, z, nx: dx, nz: dz, px: x * C + C / 2 + dx * C / 2, pz: z * C + C / 2 + dz * C / 2, ry: Math.atan2(dx, dz), h: hgt[z][x], border: border(x, z) };
      (c === '#' ? faces : coverFaces).push(f);
    }
  }));
  const bFaces = faces.filter((f) => f.border), iFaces = faces.filter((f) => !f.border);

  // ---- materials per theme ----
  let borderMat, innerMat, capMat, baseMat, floorMat, outerMat;
  const P = (o) => ({ roughness: 1, metalness: 0, ...o });
  if (id === 'warehouse') {
    const corr = tex(s, 'corrugated');
    borderMat = M(triMat(s, P({ color: 0xffffff, ...corr, metalness: 0.55, roughness: 1 }), { tp: 0.33, ao: 0.45 }));
    innerMat = M(triMat(s, P({ color: 0xffffff, ...ptex(s, 'concrete', { color: 0xa9a399, seed: 3 }) }), { tp: 0.25, ao: 0.5 }));
    capMat = M(std({ color: 0x41464b, roughness: 0.45, metalness: 0.7 }));
    baseMat = M(triMat(s, P({ color: 0xffffff, map: tex(s, 'hazard').map, roughness: 0.7 }), { tp: 0.5 }));
    floorMat = M(std(P({ color: 0xffffff, ...ptex(s, 'asphalt', { color: 0x505357, size: 256, seed: 4, repeat: [75, 75] }), roughness: 0.62, envMapIntensity: 1.6 })));
  } else if (id === 'rooftops') {
    borderMat = M(triMat(s, P({ color: 0xffffff, ...ptex(s, 'concrete', { color: 0x9a968f, seed: 8 }) }), { tp: 0.4, ao: 0.35 }));
    innerMat = M(triMat(s, P({ color: 0xffffff, ...ptex(s, 'brick', { color: 0x8c4733, seed: 2 }) }), { tp: 0.7, ao: 0.45 }));
    capMat = M(triMat(s, P({ color: 0xc9c4bb, ...ptex(s, 'concrete', { color: 0xb0aba2, seed: 9 }) }), { tp: 0.5 }));
    baseMat = M(std({ color: 0x2a2c30, roughness: 0.6, metalness: 0.3 }));
    floorMat = M(std(P({ color: 0xffffff, ...ptex(s, 'concrete', { color: 0x6e7076, seed: 6, repeat: [6, 6] }), roughness: 0.8, envMapIntensity: 1.3 })));
  } else {
    borderMat = M(triMat(s, P({ color: 0xffffff, ...ptex(s, 'brick', { color: 0xcaa271, seed: 5 }) }), { tp: 0.36, ao: 0.4 }));
    innerMat = M(triMat(s, P({ color: 0xffffff, ...ptex(s, 'concrete', { color: 0xe0c9a2, seed: 12 }) }), { tp: 0.3, ao: 0.4 }));
    capMat = M(triMat(s, P({ color: 0xffffff, ...ptex(s, 'concrete', { color: 0xb99766, seed: 13 }) }), { tp: 0.6 }));
    baseMat = M(triMat(s, P({ color: 0xffffff, ...ptex(s, 'rock', { color: 0x9a8466, seed: 2 }) }), { tp: 0.6 }));
    floorMat = M(std(P({ color: 0xffffff, ...ptex(s, 'sand', { color: 0xd2b88c, seed: 7, repeat: [10, 10] }) })));
    outerMat = M(std(P({ color: 0xffffff, ...ptex(s, 'sand', { color: 0xd8bd8c, seed: 3, repeat: [60, 60] }) })));
  }

  // ---- floor ----
  if (id === 'warehouse') {
    inst(G(new THREE.PlaneGeometry(300, 300).rotateX(-Math.PI / 2)), floorMat, [{ p: [cx, 0, cz] }], { cast: false });
  } else if (id === 'rooftops') {
    inst(G(new THREE.PlaneGeometry(W, H).rotateX(-Math.PI / 2)), floorMat, [{ p: [cx, 0, cz] }], { cast: false });
  } else {
    inst(G(new THREE.PlaneGeometry(W, H).rotateX(-Math.PI / 2)), floorMat, [{ p: [cx, 0, cz] }], { cast: false });
    inst(G(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2)), outerMat, [{ p: [cx, -0.02, cz] }], { cast: false });
  }

  // ---- walls, caps, base trims ----
  const unit = G(new THREE.BoxGeometry(1, 1, 1));
  const wB = [], wI = [], caps = [], bases = [];
  map.cells.forEach((row, z) => row.forEach((c, x) => {
    if (c !== '#') return;
    const h = hgt[z][x], px = x * C + C / 2, pz = z * C + C / 2, r = hash(x, z, 9), b = border(x, z);
    const tint = id === 'warehouse' && b ? vary([0x6f8790, 0x8a6f5c, 0x6f7f6a, 0x7d8a96][Math.floor(hash(Math.floor(x / 3), Math.floor(z / 3), 2) * 4)], r, 0.06) : vary(0xffffff, r, 0.09);
    (b ? wB : wI).push({ p: [px, h / 2, pz], s: [C, h, C], c: tint });
    const capH = id === 'courtyard' && b ? 0.35 : 0.14;
    caps.push({ p: [px, h + capH / 2, pz], s: [C + 0.14, capH, C + 0.14], c: vary(0xffffff, hash(x, z, 4), 0.05) });
    if (id === 'courtyard' && b && (x + z) % 2 === 0) caps.push({ p: [px, h + capH + 0.3, pz], s: [C * 0.5, 0.6, C * 0.5], c: vary(0xffffff, r, 0.06) });
    if (!(id === 'rooftops' && b)) bases.push({ p: [px, 0.16, pz], s: [C + 0.06, 0.32, C + 0.06] });
  }));
  inst(unit, borderMat, wB); inst(unit, innerMat, wI); inst(unit, capMat, caps, { cast: false }); inst(unit, baseMat, bases, { cast: false });

  // ---- AO strips on the floor along walls and cover ----
  const aoMat = M(new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: gradTex(s, 'ao'), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
  const aoGeo = G(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5));
  inst(aoGeo, aoMat, [...faces.map((f) => ({ p: [f.px, 0.01, f.pz], ry: f.ry, s: [C, 1, Math.min(1.4, 0.6 + f.h * 0.18)] })),
    ...coverFaces.map((f) => ({ p: [f.px, 0.01, f.pz], ry: f.ry, s: [C * 0.9, 1, 0.7] }))], { cast: false, recv: false, order: 1 });

  // ---- cover cells: crates + a themed alternative ----
  const covers = [];
  map.cells.forEach((row, z) => row.forEach((c, x) => { if (c === 'c') covers.push([x, z]); }));
  const crateA = [], crateB = [], alt = [];
  covers.forEach(([x, z], i) => {
    const px = x * C + C / 2, pz = z * C + C / 2, r = hash(x, z, 17), ry = (Math.floor(r * 4) * Math.PI) / 2 + (r - 0.5) * 0.15;
    if (hash(x, z, 23) < (id === 'courtyard' ? 0.75 : 0.55)) {
      crateA.push({ p: [px, 0.6, pz], ry, s: [1.8, 1.2, 1.8], c: vary(0xffffff, r, 0.12) });
      if (r > 0.45) crateB.push({ p: [px + (r - 0.7) * 0.6, 1.2 + 0.25, pz + (0.6 - r) * 0.5], ry: ry + 0.4 * (r - 0.5), s: [0.9, 0.5, 0.9], c: vary(0xffffff, 1 - r, 0.15) });
    } else alt.push({ x, z, px, pz, r, ry });
  });
  const crateGeo = G(new THREE.BoxGeometry(1, 1, 1));
  const crateMat = M(std({ color: 0xffffff, ...tex(s, 'crate'), roughness: 1 }));
  inst(crateGeo, crateMat, [...crateA, ...crateB]);
  if (id === 'warehouse') { // concrete jersey barriers, two per cell
    const jg = G(merge(jersey()));
    inst(jg, M(triMat(s, P({ color: 0xffffff, ...ptex(s, 'concrete', { color: 0xb9b4aa, seed: 21 }) }), { tp: 0.6, ao: 0.3 })),
      alt.flatMap((a) => [0, 1].map((k) => ({ p: [a.px + (a.r > 0.5 ? (k - 0.5) * 0.95 : 0), 0, a.pz + (a.r > 0.5 ? 0 : (k - 0.5) * 0.95)], ry: a.r > 0.5 ? 0 : Math.PI / 2, c: vary(k ? 0xffffff : 0xe8d8b0, a.r, 0.07) }))));
  } else if (id === 'rooftops') { // AC units
    const acT = tex(s, 'ac');
    const acGeo = G(merge([box(1.8, 1.15, 1.5, 0, 0.6, 0), box(1.9, 0.08, 1.6, 0, 1.2, 0, 0x8a8e92), { geo: new THREE.CylinderGeometry(0.5, 0.5, 0.06, 20), pos: [0.35, 1.26, 0], color: 0x3a3d40 }, { geo: new THREE.CylinderGeometry(0.42, 0.42, 0.07, 20), pos: [0.35, 1.265, 0], color: 0x15171a }, box(0.12, 0.1, 1.5, -0.85, 0.05, 0, 0x55585c), box(0.12, 0.1, 1.5, 0.85, 0.05, 0, 0x55585c), limb([-0.6, 0.9, 0.76], [-0.6, 0.9, 1.4], 0.06, { capsule: false, color: 0x9aa0a6 })]));
    inst(acGeo, M(std({ color: 0xffffff, vertexColors: true, ...acT, metalness: 0.6, roughness: 1 })), alt.map((a) => ({ p: [a.px, 0, a.pz], ry: a.ry, c: vary(0xd8dde2, a.r, 0.1) })));
  } else { // sandbag walls
    const bags = [];
    for (let row = 0; row < 4; row++) for (let k = 0; k < 4; k++) {
      const off = row % 2 ? 0.22 : 0;
      if (k === 3 && row % 2) continue;
      bags.push({ geo: new THREE.SphereGeometry(0.5, 12, 8), pos: [-0.66 + k * 0.44 + off, 0.16 + row * 0.27, 0], scl: [0.48, 0.32, 0.8], color: [0xd9c9a3, 0xc9b88f, 0xbfae86][(row + k) % 3] });
    }
    const bg = G(merge(bags));
    inst(bg, M(std({ color: 0xffffff, vertexColors: true, ...tex(s, 'fabric'), roughness: 1 })),
      alt.flatMap((a) => [-0.45, 0.45].map((o) => ({ p: [a.px + (a.r > 0.5 ? o : 0), 0, a.pz + (a.r > 0.5 ? 0 : o)], ry: a.r > 0.5 ? Math.PI / 2 : 0, c: vary(0xffffff, a.r, 0.08) }))));
  }

  // ---- theme dressing ----
  const glowList = [];
  const pick = (arr, n, seed) => arr.filter((f, i) => hash(f.x * 3 + i, f.z, seed) < n);

  if (id === 'warehouse') {
    // shipping containers stacked outside the yard walls
    const cont = [], cols = [0xa8402e, 0x2d5f8c, 0x3f7b4c, 0xc8782a, 0x7d8388, 0xc9a640, 0x8c2f3f];
    for (const side of [0, 1, 2, 3]) {
      for (let t = -6; t < W + 6; t += 6.6) {
        if (rnd() < 0.18) continue;
        const d = -4.2 - rnd() * 3, n = 1 + Math.floor(rnd() * 3.2);
        for (let k = 0; k < n; k++) {
          const along = t + (rnd() - 0.5) * 0.6, x = side < 2 ? along : (side === 2 ? d : W - d), z = side < 2 ? (side === 0 ? d : H - d) : along;
          cont.push({ p: [x, 1.3 + k * 2.6, z], s: side < 2 ? [6.1, 2.58, 2.44] : [2.44, 2.58, 6.1], c: vary(cols[Math.floor(rnd() * cols.length)], rnd(), 0.1) });
        }
      }
    }
    inst(unit, M(triMat(s, P({ color: 0xffffff, ...tex(s, 'corrugated'), metalness: 0.5 }), { tp: 0.42, ao: 0.25, roof: 0.4, roofColor: 0x4a4440 })), cont);
    // gantry cranes on the skyline
    const craneParts = [];
    for (const x of [-7, 7]) for (const z of [-5, 5]) craneParts.push(box(0.9, 34, 0.9, x, 17, z));
    craneParts.push(box(16, 1.6, 1.2, 0, 30, -5), box(16, 1.6, 1.2, 0, 30, 5), box(1.4, 1.8, 60, 0, 33, 12), box(5, 4, 5, 0, 35.5, 2), box(0.4, 10, 0.4, 0, 39, 10));
    for (let k = 0; k < 6; k++) craneParts.push(box(0.35, 0.35, 15, (k % 2 ? 7 : -7), 8 + Math.floor(k / 2) * 8, 0, undefined, [0.55, 0, 0]));
    inst(G(merge(craneParts)), M(std({ color: 0x3a3534, roughness: 0.7, metalness: 0.4 })), [{ p: [cx - 40, 0, cz - 95], ry: 0.3, c: 0xc0622e }, { p: [cx + 45, 0, cz - 90], ry: -0.2, c: 0xb05a2a }, { p: [cx + 100, 0, cz + 20], ry: 1.4, c: 0x9a5530 }], { recv: false });
    glowList.push(...[[cx - 40, 41, cz - 95], [cx + 45, 41, cz - 90], [cx + 100, 41, cz + 20]].map((p) => ({ p, s: 0.6, c: 0xff2a1a })));
    // skyline: warehouses and plant buildings
    skyline({ n: 34, dMin: 70, dMax: 170, hMin: 8, hMax: 34, wMin: 14, wMax: 36, color: 0x7b746c, lit: 0.45, litColor: 0xffb060, y0: 0 });
    // stacks
    inst(G(new THREE.CylinderGeometry(1.4, 2.2, 1, 14)), M(std({ color: 0x6f6863, roughness: 0.9 })), [[-70, 55], [-62, 48], [90, 70]].map(([x, h]) => ({ p: [cx + x, h / 2, cz - 120 + h], s: [1, h, 1] })), { recv: false });
    glowList.push({ p: [cx - 70, 55.5, cz - 120 + 55], s: 0.8, c: 0xff2a1a }, { p: [cx + 90, 70.5, cz - 50], s: 0.8, c: 0xff2a1a });
    // roller doors + clerestory windows + pipes + lamps on the yard walls
    const doors = pick(bFaces, 0.1, 31).slice(0, 5);
    inst(G(new THREE.PlaneGeometry(1, 1)), M(std({ color: 0xffffff, ...tex(s, 'shutter'), metalness: 0.4, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1 })),
      doors.map((f) => ({ p: [f.px + f.nx * 0.03, 1.7, f.pz + f.nz * 0.03], ry: f.ry, s: [C * 0.92, 3.4, 1] })), { cast: false });
    const wins = bFaces.filter((f, i) => i % 2 === 0 && !doors.includes(f));
    inst(G(new THREE.PlaneGeometry(1, 1)), M(std({ color: 0xffffff, ...tex(s, 'windowStrip'), emissive: 0xffffff, emissiveIntensity: 2.2, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1 })),
      wins.map((f) => ({ p: [f.px + f.nx * 0.03, 4.15, f.pz + f.nz * 0.03], ry: f.ry, s: [C * 0.9, 0.9, 1] })), { cast: false });
    const pipeG = G(merge([limb([0, 0, -1.02], [0, 0, 1.02], 0.11, { capsule: false, seg: 10 }), limb([0, 0.25, -1.02], [0, 0.25, 1.02], 0.07, { capsule: false, seg: 8, color: 0x8a6a4a }), box(0.1, 0.5, 0.1, 0, 0.05, 0.6, 0x333333)].map((p) => ({ ...p, pos: [p.pos[0], p.pos[1], p.pos[2]] }))));
    inst(pipeG, M(std({ color: 0xffffff, vertexColors: true, metalness: 0.7, roughness: 0.45 })),
      bFaces.map((f) => ({ p: [f.px + f.nx * 0.2, 3.35, f.pz + f.nz * 0.2], ry: f.ry + Math.PI / 2, c: 0x8d969e })), { cast: false });
    const lamps = bFaces.filter((f, i) => i % 7 === 3);
    lampHeads(lamps, 0xffa040, 5.1, 3.2);
    // barrels and pallets in the corners and along the walls
    const drums = [], pallets = [];
    bFaces.forEach((f, i) => {
      const r = hash(f.x, f.z, 41);
      if (r < 0.22 && !doors.includes(f)) for (let k = 0; k < 1 + Math.floor(r * 12) % 3; k++) {
        const t = (k - 1) * 0.62, x = f.px + f.nx * 0.42 + (f.nz ? t : 0), z = f.pz + f.nz * 0.42 + (f.nx ? t : 0);
        drums.push({ p: [x, 0, z], ry: r * 9 + k, c: [0x2f5a8a, 0xa13a2a, 0x3c6e3e, 0xc9a23a][Math.floor(hash(i, k, 3) * 4)] }); props.push({ x, z, r: 0.3 });
      } else if (r > 0.86 && !doors.includes(f)) {
        const x = f.px + f.nx * 0.75, z = f.pz + f.nz * 0.75;
        pallets.push({ p: [x, 0, z], ry: f.ry + (r - 0.9), c: vary(0xffffff, r, 0.1) });
        if (r > 0.93) pallets.push({ p: [x, 0.15, z], ry: f.ry + 0.2, c: vary(0xffffff, 1 - r, 0.1) });
        props.push({ x, z, r: 0.6 });
      }
    });
    drumsMesh(drums); palletMesh(pallets);
    // floor paint: lane lines, hazard pads, puddles
    const lines = [];
    for (let k = 0; k < 3; k++) { const t = 9 + k * 15; lines.push({ p: [t, 0.012, cz], s: [0.16, 1, H - 4] }, { p: [cx, 0.012, t], s: [W - 4, 1, 0.16] }); }
    inst(G(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), M(std({ color: 0xffffff, map: tex(s, 'paint').map, transparent: true, depthWrite: false, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })), lines, { cast: false, order: 1 });
    decals('hazard', iFaces.filter((f, i) => i % 3 === 0).map((f) => ({ p: [f.px + f.nx * 0.55, 0.013, f.pz + f.nz * 0.55], ry: f.ry, s: [C, 1, 1] })));
    puddles(34);
  } else if (id === 'rooftops') {
    // the building we stand on + city towers
    skyline({ n: 1, fixed: [{ p: [cx, -30.06, cz], s: [W + 1.2, 60, H + 1.2] }], color: 0x8d8a86, lit: 0.55, litColor: 0xffc27a, cols: 4, rows: 5 });
    skyline({ n: 70, dMin: 42, dMax: 190, hMin: -20, hMax: 70, wMin: 12, wMax: 26, color: 0x9a948c, lit: 0.5, litColor: 0xffc27a, y0: -60, cols: 4, rows: 6, avia: true });
    // a water tank on a stand on the biggest roof block, antennas on others
    const blocks = iFaces.length ? [...new Set(iFaces.map((f) => `${f.x},${f.z}`))].map((k) => k.split(',').map(Number)) : [];
    const tank = merge([{ geo: new THREE.CylinderGeometry(1.3, 1.3, 2.4, 18), pos: [0, 3.0, 0], color: 0x6b5a48 }, { geo: new THREE.ConeGeometry(1.45, 0.7, 18), pos: [0, 4.55, 0], color: 0x4a4038 },
      ...[[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([a, b]) => limb([a * 0.9, 0, b * 0.9], [a * 0.8, 1.8, b * 0.8], 0.07, { capsule: false, color: 0x2e2e30 })), box(2.2, 0.12, 2.2, 0, 1.8, 0, 0x333333)]);
    const tanks = blocks.filter(([x, z], i) => hash(x, z, 61) < 0.06).slice(0, 3);
    inst(G(tank), M(std({ color: 0xffffff, vertexColors: true, roughness: 0.85, ...ptex(s, 'wood', { color: 0x9a7a5a, seed: 2 }) })), tanks.map(([x, z]) => ({ p: [x * C + C / 2, hgt[z][x] + 0.14, z * C + C / 2], ry: hash(x, z, 2) * 3 })));
    const ant = merge([limb([0, 0, 0], [0, 3.5, 0], 0.04, { capsule: false, color: 0x9aa0a6 }), limb([-0.5, 2.6, 0], [0.5, 2.6, 0], 0.025, { capsule: false, color: 0x9aa0a6 }), limb([-0.35, 3.1, 0], [0.35, 3.1, 0], 0.025, { capsule: false, color: 0x9aa0a6 }),
      { geo: new THREE.SphereGeometry(0.45, 14, 8, 0, Math.PI * 2, 0, 1.1), pos: [0.6, 0.6, 0], rot: [0, 0, -1.2], color: 0xd8d8d8 }]);
    const ants = blocks.filter(([x, z]) => hash(x, z, 71) < 0.12).slice(0, 8);
    inst(G(ant), M(std({ color: 0xffffff, vertexColors: true, metalness: 0.6, roughness: 0.4 })), ants.map(([x, z]) => ({ p: [x * C + C / 2, hgt[z][x] + 0.14, z * C + C / 2], ry: hash(x, z, 9) * 6 })));
    glowList.push(...ants.map(([x, z]) => ({ p: [x * C + C / 2, hgt[z][x] + 3.7, z * C + C / 2], s: 0.12, c: 0xff2020 })));
    // neon signs on the roof blocks
    const neon = iFaces.filter((f, i) => hash(f.x, f.z + i, 81) < 0.16 && f.h > 3.2);
    const nCols = [0xff2d95, 0x22d3ee, 0xa3ff3a, 0xffb020];
    const frames = [];
    const dim = (c, k) => { const q = new THREE.Color(c).multiplyScalar(k); return q.getHex(); };
    neon.forEach((f, i) => {
      const c = nCols[i % nCols.length], y = f.h - 1.0, al = f.nz ? [1, 0] : [0, 1], o = (k) => [f.px + f.nx * k, f.pz + f.nz * k];
      const [px, pz] = o(0.1), [bx, bz] = o(0.13);
      glowList.push({ p: [px, y, pz], ry: f.ry, s: [1.9, 1.0, 0.03], c: dim(c, 0.28), box: true }, // lit panel
        { p: [bx, y + 0.5, bz], ry: f.ry, s: [1.95, 0.05, 0.04], c, box: true }, { p: [bx, y - 0.5, bz], ry: f.ry, s: [1.95, 0.05, 0.04], c, box: true },
        { p: [bx + al[0] * 0.95, y, bz + al[1] * 0.95], ry: f.ry, s: [0.05, 1.0, 0.04], c, box: true }, { p: [bx - al[0] * 0.95, y, bz - al[1] * 0.95], ry: f.ry, s: [0.05, 1.0, 0.04], c, box: true },
        { p: [bx - al[0] * 0.3, y + 0.12, bz - al[1] * 0.3], ry: f.ry, s: [0.9, 0.12, 0.04], c: dim(0xffffff, 0.7), box: true }, { p: [bx - al[0] * 0.45, y - 0.15, bz - al[1] * 0.45], ry: f.ry, s: [0.6, 0.07, 0.04], c: dim(0xffffff, 0.55), box: true });
      frames.push({ p: [f.px + f.nx * 0.05, y, f.pz + f.nz * 0.05], ry: f.ry, s: [2.1, 1.2, 0.08] }, { p: [f.px + f.nx * 0.2, y - 0.75, f.pz + f.nz * 0.2], ry: f.ry, s: [0.08, 0.5, 0.35] });
    });
    inst(unit, M(std({ color: 0x15161a, roughness: 0.4, metalness: 0.5 })), frames, { cast: false });
    // doors in the roof blocks, vents, railing posts on the parapet
    inst(G(new THREE.PlaneGeometry(1, 1)), M(std({ color: 0x8a96a0, ...tex(s, 'shutter'), metalness: 0.5, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1 })),
      iFaces.filter((f, i) => hash(f.x, f.z, 91 + i) < 0.12).map((f) => ({ p: [f.px + f.nx * 0.03, 1.1, f.pz + f.nz * 0.03], ry: f.ry, s: [1.1, 2.2, 1] })), { cast: false });
    const vent = merge([limb([0, 0, 0], [0, 0.9, 0], 0.16, { capsule: false, seg: 10, color: 0x9aa0a6 }), { geo: new THREE.ConeGeometry(0.3, 0.25, 10), pos: [0, 1.05, 0], color: 0x7a8086 }]);
    const vents = [];
    bFaces.forEach((f, i) => { if (hash(f.x, f.z, 51) < 0.12) { const x = f.px + f.nx * 0.45, z = f.pz + f.nz * 0.45; vents.push({ p: [x, 0, z] }); props.push({ x, z, r: 0.25 }); } });
    inst(G(vent), M(std({ color: 0xffffff, vertexColors: true, metalness: 0.7, roughness: 0.4 })), vents, { cast: false });
    const rail = [];
    bFaces.forEach((f) => rail.push({ p: [f.px - f.nx * 0.2, 1.75, f.pz - f.nz * 0.2], ry: f.ry, s: [C, 0.06, 0.06] }, { p: [f.px - f.nx * 0.2, 1.5, f.pz - f.nz * 0.2], ry: f.ry, s: [0.06, 0.6, 0.06] }));
    inst(unit, M(std({ color: 0x9ea6ad, metalness: 0.8, roughness: 0.35 })), rail, { cast: false, recv: false });
    lampHeads(bFaces.filter((f, i) => i % 9 === 4), 0xbfe0ff, 1.9, 0, true);
    const ducts = [], sky = [];
    faces.forEach((f, i) => {
      const r = hash(f.x * 3 + f.nx, f.z * 3 + f.nz, 171);
      if (r < 0.14) { const x = f.px + f.nx * 0.35, z = f.pz + f.nz * 0.35; ducts.push({ p: [x, 0.3, z], ry: f.ry + Math.PI / 2, c: vary(0xc9ced3, r * 7 % 1, 0.08) }); props.push({ x, z, r: 0.35 }); }
      else if (r > 0.9 && !f.border) { const x = f.px + f.nx * 0.85, z = f.pz + f.nz * 0.85; sky.push({ p: [x, 0, z], ry: f.ry }); props.push({ x, z, r: 0.6 }); }
    });
    inst(G(merge([{ geo: rbox(0.5, 0.5, 1.9, 0.05, 2), color: 0xffffff }, { geo: rbox(0.56, 0.56, 0.08, 0.02, 1), pos: [0, 0, 0.9], color: 0x9aa0a6 }, { geo: rbox(0.56, 0.56, 0.08, 0.02, 1), pos: [0, 0, -0.9], color: 0x9aa0a6 }, box(0.08, 0.3, 0.08, 0, -0.35, 0.6, 0x55595e), box(0.08, 0.3, 0.08, 0, -0.35, -0.6, 0x55595e)])),
      M(std({ color: 0xffffff, ...ptex(s, 'metalPanel', { color: 0xc0c4c8, seed: 23 }), metalness: 0.7, roughness: 0.9 })), ducts);
    inst(G(merge([{ geo: rbox(1.2, 0.3, 1.2, 0.04, 1), pos: [0, 0.15, 0], color: 0x8d9196 }, { geo: new THREE.ConeGeometry(0.78, 0.38, 4, 1).rotateY(Math.PI / 4), pos: [0, 0.48, 0], color: 0x2c4a5a }])),
      M(std({ color: 0xffffff, roughness: 0.15, metalness: 0.3, envMapIntensity: 2 })), sky);
    // floor: landing pad circle, puddles
    const pad = memo(s, 'padtex', () => canvasTex(s, 256, 256, (g, w) => {
      g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 10; g.beginPath(); g.arc(w / 2, w / 2, w * 0.44, 0, 7); g.stroke();
      g.lineWidth = 4; g.beginPath(); g.arc(w / 2, w / 2, w * 0.38, 0, 7); g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillRect(w * 0.36, w * 0.3, 18, w * 0.4); g.fillRect(w * 0.64 - 18, w * 0.3, 18, w * 0.4); g.fillRect(w * 0.36, w / 2 - 9, w * 0.28, 18);
    }));
    inst(G(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), M(std({ color: 0xf3d36a, map: pad, transparent: true, depthWrite: false, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -1 })), [{ p: [cx, 0.012, cz], s: [9, 1, 9] }], { cast: false, order: 1 });
    puddles(22);
  } else {
    // desert compound: town skyline, mesas, palms, awnings, wooden doors, drifts of sand
    skyline({ n: 40, dMin: 34, dMax: 110, hMin: 5, hMax: 13, wMin: 8, wMax: 18, color: 0xd2b48a, lit: 0.0, litColor: 0xffc27a, y0: 0, cols: 3, rows: 3, roofColor: 0xb49770 });
    const rockM = M(std({ color: 0xc49a72, ...ptex(s, 'rock', { color: 0xb88a62, seed: 4, repeat: [3, 3] }), roughness: 1 }));
    const mesas = [];
    for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.283 + rnd(), d = 170 + rnd() * 60; mesas.push({ p: [cx + Math.cos(a) * d, 0, cz + Math.sin(a) * d], s: [40 + rnd() * 50, 18 + rnd() * 26, 30 + rnd() * 40], ry: rnd() * 3 }); }
    inst(G(new THREE.CylinderGeometry(0.75, 1, 1, 7, 1).translate(0, 0.5, 0)), rockM, mesas, { cast: false });
    palms();
    const aw = iFaces.filter((f, i) => hash(f.x, f.z, 101 + i) < 0.14);
    inst(G(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5)), M(std({ color: 0xffffff, ...tex(s, 'stripes'), side: THREE.DoubleSide, roughness: 1 })),
      aw.map((f, i) => ({ p: [f.px, Math.min(f.h - 0.3, 2.5), f.pz], ry: f.ry, rx: 0.32, s: [C * 0.95, 1, 1.3], c: [0xffffff, 0x9fc0ff, 0xffe0a0][i % 3] })));
    inst(G(new THREE.PlaneGeometry(1, 1)), M(std({ color: 0xffffff, ...tex(s, 'door'), roughness: 1, polygonOffset: true, polygonOffsetFactor: -1 })),
      bFaces.filter((f, i) => hash(f.x, f.z, 111 + i) < 0.12).map((f) => ({ p: [f.px + f.nx * 0.03, 1.15, f.pz + f.nz * 0.03], ry: f.ry, s: [1.2, 2.3, 1] })), { cast: false });
    // clay pots & wood barrels along walls
    const pots = [], drums = [];
    faces.forEach((f, i) => {
      const r = hash(f.x, f.z, 121 + (f.nx + 2) * 7 + f.nz);
      const x = f.px + f.nx * 0.4, z = f.pz + f.nz * 0.4;
      if (r < 0.1) { pots.push({ p: [x, 0, z], ry: r * 30, s: 0.8 + r * 3, c: vary(0xffffff, r * 10 % 1, 0.15) }); props.push({ x, z, r: 0.3 }); }
      else if (r > 0.93) { drums.push({ p: [x, 0, z], ry: r * 10, c: 0x7a5a3a }); props.push({ x, z, r: 0.3 }); }
    });
    const pot = new THREE.LatheGeometry([[0, 0], [0.18, 0.02], [0.3, 0.25], [0.33, 0.45], [0.22, 0.75], [0.15, 0.85], [0.19, 0.92], [0.17, 0.95]].map(([a, b]) => new THREE.Vector2(a, b)), 14);
    inst(G(pot), M(std({ color: 0xb4683e, roughness: 0.85, ...ptex(s, 'concrete', { color: 0xc07448, seed: 31 }) })), pots);
    drumsMesh(drums);
    decals('sanddrift', faces.filter((f, i) => hash(f.x, f.z, 131 + i) < 0.4).map((f) => ({ p: [f.px + f.nx * 0.5, 0.013, f.pz + f.nz * 0.5], ry: f.ry + Math.PI, s: [C * 1.3, 1, 1.2] })));
  }

  // ---- extra dressing on every map: trim bands, wall fixtures, small crate stacks, scaffolds ----
  {
    const bandY = { warehouse: 2.5, rooftops: 2.6, courtyard: 2.3 }[id];
    inst(unit, capMat, faces.filter((f) => f.h > bandY + 0.4).map((f) => ({ p: [f.px + f.nx * 0.05, bandY, f.pz + f.nz * 0.05], ry: f.ry, s: [C, 0.16, 0.12], c: vary(0xffffff, hash(f.x, f.z, 3), 0.05) })), { cast: false });
    const fix = [], fixGlow = [], lan = [];
    faces.forEach((f, i) => {
      const r = hash(f.x * 7 + f.nx, f.z * 7 + f.nz, 141);
      if (r > 0.16 || f.h < 2.4) return;
      const ox = f.px + f.nx * 0.14, oz = f.pz + f.nz * 0.14;
      if (id === 'warehouse') { fix.push({ p: [ox, 1.5, oz], ry: f.ry, s: [0.6, 0.85, 0.26], c: vary(r < 0.08 ? 0x8a9298 : 0x6f7a5c, r * 6 % 1, 0.08) }, { p: [ox, 2.6, oz], ry: f.ry, s: [0.07, 1.4, 0.07], c: 0x50565c }); fixGlow.push({ p: [f.px + f.nx * 0.28, 1.75, f.pz + f.nz * 0.28], s: 0.035, c: r < 0.08 ? 0x30ff60 : 0xff3020 }); }
      else if (id === 'rooftops') { fix.push({ p: [f.px + f.nx * 0.22, 2.1, f.pz + f.nz * 0.22], ry: f.ry, s: [0.85, 0.55, 0.42], c: 0xc8ccd0 }, { p: [ox, f.h / 2, oz], ry: f.ry, s: [0.1, f.h, 0.1], c: 0x5a5e62 }); }
      else { lan.push({ p: [f.px, 1.9, f.pz], ry: f.ry }); fixGlow.push({ p: [f.px + f.nx * 0.3, 1.86, f.pz + f.nz * 0.3], s: 0.04, c: 0xa8581c }); }
    });
    inst(unit, M(std({ color: 0xffffff, ...ptex(s, 'metalPanel', { color: 0xb0b4b8, seed: 17 }), metalness: 0.55, roughness: 1 })), fix, { cast: false });
    glowList.push(...fixGlow);
    if (lan.length) { // wall lantern: bracket, caged body with a small warm flame
      const lp = [limb([0, 0.2, 0.02], [0, 0.2, 0.3], 0.012, { capsule: false, seg: 6, color: 0x2a2622 }), limb([0, 0.2, 0.3], [0, 0.12, 0.3], 0.01, { capsule: false, seg: 6, color: 0x2a2622 }), { geo: new THREE.ConeGeometry(0.1, 0.08, 4).rotateY(Math.PI / 4), pos: [0, 0.08, 0.3], color: 0x3a332c }, box(0.13, 0.02, 0.13, 0, -0.12, 0.3, 0x3a332c)];
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) lp.push(box(0.012, 0.18, 0.012, a * 0.055, -0.03, 0.3 + b * 0.055, 0x2a2622));
      inst(G(merge(lp)), M(std({ color: 0xffffff, roughness: 0.6, metalness: 0.5 })), lan, { cast: false });
    }
    const small = [];
    faces.forEach((f) => {
      const r = hash(f.x * 5 + f.nz, f.z * 5 + f.nx, 151);
      if (r > 0.12 || f.border === false && f.h < 2.5) return;
      const t = (r - 0.06) * 6, x = f.px + f.nx * 0.5 + (f.nz ? t : 0), z = f.pz + f.nz * 0.5 + (f.nx ? t : 0);
      small.push({ p: [x, 0.35, z], ry: f.ry + r * 3, s: [0.7, 0.7, 0.7], c: vary(0xffffff, r * 9 % 1, 0.14) });
      if (r < 0.05) small.push({ p: [x + 0.05, 0.95, z - 0.04], ry: f.ry + 0.5, s: [0.5, 0.5, 0.5], c: vary(0xffffff, r * 17 % 1, 0.14) });
      props.push({ x, z, r: 0.45 });
    });
    inst(crateGeo, crateMat, small, { cast: false });
    if (id !== 'rooftops') { // scaffold against a few yard walls: poles, two decks, braces
      const sp = [];
      for (const x of [-0.85, 0.85]) for (const z of [0.15, 1.05]) sp.push(limb([x, 0, z], [x, 3.6, z], 0.045, { capsule: false, seg: 6, color: 0x8a8f94 }));
      for (const y of [1.7, 3.3]) { sp.push(box(1.9, 0.05, 1.0, 0, y, 0.6, 0x9a7a52)); sp.push(box(1.9, 0.04, 0.04, 0, y + 0.9, 1.05, 0x8a8f94)); }
      sp.push(limb([-0.85, 0.2, 1.05], [0.85, 1.65, 1.05], 0.03, { capsule: false, seg: 5, color: 0x8a8f94 }), limb([0.85, 1.8, 1.05], [-0.85, 3.25, 1.05], 0.03, { capsule: false, seg: 5, color: 0x8a8f94 }));
      const sg = G(merge(sp));
      const spots = bFaces.filter((f) => hash(f.x, f.z, 161) < 0.07).slice(0, 4);
      inst(sg, M(std({ color: 0xffffff, ...ptex(s, 'wood', { color: 0xb08a5c, seed: 11 }), roughness: 0.9, metalness: 0.2 })), spots.map((f) => ({ p: [f.px, 0, f.pz], ry: f.ry })));
      spots.forEach((f) => { const ax = f.nz ? 1 : 0, az = f.nx ? 1 : 0; for (const o of [-0.85, 0.85]) props.push({ x: f.px + f.nx * 1.05 + ax * o, z: f.pz + f.nz * 1.05 + az * o, r: 0.12 }); });
    }
  }

  // glowing fixtures (one draw call: emissive with per-instance colour)
  if (glowList.length) {
    const gm = M(new THREE.MeshLambertMaterial({ color: 0x000000, emissive: 0xffffff, emissiveIntensity: 1 }));
    gm.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_COLOR\n totalEmissiveRadiance *= vColor.rgb * 1.8;\n#endif'); }; // the fragment stage only gets USE_COLOR for instance colours
    gm.customProgramCacheKey = () => 'strikeglow';
    const sph = G(new THREE.SphereGeometry(1, 10, 6));
    inst(sph, gm, glowList.filter((g) => !g.box), { cast: false, recv: false });
    inst(unit, gm, glowList.filter((g) => g.box), { cast: false, recv: false });
  }

  // ---- helpers used above ----
  function jersey() {
    const sh = new THREE.Shape([[-0.3, 0], [0.3, 0], [0.24, 0.12], [0.12, 0.3], [0.1, 0.82], [-0.1, 0.82], [-0.12, 0.3], [-0.24, 0.12]].map(([a, b]) => new THREE.Vector2(a, b)));
    const g = new THREE.ExtrudeGeometry(sh, { depth: 1.8, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 1 }).translate(0, 0, -0.9);
    return [{ geo: g, scl: [1, 1.45, 1] }];
  }
  function skyline({ n, fixed, dMin, dMax, hMin, hMax, wMin, wMax, color, lit, litColor, y0 = 0, cols = 4, rows = 6, roofColor = 0x2a2a2e, avia = false }) {
    const ft = ptex(s, 'facade', { color, lit, litColor, cols, rows, seed: 3 + cols, size: 256 });
    const mat = M(triMat(s, { color: 0xffffff, ...ft, emissive: 0xffffff, emissiveIntensity: lit ? 2.4 : 0, roughness: 1, metalness: 0 }, { tp: 1 / 12, roof: 1, roofColor, lambert: true }));
    const list = fixed || [];
    for (let i = 0; i < n && !fixed; i++) {
      const a = rnd() * 6.283, d = dMin + rnd() * (dMax - dMin), top = hMin + rnd() * (hMax - hMin), w = wMin + rnd() * (wMax - wMin), dp = wMin + rnd() * (wMax - wMin);
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (Math.abs(x - cx) < W / 2 + w / 2 + 4 && Math.abs(z - cz) < H / 2 + dp / 2 + 4) continue;
      list.push({ p: [x, (top + y0) / 2, z], s: [w, top - y0, dp], c: vary(0xffffff, rnd(), 0.12) });
      if (avia && top > 30) glowList.push({ p: [x, top + 0.6, z], s: 0.35, c: 0xff2a1a });
    }
    inst(unit, mat, list, { cast: false, recv: false });
  }
  function lampHeads(list, color, y, cone, post = false) {
    const head = [], light = [], cones = [], posts = [];
    list.forEach((f) => {
      const x = f.px + f.nx * 0.55, z = f.pz + f.nz * 0.55;
      head.push({ p: [x - f.nx * 0.25, y + 0.1, z - f.nz * 0.25], ry: f.ry, s: 1 });
      light.push({ p: [x - f.nx * 0.1, y + 0.02, z - f.nz * 0.1], ry: f.ry, s: [0.3, 0.02, 0.42], c: color, box: true });
      if (cone) cones.push({ p: [x, y - cone / 2, z], s: [1, cone, 1] });
      if (post) posts.push({ p: [f.px - f.nx * 0.1, y / 2, f.pz - f.nz * 0.1], s: [0.08, y, 0.08] });
    });
    const lampGeo = G(merge([{ geo: rbox(0.46, 0.16, 0.8, 0.06, 2), pos: [0, 0.04, 0.12], color: 0x6a6e73 }, { geo: rbox(0.38, 0.05, 0.6, 0.02, 1), pos: [0, -0.04, 0.16], color: 0x2a2c2f }, limb([0, 0.05, -0.28], [0, 0.05, -0.6], 0.035, { capsule: false, seg: 8, color: 0x55595e }), { geo: rbox(0.16, 0.24, 0.05, 0.015, 1), pos: [0, 0.05, -0.62], color: 0x44474b }]));
    inst(lampGeo, M(std({ color: 0xffffff, roughness: 0.45, metalness: 0.6 })), head, { cast: false, recv: false });
    if (posts.length) inst(unit, M(std({ color: 0x55595e, roughness: 0.5, metalness: 0.6 })), posts, { cast: false, recv: false });
    glowList.push(...light);
    if (cones.length) {
      const cm = M(new THREE.MeshBasicMaterial({ color, alphaMap: gradTex(s, 'cone'), transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: true }));
      inst(G(new THREE.CylinderGeometry(0.35, 2.2, 1, 20, 1, true)), cm, cones, { cast: false, recv: false, order: 5 });
      // the cone texture fades downwards: cylinder uv.v runs bottom 0 -> top 1, canvas top = v 1
    }
  }
  function drumsMesh(list) {
    if (!list.length) return;
    const prof = [[0, 0], [0.29, 0], [0.3, 0.02], [0.3, 0.3], [0.315, 0.31], [0.3, 0.32], [0.3, 0.6], [0.315, 0.61], [0.3, 0.62], [0.3, 0.86], [0.29, 0.88], [0.27, 0.885], [0, 0.885]];
    const g = G(new THREE.LatheGeometry(prof.map(([a, b]) => new THREE.Vector2(a, b)), 18));
    inst(g, M(std({ color: 0xffffff, ...ptex(s, 'metalPanel', { color: 0xb8b8b8, seed: 9 }), metalness: 0.55, roughness: 0.9 })), list, { cast: false });
  }
  function palletMesh(list) {
    if (!list.length) return;
    const parts = [];
    for (let k = 0; k < 5; k++) parts.push(box(1.2, 0.025, 0.14, 0, 0.135, -0.48 + k * 0.24, 0xb08a5a));
    for (let k = 0; k < 3; k++) parts.push(box(1.2, 0.1, 0.1, 0, 0.07, -0.45 + k * 0.45, 0x9a7a4e));
    inst(G(merge(parts)), M(std({ color: 0xffffff, vertexColors: true, ...ptex(s, 'wood', { color: 0xb59366, seed: 5 }), roughness: 1 })), list, { cast: false });
  }
  function decals(kind, list) {
    if (!list.length) return;
    inst(G(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), M(std({ color: 0xffffff, ...tex(s, kind), transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })), list, { cast: false, order: 1 });
  }
  function puddles(n) {
    const list = [];
    for (let i = 0; i < n * 3 && list.length < n; i++) {
      const x = Math.floor(rnd() * map.w), z = Math.floor(rnd() * map.h);
      if (map.blocked(x, z)) continue;
      list.push({ p: [x * C + rnd() * C, 0.011, z * C + rnd() * C], ry: rnd() * 3, s: [1.2 + rnd() * 2.8, 1, 0.8 + rnd() * 1.6] });
    }
    const pm = M(std({ color: 0xffffff, map: tex(s, 'puddle').map, transparent: true, depthWrite: false, roughness: 0.02, metalness: 0.2, envMapIntensity: 2.2, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
    inst(G(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), pm, list, { cast: false, order: 1 });
  }
  function palms() {
    const parts = [], fr = [];
    let px = 0, py = 0;
    for (let k = 0; k < 8; k++) { const nx = px + 0.12 + k * 0.03, ny = py + 0.95; parts.push(limb([px, py, 0], [nx, ny, 0], 0.17 - k * 0.012, { capsule: false, seg: 9, color: k % 2 ? 0x7a6448 : 0x6b5840 })); px = nx; py = ny; }
    const top = [px, py, 0];
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * 6.283, droop = 0.35 + (k % 3) * 0.18;
      fr.push({ geo: new THREE.PlaneGeometry(0.9, 3.6, 1, 4).translate(0, 1.8, 0).rotateX(Math.PI / 2 - droop).rotateY(a), pos: top, color: 0xffffff });
    }
    const trunk = G(merge(parts));
    const leaves = merge(fr);
    // bend leaf tips down
    const pa = leaves.attributes.position;
    for (let i = 0; i < pa.count; i++) { const dx = pa.getX(i) - top[0], dz = pa.getZ(i) - top[2], d = Math.hypot(dx, dz); pa.setY(i, pa.getY(i) - d * d * 0.09); }
    leaves.computeVertexNormals();
    G(leaves);
    const list = [];
    for (let i = 0; i < 18; i++) {
      const side = i % 4, t = rnd() * (W + 12) - 6, d = -2.5 - rnd() * 9;
      const x = side < 2 ? t : (side === 2 ? d : W - d), z = side < 2 ? (side === 0 ? d : H - d) : t;
      list.push({ p: [x, 0, z], ry: rnd() * 6.283, s: 0.8 + rnd() * 0.45 });
    }
    inst(trunk, M(std({ color: 0xffffff, vertexColors: true, ...ptex(s, 'wood', { color: 0x8a7458, seed: 8 }), roughness: 1 })), list);
    inst(leaves, M(std({ color: 0xffffff, ...tex(s, 'leaf'), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 })), list);
  }

  return {
    group, hgt, props,
    dispose() { owned.forEach((o) => o.dispose()); group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); }); },
  };
}
