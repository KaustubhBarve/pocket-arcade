// Traffic Rush vehicles: side-profile extrusions with bevels, warped for taper and tumblehome, merged into ONE geometry
// per model (paint, glass, chrome, rubber, lights in one draw call). Per-vertex material data lives in `aSurf`
// (x paint mask that takes the instance colour, y roughness, z metalness, w glow) and is read by vehicleMaterial().
// Wheels are separate instances (see wheelGeo) so they can spin. Car space: +z forward, +y up, x across; origin on the ground under the car centre.

const SURF = {
  paint: [1, 0.3, 0.5, 0], glass: [0, 0.04, 0, 0], chrome: [0, 0.14, 1, 0], rubber: [0, 0.9, 0, 0], plastic: [0, 0.55, 0.1, 0],
  metal: [0, 0.35, 0.75, 0], head: [0, 0.2, 0, 1.1], tail: [0, 0.3, 0, 1], ind: [0, 0.3, 0, 0.8], white: [0, 0.32, 0, 0], matte: [0, 0.75, 0, 0],
};
const COL = {
  paint: 0xffffff, glass: 0x070b10, chrome: 0xd4d8dc, rubber: 0x141414, plastic: 0x16181b, metal: 0x9aa0a8, head: 0xfff1d6,
  tail: 0xff1216, ind: 0xff8a00, white: 0xf2f2ee, matte: 0x26282b, rim: 0xb9bec5, plate: 0xe4e4da,
};

// One material for every vehicle. uGlow scales lamp emission per time of day.
export function vehicleMaterial(THREE) {
  const uGlow = { value: 1 };
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.9 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = uGlow;
    sh.vertexShader = 'attribute vec4 aSurf;\nvarying vec4 vSurf;\n' + sh.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
      vSurf = aSurf;
      #ifdef USE_INSTANCING_COLOR
        vColor.rgb = color.rgb * mix(vec3(1.0), instanceColor.rgb, aSurf.x);
      #endif`);
    sh.fragmentShader = 'uniform float uGlow;\nvarying vec4 vSurf;\n' + sh.fragmentShader
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurf.y;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.z;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = diffuseColor.rgb * vSurf.w * uGlow;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= vSurf.x;');
  };
  m.customProgramCacheKey = () => 'traffic-vehicle';
  m.userData.uGlow = uGlow;
  return m;
}

// Smooth normals across faces that meet at less than `deg` degrees; hard edges elsewhere.
export function creaseNormals(pos, deg = 38) {
  const nt = pos.length / 9, fn = new Float32Array(nt * 3), fu = new Float32Array(nt * 3), cos = Math.cos((deg * Math.PI) / 180);
  const buckets = new Map(), key = (i) => `${Math.round(pos[i] * 500)},${Math.round(pos[i + 1] * 500)},${Math.round(pos[i + 2] * 500)}`;
  for (let t = 0; t < nt; t++) {
    const o = t * 9;
    const ax = pos[o + 3] - pos[o], ay = pos[o + 4] - pos[o + 1], az = pos[o + 5] - pos[o + 2];
    const bx = pos[o + 6] - pos[o], by = pos[o + 7] - pos[o + 1], bz = pos[o + 8] - pos[o + 2];
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, l = Math.hypot(nx, ny, nz) || 1;
    fn[t * 3] = nx; fn[t * 3 + 1] = ny; fn[t * 3 + 2] = nz; fu[t * 3] = nx / l; fu[t * 3 + 1] = ny / l; fu[t * 3 + 2] = nz / l;
    for (let k = 0; k < 3; k++) { const kk = key(o + k * 3); let b = buckets.get(kk); if (!b) buckets.set(kk, (b = [])); b.push(t); }
  }
  const out = new Float32Array(pos.length);
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const b = buckets.get(key(t * 9 + k * 3));
    let x = 0, y = 0, z = 0;
    for (const u of b) if (fu[u * 3] * fu[t * 3] + fu[u * 3 + 1] * fu[t * 3 + 1] + fu[u * 3 + 2] * fu[t * 3 + 2] > cos) { x += fn[u * 3]; y += fn[u * 3 + 1]; z += fn[u * 3 + 2]; }
    const l = Math.hypot(x, y, z) || 1, j = t * 9 + k * 3;
    out[j] = x / l; out[j + 1] = y / l; out[j + 2] = z / l;
  }
  return out;
}

