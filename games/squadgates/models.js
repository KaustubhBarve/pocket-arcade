// Squad Gates models: code-built low-poly meshes merged into single vertex-coloured geometries, plus the
// character material (vertex-shader run cycle with per-instance phase, rim light, hit flash).
// Part ids in the `aPart` attribute: 0 static, 1/2 left/right leg, 3/4 left/right arm (swing), 5 aiming arms + rifle.
import { THREE } from '../../lib/scene3d.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const col = new THREE.Color();

// Merge [{ g, c, p, flat }] (geometries already placed) into one non-indexed geometry with colour + part attributes.
export function merge(parts) {
  let n = 0;
  const gs = parts.map((q) => { const g = q.g.index ? q.g.toNonIndexed() : q.g; if (q.flat) g.computeVertexNormals(); n += g.attributes.position.count; return g; });
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), cols = new Float32Array(n * 3), part = new Float32Array(n);
  let o = 0;
  gs.forEach((g, i) => {
    const q = parts[i], c = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
    col.set(q.c);
    for (let k = 0; k < c; k++) {
      cols[(o + k) * 3] = col.r; cols[(o + k) * 3 + 1] = col.g; cols[(o + k) * 3 + 2] = col.b; part[o + k] = q.p || 0;
    }
    o += c;
    g.dispose(); if (g !== q.g) q.g.dispose();
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  out.setAttribute('aPart', new THREE.BufferAttribute(part, 1));
  out.computeBoundingSphere();
  return out;
}

// Small builders: each returns { g, c, p } ready for merge().
const box = (w, h, d, x, y, z, c, p = 0, rx = 0, ry = 0, rz = 0) => {
  const g = new THREE.BoxGeometry(w, h, d); if (rx || ry || rz) g.rotateX(rx).rotateY(ry).rotateZ(rz); g.translate(x, y, z); return { g, c, p };
};
const ball = (r, x, y, z, c, p = 0, sx = 1, sy = 1, sz = 1, ws = 6, hs = 4) => { const g = new THREE.SphereGeometry(r, ws, hs); g.scale(sx, sy, sz); g.translate(x, y, z); return { g, c, p }; };
const dome = (r, x, y, z, c, p = 0, sy = 1) => { const g = new THREE.SphereGeometry(r, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2); g.scale(1, sy, 1); g.translate(x, y, z); return { g, c, p }; };
const cyl = (rt, rb, h, x, y, z, c, p = 0, seg = 8, rx = 0, rz = 0) => { const g = new THREE.CylinderGeometry(rt, rb, h, seg); if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); g.translate(x, y, z); return { g, c, p }; };
const cone = (r, h, x, y, z, c, p = 0, seg = 6, rx = 0, rz = 0) => { const g = new THREE.ConeGeometry(r, h, seg); if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); g.translate(x, y, z); return { g, c, p }; };
const ico = (r, x, y, z, c, sx = 1, sy = 1, sz = 1, det = 0) => { const g = new THREE.IcosahedronGeometry(r, det); g.scale(sx, sy, sz); g.translate(x, y, z); return { g, c, p: 0, flat: true }; };
// Box stretched between two points (limbs).
function limb(a, b, t, c, p = 0, tz = t) {
  const d = b.clone().sub(a), L = d.length();
  const g = new THREE.BoxGeometry(t, L, tz);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return { g, c, p };
}
const lean = (parts, ang, pivotY) => parts.forEach((q) => { q.g.translate(0, -pivotY, 0); q.g.rotateX(ang); q.g.translate(0, pivotY, 0); });

