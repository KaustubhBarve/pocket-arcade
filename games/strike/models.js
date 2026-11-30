// Arena Strike models, all built in code: first-person guns (bevelled extruded profiles, two-tone PBR) with gloved hands,
// and instanced armoured soldiers (5 draw calls for every bot together) with team-coloured armour and glowing visors.
import { THREE } from '../../lib/scene3d.js';
import { merge, profile, tube, box, limb, rbox, bakeTex, vnoise, fbm } from './kit.js';

const DARK = 0x2e3236, BLACK = 0x17191c, STEEL = 0x56585b, GLOVE = 0x2e2f31, PAD = 0x5f6164, SLEEVE = 0xa8916c, CUFF = 0x232426, SLEEVE2 = 0x8f7b5b;

// ---------- hands ----------
// A gloved hand wrapped around an axis along local Z (radius rr). Fingers curl from angle a0 to a1 (radians, 0 = +x,
// PI/2 = +y); the palm sits at angle pa; arm points along `arm` (unit-ish vector) from the wrist.
function gripHand({ rr = 0.04, pa = -2.3, a0 = -1.9, a1 = 0.7, thumb = [2.6, 1.6], arm = [-0.6, -0.5, 0.6], zs = [-0.032, -0.011, 0.01, 0.031], sleeve = 0.3 }) {
  const parts = [], at = (a, r, z) => [Math.cos(a) * r, Math.sin(a) * r, z];
  const pr = rr + 0.012;
  // palm: rounded slab tangent to the axis
  parts.push({ geo: rbox(0.075, 0.03, 0.095, 0.012), pos: at(pa, pr + 0.006, 0), rot: [0, 0, pa + Math.PI / 2], color: GLOVE });
  parts.push({ geo: rbox(0.06, 0.016, 0.07, 0.007), pos: at(pa, pr + 0.024, 0.004), rot: [0, 0, pa + Math.PI / 2], color: PAD });
  // fingers: 3 segments each along the arc
  zs.forEach((z, i) => {
    const fr = 0.0115 - (i === 3 ? 0.0018 : 0), n = 3, end = a1 - (a1 > a0 ? 1 : -1) * (i === 3 ? 0.35 : i === 0 ? 0.1 : 0);
    let prev = at(a0, pr + 0.002, z);
    for (let k = 1; k <= n; k++) {
      const a = a0 + (end - a0) * (k / n), p = at(a, pr + 0.002, z), g = 0.1; // small gap between phalanges reads as joints
      const s0 = prev.map((v, j) => v + (p[j] - v) * g), s1 = prev.map((v, j) => v + (p[j] - v) * (1 - g));
      parts.push(limb(s0, s1, fr * (1 - k * 0.06), { seg: 8, color: GLOVE }));
      parts.push({ geo: new THREE.SphereGeometry(fr * 1.08, 8, 6), pos: prev.map((v, j) => v * (j < 2 ? 1.02 : 1)), color: k === 1 ? PAD : 0x242527 });
      if (k === 2) parts.push({ geo: rbox(fr * 2.4, fr * 1.5, fr * 2.4, fr * 0.65, 2), pos: prev.map((v, j) => v * (j < 2 ? 1.09 : 1)), color: PAD });
      prev = p;
    }
    parts.push({ geo: new THREE.SphereGeometry(fr * 0.95, 8, 6), pos: prev, color: GLOVE }); // fingertip
  });
  // thumb along the near side
  const t0 = at(thumb[0], pr + 0.006, 0.03), t1 = at(thumb[1], pr + 0.004, -0.01), t2 = at(thumb[1] - 0.25, pr + 0.002, -0.045);
  parts.push(limb(t0, t1, 0.011, { seg: 7, color: GLOVE }), limb(t1, t2, 0.0095, { seg: 7, color: GLOVE }));
  // wrist, forearm, sleeve
  const w = at(pa, pr + 0.01, 0.06), L = Math.hypot(...arm), d = arm.map((v) => v / L);
  const f1 = [w[0] + d[0] * 0.1, w[1] + d[1] * 0.1, w[2] + d[2] * 0.1], f2 = [w[0] + d[0] * (0.1 + sleeve), w[1] + d[1] * (0.1 + sleeve), w[2] + d[2] * (0.1 + sleeve)];
  parts.push(limb(w, f1, 0.028, { seg: 10, color: GLOVE }));
  parts.push({ ...limb(f1, f1.map((v, k) => v + d[k] * 0.04), 0.037, { capsule: false, seg: 14, color: CUFF }) });
  const qd = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...d));
  parts.push({ geo: rbox(0.03, 0.012, 0.035, 0.004, 2), pos: f1.map((v, k) => v + d[k] * 0.02 + (k === 1 ? 0.034 : 0)), q: qd, color: 0x3a3c3f }); // cuff strap
  parts.push(limb(f1.map((v, k) => v + d[k] * 0.03), f2, 0.047, { seg: 14, color: SLEEVE }));
  for (let r = 0; r < 4; r++) parts.push({ geo: new THREE.TorusGeometry(0.047, 0.0055, 6, 16), pos: f1.map((v, k) => v + d[k] * (0.07 + r * 0.055 + (r % 2) * 0.01)), q: qd, scl: [1, 1 + (r % 2) * 0.08, 1], color: SLEEVE2 }); // sleeve folds
  return parts;
}