export function buildVehicles(THREE) {
  const tmpC = new THREE.Color();

  // Accumulates parts into one geometry.
  function model() {
    const P = [];
    const api = {
      warp: null,
      add(geo, kind, { color, smooth = true, warp = true } = {}) {
        const g = geo.index ? geo.toNonIndexed() : geo;
        const pos = Float32Array.from(g.attributes.position.array);
        if (warp && api.warp) for (let i = 0; i < pos.length; i += 3) pos[i] *= api.warp(pos[i + 1], pos[i + 2]);
        const nrm = smooth ? creaseNormals(pos) : Float32Array.from(g.attributes.normal.array);
        P.push({ pos, nrm, col: tmpC.set(color ?? COL[kind]).toArray(), surf: SURF[kind] || SURF.plastic });
      },
      box(kind, cx, cy, cz, sx, sy, sz, o) { api.add(new THREE.BoxGeometry(sx, sy, sz).translate(cx, cy, cz), kind, o); },
      geometry() {
        const n = P.reduce((a, p) => a + p.pos.length / 3, 0);
        const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), col = new Float32Array(n * 3), surf = new Float32Array(n * 4);
        let v = 0;
        for (const p of P) {
          pos.set(p.pos, v * 3); nrm.set(p.nrm, v * 3);
          for (let i = 0; i < p.pos.length / 3; i++) { col.set(p.col, (v + i) * 3); surf.set(p.surf, (v + i) * 4); }
          v += p.pos.length / 3;
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        g.setAttribute('aSurf', new THREE.BufferAttribute(surf, 4));
        g.computeBoundingSphere(); g.computeBoundingBox();
        return g;
      },
    };
    return api;
  }

  // Side profile (u = along the car, v = up) extruded across the car, centred, with rounded bevels.
  function extrude(shape, width, bevel = 0.06, segs = 3) {
    const depth = Math.max(0.01, width - bevel * 2);
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: segs, curveSegments: 10 });
    g.rotateY(-Math.PI / 2); // shape x -> car z, extrude z -> car -x
    g.translate(depth / 2, 0, 0);
    return g;
  }
  // Path helper: entries [u, v] (line), ['q', cu, cv, u, v] (quadratic), ['arch', cu, base, r] (wheel arch notch).
  function shapeOf(pts) {
    const s = new THREE.Shape();
    pts.forEach((p, i) => {
      if (i === 0) return s.moveTo(p[0], p[1]);
      if (p[0] === 'q') return s.quadraticCurveTo(p[1], p[2], p[3], p[4]);
      if (p[0] === 'arch') { s.lineTo(p[1] - p[3], p[2]); return s.absarc(p[1], p[2], p[3], Math.PI, 0, true); }
      s.lineTo(p[0], p[1]);
    });
    return s;
  }
  // Clip a polygon (array of Vector2) to the half-plane f(p) >= 0, f linear.
  function clip(poly, f) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], fa = f(a), fb = f(b);
      if (fa >= 0) out.push(a);
      if ((fa >= 0) !== (fb >= 0)) out.push(a.clone().lerp(b, fa / (fa - fb)));
    }
    return out;
  }

  // Wheel: lathe tyre with rounded shoulders + recessed alloy rim (5 spokes) + dark hub. Axis along x, centred.
  function wheelInto(m, r, w, x, z, side = 1) {
    const t = new THREE.LatheGeometry([[r * 0.72, -w / 2], [r * 0.9, -w / 2], [r * 0.98, -w / 2 + w * 0.15], [r, 0], [r * 0.98, w / 2 - w * 0.15], [r * 0.9, w / 2], [r * 0.72, w / 2]].map(([a, b]) => new THREE.Vector2(a, b)), 18);
    t.rotateZ(Math.PI / 2).translate(x, r, z);
    m.add(t, 'rubber', { smooth: false, warp: false });
    const rim = new THREE.CylinderGeometry(r * 0.72, r * 0.72, w * 0.8, 16, 1);
    rim.rotateZ(Math.PI / 2).translate(x - side * w * 0.04, r, z);
    m.add(rim, 'metal', { color: 0x30343a, smooth: false, warp: false });
    for (let k = 0; k < 5; k++) {
      const sp = new THREE.BoxGeometry(0.03, r * 1.3, r * 0.16);
      sp.rotateX((k / 5) * Math.PI).translate(x + side * w * 0.37, r, z);
      m.add(sp, 'metal', { color: COL.rim, smooth: false, warp: false });
    }
    const hub = new THREE.CylinderGeometry(r * 0.16, r * 0.2, 0.05, 10);
    hub.rotateZ(Math.PI / 2).translate(x + side * w * 0.39, r, z);
    m.add(hub, 'chrome', { smooth: false, warp: false });
  }

  // Generic car (coupe, sedan, hatch, SUV, muscle, hyper) from a handful of profile numbers.
  function car(o) {
    const { L, W, wr, wf, wrr, clr = wr - 0.02, noseV, beltF, beltV, beltR, deckV, roofF, roofR, roofV, glassW = 0.9, tumble = 0.16, taper = 0.16 } = o;
    const hl = L / 2, m = model();
    m.warp = (y, z) => 1 - taper * Math.pow(Math.min(1, Math.abs(z) / hl), 4) - tumble * Math.min(1, Math.max(0, (y - beltV) / (roofV - beltV))) - 0.05 * Math.min(1, Math.max(0, (clr + 0.18 - y) / 0.18));
    const ar = wr + 0.07;
    const body = [
      [-hl + 0.15, clr], ['arch', wrr, clr, ar], ['arch', wf, clr, ar], [hl - 0.18, clr],
      ['q', hl, clr, hl, clr + 0.18], [hl - 0.02, noseV - 0.08], ['q', hl - 0.04, noseV, hl - 0.34, noseV + 0.02],
      ['q', (hl + beltF) / 2, o.hoodV ?? (noseV + beltV) / 2 + 0.04, beltF, beltV], [beltR, beltV + 0.02],
      ['q', (beltR - hl) / 2 + 0.1, deckV + 0.01, -hl + 0.22, deckV], ['q', -hl, deckV, -hl, deckV - 0.16],
      [-hl + 0.02, clr + 0.16], ['q', -hl + 0.03, clr, -hl + 0.15, clr],
    ];
    m.add(extrude(shapeOf(body), W, 0.09, 4), 'paint');
    // greenhouse: dark glass with a painted roof skin and B pillar
    const cab = shapeOf([[beltF + 0.1, beltV - 0.05], ['q', beltF - 0.1, beltV + 0.1, roofF, roofV - 0.03], ['q', (roofF + roofR) / 2, roofV + 0.06, roofR, roofV - 0.03], ['q', beltR - 0.12, (roofV + beltV) / 2, beltR - 0.08, beltV - 0.04]]);
    const gw = W * glassW;
    m.add(extrude(cab, gw, 0.05, 3), 'glass');
    const poly = cab.getPoints(10);
    const roofP = clip(poly, (p) => p.y - (roofV - 0.09)).map((p) => new THREE.Vector2(p.x, p.y + 0.014));
    if (roofP.length > 2) m.add(extrude(new THREE.Shape(roofP), gw + 0.03, 0.03, 2), 'paint');
    const bp = (roofF + roofR) / 2 + (o.bPil ?? 0);
    const pil = clip(clip(poly, (p) => p.x - (bp - 0.07)), (p) => bp + 0.07 - p.x);
    if (pil.length > 2) m.add(extrude(new THREE.Shape(pil), gw + 0.02, 0.01, 1), 'paint');
    // underbody, lights, grille, plates, mirrors
    m.box('matte', 0, clr + 0.08, 0, W - 0.45, 0.22, L - 0.9);
    const hx = W / 2 - 0.3, nz = hl + 0.02;
    for (const sx of [-1, 1]) {
      m.box('head', sx * hx, noseV - 0.07, nz, 0.46, 0.1, 0.18);
      m.box('ind', sx * (hx + 0.12), noseV - 0.15, nz - 0.02, 0.18, 0.05, 0.14);
      m.box('tail', sx * (W / 2 - 0.32), deckV - 0.12, -hl - 0.03, 0.52, 0.15, 0.14);
      m.box('paint', sx * (W / 2 - 0.02), beltV + 0.06, beltF - 0.05, 0.16, 0.09, 0.16); // mirror
    }
    if (o.lightBar) m.box('tail', 0, deckV - 0.12, -hl - 0.03, W * 0.5, 0.045, 0.12);
    m.box('plastic', 0, noseV - 0.22, hl + 0.02, W * 0.5, 0.16, 0.12);
    m.box('plastic', 0, clr + 0.1, hl - 0.02, W - 0.3, 0.14, 0.2);
    m.box('plastic', 0, clr + 0.1, -hl + 0.02, W - 0.3, 0.16, 0.2);
    m.box('white', 0, clr + 0.32, -hl - 0.07, 0.5, 0.12, 0.04, { color: COL.plate });
    const wx = W / 2 - 0.15, ww = o.ww ?? 0.24;
    if (o.extra) o.extra(m);
    return { geo: m.geometry(), wheel: { r: wr, w: ww, x: wx, z: [wf, wrr] } };
  }

  // Boxy vehicles: van, truck, bus.
  function boxy(o) {
    const { L, W, wr, axles, clr = wr + 0.05, H } = o, hl = L / 2, m = model();
    m.warp = (y, z) => 1 - 0.04 * Math.pow(Math.min(1, Math.abs(z) / hl), 6) - 0.04 * Math.min(1, Math.max(0, (y - H * 0.6) / (H * 0.4)));
    o.build(m, hl);
    return { geo: m.geometry(), wheel: { r: wr, w: 0.3, x: W / 2 - 0.2, z: axles } };
  }

  const M = {};
  // Player: Coupe (sleek two door)
  M.coupe = car({ L: 4.3, W: 1.9, wr: 0.34, wf: 1.36, wrr: -1.34, noseV: 0.72, beltF: 0.55, beltV: 0.9, beltR: -1.25, deckV: 0.92, roofF: -0.25, roofR: -0.95, roofV: 1.3, lightBar: true, taper: 0.2,
    extra: (m) => { m.box('paint', 0, 0.98, -2.0, 1.4, 0.04, 0.22); for (const sx of [-0.35, 0.35]) m.add(new THREE.CylinderGeometry(0.05, 0.05, 0.16, 10).rotateX(Math.PI / 2).translate(sx, 0.32, -2.15), 'chrome', { warp: false }); } });
  // Player: Muscle (long hood, fastback, twin stripes)
  M.muscle = car({ L: 4.7, W: 2.0, wr: 0.36, wf: 1.5, wrr: -1.42, noseV: 0.82, hoodV: 0.94, beltF: 0.35, beltV: 0.95, beltR: -1.35, deckV: 0.96, roofF: -0.4, roofR: -1.05, roofV: 1.33, ww: 0.3, taper: 0.1, tumble: 0.12,
    extra: (m) => {
      const s = shapeOf([[-2.35, 0.6], [2.35, 0.6], [2.33, 0.75], ['q', 2.31, 0.83, 2.0, 0.85], ['q', 1.2, 0.96, 0.35, 0.97], [-1.35, 0.99], ['q', -1.9, 0.99, -2.15, 0.98], [-2.35, 0.8]]);
      for (const sx of [-0.22, 0.22]) { const g = extrude(s, 0.2, 0.005, 1); g.translate(sx, 0.012, 0); m.add(g, 'white'); }
      m.box('plastic', 0, 1.0, -2.24, 1.7, 0.05, 0.16); // ducktail lip
      m.box('plastic', 0, 0.98, 1.0, 0.6, 0.06, 0.8); // hood scoop
      for (const sx of [-0.55, 0.55]) m.add(new THREE.CylinderGeometry(0.06, 0.06, 0.2, 10).rotateX(Math.PI / 2).translate(sx, 0.3, -2.36), 'chrome', { warp: false });
    } });
  // Player: Hyper (very low wedge, big wing, side intakes)
  M.hyper = car({ L: 4.5, W: 2.0, wr: 0.35, wf: 1.42, wrr: -1.38, noseV: 0.6, hoodV: 0.72, beltF: 0.45, beltV: 0.84, beltR: -0.95, deckV: 0.9, roofF: -0.2, roofR: -0.85, roofV: 1.15, ww: 0.3, taper: 0.24, tumble: 0.24, glassW: 0.8, lightBar: true,
    extra: (m) => {
      m.box('plastic', 0, 1.28, -1.95, 1.9, 0.05, 0.42); // wing
      for (const sx of [-0.7, 0.7]) m.box('plastic', sx, 1.07, -1.9, 0.05, 0.42, 0.3);
      for (const sx of [-1, 1]) m.box('plastic', sx * 0.9, 0.6, -0.55, 0.06, 0.26, 0.7, { warp: false }); // side intakes
      m.box('plastic', 0, 0.3, -2.2, 1.5, 0.12, 0.2); // diffuser
      for (const sx of [-0.18, 0.18]) m.add(new THREE.CylinderGeometry(0.07, 0.07, 0.16, 10).rotateX(Math.PI / 2).translate(sx, 0.4, -2.26), 'chrome', { warp: false });
    } });
  // Traffic: sedan, hatch, SUV
  M.car = car({ L: 4.3, W: 1.85, wr: 0.33, wf: 1.32, wrr: -1.3, noseV: 0.78, beltF: 0.75, beltV: 0.96, beltR: -1.3, deckV: 0.98, roofF: 0.0, roofR: -0.98, roofV: 1.42, taper: 0.14 });
  M.hatch = car({ L: 3.9, W: 1.8, wr: 0.32, wf: 1.25, wrr: -1.2, noseV: 0.78, beltF: 0.7, beltV: 0.97, beltR: -1.78, deckV: 0.98, roofF: -0.05, roofR: -1.65, roofV: 1.45, taper: 0.12, bPil: -0.15 });
  M.suv = car({ L: 4.6, W: 1.95, wr: 0.38, wf: 1.45, wrr: -1.4, clr: 0.42, noseV: 0.98, beltF: 0.95, beltV: 1.15, beltR: -2.05, deckV: 1.16, roofF: 0.25, roofR: -2.0, roofV: 1.75, taper: 0.1, tumble: 0.1, bPil: 0.1,
    extra: (m) => { for (const sx of [-0.62, 0.62]) m.box('plastic', sx, 1.8, -0.85, 0.05, 0.05, 1.9); } });
  // Traffic: delivery van (panel sides, glazed cab)
  M.van = boxy({ L: 5.2, W: 2.0, wr: 0.36, axles: [1.75, -1.7], H: 2.25, build(m, hl) {
    const s = shapeOf([[-hl + 0.1, 0.34], ['arch', -1.7, 0.34, 0.44], ['arch', 1.75, 0.34, 0.44], [hl - 0.12, 0.34], ['q', hl, 0.34, hl, 0.52], [hl, 0.86], ['q', hl - 0.05, 1.02, hl - 0.4, 1.08], [1.55, 2.08], ['q', 1.3, 2.25, 0.9, 2.25], [-hl + 0.12, 2.25], ['q', -hl, 2.25, -hl, 2.1], [-hl, 0.48], ['q', -hl, 0.34, -hl + 0.1, 0.34]]);
    m.add(extrude(s, 2.0, 0.08, 3), 'paint');
    const ws = shapeOf([[hl - 0.4, 1.12], [1.57, 2.04], [0.55, 2.04], [0.55, 1.15]]);
    m.add(extrude(ws, 2.03, 0.02, 1), 'glass');
    m.box('glass', 0, 1.62, -hl - 0.07, 1.5, 0.6, 0.06);
    m.box('plastic', 0, 1.6, -hl - 0.07, 0.06, 0.6, 0.08);
    m.box('matte', 0, 0.3, 0, 1.55, 0.25, 4.4);
    for (const sx of [-1, 1]) {
      m.box('head', sx * 0.72, 0.88, hl + 0.05, 0.4, 0.14, 0.1); m.box('tail', sx * 0.9, 1.0, -hl - 0.08, 0.16, 0.42, 0.08);
      m.box('plastic', sx * 1.08, 1.45, 1.35, 0.16, 0.24, 0.1);
    }
    m.box('plastic', 0, 0.62, hl + 0.05, 1.3, 0.22, 0.08); m.box('plastic', 0, 0.42, hl + 0.04, 1.95, 0.18, 0.18); m.box('plastic', 0, 0.42, -hl - 0.05, 1.95, 0.18, 0.12);
    m.box('plastic', 1.01, 1.2, -0.6, 0.02, 0.04, 2.5); m.box('plastic', -1.01, 1.2, -0.6, 0.02, 0.04, 2.5);
  } });
  // Traffic: cab-over truck with a box trailer (cab takes the paint colour, trailer is aluminium with a paint stripe)
  M.truck = boxy({ L: 9, W: 2.4, wr: 0.48, axles: [3.65, -2.75, -3.75], H: 3.6, build(m, hl) {
    const cab = shapeOf([[2.3, 0.6], [hl - 0.15, 0.6], ['q', hl, 0.6, hl, 0.8], [hl, 2.6], ['q', hl - 0.05, 3.1, hl - 0.5, 3.1], [2.5, 3.1], ['q', 2.3, 3.1, 2.3, 2.9]]);
    m.add(extrude(cab, 2.4, 0.1, 3), 'paint');
    m.box('glass', 0, 2.25, hl + 0.09, 2.0, 0.9, 0.06);
    for (const sx of [-1, 1]) { m.box('glass', sx * 1.205, 2.3, 3.75, 0.04, 0.7, 0.9); m.box('head', sx * 0.85, 0.95, hl + 0.1, 0.4, 0.2, 0.06); m.box('plastic', sx * 1.32, 2.2, 4.1, 0.1, 0.5, 0.08); }
    m.box('plastic', 0, 1.35, hl + 0.1, 1.4, 0.55, 0.05); m.box('plastic', 0, 0.7, hl + 0.1, 2.3, 0.25, 0.1);
    const tr = shapeOf([[-hl, 1.05], [2.05, 1.05], [2.05, 3.75], [-hl, 3.75]]);
    m.add(extrude(tr, 2.45, 0.05, 2), 'metal', { color: 0xdfe3e6 });
    m.box('paint', 0, 1.5, -1.3, 2.5, 0.35, 6.4);
    for (let z = -4.2; z < 2; z += 0.8) for (const sx of [-1, 1]) m.box('metal', sx * 1.235, 2.4, z, 0.02, 2.6, 0.05, { color: 0xb8bcc0 });
    m.box('matte', 0, 0.8, -1, 1.6, 0.35, 8.0);
    for (const sx of [-1, 1]) { m.box('matte', sx * 1.0, 1.0, -3.25, 0.42, 0.1, 2.3); m.box('matte', sx * 1.0, 0.7, -4.42, 0.4, 0.55, 0.03); m.box('matte', sx * 1.0, 1.0, 3.65, 0.42, 0.1, 1.2); } // fenders, mud flaps
    for (const sx of [-1, 1]) { m.box('tail', sx * 0.95, 1.2, -hl - 0.03, 0.3, 0.15, 0.06); m.box('matte', sx * 1.0, 0.9, -1.0, 0.12, 0.4, 2.6); }
    m.box('plastic', 0, 0.75, -hl + 0.05, 2.3, 0.12, 0.1);
  } });
  // Traffic: city bus (window band, pillars, lit destination board)
  M.bus = boxy({ L: 11, W: 2.5, wr: 0.5, axles: [3.7, -3.0], H: 3.1, build(m, hl) {
    const s = shapeOf([[-hl + 0.15, 0.4], ['arch', -3.0, 0.4, 0.6], ['arch', 3.7, 0.4, 0.6], [hl - 0.15, 0.4], ['q', hl, 0.4, hl, 0.6], [hl, 2.7], ['q', hl - 0.05, 3.1, hl - 0.4, 3.1], [-hl + 0.3, 3.1], ['q', -hl, 3.1, -hl, 2.8], [-hl, 0.6], ['q', -hl, 0.4, -hl + 0.15, 0.4]]);
    m.add(extrude(s, 2.5, 0.12, 3), 'paint');
    m.box('glass', 0, 1.95, -0.2, 2.53, 1.0, 9.6);
    for (let z = -4.6; z <= 4.3; z += 1.3) m.box('paint', 0, 1.95, z, 2.56, 1.02, 0.12);
    m.box('glass', 0, 1.75, hl + 0.1, 2.2, 1.7, 0.06); m.box('glass', 0, 2.1, -hl - 0.1, 1.8, 0.8, 0.06);
    m.box('ind', 0, 2.83, hl + 0.11, 1.6, 0.28, 0.04, { color: 0xffa020 });
    m.box('white', 0, 3.12, 0, 2.2, 0.08, 9.8, { color: 0xe8eaec });
    for (const sx of [-1, 1]) { m.box('head', sx * 0.9, 0.75, hl + 0.11, 0.38, 0.18, 0.06); m.box('tail', sx * 1.05, 0.95, -hl - 0.11, 0.18, 0.45, 0.06); }
    m.box('plastic', 0, 0.55, hl + 0.11, 2.45, 0.25, 0.1); m.box('plastic', 0, 0.55, -hl - 0.11, 2.45, 0.25, 0.1);
    m.box('matte', 0, 0.5, 0, 1.9, 0.3, 9.6);
  } });

  // Lone wheel for the player car (spins): same build as the merged ones, centred on its axle.
  // Lone wheel centred on its axle (r 0.35, w 0.3): every vehicle's wheels are instances of it, scaled per model, so they spin.
  const wheelGeo = () => { const m = model(); wheelInto(m, 0.35, 0.3, 0, 0, 1); return m.geometry().translate(0, -0.35, 0); };
  // Loose crash debris: a body panel (takes the instance paint colour) and a bumper.
  // boxes: [kind, cx, cy, cz, sx, sy, sz, rotX, rotZ]
  const partGeo = (boxes) => { const m = model(); for (const [k, cx, cy, cz, sx, sy, sz, rx = 0, rz = 0] of boxes) m.add(new THREE.BoxGeometry(sx, sy, sz).rotateX(rx).rotateZ(rz).translate(cx, cy, cz), k, { warp: false }); return m.geometry(); };
  return { M, wheelGeo, partGeo };
}
