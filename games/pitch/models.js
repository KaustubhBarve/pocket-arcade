// Pitch Clash meshes built in code: a small geometry merger, skinned athletes (one draw call each) and the ball.
import { THREE } from '../../lib/scene3d.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _c = new THREE.Color();

// Collects transformed primitives into one non-indexed BufferGeometry with colour, uv (remapped into an atlas rect),
// optional skin bone (rigid) and any extra per-part float attributes.
export function geoBuilder({ white = [0.5, 0.5, 0.5, 0.5], skin = false, extra = [] } = {}) {
  const A = { position: [], normal: [], uv: [], color: [], skinIndex: [], skinWeight: [] };
  for (const k of extra) A[k] = [];
  return {
    add(geo, { at = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1], color = 0xffffff, bone = 0, rect = white, attrs = {} } = {}) {
      const g = geo.index ? geo.toNonIndexed() : geo.clone();
      geo.dispose();
      _m.compose(V(...at), _q.setFromEuler(_e.set(rot[0], rot[1], rot[2])), V(...scale));
      g.applyMatrix4(_m);
      const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        A.position.push(x, y, z); A.normal.push(n.getX(i), n.getY(i), n.getZ(i));
        const u = uv ? uv.getX(i) : 0.5, v = uv ? uv.getY(i) : 0.5;
        A.uv.push(rect[0] + u * (rect[2] - rect[0]), rect[1] + v * (rect[3] - rect[1]));
        _c.set(typeof color === 'function' ? color(x, y, z) : color);
        A.color.push(_c.r, _c.g, _c.b);
        if (skin) { A.skinIndex.push(bone, 0, 0, 0); A.skinWeight.push(1, 0, 0, 0); }
        for (const k of extra) A[k].push(...[].concat(typeof attrs[k] === 'function' ? attrs[k](x, y, z) : attrs[k] ?? 0));
      }
      g.dispose();
      return this;
    },
    build() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(A.position, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(A.normal, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(A.uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(A.color, 3));
      if (skin) { g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(A.skinIndex, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(A.skinWeight, 4)); }
      const n = A.position.length / 3;
      for (const k of extra) g.setAttribute(k, new THREE.Float32BufferAttribute(A[k], A[k].length / n));
      g.computeBoundingSphere();
      return g;
    },
  };
}

// ---------- Kits ----------
export const KITS = [
  { name: 'BLU', shirt: 0x1f5fe0, trim: 0xffffff, shorts: 0xf4f6fb, socks: 0xf4f6fb, band: 0x1f5fe0, num: '#ffffff', gk: 0xf2c418, gkTrim: 0x14161c, gkShorts: 0x14161c, gkNum: '#14161c', glove: 0xf4f6fb, palm: 0x14161c, numbers: [1, 9, 7], css: '#4d8dff' },
  { name: 'RED', shirt: 0xd42029, trim: 0x16080a, shorts: 0x16181f, socks: 0x16181f, band: 0xd42029, num: '#ffffff', gk: 0x1fc463, gkTrim: 0x0b2a18, gkShorts: 0x0b2a18, gkNum: '#ffffff', glove: 0x1fd0ff, palm: 0xf4f6fb, numbers: [1, 10, 4], css: '#ff5560' },
];
const hexCss = (c) => '#' + c.toString(16).padStart(6, '0');