// ---------- guns ----------
// Each gun is built around the pistol grip at the origin, pointing down -Z. Profiles use [forward, up] metres.
const F = (pts) => pts.map(([f, u]) => [f, u]);
const bx = (w, h, d, x, y, z, color, rot) => ({ geo: rbox(w, h, d, Math.max(0.0015, Math.min(0.003, Math.min(w, h, d) * 0.3)), 2), pos: [x, y, z], rot, color });
function rifle() {
  const metal = [], poly = [], mag = [];
  metal.push({ geo: profile(F([[-0.06, 0], [0.26, 0], [0.26, 0.05], [0.0, 0.05], [-0.025, 0.06], [-0.06, 0.06]]), 0.05, 0.006), color: DARK });
  metal.push({ geo: profile(F([[-0.05, -0.034], [0.07, -0.034], [0.075, -0.06], [0.16, -0.06], [0.165, -0.034], [0.2, -0.034], [0.2, 0.004], [-0.05, 0.004]]), 0.046, 0.005), color: DARK });
  metal.push(bx(0.022, 0.012, 0.56, 0, 0.066, -0.27, BLACK));
  for (let k = 0; k < 22; k++) metal.push(bx(0.026, 0.006, 0.012, 0, 0.074, -0.0 - k * 0.025, BLACK));
  metal.push(tube(0, 0.018, -0.54, -0.7, 0.011, { color: BLACK }), tube(0, 0.018, -0.68, -0.74, 0.017, { color: DARK }));
  for (let k = 0; k < 3; k++) metal.push(tube(0, 0.018, -0.695 - k * 0.015, -0.7 - k * 0.015, 0.0175, { color: BLACK }));
  metal.push(bx(0.03, 0.03, 0.03, 0, 0.035, -0.53, BLACK), bx(0.012, 0.02, 0.06, 0.028, 0.03, -0.08, BLACK), bx(0.03, 0.012, 0.02, -0.03, 0.045, 0.055, STEEL));
  metal.push({ geo: new THREE.TorusGeometry(0.03, 0.004, 6, 12, Math.PI), pos: [0, -0.035, -0.02], rot: [0, Math.PI / 2, Math.PI], color: BLACK });
  // red-dot sight
  metal.push(bx(0.03, 0.02, 0.05, 0, 0.083, -0.13, BLACK), tube(0, 0.105, -0.1, -0.16, 0.021, { color: DARK, open: true }), tube(0, 0.105, -0.155, -0.165, 0.024, { color: BLACK, open: true }), tube(0, 0.105, -0.1, -0.106, 0.024, { color: BLACK, open: true }), bx(0.014, 0.014, 0.018, 0.024, 0.105, -0.125, BLACK));
  poly.push({ geo: profile(F([[0.255, -0.03], [0.55, -0.026], [0.55, 0.05], [0.255, 0.054]]), 0.06, 0.008), color: 0x7f735f });
  for (let k = 0; k < 4; k++) poly.push(bx(0.064, 0.012, 0.035, 0, 0.012, -0.3 - k * 0.06, 0x5d564c));
  poly.push({ geo: profile(F([[-0.36, -0.075], [-0.36, 0.05], [-0.33, 0.058], [-0.06, 0.045], [-0.06, 0.0], [-0.2, -0.015], [-0.3, -0.065]]), 0.044, 0.008), color: 0x968b79 });
  poly.push(bx(0.05, 0.13, 0.025, 0, -0.01, 0.37, BLACK));
  poly.push({ geo: profile(F([[-0.03, -0.03], [0.02, -0.03], [0.004, -0.14], [-0.01, -0.152], [-0.058, -0.138]]), 0.032, 0.006), color: 0x6a6152 });
  mag.push({ geo: profile(F([[0.078, 0], [0.152, 0], [0.165, -0.1], [0.185, -0.19], [0.112, -0.205], [0.094, -0.105]]), 0.026, 0.004), color: 0x2a2b2d });
  mag.push(bx(0.03, 0.012, 0.08, 0, -0.205, -0.15, BLACK, [0.25, 0, 0]));
  for (let k = 0; k < 3; k++) mag.push(bx(0.028, 0.006, 0.07, 0, -0.06 - k * 0.04, -0.118 - k * 0.006, 0x1d1e20, [0.08 * k, 0, 0]));
  metal.push(bx(0.006, 0.03, 0.012, 0, -0.045, -0.015, STEEL, [0.4, 0, 0]), bx(0.004, 0.026, 0.05, -0.027, 0.02, -0.09, 0x111214), { geo: new THREE.CylinderGeometry(0.009, 0.009, 0.02, 10), pos: [-0.028, 0.035, -0.02], rot: [0, 0, Math.PI / 2], color: STEEL });
  metal.push({ geo: new THREE.TorusGeometry(0.012, 0.0025, 6, 12), pos: [0, -0.03, -0.5], rot: [0, Math.PI / 2, 0], color: BLACK });
  poly.push(bx(0.05, 0.13, 0.012, 0, -0.012, 0.362, 0x1a1a1c));
  return { metal, poly, mag, magPos: [0, -0.034, 0], sightY: 0.105, muzzle: -0.76, hands: { L: { pos: [0, 0.012, -0.4], rr: 0.038 }, R: true } };
}
function smg() {
  const metal = [], poly = [], mag = [];
  metal.push({ geo: profile(F([[-0.05, -0.032], [0.21, -0.032], [0.21, 0.045], [0.02, 0.05], [-0.05, 0.05]]), 0.05, 0.009), color: DARK });
  metal.push(bx(0.02, 0.01, 0.24, 0, 0.056, -0.08, BLACK));
  for (let k = 0; k < 9; k++) metal.push(bx(0.024, 0.006, 0.01, 0, 0.063, 0.03 - k * 0.025, BLACK));
  metal.push(tube(0, 0.01, -0.2, -0.38, 0.021, { color: BLACK }), tube(0, 0.01, -0.375, -0.385, 0.017, { color: DARK }));
  for (let k = 0; k < 4; k++) metal.push(tube(0, 0.01, -0.24 - k * 0.035, -0.245 - k * 0.035, 0.0225, { color: DARK }));
  metal.push(bx(0.008, 0.03, 0.006, 0, 0.075, -0.17, BLACK), bx(0.026, 0.012, 0.012, 0, 0.064, 0.02, BLACK), { geo: new THREE.TorusGeometry(0.009, 0.0025, 6, 14), pos: [0, 0.08, 0.02], color: BLACK });
  // folding wire stock
  metal.push(bx(0.008, 0.008, 0.24, 0.018, 0.03, 0.16, STEEL), bx(0.008, 0.008, 0.24, -0.018, 0.03, 0.16, STEEL), bx(0.008, 0.008, 0.22, 0.018, -0.025, 0.17, STEEL), bx(0.008, 0.008, 0.22, -0.018, -0.025, 0.17, STEEL), bx(0.045, 0.1, 0.02, 0, 0.0, 0.28, BLACK));
  metal.push({ geo: new THREE.TorusGeometry(0.028, 0.004, 6, 12, Math.PI), pos: [0, -0.032, -0.0], rot: [0, Math.PI / 2, Math.PI], color: BLACK });
  poly.push({ geo: profile(F([[-0.03, -0.03], [0.022, -0.03], [0.006, -0.135], [-0.01, -0.147], [-0.056, -0.133]]), 0.034, 0.006), color: 0x26282b });
  poly.push({ geo: profile(F([[0.02, -0.034], [0.215, -0.03], [0.215, 0.012], [0.02, 0.012]]), 0.056, 0.006), color: 0x6e6556 });
  for (let k = 0; k < 3; k++) poly.push(bx(0.06, 0.008, 0.03, 0, -0.01, -0.11 - k * 0.04, 0x534c42));
  mag.push({ geo: profile(F([[0.05, 0], [0.09, 0], [0.098, -0.2], [0.058, -0.2]]), 0.024, 0.004), color: 0x1d1e20 });
  metal.push(bx(0.004, 0.022, 0.045, 0.027, 0.018, -0.06, 0x101113), bx(0.006, 0.026, 0.01, 0, -0.042, -0.012, STEEL, [0.4, 0, 0]));
  for (let k = 0; k < 2; k++) mag.push(bx(0.026, 0.005, 0.044, 0, -0.08 - k * 0.05, -0.072, 0x121314));
  return { metal, poly, mag, magPos: [0, -0.032, 0], sightY: 0.08, muzzle: -0.39, hands: { L: { pos: [0, -0.008, -0.15], rr: 0.034 }, R: true } };
}
function shotgun() {
  const metal = [], poly = [], mag = [];
  metal.push({ geo: profile(F([[-0.06, -0.035], [0.19, -0.035], [0.19, 0.04], [0.0, 0.048], [-0.06, 0.048]]), 0.052, 0.008), color: DARK });
  metal.push(tube(0, 0.018, -0.18, -0.74, 0.014, { color: BLACK }), tube(0, -0.012, -0.18, -0.66, 0.013, { color: DARK }), tube(0, -0.012, -0.655, -0.67, 0.015, { color: BLACK }));
  metal.push({ geo: new THREE.SphereGeometry(0.006, 8, 6), pos: [0, 0.036, -0.72], color: 0xd8c070 });
  metal.push(bx(0.03, 0.015, 0.06, 0, 0.055, -0.0, BLACK), bx(0.01, 0.025, 0.01, 0, 0.068, 0.02, BLACK));
  metal.push({ geo: new THREE.TorusGeometry(0.03, 0.004, 6, 12, Math.PI), pos: [0, -0.035, -0.02], rot: [0, Math.PI / 2, Math.PI], color: BLACK });
  metal.push(bx(0.036, 0.008, 0.03, 0, -0.03, -0.62, STEEL));
  poly.push({ geo: profile(F([[-0.44, -0.11], [-0.44, 0.04], [-0.4, 0.045], [-0.06, 0.04], [-0.06, -0.035], [-0.02, -0.04], [-0.03, -0.1], [-0.07, -0.14], [-0.11, -0.1], [-0.24, -0.075], [-0.4, -0.1]]), 0.046, 0.008), color: 0x5a4636 });
  poly.push(bx(0.05, 0.15, 0.03, 0, -0.03, 0.45, BLACK));
  mag.push({ geo: profile(F([[0.3, -0.05], [0.52, -0.05], [0.52, 0.006], [0.3, 0.006]]), 0.06, 0.01), color: 0x2a2b2e });
  for (let k = 0; k < 7; k++) mag.push(bx(0.064, 0.044, 0.008, 0, -0.022, -0.33 - k * 0.028, 0x1a1b1d));
  metal.push(bx(0.004, 0.024, 0.06, 0.027, 0.012, -0.07, 0x101113), bx(0.006, 0.028, 0.01, 0, -0.045, -0.015, STEEL, [0.4, 0, 0]), tube(0, 0.018, -0.72, -0.745, 0.0165, { color: DARK }));
  for (let k = 0; k < 6; k++) metal.push(bx(0.024, 0.005, 0.01, 0, 0.051, -0.03 - k * 0.022, BLACK));
  return { metal, poly, mag, magPos: [0, 0, 0], sightY: 0.072, muzzle: -0.76, pump: true, hands: { L: { pos: [0, -0.02, -0.41], rr: 0.036, onMag: true }, R: true } };
}
function sniper() {
  const metal = [], poly = [], mag = [];
  metal.push(tube(0, 0.02, 0.06, -0.21, 0.021, { color: DARK }), tube(0, 0.02, -0.2, -0.86, 0.013, { color: BLACK, r2: 0.015 }), tube(0, 0.02, -0.84, -0.92, 0.021, { color: DARK }));
  for (let k = 0; k < 4; k++) metal.push(bx(0.05, 0.008, 0.012, 0, 0.02, -0.855 - k * 0.016, BLACK));
  metal.push(limb([0.02, 0.03, 0.02], [0.07, 0.0, 0.03], 0.006, { capsule: false, color: STEEL }), { geo: new THREE.SphereGeometry(0.012, 10, 8), pos: [0.075, -0.004, 0.03], color: STEEL });
  // scope: lathe profile along the bore
  const sp = [[0.0, -0.07], [0.022, -0.07], [0.024, -0.05], [0.018, 0.0], [0.018, 0.2], [0.03, 0.27], [0.031, 0.32], [0.0, 0.32]].map(([r, z]) => new THREE.Vector2(r, z));
  metal.push({ geo: new THREE.LatheGeometry(sp, 18).rotateX(-Math.PI / 2), pos: [0, 0.085, 0.03], color: BLACK });
  metal.push(tube(0, 0.112, -0.07, -0.1, 0.012, { color: DARK }), { geo: new THREE.CylinderGeometry(0.011, 0.011, 0.03, 12), pos: [0.025, 0.085, -0.085], rot: [0, 0, Math.PI / 2], color: DARK });
  metal.push(bx(0.03, 0.03, 0.02, 0, 0.055, -0.0, BLACK), bx(0.03, 0.03, 0.02, 0, 0.055, -0.16, BLACK));
  metal.push(limb([0.012, -0.03, -0.55], [0.014, -0.035, -0.32], 0.006, { capsule: false, color: BLACK }), limb([-0.012, -0.03, -0.55], [-0.014, -0.035, -0.32], 0.006, { capsule: false, color: BLACK }));
  metal.push({ geo: new THREE.TorusGeometry(0.03, 0.004, 6, 12, Math.PI), pos: [0, -0.04, -0.02], rot: [0, Math.PI / 2, Math.PI], color: BLACK });
  poly.push({ geo: profile(F([[-0.44, -0.1], [-0.44, 0.035], [-0.38, 0.045], [-0.1, 0.03], [-0.06, 0.0], [0.56, 0.0], [0.58, -0.03], [0.56, -0.05], [0.06, -0.05], [0.0, -0.06], [-0.012, -0.155], [-0.06, -0.155], [-0.09, -0.06], [-0.28, -0.06], [-0.34, -0.1]]), 0.056, 0.01), color: 0x5a6443 });
  poly.push(bx(0.06, 0.15, 0.03, 0, -0.03, 0.45, BLACK), bx(0.05, 0.025, 0.14, 0, 0.05, 0.3, 0x464e35));
  mag.push({ geo: rbox(0.04, 0.05, 0.07, 0.006), pos: [0, -0.02, 0], color: 0x232427 }, bx(0.042, 0.008, 0.074, 0, -0.046, 0, BLACK));
  metal.push(bx(0.004, 0.02, 0.07, 0.022, 0.024, -0.02, 0x101113), bx(0.006, 0.026, 0.01, 0, -0.05, -0.012, STEEL, [0.4, 0, 0]));
  return { metal, poly, mag, magPos: [0, -0.05, -0.09], sightY: 0.085, muzzle: -0.93, hands: { L: { pos: [0, -0.035, -0.4], rr: 0.035 }, R: true } };
}
const BUILDERS = { smg, rifle, shotgun, sniper };

