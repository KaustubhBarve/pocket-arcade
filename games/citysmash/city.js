// City Smash world: destructible block towers with continuous lit facades, streets, lamps, parks, then
// low suburbs, an outer ring of mid-rises and a hazy skyline to the horizon (all instanced, never destructible).
import { THREE } from '../../lib/scene3d.js';
import { pbrTex, stdMat, canvasTex, shade } from '../../lib/look.js';
import { mulberry32 } from '../../lib/rng.js';
import * as M from './models.js';
import * as L from './logic.js';

const T = L.TUNING, B = T.block;
export const GROUND = 0.2; // sidewalk top: blocks stand on it
const TILE = [4 * B, 6 * B]; // facade texture tile: 4 bays x 6 storeys

// Facade material. Texture coordinates come from each block's place in its building (aHome), not from the
// box's own UVs, so windows run continuously across blocks and stay put while a collapsing chunk moves.
// Without HOME (decor buildings) they come from the instance's world position. Roofs get plain concrete;
// aHeat makes freshly laser-cut blocks glow molten.
function facadeMat(s, tex, home) {
  const m = new THREE.MeshStandardMaterial({ ...tex, color: 0xffffff, roughness: 1, metalness: 0.05, emissive: 0xffffff, emissiveIntensity: 2.6 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
${home ? 'attribute vec4 aHome; attribute float aHeat;' : ''}
varying float vRoof; varying float vHeat; varying float vStyle; varying float vSeed;`)
      .replace('#include <uv_vertex>', `
${home ? `vec3 op = aHome.xyz + position * ${B.toFixed(2)}; float seed = aHome.w; vHeat = aHeat;`
    : `vec3 op = (instanceMatrix * vec4(position, 1.0)).xyz; float seed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5); vHeat = 0.0;`}
vRoof = step(0.5, normal.y) + step(0.5, -normal.y);
vSeed = seed; vStyle = fract(seed * 7.31); // 0-.4 classic, .4-.7 narrow windows, .7-1 glass curtain wall
vec2 wuv = abs(normal.x) > 0.5 ? vec2(op.z * sign(normal.x), op.y) : vec2(-op.x * sign(normal.z), op.y);
if (vStyle > 0.4 && vStyle < 0.7) wuv.x *= 2.0;
if (vRoof > 0.5) wuv = op.xz * 0.37;
wuv = wuv / vec2(${TILE[0].toFixed(2)}, ${TILE[1].toFixed(2)}) + floor(seed * vec2(4.0, 6.0) * 7.0) / vec2(4.0, 6.0);
#ifdef USE_MAP
vMapUv = wuv;
#endif
#ifdef USE_NORMALMAP
vNormalMapUv = wuv;
#endif
#ifdef USE_ROUGHNESSMAP
vRoughnessMapUv = wuv;
#endif
#ifdef USE_EMISSIVEMAP
vEmissiveMapUv = wuv;
#endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vRoof; varying float vHeat; varying float vStyle; varying float vSeed;')
      .replace('#include <map_fragment>', `#include <map_fragment>
if (vRoof > 0.5) diffuseColor.rgb = mix(vec3(0.33, 0.32, 0.31), vec3(0.42, 0.4, 0.38), diffuseColor.g);
float glassK = 0.0; vec2 gcell = vMapUv * vec2(4.0, 6.0);
if (vStyle > 0.7 && vRoof < 0.5) { // glass curtain wall: mullions per bay, a spandrel band per storey, sky reflections
  vec2 f = fract(gcell);
  float frame = clamp(step(f.x, 0.03) + step(0.97, f.x) + step(0.92, f.y), 0.0, 1.0);
  diffuseColor.rgb = mix(mix(vec3(0.16, 0.24, 0.3), vec3(0.3, 0.4, 0.46), f.y), vec3(0.3, 0.31, 0.33), frame);
  glassK = 1.0 - frame;
}
diffuseColor.rgb *= 1.0 - 0.75 * vHeat;`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
if (glassK > 0.5) { roughnessFactor = 0.12; metalnessFactor = 0.45; }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (vStyle > 0.7) totalEmissiveRadiance = vec3(0.9, 0.62, 0.36) * glassK * step(0.82, fract(sin(floor(gcell.y) * 12.9898 + vSeed * 78.23) * 43758.5)); // lit office floors
totalEmissiveRadiance *= (1.0 - vRoof) * (1.0 - vHeat);
totalEmissiveRadiance += vec3(0.92, 0.3, 0.04) * vHeat * vHeat; // stays under the bloom threshold`);
  };
  m.customProgramCacheKey = () => 'csfacade' + home;
  return s.track(m);
}

export function buildWorld(s, city) {
  const { scene } = s;
  const r = mulberry32(21);
  const size = city.W * B, mid = size / 2, pitch = L.pitchOf();
  const inst = (geo, mat, n, cast = true, recv = true) => {
    const m = new THREE.InstancedMesh(geo, mat, n); m.castShadow = cast; m.receiveShadow = recv; m.frustumCulled = false; scene.add(m); return m;
  };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), e = new THREE.Euler(), col = new THREE.Color();
  const put = (m, i, x, y, z, sx, sy, sz, ry = 0) => { m4.compose(v.set(x, y, z), q.setFromEuler(e.set(0, ry, 0)), sc.set(sx, sy, sz)); m.setMatrixAt(i, m4); };

  const facadeTex = pbrTex(s, 'facade', { color: 0xd8d2c8, lit: 0.42, cols: 4, rows: 6, seed: 3, size: 512 });
  const office = pbrTex(s, 'facade', { color: 0x9fb0c0, lit: 0.3, cols: 4, rows: 6, seed: 8, size: 512 });

  // ---------- Destructible blocks ----------
  const bgeo = new THREE.BoxGeometry(1, 1, 1);
  const home = new Float32Array(city.total * 4), heat = new Float32Array(city.total);
  city.blocks.forEach((bl, i) => home.set([bl.i * B + B / 2, bl.k * B + B / 2 + GROUND, bl.j * B + B / 2, city.buildings[bl.b].seed], i * 4));
  bgeo.setAttribute('aHome', new THREE.InstancedBufferAttribute(home, 4));
  const heatAttr = new THREE.InstancedBufferAttribute(heat, 1); heatAttr.setUsage(THREE.DynamicDrawUsage);
  bgeo.setAttribute('aHeat', heatAttr);
  const blocks = inst(bgeo, facadeMat(s, facadeTex, true), city.total);
  blocks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  city.blocks.forEach((bl, i) => {
    const bd = city.buildings[bl.b];
    col.set(bd.color);
    if (bl.k === 0) col.multiplyScalar(0.8);
    blocks.setColorAt(i, col);
  });

  // ---------- Ground: suburb road grid texture, core asphalt, lots, markings ----------
  const CELL = 30;
  const subTex = canvasTex(s, 256, 256, (g, w) => {
    g.fillStyle = '#5d7d3f'; g.fillRect(0, 0, w, w);
    for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '20,40,10' : '150,170,90'},${Math.random() * 0.25})`; g.fillRect(Math.random() * w, Math.random() * w, 3, 3); }
    const road = w * 7 / CELL, walk = w * 1.2 / CELL;
    g.fillStyle = '#b9b4a8'; g.fillRect(0, 0, w, road + walk * 2); g.fillRect(0, 0, road + walk * 2, w);
    g.fillStyle = '#45484d'; g.fillRect(0, walk, w, road); g.fillRect(walk, 0, road, w);
    g.fillStyle = '#d8d2b0'; for (let x = 0; x < w; x += 16) { g.fillRect(x, walk + road / 2 - 1, 8, 2); g.fillRect(walk + road / 2 - 1, x, 2, 8); }
  }, [2400 / CELL, 2400 / CELL]);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), stdMat(s, 0xffffff, { map: subTex, rough: 0.95 }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(mid + 15, -0.02, mid + 15); ground.receiveShadow = true; scene.add(ground);
  subTex.offset.set(0, 0);

  const asphalt = new THREE.Mesh(new THREE.PlaneGeometry(size + 24, size + 24), stdMat(s, 0xffffff, { tex: pbrTex(s, 'asphalt', { repeat: [(size + 24) / 12, (size + 24) / 12] }), rough: 1 }));
  asphalt.rotation.x = -Math.PI / 2; asphalt.position.set(mid, 0.0, mid); asphalt.receiveShadow = true; scene.add(asphalt);

  const lotTex = pbrTex(s, 'concrete', { repeat: [3, 3] });
  const lots = inst(new THREE.BoxGeometry(1, 1, 1), stdMat(s, 0xffffff, { tex: lotTex, rough: 1 }), T.lots * T.lots, false, true);
  const parkSet = new Set(city.parks.map(([a, b]) => `${a},${b}`));
  const parkMat = stdMat(s, 0xffffff, { tex: pbrTex(s, 'grass', { repeat: [3, 3] }), rough: 1 });
  const parkLots = inst(new THREE.BoxGeometry(1, 1, 1), parkMat, Math.max(1, city.parks.length), false, true);
  let li = 0, pi = 0;
  const treeSpots = [];
  for (let a = 0; a < T.lots; a++) for (let b = 0; b < T.lots; b++) {
    const cx = (T.street + a * pitch + T.lotSize / 2) * B, cz = (T.street + b * pitch + T.lotSize / 2) * B, w = T.lotSize * B + 3;
    if (parkSet.has(`${a},${b}`)) {
      put(parkLots, pi++, cx, GROUND / 2, cz, w, GROUND, w);
      for (let k = 0; k < 7; k++) treeSpots.push([cx + (r() - 0.5) * w * 0.75, cz + (r() - 0.5) * w * 0.75, 0.9 + r() * 0.5]);
    } else put(lots, li++, cx, GROUND / 2, cz, w, GROUND, w);
  }
  lots.count = li; parkLots.count = pi;

  // Street markings: centre dashes, crosswalks at each intersection.
  const lineMat = stdMat(s, 0xe8e4d6, { rough: 0.6 });
  const marks = inst(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), lineMat, 2600, false, true);
  let mk = 0;
  const lines = []; for (let n = 0; n <= T.lots; n++) lines.push((n * pitch + T.street / 2) * B);
  for (const ln of lines) for (let t = 2; t < size - 2; t += 6) {
    const nearX = lines.some((l2) => Math.abs(t - l2) < T.street * B * 0.6);
    if (nearX) continue;
    put(marks, mk++, ln, 0.03, t, 0.22, 1, 2.8); put(marks, mk++, t, 0.03, ln, 2.8, 1, 0.22);
  }
  for (const x of lines) for (const z of lines) for (let k = -3; k <= 3; k++) {
    const o = k * 1.0, d = T.street * B * 0.5 + 1.6;
    put(marks, mk++, x + o, 0.03, z - d, 0.5, 1, 2.2); put(marks, mk++, x + o, 0.03, z + d, 0.5, 1, 2.2);
    put(marks, mk++, x - d, 0.03, z + o, 2.2, 1, 0.5); put(marks, mk++, x + d, 0.03, z + o, 2.2, 1, 0.5);
  }
  marks.count = mk;

  // Street lamps along every street, both sides.
  const lamps = inst(M.lampGeo(), stdMat(s, 0xffffff, { vertexColors: true, rough: 0.45, metal: 0.6 }), 700, true, false);
  const heads = inst(M.lampHeadGeo(), stdMat(s, 0xffe2b0, { preset: 'glow', glow: 7 }), 700, false, false);
  let la = 0;
  const half = T.street * B / 2 + 1.0;
  for (const ln of lines) for (let t = 9; t < size - 4; t += 16) {
    if (lines.some((l2) => Math.abs(t - l2) < T.street * B)) continue;
    for (const sd of [-1, 1]) {
      if (la >= 696) break;
      put(lamps, la, ln + sd * half, 0, t, 1, 1, 1, sd > 0 ? -Math.PI / 2 : Math.PI / 2); heads.setMatrixAt(la, m4); la++;
      put(lamps, la, t, 0, ln + sd * half, 1, 1, 1, sd > 0 ? Math.PI : 0); heads.setMatrixAt(la, m4); la++;
    }
  }
  lamps.count = heads.count = la;

  // ---------- Outer districts (decor, never destructible) ----------
  const decor = inst(new THREE.BoxGeometry(1, 1, 1), facadeMat(s, office, false), 420);
  const houses = inst(M.houseGeo(), stdMat(s, 0xffffff, { vertexColors: true, rough: 0.85 }), 2600, false, true);
  const treeMat = stdMat(s, 0xffffff, { vertexColors: true, rough: 0.9 });
  const trees = inst(M.liteTreeGeo(), treeMat, 1200, false, true);
  const parkTrees = inst(M.treeGeo(1), treeMat, Math.max(1, treeSpots.length), true, true);
  let dc = 0, hc = 0, tc = 0;
  const greens = [0x4f7f33, 0x5f8f3a, 0x3f6f2f, 0x6f8f3f];
  const addTree = (x, z, k) => { if (tc >= 1200) return; put(trees, tc, x, 0, z, k, k * (0.9 + r() * 0.3), k, r() * 6); trees.setColorAt(tc++, col.set(greens[Math.floor(r() * 4)])); };
  treeSpots.forEach(([x, z, k], i) => { put(parkTrees, i, x, 0, z, k, k * (0.9 + r() * 0.3), k, r() * 6); parkTrees.setColorAt(i, col.set(greens[i % 4])); });
  const decorCols = [0xb9c4cf, 0xd6cbb8, 0x9aa9b8, 0xc8b49c, 0xe0dcd2];
  const houseCols = [0xe9e2d0, 0xd8c8a8, 0xc9d6dc, 0xe6d2c2, 0xbfc8b0, 0xf0e8d8];
  const R0 = size * 0.5 + 40;
  for (let gx = -40; gx <= 40; gx++) for (let gz = -40; gz <= 40; gz++) {
    const x = mid + 15 + gx * CELL + CELL / 2 + 4.7, z = mid + 15 + gz * CELL + CELL / 2 + 4.7; // lot centre (road + sidewalks take the first 9.4 m of each cell)
    const d = Math.max(Math.abs(x - mid), Math.abs(z - mid)), rr = Math.hypot(x - mid, z - mid);
    if (d < R0 || rr > 1150) continue;
    if (rr < 360 && dc < 380) { // mid-rise ring
      const h = (5 + Math.floor(r() * (rr < 260 ? 12 : 7))) * B, w = 13 + r() * 6;
      put(decor, dc, x, h / 2, z, w, h, 13 + r() * 6); decor.setColorAt(dc++, col.set(decorCols[Math.floor(r() * 5)]));
      continue;
    }
    if (r() < 0.12) { for (let k = 0; k < 4; k++) addTree(x + (r() - 0.5) * 18, z + (r() - 0.5) * 18, 1 + r() * 0.6); continue; }
    for (const [ox, oz] of [[-5, -5], [5, 5], [-5, 5], [5, -5]]) {
      if (hc >= 2600 || r() < 0.2) continue;
      const w = 6.5 + r() * 2.5, h = 4 + r() * 3;
      put(houses, hc, x + ox, 0, z + oz, w, h, w * (0.8 + r() * 0.3), Math.floor(r() * 4) * Math.PI / 2);
      houses.setColorAt(hc++, col.set(houseCols[Math.floor(r() * houseCols.length)]));
    }
    if (r() < 0.5) addTree(x + (r() - 0.5) * 4, z + (r() - 0.5) * 4, 0.9 + r() * 0.4);
  }
  // Skyline: a far downtown on the horizon and scattered towers all round, melting into the haze.
  for (let k = 0; k < 40 && dc < 420; k++) {
    const a = k < 22 ? -2.2 + (r() - 0.5) * 1.1 : r() * Math.PI * 2, rr = 900 + r() * 350, h = 50 + r() * (k < 22 ? 130 : 60), w = 22 + r() * 18;
    put(decor, dc, mid + Math.cos(a) * rr, h / 2, mid + Math.sin(a) * rr, w, h, w); decor.setColorAt(dc++, col.set(decorCols[Math.floor(r() * 5)]));
  }
  decor.count = dc; houses.count = hc; trees.count = tc; parkTrees.count = treeSpots.length;
  for (const m of [decor, houses, trees]) m.castShadow = false; // far outside the shadow box: casting only costs triangles
  shade(ground, false, true);

  // ---------- Rooftop props, tied to the top block they stand on (they vanish with it) ----------
  const propMat = stdMat(s, 0xffffff, { vertexColors: true, rough: 0.6, metal: 0.3 });
  const ac = inst(M.acGeo(), propMat, 200), tanks = inst(M.tankGeo2(), propMat, 80), masts = inst(M.mastGeo(), propMat, 12);
  const beacons = inst(M.beaconGeo(), stdMat(s, 0xff2a1a, { preset: 'glow', glow: 9 }), 12, false, false);
  const props = [], byBlock = new Map(), cnt = { ac: 0, tank: 0, mast: 0 };
  const tall = [...city.buildings].sort((a, b) => b.h - a.h).slice(0, 10);
  const addProp = (mesh, key, bd, i, j, ry, extra) => {
    const id = L.cell(city, bd.x0 + i, bd.z0 + j, bd.h - 1);
    if (id < 0 || cnt[key] >= mesh.instanceMatrix.count) return;
    m4.compose(v.set((bd.x0 + i + 0.5) * B, bd.h * B + GROUND, (bd.z0 + j + 0.5) * B), q.setFromEuler(e.set(0, ry, 0)), sc.set(1, 1, 1));
    const pr = { mesh, i: cnt[key]++, m: m4.clone(), extra, id };
    props.push(pr);
  };
  for (const bd of city.buildings) {
    const n = 1 + Math.floor(r() * 3);
    for (let k = 0; k < n; k++) addProp(ac, 'ac', bd, Math.floor(r() * bd.fw), Math.floor(r() * bd.fd), Math.floor(r() * 4) * Math.PI / 2);
    if (r() < 0.45) addProp(tanks, 'tank', bd, Math.floor(r() * bd.fw), Math.floor(r() * bd.fd), 0);
  }
  for (const bd of tall) addProp(masts, 'mast', bd, Math.floor(bd.fw / 2), Math.floor(bd.fd / 2), 0, { beacon: true });
  const setProp = (pr, mm) => { pr.mesh.setMatrixAt(pr.i, mm); pr.mesh.instanceMatrix.needsUpdate = true; if (pr.extra) { beacons.setMatrixAt(pr.i, mm); beacons.instanceMatrix.needsUpdate = true; } };
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  const propsApi = {
    reset() { byBlock.clear(); for (const pr of props) { setProp(pr, pr.m); if (!byBlock.has(pr.id)) byBlock.set(pr.id, []); byBlock.get(pr.id).push(pr); } },
    hide(id) { const l = byBlock.get(id); if (l) { for (const pr of l) setProp(pr, ZERO); byBlock.delete(id); } },
    beacons,
  };
  ac.count = cnt.ac; tanks.count = cnt.tank; masts.count = beacons.count = cnt.mast;
  propsApi.reset();

  return { blocks, heatAttr, size, mid, lines, lamps: la, props: propsApi };
}

// Street line nearest to a coordinate (metres).
export function streetLine(val) {
  const pitch = L.pitchOf();
  const c = Math.round((val / B - T.street / 2) / pitch);
  return (Math.max(0, Math.min(T.lots, c)) * pitch + T.street / 2) * B;
}
