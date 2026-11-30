// Traffic Rush roadside: a city boulevard built as 200 m chunks of merged static geometry (one mesh per material),
// two layout variants, three copies leap-frogging ahead of the player. Facades, storefronts, signs and lamps carry
// emissive maps so the same city reads by day, at sunset and lit up at night.
import { pbrTex, stdMat } from '../../lib/look.js';
import { mulberry32 } from '../../lib/rng.js';

export const CHUNK = 200;

// Geometry accumulator: position, normal, uv, colour.
function buf(THREE) {
  const P = [], N = [], U = [], C = [], col = new THREE.Color();
  const b = {
    // Append any three geometry (already placed); uvf(x, y, z, nx, ny, nz) -> [u, v].
    geo(g, color = 0xffffff, uvf = null) {
      const gg = g.index ? g.toNonIndexed() : g, p = gg.attributes.position.array, n = gg.attributes.normal.array, uv = gg.attributes.uv && gg.attributes.uv.array, vc = gg.attributes.color && gg.attributes.color.array;
      col.set(color);
      for (let i = 0, j = 0; i < p.length; i += 3, j += 2) {
        P.push(p[i], p[i + 1], p[i + 2]); N.push(n[i], n[i + 1], n[i + 2]); if (vc) C.push(col.r * vc[i], col.g * vc[i + 1], col.b * vc[i + 2]); else C.push(col.r, col.g, col.b);
        if (uvf) U.push(...uvf(p[i], p[i + 1], p[i + 2], n[i], n[i + 1], n[i + 2])); else U.push(uv ? uv[j] : 0, uv ? uv[j + 1] : 0);
      }
      return b;
    },
    box(x0, x1, y0, y1, z0, z1, color, uvf) {
      const g = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      return b.geo(g, color, uvf);
    },
    // Upward-facing quad on the ground (or a sign facing +-x / +-z via `face`), with explicit uv rectangle.
    quad(cx, cy, cz, w, h, face, color, uv = [0, 0, 1, 1]) {
      const g = new THREE.PlaneGeometry(w, h), a = g.attributes.uv.array;
      for (let i = 0; i < a.length; i += 2) { a[i] = uv[0] + a[i] * (uv[2] - uv[0]); a[i + 1] = uv[1] + a[i + 1] * (uv[3] - uv[1]); }
      if (face === 'up') g.rotateX(-Math.PI / 2); else if (face === '-z') g.rotateY(Math.PI); else if (face === '+x') g.rotateY(Math.PI / 2); else if (face === '-x') g.rotateY(-Math.PI / 2); else if (face === 'down') g.rotateX(Math.PI / 2);
      return b.geo(g.translate(cx, cy, cz), color);
    },
    build() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      g.computeBoundingSphere();
      return g;
    },
    get empty() { return P.length === 0; },
  };
  return b;
}

// World-space box mapping: sides use the horizontal axis along the face, tops use x/z.
const worldUV = (su, sv = su, ou = 0, ov = 0) => (x, y, z, nx, ny) => (Math.abs(ny) > 0.5 ? [x / su + ou, z / sv + ov] : Math.abs(nx) > 0.5 ? [z / su + ou, y / sv + ov] : [x / su + ou, y / sv + ov]);

