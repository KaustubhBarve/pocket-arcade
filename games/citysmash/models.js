// City Smash models: code-built meshes merged into one vertex-coloured geometry each, so every kind of
// thing (cars, police, helicopters, tanks, jets, houses, trees, lamps, the hero) is a single instanced draw call.
import { THREE } from '../../lib/scene3d.js';

const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
// A part: geometry, colour, position, rotation (x, y, z), scale.
export const P = (geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
  [geo, color, m4.compose(v.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), sc.set(sx, sy, sz)).clone()];

// Merge parts into one non-indexed geometry with a `color` attribute (linear colours).
export function merge(parts) {
  const gs = parts.map(([g, c, m]) => { const x = (g.index ? g.toNonIndexed() : g.clone()); x.applyMatrix4(m); return [x, new THREE.Color(c)]; });
  const n = gs.reduce((a, [x]) => a + x.attributes.position.count, 0);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const [x, c] of gs) {
    const k = x.attributes.position.count;
    pos.set(x.attributes.position.array, o * 3); nor.set(x.attributes.normal.array, o * 3);
    for (let i = 0; i < k; i++) { col[(o + i) * 3] = c.r; col[(o + i) * 3 + 1] = c.g; col[(o + i) * 3 + 2] = c.b; }
    o += k; x.dispose();
  }
  for (const [g] of parts) g.dispose?.();
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt, rb, h, n = 12) => new THREE.CylinderGeometry(rt, rb, h, n);
const sph = (r, w = 14, h = 10) => new THREE.SphereGeometry(r, w, h);
const cap = (r, l, n = 10) => new THREE.CapsuleGeometry(r, l, 4, n);
// Rounded box with smooth normals: a sphere pushed toward a box, then shaped per vertex.
function blob(hx, hy, hz, ex, shape, w = 16, h = 10) {
  const g = sph(1, w, h), p = g.attributes.position, t = new THREE.Vector3();
  const f = (x) => Math.sign(x) * Math.abs(x) ** ex;
  for (let i = 0; i < p.count; i++) { t.fromBufferAttribute(p, i); t.set(f(t.x) * hx, f(t.y) * hy, f(t.z) * hz); shape?.(t); p.setXYZ(i, t.x, t.y, t.z); }
  g.computeVertexNormals();
  return g;
}
const wheel = () => { const g = cyl(0.38, 0.38, 0.3, 14); g.rotateZ(Math.PI / 2); return g; };

// Car facing +z, 4.4 m long. Body white (instance colour paints it), glass and tyres dark.
function carParts(body = 0xffffff) {
  const parts = [
    P(blob(0.95, 0.36, 2.2, 0.3, (t) => { const top = t.y > 0 ? t.y / 0.36 : 0; t.y += 0.62; t.x *= 1 - 0.1 * top; }), body),
    P(blob(0.78, 0.34, 1.15, 0.45, (t) => { const h = (t.y + 0.34) / 0.68; t.z -= h * h * 0.35 - 0.1; t.x *= 1 - 0.16 * h; t.y += 1.15; }), 0x10161d),
    P(box(1.5, 0.12, 0.08), 0xfff3d0, 0, 0.66, 2.2), P(box(1.6, 0.12, 0.08), 0xb01010, 0, 0.7, -2.2),
  ];
  for (const [x, z] of [[0.86, 1.35], [-0.86, 1.35], [0.86, -1.35], [-0.86, -1.35]]) parts.push(P(wheel(), 0x141414, x, 0.38, z));
  return parts;
}
export const carGeo = () => merge(carParts());

export function policeGeo() {
  const p = carParts(0x15224d);
  p.push(P(box(1.92, 0.36, 1.9), 0xf2f2f2, 0, 0.72, 0.15)); // white doors
  p.push(P(box(1.0, 0.16, 0.36), 0x222222, 0, 1.52, -0.1)); // light bar base (the lights themselves glow, see lightbar)
  return merge(p);
}
export const lightbarGeo = () => merge([P(box(0.42, 0.16, 0.3), 0xff2030, -0.25, 1.65, -0.1), P(box(0.42, 0.16, 0.3), 0x2060ff, 0.25, 1.65, -0.1)]);

