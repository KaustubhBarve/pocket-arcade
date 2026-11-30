// Shared visual building blocks (look-and-controls.md V1–V5): sky dome, sun shadows, procedural canvas textures, glow sprites.
// Textures are drawn in the browser at load time; nothing is downloaded.
// Polished-look toolkit further down: skyShader, envFromSky, pbrTex, stdMat, waterMat (see the block comment there).

// Gradient sky sphere. Colours are hex numbers: top of the sky, horizon, below the horizon.
export function skyDome(s, top, horizon, bottom = horizon) {
  const { THREE } = s;
  const r = s.camera.far * 0.9;
  const geo = new THREE.SphereGeometry(r, 24, 12);
  const pos = geo.attributes.position, colors = new Float32Array(pos.count * 3);
  const cT = new THREE.Color(top), cH = new THREE.Color(horizon), cB = new THREE.Color(bottom), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / r;
    if (y >= 0) c.copy(cH).lerp(cT, Math.pow(y, 0.55));
    else c.copy(cH).lerp(cB, Math.min(1, -y * 4));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  mesh.renderOrder = -1;
  mesh.onBeforeRender = (ren, sc, cam) => mesh.position.copy(cam.position); // always centred on the camera
  s.scene.add(mesh);
  s.scene.background = null;
  if (s.scene.fog) s.scene.fog.color.set(horizon);
  mesh.setColors = (t, h, b = h) => {
    cT.set(t); cH.set(h); cB.set(b);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / r;
      if (y >= 0) c.copy(cH).lerp(cT, Math.pow(y, 0.55)); else c.copy(cH).lerp(cB, Math.min(1, -y * 4));
      geo.attributes.color.setXYZ(i, c.r, c.g, c.b);
    }
    geo.attributes.color.needsUpdate = true;
    if (s.scene.fog) s.scene.fog.color.set(h);
  };
  return mesh;
}

// Sun shadows that follow a focus point (one 1024 px map keeps phones fast).
// hq: true = soft PCF (radius) + map size tied to s.quality (2048 high, 1024 otherwise), texel-snapped to stop shimmer.
export function sunShadows(s, { size = 1024, extent = 40, far = 300, hq = false } = {}) {
  const { renderer, sun, THREE } = s;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // r187 removed PCFSoftShadowMap (it fell back to this with a warning)
  sun.castShadow = true;
  sun.shadow.mapSize.set(size, size);
  const c = sun.shadow.camera;
  c.left = c.bottom = -extent; c.right = c.top = extent; c.near = 1; c.far = far;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  let texel = 0;
  if (hq) {
    const apply = (q) => {
      const sz = q === 'high' ? 2048 : 1024;
      sun.shadow.mapSize.set(sz, sz);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      texel = (2 * extent) / sz;
      sun.shadow.radius = q === 'high' ? 2.5 : 1.5;
      sun.shadow.bias = -0.00015;
      sun.shadow.normalBias = texel * 1.2;
    };
    if (s.post) s.post.onQuality(apply); else apply('high');
  }
  s.scene.add(sun.target);
  const dir = sun.position.clone().normalize(), off = new THREE.Vector3(), r = new THREE.Vector3(), u = new THREE.Vector3(), p = new THREE.Vector3();
  return (x, y, z) => {
    if (s.sunDir) dir.copy(s.sunDir); // skyShader().setTime() moves the sun
    p.set(x, y, z);
    if (texel) { // snap the focus to whole shadow texels in light space
      r.set(0, 1, 0).cross(dir); if (r.lengthSq() < 1e-6) r.set(1, 0, 0); r.normalize(); u.copy(dir).cross(r);
      const a = Math.round(p.dot(r) / texel) * texel, b = Math.round(p.dot(u) / texel) * texel, d = p.dot(dir);
      p.copy(r).multiplyScalar(a).addScaledVector(u, b).addScaledVector(dir, d);
    }
    off.copy(dir).multiplyScalar(far * 0.45);
    sun.position.copy(p).add(off); sun.target.position.copy(p);
  };
}
// Mark meshes (or whole groups) as casting/receiving shadows.
export function shade(obj, cast = true, receive = true) {
  obj.traverse ? obj.traverse((o) => { if (o.isMesh) { o.castShadow = cast; o.receiveShadow = receive; } }) : Object.assign(obj, { castShadow: cast, receiveShadow: receive });
  return obj;
}

// Canvas texture from a draw function. repeat: [u, v].
export function canvasTex(s, w, h, draw, repeat = [1, 1]) {
  const { THREE } = s;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = Math.min(8, s.renderer.capabilities.getMaxAnisotropy());
  s.track(t);
  return t;
}

const rnd = (() => { let a = 12345; return () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296); })();
const hex = (c) => `#${c.toString(16).padStart(6, '0')}`;

