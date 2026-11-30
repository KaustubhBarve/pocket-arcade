// Pitch Clash stadium, built once: striped pitch, merged markings, goals with shader nets (vertex ripple), seamless LED
// boards, two-tier stands with seat rows, an instanced crowd animated on the GPU, roofs with floodlight strips, towers
// and two big screens. About 14 draw calls for the whole venue.
import { THREE } from '../../lib/scene3d.js';
import { pbrTex, stdMat, canvasTex, glowSprite } from '../../lib/look.js';
import { geoBuilder, KITS } from './models.js';

const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

export function buildStadium(s, T) {
  const { scene } = s, HL = T.halfLen, HW = T.halfWid, W = T.goalW, GH = T.goalH;
  const out = {};

  // ---------- Pitch surface: mowing stripes + wear on a canvas, tiled PBR grass for close-up detail ----------
  const PX = HL + 9, PZ = HW + 7; // grass half extents (runs under the boards to the stands)
  const stripes = canvasTex(s, 1024, 640, (g, w, h) => {
    const sx = w / (PX * 2), sz = h / (PZ * 2);
    g.fillStyle = '#3d8a35'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? '#3f8f37' : '#4fa443'; g.fillRect((PX - HL + i * 3.75) * sx, 0, 3.75 * sx + 1, h); }
    g.globalAlpha = 0.07; for (let j = 0; j < 10; j++) if (j % 2) { g.fillStyle = '#000'; g.fillRect(0, (PZ - HW + j * 3.6) * sz, w, 3.6 * sz); } g.globalAlpha = 1;
    const wear = (x, z, rx, rz, a) => { const gr = g.createRadialGradient((x + PX) * sx, (z + PZ) * sz, 0, (x + PX) * sx, (z + PZ) * sz, rx * sx); gr.addColorStop(0, `rgba(150,140,80,${a})`); gr.addColorStop(1, 'rgba(150,140,80,0)'); g.save(); g.translate((x + PX) * sx, (z + PZ) * sz); g.scale(1, rz / rx); g.translate(-(x + PX) * sx, -(z + PZ) * sz); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.restore(); };
    for (const sx2 of [-1, 1]) { wear(sx2 * (HL - 1.5), 0, 3, 4, 0.35); wear(sx2 * (HL - 6), 0, 6, 7, 0.12); }
    wear(0, 0, 4, 4, 0.12);
    g.fillStyle = 'rgba(0,0,0,0.22)'; // off-pitch apron a touch darker
    g.fillRect(0, 0, w, (PZ - HW - 1.5) * sz); g.fillRect(0, h - (PZ - HW - 1.5) * sz, w, (PZ - HW - 1.5) * sz);
    g.fillRect(0, 0, (PX - HL - 1.5) * sx, h); g.fillRect(w - (PX - HL - 1.5) * sx, 0, (PX - HL - 1.5) * sx, h);
    let seed = 3; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 9000; k++) { g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,210'},0.06)`; g.fillRect(r() * w, r() * h, 1, 2); }
  });
  const gd = pbrTex(s, 'grass', { color: 0x808080, repeat: [PX, PZ], normal: 0.8 });
  const grassMat = new THREE.MeshStandardMaterial({ map: stripes, normalMap: gd.normalMap, roughnessMap: gd.roughnessMap, roughness: 1, envMapIntensity: 0.5 });
  grassMat.normalScale.setScalar(0.7);
  grassMat.onBeforeCompile = (sh) => {
    sh.uniforms.tDetail = { value: gd.map };
    sh.fragmentShader = 'uniform sampler2D tDetail;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= texture2D(tDetail, vNormalMapUv).rgb * 1.85;');
  };
  grassMat.customProgramCacheKey = () => 'pitchgrass';
  const grass = new THREE.Mesh(s.track(new THREE.PlaneGeometry(PX * 2, PZ * 2)), s.track(grassMat));
  grass.rotation.x = -Math.PI / 2; grass.receiveShadow = true; scene.add(grass);

  // ---------- Markings: one merged mesh ----------
  {
    const B = geoBuilder(), lw = 0.12, y = 0.012;
    const seg = (x, z, w, d) => B.add(new THREE.PlaneGeometry(w, d), { at: [x, y, z], rot: [-Math.PI / 2, 0, 0] });
    const arc = (x, z, r, a0, len, n = 40) => B.add(new THREE.RingGeometry(r - lw / 2, r + lw / 2, n, 1, a0, len), { at: [x, y, z], rot: [-Math.PI / 2, 0, 0] });
    seg(0, -HW, HL * 2 + lw, lw); seg(0, HW, HL * 2 + lw, lw); seg(-HL, 0, lw, HW * 2); seg(HL, 0, lw, HW * 2); seg(0, 0, lw, HW * 2);
    arc(0, 0, 6, 0, Math.PI * 2, 64);
    B.add(new THREE.CircleGeometry(0.2, 14), { at: [0, y, 0], rot: [-Math.PI / 2, 0, 0] });
    const pa = Math.acos(1.5 / 3.6);
    for (const sx of [-1, 1]) {
      seg(sx * (HL - 6), 0, lw, 16 + lw); seg(sx * (HL - 3), -8, 6, lw); seg(sx * (HL - 3), 8, 6, lw);
      seg(sx * (HL - 2), 0, lw, 9 + lw); seg(sx * (HL - 1), -4.5, 2, lw); seg(sx * (HL - 1), 4.5, 2, lw);
      B.add(new THREE.CircleGeometry(0.16, 12), { at: [sx * (HL - 4.5), y, 0], rot: [-Math.PI / 2, 0, 0] });
      if (sx > 0) arc(HL - 4.5, 0, 3.6, Math.PI - pa, 2 * pa, 24); else arc(-HL + 4.5, 0, 3.6, -pa, 2 * pa, 24);
      for (const sz of [-1, 1]) arc(sx * HL, sz * HW, 0.8, sx > 0 ? (sz > 0 ? Math.PI * 0.5 : Math.PI) : sz > 0 ? 0 : Math.PI * 1.5, Math.PI / 2, 8);
    }
    const lines = new THREE.Mesh(B.build(), new THREE.MeshStandardMaterial({ color: 0xf2f5f0, roughness: 0.75, emissive: 0x2a2a2a, polygonOffset: true, polygonOffsetFactor: -2 }));
    lines.receiveShadow = true; scene.add(lines);
  }

  // ---------- Props: goal frames + corner flags (vertex coloured, one mesh) ----------
  const D = 1.9, HB = 1.75; // net depth and back height
  {
    const B = geoBuilder(), pr = 0.075;
    const bar = (a, b, r = pr, color = 0xffffff) => {
      const d = new THREE.Vector3().subVectors(b, a), len = d.length(), mid = a.clone().add(b).multiplyScalar(0.5);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), e = new THREE.Euler().setFromQuaternion(q);
      B.add(new THREE.CylinderGeometry(r, r, len, 12), { at: [mid.x, mid.y, mid.z], rot: [e.x, e.y, e.z], color });
    };
    const P = (x, y, z) => new THREE.Vector3(x, y, z);
    for (const sx of [-1, 1]) {
      const x0 = sx * HL, x1 = sx * (HL + D);
      for (const z of [-W / 2, W / 2]) {
        bar(P(x0, 0, z), P(x0, GH + pr, z));
        bar(P(x0, GH, z), P(x1, HB, z), 0.03, 0xc8ccd4); bar(P(x1, HB, z), P(x1, 0, z), 0.035, 0xc8ccd4); bar(P(x0, 0.02, z), P(x1, 0.02, z), 0.03, 0xc8ccd4);
      }
      bar(P(x0, GH, -W / 2 - pr), P(x0, GH, W / 2 + pr));
      bar(P(x1, HB, -W / 2), P(x1, HB, W / 2), 0.035, 0xc8ccd4); bar(P(x1, 0.02, -W / 2), P(x1, 0.02, W / 2), 0.03, 0xc8ccd4);
      for (const sz of [-1, 1]) {
        bar(P(sx * HL, 0, sz * HW), P(sx * HL, 1.6, sz * HW), 0.025, 0xf6d23a);
        B.add(new THREE.PlaneGeometry(0.5, 0.36), { at: [sx * HL + 0.25 * -sx, 1.4, sz * HW], color: sx > 0 ? 0xff3b46 : 0x3b7bff });
      }
    }
    const props = new THREE.Mesh(B.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.2, side: THREE.DoubleSide }));
    props.castShadow = true; props.receiveShadow = true; scene.add(props);
  }

  // ---------- Nets: both goals in one mesh; diamond mesh drawn in the shader; ball hits bulge + ripple ----------
  {
    const pos = [], uv = [], wts = [], side = [], dir = [], idx = [];
    const panel = (sx, fn, nu, nv, ud, vd, nd) => {
      const base = pos.length / 3;
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
        const u = i / nu, v = j / nv, p = fn(u, v);
        pos.push(sx * (HL + p[0]), p[1], p[2]); uv.push(u * ud, v * vd); wts.push(Math.sin(Math.PI * u) * Math.sin(Math.PI * v)); side.push(sx); dir.push(sx * nd[0], nd[1], nd[2]);
      }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = base + j * (nu + 1) + i; idx.push(a, a + 1, a + nu + 2, a, a + nu + 2, a + nu + 1); }
    };
    const tl = Math.hypot(D, GH - HB);
    for (const sx of [-1, 1]) {
      panel(sx, (u, v) => [D, v * HB, (u - 0.5) * W], 28, 10, W, HB, [1, 0, 0]);
      panel(sx, (u, v) => [v * D, GH + (HB - GH) * v, (u - 0.5) * W], 28, 8, W, tl, [0.35, 0.94, 0]);
      for (const sz of [-1, 1]) panel(sx, (u, v) => [u * D, v * (GH + (HB - GH) * u), sz * W / 2], 8, 10, D, GH, [0, 0, sz]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aW', new THREE.Float32BufferAttribute(wts, 1)); g.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1)); g.setAttribute('aDir', new THREE.Float32BufferAttribute(dir, 3));
    g.setIndex(idx);
    const U = { uHitA: { value: new THREE.Vector4(0, 0, 0, 99) }, uHitB: { value: new THREE.Vector4(0, 0, 0, 99) }, uAmpA: { value: 1 }, uAmpB: { value: 1 }, uTime: { value: 0 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: U, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `uniform vec4 uHitA, uHitB; uniform float uAmpA, uAmpB, uTime; attribute float aW, aSide; attribute vec3 aDir; varying vec2 vUv; varying float vLit;
        void main() {
          vec4 h = aSide > 0.0 ? uHitB : uHitA; float amp = aSide > 0.0 ? uAmpB : uAmpA;
          float d = distance(position, h.xyz), t = h.w, env = exp(-t * 2.4) * amp;
          float bulge = exp(-d * d * 1.6) * env * 0.7 * smoothstep(0.0, 0.05, t);
          float ring = sin(d * 5.5 - t * 15.0) * exp(-d * 0.8) * env * 0.16;
          float sway = sin(uTime * 1.6 + position.y * 2.1 + position.z * 0.9) * 0.03;
          vec3 p = position + aDir * aW * (bulge + ring + sway);
          vUv = uv; vLit = 0.8 + 0.2 * aW + bulge * 0.4;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `varying vec2 vUv; varying float vLit;
        void main() {
          vec2 q = mat2(0.7071, 0.7071, -0.7071, 0.7071) * vUv * 7.0;
          vec2 f = abs(fract(q) - 0.5), fw = fwidth(q);
          vec2 l = smoothstep(vec2(0.5) - fw * 1.4, vec2(0.5), f);
          float line = max(l.x, l.y), far = clamp(max(fw.x, fw.y) * 2.2 - 0.3, 0.0, 1.0);
          float a = mix(line * 0.95, 0.3, far);
          if (a < 0.02) discard;
          gl_FragColor = vec4(vec3(0.95) * vLit, a);
        }`,
    });
    const nets = new THREE.Mesh(g, mat);
    nets.renderOrder = 5; nets.frustumCulled = false; scene.add(nets);
    out.nets = {
      depth: D, backH: HB,
      hit(x, y, z, amp = 1) { const right = x > 0, v = right ? U.uHitB : U.uHitA; v.value.set(x, y, z, 0); (right ? U.uAmpB : U.uAmpA).value = amp; },
      update(dt, t) { U.uHitA.value.w += dt; U.uHitB.value.w += dt; U.uTime.value = t; },
    };
  }

  // ---------- LED boards: one seamless ring, message cells aligned to board lengths, scrolling ----------
  {
    const msgs = [['PITCH CLASH', '#0b1a4a', '#4d8dff', '#ffffff'], ['FAIR PLAY', '#2a0a0e', '#ff4b5c', '#ffffff'], ['3 V 3 NIGHTS', '#06231c', '#2ff0a8', '#e9fff7'], ['GOAL TIME', '#2a1d04', '#ffc83a', '#fff7dd']];
    const tex = canvasTex(s, 2048, 64, (g, w, h) => {
      msgs.forEach(([txt, bg, acc, fg], i) => {
        const x0 = i * 512, gr = g.createLinearGradient(x0, 0, x0 + 512, 0); gr.addColorStop(0, bg); gr.addColorStop(0.5, acc); gr.addColorStop(1, bg);
        g.fillStyle = bg; g.fillRect(x0, 0, 512, h); g.globalAlpha = 0.35; g.fillStyle = gr; g.fillRect(x0, 0, 512, h); g.globalAlpha = 1;
        g.fillStyle = acc; g.fillRect(x0, 0, 512, 4); g.fillRect(x0, h - 4, 512, 4);
        g.font = 'italic 900 40px system-ui, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillStyle = fg; g.shadowColor = acc; g.shadowBlur = 10; g.fillText(txt, x0 + 256, h / 2 + 2); g.shadowBlur = 0;
        for (const dx of [40, 472]) { g.beginPath(); g.moveTo(x0 + dx - 10, 20); g.lineTo(x0 + dx + 10, 32); g.lineTo(x0 + dx - 10, 44); g.fillStyle = acc; g.fill(); }
      });
      g.fillStyle = 'rgba(0,0,0,0.38)'; // LED pixel grid
      for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1);
      for (let x = 0; x < w; x += 4) g.fillRect(x, 0, 1, h);
    });
    tex.wrapT = THREE.ClampToEdgeWrapping;
    const pos = [], uv = [], H0 = 0.12, H1 = 1.02, cell = 7.5;
    const board = (ax, az, bx, bz, len) => { // quad from a to b, u counts message cells (len is a multiple of cell)
      const u1 = len / cell / 4, lean = 0.12;
      const ox = ax === bx ? Math.sign(ax) * lean : 0, oz = az === bz ? Math.sign(az) * lean : 0;
      const v = [[ax, H0, az, 0, 0], [bx, H0, bz, u1, 0], [bx + ox, H1, bz + oz, u1, 1], [ax + ox, H1, az + oz, 0, 1]];
      for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(v[k][0], v[k][1], v[k][2]); uv.push(v[k][3], v[k][4]); }
    };
    const LX = 37.5, LZ = 22.5, bz = HW + 3.2, bx = HL + 4.6;
    board(-LX, -bz, LX, -bz, LX * 2); board(LX, bz, -LX, bz, LX * 2); board(bx, -LZ, bx, LZ, LZ * 2); board(-bx, LZ, -bx, -LZ, LZ * 2);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const m = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, fog: false });
    m.color.setScalar(1.55); // HDR: the boards bloom a little
    scene.add(new THREE.Mesh(g, m));
    out.boards = { tex, mat: m };
  }

  // ---------- Stands: seats (riser + tread rows) and concrete structure, both merged across four stands ----------
  const TIERS = [{ z0: 0.6, y0: 1.5, rows: 10, tread: 0.8, riser: 0.42 }, { z0: 9.5, y0: 7.6, rows: 11, tread: 0.78, riser: 0.52 }];
  const STANDS = [ // [cx, cz, ry, length, seat tint, crowd palette]
    [0, -(HW + 6), Math.PI, 2 * (HL + 7) + 36, 0x3a4d8f, 'mix'],
    [0, HW + 6, 0, 2 * (HL + 7) + 36, 0x3a4d8f, 'mix'],
    [HL + 7, 0, Math.PI / 2, 2 * (HW + 6), 0x8f2a33, 'red'],
    [-(HL + 7), 0, -Math.PI / 2, 2 * (HW + 6), 0x2c4fa8, 'blue'],
  ];
  const seatTex = canvasTex(s, 64, 128, (g) => {
    g.fillStyle = '#5a5f6b'; g.fillRect(0, 64, 64, 64); g.fillStyle = '#2b2f38'; g.fillRect(0, 64, 64, 6); g.fillRect(0, 122, 64, 6); // riser
    g.fillStyle = '#4a4e58'; g.fillRect(0, 0, 64, 64); // tread
    g.fillStyle = '#e8e8e8'; g.fillRect(5, 2, 54, 22); g.fillStyle = '#ffffff'; g.fillRect(5, 2, 54, 4); // seat back
    g.fillStyle = '#b8b8b8'; g.fillRect(7, 24, 50, 14); g.fillStyle = '#1c1f26'; g.fillRect(0, 38, 64, 3);
  });
  const seatsB = geoBuilder({ white: [0, 0, 1, 1] }), structB = geoBuilder({ white: [0, 0, 1, 1] }), glowB = geoBuilder();
  const fans = [];
  const STR = 0x6b7080, DARK = 0x262a33;
  for (const [cx, cz, ry, L, tint, pal] of STANDS) {
    const sp = [], su = [], tp = [], tu = [];
    const quad = (P, Uv, arr, uarr) => { for (const k of [0, 1, 2, 0, 2, 3]) { arr.push(...P[k]); uarr.push(...Uv[k]); } };
    const hl = L / 2, nSeat = L / 0.7;
    // local: x along, y up, z away from the pitch; faces point to -z (toward the pitch) or +y
    let backZ = 0, backY = 0;
    for (const t of TIERS) {
      for (let k = 0; k < t.rows; k++) {
        const z0 = t.z0 + k * t.tread, yb = t.y0 + k * t.riser, yt = yb + t.riser;
        quad([[hl, yb, z0], [-hl, yb, z0], [-hl, yt, z0], [hl, yt, z0]], [[0, 0], [nSeat, 0], [nSeat, 0.5], [0, 0.5]], sp, su);
        quad([[hl, yt, z0], [-hl, yt, z0], [-hl, yt, z0 + t.tread], [hl, yt, z0 + t.tread]], [[0, 0.5], [nSeat, 0.5], [nSeat, 1], [0, 1]], sp, su);
        for (let i = 0; i < nSeat; i++) {
          const n = cx * 13 + cz * 7 + k * 101 + t.z0 * 1000 + i * 3.1;
          const x = -hl + 0.35 + i * 0.7, edge = Math.abs(x) > HL + 6 || L < 60;
          if (hash(n) < (edge ? 0.5 : 0.3)) continue;
          fans.push({ stand: [cx, cz, ry], x: x + (hash(n + 1) - 0.5) * 0.1, y: yt, z: z0 + t.tread * 0.55, pal, h: hash(n + 2) });
        }
        backZ = z0 + t.tread; backY = yt;
      }
    }
    const m = (a, b) => [[hl, a[1], a[0]], [-hl, a[1], a[0]], [-hl, b[1], b[0]], [hl, b[1], b[0]]]; // wall/roof quad spanning the stand's length
    const uvq = (h) => [[0, 0], [L / 4, 0], [L / 4, h / 4], [0, h / 4]];
    quad(m([0, 0], [0, 1.5]), uvq(1.5), tp, tu); quad(m([0, 1.5], [0.6, 1.5]), uvq(0.6), tp, tu);
    const lowTop = TIERS[0].y0 + TIERS[0].rows * TIERS[0].riser, lowZ = TIERS[0].z0 + TIERS[0].rows * TIERS[0].tread;
    quad(m([lowZ, lowTop], [lowZ, TIERS[1].y0]), uvq(2), tp, tu); quad(m([lowZ, TIERS[1].y0], [TIERS[1].z0, TIERS[1].y0]), uvq(0.9), tp, tu);
    quad(m([backZ, backY], [backZ, 16.6]), uvq(3.5), tp, tu);
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); rg.setAttribute('uv', new THREE.Float32BufferAttribute(su, 2)); rg.computeVertexNormals();
    seatsB.add(rg, { at: [cx, 0, cz], rot: [0, ry, 0], color: tint });
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3)); tg.setAttribute('uv', new THREE.Float32BufferAttribute(tu, 2)); tg.computeVertexNormals();
    structB.add(tg, { at: [cx, 0, cz], rot: [0, ry, 0], color: STR });
    // side walls (profile), roof slab with trusses, LED ribbon between tiers, floodlight strip under the roof edge
    const rot = (lx, ly, lz) => { const c = Math.cos(ry), sn = Math.sin(ry); return [cx + lx * c + lz * sn, ly, cz - lx * sn + lz * c]; };
    const prof = new THREE.Shape([[0, 0], [0, 1.5], [0.6, 1.5], [lowZ, lowTop], [lowZ, TIERS[1].y0], [TIERS[1].z0, TIERS[1].y0], [backZ, backY], [backZ, 16.8], [backZ + 0.6, 16.8], [backZ + 0.6, 0]].map(([a, b]) => new THREE.Vector2(a, b)));
    for (const ex of [-hl, hl]) structB.add(new THREE.ShapeGeometry(prof), { at: rot(ex, 0, 0), rot: [0, ry - Math.PI / 2, 0], color: DARK });
    const roofD = backZ + 0.6 - 3.2, rc = rot(0, 17.1, 3.2 + roofD / 2);
    structB.add(new THREE.BoxGeometry(L + 1, 0.5, roofD), { at: rc, rot: [0, ry, 0], color: 0x3a3f4b });
    for (let x = -hl + 4; x < hl; x += 8) structB.add(new THREE.BoxGeometry(0.35, 1.1, roofD - 0.5), { at: rot(x, 16.3, 3.4 + roofD / 2), rot: [0, ry, 0], color: 0x22252c });
    structB.add(new THREE.BoxGeometry(L, 1.0, 0.35), { at: rot(0, 16.6, 3.1), rot: [0, ry, 0], color: 0x1d2026 });
    glowB.add(new THREE.BoxGeometry(L - 2, 0.16, 0.3), { at: rot(0, 16.05, 3.6), rot: [0, ry, 0] });
    for (let x = -hl + 2; x < hl - 1; x += 3) glowB.add(new THREE.BoxGeometry(1.4, 0.22, 0.5), { at: rot(x, 15.95, 4.4), rot: [0, ry, 0] });
    glowB.add(new THREE.PlaneGeometry(L - 1, 0.55), { at: rot(0, lowTop + 0.95, lowZ - 0.02), rot: [0, ry + Math.PI, 0], color: pal === 'red' ? KITS[1].shirt : pal === 'blue' ? KITS[0].shirt : 0x29e0c0 });
  }
  const seats = new THREE.Mesh(seatsB.build(), stdMat(s, 0xffffff, { tex: { map: seatTex }, vertexColors: true, rough: 0.75, env: 0.4 }));
  const struct = new THREE.Mesh(structB.build(), stdMat(s, 0xffffff, { tex: pbrTex(s, 'concrete', { repeat: [1, 1] }), vertexColors: true, rough: 0.95, env: 0.3, side: THREE.DoubleSide }));
  scene.add(seats, struct);

  // Floodlight towers in the corners, big screens on the far corners.
  {
    const B = geoBuilder();
    for (const [x, z] of [[-(HL + 21), -(HW + 19)], [HL + 21, -(HW + 19)], [-(HL + 21), HW + 19], [HL + 21, HW + 19]]) {
      const ry = Math.atan2(-x, -z);
      B.add(new THREE.CylinderGeometry(0.45, 0.8, 36, 10), { at: [x, 18, z], color: 0x3b404b });
      B.add(new THREE.BoxGeometry(7.5, 4.6, 0.6), { at: [x, 37, z], rot: [0, ry, 0], color: 0x1d2026 });
      const c = Math.cos(ry), sn = Math.sin(ry);
      for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) {
        const lx = (i - 2) * 1.4, ly = 36 + (j - 1) * 1.35;
        glowB.add(new THREE.BoxGeometry(1.1, 1.0, 0.2), { at: [x + lx * c + 0.4 * sn, ly + 0.4, z - lx * sn + 0.4 * c], rot: [0, ry, 0] });
      }
      const halo = glowSprite(s, 0xfff0c8, 22, 0.75); halo.position.set(x + 1.5 * sn, 36.5, z + 1.5 * c); halo.material.fog = false; scene.add(halo);
    }
    for (const sx of [-1, 1]) { // screen frames
      const x = sx * (HL + 9), z = -(HW + 21), ry = Math.atan2(-x, -z) * 0.6;
      B.add(new THREE.BoxGeometry(11, 6.4, 0.5), { at: [x, 22, z], rot: [0, ry, 0], color: 0x15171c });
      B.add(new THREE.CylinderGeometry(0.3, 0.3, 4, 8), { at: [x - 3, 17.5, z - 0.6], color: 0x2a2e36 }); B.add(new THREE.CylinderGeometry(0.3, 0.3, 4, 8), { at: [x + 3, 17.5, z - 0.6], color: 0x2a2e36 });
    }
    const towers = new THREE.Mesh(B.build(), stdMat(s, 0xffffff, { vertexColors: true, rough: 0.55, metal: 0.4 }));
    scene.add(towers);
  }
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  glowMat.color.setScalar(4.5); // HDR so the strips and lamps bloom
  scene.add(new THREE.Mesh(glowB.build(), glowMat));

  // Big screens (one texture, both corners)
  {
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 288;
    const g2d = cv.getContext('2d', { willReadFrequently: true }); // CPU-backed: re-uploading it each clock tick stays cheap (a GPU canvas stalled ~250 ms)
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; s.track(tex);
    const B = geoBuilder({ white: [0, 0, 1, 1] });
    for (const sx of [-1, 1]) { const x = sx * (HL + 9), z = -(HW + 21), ry = Math.atan2(-x, -z) * 0.6; B.add(new THREE.PlaneGeometry(10.4, 5.85), { at: [x + Math.sin(ry) * 0.27, 22, z + Math.cos(ry) * 0.27], rot: [0, ry, 0] }); }
    const m = new THREE.MeshBasicMaterial({ map: tex, fog: false }); m.color.setScalar(1.35);
    scene.add(new THREE.Mesh(B.build(), m));
    let last = '';
    out.screen = (a, b, clock, big) => {
      const key = a + '|' + b + '|' + clock + '|' + big; if (key === last) return; last = key;
      const g = g2d;
      const gr = g.createLinearGradient(0, 0, 0, 288); gr.addColorStop(0, '#0a1230'); gr.addColorStop(1, '#03060f'); g.fillStyle = gr; g.fillRect(0, 0, 512, 288);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      if (big) {
        g.font = 'italic 900 120px system-ui, Arial, sans-serif'; g.fillStyle = '#ffd23d'; g.shadowColor = '#ff8a00'; g.shadowBlur = 24; g.fillText(big, 256, 130); g.shadowBlur = 0;
      } else {
        g.fillStyle = KITS[0].css; g.fillRect(24, 70, 150, 120); g.fillStyle = KITS[1].css; g.fillRect(338, 70, 150, 120);
        g.font = '900 46px system-ui, Arial, sans-serif'; g.fillStyle = '#fff'; g.fillText(KITS[0].name, 99, 130); g.fillText(KITS[1].name, 413, 130);
        g.font = '900 96px system-ui, Arial, sans-serif'; g.fillText(`${a}-${b}`, 256, 132);
      }
      g.font = '800 34px system-ui, Arial, sans-serif'; g.fillStyle = '#9fb4ff'; g.fillText(clock, 256, 240);
      g.fillStyle = 'rgba(0,0,0,0.3)'; for (let y = 0; y < 288; y += 3) g.fillRect(0, y, 512, 1);
      tex.needsUpdate = true;
    };
  }

  // ---------- Crowd: one instanced mesh; jumping, arm waving and the stadium wave run in the vertex shader ----------
  {
    const B = geoBuilder({ extra: ['aPart'] });
    // ~60 triangles per fan: tapered torso with shoulders, legs, low-poly head (hair coloured in the shader), two arms
    B.add(new THREE.CylinderGeometry(0.12, 0.15, 0.52, 5, 1, false), { at: [0, 0.6, 0], rot: [0, Math.PI / 5, 0], scale: [1, 1, 0.75], attrs: { aPart: 0 } });
    B.add(new THREE.CylinderGeometry(0.14, 0.13, 0.36, 5, 1, true), { at: [0, 0.2, 0.03], rot: [0, Math.PI / 5, 0], scale: [1, 1, 0.8], attrs: { aPart: 3 } });
    B.add(new THREE.IcosahedronGeometry(0.115, 0), { at: [0, 1.0, 0], scale: [0.95, 1.08, 1], attrs: { aPart: 1 } });
    for (const sx of [-1, 1]) B.add(new THREE.CylinderGeometry(0.05, 0.045, 0.46, 4, 1, true), { at: [sx * 0.2, 0.6, 0], attrs: { aPart: 4 } });
    const geo = B.build();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const U = { uTime: { value: 0 }, uExcite: { value: 0.1 }, uWaveT: { value: -1 }, uCheer: { value: 0 } };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = `uniform float uTime, uExcite, uWaveT, uCheer; attribute float aPart;
        float fanHash(vec3 p) { return fract(sin(dot(p.xz, vec2(12.9898, 78.233))) * 43758.5453); }\n` + sh.vertexShader
        .replace('#include <color_vertex>', `#include <color_vertex>
          float fh = fanHash(vec3(instanceMatrix[3]));
          vec3 skinC = mix(vec3(0.82, 0.52, 0.36), vec3(0.16, 0.08, 0.045), fract(fh * 7.13));
          vec3 hairC = mix(vec3(0.02, 0.015, 0.01), vec3(0.5, 0.32, 0.12), step(0.82, fract(fh * 3.7)));
          vColor.rgb = aPart < 0.5 ? instanceColor : aPart < 1.5 ? (position.y > 1.04 && position.z < 0.07 ? hairC : skinC) : aPart < 2.5 ? hairC : aPart < 3.5 ? vec3(0.06, 0.07, 0.09) : instanceColor * 0.92;`)
        .replace('#include <begin_vertex>', `vec3 transformed = vec3(position);
          vec3 ip = vec3(instanceMatrix[3]); float h = fanHash(ip);
          float ang = atan(ip.z, ip.x);
          float wd = mod(ang - uWaveT * 2.2 + 3.14159, 6.28318) - 3.14159;
          float wave = uWaveT > 0.0 ? exp(-wd * wd * 14.0) : 0.0;
          float side = ip.x * uCheer > 0.0 ? 1.0 : 0.25;
          float ex = clamp(uExcite * (uCheer != 0.0 ? side : 1.0) + wave, 0.0, 1.0);
          float raise = clamp(ex * (0.55 + h * 0.7) + step(0.94, h) * (0.5 + 0.5 * sin(uTime * 2.5 + h * 40.0)), 0.0, 1.0);
          float jump = max(0.0, sin(uTime * (7.0 + h * 4.0) + h * 30.0)) * (0.015 + ex * 0.3 * (0.4 + h * 0.6)) + wave * 0.3;
          if (aPart > 3.5) {
            float sx = sign(position.x); vec3 piv = vec3(sx * 0.2, 0.83, 0.0); vec3 d = transformed - piv;
            float a = sx * (raise * 2.7 + raise * sin(uTime * 9.0 + h * 12.0) * 0.3);
            float c = cos(a), s2 = sin(a); d.xy = vec2(c * d.x - s2 * d.y, s2 * d.x + c * d.y); transformed = piv + d;
          }
          if (aPart < 2.5 || aPart > 3.5) transformed.y += jump;
          transformed.x += sin(uTime * 1.3 + h * 20.0) * 0.03;`);
    };
    mat.customProgramCacheKey = () => 'pitchcrowd';
    const crowd = new THREE.InstancedMesh(geo, mat, fans.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
    const PAL = {
      blue: [0x1f5fe0, 0x1f5fe0, 0x4d8dff, 0xf4f6fb, 0x1f5fe0, 0x14161c, 0x8fb4ff],
      red: [0xd42029, 0xd42029, 0xff5560, 0xf4f6fb, 0xd42029, 0x14161c, 0xffb0b4],
      mix: [0x1f5fe0, 0xd42029, 0xf4f6fb, 0x14161c, 0xffc83a, 0x4d8dff, 0xff5560, 0x2a3346, 0x7a8191],
    };
    fans.forEach((f, i) => {
      const [cx, cz, ry] = f.stand, c = Math.cos(ry), sn = Math.sin(ry);
      p.set(cx + f.x * c + f.z * sn, f.y, cz - f.x * sn + f.z * c);
      const k = 0.9 + f.h * 0.22;
      m4.compose(p, q.setFromEuler(e.set(0, ry + Math.PI + (f.h - 0.5) * 0.5, 0)), sc.set(k, k, k));
      crowd.setMatrixAt(i, m4);
      let pal = PAL[f.pal];
      if (f.pal === 'mix') pal = (f.x * (f.stand[1] > 0 ? -1 : 1) > 0 ? PAL.red : PAL.blue).concat(PAL.mix); // home and away halves of the long stands
      crowd.setColorAt(i, col.set(pal[Math.floor(hash(i * 1.7 + 0.3) * pal.length)]));
    });
    crowd.frustumCulled = false;
    scene.add(crowd);
    out.crowd = { U, count: fans.length };
  }
  return out;
}