function flareTex() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d'), c = 64;
  const gr = g.createRadialGradient(c, c, 0, c, c, c); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,220,150,0.9)'); gr.addColorStop(0.5, 'rgba(255,140,40,0.25)'); gr.addColorStop(1, 'rgba(255,100,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  g.translate(c, c);
  for (let k = 0; k < 7; k++) {
    g.rotate((Math.PI * 2) / 7 + (k % 2) * 0.2);
    const l = 40 + (k * 37) % 24, sg = g.createLinearGradient(0, 0, l, 0); sg.addColorStop(0, 'rgba(255,240,200,0.95)'); sg.addColorStop(1, 'rgba(255,150,40,0)');
    g.fillStyle = sg; g.beginPath(); g.moveTo(0, -5); g.lineTo(l, 0); g.lineTo(0, 5); g.fill();
  }
  return cv;
}

// Builds all four viewmodels once. Returns { root, guns: { id: { group, mag, magHome, handL, handLHome, flash, sightY, muzzle, pump } } }.
export function buildViewmodels(s) {
  const owned = [];
  const fab = bakeTex(s, 'glovefab2', 128, (u, v, o) => { const w = (Math.sin(u * 6.283 * 24) * Math.sin(v * 6.283 * 24)) * 0.5 + 0.5, g = fbm(u, v, 4, 3, 7); o.c = [0.85 + g * 0.2, 0.85 + g * 0.2, 0.85 + g * 0.2]; o.h = w * 0.8 + g * 0.7; o.ro = 0.9; }, { normal: 2.8, repeat: [6, 6] });
  const stip = bakeTex(s, 'stipple', 128, (u, v, o) => { o.h = vnoise(u, v, 48, 48, 5) * 0.6 + vnoise(u, v, 16, 16, 9) * 0.4; o.ro = 0.8; }, { normal: 1.2, repeat: [25, 25] });

  const VM = { uFill: { value: new THREE.Color(0.25, 0.24, 0.22) }, uRim: { value: new THREE.Color(0.35, 0.32, 0.28) } };
  // fill: soft light from the upper left in view space; rim: fresnel edge; wear: bevels (fast-changing normals) lighten and polish
  const vmPatch = (mat, wear) => {
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, VM);
      sh.fragmentShader = 'uniform vec3 uFill, uRim;\n' + sh.fragmentShader
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
          float wearK = clamp(length(fwidth(normal)) * 4.0 - 0.25, 0.0, 1.0) * ${wear.toFixed(2)};
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.6, 0.56), wearK);
          roughnessFactor = mix(roughnessFactor, 0.22, wearK);`)
        .replace('#include <opaque_fragment>', `float fillK = 0.35 + 0.65 * max(dot(normal, normalize(vec3(-0.45, 0.65, 0.6))), 0.0);
          outgoingLight += diffuseColor.rgb * uFill * fillK * (1.0 - metalnessFactor * 0.6) + uRim * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 5.0);
          #include <opaque_fragment>`);
    };
    mat.customProgramCacheKey = () => 'strikevm' + wear;
    return mat;
  };
  const mats = {
    metal: vmPatch(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.46, metalness: 0.65, envMapIntensity: 1.2, normalMap: stip.normalMap, normalScale: new THREE.Vector2(0.15, 0.15) }), 0.75),
    poly: vmPatch(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.66, metalness: 0.05, envMapIntensity: 1.1, normalMap: stip.normalMap, normalScale: new THREE.Vector2(0.45, 0.45) }), 0.35),
    glove: vmPatch(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.88, metalness: 0, normalMap: fab.normalMap, map: fab.map }), 0),
    dot: new THREE.MeshBasicMaterial({ color: new THREE.Color(8, 0.5, 0.3), toneMapped: true }),
    lens: new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.05, metalness: 0.4, envMapIntensity: 2 }),
    flash: new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(flareTex()), color: new THREE.Color(1.7, 1.25, 0.8), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  };
  mats.flash.map.colorSpace = THREE.SRGBColorSpace;
  Object.values(mats).forEach((m) => owned.push(m));
  const G = (g) => (owned.push(g), g);
  const root = new THREE.Group();
  const guns = {};
  const plane = G(new THREE.PlaneGeometry(1, 1));
  for (const id in BUILDERS) {
    const d = BUILDERS[id](), group = new THREE.Group();
    const mesh = (parts, mat) => { const m = new THREE.Mesh(G(merge(parts)), mat); m.frustumCulled = false; return m; };
    group.add(mesh(d.metal, mats.metal), mesh(d.poly, mats.poly));
    const mag = new THREE.Group(); mag.add(mesh(d.mag, d.pump ? mats.poly : mats.metal)); mag.position.set(...d.magPos); group.add(mag);
    // sight glass / dot
    if (id === 'rifle') { const dot = new THREE.Mesh(G(new THREE.SphereGeometry(0.0035, 8, 6)), mats.dot); dot.position.set(0, 0.105, -0.13); group.add(dot); const l = new THREE.Mesh(G(merge([{ geo: new THREE.CircleGeometry(0.019, 16), color: 0x0b1620 }])), mats.lens); l.position.set(0, 0.105, -0.162); l.rotation.y = Math.PI; group.add(l); }
    if (id === 'sniper') { const l = new THREE.Mesh(G(merge([{ geo: new THREE.CircleGeometry(0.028, 18), color: 0x0b1620 }])), mats.lens); l.position.set(0, 0.085, -0.295); l.rotation.y = Math.PI; group.add(l); }
    // hands
    const hR = gripHand({ rr: 0.024, pa: 0.0, a0: Math.PI * 0.9, a1: Math.PI * 1.95, thumb: [0.1, 1.2], arm: [0.25, -0.75, 0.6], zs: [-0.03, -0.009, 0.012, 0.033], sleeve: 0.35 });
    const handR = mesh(hR, mats.glove);
    handR.position.set(0, -0.075, -0.01); handR.rotation.set(Math.PI / 2 - 0.25, 0, 0); // grip axis runs down and slightly back
    group.add(handR);
    const L = d.hands.L;
    const hL = gripHand(L.vertical
      ? { rr: L.rr + 0.006, pa: Math.PI, a0: Math.PI * 0.95, a1: Math.PI * 1.95, thumb: [2.4, 1.2], arm: [-0.7, -0.35, 0.65], sleeve: 0.3 }
      : { rr: L.rr, pa: -0.7, a0: -1.15, a1: -3.95, thumb: [0.35, 1.1], arm: [-0.5, -0.7, 0.55], sleeve: 0.34 });
    const handL = new THREE.Group(); const hlm = mesh(hL, mats.glove); handL.add(hlm);
    handL.position.set(...L.pos); if (L.vertical) handL.rotation.set(Math.PI / 2 - 0.1, 0, 0);
    group.add(handL);
    // muzzle flash: two crossed planes along the bore + one facing back
    const flash = new THREE.Group();
    for (const [rx, ry, sx, sy] of [[0, Math.PI / 2, 0.32, 0.12], [Math.PI / 2, 0, 0.12, 0.32], [0, 0, 0.2, 0.2]]) {
      const p = new THREE.Mesh(plane, mats.flash); p.rotation.set(rx, ry, 0); p.scale.set(sx, sy, 1);
      if (sx > sy || sy > sx) p.position.z = -0.12; p.frustumCulled = false; p.renderOrder = 6; flash.add(p);
    }
    flash.position.set(0, id === 'shotgun' ? 0.018 : id === 'smg' ? 0.01 : 0.018, d.muzzle);
    if (id === 'sniper') flash.position.y = 0.02;
    flash.visible = false; group.add(flash);
    group.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
    group.visible = false;
    root.add(group);
    guns[id] = { group, mag, magHome: mag.position.clone(), handL, handLHome: handL.position.clone(), flash, sightY: d.sightY, muzzleZ: d.muzzle, pump: !!d.pump };
  }
  const baseEnv = { metal: 1.4, poly: 1.1, glove: 1 };
  return { root, guns, setEnv(k, fill = 0.25) { for (const n in baseEnv) mats[n].envMapIntensity = baseEnv[n] * k; VM.uFill.value.setRGB(fill, fill * 0.96, fill * 0.9); VM.uRim.value.setRGB(fill * 0.6, fill * 0.58, fill * 0.55); }, dispose() { owned.forEach((o) => { if (o.map) o.map.dispose(); o.dispose(); }); } };
}

