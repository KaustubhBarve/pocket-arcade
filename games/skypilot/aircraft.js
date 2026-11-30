// Sky Pilot aircraft: procedural models (lathe fuselage with painted livery, lofted airfoil wings with moving control
// surfaces, glass canopy, spinning prop disc, retractable gear, nav lights), a cockpit for the inside view, and
// detachable parts for crashes. Plane space: +z forward, +y up, +x = left wing. Wheels touch y = -1.6.
import { THREE } from '../../lib/scene3d.js';
import { stdMat, pbrTex } from '../../lib/look.js';

const DS = THREE.DoubleSide;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// Merge [geometry, matrix?, colorHex?] parts into one non-indexed geometry with position, normal, uv, color.
// colorHex undefined keeps the part's own vertex colours (white if it has none).
export function merge(parts) {
  const pos = [], nor = [], col = [], uv = [], c = new THREE.Color();
  for (const [g0, m, color] of parts) {
    const g = g0.index ? g0.toNonIndexed() : g0.clone();
    if (m) g.applyMatrix4(m);
    if (!g.attributes.normal) g.computeVertexNormals();
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, C = g.attributes.color;
    c.set(color ?? 0xffffff);
    for (let i = 0; i < P.count; i++) {
      pos.push(P.getX(i), P.getY(i), P.getZ(i)); nor.push(N.getX(i), N.getY(i), N.getZ(i));
      if (C && color === undefined) col.push(C.getX(i), C.getY(i), C.getZ(i)); else col.push(c.r, c.g, c.b);
      uv.push(U ? U.getX(i) : 0, U ? U.getY(i) : 0);
    }
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}
const M = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
  new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(sx, sy, sz));

// NACA-style half thickness (max 0.5 at 30 % chord, closed trailing edge).
const ht = (x) => Math.max(0, 5 * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4));
const XS = [0, 0.012, 0.04, 0.09, 0.16, 0.25, 0.36, 0.48, 0.6, 0.72, 0.84, 0.94, 1];