// ---------- Characters (face +z, feet at y 0, ~1.45 m tall) ----------
export function soldierGeo() {
  const blue = 0x2f78e0, dark = 0x1d4c9c, skin = 0xf3c294, boot = 0x23262d, gun = 0x2a2d33, wood = 0x8a5a2e, olive = 0x5d6b3c;
  const P = [];
  for (const [s, p] of [[-1, 1], [1, 2]]) {
    P.push(box(0.15, 0.44, 0.17, s * 0.1, 0.37, 0, dark, p), box(0.17, 0.13, 0.26, s * 0.1, 0.07, 0.03, boot, p));
  }
  P.push(box(0.38, 0.09, 0.23, 0, 0.6, 0, 0x3b3326));
  P.push(box(0.4, 0.34, 0.24, 0, 0.81, 0, blue), box(0.43, 0.25, 0.28, 0, 0.84, 0.005, dark));
  P.push(box(0.3, 0.3, 0.14, 0, 0.86, -0.18, olive), box(0.3, 0.1, 0.12, 0, 1.03, -0.19, 0x3e4a2a));
  P.push(ball(0.15, 0, 1.12, 0.01, skin, 0, 1, 1.05, 1));
  P.push(box(0.17, 0.05, 0.04, 0, 1.12, 0.145, 0x2a6f9a));
  P.push(dome(0.19, 0, 1.15, 0, blue, 0, 0.95), cyl(0.205, 0.205, 0.035, 0, 1.15, 0, dark, 0, 8));
  // aiming arms + rifle (part 5)
  const rs = V(0.24, 0.96, 0), re = V(0.24, 0.8, 0.13), rh = V(0.09, 0.87, 0.3), ls = V(-0.24, 0.96, 0), le = V(-0.22, 0.84, 0.18), lh = V(-0.0, 0.9, 0.44);
  P.push(limb(rs, re, 0.1, blue, 5), limb(re, rh, 0.09, blue, 5), limb(ls, le, 0.1, blue, 5), limb(le, lh, 0.09, blue, 5));
  P.push(box(0.1, 0.1, 0.1, rh.x, rh.y, rh.z, boot, 5), box(0.1, 0.1, 0.1, lh.x, lh.y, lh.z, boot, 5));
  P.push(box(0.07, 0.1, 0.56, 0.04, 0.91, 0.34, gun, 5), box(0.035, 0.035, 0.26, 0.04, 0.93, 0.74, gun, 5), box(0.05, 0.15, 0.07, 0.04, 0.8, 0.37, gun, 5), box(0.06, 0.11, 0.2, 0.06, 0.9, 0.04, wood, 5));
  return merge(P);
}

const ENEMY_LOOK = {
  grunt: { main: 0xd8433b, dark: 0x7d2323, mask: 0x26222a, eye: 0xffd23f },
  runner: { main: 0xff8a2a, dark: 0xa4501a, mask: 0xf0b58a, eye: 0x222222 },
  brute: { main: 0x7f3aa6, dark: 0x40205a, mask: 0x9be15d, eye: 0xff3030 },
  shield: { main: 0x4f5b6e, dark: 0x2b313c, mask: 0x1f232a, eye: 0x6fe3ff },
};
export function enemyGeo(type) {
  const L = ENEMY_LOOK[type], P = [], boot = 0x1c1c20, metal = 0x8b95a3;
  const wide = type === 'brute' ? 1.35 : type === 'runner' ? 0.85 : 1;
  for (const [s, p] of [[-1, 1], [1, 2]]) P.push(box(0.16 * wide, 0.44, 0.18, s * 0.11 * wide, 0.37, 0, L.dark, p), box(0.18 * wide, 0.13, 0.25, s * 0.11 * wide, 0.07, 0.03, boot, p));
  const upper = [];
  upper.push(box(0.4 * wide, 0.1, 0.24, 0, 0.6, 0, 0x2a2224), box(0.42 * wide, 0.36, 0.26, 0, 0.82, 0, L.main), box(0.3 * wide, 0.2, 0.06, 0, 0.86, 0.13, L.dark));
  upper.push(ball(0.155, 0, 1.13, 0.01, L.mask, 0, 1, 1.05, 1), box(0.2, 0.05, 0.05, 0, 1.15, 0.14, L.eye));
  if (type === 'grunt') upper.push(box(0.05, 0.1, 0.3, 0, 1.3, -0.01, L.main), box(0.05, 0.07, 0.08, 0, 1.24, 0.15, L.main));
  if (type === 'runner') upper.push(cyl(0.165, 0.165, 0.05, 0, 1.2, 0, L.main, 0, 10), box(0.05, 0.04, 0.18, 0.06, 1.18, -0.2, L.main, 0, 0.5));
  if (type === 'brute') upper.push(dome(0.18, 0, 1.17, 0, 0x3a3f48), cone(0.05, 0.2, -0.15, 1.3, 0, 0xf2e6c8, 0, 6, 0, 0.6), cone(0.05, 0.2, 0.15, 1.3, 0, 0xf2e6c8, 0, 6, 0, -0.6),
    ball(0.13, -0.3, 0.99, 0, 0x3a3f48), ball(0.13, 0.3, 0.99, 0, 0x3a3f48), cone(0.04, 0.14, -0.33, 1.12, 0, 0xd0d4da), cone(0.04, 0.14, 0.33, 1.12, 0, 0xd0d4da));
  if (type === 'shield') upper.push(dome(0.19, 0, 1.15, 0, L.main, 0, 1.05), box(0.22, 0.07, 0.04, 0, 1.13, 0.155, L.eye), cyl(0.2, 0.2, 0.03, 0, 1.15, 0, L.dark, 0, 10));
  if (type === 'runner') lean(upper, 0.28, 0.6);
  P.push(...upper);
  const sh = 0.25 * wide;
  if (type === 'shield') {
    P.push(limb(V(-sh, 0.96, 0), V(-0.15, 0.78, 0.3), 0.11, L.main), limb(V(sh, 0.96, 0), V(0.15, 0.78, 0.3), 0.11, L.main));
    P.push(box(0.7, 0.95, 0.06, 0, 0.72, 0.36, metal), box(0.7, 0.1, 0.07, 0, 0.98, 0.365, 0xf2c53d), box(0.7, 0.1, 0.07, 0, 0.44, 0.365, 0xf2c53d), box(0.3, 0.12, 0.07, 0, 0.82, 0.37, 0x1d2a38));
  } else {
    const t = type === 'brute' ? 0.15 : 0.11, f = type === 'brute' ? 0.1 : 0.07;
    for (const [s, p] of [[-1, 3], [1, 4]]) {
      const sp = V(s * sh, 0.98, 0), hp = V(s * (sh + 0.05), 0.58, 0.04);
      P.push(limb(sp, hp, t, L.main, p), ball(f, hp.x, hp.y - 0.02, hp.z, L.dark, p));
    }
    if (type === 'grunt') P.push(limb(V(sh + 0.05, 0.56, 0.06), V(sh + 0.08, 0.66, 0.55), 0.06, 0x5b4636, 4));
    if (type === 'brute') P.push(limb(V(sh * 1.2, 0.56, 0.08), V(sh * 1.25, 0.7, 0.62), 0.08, 0x5b4636, 4), ball(0.12, sh * 1.25, 0.72, 0.66, 0x6c7480, 4), cone(0.04, 0.12, sh * 1.25, 0.86, 0.66, 0xd0d4da, 4));
  }
  return merge(P);
}