// ---------- soldiers ----------
// Team colour lives in instanceColor and only paints vertices with aTint = 1 (armour, helmet, pads); the rest keeps
// its own fatigue colours. Instance colour also drives a team-tinted fresnel rim so bots read against busy walls.
function soldierMat(s, opts) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.62, metalness: 0.15, ...opts });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute float aTint;\nvarying vec3 vTeam;\n' + sh.vertexShader.replace('#include <color_vertex>', `vColor = vec4(1.0);
      vColor.rgb *= color;
      #ifdef USE_INSTANCING_COLOR
        vTeam = instanceColor.rgb;
        vec3 sec = mix(vec3(dot(instanceColor.rgb, vec3(0.3, 0.5, 0.2))), instanceColor.rgb, 0.55) * 0.5;
        vColor.rgb = aTint > 0.75 ? vColor.rgb * instanceColor.rgb : aTint > 0.25 ? vColor.rgb * sec : vColor.rgb;
      #else
        vTeam = vec3(0.0);
      #endif`);
    sh.fragmentShader = 'varying vec3 vTeam;\n' + sh.fragmentShader.replace('#include <opaque_fragment>',
      'outgoingLight += min(vTeam, vec3(1.5)) * 0.3 * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.2);\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'strikesoldier';
  return s.track(m);
}