// Speckled noise over a base colour: grass, asphalt, sand, concrete.
export function noiseTex(s, base, { spread = 18, dots = 5000, size = 256, repeat = [1, 1], streaks = 0 } = {}) {
  return canvasTex(s, size, size, (g, w, h) => {
    g.fillStyle = hex(base); g.fillRect(0, 0, w, h);
    for (let i = 0; i < dots; i++) {
      const v = (rnd() - 0.5) * spread;
      g.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v) / 100})`;
      g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2);
    }
    for (let i = 0; i < streaks; i++) { g.fillStyle = 'rgba(0,0,0,0.06)'; g.fillRect(0, rnd() * h, w, 1 + rnd() * 3); }
  }, repeat);
}

// Building facade: wall colour with a grid of windows (some lit).
export function windowsTex(s, wall = 0x9aa5b1, { cols = 4, rows = 4, glass = 0x8fb8d8, lit = 0.25 } = {}) {
  return canvasTex(s, 128, 128, (g, w, h) => {
    g.fillStyle = hex(wall); g.fillRect(0, 0, w, h);
    const cw = w / cols, rh = h / rows;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      g.fillStyle = rnd() < lit ? '#ffe9a8' : hex(glass);
      g.fillRect(i * cw + cw * 0.18, j * rh + rh * 0.2, cw * 0.64, rh * 0.55);
      g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(i * cw + cw * 0.18, j * rh + rh * 0.2, cw * 0.64, rh * 0.08);
    }
    g.fillStyle = 'rgba(0,0,0,0.15)'; for (let j = 0; j < rows; j++) g.fillRect(0, j * rh + rh * 0.86, w, rh * 0.06);
  });
}

// Soft round glow, shared by every glow sprite.
let glowCache = null;
export function glowSprite(s, color = 0xffffff, size = 4, opacity = 0.9) {
  const { THREE } = s;
  if (!glowCache || glowCache.s !== s) {
    glowCache = { s, tex: canvasTex(s, 64, 64, (g, w) => {
      const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, w);
    }) };
    glowCache.tex.colorSpace = THREE.SRGBColorSpace;
  }
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowCache.tex, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
  sp.scale.setScalar(size);
  return sp;
}

// ---------------------------------------------------------------------------------------------------------
// Polished-look toolkit (best with createScene(..., { post: {...} }), works without it too).
//   skyShader(s, opts)           shader sky: gradient, sun disc + halo, horizon glow, drifting clouds, stars
//   envFromSky(s, opts)          PMREM reflections from the sky (+ studio panels) -> scene.environment
//   pbrTex(s, kind, opts)        { map, normalMap, roughnessMap, emissiveMap? } drawn in the browser
//   stdMat(s, color, opts)       cached MeshStandard/Physical material, presets + rim light
//   waterMat(s, opts)            animated water (two scrolling normal layers, env reflections)
// ---------------------------------------------------------------------------------------------------------

// Tileable value noise on the unit square (period fx x fy cells; unequal periods give streaks).
function hash3(x, y, seed) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed + 1, 982451653);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(u, v, fx, fy, seed) {
  const x = u * fx, y = v * fy, ix = Math.floor(x), iy = Math.floor(y);
  let tx = x - ix, ty = y - iy; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
  const x0 = ((ix % fx) + fx) % fx, y0 = ((iy % fy) + fy) % fy, x1 = (x0 + 1) % fx, y1 = (y0 + 1) % fy;
  const a = hash3(x0, y0, seed), b = hash3(x1, y0, seed), c = hash3(x0, y1, seed), d = hash3(x1, y1, seed);
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}
function fbm(u, v, f, oct, seed, fy = f) {
  let sum = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < oct; o++) { sum += amp * vnoise(u, v, f, fy, seed + o * 17); norm += amp; f *= 2; fy *= 2; amp *= 0.5; }
  return sum / norm;
}
// Distance to the nearest random point on an n x n tileable grid (cell units) and that cell's id hash.
function worley(u, v, n, seed, out) {
  const x = u * n, y = v * n, ix = Math.floor(x), iy = Math.floor(y);
  let best = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = ((ix + i) % n + n) % n, cy = ((iy + j) % n + n) % n;
    const px = ix + i + hash3(cx, cy, seed), py = iy + j + hash3(cx, cy, seed + 7);
    const d = Math.hypot(px - x, py - y);
    if (d < best) { best = d; id = hash3(cx, cy, seed + 3); }
  }
  out.d = best; out.id = id;
  return out;
}
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const rgb = (c) => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
const mkCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

// Per-kind pixel recipes. Each sets o.h (height), o.l (brightness x base colour) or o.c (own colour), o.ro (roughness), o.e (emissive).
const W = { d: 0, id: 0 };
const KINDS = {
  asphalt: { base: 0x3a3c40, size: 512, normal: 2.2, px(u, v, o, k) {
    const big = fbm(u, v, 3, 4, k.seed), grain = hash3((u * 4096) | 0, (v * 4096) | 0, k.seed), mid = vnoise(u, v, 64, 64, k.seed + 2);
    o.l = 0.85 + (big - 0.5) * 0.45 + (grain - 0.5) * 0.28 + (mid - 0.5) * 0.12;
    o.h = grain * 0.35 + mid * 0.4; o.ro = 0.82 + (grain - 0.5) * 0.12 - (big - 0.5) * 0.2;
    if (grain > 0.94) { o.l += 0.45; o.h += 0.3; } // light aggregate stones
    const cx = Math.floor(u * 3), cy = Math.floor(v * 3), ph = hash3(cx, cy, k.seed + 9); // rectangular repair patches
    if (ph < 0.3) {
      const fx = u * 3 - cx, fy = v * 3 - cy, x0 = 0.1 + ph, y0 = 0.15 + hash3(cx, cy, k.seed + 4) * 0.3;
      if (fx > x0 && fx < x0 + 0.45 && fy > y0 && fy < y0 + 0.4) { o.l *= 0.7; o.ro = 0.65; o.h -= 0.1; }
    }
    const cr = Math.abs(fbm(u, v, 4, 5, k.seed + 5) - 0.5), gate = fbm(u, v, 2, 3, k.seed + 6);
    if (cr < 0.012 && gate > 0.52) { o.l *= 0.35; o.h -= 1.2 * (1 - cr / 0.012); o.ro = 0.95; }
  } },
  concrete: { base: 0x9c9a95, size: 256, normal: 1.4, px(u, v, o, k) {
    const big = fbm(u, v, 2, 5, k.seed), g = hash3((u * 2048) | 0, (v * 2048) | 0, k.seed);
    o.l = 0.92 + (big - 0.5) * 0.35 + (g - 0.5) * 0.08; o.h = big * 0.4 + g * 0.15; o.ro = 0.88 - (big - 0.5) * 0.15;
    if (g > 0.992) { o.l *= 0.6; o.h -= 0.5; }
    o.l *= 1 - 0.12 * sstep(0.58, 0.72, fbm(u, v, 3, 3, k.seed + 3)); // soft water stains
    const sx = (u * 2) % 1, sy = (v * 2) % 1;
    if (sx < 0.006 || sy < 0.006) { o.l *= 0.65; o.h -= 1; }
  } },
  grass: { base: 0x4c7a2c, size: 256, normal: 1.6, px(u, v, o, k) {
    const b = vnoise(u, v, 128, 32, k.seed), f = vnoise(u, v, 64, 64, k.seed + 1), big = fbm(u, v, 3, 4, k.seed + 2), dry = fbm(u, v, 2, 3, k.seed + 3);
    const g = hash3((u * 1024) | 0, (v * 1024) | 0, k.seed);
    o.l = 0.62 + b * 0.35 + f * 0.25 + (g - 0.5) * 0.25 + (big - 0.5) * 0.35; o.h = b * 0.6 + f * 0.4 + g * 0.3; o.ro = 0.9;
    const t = sstep(0.55, 0.75, dry);
    if (t > 0) o.c = [(k.c[0] * (1 - t) + 0.55 * t) * o.l, (k.c[1] * (1 - t) + 0.5 * t) * o.l, (k.c[2] * (1 - t) + 0.22 * t) * o.l];
  } },
  dirt: { base: 0x6e5137, size: 256, normal: 2.2, px(u, v, o, k) {
    const big = fbm(u, v, 3, 5, k.seed), g = hash3((u * 2048) | 0, (v * 2048) | 0, k.seed);
    o.l = 0.78 + (big - 0.5) * 0.5 + (g - 0.5) * 0.2; o.h = big * 0.6 + g * 0.2; o.ro = 0.95;
    worley(u, v, 14, k.seed + 4, W);
    if (W.d < 0.28 && W.id > 0.35) { const t = 1 - W.d / 0.28, l = (0.55 + t * 0.25) * (0.6 + W.id * 0.5); o.c = [0.5 * l, 0.46 * l, 0.4 * l]; o.h += t * 1.2; o.ro = 0.75; }
  } },
  brick: { base: 0x8e4a33, size: 256, normal: 2.6, px(u, v, o, k) {
    const rows = 8, cols = 4, y = v * rows, row = Math.floor(y), x = u * cols + (row % 2) * 0.5, col = Math.floor(x);
    const fx = x - col, fy = y - row, m = 0.07, edge = Math.min(fx * 2, (1 - fx) * 2, fy, 1 - fy); // mortar is ~equal width
    const id = hash3(((col % cols) + cols) % cols, row, k.seed), n = fbm(u, v, 16, 3, k.seed + 1), g = hash3((u * 1024) | 0, (v * 1024) | 0, k.seed);
    if (edge < m) { const l = 0.55 + g * 0.12; o.c = [l, l * 0.97, l * 0.92]; o.h = 0; o.ro = 0.95; return; }
    o.l = 0.72 + id * 0.45 + (n - 0.5) * 0.4 + (g - 0.5) * 0.15; o.h = sstep(m, m + 0.08, edge) * (0.8 + n * 0.3); o.ro = 0.85;
    if (id > 0.85) o.c = [k.c[0] * 0.6, k.c[1] * 0.6, k.c[2] * 0.65]; // the odd burnt brick
  } },
  metalPanel: { base: 0x8d949a, size: 256, normal: 2, px(u, v, o, k) {
    const fx = (u * 2) % 1, fy = (v * 2) % 1, seam = Math.min(fx, 1 - fx, fy, 1 - fy);
    const br = vnoise(u, v, 4, 256, k.seed), st = fbm(u, v, 3, 4, k.seed + 1);
    o.l = 0.85 + br * 0.15 - sstep(0.55, 0.8, st) * 0.25; o.ro = 0.32 + st * 0.3 + br * 0.08; o.h = br * 0.1;
    if (seam < 0.01) { o.l *= 0.4; o.h = -1; o.ro = 0.8; return; }
    const rx = (u * 16) % 1 - 0.5, ry = (Math.min(fy, 1 - fy) - 0.035) * 8, rd = Math.hypot(rx, ry); // rivets along the horizontal seams
    if (rd < 0.2) { o.h = 0.9 * Math.sqrt(1 - rd / 0.2); o.l = 0.95; o.ro = 0.4; }
  } },
  carPaint: { base: 0xb3121a, size: 256, normal: 0.25, px(u, v, o, k) { // orange-peel only; gloss comes from clearcoat
    o.h = vnoise(u, v, 48, 48, k.seed); o.l = 1; o.ro = 0.35;
  } },
  facade: { base: 0x8f8a82, size: 512, normal: 1.6, emissive: true, px(u, v, o, k) {
    const cols = k.cols || 4, rows = k.rows || 6, x = u * cols, y = v * rows, cx = Math.floor(x), cy = Math.floor(y), fx = x - cx, fy = y - cy;
    const g = hash3((u * 2048) | 0, (v * 2048) | 0, k.seed), n = fbm(u, v, 4, 4, k.seed);
    o.l = 0.9 + (n - 0.5) * 0.25 + (g - 0.5) * 0.1; o.h = n * 0.2; o.ro = 0.85;
    if (fy > 0.9) { o.l = 1.12; o.h = 0.8; return; } // floor ledge (canvas y runs down: ledge sits under each row)
    const wx = 0.16, wy0 = 0.18, wy1 = 0.82;
    if (fx > wx && fx < 1 - wx && fy > wy0 && fy < wy1) {
      const inner = Math.min(fx - wx, 1 - wx - fx, fy - wy0, wy1 - fy);
      if (inner < 0.03) { o.c = [0.16, 0.17, 0.18]; o.h = 0.2; o.ro = 0.4; return; } // frame
      const id = hash3(cx, cy, k.seed + 5), litF = k.lit ?? 0.35, lit = id < litF;
      const refl = 0.5 + 0.5 * (fy - wy0) / (wy1 - wy0); // sky reflection gradient
      o.c = [0.06 + 0.1 * refl, 0.1 + 0.12 * refl, 0.15 + 0.15 * refl];
      o.h = -0.6; o.ro = 0.06;
      if (lit) {
        const blind = fy < wy0 + (wy1 - wy0) * hash3(cx, cy, k.seed + 6) * 0.6;
        const warm = k.litC, t = (0.55 + 0.45 * id / litF) * (blind ? 0.45 : 1);
        o.e = [warm[0] * t, warm[1] * t, warm[2] * t]; o.c = [0.3 * t, 0.25 * t, 0.18 * t]; o.ro = 0.3;
      } else if (Math.abs(fx - 0.5) < 0.012) { o.c = [0.16, 0.17, 0.18]; o.h = 0.1; } // mullion
    }
  } },
  wood: { base: 0x8b5a33, size: 256, normal: 1.8, px(u, v, o, k) {
    const planks = 4, pv = v * planks, pi = Math.floor(pv), fy = pv - pi, id = hash3(pi, 0, k.seed);
    const warp = fbm(u, v, 2, 3, k.seed + pi);
    const grain = vnoise((u + id) % 1, v, 4, 128, k.seed + 1), rings = 0.5 + 0.5 * Math.sin((fy * 3 + warp * 6 + id * 10) * 6.283);
    o.l = 0.7 + id * 0.35 + grain * 0.2 + rings * 0.18; o.h = grain * 0.4 + rings * 0.3; o.ro = 0.65 + grain * 0.15;
    if (fy < 0.025 || fy > 0.975) { o.l *= 0.3; o.h = -1; }
    if ((u + id) % 1 < 0.006) { o.l *= 0.4; o.h = -0.8; } // plank end joint
  } },
  rock: { base: 0x7d776f, size: 256, normal: 3.2, px(u, v, o, k) {
    const r = 1 - Math.abs(fbm(u, v, 3, 6, k.seed) * 2 - 1), b = fbm(u, v, 6, 4, k.seed + 1), g = hash3((u * 2048) | 0, (v * 2048) | 0, k.seed);
    o.h = r * r * 1.4 + b * 0.4; o.l = 0.6 + r * 0.45 + (g - 0.5) * 0.15 + (b - 0.5) * 0.2; o.ro = 0.88 - r * 0.1;
    const li = 0.45 * sstep(0.55, 0.75, fbm(u, v, 2, 3, k.seed + 2)); // soft lichen tint
    o.c = [k.c[0] * (1 - li * 0.4) * o.l, k.c[1] * (1 - li * 0.1) * o.l, k.c[2] * (1 - li * 0.55) * o.l];
  } },
  sand: { base: 0xd4bd8e, size: 256, normal: 1.4, px(u, v, o, k) {
    const w = fbm(u, v, 2, 3, k.seed), g = hash3((u * 4096) | 0, (v * 4096) | 0, k.seed);
    const rip = 0.5 + 0.5 * Math.sin((v * 12 + w * 2.2 + u) * 6.283);
    o.h = rip * 0.7 + g * 0.2; o.l = 0.9 + rip * 0.1 + (g - 0.5) * 0.15 + (w - 0.5) * 0.15; o.ro = 0.95;
  } },
  water: { base: 0x0e3442, size: 256, normal: 1.2, px(u, v, o, k) {
    o.h = fbm(u, v, 4, 4, k.seed) + vnoise(u, v, 16, 6, k.seed + 1) * 0.35; o.l = 1; o.ro = 0.05;
  } },
};

// Bakes a kind once per page (canvases cached), then pbrTex wraps them in textures per scene.
const bakeCache = new Map();
function bake(kind, opts) {
  const K = KINDS[kind];
  if (!K) throw new Error('pbrTex: unknown kind ' + kind);
  const key = kind + JSON.stringify(opts);
  if (bakeCache.has(key)) return bakeCache.get(key);
  const n = opts.size || K.size, N = n * n, base = rgb(opts.color ?? K.base);
  const k = { seed: opts.seed ?? 1, c: base, cols: opts.cols, rows: opts.rows, lit: opts.lit, litC: rgb(opts.litColor ?? 0xffc477) };
  const H = new Float32Array(N), cvs = { map: mkCanvas(n, n), normalMap: mkCanvas(n, n), roughnessMap: mkCanvas(n, n) };
  if (K.emissive) cvs.emissiveMap = mkCanvas(n, n);
  const img = {}; for (const c in cvs) img[c] = cvs[c].getContext('2d').createImageData(n, n);
  const o = {};
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, j = i * 4;
    o.h = 0; o.l = 1; o.c = null; o.ro = 0.8; o.e = null;
    K.px((x + 0.5) / n, (y + 0.5) / n, o, k);
    const c = o.c || base, l = o.c ? 1 : o.l;
    H[i] = o.h;
    const a = img.map.data; a[j] = c[0] * l * 255; a[j + 1] = c[1] * l * 255; a[j + 2] = c[2] * l * 255; a[j + 3] = 255;
    const r = img.roughnessMap.data; r[j] = r[j + 1] = r[j + 2] = o.ro * 255; r[j + 3] = 255;
    if (img.emissiveMap) { const e = img.emissiveMap.data, ee = o.e || [0, 0, 0]; e[j] = ee[0] * 255; e[j + 1] = ee[1] * 255; e[j + 2] = ee[2] * 255; e[j + 3] = 255; }
  }
  // Sobel normal map from the height field (OpenGL convention, wraps for tiling).
  const st = (opts.normal ?? 1) * K.normal * (n / 256), nd = img.normalMap.data, at = (x, y) => H[((y + n) % n) * n + ((x + n) % n)];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const gx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
    const gy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
    let nx = -gx * st * 0.125, ny = gy * st * 0.125; const il = 1 / Math.hypot(nx, ny, 1); nx *= il; ny *= il;
    const j = (y * n + x) * 4;
    nd[j] = (nx * 0.5 + 0.5) * 255; nd[j + 1] = (ny * 0.5 + 0.5) * 255; nd[j + 2] = (il * 0.5 + 0.5) * 255; nd[j + 3] = 255;
  }
  for (const c in cvs) cvs[c].getContext('2d').putImageData(img[c], 0, 0);
  bakeCache.set(key, cvs);
  return cvs;
}

// Procedural PBR set. kind: asphalt concrete grass dirt brick metalPanel carPaint facade wood rock sand water.
// opts: { repeat: [u, v], color (base hex), size (px), seed, normal (strength x), facade only: cols, rows, lit (0..1), litColor }
export function pbrTex(s, kind, opts = {}) {
  const { THREE } = s;
  const { repeat = [1, 1], ...bakeOpts } = opts;
  const cvs = bake(kind, bakeOpts), out = {};
  for (const name in cvs) {
    const t = new THREE.CanvasTexture(cvs[name]);
    t.colorSpace = name === 'map' || name === 'emissiveMap' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
    t.anisotropy = Math.min(8, s.renderer.capabilities.getMaxAnisotropy());
    out[name] = s.track(t);
  }
  return out;
}

// Cached PBR material. opts: { rough, metal, tex (pbrTex set), preset, clearcoat, glow, rim, rimPower, normalScale, env, ...any material prop }
// presets: carPaint (clearcoat over flake-free metallic paint), chrome, glass (dark glossy, opaque), rubber, plastic, glow (emissive, blooms).
// glow: emissive intensity (>1 blooms under post). rim: hex colour of a fresnel rim light (characters).
const PRESETS = {
  carPaint: { rough: 0.38, metal: 0.55, clearcoat: 1, clearcoatRoughness: 0.04, env: 2.2 }, // stylised: stronger reflections than physical
  chrome: { rough: 0.06, metal: 1 },
  glass: { rough: 0.02, metal: 0, clearcoat: 1, clearcoatRoughness: 0, env: 1.6 },
  rubber: { rough: 0.92, metal: 0 },
  plastic: { rough: 0.42, metal: 0 },
  glow: { rough: 0.5, metal: 0, glow: 4 },
};
const matCaches = new WeakMap();
export function stdMat(s, color = 0xffffff, opts = {}) {
  const { THREE } = s;
  if (!matCaches.has(s)) matCaches.set(s, new Map());
  const cache = matCaches.get(s);
  const key = color + JSON.stringify(opts, (k, v) => (k === 'tex' && v ? Object.values(v).map((t) => t.uuid).join() : v && v.isTexture ? v.uuid : v));
  if (cache.has(key)) return cache.get(key);
  const { rough = 0.6, metal = 0, tex, preset, glow, rim, rimPower = 2.5, normalScale, env, clearcoat, clearcoatRoughness, ...rest } = { ...PRESETS[opts.preset], ...opts };
  const P = { color, roughness: rough, metalness: metal, ...rest };
  if (tex) { Object.assign(P, tex); if (tex.emissiveMap && P.emissive === undefined) { P.emissive = 0xffffff; P.emissiveIntensity = glow ?? 2.5; } }
  if (glow && !(tex && tex.emissiveMap)) { P.emissive = color; P.emissiveIntensity = glow; }
  if (env !== undefined) P.envMapIntensity = env;
  const m = clearcoat ? new THREE.MeshPhysicalMaterial({ ...P, clearcoat, clearcoatRoughness: clearcoatRoughness ?? 0.05 }) : new THREE.MeshStandardMaterial(P);
  if (normalScale !== undefined) m.normalScale.setScalar(normalScale);
  if (rim) { // fresnel rim light: characters read clearly against busy backgrounds
    const rimColor = { value: new THREE.Color(rim) }, rimPow = { value: rimPower };
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uRimColor = rimColor; sh.uniforms.uRimPow = rimPow;
      sh.fragmentShader = 'uniform vec3 uRimColor; uniform float uRimPow;\n' + sh.fragmentShader.replace('#include <opaque_fragment>',
        'outgoingLight += uRimColor * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), uRimPow);\n#include <opaque_fragment>');
    };
    m.customProgramCacheKey = () => 'rim';
  }
  m.userData.shared = true;
  cache.set(key, s.track(m));
  return m;
}

// Animated water: two normal layers scrolling against each other; reflections come from scene.environment (envFromSky).
// opts: { color, rough, repeat: [u, v], speed, normal (scale) }. Time advances by itself.
export function waterMat(s, { color = 0x0b3140, rough = 0.06, repeat = [6, 6], speed = 1, normal = 0.7 } = {}) {
  const { THREE } = s;
  const tex = pbrTex(s, 'water', { repeat });
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, normalMap: tex.normalMap, envMapIntensity: 1.3 });
  m.normalScale.setScalar(normal);
  const uT = { value: 0 };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWaterT = uT;
    sh.fragmentShader = 'uniform float uWaterT;\n' + sh.fragmentShader.replace('#include <normal_fragment_maps>', `
      vec3 wn1 = texture2D(normalMap, vNormalMapUv + uWaterT * vec2(0.021, 0.013)).xyz * 2.0 - 1.0;
      vec3 wn2 = texture2D(normalMap, vNormalMapUv * 1.63 + uWaterT * vec2(-0.017, 0.024)).xyz * 2.0 - 1.0;
      vec3 mapN = normalize(vec3(wn1.xy + wn2.xy, wn1.z * wn2.z));
      mapN.xy *= normalScale;
      normal = normalize(tbn * mapN);`);
  };
  m.customProgramCacheKey = () => 'water';
  m.onBeforeRender = () => { uT.value = ((performance.now() / 1000) * speed) % 1000; };
  return s.track(m);
}

// Tileable fbm noise texture (R and G = two scales) used by the sky clouds.
let cloudCvs = null;
function cloudNoise(s) {
  const { THREE } = s;
  if (!cloudCvs) {
    const n = 256, cv = mkCanvas(n, n), g = cv.getContext('2d'), img = g.createImageData(n, n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const j = (y * n + x) * 4, u = x / n, v = y / n;
      img.data[j] = fbm(u, v, 4, 5, 3) * 255; img.data[j + 1] = fbm(u, v, 8, 4, 11) * 255; img.data[j + 2] = 0; img.data[j + 3] = 255;
    }
    g.putImageData(img, 0, 0); cloudCvs = cv;
  }
  const t = new THREE.CanvasTexture(cloudCvs);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace;
  return s.track(t);
}

const SKY_VERT = `varying vec3 vDir;
void main() { vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = vec4(p.xy, p.w * 0.999999, p.w); }`;
const SKY_FRAG = `uniform vec3 uTop, uHorizon, uBottom, uSunDir, uSunColor, uCloudColor, uCloudShade;
uniform float uSunSize, uDisc, uHaze, uClouds, uStars, uTime; uniform sampler2D tNoise; varying vec3 vDir;
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
void main() {
  vec3 d = normalize(vDir); float y = d.y, sd = max(dot(d, uSunDir), 0.0);
  vec3 col = y > 0.0 ? mix(uHorizon, uTop, pow(y, 0.45)) : mix(uHorizon, uBottom, clamp(-y * 5.0, 0.0, 1.0));
  col += uSunColor * (exp(-abs(y) * 8.0) * (0.06 + 0.4 * pow(sd, 5.0)) + pow(sd, 48.0) * 0.5 + pow(sd, 6.0) * 0.12) * uHaze;
  if (uStars > 0.0 && y > 0.0) {
    float h = hash(floor(d * 300.0));
    col += step(0.9982, h) * (0.6 + 0.4 * sin(uTime * 2.0 + h * 400.0)) * uStars * smoothstep(0.0, 0.25, y) * 3.0;
  }
  float cov = 0.0;
  if (uClouds > 0.0 && y > 0.0) {
    vec2 uv = d.xz / (y + 0.15) * 0.16, w = uTime * vec2(0.0035, 0.0012);
    float n = texture2D(tNoise, uv + w).r * 0.65 + texture2D(tNoise, uv * 2.3 - w * 1.7).g * 0.35;
    float n2 = texture2D(tNoise, uv + w + uSunDir.xz * 0.03).r * 0.65 + texture2D(tNoise, uv * 2.3 - w * 1.7 + uSunDir.xz * 0.069).g * 0.35;
    cov = smoothstep(1.0 - uClouds, 1.0 - uClouds + 0.3, n) * smoothstep(0.0, 0.2, y);
    float lit = clamp(0.6 + (n - n2) * 5.0, 0.0, 1.3);
    vec3 cc = mix(uCloudShade, uCloudColor, lit) + uSunColor * pow(sd, 10.0) * 1.2 * (1.0 - cov);
    col = mix(col, cc, cov * 0.94);
  }
  col += uSunColor * smoothstep(cos(uSunSize), cos(uSunSize * 0.75), dot(d, uSunDir)) * uDisc * (1.0 - cov * 0.9);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Time-of-day keys: hour, top, horizon, bottom, sun colour, sun intensity, hemi intensity, stars.
const DAY = [
  [0, 0x02050d, 0x0c1530, 0x04060b, 0x9fb4ff, 0.6, 0.45, 1],
  [5, 0x0a1230, 0x3b3658, 0x0a0c14, 0x9fb4ff, 0.4, 0.4, 0.7],
  [6.5, 0x2c4e8e, 0xffa66e, 0x3a3436, 0xffb27a, 1.4, 0.8, 0],
  [9, 0x2f6bcc, 0xbcdcff, 0x5e6a72, 0xfff1dc, 2.4, 1.0, 0],
  [12, 0x2563c9, 0xcde5ff, 0x5e6a72, 0xffffff, 2.8, 1.1, 0],
  [16, 0x2f63bd, 0xd9e6f2, 0x5e6a72, 0xfff0d8, 2.4, 1.0, 0],
  [18, 0x3a4f8f, 0xffb680, 0x4a3c3c, 0xffa463, 1.8, 0.7, 0],
  [19.2, 0x1c2352, 0xff7d55, 0x2a2030, 0xff6b3d, 1.0, 0.5, 0.2],
  [20.5, 0x060a1d, 0x28284a, 0x05070d, 0x9fb4ff, 0.6, 0.45, 0.9],
  [24, 0x02050d, 0x0c1530, 0x04060b, 0x9fb4ff, 0.6, 0.45, 1],
];

function skyUniforms(THREE, opts, noise) {
  const C = (c) => new THREE.Color(c);
  return {
    uTop: { value: C(opts.top ?? 0x2563c9) }, uHorizon: { value: C(opts.horizon ?? 0xcde5ff) }, uBottom: { value: C(opts.bottom ?? 0x5e6a72) },
    uSunDir: { value: new THREE.Vector3(...(opts.sun || [0.4, 0.5, 0.3])).normalize() }, uSunColor: { value: C(opts.sunColor ?? 0xfff3e0) },
    uCloudColor: { value: C(opts.cloudColor ?? 0xffffff) }, uCloudShade: { value: C(opts.cloudShade ?? 0x8a97ab) },
    uSunSize: { value: opts.sunSize ?? 0.035 }, uDisc: { value: 18 }, uHaze: { value: opts.haze ?? 1 }, uClouds: { value: opts.clouds ?? 0 },
    uStars: { value: opts.stars ?? 0 }, uTime: { value: 0 }, tNoise: { value: noise },
  };
}
const skyMaterial = (THREE, U) => new THREE.ShaderMaterial({ vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms: U, side: THREE.BackSide, depthWrite: false, fog: false });

// Shader sky dome. opts: { top, horizon, bottom (hex), sun: [x,y,z] direction, sunColor, sunSize (rad), haze (0..2),
// clouds (0 none..1 overcast), cloudColor, cloudShade, stars (0..1), time (hour 0..24: drives colours, s.sun, s.hemi), hemi (x) }.
// Fog colour follows the horizon. Returns the mesh with setColors(top, horizon, bottom), setSun([x,y,z], color?),
// setTime(hour), uniforms. Sets s.sky and s.sunDir (sunShadows follows it).
export function skyShader(s, opts = {}) {
  const { THREE } = s;
  const U = skyUniforms(THREE, opts, cloudNoise(s));
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), skyMaterial(THREE, U));
  mesh.frustumCulled = false;
  mesh.renderOrder = 1e6; // drawn after opaque geometry so covered pixels are skipped by the depth test
  mesh.onBeforeRender = () => { U.uTime.value = (performance.now() / 1000) % 10000; };
  s.scene.add(mesh);
  s.scene.background = null;
  s.sky = mesh;
  s.sunDir = U.uSunDir.value;
  const fogSync = () => { if (s.scene.fog) s.scene.fog.color.copy(U.uHorizon.value); };
  const syncSun = () => { s.sun.position.copy(U.uSunDir.value).multiplyScalar(100); };
  fogSync(); syncSun();
  mesh.uniforms = U;
  mesh.setColors = (t, h, b = h) => { U.uTop.value.set(t); U.uHorizon.value.set(h); U.uBottom.value.set(b); fogSync(); };
  mesh.setSun = (dir, color) => { U.uSunDir.value.set(...dir).normalize(); if (color !== undefined) U.uSunColor.value.set(color); syncSun(); };
  let envHour = null;
  const ca = new THREE.Color(), cb = new THREE.Color();
  mesh.setTime = (hour) => {
    hour = ((hour % 24) + 24) % 24;
    let i = 0; while (DAY[i + 1][0] < hour) i++;
    const a = DAY[i], b = DAY[i + 1], t = (hour - a[0]) / (b[0] - a[0]), lf = (x, y) => x + (y - x) * t;
    const lc = (out, x, y) => out.copy(ca.set(x)).lerp(cb.set(y), t);
    lc(U.uTop.value, a[1], b[1]); lc(U.uHorizon.value, a[2], b[2]); lc(U.uBottom.value, a[3], b[3]); lc(U.uSunColor.value, a[4], b[4]);
    U.uStars.value = lf(a[7], b[7]) * (opts.stars ?? 1);
    const ang = ((hour - 6) / 12) * Math.PI, day = Math.sin(ang) > -0.05;
    const dir = new THREE.Vector3(Math.cos(ang), Math.sin(ang) * 0.85, 0.45);
    if (!day) dir.multiplyScalar(-1); // moon opposite the sun
    dir.y = Math.max(dir.y, 0.04); U.uSunDir.value.copy(dir.normalize());
    U.uDisc.value = day ? 18 : 2.5; U.uSunSize.value = day ? (opts.sunSize ?? 0.035) : 0.02;
    s.sun.color.copy(U.uSunColor.value); s.sun.intensity = lf(a[5], b[5]);
    s.hemi.intensity = lf(a[6], b[6]) * (opts.hemi ?? 1);
    s.hemi.color.copy(U.uTop.value).lerp(U.uHorizon.value, 0.6); s.hemi.groundColor.copy(U.uBottom.value);
    syncSun(); fogSync();
    if (s.env && (envHour === null || Math.abs(hour - envHour) > 0.25)) { envHour = hour; s.env.update(); }
  };
  if (opts.time !== undefined) mesh.setTime(opts.time);
  return mesh;
}