// Character material: run cycle in the vertex shader, fresnel rim light and a white hit flash in the fragment shader.
// Per-instance attribute iAnim = (phase, run amplitude, flash 0..1, unused). uniforms.uTime advanced by the game.
export function charMaterial(rim, uTime) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05, envMapIntensity: 0.8 });
  const uRim = { value: new THREE.Color(rim) };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime; sh.uniforms.uRim = uRim;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute float aPart; attribute vec4 iAnim; uniform float uTime; varying float vFlash;
      float sgSw() { return sin(uTime * 13.0 * (0.88 + 0.24 * iAnim.w) + iAnim.x); } // w: per-instance cadence
      float sgAng() { float s = sgSw() * iAnim.y;
        if (aPart < 0.5) return 0.0; if (aPart < 1.5) return s * 0.85; if (aPart < 2.5) return -s * 0.85;
        if (aPart < 3.5) return -s * 0.9; if (aPart < 4.5) return s * 0.9; return s * 0.12; }
      vec3 sgRot(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c); }`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = sgRot(vec3(normal), sgAng());')
      .replace('#include <begin_vertex>', `vec3 piv = vec3(0.0, aPart < 2.5 ? 0.58 : 1.0, 0.0);
        vec3 transformed = sgRot(vec3(position) - piv, sgAng()) + piv;
        transformed.y += (1.0 - abs(sgSw())) * 0.07 * iAnim.y; vFlash = iAnim.z;`);
    sh.fragmentShader = 'uniform vec3 uRim; varying float vFlash;\n' + sh.fragmentShader.replace('#include <opaque_fragment>',
      `outgoingLight += uRim * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.2);
       outgoingLight = mix(outgoingLight, vec3(3.0), vFlash);
       #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'sgchar';
  return m;
}
// Instanced characters: one draw call per geometry, with the per-instance animation attribute.
export function charMesh(geo, material, max) {
  const anim = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
  anim.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('iAnim', anim);
  const m = new THREE.InstancedMesh(geo, material, max);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.frustumCulled = false; m.count = 0; m.receiveShadow = true;
  m.anim = anim.array;
  return m;
}