export function heliGeo() {
  const body = 0x3d5a80, dark = 0x161b22;
  const boom = cyl(0.18, 0.32, 5.2, 10); boom.rotateX(Math.PI / 2);
  return merge([
    P(blob(1.15, 1.05, 2.0, 0.6, (t) => { if (t.z > 0) t.y -= t.z * 0.12; }), body, 0, 0, 0.2),
    P(sph(0.95, 16, 10), 0x0b1620, 0, 0.15, 1.35, 0, 0, 0, 0.95, 0.75, 0.75), // cockpit glass
    P(boom, body, 0, 0.25, -3.6),
    P(box(0.12, 1.4, 0.9), body, 0, 0.9, -6.0, 0.3), P(box(1.6, 0.1, 0.5), body, 0, 0.35, -5.6),
    P(cyl(0.08, 0.08, 3.4, 6), dark, 0.85, -1.25, 0.2, Math.PI / 2), P(cyl(0.08, 0.08, 3.4, 6), dark, -0.85, -1.25, 0.2, Math.PI / 2),
    P(box(0.08, 0.7, 0.08), dark, 0.75, -0.9, 0.9, 0, 0, 0.3), P(box(0.08, 0.7, 0.08), dark, -0.75, -0.9, 0.9, 0, 0, -0.3),
    P(box(0.08, 0.7, 0.08), dark, 0.75, -0.9, -0.5, 0, 0, 0.3), P(box(0.08, 0.7, 0.08), dark, -0.75, -0.9, -0.5, 0, 0, -0.3),
    P(cyl(0.22, 0.3, 0.5, 10), dark, 0, 1.2, 0.2), P(box(2.36, 0.32, 3.2), 0xe8e8e8, 0, -0.35, 0.1), // mast, white belly band
  ]);
}
export function rotorGeo() {
  const blade = box(0.32, 0.05, 9.4);
  return merge([P(blade, 0x0d0f12), P(blade.clone(), 0x0d0f12, 0, 0, 0, 0, Math.PI / 2), P(cyl(0.25, 0.25, 0.3, 8), 0x0d0f12)]);
}

export function tankGeo() {
  const olive = 0x56653c, dark = 0x24281f, parts = [
    P(blob(1.75, 0.55, 3.2, 0.25), olive, 0, 1.25, 0),
    P(box(3.3, 0.4, 5.6), 0x4a5734, 0, 1.45, 0),
  ];
  for (const s of [-1, 1]) {
    parts.push(P(box(0.75, 1.0, 6.4), dark, s * 1.6, 0.6, 0));
    for (let k = 0; k < 6; k++) { const w = wheel(); parts.push(P(w, 0x3a3a34, s * 1.62, 0.5, -2.5 + k, 0, 0, 0, 1.3, 1.1, 1.1)); }
  }
  return merge(parts);
}
export function turretGeo() {
  const barrel = cyl(0.16, 0.2, 4.6, 10); barrel.rotateX(Math.PI / 2);
  return merge([
    P(blob(1.25, 0.5, 1.6, 0.35, (t) => { if (t.z > 0) t.y *= 1 - t.z * 0.2; }), 0x5d6d41, 0, 0, 0),
    P(barrel, 0x434d2f, 0, 0.1, 3.4), P(cyl(0.3, 0.3, 0.6, 10), 0x2b3021, 0, 0.1, 5.6, Math.PI / 2),
    P(cyl(0.3, 0.3, 0.3, 10), 0x2b3021, -0.5, 0.6, -0.4),
  ]);
}