// Image-based lighting from the current sky: PMREM of the sky dome plus a few bright studio panels that give glossy
// paint and chrome crisp highlight streaks. Sets scene.environment (MeshStandard/Physical only). Call env.update()
// after big sky changes (skyShader().setTime() does it). Works without skyShader (gradient from the fog colour).
// opts: { intensity, panels: true }. Sets s.env. Tip: lower s.hemi.intensity (~0.3) once the env lights the scene.
export function envFromSky(s, { intensity = 1, panels = true } = {}) {
  const { THREE, renderer, scene } = s;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  let skyMat = s.sky && s.sky.material;
  if (!skyMat) {
    const h = scene.fog ? scene.fog.color.getHex() : 0xcde5ff;
    skyMat = s.track(skyMaterial(THREE, skyUniforms(THREE, { horizon: h, top: new THREE.Color(h).multiplyScalar(0.6).getHex(), bottom: new THREE.Color(h).multiplyScalar(0.4).getHex() }, null)));
  }
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), skyMat);
  dome.frustumCulled = false;
  envScene.add(dome);
  const lamps = [];
  if (panels) { // brightness follows the sky (see update) so night scenes stay dark
    const pg = new THREE.PlaneGeometry(1, 1);
    const add = (w, h, pos, k) => {
      const m = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, fog: false }));
      m.scale.set(w, h, 1); m.position.set(...pos); m.lookAt(0, 0, 0); envScene.add(m); lamps.push([m.material.color, k]);
    };
    add(14, 3, [0, 9, 0.01], 3);   // long overhead strip
    add(16, 1.2, [0, 1.6, -10], 2.5); // low horizon strips: crisp reflection lines along car flanks
    add(16, 1.2, [0, 1.6, 10], 2.5);
    add(6, 2.2, [-9, 3, 4], 2);    // side softboxes
    add(5, 1.6, [8, 2.5, -6], 1.6);
  }
  let rt = null;
  const env = {
    get texture() { return rt.texture; },
    update() {
      const U = skyMat.uniforms, lum = Math.max(U.uHorizon.value.r * 0.3 + U.uHorizon.value.g * 0.6 + U.uHorizon.value.b * 0.1, 0.02);
      lamps.forEach(([c, k]) => c.setScalar(k * lum));
      const next = pmrem.fromScene(envScene, 0, 0.1, 50, { size: 128 });
      if (rt) rt.dispose();
      rt = next;
      scene.environment = rt.texture;
      scene.environmentIntensity = intensity;
    },
    dispose() {
      if (rt) rt.dispose();
      pmrem.dispose();
      envScene.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); if (o.material !== skyMat) o.material.dispose(); } });
    },
  };
  env.update();
  s.env = s.track(env);
  return env;
}