const FAT = 0x4a4f45, FAT2 = 0x3c4038, BOOT = 0x2a2724, MASK = 0x23262a, GEAR = 0x2f332c, GUNC = 0x1f2124;
function bodyParts() {
  const p = [];
  p.push({ geo: rbox(0.34, 0.2, 0.22, 0.07), pos: [0, 0.02, 0], color: FAT2 });
  p.push({ geo: new THREE.CapsuleGeometry(0.15, 0.22, 4, 12), pos: [0, 0.3, 0], scl: [1.2, 1, 0.82], color: FAT });
  p.push({ geo: rbox(0.42, 0.42, 0.3, 0.08), pos: [0, 0.32, -0.005], color: 0xdedede, tint: 0.5 }); // armour vest
  p.push({ geo: rbox(0.3, 0.16, 0.06, 0.025), pos: [0, 0.22, -0.16], color: GEAR }); // pouches
  for (const x of [-0.1, 0, 0.1]) p.push({ geo: rbox(0.085, 0.1, 0.05, 0.015), pos: [x, 0.2, -0.19], color: 0x3a3f35 });
  p.push({ geo: rbox(0.2, 0.07, 0.03, 0.012), pos: [0, 0.42, -0.165], color: 0xffffff, tint: 1 });
  for (const x of [-1, 1]) p.push({ geo: new THREE.SphereGeometry(0.11, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), pos: [x * 0.25, 0.47, 0], scl: [1.25, 1.0, 1.25], rot: [0, 0, -x * 0.4], color: 0xe8e8e8, tint: 1 });
  p.push({ geo: rbox(0.32, 0.38, 0.16, 0.05), pos: [0, 0.34, 0.22], color: 0xd0d0d0, tint: 0.5 }); // backpack
  p.push({ geo: rbox(0.26, 0.08, 0.05, 0.02), pos: [0, 0.18, 0.31], color: GEAR }, { geo: rbox(0.08, 0.3, 0.04, 0.015), pos: [-0.17, 0.36, 0.25], color: GEAR }); // pack pocket, strap
  p.push({ geo: new THREE.CylinderGeometry(0.05, 0.05, 0.2, 10), pos: [0.13, 0.48, 0.24], color: 0x22262a }); // radio
  p.push(limb([0.13, 0.58, 0.24], [0.17, 0.95, 0.27], 0.006, { capsule: false, color: 0x111111 }));
  p.push({ geo: new THREE.CylinderGeometry(0.065, 0.075, 0.12, 12), pos: [0, 0.6, 0], color: MASK });
  p.push({ geo: new THREE.SphereGeometry(0.125, 18, 14), pos: [0, 0.75, 0], scl: [0.95, 1.05, 1], color: MASK });
  p.push({ geo: new THREE.SphereGeometry(0.15, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), pos: [0, 0.77, 0.01], scl: [1, 0.95, 1.05], color: 0xd0d0d0, tint: 0.5 }); // helmet
  p.push({ geo: new THREE.TorusGeometry(0.147, 0.012, 6, 24), pos: [0, 0.775, 0.01], rot: [Math.PI / 2, 0, 0], color: 0x9a9a9a, tint: 1 });
  p.push({ geo: rbox(0.1, 0.04, 0.05, 0.012), pos: [0, 0.88, -0.11], rot: [0.4, 0, 0], color: 0x202224 }); // NV mount
  for (const x of [-1, 1]) {
    p.push({ geo: new THREE.CylinderGeometry(0.055, 0.055, 0.05, 14), pos: [x * 0.14, 0.75, 0.0], rot: [0, 0, Math.PI / 2], color: 0x2a2c2e }); // ear cups
    p.push({ geo: rbox(0.03, 0.025, 0.16, 0.008), pos: [x * 0.148, 0.81, 0.0], color: 0x1f2022 }); // helmet rails
  }
  p.push({ geo: new THREE.TorusGeometry(0.152, 0.012, 6, 24), pos: [0, 0.83, 0.0], rot: [Math.PI / 2 + 0.25, 0, 0], scl: [1, 1.05, 1], color: 0x1a1a1a }); // goggle band
  p.push({ geo: rbox(0.13, 0.05, 0.05, 0.015), pos: [0, 0.86, -0.13], rot: [0.3, 0, 0], color: 0x3a4a52 }); // goggles
  p.push({ geo: rbox(0.33, 0.3, 0.07, 0.03), pos: [0, 0.38, -0.175], color: 0xe8e8e8, tint: 0.5 }); // front plate
  p.push({ geo: new THREE.TorusGeometry(0.1, 0.035, 8, 18), pos: [0, 0.54, 0.0], rot: [Math.PI / 2, 0, 0], color: 0xd0d0d0, tint: 0.5 }); // collar
  for (const x of [-0.13, 0.13]) p.push({ geo: rbox(0.07, 0.06, 0.06, 0.015), pos: [x, -0.04, -0.12], color: 0x3a3f35 }); // belt pouches
  return p;
}
function legParts() {
  return [
    limb([0, 0, 0], [0, -0.42, 0.01], 0.085, { seg: 10, color: FAT }),
    { geo: rbox(0.12, 0.13, 0.08, 0.03), pos: [0, -0.46, -0.07], color: 0xcfcfcf, tint: 1 },
    limb([0, -0.46, 0.01], [0, -0.82, 0.03], 0.068, { seg: 10, color: FAT }),
    { geo: rbox(0.13, 0.13, 0.27, 0.04), pos: [0, -0.88, -0.04], color: BOOT },
    { geo: rbox(0.06, 0.14, 0.12, 0.02), pos: [0.085, -0.25, 0.0], color: FAT2 }, // thigh pocket
  ];
}
function armParts() {
  const p = [];
  p.push(limb([0.22, 0.04, 0], [0.24, -0.15, -0.12], 0.06, { seg: 10, color: FAT }), limb([0.24, -0.15, -0.12], [0.1, -0.06, -0.3], 0.05, { seg: 10, color: FAT }));
  p.push(limb([-0.22, 0.04, 0], [-0.2, -0.13, -0.22], 0.06, { seg: 10, color: FAT }), limb([-0.2, -0.13, -0.22], [0.04, -0.04, -0.48], 0.05, { seg: 10, color: FAT }));
  p.push({ geo: new THREE.SphereGeometry(0.045, 10, 8), pos: [0.1, -0.06, -0.31], color: 0x1d1d1d }, { geo: new THREE.SphereGeometry(0.045, 10, 8), pos: [0.05, -0.04, -0.5], color: 0x1d1d1d });
  p.push({ geo: new THREE.SphereGeometry(0.068, 10, 8), pos: [0.24, -0.15, -0.12], color: 0xd0d0d0, tint: 1 }, { geo: new THREE.SphereGeometry(0.068, 10, 8), pos: [-0.2, -0.13, -0.22], color: 0xd0d0d0, tint: 1 }); // elbow pads
  // rifle held at the shoulder
  p.push(box(0.05, 0.08, 0.5, 0.08, -0.0, -0.4, GUNC), box(0.045, 0.12, 0.16, 0.08, -0.02, -0.05, GUNC), box(0.04, 0.14, 0.05, 0.08, -0.1, -0.32, GUNC, [0.25, 0, 0]));
  p.push(tube(0.08, 0.01, -0.62, -0.88, 0.012, { color: GUNC }), box(0.03, 0.04, 0.08, 0.08, 0.06, -0.3, 0x111111));
  p.push({ geo: rbox(0.06, 0.06, 0.2, 0.02), pos: [0.08, 0.0, -0.55], color: 0xcfcfcf, tint: 0.5 });
  return p;
}