export function jetGeo() {
  const grey = 0x7b8794, dark = 0x2c333b;
  const fus = new THREE.LatheGeometry([[0, -5], [0.55, -4.6], [0.8, -2], [0.75, 1.5], [0.45, 3.5], [0, 5.2]].map(([r, y]) => new THREE.Vector2(r, y)), 14);
  fus.rotateX(Math.PI / 2);
  const wing = new THREE.Shape([new THREE.Vector2(0, 1.6), new THREE.Vector2(4.6, -2.2), new THREE.Vector2(4.6, -3.1), new THREE.Vector2(0, -2.6)]);
  const wg = new THREE.ExtrudeGeometry(wing, { depth: 0.16, bevelEnabled: false }); wg.rotateX(Math.PI / 2);
  const wg2 = wg.clone(); wg2.scale(-1, 1, 1);
  const fin = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(-1.8, 0), new THREE.Vector2(-2.5, 2.0), new THREE.Vector2(-1.6, 2.0)]), { depth: 0.12, bevelEnabled: false });
  fin.rotateY(Math.PI / 2);
  return merge([
    P(fus, grey), P(wg, grey, 0, 0.08, 0), P(wg2, grey, 0, 0.08, 0), P(fin, dark, 0, 0.4, -3.0),
    P(sph(0.55, 12, 8), 0x0d2233, 0, 0.55, 2.0, 0, 0, 0, 0.8, 0.7, 2.0), P(cyl(0.5, 0.55, 0.6, 12), 0x1b1d20, 0, 0, -5.0, Math.PI / 2),
  ]);
}

export function houseGeo() {
  const roof = new THREE.CylinderGeometry(1, 1, 1, 3); roof.rotateX(Math.PI / 2); roof.rotateZ(Math.PI / 2);
  return merge([
    P(box(1, 1, 1), 0xffffff, 0, 0.5, 0),
    P(roof, 0x9a4a3a, 0, 1.22, 0, 0, 0, 0, 0.62, 1.04, 0.56),
  ]);
}