// 1024 x 256 atlas per team: three shirt wraps (u = around the torso, front at u = 0, back number at u = 0.5) + a white cell.
const WHITE = [0.8, 0.3, 0.95, 0.7];
const CELL = (i) => [i / 4 + 0.002, 0.004, (i + 1) / 4 - 0.002, 0.996];
function kitAtlas(s, team) {
  const k = KITS[team], cv = document.createElement('canvas');
  cv.width = 1024; cv.height = 256;
  const g = cv.getContext('2d');
  let seed = 11 + team * 7; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 3; i++) {
    const gk = i === 0, x0 = i * 256, base = gk ? k.gk : k.shirt, trim = gk ? k.gkTrim : k.trim;
    g.save(); g.beginPath(); g.rect(x0, 0, 256, 256); g.clip(); g.translate(x0, 0);
    g.fillStyle = hexCss(base); g.fillRect(0, 0, 256, 256);
    if (gk) { // keeper: bold diagonal sash bands
      g.fillStyle = hexCss(trim); g.globalAlpha = 0.85;
      for (let d = -256; d < 512; d += 64) { g.beginPath(); g.moveTo(d, 256); g.lineTo(d + 22, 256); g.lineTo(d + 22 + 140, 0); g.lineTo(d + 140, 0); g.fill(); }
      g.globalAlpha = 1;
    } else if (team === 0) { // side panels with twin stripes
      g.fillStyle = '#ffffff'; for (const u of [0.25, 0.75]) { g.fillRect(u * 256 - 10, 30, 5, 226); g.fillRect(u * 256 + 5, 30, 5, 226); }
      const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(0,0,0,0.18)'); g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    } else { // dark chest hoop with a thin white pinline
      g.fillStyle = hexCss(trim); g.fillRect(0, 92, 256, 40); g.fillStyle = '#ffffff'; g.fillRect(0, 88, 256, 3); g.fillRect(0, 133, 256, 3);
    }
    g.fillStyle = hexCss(trim); g.fillRect(0, 0, 256, 10); // collar edge
    for (let n = 0; n < 2500; n++) { g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},0.05)`; g.fillRect(r() * 256, r() * 256, 2, 1); } // knit
    const num = String(k.numbers[i]), col = gk ? k.gkNum : k.num;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.font = '900 118px system-ui, Arial, sans-serif'; g.lineWidth = 8; g.strokeStyle = col === '#ffffff' ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.5)';
    g.strokeText(num, 128, 118); g.fillStyle = col; g.fillText(num, 128, 118);
    g.font = '900 34px system-ui, Arial, sans-serif'; g.fillText(num, 236, 70); // small chest number (wearer's right)
    g.beginPath(); g.arc(22, 66, 13, 0, 7); g.fillStyle = col; g.fill(); g.beginPath(); g.arc(22, 66, 8, 0, 7); g.fillStyle = hexCss(base); g.fill(); // crest
    g.restore();
  }
  g.fillStyle = '#fff'; g.fillRect(768, 0, 256, 256);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return s.track(t);
}

// ---------- Athletes ----------
// Bone bind positions (model space: y up, forward +z, the athlete's left is +x).
const BONES = [
  ['hips', -1, 0, 0.98, 0], ['spine', 0, 0, 1.06, 0], ['head', 1, 0, 1.54, 0],
  ['uArmL', 1, 0.25, 1.43, 0], ['fArmL', 3, 0.27, 1.15, 0], ['uArmR', 1, -0.25, 1.43, 0], ['fArmR', 5, -0.27, 1.15, 0],
  ['thighL', 0, 0.1, 0.93, 0], ['shinL', 7, 0.1, 0.52, 0], ['thighR', 0, -0.1, 0.93, 0], ['shinR', 9, -0.1, 0.52, 0],
];
const BI = Object.fromEntries(BONES.map((b, i) => [b[0], i]));
export const SKINS = [0xf1c8a0, 0xdba278, 0xb97a4b, 0x8a5533, 0x5e3a22, 0xf6d6bd];
const HAIRS = [0x1a110b, 0x2d1b10, 0x6b4423, 0xd9b26a, 0x0e0e0e, 0x8c3d1a];
const STYLES = ['crop', 'afro', 'buzz', 'mohawk', 'bun', 'long', 'crop', 'bald'];
const BOOTS = [[0x15171c, 0xff3d7f], [0xf4f6fb, 0x23c8ff], [0x15171c, 0xc6ff3d], [0xff8a00, 0x15171c], [0x23c8ff, 0xf4f6fb], [0x15171c, 0xffd23d]];

export function athleteMaterial(s, stdMat, team) {
  return stdMat(s, 0xffffff, { tex: { map: kitAtlas(s, team) }, vertexColors: true, rough: 0.62, rim: 0x6f8fd8, rimPower: 2.6, env: 0.8 });
}

// One skinned mesh per athlete. look: { team, role, skin, hair, style, boot }.
export function buildAthlete(s, mat, { team, slot, skin, hair, style, boot }) {
  const k = KITS[team], gk = slot === 0;
  const shirt = gk ? k.gk : k.shirt, trim = gk ? k.gkTrim : k.trim, shorts = gk ? k.gkShorts : k.shorts, socks = gk ? k.gk : k.socks;
  const B = geoBuilder({ white: WHITE, skin: true });
  const cyl = (rt, rb, h, seg = 10, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
  const sph = (r, w = 10, h = 8) => new THREE.SphereGeometry(r, w, h);
  // torso + yoke + neck + collar (spine)
  B.add(new THREE.CylinderGeometry(0.235, 0.185, 0.5, 16, 3, true), { at: [0, 1.24, 0], scale: [1, 1, 0.64], bone: BI.spine, rect: CELL(slot) });
  B.add(sph(1, 16, 8), { at: [0, 1.48, 0], scale: [0.235, 0.075, 0.15], color: shirt, bone: BI.spine });
  B.add(cyl(0.062, 0.072, 0.16, 10), { at: [0, 1.54, 0.005], color: skin, bone: BI.spine });
  B.add(new THREE.TorusGeometry(0.075, 0.02, 6, 14), { at: [0, 1.5, 0.005], rot: [Math.PI / 2, 0, 0], color: trim, bone: BI.spine });
  // hips: shorts + waistband
  B.add(cyl(0.205, 0.215, 0.24, 14), { at: [0, 0.93, 0], scale: [1, 1, 0.74], color: shorts, bone: BI.hips });
  B.add(cyl(0.21, 0.21, 0.035, 14, true), { at: [0, 1.04, 0], scale: [1, 1, 0.74], color: gk ? trim : k.shirt === shorts ? 0xffffff : trim, bone: BI.hips });
  // head
  const H = BI.head;
  B.add(sph(0.125, 16, 12), { at: [0, 1.68, 0.005], scale: [0.94, 1.1, 1.02], color: skin, bone: H });
  B.add(sph(0.06, 8, 6), { at: [0, 1.6, 0.07], scale: [1.2, 0.75, 1], color: skin, bone: H }); // jaw
  B.add(new THREE.BoxGeometry(0.045, 0.01, 0.01), { at: [0, 1.625, 0.122], color: 0x6e3328, bone: H }); // mouth
  B.add(new THREE.ConeGeometry(0.022, 0.05, 6), { at: [0, 1.665, 0.128], rot: [Math.PI / 2, 0, 0], color: skin, bone: H });
  for (const sx of [-1, 1]) {
    B.add(sph(0.022, 8, 6), { at: [sx * 0.043, 1.698, 0.108], scale: [1, 0.8, 0.6], color: 0xf2f2ee, bone: H });
    B.add(sph(0.014, 8, 6), { at: [sx * 0.043, 1.698, 0.119], color: 0x1a120c, bone: H });
    B.add(new THREE.BoxGeometry(0.05, 0.012, 0.014), { at: [sx * 0.044, 1.73, 0.116], rot: [0, 0, sx * -0.12], color: style === 'bald' ? 0x2a1c12 : hair, bone: H });
    B.add(sph(0.03, 6, 6), { at: [sx * 0.118, 1.68, -0.005], scale: [0.45, 1, 0.75], color: skin, bone: H });
  }
  const cap = (k) => B.add(new THREE.SphereGeometry(1, 18, 9, 0, Math.PI * 2, 0, Math.PI * 0.56), { at: [0, 1.684, -0.006], rot: [-0.5, 0, 0], scale: [0.128 * k, 0.15 * k, 0.137 * k], color: hair, bone: H }); // tilted back: hairline above the brows
  if (style === 'crop' || style === 'bun' || style === 'long') cap(1.04);
  if (style === 'buzz' || style === 'mohawk') cap(1.0);
  if (style === 'afro') B.add(sph(0.165, 14, 10), { at: [0, 1.775, -0.055], scale: [1.02, 0.88, 1], color: hair, bone: H });
  if (style === 'mohawk') B.add(new THREE.BoxGeometry(0.035, 0.07, 0.25), { at: [0, 1.82, -0.02], color: hair, bone: H });
  if (style === 'bun') B.add(sph(0.055, 10, 8), { at: [0, 1.79, -0.11], color: hair, bone: H });
  if (style === 'long') B.add(new THREE.BoxGeometry(0.2, 0.2, 0.06), { at: [0, 1.62, -0.105], color: hair, bone: H });
  // arms
  for (const [sx, U, F] of [[1, BI.uArmL, BI.fArmL], [-1, BI.uArmR, BI.fArmR]]) {
    B.add(sph(0.088, 10, 8), { at: [sx * 0.245, 1.425, 0], scale: [1, 1, 0.95], color: shirt, bone: U });
    B.add(cyl(0.078, 0.07, gk ? 0.3 : 0.15, 10), { at: [sx * 0.262, gk ? 1.28 : 1.345, 0], color: shirt, bone: U });
    if (!gk) B.add(cyl(0.072, 0.072, 0.025, 10, true), { at: [sx * 0.262, 1.27, 0], color: trim, bone: U });
    B.add(cyl(0.06, 0.05, 0.3, 8), { at: [sx * 0.268, 1.28, 0], color: skin, bone: U });
    B.add(sph(0.054, 8, 6), { at: [sx * 0.27, 1.15, 0], color: gk ? shirt : skin, bone: F });
    B.add(cyl(0.052, 0.04, 0.27, 8), { at: [sx * 0.27, 1.02, 0], color: gk ? shirt : skin, bone: F });
    if (gk) {
      B.add(sph(1, 10, 8), { at: [sx * 0.272, 0.84, 0.012], scale: [0.07, 0.1, 0.06], color: k.glove, bone: F });
      B.add(cyl(0.062, 0.058, 0.05, 10), { at: [sx * 0.272, 0.91, 0], color: k.palm, bone: F });
    } else B.add(sph(0.048, 8, 6), { at: [sx * 0.272, 0.855, 0.01], scale: [0.85, 1.1, 0.8], color: skin, bone: F });
  }
  // legs
  for (const [sx, T, S] of [[1, BI.thighL, BI.shinL], [-1, BI.thighR, BI.shinR]]) {
    B.add(cyl(0.112, 0.12, 0.16, 12), { at: [sx * 0.102, 0.82, 0], color: shorts, bone: T });
    B.add(cyl(0.088, 0.066, 0.42, 10), { at: [sx * 0.1, 0.72, 0], color: skin, bone: T });
    B.add(sph(0.066, 8, 6), { at: [sx * 0.1, 0.52, 0.01], color: skin, bone: S });
    B.add(cyl(0.064, 0.054, 0.1, 8), { at: [sx * 0.1, 0.45, 0], color: skin, bone: S });
    B.add(cyl(0.066, 0.046, 0.34, 10), { at: [sx * 0.1, 0.24, 0], color: socks, bone: S });
    B.add(cyl(0.068, 0.066, 0.045, 10, true), { at: [sx * 0.1, 0.38, 0], color: gk ? trim : k.band === socks ? trim : k.band, bone: S });
    B.add(new THREE.CapsuleGeometry(0.052, 0.14, 4, 8), { at: [sx * 0.1, 0.055, 0.045], rot: [Math.PI / 2, 0, 0], scale: [1.05, 1, 0.85], color: boot[0], bone: S });
    B.add(new THREE.BoxGeometry(0.1, 0.022, 0.25), { at: [sx * 0.1, 0.011, 0.045], color: boot[1], bone: S });
    B.add(new THREE.BoxGeometry(0.104, 0.02, 0.06), { at: [sx * 0.1, 0.07, -0.02], color: boot[1], bone: S }); // heel flash
  }
  const geo = B.build();
  const mesh = new THREE.SkinnedMesh(geo, mat);
  const bones = BONES.map(([name, , x, y, z]) => { const b = new THREE.Bone(); b.name = name; b.position.set(x, y, z); return b; });
  BONES.forEach(([, parent], i) => { if (parent >= 0) { const P = BONES[parent]; bones[i].position.sub(V(P[2], P[3], P[4])); bones[parent].add(bones[i]); } });
  mesh.add(bones[0]);
  mesh.bind(new THREE.Skeleton(bones));
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
  mesh.rotation.order = 'YXZ';
  const b = Object.fromEntries(bones.map((x) => [x.name, x]));
  return { mesh, b, rest: bones.map((x) => x.position.clone()) };
}

// Deterministic look for team t, slot i.
export function lookFor(team, slot) {
  const n = team * 3 + slot;
  return { team, slot, skin: SKINS[(n * 5 + 1) % SKINS.length], hair: HAIRS[(n * 7 + 2) % HAIRS.length], style: STYLES[(n * 3 + team) % STYLES.length], boot: BOOTS[n % BOOTS.length] };
}

// ---------- Ball: twelve dark pentagons on a white sphere (vertex colours) ----------
export function ballGeometry(r) {
  const g = new THREE.IcosahedronGeometry(1, 7);
  const ico = new THREE.IcosahedronGeometry(1, 0), ip = ico.attributes.position, dirs = [];
  for (let i = 0; i < ip.count; i++) { const v = V(ip.getX(i), ip.getY(i), ip.getZ(i)).normalize(); if (!dirs.some((d) => d.distanceTo(v) < 1e-3)) dirs.push(v); }
  ico.dispose();
  const p = g.attributes.position, col = [], c = V(), cw = new THREE.Color(0xf5f6f8), ck = new THREE.Color(0x141a2c), cs = new THREE.Color(0xc9ced8), ca = new THREE.Color(0xff4b3a);
  for (let i = 0; i < p.count; i += 3) {
    c.set(0, 0, 0); for (let k = 0; k < 3; k++) c.add(V(p.getX(i + k), p.getY(i + k), p.getZ(i + k)));
    c.normalize();
    let best = 0; for (const d of dirs) best = Math.max(best, c.dot(d));
    const a = Math.acos(Math.min(1, best));
    const cc = a < 0.27 ? ck : a < 0.29 ? cs : a > 0.55 && a < 0.575 ? ca : cw;
    for (let k = 0; k < 3; k++) col.push(cc.r, cc.g, cc.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.scale(r, r, r);
  return g;
}