// Canvas atlases ------------------------------------------------------------------------------------------------
function shopAtlas() { // 4 x 2 storefront cells (384 x 256): sign band, awning, lit display windows, door
  const cw = 384, ch = 256, cv = document.createElement('canvas'), em = document.createElement('canvas');
  cv.width = em.width = cw * 4; cv.height = em.height = ch * 2;
  const g = cv.getContext('2d'), e = em.getContext('2d');
  e.fillStyle = '#000'; e.fillRect(0, 0, em.width, em.height);
  const shops = [['CAFE', '#2d6a4f', '#f4e3c1', '#ffcf8a'], ['BAKERY', '#9c2f2f', '#ffe7c7', '#ffd59e'], ['BOOKS', '#1d3557', '#e9f1f7', '#ffe0a8'], ['MARKET', '#386641', '#fefae0', '#fff1c4'],
    ['PHARMACY', '#0a7d5a', '#eafff6', '#d8fff0'], ['PIZZA', '#b5121b', '#ffd166', '#ffb870'], ['FLOWERS', '#6d2e6b', '#ffe3f1', '#ffd6e8'], ['SHOES', '#222222', '#f2f2f2', '#fff4d6']];
  let seed = 11; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  shops.forEach(([name, band, text, glow], i) => {
    const x0 = (i % 4) * cw, y0 = Math.floor(i / 4) * ch;
    const stone = ['#5b5650', '#8a8174', '#3d3a38', '#a39a8c'][i % 4];
    g.fillStyle = stone; g.fillRect(x0, y0, cw, ch);
    // sign band
    g.fillStyle = band; g.fillRect(x0 + 8, y0 + 8, cw - 16, 50);
    g.font = 'bold 34px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = text; g.fillText(name, x0 + cw / 2, y0 + 34);
    e.fillStyle = band; e.globalAlpha = 0.35; e.fillRect(x0 + 8, y0 + 8, cw - 16, 50); e.globalAlpha = 1;
    e.font = g.font; e.textAlign = 'center'; e.textBaseline = 'middle'; e.fillStyle = text; e.fillText(name, x0 + cw / 2, y0 + 34);
    // awning stripes
    for (let k = 0; k < 12; k++) { g.fillStyle = k % 2 ? band : '#f1efe9'; g.fillRect(x0 + 10 + k * 30.3, y0 + 64, 30.3, 26); }
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x0 + 10, y0 + 86, cw - 20, 5);
    // display windows with warm interiors, shelves and goods
    const wx0 = x0 + 16, wy0 = y0 + 100, ww = 250, wh = 140;
    for (const ctx of [g, e]) {
      const gr = ctx.createLinearGradient(0, wy0, 0, wy0 + wh); gr.addColorStop(0, glow); gr.addColorStop(1, ctx === g ? '#6b4a2a' : '#3a2410');
      ctx.fillStyle = gr; ctx.fillRect(wx0, wy0, ww, wh);
      ctx.fillStyle = ctx === g ? 'rgba(60,40,20,0.55)' : 'rgba(0,0,0,0.5)';
      for (let k = 1; k < 3; k++) ctx.fillRect(wx0, wy0 + k * 46, ww, 5);
    }
    for (let k = 0; k < 26; k++) {
      const px = wx0 + 8 + r() * (ww - 20), py = wy0 + 12 + Math.floor(r() * 3) * 46 + r() * 18;
      g.fillStyle = `hsl(${(r() * 360) | 0},55%,${45 + r() * 25}%)`; g.fillRect(px, py, 8 + r() * 14, 10 + r() * 14);
    }
    g.fillStyle = 'rgba(255,255,255,0.12)'; g.beginPath(); g.moveTo(wx0, wy0 + wh); g.lineTo(wx0 + 90, wy0); g.lineTo(wx0 + 130, wy0); g.lineTo(wx0 + 40, wy0 + wh); g.fill();
    g.fillStyle = '#1b1b1d'; g.fillRect(wx0 + ww / 2 - 3, wy0, 6, wh); g.fillRect(wx0 - 4, wy0 - 4, ww + 8, 4); e.fillStyle = '#000'; e.fillRect(wx0 + ww / 2 - 3, wy0, 6, wh);
    // door
    const dx = x0 + 288;
    g.fillStyle = '#1b1b1d'; g.fillRect(dx - 4, y0 + 96, 84, 152);
    g.fillStyle = '#3a4a55'; g.fillRect(dx + 4, y0 + 104, 68, 140); e.fillStyle = '#4a3a20'; e.fillRect(dx + 4, y0 + 104, 68, 140);
    g.fillStyle = '#c9c9c9'; g.fillRect(dx + 58, y0 + 170, 6, 22);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x0, y0 + ch - 10, cw, 10);
  });
  return { cv, em };
}