// Suburb tree: one crown, no trunk caps (thousands of them, all far away).
export function liteTreeGeo() {
  const crown = new THREE.IcosahedronGeometry(1.5, 0); crown.scale(1, 0.95, 1);
  return merge([P(new THREE.CylinderGeometry(0.12, 0.2, 2.2, 4, 1, true), 0x5a3f2a, 0, 1.1, 0), P(crown, 0xffffff, 0, 2.9, 0)]);
}
// Rubble chunk: an irregular faceted stone instead of a cube.
export function rubbleGeo() {
  const g = new THREE.DodecahedronGeometry(0.62, 0), p = g.attributes.position, seen = new Map();
  for (let i = 0; i < p.count; i++) { // jitter shared corners identically so the chunk stays closed
    const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!seen.has(k)) seen.set(k, [0.75 + Math.random() * 0.5, 0.6 + Math.random() * 0.5, 0.75 + Math.random() * 0.5]);
    const j = seen.get(k); p.setXYZ(i, p.getX(i) * j[0], p.getY(i) * j[1], p.getZ(i) * j[2]);
  }
  g.computeVertexNormals();
  return g;
}
// Rooftop clutter: an AC unit, a water tank on legs, a radio mast (its beacon is a separate glowing mesh).
export const acGeo = () => merge([P(box(2.2, 1.1, 1.6), 0xa9adb2, 0, 0.55, 0), P(cyl(0.55, 0.55, 0.12, 12), 0x3a3d41, 0.4, 1.12, 0), P(box(0.5, 0.5, 1.2), 0x8d9196, -0.9, 0.25, 0)]);
export function tankGeo2() {
  const p = [P(cyl(1.0, 1.0, 1.8, 12), 0x6b5240, 0, 2.3, 0), P(new THREE.ConeGeometry(1.08, 0.6, 12), 0x4d3b2e, 0, 3.5, 0)];
  for (const [x, z] of [[0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) p.push(P(cyl(0.07, 0.07, 1.4, 5), 0x2d2f32, x, 0.7, z));
  return merge(p);
}
export const mastGeo = () => merge([P(cyl(0.06, 0.16, 9, 5), 0xc9ccd0, 0, 4.5, 0), P(box(1.2, 0.08, 0.08), 0xc9ccd0, 0, 6.5, 0), P(box(0.8, 0.08, 0.08), 0xc9ccd0, 0, 7.8, 0)]);
export const beaconGeo = () => merge([P(sph(0.22, 8, 6), 0xffffff, 0, 9.1, 0)]);

export function treeGeo(detail = 1) {
  const crown = new THREE.IcosahedronGeometry(1, detail), p = crown.attributes.position;
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = 1 + Math.sin(v.x * 5.1 + v.y * 3.3) * 0.12 + Math.cos(v.z * 4.7) * 0.1; p.setXYZ(i, v.x * k, v.y * k * 0.9, v.z * k); }
  crown.computeVertexNormals();
  return merge([P(cyl(0.12, 0.2, 2.2, 5), 0x5a3f2a, 0, 1.1, 0), P(crown, 0xffffff, 0, 2.9, 0, 0, 0, 0, 1.5, 1.5, 1.5), P(crown.clone(), 0xffffff, 0.6, 2.3, 0.3, 0, 1, 0, 0.9, 0.9, 0.9)]);
}

export function lampGeo() {
  return merge([P(cyl(0.07, 0.11, 7, 5), 0x3a3f45, 0, 3.5, 0), P(box(0.1, 0.1, 1.6), 0x3a3f45, 0, 6.95, 0.75), P(box(0.36, 0.14, 0.6), 0x202326, 0, 6.88, 1.45)]);
}
export const lampHeadGeo = () => merge([P(box(0.3, 0.06, 0.5), 0xffffff, 0, 6.79, 1.45)]);

// Hero, standing pose facing +z (the game tilts it forward when flying). One arm stretched overhead (the flying fist).
export function heroGeo() {
  const suit = 0x1b2f8f, trim = 0xf2b632, skin = 0xe6b48c, dark = 0x0f1430, hair = 0x1a1210;
  const torso = blob(0.36, 0.46, 0.24, 0.6, (t) => { t.x *= 1 + Math.max(0, t.y) * 0.55; }, 18, 12);
  return merge([
    P(torso, suit, 0, 0.32, 0),
    P(sph(0.24, 16, 12), skin, 0, 1.06, 0.02, 0, 0, 0, 0.92, 1.05, 1),
    P(sph(0.25, 16, 12), hair, 0, 1.14, -0.04, 0, 0, 0, 0.95, 0.85, 1), // hair
    P(cyl(0.1, 0.12, 0.2, 10), skin, 0, 0.86, 0),
    P(cyl(0.3, 0.3, 0.1, 16), trim, 0, -0.08, 0, 0, 0, 0, 1, 1, 0.8), // belt
    P(blob(0.17, 0.15, 0.04, 0.4), trim, 0, 0.45, 0.24), // chest emblem
    P(cap(0.1, 0.52), suit, -0.47, 0.35, 0, 0, 0, 0.18), P(sph(0.11), skin, -0.56, 0.0, 0.02), // left arm + fist
    P(cap(0.1, 0.52), suit, 0.36, 1.05, 0.08, 0, 0, -0.08), P(sph(0.12), trim, 0.38, 1.42, 0.1), // raised right arm (gauntlet fist)
    P(sph(0.13), suit, -0.42, 0.68, 0), P(sph(0.13), suit, 0.4, 0.7, 0),
    P(cap(0.13, 0.62), dark, -0.16, -0.5, 0, 0.08), P(cap(0.13, 0.62), dark, 0.16, -0.5, 0.06, -0.12),
    P(cap(0.135, 0.3), trim, -0.16, -0.98, 0.04, 0.08), P(cap(0.135, 0.3), trim, 0.16, -0.95, 0.12, -0.12), // boots
  ]);
}