// Lofted airfoil surface in "wing space" (span along +x*side, chord toward -z, thickness along y).
// secs: [span, leadingEdgeZ, chord, thicknessRatio, colorHex]; y = y0 + span * dihedral. Chord slice f0..f1 (control surfaces).
// Returns { geo, hinge: [a, b] } where the hinge runs along the f0 line (used for flaps, ailerons, elevators, rudders).
function loft(secs, { side = 1, y0 = 0, dihedral = 0, camber = 0, f0 = 0, f1 = 1, cap = true } = {}) {
  const xs = XS.filter((x) => x > f0 && x < f1); xs.unshift(f0); xs.push(f1);
  const strips = [];
  const upper = xs.slice().reverse().map((x) => [x, 1]), lower = xs.map((x) => [x, -1]);
  if (f0 === 0) strips.push(upper.concat(lower.slice(1))); else { strips.push(upper, lower, [[f0, 1], [f0, -1]]); }
  if (f1 < 1) strips.push([[f1, -1], [f1, 1]]);
  const pos = [], col = [], idx = [], c = new THREE.Color();
  const P = (sec, x, sgn) => {
    const [s, le, ch, t] = sec, y = y0 + s * dihedral;
    return [side * s, y + (sgn * ht(x) * t + 4 * camber * x * (1 - x)) * ch, le - x * ch];
  };
  for (const strip of strips) {
    const base = pos.length / 3, n = strip.length;
    secs.forEach((sec) => {
      c.set(sec[4] ?? 0xffffff);
      for (const [x, sgn] of strip) { pos.push(...P(sec, x, sgn)); col.push(c.r, c.g, c.b); }
    });
    for (let k = 0; k < secs.length - 1; k++) for (let i = 0; i < n - 1; i++) {
      const a = base + k * n + i, b = a + 1, d = a + n, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  if (cap && f0 === 0) { // tip cap fan
    const sec = secs[secs.length - 1], base = pos.length / 3, loop = strips[0];
    c.set(sec[4] ?? 0xffffff);
    const [cx, cy, cz] = P(sec, 0.35, 0);
    pos.push(cx, cy, cz); col.push(c.r, c.g, c.b);
    for (const [x, sgn] of loop) { pos.push(...P(sec, x, sgn)); col.push(c.r, c.g, c.b); }
    for (let i = 0; i < loop.length - 1; i++) idx.push(base, base + 1 + i, base + 2 + i);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  const h = (sec) => V(...P(sec, f0, 0));
  return { geo, hinge: [h(secs[0]), h(secs[secs.length - 1])] };
}

// Hinged control surface: geometry re-centred on its hinge so a quaternion about the hinge axis deflects it.
function hinged(mat, { geo, hinge }, xform) {
  if (xform) { geo.applyMatrix4(xform); hinge[0].applyMatrix4(xform); hinge[1].applyMatrix4(xform); }
  geo.translate(-hinge[0].x, -hinge[0].y, -hinge[0].z);
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(hinge[0]);
  const axis = hinge[1].clone().sub(hinge[0]).normalize();
  if (axis.x < -0.01 || (Math.abs(axis.x) <= 0.01 && axis.y < 0)) axis.negate();
  m.userData.axis = axis;
  m.userData.set = (a) => m.quaternion.setFromAxisAngle(axis, a);
  return m;
}

// Painted livery for the lathe fuselage: u = around (0 bottom, 0.25 left side, 0.5 top, 0.75 right side), v = tail -> nose.
function liveryTex(s, pl) {
  const W = 256, H = 512, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), hex = (c) => `#${c.toString(16).padStart(6, '0')}`;
  const Y = (v) => (1 - v) * H; // canvas y for a v (texture flipY)
  g.fillStyle = hex(pl.color); g.fillRect(0, 0, W, H);
  // belly in a light grey, accent nose and tail bands, a two-colour cheat line on each side
  g.fillStyle = '#c9ced6'; g.fillRect(0, 0, W * 0.1, H); g.fillRect(W * 0.9, 0, W * 0.1, H);
  g.fillStyle = hex(pl.accent);
  if (pl.id === 'prop') { g.fillRect(0, 0, W, Y(0.86)); g.fillRect(0, Y(0.06), W, H); } else { g.fillRect(0, 0, W, Y(0.93)); }
  for (const u of [0.25, 0.75]) {
    const x = u * W, dir = u < 0.5 ? -1 : 1; // stripes sit just below the midline (toward the belly)
    g.fillStyle = hex(pl.accent); g.fillRect(x + dir * 8 - (dir < 0 ? 10 : 0), Y(0.98), 10, H * 0.94);
    g.fillStyle = hex(pl.stripe); g.fillRect(x + dir * 22 - (dir < 0 ? 5 : 0), Y(0.98), 5, H * 0.94);
  }
  // registration letters, readable from both sides
  g.fillStyle = '#1b2433'; g.font = 'bold 30px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const [u, rot] of [[0.25, Math.PI / 2], [0.75, -Math.PI / 2]]) {
    g.save(); g.translate(u * W + (u < 0.5 ? 16 : -16), Y(0.3)); g.rotate(rot); g.fillText(pl.reg, 0, 0); g.restore();
  }
  // panel lines: faint rings and rivet rows
  g.fillStyle = 'rgba(0,0,0,0.18)';
  for (const v of pl.id === 'prop' ? [0.2, 0.42, 0.62, 0.8] : [0.15, 0.35, 0.55, 0.72, 0.86]) g.fillRect(0, Y(v), W, 1.5);
  g.fillStyle = 'rgba(0,0,0,0.12)'; for (let v = 0.1; v < 0.9; v += 0.012) { g.fillRect(W * 0.5 - 1, Y(v), 2, 2); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return s.track(t);
}

function propDiscTex(s) {
  const n = 128, cv = document.createElement('canvas'); cv.width = cv.height = n;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(n / 2, n / 2, n * 0.08, n / 2, n / 2, n / 2);
  gr.addColorStop(0, 'rgba(40,40,44,0.9)'); gr.addColorStop(0.5, 'rgba(50,50,54,0.55)'); gr.addColorStop(0.9, 'rgba(60,60,64,0.35)');
  gr.addColorStop(0.93, 'rgba(255,210,60,0.75)'); gr.addColorStop(0.98, 'rgba(255,210,60,0.4)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, n, n);
  g.globalCompositeOperation = 'destination-out'; // two faint blade "ghosts"
  for (let k = 0; k < 6; k++) { g.strokeStyle = `rgba(0,0,0,${0.12 + (k % 2) * 0.1})`; g.lineWidth = 3; g.beginPath(); g.arc(n / 2, n / 2, n * (0.2 + k * 0.05), 0, 7); g.stroke(); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return s.track(t);
}

const SPECS = {
  prop: {
    reg: 'SP-104', stripe: 0x1d3557, eye: V(0, 0.9, 0.05), tip: 5.3,
    fuse: [[-4.4, 0.06], [-4.0, 0.16], [-3.0, 0.3], [-2.0, 0.43], [-1.0, 0.55], [0, 0.63], [0.8, 0.66], [1.6, 0.64], [2.3, 0.57], [2.8, 0.5], [3.1, 0.43], [3.24, 0.31], [3.26, 0.02]],
    sweep: [-0.6, 0.085], canopy: [0, 0.42, 0.25, 0.5, 0.52, 1.3],
    wing: { secs: [[0, 1.15, 1.75, 0.15], [4.15, 0.93, 1.2, 0.12], [4.25, 0.92, 1.18, 0.12, 1], [5.3, 0.84, 0.95, 0.11, 1]], y0: -0.38, dihedral: 0.09, camber: 0.02, flap: [0.55, 2.3], ail: [2.4, 4.2], cf: 0.74 },
    stab: { secs: [[0, -3.45, 0.95, 0.1], [1.85, -3.75, 0.58, 0.09]], y0: 0.3, el: 0.66 },
    fin: { secs: [[0, -2.75, 1.5, 0.1], [0.9, -3.3, 1.05, 0.1, 1], [1.4, -3.65, 0.75, 0.09, 1]], base: 0.4, rud: 0.66 },
    gear: [[1.3, 0.62, -0.47, 0.9, 0.25, 'L'], [-1.3, 0.62, -0.47, 0.9, 0.25, 'R'], [0, 2.45, -0.45, 0.95, 0.2, 'N']],
    nose: 3.26,
  },
  jet: {
    reg: 'SP-JT2', stripe: 0xffc23d, eye: V(0, 0.98, 1.6), tip: 4.8,
    fuse: [[-5.4, 0.36], [-5.0, 0.46], [-4.0, 0.56], [-2.5, 0.67], [-1.0, 0.75], [0.5, 0.77], [2.0, 0.67], [3.2, 0.5], [4.2, 0.3], [4.9, 0.12], [5.3, 0.01]],
    sweep: [-1.2, 0.04], canopy: [0, 0.45, 1.6, 0.46, 0.52, 1.9],
    wing: { secs: [[0, 1.4, 3.7, 0.08], [3.9, -1.2, 1.5, 0.065], [3.98, -1.25, 1.47, 0.065, 1], [4.8, -1.8, 1.2, 0.06, 1]], y0: -0.22, dihedral: -0.02, camber: 0.01, flap: [0.85, 2.5], ail: [2.6, 4.1], cf: 0.76 },
    stab: { secs: [[0, -3.85, 1.6, 0.07], [2.3, -4.95, 0.75, 0.06]], y0: 0.12, el: 0.7 },
    fin: { secs: [[0, -2.5, 2.5, 0.08], [1.3, -3.7, 1.5, 0.07, 1], [2.1, -4.55, 0.95, 0.06, 1]], base: 0.5, rud: 0.7 },
    gear: [[1.55, -0.2, -0.38, 0.94, 0.28, 'L'], [-1.55, -0.2, -0.38, 0.94, 0.28, 'R'], [0, 3.3, -0.4, 0.98, 0.22, 'N']],
    nose: 5.3,
  },
};

// Builds one aircraft. Returns the model plus per-frame animation, cockpit view and crash helpers.
export function createAircraft(s, pl) {
  const S = SPECS[pl.id];
  const root = new THREE.Group(); root.rotation.order = 'YXZ';
  const body = new THREE.Group(); root.add(body);
  const paint = stdMat(s, 0xffffff, { preset: 'carPaint', metal: 0.08, rough: 0.3, env: 1.3, vertexColors: true, side: DS });
  const glass = stdMat(s, 0x0c1622, { preset: 'glass', side: DS });
  const dark = stdMat(s, 0x23272d, { metal: 0.6, rough: 0.4, vertexColors: true, side: DS });
  const geos = [];
  const mesh = (g, m, parent = body) => { geos.push(g); const o = new THREE.Mesh(g, m); parent.add(o); return o; };

  // Fuselage: lathe around z, flattened sides, tail swept up. UV wraps the livery.
  const fuse = new THREE.LatheGeometry(S.fuse.map(([z, r]) => new THREE.Vector2(r, z)), 40);
  fuse.rotateX(Math.PI / 2); // lathe axis y -> z (u = 0 at the belly)
  { const p = fuse.attributes.position;
    for (let i = 0; i < p.count; i++) { const z = p.getZ(i); p.setX(i, p.getX(i) * 0.9); if (z < S.sweep[0]) p.setY(i, p.getY(i) + (S.sweep[0] - z) * S.sweep[1]); }
    fuse.computeVertexNormals(); }
  const fuseMat = stdMat(s, 0xffffff, { preset: 'carPaint', metal: 0.08, rough: 0.3, env: 1.3, map: liveryTex(s, { ...pl, ...S }), side: DS });
  const fuseMesh = mesh(fuse, fuseMat);
  const [cx, cy, cz, sx, sy, sz] = S.canopy;
  const canopy = mesh(new THREE.SphereGeometry(1, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), glass);
  canopy.position.set(cx, cy, cz); canopy.scale.set(sx, sy, sz);
  const hoopG = merge([[new THREE.TorusGeometry(1, 0.035, 6, 28, Math.PI), M(0, 0, 0, 0, 0, 0, sx * 1.01, sy * 1.01, 1), 0x2a2f36],
    [new THREE.TorusGeometry(1, 0.03, 6, 28, Math.PI), M(0, 0, sz * 0.55, 0, 0, 0, sx * 0.84, sy * 0.84, 1), 0x2a2f36]]);
  const hoop = mesh(hoopG, dark); hoop.position.set(cx, cy, cz);

  // Extras merged into the body: jet intakes, nozzle and dorsal spine; prop exhaust stubs and cowl lip.
  const extras = [];
  if (pl.id === 'jet') {
    const duct = new THREE.CylinderGeometry(0.3, 0.36, 2.2, 16, 1, true); duct.rotateX(Math.PI / 2);
    for (const x of [-0.72, 0.72]) extras.push([duct, M(x, -0.02, 0.9, 0, x > 0 ? -0.06 : 0.06, 0, 1, 0.85, 1), pl.color]);
    const noz = new THREE.CylinderGeometry(0.38, 0.32, 0.55, 20, 1, true); noz.rotateX(Math.PI / 2);
    extras.push([noz, M(0, 0.17, -5.62), 0x3a3e44]);
    extras.push([new THREE.CylinderGeometry(0.1, 0.16, 3.2, 8), M(0, 0.82, -2.2, Math.PI / 2 - 0.12), pl.color]);
  } else {
    const stub = new THREE.CylinderGeometry(0.05, 0.05, 0.3, 8); stub.rotateX(Math.PI / 2);
    for (const x of [-0.5, 0.5]) extras.push([stub, M(x, -0.25, 2.55, 0.3), 0x55504a]);
    extras.push([new THREE.TorusGeometry(0.32, 0.04, 8, 24), M(0, 0, 3.25), pl.accent]);
  }
  mesh(merge(extras), dark);

  // Wings with flaps and ailerons; detachable as whole groups.
  const W = S.wing, wingGroups = [], flaps = [], ails = [];
  const tipCol = pl.accent;
  const col = (sec) => [sec[0], sec[1], sec[2], sec[3], sec[4] ? tipCol : pl.color];
  const span = (secs, a, b) => { // sections cut to the span range a..b (keeps the colour breaks inside it)
    const at = (x) => { for (let i = 0; i < secs.length - 1; i++) { const p = secs[i], q = secs[i + 1]; if (x <= q[0] + 1e-6) { const t = (x - p[0]) / (q[0] - p[0] || 1); return [x, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t, p[3] + (q[3] - p[3]) * t, t > 0.5 ? q[4] : p[4]]; } } return secs[secs.length - 1]; };
    return [at(a), ...secs.filter((q) => q[0] > a + 1e-6 && q[0] < b - 1e-6), at(b)];
  };
  for (const side of [1, -1]) {
    const g = new THREE.Group(); body.add(g); wingGroups.push(g);
    const secs = W.secs.map(col);
    mesh(loft(secs, { side, y0: W.y0, dihedral: W.dihedral, camber: W.camber, f1: W.cf }).geo, paint, g);
    // trailing-edge strip between and beyond the control surfaces stays part of the fixed wing
    for (const [a, b] of [[0, W.flap[0]], [W.flap[1], W.ail[0]], [W.ail[1], W.secs[W.secs.length - 1][0]]]) {
      mesh(loft(span(W.secs, a, b).map(col), { side, y0: W.y0, dihedral: W.dihedral, camber: W.camber, f0: W.cf, cap: false }).geo, paint, g);
    }
    const fl = hinged(paint, loft(span(W.secs, ...W.flap).map(col), { side, y0: W.y0, dihedral: W.dihedral, camber: W.camber, f0: W.cf, cap: false }));
    const al = hinged(paint, loft(span(W.secs, ...W.ail).map(col), { side, y0: W.y0, dihedral: W.dihedral, camber: W.camber, f0: W.cf, cap: false }));
    g.add(fl, al); geos.push(fl.geometry, al.geometry); flaps.push(fl); ails.push(al);
  }
  // Tail: stabiliser + elevator, fin + rudder.
  const tail = new THREE.Group(); body.add(tail);
  const T = S.stab, F = S.fin;
  const elevs = [];
  for (const side of [1, -1]) {
    const secs = T.secs.map(col);
    mesh(loft(secs, { side, y0: T.y0, f1: T.el }).geo, paint, tail);
    const el = hinged(paint, loft(secs, { side, y0: T.y0, f0: T.el, cap: false })); tail.add(el); geos.push(el.geometry); elevs.push(el);
  }
  const finX = new THREE.Matrix4().makeRotationZ(Math.PI / 2).premultiply(new THREE.Matrix4().makeTranslation(0, F.base, 0));
  const finSecs = F.secs.map(col);
  const fin = loft(finSecs, { f1: F.rud }).geo; fin.applyMatrix4(finX); mesh(fin, paint, tail);
  const rudder = hinged(paint, loft(finSecs, { f0: F.rud, cap: false }), finX); tail.add(rudder); geos.push(rudder.geometry);

  // Gear legs (strut + fairing + tyre), pivoting at the top so they can retract.
  const legs = [];
  for (const [x, z, top, len, r, kind] of S.gear) {
    const leg = new THREE.Group(); leg.position.set(x, top, z); body.add(leg);
    const strut = new THREE.CylinderGeometry(0.045, 0.06, len, 8); strut.translate(0, -len / 2, 0);
    const tyre = new THREE.CylinderGeometry(r, r, r * 0.62, 18); tyre.rotateZ(Math.PI / 2);
    const hub = new THREE.CylinderGeometry(r * 0.5, r * 0.5, r * 0.66, 12); hub.rotateZ(Math.PI / 2);
    const parts = [[strut, null, 0x9aa1a9], [tyre, M(0, -len, 0), 0x16171a], [hub, M(0, -len, 0), 0xc9ced4]];
    if (pl.id === 'prop') parts.push([new THREE.SphereGeometry(1, 14, 10), M(0, -len + r * 0.25, 0.04, 0, 0, 0, r * 0.62, r * 1.05, r * 2.1), pl.color]);
    mesh(merge(parts), paint, leg);
    leg.userData.kind = kind;
    legs.push(leg);
  }

  // Propeller (spinner, blades, blur disc) or jet nozzle glow.
  const prop = new THREE.Group(); prop.position.z = S.nose; body.add(prop);
  let blades = null, disc = null, glow = null;
  if (pl.id === 'prop') {
    const spin = new THREE.LatheGeometry([[0.31, 0], [0.3, 0.12], [0.25, 0.28], [0.17, 0.4], [0.08, 0.5], [0.0, 0.56]].map(([r, z]) => new THREE.Vector2(r, z)), 24);
    spin.rotateX(Math.PI / 2);
    const blade = new THREE.BoxGeometry(0.15, 0.92, 0.035); blade.translate(0, 0.58, 0.12);
    const tipG = new THREE.BoxGeometry(0.152, 0.12, 0.037); tipG.translate(0, 0.98, 0.12);
    blades = mesh(merge([[blade, M(0, 0, 0, 0, 0.35, 0), 0x25272b], [tipG, M(0, 0, 0, 0, 0.35, 0), 0xffc21a],
      [blade, M(0, 0, 0, 0, -0.35, Math.PI), 0x25272b], [tipG, M(0, 0, 0, 0, -0.35, Math.PI), 0xffc21a]]), dark, prop);
    mesh(merge([[spin, null, pl.accent]]), paint, prop);
    disc = mesh(new THREE.CircleGeometry(1.05, 40), new THREE.MeshBasicMaterial({ map: propDiscTex(s), transparent: true, depthWrite: false, side: DS, opacity: 0.6 }), prop);
    disc.position.z = 0.12; disc.renderOrder = 5;
  } else {
    glow = mesh(new THREE.CircleGeometry(0.3, 20), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.2, 0.35), side: DS }), body);
    glow.position.set(0, 0.17, -5.6);
  }

  // Navigation lights (red left, green right, white tail) and a white strobe pair: HDR colours bloom under post.
  const tipY = W.y0 + S.tip * W.dihedral, tipZ = W.secs[W.secs.length - 1][1] - 0.4;
  const bulb = new THREE.SphereGeometry(0.09, 8, 6);
  const finTop = V(0, F.base + F.secs[F.secs.length - 1][0] + 0.05, F.secs[F.secs.length - 1][1] - 0.3);
  const nav = mesh(merge([[bulb, M(S.tip + 0.04, tipY, tipZ), 0xff2020], [bulb, M(-S.tip - 0.04, tipY, tipZ), 0x20ff50], [bulb, M(finTop.x, finTop.y, finTop.z), 0xff3020]]),
    new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(5, 5, 5) }));
  const strobe = mesh(merge([[bulb, M(S.tip + 0.04, tipY, tipZ - 0.2)], [bulb, M(-S.tip - 0.04, tipY, tipZ - 0.2)]]), new THREE.MeshBasicMaterial({ color: new THREE.Color(12, 12, 12) }));
  const tips = [V(S.tip, tipY, tipZ), V(-S.tip, tipY, tipZ)];

  root.traverse((o) => { if (o.isMesh && o !== disc && o !== nav && o !== strobe && o !== glow) o.castShadow = true; });

  // Cockpit (inside view): instrument panel with live gauges, glare shield, side sills; the canopy bow frames the view.
  const cockpit = new THREE.Group(); body.add(cockpit); cockpit.visible = false;
  const gcv = document.createElement('canvas'); gcv.width = 512; gcv.height = 168;
  const gtex = new THREE.CanvasTexture(gcv); gtex.colorSpace = THREE.SRGBColorSpace; s.track(gtex);
  const E = S.eye;
  const panelMat = new THREE.MeshBasicMaterial({ map: gtex, color: new THREE.Color(1.25, 1.25, 1.25) });
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.282), panelMat); geos.push(panel.geometry);
  panel.position.set(0, E.y - 0.36, E.z + 0.8); panel.rotation.set(0.2, Math.PI, 0); cockpit.add(panel);
  const bar = (a, b, rad) => { // thin cylinder from a to b (canopy pillars and bow)
    const d = b.clone().sub(a), g = new THREE.CylinderGeometry(rad, rad, d.length(), 6);
    return [g, new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()), V(1, 1, 1)), 0x15181c];
  };
  const shell = merge([
    [new THREE.BoxGeometry(0.98, 0.05, 0.3), M(0, E.y - 0.2, E.z + 0.88, 0.12), 0x1e2126], // glare shield
    [new THREE.BoxGeometry(0.94, 0.36, 0.04), M(0, E.y - 0.37, E.z + 0.83, 0.2), 0x2a2e34], // panel backing
    bar(V(0.49, E.y - 0.19, E.z + 0.9), V(0.4, E.y + 0.2, E.z + 0.35), 0.008), // canopy pillars
    bar(V(-0.49, E.y - 0.19, E.z + 0.9), V(-0.4, E.y + 0.2, E.z + 0.35), 0.008),
    bar(V(0.4, E.y + 0.2, E.z + 0.35), V(-0.4, E.y + 0.2, E.z + 0.35), 0.012),
    [new THREE.BoxGeometry(0.08, 0.1, 1.5), M(0.53, E.y - 0.3, E.z + 0.1), 0x30343a], // sills
    [new THREE.BoxGeometry(0.08, 0.1, 1.5), M(-0.53, E.y - 0.3, E.z + 0.1), 0x30343a],
    [new THREE.CylinderGeometry(0.035, 0.045, 0.05, 12), M(0.3, E.y - 0.16, E.z + 0.78), 0x24272c], // compass + side vents
    [new THREE.CylinderGeometry(0.04, 0.04, 0.03, 12), M(-0.46, E.y - 0.26, E.z + 0.7, Math.PI / 2), 0x3a3f46],
    [new THREE.CylinderGeometry(0.04, 0.04, 0.03, 12), M(0.46, E.y - 0.26, E.z + 0.7, Math.PI / 2), 0x3a3f46],
  ]);
  const shellMesh = new THREE.Mesh(shell, stdMat(s, 0xffffff, { tex: pbrTex(s, 'metalPanel', { size: 128, repeat: [3, 3] }), rough: 0.8, metal: 0.3, vertexColors: true, side: DS })); geos.push(shell); cockpit.add(shellMesh);

  function drawGauges(d) {
    const g = gcv.getContext('2d'), W2 = 512, H2 = 168;
    g.fillStyle = '#17191d'; g.fillRect(0, 0, W2, H2);
    g.fillStyle = 'rgba(255,255,255,0.04)'; for (let i = 0; i < 6; i++) g.fillRect(0, i * 28, W2, 1);
    const dial = (x, y, r, frac0, label, val, unit, ticks = 10, needle = true) => {
      g.save(); g.translate(x, y);
      g.fillStyle = '#050607'; g.beginPath(); g.arc(0, 0, r + 4, 0, 7); g.fill();
      g.strokeStyle = '#3a3f46'; g.lineWidth = 3; g.stroke();
      g.strokeStyle = '#e8eef5'; g.lineWidth = 2;
      for (let i = 0; i <= ticks * 2; i++) { const a = -Math.PI * 1.25 + (i / (ticks * 2)) * Math.PI * 1.5 * 1.33; const r0 = i % 2 ? r * 0.86 : r * 0.76; g.beginPath(); g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); g.lineTo(Math.cos(a) * r * 0.95, Math.sin(a) * r * 0.95); g.stroke(); }
      g.fillStyle = '#9fb0c2'; g.font = '600 11px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText(label, 0, -r * 0.35);
      g.fillStyle = '#fff'; g.font = 'bold 15px system-ui, sans-serif'; g.fillText(val, 0, r * 0.5); g.font = '600 9px system-ui, sans-serif'; g.fillStyle = '#9fb0c2'; g.fillText(unit, 0, r * 0.75);
      if (needle) { const a = -Math.PI * 1.25 + Math.min(1, Math.max(0, frac0)) * Math.PI * 2; g.rotate(a); g.fillStyle = '#ffffff'; g.fillRect(-2, -2, r * 0.9, 4); g.fillStyle = '#ffb020'; g.beginPath(); g.arc(0, 0, 5, 0, 7); g.fill(); }
      g.restore();
    };
    const R = 54, y = 84;
    dial(66, y, R, d.kmh / 400, 'AIRSPEED', Math.round(d.kmh), 'KM/H');
    // attitude indicator
    g.save(); g.translate(188, y); g.beginPath(); g.arc(0, 0, R, 0, 7); g.clip();
    g.rotate(-d.roll); const py = d.pitch * 90;
    g.fillStyle = '#2f7fd0'; g.fillRect(-R * 2, -R * 2 + py, R * 4, R * 2); g.fillStyle = '#7a5530'; g.fillRect(-R * 2, py, R * 4, R * 2);
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(-R * 2, py); g.lineTo(R * 2, py); g.stroke();
    for (let k = -2; k <= 2; k++) if (k) { g.beginPath(); g.moveTo(-14, py - k * 15); g.lineTo(14, py - k * 15); g.stroke(); }
    g.restore(); g.save(); g.translate(188, y); g.strokeStyle = '#ffb020'; g.lineWidth = 4; g.beginPath(); g.moveTo(-30, 0); g.lineTo(-10, 0); g.lineTo(0, 8); g.lineTo(10, 0); g.lineTo(30, 0); g.stroke();
    g.strokeStyle = '#3a3f46'; g.lineWidth = 6; g.beginPath(); g.arc(0, 0, R + 1, 0, 7); g.stroke(); g.restore();
    dial(310, y, R, (d.alt % 1000) / 1000, 'ALTITUDE', Math.round(d.alt), 'M');
    dial(432, y, R * 0.82, 0.5 + Math.max(-1, Math.min(1, d.vs / 20)) * 0.4, 'CLIMB', d.vs.toFixed(1), 'M/S');
    g.font = 'bold 12px system-ui, sans-serif'; g.textAlign = 'left';
    const lamp = (x, on, t, c) => { g.fillStyle = on ? c : '#2a2d33'; g.fillRect(x, 3, 58, 14); g.fillStyle = on ? '#071012' : '#666'; g.fillText(t, x + 6, 14); }; // top row, clear of the touch buttons
    lamp(130, d.stall, 'STALL', '#ff4d5e'); lamp(194, d.gear, 'GEAR', '#4ade80'); lamp(258, d.flaps, 'FLAPS', '#ffd23f');
    g.fillStyle = '#9fb0c2'; g.fillText(`THR ${Math.round(d.thr * 100)}%`, 12, 161);
    gtex.needsUpdate = true;
  }

  // Crash: wings, tail and prop fly off as separate tumbling parts.
  const detachable = [wingGroups[0], wingGroups[1], tail, prop];
  const home = detachable.map((o) => ({ o, parent: o.parent, p: o.position.clone(), q: o.quaternion.clone() }));
  let propAng = 0, gearT = 1, flapT = 0, strobeT = 0, frame = 0, cockpitOn = false;
  const parts = [];

  return {
    root, tips, eye: E,
    get cockpit() { return cockpitOn; },
    setCockpit(on) { cockpitOn = on; cockpit.visible = on; fuseMesh.visible = canopy.visible = !on; },
    showCockpitParts(on) { cockpit.visible = on || cockpitOn; }, // shader prewarm: cockpit inside the closed canopy
    // p: plane state; c: { pitch, roll, throttle } inputs; returns nothing. Call every frame.
    update(p, c, dt, time) {
      propAng += dt * (p.onGround && c.throttle < 0.05 ? 9 : 25 + c.throttle * 70);
      if (blades) {
        const fast = !(p.onGround && c.throttle < 0.05) && !p.crashed;
        prop.rotation.z = -propAng;
        blades.visible = !fast; disc.visible = fast && !p.crashed;
        disc.material.opacity = 0.45 + c.throttle * 0.35;
        if (p.crashed) prop.rotation.z = -propAng * 0.2;
      }
      if (glow) { const k = 0.4 + c.throttle * 2.2; glow.material.color.setRGB(3 * k, 1.1 * k, 0.3 * k); }
      gearT += ((p.gear ? 1 : 0) - gearT) * Math.min(1, dt * 2.2);
      for (const leg of legs) {
        const a = (1 - gearT) * Math.PI / 2;
        leg.rotation.set(leg.userData.kind === 'N' ? a : 0, 0, leg.userData.kind === 'L' ? -a : leg.userData.kind === 'R' ? a : 0);
        leg.visible = gearT > 0.04;
      }
      flapT += ((p.flaps ? 1 : 0) - flapT) * Math.min(1, dt * 2.5);
      flaps.forEach((f) => f.userData.set(-flapT * 0.55));
      const r = p.crashed ? 0 : c.roll, pi = p.crashed ? 0 : c.pitch;
      ails[0].userData.set(-0.32 * r); ails[1].userData.set(0.32 * r);
      elevs.forEach((e) => e.userData.set(0.35 * pi));
      rudder.userData.set(0.2 * r);
      strobeT += dt; strobe.visible = !p.crashed && strobeT % 1.1 < 0.06;
      nav.visible = !p.crashed;
      if (cockpitOn && (frame++ % 4 === 0)) drawGauges({ kmh: p.speed * 3.6, alt: Math.max(0, p.y), vs: p.vy, pitch: p.pitch, roll: p.roll, thr: c.throttle, gear: !!p.gear, flaps: !!p.flaps, stall: p.stalled && Math.floor(time * 4) % 2 });
    },
    // Detach parts with velocities; v = plane world velocity. Returns the part list (game.js animates them).
    crash(scene, v) {
      root.updateMatrixWorld(true);
      for (const o of detachable) {
        scene.attach(o);
        const out = o.position.clone().sub(root.position).normalize();
        parts.push({ o, v: v.clone().multiplyScalar(0.45).addScaledVector(out, 9 + Math.random() * 6).add(V(0, 8 + Math.random() * 8, 0)), w: V((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9), rest: false, smoke: 0 });
      }
      return parts;
    },
    reset() {
      parts.length = 0;
      for (const h of home) { h.parent.add(h.o); h.o.position.copy(h.p); h.o.quaternion.copy(h.q); }
      gearT = 1; flapT = 0;
    },
    // Static merged copy (one geometry with vertex colours) for parked planes.
    bakeStatic() {
      const list = []; root.updateMatrixWorld(true);
      const inv = root.matrixWorld.clone().invert();
      root.traverse((o) => {
        if (!o.isMesh || o === disc || o === nav || o === strobe || o === glow || !o.visible || cockpit.children.includes(o) || o.parent === cockpit) return;
        const m = o.matrixWorld.clone().premultiply(inv);
        const mat = o.material;
        list.push([o.geometry, m, mat.vertexColors ? undefined : mat === fuseMat ? pl.color : mat.color.getHex()]);
      });
      return merge(list);
    },
    dispose() { geos.forEach((g) => g.dispose()); },
  };
}