function signAtlas() { // row 0: two gantry signs (512 x 128); rows 1-2: eight backlit ads (256 x 192)
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512;
  const g = cv.getContext('2d');
  const arrow = (x, y, s, rot) => { g.save(); g.translate(x, y); g.rotate(rot); g.beginPath(); g.moveTo(0, -s); g.lineTo(s * 0.7, -s * 0.15); g.lineTo(s * 0.25, -s * 0.15); g.lineTo(s * 0.25, s); g.lineTo(-s * 0.25, s); g.lineTo(-s * 0.25, -s * 0.15); g.lineTo(-s * 0.7, -s * 0.15); g.closePath(); g.fill(); g.restore(); };
  [['CITY CENTRE', 'Exit 14', 0], ['HARBOUR', 'Airport 22 km', Math.PI / 2]].forEach(([a, b, rot], i) => {
    const x0 = i * 512;
    g.fillStyle = '#0d6b3a'; g.fillRect(x0, 0, 512, 128); g.strokeStyle = '#f4f4f4'; g.lineWidth = 6; g.strokeRect(x0 + 8, 8, 496, 112);
    g.fillStyle = '#f4f4f4'; g.font = 'bold 46px sans-serif'; g.textBaseline = 'middle'; g.fillText(a, x0 + 28, 52); g.font = 'bold 28px sans-serif'; g.fillText(b, x0 + 30, 98);
    arrow(x0 + 452, 64, 36, rot);
  });
  const ads = [['NIGHT RUN', '#ff3d6e', '#2b0a3d'], ['FRESH', '#3ddc97', '#0b3d2e'], ['CINEMA', '#ffd23f', '#3d1308'], ['HOTEL', '#7ad7ff', '#0b1d3d'],
    ['50% OFF', '#ffffff', '#d7263d'], ['COFFEE', '#ffcf99', '#3b2416'], ['TURBO', '#00e5ff', '#101018'], ['SUMMER', '#ff9f1c', '#2ec4b6']];
  ads.forEach(([t, fg, bg], i) => {
    const x0 = (i % 4) * 256, y0 = 128 + Math.floor(i / 4) * 192;
    const gr = g.createLinearGradient(x0, y0, x0 + 256, y0 + 192); gr.addColorStop(0, bg); gr.addColorStop(1, '#000');
    g.fillStyle = gr; g.fillRect(x0, y0, 256, 192);
    g.globalAlpha = 0.5; g.fillStyle = fg; g.beginPath(); g.arc(x0 + 190, y0 + 70, 58, 0, 7); g.fill(); g.globalAlpha = 1;
    g.fillStyle = fg; g.fillRect(x0 + 20, y0 + 150, 120, 8);
    g.font = 'bold 40px sans-serif'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText(t, x0 + 18, y0 + 110);
    g.strokeStyle = '#111'; g.lineWidth = 6; g.strokeRect(x0 + 3, y0 + 3, 250, 186);
  });
  return cv;
}

function poolTex() { // soft light pool for lamps / headlights
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return cv;
}