const HIP = 0.95;
export function createSoldiers(s, n) {
  const group = new THREE.Group();
  const owned = [];
  const mat = soldierMat(s, {}), visorMat = s.track(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const mk = (parts, count, m = mat) => {
    const g = merge(parts); owned.push(g);
    const im = new THREE.InstancedMesh(g, m, count);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < count; i++) im.setColorAt(i, new THREE.Color(1, 1, 1));
    im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
    group.add(im); return im;
  };
  const body = mk(bodyParts(), n), legs = mk(legParts(), n * 2), arms = mk(armParts(), n);
  const visor = mk([{ geo: rbox(0.2, 0.045, 0.05, 0.015), pos: [0, 0.765, -0.105] }, { geo: new THREE.SphereGeometry(0.012, 6, 4), pos: [0.08, 0.86, 0.13] }], n, visorMat);
  visor.castShadow = false;
  const m4 = new THREE.Matrix4(), root = new THREE.Matrix4(), tmp = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const col = new THREE.Color(), glow = new THREE.Color();
  const local = (x, y, z, rx = 0, ry = 0, rz = 0) => tmp.compose(v.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), one);
  const armM = [];
  for (let i = 0; i < n; i++) armM.push(new THREE.Matrix4());
  return {
    group,
    // st: { x, y, z, yaw, walk, moving, fall (seconds since death or -1), fallDir, fallTwist, flash, color (hex), aim, kick, hidden }
    set(i, st) {
      if (st.hidden) { body.setMatrixAt(i, zero); legs.setMatrixAt(i * 2, zero); legs.setMatrixAt(i * 2 + 1, zero); arms.setMatrixAt(i, zero); visor.setMatrixAt(i, zero); return; }
      let fa = 0, sink = 0, knee = 0;
      if (st.fall >= 0) {
        const t = st.fall, k = Math.min(1, t / 0.42);
        fa = k * k * 1.5; if (t > 0.42) fa = 1.5 - Math.sin(Math.min(1, (t - 0.42) / 0.3) * Math.PI) * 0.12 * Math.exp(-(t - 0.42) * 3);
        knee = Math.min(1, t / 0.3) * 0.7; sink = Math.max(0, t - 1.6) * 0.5;
      }
      root.compose(v.set(st.x, st.y - sink, st.z), q.setFromEuler(e.set(0, st.yaw, 0)), one);
      if (fa) root.multiply(local(0, 0, 0, fa * st.fallDir, 0, fa * st.fallTwist));
      const bob = st.moving && st.fall < 0 ? Math.abs(Math.sin(st.walk)) * 0.05 : 0, sw = st.moving && st.fall < 0 ? Math.sin(st.walk) * 0.7 : 0;
      const lean = st.fall >= 0 ? -knee * 0.5 * st.fallDir : (st.moving ? -0.12 : -0.04) + st.flash * 0.25;
      m4.copy(root).multiply(local(0, HIP + bob - knee * 0.25, 0, lean)); body.setMatrixAt(i, m4); visor.setMatrixAt(i, m4);
      armM[i].copy(m4).multiply(local(0, 0.43, 0, (st.fall >= 0 ? 0.9 * st.fallDir : st.aim) + st.kick, 0, st.fall >= 0 ? 0.4 : 0));
      arms.setMatrixAt(i, armM[i]);
      m4.copy(root).multiply(local(-0.1, HIP + bob - knee * 0.25, 0, sw - knee * st.fallDir)); legs.setMatrixAt(i * 2, m4);
      m4.copy(root).multiply(local(0.1, HIP + bob - knee * 0.25, 0, -sw - knee * 0.6 * st.fallDir)); legs.setMatrixAt(i * 2 + 1, m4);
      col.set(st.color);
      if (st.flash > 0) col.lerp(glow.setRGB(3, 3, 3), Math.min(1, st.flash * 8));
      body.setColorAt(i, col); legs.setColorAt(i * 2, col); legs.setColorAt(i * 2 + 1, col); arms.setColorAt(i, col);
      glow.set(st.color).multiplyScalar(st.fall >= 0 ? 0.2 : 3.2); visor.setColorAt(i, glow);
    },
    commit() { for (const im of [body, legs, arms, visor]) { im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; } },
    // world position of bot i's muzzle (call after set/commit)
    muzzle(i, out) { return out.set(0.08, 0.01, -0.9).applyMatrix4(armM[i]); },
    dispose() { owned.forEach((g) => g.dispose()); [body, legs, arms, visor].forEach((m) => m.dispose()); },
  };
}