// ---------- Boss (separate pivoted parts so it can walk, wind up and slam) ----------
const BOSS_LOOK = {
  giant: { armor: 0xd23a2a, trim: 0x3a0e0e, skin: 0x8fc46a, metal: 0x3d4048, eye: [4, 2.2, 0.4], horns: false },
  walker: { armor: 0x5a6b7d, trim: 0x2c3540, skin: 0x9aa6b4, metal: 0x3a424c, eye: [4.5, 0.4, 0.3], horns: false },
  colossus: { armor: 0x2f2a44, trim: 0x17142a, skin: 0x7b6a9e, metal: 0xd4a62a, eye: [0.6, 3.2, 4.5], horns: true },
};
export function bossModel(s, id, mat, glowMat) {
  const L = BOSS_LOOK[id], grp = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group(), jaw = new THREE.Group();
  const mesh = (parts) => { const m = new THREE.Mesh(merge(parts), mat); m.castShadow = true; m.receiveShadow = true; return m; };
  const legs = [-1, 1].map((sx) => {
    const g = new THREE.Group(); g.position.set(sx * 0.62, 2.2, 0);
    g.add(mesh([box(0.7, 1.1, 0.75, 0, -0.55, 0, L.trim), box(0.55, 0.35, 0.25, 0, -1.05, 0.38, L.metal), box(0.66, 0.9, 0.7, 0, -1.45, 0.02, L.armor), box(0.86, 0.38, 1.15, 0, -2.0, 0.17, 0x2a2426)]));
    grp.add(g); return g;
  });
  body.position.set(0, 2.2, 0); grp.add(body);
  const chest = [box(1.7, 0.45, 1.1, 0, 0.15, 0, 0x3a2a20), box(0.42, 0.36, 0.1, 0, 0.15, 0.57, 0xffc83d), ball(0.95, 0, 0.85, 0.08, L.skin, 0, 1, 0.8, 0.8, 10, 8),
    box(2.2, 1.25, 1.3, 0, 1.75, 0, L.armor), box(1.6, 0.85, 0.2, 0, 1.78, 0.66, L.trim), box(0.25, 1.4, 0.15, -0.45, 1.6, 0.68, L.metal, 0, 0, 0, 0.5), box(0.25, 1.4, 0.15, 0.45, 1.6, 0.68, L.metal, 0, 0, 0, -0.5),
    box(1.15, 0.55, 1.35, -1.3, 2.3, 0, L.armor, 0, 0, 0, 0.32), box(1.15, 0.55, 1.35, 1.3, 2.3, 0, L.armor, 0, 0, 0, -0.32),
    box(1.2, 0.14, 1.4, -1.3, 2.05, 0, L.trim, 0, 0, 0, 0.32), box(1.2, 0.14, 1.4, 1.3, 2.05, 0, L.trim, 0, 0, 0, -0.32),
    cone(0.16, 0.75, -1.45, 2.85, 0.25, 0xf2ead8, 0, 5, 0, 0.35), cone(0.16, 0.75, -1.45, 2.85, -0.3, 0xf2ead8, 0, 5, 0, 0.35),
    cone(0.16, 0.75, 1.45, 2.85, 0.25, 0xf2ead8, 0, 5, 0, -0.35), cone(0.16, 0.75, 1.45, 2.85, -0.3, 0xf2ead8, 0, 5, 0, -0.35),
    box(1.4, 0.9, 0.5, 0, 1.75, -0.8, L.trim)];
  body.add(mesh(chest));
  head.position.set(0, 2.45, 0.1); body.add(head);
  const hp = [box(1.0, 0.8, 0.95, 0, 0.5, 0, L.skin), box(1.05, 0.14, 0.2, 0, 0.62, 0.48, 0x2a2020), box(0.22, 0.3, 0.25, 0, 0.42, 0.52, L.skin)];
  if (id === 'walker') hp.push(box(1.12, 0.5, 1.02, 0, 0.72, 0, L.metal), box(0.9, 0.18, 0.1, 0, 0.6, 0.52, 0x15181c));
  else hp.push(dome(0.62, 0, 0.82, 0, L.metal, 0, 0.7), cyl(0.64, 0.64, 0.08, 0, 0.82, 0, L.trim, 0, 12));
  if (L.horns || id === 'giant') hp.push(cone(0.13, 0.8, -0.6, 1.25, 0, L.metal, 0, 6, 0, 0.7), cone(0.13, 0.8, 0.6, 1.25, 0, L.metal, 0, 6, 0, -0.7));
  head.add(mesh(hp));
  const eyes = new THREE.Mesh(merge([box(0.2, 0.09, 0.05, -0.24, 0.55, 0.49, 0xffffff), box(0.2, 0.09, 0.05, 0.24, 0.55, 0.49, 0xffffff)]), glowMat);
  head.add(eyes);
  jaw.position.set(0, 0.18, 0.05); head.add(jaw);
  jaw.add(mesh([box(0.9, 0.3, 0.85, 0, -0.1, 0.05, L.skin), cone(0.06, 0.22, -0.3, 0.12, 0.42, 0xf5f0e0), cone(0.06, 0.22, 0.3, 0.12, 0.42, 0xf5f0e0)]));
  const arms = [-1, 1].map((sx) => {
    const g = new THREE.Group(); g.position.set(sx * 1.45, 2.0, 0); body.add(g);
    g.add(mesh([box(0.62, 1.2, 0.62, 0, -0.6, 0, L.skin), box(0.74, 1.0, 0.74, 0, -1.6, 0.05, L.armor), box(0.8, 0.2, 0.8, 0, -1.15, 0.05, L.metal), box(0.95, 0.85, 0.95, 0, -2.4, 0.1, L.trim), box(0.3, 0.3, 0.3, 0, -2.4, 0.6, L.metal)]));
    return g;
  });
  grp.userData = { legs, arms, body, head, jaw, eyes };
  return grp;
}