export function createCity(s, { RH, laneX, lanes }) {
  const { THREE, scene } = s;
  const tex = (cv, srgb = true) => { const t = s.track(new THREE.CanvasTexture(cv)); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = Math.min(8, s.renderer.capabilities.getMaxAnisotropy()); return t; };
  const shop = shopAtlas(), signs = tex(signAtlas()), pool = tex(poolTex());
  const facA = pbrTex(s, 'facade', { cols: 4, rows: 4, lit: 0.42, color: 0xe6e1d8, seed: 3, litColor: 0xffc98a });
  const facB = pbrTex(s, 'facade', { cols: 3, rows: 5, lit: 0.35, color: 0xd9d2c6, seed: 8, litColor: 0xffe0b0 });
  const M = {
    road: stdMat(s, 0xffffff, { tex: pbrTex(s, 'asphalt', {}), rough: 1, normalScale: 0.8 }),
    lines: s.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })),
    concrete: stdMat(s, 0xffffff, { tex: pbrTex(s, 'concrete', {}), rough: 1, vertexColors: true }),
    paving: stdMat(s, 0xffffff, { tex: pbrTex(s, 'brick', {}), rough: 1, vertexColors: true, normalScale: 0.6 }),
    facA: stdMat(s, 0xffffff, { tex: facA, rough: 1, vertexColors: true, normalScale: 0.35 }),
    facB: stdMat(s, 0xffffff, { tex: facB, rough: 1, vertexColors: true, normalScale: 0.35 }),
    shop: s.track(new THREE.MeshStandardMaterial({ map: tex(shop.cv), emissiveMap: tex(shop.em), emissive: 0xffffff, emissiveIntensity: 0.4, roughness: 0.35, metalness: 0 })),
    props: stdMat(s, 0xffffff, { rough: 0.45, metal: 0.45, vertexColors: true }),
    glow: s.track(new THREE.MeshBasicMaterial({ vertexColors: true })),
    sign: s.track(new THREE.MeshStandardMaterial({ map: signs, emissiveMap: signs, emissive: 0xffffff, emissiveIntensity: 0.3, roughness: 0.4 })),
    leaf: stdMat(s, 0xffffff, { rough: 0.85, vertexColors: true, tex: { normalMap: pbrTex(s, 'grass', {}).normalMap } }),
    pool: s.track(new THREE.MeshBasicMaterial({ map: pool, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })),
  };

  // ---------- one chunk layout ----------
  function layout(seed) {
    const r = mulberry32(seed), R = (a, b) => a + r() * (b - a), pick = (a) => a[Math.floor(r() * a.length)];
    const B = {}; for (const k in M) B[k] = buf(THREE);
    const L = CHUNK, EDGE = RH + 0.6, KERB = RH + 0.9, FRONT = 14.2;
    // road + markings
    B.road.box(-EDGE, EDGE, -0.2, 0, 0, L, 0xffffff, worldUV(7));
    const white = 0xf0efe8, yellow = 0xf2c230;
    for (const sx of [-1, 1]) B.lines.quad(sx * (RH - 0.3), 0.012, L / 2, 0.18, L, 'up', white);
    B.mid = buf(THREE); B.midY = buf(THREE);
    for (let li = 1; li < lanes; li++) {
      const x = laneX(li) - (laneX(1) - laneX(0)) / 2, target = Math.abs(x) < 0.01 ? B.mid : B.lines;
      for (let z = 0; z < L; z += 9) target.quad(x, 0.012, z + 1.5, 0.15, 3.2, 'up', white);
    }
    for (const sx of [-1, 1]) B.midY.quad(sx * 0.14, 0.012, L / 2, 0.13, L, 'up', yellow);
    // gutter, kerb, pavement
    for (const sx of [-1, 1]) {
      const o = (a, b) => (sx > 0 ? [a, b] : [-b, -a]);
      B.concrete.box(...o(EDGE, KERB), 0, 0.2, 0, L, 0xd8d4cc, worldUV(2));
      B.paving.box(...o(KERB, FRONT + 6), 0, 0.18, 0, L, 0xb9b2a6, worldUV(2.2));
    }
    // railings, lamps, trees, stops, furniture
    const green = 0x234a3a, steel = 0x5b6067;
    for (const sx of [-1, 1]) {
      const rx = sx * (RH + 1.15);
      for (let z = 1.25; z < L; z += 2.5) B.props.box(rx - 0.035, rx + 0.035, 0.18, 1.1, z - 0.035, z + 0.035, green);
      B.props.box(rx - 0.04, rx + 0.04, 1.05, 1.13, 0, L, green); B.props.box(rx - 0.025, rx + 0.025, 0.62, 0.67, 0, L, green);
      const lampOff = sx > 0 ? 0 : 15;
      for (let z = 4 + lampOff; z < L; z += 30) {
        const lx = sx * (RH + 1.7), hx = sx * (RH - 1.0);
        B.props.geo(new THREE.CylinderGeometry(0.08, 0.13, 9, 10).translate(lx, 4.68, z), steel);
        B.props.geo(new THREE.CylinderGeometry(0.22, 0.26, 0.6, 10).translate(lx, 0.48, z), steel);
        B.props.box(Math.min(lx, hx), Math.max(lx, hx), 9.0, 9.12, z - 0.06, z + 0.06, steel);
        B.props.box(hx - 0.55, hx + 0.55, 8.92, 9.18, z - 0.22, z + 0.22, 0x3a3f45);
        B.glow.box(hx - 0.45, hx + 0.45, 8.88, 8.92, z - 0.16, z + 0.16, 0xffe2b0);
        B.pool.quad(hx + sx * 0.6, 0.03, z, 11, 11, 'up', 0xffc98a);
      }
      for (let z = 11 + lampOff; z < L; z += 15) {
        if (r() < 0.15) continue;
        const tx = sx * R(11.2, 12.2), h = R(2.4, 3.2), cr = R(1.5, 2.1);
        B.concrete.box(tx - 0.75, tx + 0.75, 0.18, 0.45, z - 0.75, z + 0.75, 0xa8a49c, worldUV(1.5));
        B.props.geo(new THREE.CylinderGeometry(0.12, 0.18, h + 0.6, 7).translate(tx, h / 2 + 0.3, z), 0x4a3526);
        const leafC = new THREE.Color(pick([0x3f7a34, 0x4d8a3a, 0x356b2c, 0x5a8f3c]));
        for (let k = 0; k < 5; k++) {
          const g = new THREE.IcosahedronGeometry(cr * R(0.65, 0.95), 1), p = g.attributes.position;
          // lumpy crown with round normals (soft, not faceted) and baked light: bright top, dark underside, speckle
          const nrm = g.attributes.normal, vcol = new Float32Array(p.count * 3), rad = cr;
          for (let i = 0; i < p.count; i++) {
            const x = p.getX(i), y = p.getY(i), zz = p.getZ(i), l = Math.hypot(x, y, zz) || 1, n = 1 + 0.2 * Math.sin(x * 5.1 + y * 3.7 + k) * Math.cos(zz * 4.3);
            p.setXYZ(i, x * n, y * n * 0.85, zz * n); nrm.setXYZ(i, x / l, y / l, zz / l);
            const sh = 0.55 + 0.45 * (y / l * 0.5 + 0.5) + 0.12 * Math.sin(x * 13 + zz * 11 + y * 7) * (rad > 0 ? 1 : 0);
            vcol[i * 3] = vcol[i * 3 + 1] = vcol[i * 3 + 2] = sh;
          }
          g.setAttribute('color', new THREE.BufferAttribute(vcol, 3));
          const c = leafC.clone().multiplyScalar(R(0.8, 1.15));
          B.leaf.geo(g.translate(tx + R(-0.7, 0.7), h + cr * 0.6 + R(-0.2, 0.9), z + R(-0.7, 0.7)), c.getHex());
        }
      }
      // bus stop with backlit ad + bench, bins, hydrants
      const bz = R(40, 150), bx = sx * 12.6;
      B.props.box(bx - 0.05 * sx - 0.9, bx - 0.05 * sx + 0.9, 2.6, 2.7, bz - 2.2, bz + 2.2, 0x2f3338);
      for (const dz of [-2.1, 2.1]) B.props.box(bx - 0.04, bx + 0.04, 0.18, 2.6, bz + dz - 0.04, bz + dz + 0.04, 0x2f3338);
      B.props.box(bx + sx * 0.8 - 0.06, bx + sx * 0.8 + 0.06, 0.4, 2.5, bz - 2.1, bz + 2.1, 0x23272b);
      const ad = Math.floor(r() * 8), ux = (ad % 4) / 4, uy = 1 - (128 + Math.floor(ad / 4) * 192) / 512;
      B.sign.quad(bx + sx * 0.72, 1.45, bz, 3.4, 1.9, sx > 0 ? '-x' : '+x', 0xffffff, [ux, uy - 192 / 512, ux + 0.25, uy]);
      B.props.box(bx - 0.25, bx + 0.25, 0.45, 0.55, bz - 1.4, bz + 1.4, 0x6b4a33);
      for (let k = 0; k < 4; k++) { const z = R(5, L - 5), x = sx * R(9.4, 13); B.props.geo(new THREE.CylinderGeometry(0.22, 0.2, 0.9, 10).translate(x, 0.63, z), r() < 0.5 ? 0x2a5a3a : 0x3a3f44); }
      for (let k = 0; k < 2; k++) { const z = R(5, L - 5), x = sx * 9.3; B.props.geo(new THREE.CylinderGeometry(0.13, 0.15, 0.7, 8).translate(x, 0.53, z), 0xc0262d); }
    }
    // buildings
    const tints = [[0xf0e6d8, 0xd9c2a8, 0xe8e8e8, 0xb0b8c0, 0xa9b7a4, 0xc9b8a0], [0xc98a6a, 0xd9c2a8, 0x9a7f6a, 0xe0cfb8, 0xb87a5e]];
    let shopCell = Math.floor(r() * 8);
    for (const sx of [-1, 1]) {
      let z = R(0.5, 2);
      while (z < L - 8) {
        const w = Math.min(R(13, 28), L - 0.5 - z), d = R(14, 22), setback = r() < 0.3 ? R(0.5, 3) : 0, fx = FRONT + setback;
        const tall = r() < 0.18, H = tall ? R(48, 78) : R(13, 40), kind = r() < 0.55 ? 'facA' : 'facB';
        const tw = kind === 'facA' ? 12.8 : 9.6, th = kind === 'facA' ? 13.6 : 17, uo = Math.floor(r() * 4) / 4, tint = pick(tints[kind === 'facA' ? 0 : 1]);
        const uvf = (x, y, zz, nx, ny) => (Math.abs(ny) > 0.5 ? [0.02, 0.02] : Math.abs(nx) > 0.5 ? [(zz - z) / tw + uo, (y - 4.6) / th] : [x / tw + uo, (y - 4.6) / th]);
        const x0 = sx * fx, x1 = sx * (fx + d), z0 = z, z1 = z + w;
        B[kind].box(Math.min(x0, x1), Math.max(x0, x1), 0, H, z0, z1, tint, uvf);
        if (r() < 0.35 && H > 22) { // stepped upper tier
          const H2 = H + R(6, 18), inset = R(2, 4);
          B[kind].box(Math.min(x0, x1) + inset, Math.max(x0, x1) - inset, H, H2, z0 + inset, z1 - inset, tint, uvf);
          B.concrete.box(Math.min(x0, x1) + inset - 0.2, Math.max(x0, x1) - inset + 0.2, H2, H2 + 0.5, z0 + inset - 0.2, z1 - inset + 0.2, 0xcfcac2, worldUV(3));
        }
        // cornice and ground-floor canopy line
        B.concrete.box(Math.min(x0, x1) - 0.3, Math.max(x0, x1) + 0.3, H, H + 0.6, z0 - 0.3, z1 + 0.3, 0xd8d3ca, worldUV(3));
        B.concrete.box(sx > 0 ? x0 - 0.7 : x0, sx > 0 ? x0 : x0 + 0.7, 4.6, 4.9, z0, z1, 0xcfc9bf, worldUV(3));
        // rooftop clutter
        for (let k = 0; k < 3; k++) { const ax = sx * (fx + R(2, d - 3)), az = R(z0 + 2, z1 - 3); B.props.box(ax - 1, ax + 1, H + 0.6, H + R(1.4, 2.4), az, az + R(1.5, 3), 0x8d9196); }
        // storefronts along the road face
        const segs = Math.max(1, Math.round(w / 7)), sw = w / segs;
        for (let k = 0; k < segs; k++) {
          const c = (shopCell++ + (r() < 0.3 ? 3 : 0)) % 8, u0 = (c % 4) / 4, v1 = 1 - Math.floor(c / 4) / 2;
          const zc = z0 + sw * (k + 0.5);
          const uv = sx > 0 ? [u0, v1 - 0.5, u0 + 0.25, v1] : [u0, v1 - 0.5, u0 + 0.25, v1];
          B.shop.quad(x0 - sx * 0.03, 2.3, zc, sw - 0.1, 4.6, sx > 0 ? '-x' : '+x', 0xffffff, uv);
        }
        // occasional rooftop billboard on low buildings
        if (H < 26 && r() < 0.4) {
          const ad = Math.floor(r() * 8), ux = (ad % 4) / 4, uy = 1 - (128 + Math.floor(ad / 4) * 192) / 512, bx = sx * (fx + 2), bzc = (z0 + z1) / 2;
          B.sign.quad(bx - sx * 0.08, H + 4.5, bzc, 10, 7.5, sx > 0 ? '-x' : '+x', 0xffffff, [ux, uy - 192 / 512, ux + 0.25, uy]);
          B.props.box(bx - 0.08, bx + 0.08, H + 0.6, H + 8.3, bzc - 5, bzc + 5, 0x30343a);
        }
        z = z1 + (r() < 0.25 ? R(2, 6) : R(0, 0.6));
      }
      // distant skyline
      for (let z2 = R(0, 20); z2 < L; z2 += R(22, 40)) {
        const x0 = sx * R(42, 70), w = Math.min(R(16, 30), L - z2), H = R(35, 95), tint = pick([0x9fb0c0, 0xb7c2cc, 0xa8a4a0]);
        B.facA.box(Math.min(x0, x0 + sx * w), Math.max(x0, x0 + sx * w), 0, H, z2, z2 + w, tint, worldUV(12.8, 13.6));
      }
    }
    // overhead structure: sign gantry (even seeds) or footbridge (odd)
    const gz = R(60, 140);
    if (seed % 2 === 0) {
      for (const sx of [-1, 1]) B.props.box(sx * (RH + 1.3) - 0.25, sx * (RH + 1.3) + 0.25, 0, 7.8, gz - 0.25, gz + 0.25, 0x8c939b);
      for (const y of [6.3, 7.6]) B.props.box(-RH - 1.5, RH + 1.5, y - 0.12, y + 0.12, gz - 0.12, gz + 0.12, 0x8c939b);
      for (let x = -RH; x < RH; x += 1.4) B.props.box(x - 0.05, x + 0.05, 6.3, 7.6, gz - 0.05, gz + 0.05, 0x8c939b);
      [[laneX(lanes - 1) - 1.8, 0], [laneX(0) + 1.8, 1]].forEach(([x, i]) => {
        B.sign.quad(x, 6.95, gz - 0.2, 6.6, 1.65, '-z', 0xffffff, [i * 0.5, 0.75, i * 0.5 + 0.5, 1]);
        B.props.box(x - 3.3, x + 3.3, 6.12, 7.78, gz - 0.18, gz - 0.12, 0x2a2e33);
      });
    } else {
      B.concrete.box(-FRONT, FRONT, 5.6, 6.3, gz - 1.6, gz + 1.6, 0xc9c4bb, worldUV(3));
      for (const dz of [-1.55, 1.55]) {
        B.props.box(-FRONT, FRONT, 6.3, 7.4, gz + dz - 0.05, gz + dz + 0.05, 0x1d2a33);
        B.glow.box(-FRONT, FRONT, 5.5, 5.58, gz + dz - 0.06, gz + dz + 0.06, 0x8ad8ff);
      }
      for (const sx of [-1, 1]) B.concrete.box(sx * (RH + 2.2) - 0.5, sx * (RH + 2.2) + 0.5, 0, 5.6, gz - 1.2, gz + 1.2, 0xbdb8af, worldUV(3));
    }
    const out = {};
    for (const k in B) if (!B[k].empty) out[k] = B[k].build();
    return out;
  }

  const variants = [layout(2), layout(7)];
  const matFor = (k) => (k === 'mid' || k === 'midY' ? M.lines : M[k]);
  const SHADOW = new Set(['facA', 'facB', 'props', 'leaf', 'concrete']);
  const copies = [0, 1, 2].map(() => {
    const g = new THREE.Group(), meshes = {};
    for (const k in variants[0]) {
      const m = new THREE.Mesh(variants[0][k], matFor(k));
      m.receiveShadow = k !== 'glow' && k !== 'pool' && k !== 'sign';
      m.castShadow = SHADOW.has(k);
      if (k === 'pool') m.renderOrder = 2;
      meshes[k] = m; g.add(m);
    }
    scene.add(g);
    return { g, meshes, idx: null };
  });
  // backdrop ground visible through gaps
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 900), stdMat(s, 0x77736d, { rough: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.25; ground.receiveShadow = true; scene.add(ground);

  return {
    M,
    update(pz) {
      const i0 = Math.floor((pz - 40) / CHUNK);
      copies.forEach((c, k) => {
        const idx = i0 + k;
        if (c.idx !== idx) {
          c.idx = idx; c.g.position.z = idx * CHUNK;
          const v = variants[((idx % 2) + 2) % 2];
          for (const key in c.meshes) c.meshes[key].geometry = v[key];
        }
      });
      ground.position.z = pz + 300;
    },
    setTwoWay(on) { for (const c of copies) { c.meshes.mid.visible = !on; c.meshes.midY.visible = on; } },
    // tod: 0 day, 1 sunset, 2 night
    setTime(tod) {
      const win = [0, 0.9, 2.4][tod];
      M.facA.emissiveIntensity = M.facB.emissiveIntensity = win;
      M.shop.emissiveIntensity = [0.35, 1.1, 2.0][tod];
      M.sign.emissiveIntensity = [0.25, 0.8, 1.6][tod];
      M.glow.color.setScalar([1.2, 4, 9][tod]);
      M.pool.color.setScalar([0, 0.14, 0.55][tod]);
      for (const c of copies) c.meshes.pool.visible = tod > 0;
      M.lines.color.setScalar(tod === 2 ? 0.75 : 1);
    },
  };
}