// ---------- Props ----------
export function treeGeo(kind) {
  const P = [];
  if (kind === 'broad') {
    P.push(cyl(0.14, 0.22, 1.7, 0, 0.85, 0, 0x6b4a2b, 0, 6));
    P.push(ico(0.95, 0, 2.2, 0, 0x3f9a3c, 1, 0.85, 1), ico(0.7, 0.55, 1.9, 0.2, 0x4fae45, 1, 0.9, 1), ico(0.65, -0.5, 2.0, -0.2, 0x358a35, 1, 0.9, 1), ico(0.55, 0.1, 2.85, 0.1, 0x5cbc4c));
  } else if (kind === 'pine' || kind === 'snowpine') {
    P.push(cyl(0.1, 0.16, 1, 0, 0.5, 0, 0x5a3d25, 0, 6));
    const greens = [0x2c7a45, 0x2f8a4c, 0x37985a];
    [[1.1, 1.4, 1.2], [0.85, 1.2, 2.0], [0.55, 1.0, 2.7]].forEach(([r, h, y], i) => {
      P.push(cone(r, h, 0, y, 0, greens[i], 0, 7));
      if (kind === 'snowpine') P.push(cone(r * 0.62, h * 0.45, 0, y + h * 0.3, 0, 0xf4f8ff, 0, 7));
    });
  } else if (kind === 'cactus') {
    P.push(cyl(0.22, 0.25, 2.4, 0, 1.2, 0, 0x5f9e47, 0, 8), dome(0.22, 0, 2.4, 0, 0x6bb050));
    P.push(cyl(0.13, 0.13, 0.6, 0.42, 1.2, 0, 0x5f9e47, 0, 6, 0, Math.PI / 2), cyl(0.13, 0.13, 0.7, 0.62, 1.5, 0, 0x5f9e47, 0, 6));
    P.push(cyl(0.12, 0.12, 0.5, -0.36, 1.6, 0, 0x5f9e47, 0, 6, 0, Math.PI / 2), cyl(0.12, 0.12, 0.55, -0.55, 1.85, 0, 0x5f9e47, 0, 6), ball(0.08, 0, 2.62, 0, 0xff6f91));
  }
  return merge(P);
}
export function rockGeo(seed = 1) {
  const g = new THREE.DodecahedronGeometry(1, 0), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const k = 0.8 + 0.4 * Math.abs(Math.sin(i * 12.9898 * seed)); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.7, p.getZ(i) * k); }
  return merge([{ g, c: 0xffffff, flat: true }]);
}
export const tuftGeo = () => merge([ico(0.3, 0, 0.15, 0, 0xffffff, 1, 0.6, 1)]);
export function barrelGeo() {
  return merge([cyl(0.42, 0.42, 1.1, 0, 0.55, 0, 0xd63a2f, 0, 14), cyl(0.44, 0.44, 0.07, 0, 0.2, 0, 0x7a1d18, 0, 14), cyl(0.44, 0.44, 0.07, 0, 0.9, 0, 0x7a1d18, 0, 14),
    cyl(0.43, 0.43, 0.22, 0, 0.55, 0, 0xffd23f, 0, 14), cyl(0.38, 0.38, 0.03, 0, 1.11, 0, 0x9a9da3, 0, 14), cyl(0.06, 0.06, 0.08, 0.2, 1.14, 0, 0x3a3d42, 0, 6)]);
}
// Gate frame for one gate (posts at -w, 0, +w; beam on top), x/z relative to the gate centre.
export function gateFrameGeo(w) {
  const metal = 0xe9edf3, P = [];
  for (const x of [-w, 0, w]) P.push(box(0.34, 3.3, 0.42, x, 1.65, 0, metal), box(0.6, 0.18, 0.7, x, 0.09, 0, 0x8a93a0), box(0.42, 0.14, 0.5, x, 3.35, 0, 0x8a93a0));
  P.push(box(w * 2 + 0.34, 0.32, 0.36, 0, 3.15, 0, metal));
  return merge(P);
}
