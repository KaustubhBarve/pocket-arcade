// Bow Duel painted look: time-of-day palettes, layered backdrops pre-rendered to canvases, stone towers,
// and chunky illustrated archers drawn over the verlet skeleton. Everything is procedural Canvas 2D.
import { mulberry32 } from '../../lib/rng.js';
import { BONES } from './logic.js';

// One palette per wave (cycled). Boss waves land on night.
export const TOD = [
  { id: 'morning', sky: ['#4c7cc2', '#a3c6ea', '#ffe2bd'], sun: [0.2, 0.34], sunCol: '#fff6dc', glow: '#ffd6a0', rays: 0.55, far: ['#93a7c8', '#7a8fb4'], hills: ['#718f8a', '#577970'], tree: '#3a5944', haze: '#e9edf2', ground: ['#77a24a', '#4f7834'], dirt: ['#6f5239', '#3c2b1f'], stone: '#a9a39b', light: '#fff1d6', shade: '#243049', snow: true, fx: 'pollen', mist: 0.45, birds: true },
  { id: 'noon', sky: ['#2869c9', '#6cb0ec', '#d2ebf9'], sun: [0.74, 0.14], sunCol: '#ffffff', glow: '#fff3cc', rays: 0.3, far: ['#7f9ac0', '#6a86b0'], hills: ['#5f9172', '#4a7a5b'], tree: '#2e5636', haze: '#dde9f4', ground: ['#80ad4c', '#577f35'], dirt: ['#735439', '#42301f'], stone: '#b3ada4', light: '#fffbe8', shade: '#223048', snow: true, fx: 'pollen', mist: 0.2, birds: true },
  { id: 'golden', sky: ['#36508e', '#dc8b66', '#ffd28a'], sun: [0.8, 0.5], sunCol: '#fff2c8', glow: '#ffac58', rays: 0.9, far: ['#9c7392', '#80607f'], hills: ['#7d6b5a', '#625646'], tree: '#3e3a2b', haze: '#ffd5a6', ground: ['#99a046', '#646d2f'], dirt: ['#6d4b32', '#3b281b'], stone: '#bea288', light: '#ffd9a0', shade: '#3a2440', snow: false, fx: 'pollen', mist: 0.35, birds: true },
  { id: 'dusk', sky: ['#1b1e4a', '#6d3b70', '#ff8f64'], sun: [0.46, 0.66], sunCol: '#ffd4a6', glow: '#ff7a52', rays: 0.65, far: ['#5a426e', '#48365a'], hills: ['#403654', '#342c46'], tree: '#22212f', haze: '#c47c88', ground: ['#56603e', '#363f29'], dirt: ['#43302b', '#241918'], stone: '#968999', light: '#ffb48a', shade: '#1a1230', snow: false, fx: 'fireflies', mist: 0.45 },
  { id: 'night', sky: ['#050818', '#121c44', '#2e4276'], sun: [0.76, 0.18], sunCol: '#f6f2de', glow: '#9fb4ff', rays: 0.15, moon: true, stars: true, far: ['#283460', '#1e294d'], hills: ['#1d2b42', '#172337'], tree: '#0e1826', haze: '#3c5184', ground: ['#35503f', '#21332a'], dirt: ['#2b2331', '#16121c'], stone: '#77809c', light: '#bcccff', shade: '#080a1c', snow: true, fx: 'fireflies', mist: 0.4 },
];

// ---------- colour helpers ----------
const hx = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
export function mix(a, b, t) {
  const A = hx(a), B = hx(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
export const rgba = (h, a) => { const [r, g, b] = hx(h); return `rgba(${r},${g},${b},${a})`; };
const OUT = '#1b1420';

function layer(wCss, hCss, k) {
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.ceil(wCss * k)); cv.height = Math.max(1, Math.ceil(hCss * k));
  const g = cv.getContext('2d'); g.scale(k, k);
  return { cv, g };
}

function ridge(r, x0, x1, base, amp, rough = 0.52, n = 7) {
  const N = 1 << n, ys = new Float32Array(N + 1);
  ys[0] = r() * amp; ys[N] = r() * amp;
  let sc = amp * 0.6;
  for (let step = N; step > 1; step >>= 1, sc *= rough) {
    const h = step >> 1;
    for (let i = h; i < N; i += step) ys[i] = (ys[i - h] + ys[i + h]) / 2 + (r() - 0.5) * 2 * sc;
  }
  return Array.from(ys, (y, i) => [x0 + ((x1 - x0) * i) / N, base - Math.max(amp * 0.08, y)]);
}

function pine(g, x, y, h, dark, lit, sunLeft) {
  const w = h * 0.36;
  for (let i = 0; i < 3; i++) {
    const ty = y - h * (0.35 + i * 0.25), by = y - h * (0.05 + i * 0.22), ww = w * (1 - i * 0.22);
    g.fillStyle = dark; g.beginPath(); g.moveTo(x - ww, by); g.lineTo(x, ty - h * 0.12); g.lineTo(x + ww, by); g.fill();
    g.fillStyle = lit; g.beginPath(); g.moveTo(x, ty - h * 0.12); g.lineTo(x + (sunLeft ? -ww : ww), by); g.lineTo(x + (sunLeft ? -ww * 0.2 : ww * 0.2), by); g.fill();
  }
}
function bush(g, r, x, y, s, dark, lit, sunLeft) {
  g.fillStyle = dark;
  for (let i = 0; i < 5; i++) { g.beginPath(); g.arc(x + (r() - 0.5) * s * 1.4, y - s * 0.5 - r() * s * 0.6, s * (0.45 + r() * 0.3), 0, 7); g.fill(); }
  g.fillStyle = lit;
  for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(x + (sunLeft ? -1 : 1) * s * (0.2 + r() * 0.3), y - s * 0.75 - r() * s * 0.4, s * (0.22 + r() * 0.15), 0, 7); g.fill(); }
}

// Mountain range on its own canvas so haze can be laid on with source-atop.
function mountains(L, W, H, x0, pts, col, P, sunX, snowLine, hazeAmt) {
  const t = layer(W, H, L.k), g = t.g;
  g.translate(-x0, 0);
  const top = Math.min(...pts.map((p) => p[1])), base = H;
  const path = new Path2D(); path.moveTo(pts[0][0], base);
  for (const [x, y] of pts) path.lineTo(x, y);
  path.lineTo(pts[pts.length - 1][0], base); path.closePath();
  const gr = g.createLinearGradient(0, top, 0, base);
  gr.addColorStop(0, col); gr.addColorStop(1, mix(col, P.haze, 0.5));
  g.fillStyle = gr; g.fill(path);
  g.save(); g.clip(path);
  // classic half-shaded peaks: from every local peak, the side away from the sun falls into shade
  for (let i = 2; i < pts.length - 2; i++) {
    const [px, py] = pts[i];
    if (!(py <= pts[i - 1][1] && py <= pts[i + 1][1] && py <= pts[i - 2][1] && py <= pts[i + 2][1])) continue;
    const dir = sunX < px ? 1 : -1, h = base - py;
    g.fillStyle = rgba(P.shade, 0.2);
    g.beginPath(); g.moveTo(px, py);
    for (let j = i; j >= 0 && j < pts.length && Math.abs(pts[j][0] - px) < h * 1.2; j += dir) g.lineTo(pts[j][0], pts[j][1]);
    g.lineTo(px + dir * h * 1.2, base); g.lineTo(px + dir * h * 0.15, base); g.closePath(); g.fill();
  }
  if (snowLine) {
    g.fillStyle = mix('#ffffff', P.haze, 0.25);
    g.beginPath(); g.moveTo(pts[0][0], snowLine);
    pts.forEach(([x, y], i) => g.lineTo(x, Math.max(y, Math.min(snowLine + (i % 3) * 5 - 2, y + 10 + (i % 2) * 6))));
    g.lineTo(pts[pts.length - 1][0], snowLine); g.lineTo(pts[pts.length - 1][0], 0); g.lineTo(pts[0][0], 0); g.fill();
  }
  g.restore();
  g.strokeStyle = rgba(P.light, 0.35); g.lineWidth = 1.2; g.beginPath();
  for (let i = 1; i < pts.length; i++) { const [ax, ay] = pts[i - 1], [bx, by] = pts[i]; if ((sunX < bx) === (by < ay)) { g.moveTo(ax, ay); g.lineTo(bx, by); } }
  g.stroke();
  g.globalCompositeOperation = 'source-atop';
  const hz = g.createLinearGradient(0, top, 0, base);
  hz.addColorStop(0, rgba(P.haze, hazeAmt * 0.4)); hz.addColorStop(1, rgba(P.haze, Math.min(1, hazeAmt * 1.4)));
  g.fillStyle = hz; g.fillRect(x0, 0, W, H);
  L.g.drawImage(t.cv, x0, 0, W, H);
}

function hills(L, r, W, H, x0, base, amp, col, tree, P, sunX, treeSize, density, hazeAmt) {
  const t = layer(W, H, L.k), g = t.g;
  g.translate(-x0, 0);
  const ph = [r() * 6, r() * 6, r() * 6];
  const yAt = (x) => base - amp * (0.55 + 0.25 * Math.sin(x * 0.006 + ph[0]) + 0.15 * Math.sin(x * 0.017 + ph[1]) + 0.05 * Math.sin(x * 0.05 + ph[2]));
  const path = new Path2D(); path.moveTo(x0, H);
  for (let x = x0; x <= x0 + W + 8; x += 8) path.lineTo(x, yAt(x));
  path.lineTo(x0 + W + 8, H); path.closePath();
  const gr = g.createLinearGradient(0, base - amp, 0, H);
  gr.addColorStop(0, col); gr.addColorStop(1, mix(col, P.shade, 0.3));
  g.fillStyle = gr; g.fill(path);
  const sunLeft = sunX < x0 + W / 2, lit = mix(tree, P.light, 0.28);
  for (let x = x0; x < x0 + W; x += (6 + r() * 26) / density) {
    if (Math.sin(x * 0.011 + ph[1]) < -0.35) continue; // clearings
    const y = yAt(x) + 2 + r() * 6, s = treeSize * (0.6 + r() * 0.7);
    if (r() < 0.6) pine(g, x, y, s * 2.2, tree, lit, sunLeft); else bush(g, r, x, y, s, tree, lit, sunLeft);
  }
  g.globalCompositeOperation = 'source-atop';
  const hz = g.createLinearGradient(0, base - amp * 1.5, 0, H);
  hz.addColorStop(0, rgba(P.haze, hazeAmt * 0.35)); hz.addColorStop(1, rgba(P.haze, Math.min(1, hazeAmt * 1.3)));
  g.fillStyle = hz; g.fillRect(x0, 0, W, H);
  L.g.drawImage(t.cv, x0, 0, W, H);
}

// Screen-space backdrop: far = sky, sun, mountains, distant hills; mid = near tree line + mist.
// G is the screen y of the battlefield ground at the base camera.
export function buildBackdrop(W, H, dpr, P, seed, G) {
  const r = mulberry32(seed);
  const mF = Math.round(W * 0.08), mM = Math.round(W * 0.3);
  const far = layer(W + 2 * mF, H, dpr); far.m = mF; far.k = dpr;
  const g = far.g; g.translate(mF, 0);
  const x0 = -mF, FW = W + 2 * mF, horizon = G - H * 0.12;
  const sky = g.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, P.sky[0]); sky.addColorStop(0.6, P.sky[1]); sky.addColorStop(1, P.sky[2]);
  g.fillStyle = sky; g.fillRect(x0, 0, FW, H);
  if (P.stars) for (let i = 0; i < 170; i++) { g.fillStyle = `rgba(255,255,255,${0.2 + r() * 0.7})`; const s = r() < 0.08 ? 2 : 1; g.fillRect(x0 + r() * FW, r() * horizon * 0.85, s, s); }
  const sx = P.sun[0] * W, sy = P.sun[1] * H;
  const glow = g.createRadialGradient(sx, sy, 0, sx, sy, H * 1.1);
  glow.addColorStop(0, rgba(P.glow, 0.75)); glow.addColorStop(0.12, rgba(P.glow, 0.35)); glow.addColorStop(0.45, rgba(P.glow, 0.08)); glow.addColorStop(1, rgba(P.glow, 0));
  g.fillStyle = glow; g.fillRect(x0, 0, FW, H);
  // god rays
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 11; i++) {
    const a = Math.PI * (0.15 + r() * 0.7), w = 0.025 + r() * 0.05, len = H * (1 + r());
    const rg = g.createRadialGradient(sx, sy, 0, sx, sy, len);
    rg.addColorStop(0, rgba(P.glow, 0.22 * P.rays)); rg.addColorStop(1, rgba(P.glow, 0));
    g.fillStyle = rg; g.beginPath(); g.moveTo(sx, sy);
    g.lineTo(sx + Math.cos(a - w) * len, sy + Math.sin(a - w) * len); g.lineTo(sx + Math.cos(a + w) * len, sy + Math.sin(a + w) * len); g.fill();
  }
  g.globalCompositeOperation = 'source-over';
  const R = P.moon ? 22 : 26;
  const disc = g.createRadialGradient(sx - R * 0.3, sy - R * 0.3, 0, sx, sy, R);
  disc.addColorStop(0, '#ffffff'); disc.addColorStop(1, P.sunCol);
  g.fillStyle = disc; g.beginPath(); g.arc(sx, sy, R, 0, 7); g.fill();
  if (P.moon) { g.fillStyle = 'rgba(120,130,170,.25)'; for (const [dx, dy, cr] of [[-6, -4, 5], [7, 5, 4], [2, -9, 3], [-4, 9, 3]]) { g.beginPath(); g.arc(sx + dx, sy + dy, cr, 0, 7); g.fill(); } }
  // high streak clouds
  for (let i = 0; i < 6; i++) {
    const cx = x0 + r() * FW, cy = horizon * (0.25 + r() * 0.5), cw = 80 + r() * 160;
    g.fillStyle = rgba(P.light, 0.12 + r() * 0.1); g.beginPath(); g.ellipse(cx, cy, cw, 3 + r() * 4, 0, 0, 7); g.fill();
  }
  mountains(far, FW, H, x0, ridge(r, x0, x0 + FW, horizon - H * 0.02, H * 0.42, 0.56, 6), P.far[0], P, sx, P.snow ? horizon - H * 0.36 : 0, 0.55);
  mountains(far, FW, H, x0, ridge(r, x0, x0 + FW, horizon + H * 0.04, H * 0.26, 0.5, 6), P.far[1], P, sx, 0, 0.4);
  hills(far, r, FW, H, x0, G - H * 0.02, H * 0.12, P.hills[0], mix(P.hills[0], P.tree, 0.45), P, sx, 5, 1.6, 0.45);

  const mid = layer(W + 2 * mM, H, dpr); mid.m = mM; mid.k = dpr;
  mid.g.translate(mM, 0);
  hills(mid, r, W + 2 * mM, H, -mM, G + H * 0.02, H * 0.13, P.hills[1], P.tree, P, sx, 11, 1, P.mist * 0.6);
  const mist = mid.g.createLinearGradient(0, G - H * 0.12, 0, G + 10);
  mist.addColorStop(0, rgba(P.haze, 0)); mist.addColorStop(1, rgba(P.haze, P.mist));
  mid.g.fillStyle = mist; mid.g.fillRect(-mM, G - H * 0.12, W + 2 * mM, H);
  return { far, mid, sun: [sx, sy] };
}

// Painted cumulus sprite (lit top, shaded belly).
export function cloudSprite(P, seed, dpr) {
  const r = mulberry32(seed), W = 220, H = 90, L = layer(W, H, dpr), g = L.g;
  const blobs = Array.from({ length: 9 }, () => [30 + r() * 160, 48 + r() * 18, 14 + r() * 22]);
  g.fillStyle = mix(P.light, P.sky[1], 0.45);
  for (const [x, y, s] of blobs) { g.beginPath(); g.arc(x, y + 6, s, 0, 7); g.fill(); }
  g.fillStyle = mix(P.light, P.sky[2], 0.15);
  for (const [x, y, s] of blobs) { g.beginPath(); g.arc(x - 2, y - 2, s * 0.85, 0, 7); g.fill(); }
  g.globalCompositeOperation = 'destination-in';
  const fade = g.createLinearGradient(0, 0, 0, H); fade.addColorStop(0, '#000'); fade.addColorStop(0.75, '#000'); fade.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = fade; g.fillRect(0, 0, W, H);
  return { cv: L.cv, w: W, h: H };
}

// ---------- world layer: ground + towers (world units) ----------
export function buildWorld(rect, k, P, seed, towers, groundY, sunLeft) {
  const r = mulberry32(seed);
  const L = layer(rect.w, rect.h, k), g = L.g;
  g.translate(-rect.x, -rect.y);
  const x0 = rect.x, x1 = rect.x + rect.w, y1 = rect.y + rect.h;
  // tower shadows on the ground (away from the sun)
  for (const t of towers) {
    const d = sunLeft ? 1 : -1, bx = t.x + d * t.w * 0.2;
    const sg = g.createRadialGradient(bx + d * 40, groundY + 4, 4, bx + d * 40, groundY + 4, t.w * 1.3);
    sg.addColorStop(0, rgba(P.shade, 0.4)); sg.addColorStop(1, rgba(P.shade, 0));
    g.fillStyle = sg; g.beginPath(); g.ellipse(bx + d * 40, groundY + 4, t.w * 1.3, 12, 0, 0, 7); g.fill();
  }
  // dirt
  const dg = g.createLinearGradient(0, groundY, 0, y1);
  dg.addColorStop(0, P.dirt[0]); dg.addColorStop(1, P.dirt[1]);
  g.fillStyle = dg; g.fillRect(x0, groundY + 6, rect.w, y1 - groundY);
  g.strokeStyle = rgba(P.shade, 0.25); g.lineWidth = 2;
  for (let s = 0; s < 3; s++) {
    const yy = groundY + 26 + s * 18; g.beginPath(); g.moveTo(x0, yy);
    for (let x = x0; x <= x1; x += 30) g.lineTo(x, yy + Math.sin(x * 0.02 + s) * 3);
    g.stroke();
  }
  for (let i = 0; i < (rect.w / 45) | 0; i++) {
    const x = x0 + r() * rect.w, y = groundY + 20 + r() * 60, s = 2 + r() * 4;
    g.fillStyle = mix(P.dirt[0], P.stone, 0.15 + r() * 0.2); g.beginPath(); g.ellipse(x, y, s * 1.4, s, 0, 0, 7); g.fill();
    g.fillStyle = rgba(P.light, 0.12); g.beginPath(); g.ellipse(x - s * 0.3, y - s * 0.4, s * 0.7, s * 0.35, 0, 0, 7); g.fill();
  }
  // grass band with a bumpy lit lip
  const gg = g.createLinearGradient(0, groundY - 6, 0, groundY + 16);
  gg.addColorStop(0, P.ground[0]); gg.addColorStop(1, P.ground[1]);
  g.fillStyle = gg; g.beginPath(); g.moveTo(x0, groundY + 16);
  for (let x = x0; x <= x1; x += 6) g.lineTo(x, groundY - 2 - Math.abs(Math.sin(x * 0.4)) * 3 - r() * 2);
  g.lineTo(x1, groundY + 16); g.lineTo(x1, groundY + 22);
  for (let x = x1; x >= x0; x -= 7) g.lineTo(x, groundY + 13 + r() * 6);
  g.fill();
  const lit = mix(P.ground[0], P.light, 0.35), dk = mix(P.ground[1], P.shade, 0.3);
  for (let i = 0; i < rect.w / 3; i++) {
    const x = x0 + r() * rect.w, h = 4 + r() * 9, lean = (r() - 0.5) * 5;
    g.fillStyle = r() < 0.5 ? lit : dk;
    g.beginPath(); g.moveTo(x - 1.6, groundY + 2); g.lineTo(x + lean, groundY - h); g.lineTo(x + 1.6, groundY + 2); g.fill();
  }
  if (!P.stars) for (let i = 0; i < rect.w / 40; i++) {
    g.fillStyle = ['#ffffff', '#ffe066', '#ff9ec7', '#c9b8ff'][i % 4];
    g.beginPath(); g.arc(x0 + r() * rect.w, groundY - 2 - r() * 6, 1.6, 0, 7); g.fill();
  }
  for (const t of towers) tower(g, r, t, P, groundY, sunLeft);
  return L.cv;
}

function tower(g, r, t, P, groundY, sunLeft) {
  const x0 = t.x - t.w / 2, x1 = t.x + t.w / 2, top = t.top;
  const mortar = mix(P.stone, P.shade, 0.62);
  // foundation (wider), body, ledge, merlons
  g.fillStyle = mortar;
  g.fillRect(x0 - 6, groundY - 26, t.w + 12, 30);
  g.fillRect(x0, top, t.w, groundY - top);
  const block = (bx, by, bw, bh, base) => {
    const c = mix(base, r() < 0.5 ? '#000000' : '#ffffff', r() * 0.12);
    g.fillStyle = c; g.beginPath(); g.roundRect(bx + 0.8, by + 0.8, bw - 1.6, bh - 1.6, 2); g.fill();
    g.fillStyle = rgba(P.light, 0.28); g.fillRect(bx + 1.5, by + 1, bw - 3, 1.6);
    g.fillStyle = rgba(P.shade, 0.35); g.fillRect(bx + 1.5, by + bh - 2.6, bw - 3, 1.6);
    if (r() < 0.08) { g.strokeStyle = rgba(P.shade, 0.5); g.lineWidth = 0.8; g.beginPath(); g.moveTo(bx + bw * 0.3, by + 2); g.lineTo(bx + bw * 0.45, by + bh * 0.5); g.lineTo(bx + bw * 0.38, by + bh - 2); g.stroke(); }
  };
  let row = 0;
  for (let y = top + 10; y < groundY - 26; y += 17, row++) {
    let x = x0 - (row % 2 ? 11 : 0);
    while (x < x1) { const w = 18 + r() * 14, bx = Math.max(x0, x), bw = Math.min(x1, x + w) - bx; if (bw > 4) block(bx, y, bw, Math.min(17, groundY - 26 - y), P.stone); x += w; }
  }
  for (let x = x0 - 6; x < x1 + 6; x += 26) block(x, groundY - 26, Math.min(26, x1 + 6 - x), 26, mix(P.stone, P.shade, 0.15));
  // arrow slit
  const sy = top + (groundY - top) * 0.42;
  g.fillStyle = '#0c0a12'; g.beginPath(); g.roundRect(t.x - 3, sy, 6, 24, 3); g.fill();
  g.fillStyle = rgba(P.light, 0.4); g.fillRect(t.x - 6, sy + 24, 12, 2.5);
  // lighting across the body
  g.save(); g.beginPath(); g.rect(x0 - 6, top, t.w + 12, groundY - top + 4); g.clip();
  const lg = g.createLinearGradient(x0, 0, x1, 0);
  const L0 = rgba(P.light, 0.2), S0 = rgba(P.shade, 0.5);
  lg.addColorStop(0, sunLeft ? L0 : S0); lg.addColorStop(0.45, 'rgba(0,0,0,0)'); lg.addColorStop(1, sunLeft ? S0 : L0);
  g.fillStyle = lg; g.fillRect(x0 - 6, top, t.w + 12, groundY - top);
  const ao = g.createLinearGradient(0, groundY - 50, 0, groundY);
  ao.addColorStop(0, 'rgba(0,0,0,0)'); ao.addColorStop(1, rgba(P.shade, 0.45));
  g.fillStyle = ao; g.fillRect(x0 - 6, groundY - 50, t.w + 12, 54);
  const ul = g.createLinearGradient(0, top + 9, 0, top + 26);
  ul.addColorStop(0, rgba(P.shade, 0.55)); ul.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = ul; g.fillRect(x0, top + 9, t.w, 17);
  g.restore();
  // moss + ivy on the shaded side
  const ivyX = sunLeft ? x1 - 8 : x0 + 8, moss = mix(P.tree, P.ground[0], 0.4);
  g.strokeStyle = mix(P.tree, P.shade, 0.2); g.lineWidth = 1.4;
  for (let v = 0; v < 3; v++) {
    let x = ivyX + (v - 1) * 7, y = groundY - 4;
    const end = groundY - (groundY - top) * (0.35 + r() * 0.4);
    g.beginPath(); g.moveTo(x, y);
    while (y > end) { y -= 6; x += (r() - 0.5) * 6; g.lineTo(x, y); }
    g.stroke();
    for (let yy = groundY - 8; yy > end; yy -= 5) { g.fillStyle = r() < 0.5 ? moss : P.tree; g.beginPath(); g.arc(ivyX + (v - 1) * 7 + (r() - 0.5) * 8, yy, 2 + r() * 2, 0, 7); g.fill(); }
  }
  for (let i = 0; i < 12; i++) { g.fillStyle = r() < 0.5 ? moss : P.tree; g.beginPath(); g.arc(x0 - 6 + r() * (t.w + 12), groundY - 24 - r() * 6, 2 + r() * 3, 0, 7); g.fill(); }
  // ledge with corbels
  for (let x = x0 + 4; x < x1 - 4; x += 14) { g.fillStyle = mix(P.stone, P.shade, 0.3); g.fillRect(x, top + 9, 7, 6); }
  const lgd = g.createLinearGradient(0, top, 0, top + 10);
  lgd.addColorStop(0, mix(P.stone, P.light, 0.35)); lgd.addColorStop(1, mix(P.stone, P.shade, 0.2));
  g.fillStyle = OUT; g.beginPath(); g.roundRect(x0 - 8, top - 1, t.w + 16, 12, 3); g.fill();
  g.fillStyle = lgd; g.beginPath(); g.roundRect(x0 - 7, top, t.w + 14, 10, 2.5); g.fill();
  for (const mx of [x0 - 7, x1 - 9]) {
    g.fillStyle = OUT; g.beginPath(); g.roundRect(mx - 1, top - 17, 18, 18, 3); g.fill();
    g.fillStyle = lgd; g.beginPath(); g.roundRect(mx, top - 16, 16, 17, 2.5); g.fill();
    g.fillStyle = rgba(P.light, 0.3); g.fillRect(mx + 1.5, top - 15, 13, 2);
  }
}

// ---------- characters ----------
function capsule(g, ax, ay, ra, bx, by, rb) {
  const a = Math.atan2(by - ay, bx - ax), h = Math.PI / 2;
  g.arc(ax, ay, ra, a + h, a - h); g.arc(bx, by, rb, a - h, a + h); g.closePath();
}

// Archer colour set derived once from a look.
export function archerPalette(look) {
  const p = { tunic: look.color, pants: look.pants || mix(look.color, '#000000', 0.5), skin: look.skin || '#efc29a', metal: look.armor >= 3 ? '#6a6678' : '#a4adb8', trim: look.trim || '#c9a35a', cape: look.cape, scarf: look.scarf, leather: '#6b4528' };
  for (const k of Object.keys(p)) if (p[k]) { p[k + 'D'] = mix(p[k], '#000000', 0.32); p[k + 'L'] = mix(p[k], '#ffffff', 0.3); }
  return p;
}
const flashPal = (p, t) => { const o = {}; for (const k in p) o[k] = p[k] ? mix(p[k], '#ffffff', t) : p[k]; return o; };

function limb(g, A, B, ra, rb, col, hi, lx, ly) {
  g.beginPath(); capsule(g, A.x, A.y, ra, B.x, B.y, rb); g.fillStyle = col; g.fill(); g.stroke();
  const ox = lx * ra * 0.38, oy = ly * ra * 0.38;
  g.beginPath(); capsule(g, A.x + ox, A.y + oy, ra * 0.42, B.x + ox, B.y + oy, rb * 0.42); g.fillStyle = hi; g.fill();
}

function ribbon(g, pts, widths, col, colD) {
  if (pts.length < 2) return;
  const L = [], R = [];
  pts.forEach((p, i) => {
    const q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(i - 1, 0)];
    const dx = q.x - o.x, dy = q.y - o.y, d = Math.hypot(dx, dy) || 1, w = widths[i];
    L.push([p.x - (dy / d) * w, p.y + (dx / d) * w]); R.push([p.x + (dy / d) * w, p.y - (dx / d) * w]);
  });
  g.beginPath(); g.moveTo(L[0][0], L[0][1]);
  for (const [x, y] of L) g.lineTo(x, y);
  for (const [x, y] of R.reverse()) g.lineTo(x, y);
  g.closePath(); g.fillStyle = col; g.fill(); g.stroke();
  g.strokeStyle = colD; g.lineWidth = 1; g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke();
  g.strokeStyle = OUT; g.lineWidth = 2.2;
}

// Headgear in head-local space: forward +x, up -y, head radius R.
export function drawHat(g, hat, p, R, time = 0) {
  g.strokeStyle = OUT; g.lineWidth = 2;
  switch (hat) {
    case 'band':
      g.save(); g.beginPath(); g.arc(0, 0, R, 0, 7); g.clip();
      g.fillStyle = p.scarf; g.fillRect(-R, -9.5, 2 * R, 4.6); g.fillStyle = p.scarfL; g.fillRect(-R, -9.5, 2 * R, 1.4); g.restore();
      g.fillStyle = p.scarf; g.beginPath(); g.arc(-R + 1, -7, 3, 0, 7); g.fill(); g.stroke();
      break;
    case 'cap':
      g.fillStyle = p.leather; g.beginPath(); g.arc(0, -4.5, R, Math.PI, 0); g.closePath(); g.fill(); g.stroke();
      g.beginPath(); g.ellipse(R * 0.6, -5, 8, 2.2, 0.15, 0, 7); g.fill(); g.stroke();
      g.fillStyle = mix(p.leather, '#ffffff', 0.3); g.beginPath(); g.arc(-2, -R * 0.55, 3, Math.PI, 0); g.fill();
      break;
    case 'hood': {
      // outer hood with a drape to the back, face opening cut out as a separate sub-path
      g.fillStyle = p.cape || p.tunic; g.beginPath();
      g.moveTo(R + 3, 2); g.arc(-1, -1, R + 3, 0.1, Math.PI * 0.75, true);
      g.quadraticCurveTo(-R - 6, -R + 6, -R - 8, R * 0.2); g.lineTo(-R - 3, R + 5); g.lineTo(2, R + 3); g.closePath();
      g.moveTo(10, 1); g.ellipse(4, 1.5, 6, 8, 0, 0, Math.PI * 2);
      g.fill('evenodd'); g.stroke();
      g.fillStyle = 'rgba(0,0,0,.28)'; g.beginPath(); g.ellipse(4, -4, 6, 3.5, 0, Math.PI, 0); g.fill();
      break;
    }
    case 'helmet': {
      const m = p.metal, gr = g.createLinearGradient(0, -R - 3, 0, 0);
      gr.addColorStop(0, mix(m, '#ffffff', 0.45)); gr.addColorStop(1, mix(m, '#000000', 0.25));
      g.fillStyle = gr; g.beginPath(); g.arc(0, -1, R + 1.5, Math.PI, 0); g.closePath(); g.fill(); g.stroke();
      g.beginPath(); g.ellipse(0, -1, R + 6, 2.6, 0, 0, 7); g.fill(); g.stroke();
      g.fillStyle = mix(m, '#000000', 0.2); g.fillRect(R * 0.55, -2, 2.4, 8); g.strokeRect(R * 0.55, -2, 2.4, 8);
      g.fillStyle = '#ffffffaa'; g.beginPath(); g.arc(-3, -R * 0.6, 2.6, Math.PI * 1.1, Math.PI * 1.7); g.lineTo(-3, -R * 0.6); g.fill();
      break;
    }
    case 'plume': {
      g.lineCap = 'round';
      for (let i = 0; i < 5; i++) {
        const w = Math.sin(time * 5 + i) * 1.5;
        g.strokeStyle = i % 2 ? p.capeL || '#ff6b6b' : p.cape || '#c0392b'; g.lineWidth = 4 - i * 0.4;
        g.beginPath(); g.moveTo(0, -R - 3); g.quadraticCurveTo(-8 - i * 2, -R - 14 + i * 2 + w, -18 - i * 3, -R + 2 + i * 3 + w); g.stroke();
      }
      g.strokeStyle = OUT; g.lineWidth = 2;
      const m = p.metal, gr = g.createLinearGradient(0, -R - 3, 0, R);
      gr.addColorStop(0, mix(m, '#ffffff', 0.5)); gr.addColorStop(1, mix(m, '#000000', 0.3));
      g.fillStyle = gr; g.beginPath(); g.arc(0, 0, R + 2, -Math.PI * 0.95, Math.PI * 0.62); g.lineTo(R * 0.2, R * 0.2); g.lineTo(R + 2, R * 0.15); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = '#120e16'; g.fillRect(R * 0.15, -3.5, R * 0.95, 2.6);
      g.strokeStyle = p.trim; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, R - 1, -Math.PI * 0.95, -Math.PI * 0.1); g.stroke();
      break;
    }
    case 'horns': {
      for (const s of [-1, 1]) {
        const hg = g.createLinearGradient(0, -R, 0, -R - 22);
        hg.addColorStop(0, '#d9cfb8'); hg.addColorStop(1, '#fff8e8');
        g.fillStyle = hg; g.beginPath();
        g.moveTo(s * 4 - 3, -R + 1); g.quadraticCurveTo(s * 18, -R - 2, s * 14 + 2, -R - 22); g.quadraticCurveTo(s * 10, -R - 8, s * 4 + 4, -R - 2); g.closePath(); g.fill(); g.stroke();
      }
      const m = p.metal, gr = g.createLinearGradient(0, -R - 3, 0, R + 3);
      gr.addColorStop(0, mix(m, '#ffffff', 0.35)); gr.addColorStop(1, mix(m, '#000000', 0.4));
      g.fillStyle = gr; g.beginPath(); g.roundRect(-R - 2, -R - 2.5, 2 * R + 4, 2 * R + 5, [R, R, 4, 4]); g.fill(); g.stroke();
      g.fillStyle = '#0a0608'; g.fillRect(R * 0.05, -3, R + 1.5, 3);
      g.fillStyle = p.trim; g.fillRect(-1.5, -R - 2, 3, 2 * R + 4);
      g.globalCompositeOperation = 'lighter';
      const eg = g.createRadialGradient(R * 0.6, -1.5, 0, R * 0.6, -1.5, 9);
      eg.addColorStop(0, 'rgba(255,90,60,.95)'); eg.addColorStop(1, 'rgba(255,40,20,0)');
      g.fillStyle = eg; g.fillRect(R * 0.6 - 9, -10.5, 18, 18);
      g.globalCompositeOperation = 'source-over';
      break;
    }
  }
}

// Bow centred on the grip, string pulled to `nock` when drawing. vib: string wobble after release.
export function drawBow(g, gx, gy, aim, draw, nock, vib, boss) {
  const ax = Math.cos(aim), ay = Math.sin(aim), nx = -ay, ny = ax, Lh = boss ? 31 : 27;
  const tip = (s) => [gx + nx * s * (Lh - draw * 4) - ax * (9 + draw * 8), gy + ny * s * (Lh - draw * 4) - ay * (9 + draw * 8)];
  const ctl = (s) => [gx + nx * s * Lh * 0.6 + ax * 4, gy + ny * s * Lh * 0.6 + ay * 4];
  const curl = (s) => { const [x, y] = tip(s); return [x + ax * 5 + nx * s * 2, y + ay * 5 + ny * s * 2]; };
  const T1 = tip(-1), T2 = tip(1);
  const nk = nock || [(T1[0] + T2[0]) / 2 + ax * vib, (T1[1] + T2[1]) / 2 + ay * vib];
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = '#f6eedb'; g.lineWidth = 1.4;
  g.beginPath(); g.moveTo(T1[0], T1[1]); g.lineTo(nk[0], nk[1]); g.lineTo(T2[0], T2[1]); g.stroke();
  const limbPath = () => {
    g.beginPath();
    for (const s of [-1, 1]) { const c = ctl(s), t = tip(s), u = curl(s); g.moveTo(gx, gy); g.quadraticCurveTo(c[0], c[1], t[0], t[1]); g.lineTo(u[0], u[1]); }
  };
  limbPath(); g.strokeStyle = OUT; g.lineWidth = 6.4; g.stroke();
  limbPath(); g.strokeStyle = boss ? '#3a2a2a' : '#8a5a2e'; g.lineWidth = 4; g.stroke();
  limbPath(); g.strokeStyle = boss ? '#7a5a4a' : '#d9a066'; g.lineWidth = 1.3; g.stroke();
  g.strokeStyle = OUT; g.lineWidth = 7.5; g.beginPath(); g.moveTo(gx - nx * 5, gy - ny * 5); g.lineTo(gx + nx * 5, gy + ny * 5); g.stroke();
  g.strokeStyle = '#4a2e1c'; g.lineWidth = 5; g.stroke();
  return nk;
}

// Arrow with its tip at (x, y). type: arrow type from TUNING.
export function drawArrow(g, x, y, ang, type, len = 42) {
  const cx = Math.cos(ang), cy = Math.sin(ang), tx = x - cx * len, ty = y - cy * len, nx = -cy, ny = cx;
  g.lineCap = 'round';
  g.strokeStyle = OUT; g.lineWidth = 3.6; g.beginPath(); g.moveTo(x - cx * 4, y - cy * 4); g.lineTo(tx, ty); g.stroke();
  g.strokeStyle = type.id === 'heavy' ? '#6b5440' : '#d6ac70'; g.lineWidth = 2; g.stroke();
  // fletching
  g.fillStyle = type.color; g.strokeStyle = OUT; g.lineWidth = 1;
  for (const s of [-1, 1]) {
    g.beginPath(); g.moveTo(tx + cx * 13, ty + cy * 13); g.lineTo(tx + cx * 2 + nx * s * 5.5, ty + cy * 2 + ny * s * 5.5); g.lineTo(tx - cx * 1, ty - cy * 1 + 0); g.closePath(); g.fill(); g.stroke();
  }
  // head
  const hs = type.id === 'heavy' ? 1.45 : 1;
  if (type.id === 'blast') {
    g.fillStyle = '#c0283a'; g.beginPath(); g.ellipse(x - cx * 9, y - cy * 9, 6.5, 4, ang, 0, 7); g.fill(); g.stroke();
    g.fillStyle = '#ffd166'; g.fillRect(x - cx * 9 - 1, y - cy * 9 - 1, 2, 2);
  }
  g.fillStyle = type.id === 'heavy' ? '#4b5060' : '#c9d1dc';
  g.beginPath(); g.moveTo(x + cx * 3 * hs, y + cy * 3 * hs);
  g.lineTo(x - cx * 7 * hs + nx * 4 * hs, y - cy * 7 * hs + ny * 4 * hs); g.lineTo(x - cx * 5 * hs, y - cy * 5 * hs); g.lineTo(x - cx * 7 * hs - nx * 4 * hs, y - cy * 7 * hs - ny * 4 * hs);
  g.closePath(); g.fill(); g.stroke();
  if (type.id === 'fire') { g.fillStyle = '#ff8a2a'; g.beginPath(); g.ellipse(x - cx * 9, y - cy * 9, 5, 3.2, ang, 0, 7); g.fill(); }
}

// Full archer. env: { lx, ly (unit light dir), time, hideHat }.
export function drawArcher(g, a, env) {
  const P = a.rag.pts, f = a.facing, alive = a.hp > 0;
  const p = a.hitFlash > 0 ? flashPal(a.pal, Math.min(0.4, a.hitFlash * 4)) : a.pal; // flash capped so stuck arrows still read
  const { lx, ly } = env, boss = !!a.look.boss, bz = boss ? 1.25 : 1;
  const n = P[1], h = P[2], c = P[11], hd = P[0];
  // body frame
  const tl = Math.hypot(n.x - h.x, n.y - h.y) || 1, ux = (n.x - h.x) / tl, uy = (n.y - h.y) / tl, fx = -uy * f, fy = ux * f;
  g.lineJoin = 'round'; g.lineCap = 'round'; g.strokeStyle = OUT; g.lineWidth = 2.2;
  if (a.cloth && p.cape) ribbon(g, a.cloth, [5 * bz, 7 * bz, 8.5 * bz, 9.5 * bz, 10 * bz, 10 * bz], p.cape, p.capeD);
  // far leg + far (drawing) arm
  limb(g, h, P[9], 6 * bz, 5 * bz, p.pantsD, p.pants, lx, ly); limb(g, P[9], P[10], 5 * bz, 3.8 * bz, p.pantsD, p.pants, lx, ly);
  boot(g, P[10], P[9], f, p.leather);
  limb(g, n, P[5], 4.6 * bz, 3.9 * bz, p.tunicD, p.tunic, lx, ly);
  limb(g, P[5], P[6], 3.9 * bz, 3.2 * bz, p.skinD, p.skin, lx, ly);
  // quiver on the back
  const qx = c.x - fx * 7, qy = c.y - fy * 7, qa = Math.atan2(uy, ux) + 0.35 * f;
  g.save(); g.translate(qx, qy); g.rotate(qa);
  for (let i = 0; i < 3; i++) { g.fillStyle = ['#f2f2f2', '#e64a4a', '#f2f2f2'][i]; g.beginPath(); g.moveTo(15, -3 + i * 3); g.lineTo(24, -5 + i * 3); g.lineTo(22, -1 + i * 3); g.closePath(); g.fill(); g.stroke(); }
  g.fillStyle = '#5a3a22'; g.beginPath(); g.roundRect(-14, -5, 30, 10, 3); g.fill(); g.stroke();
  g.fillStyle = '#7a5232'; g.fillRect(-12, -3.5, 26, 2.5);
  g.restore();
  // near leg
  limb(g, h, P[7], 6.4 * bz, 5.2 * bz, p.pants, p.pantsL, lx, ly); limb(g, P[7], P[8], 5.2 * bz, 4 * bz, p.pants, p.pantsL, lx, ly);
  boot(g, P[8], P[7], f, p.leather);
  // torso: outline pass then fill pass so the spine reads as one shape
  const torso = () => { g.beginPath(); capsule(g, n.x, n.y, 7.5 * bz, c.x, c.y, 9.5 * bz); capsule(g, c.x, c.y, 9.5 * bz, h.x, h.y, 8.5 * bz); };
  torso(); g.lineWidth = 4.4; g.stroke(); g.lineWidth = 2.2;
  // tunic skirt flares below the hip
  const sw = Math.sin(env.time * 3 + a.side) * 1.5;
  g.fillStyle = p.tunicD; g.beginPath();
  g.moveTo(h.x + fx * 8, h.y + fy * 8); g.lineTo(h.x - ux * 15 + fx * 11 + sw, h.y - uy * 15 + fy * 11);
  g.lineTo(h.x - ux * 13 - fx * 12 + sw, h.y - uy * 13 - fy * 12); g.lineTo(h.x - fx * 8, h.y - fy * 8); g.closePath(); g.fill(); g.stroke();
  torso(); g.fillStyle = p.tunic; g.fill();
  g.fillStyle = p.tunicL; g.beginPath(); capsule(g, n.x + lx * 3, n.y + ly * 3, 3.5 * bz, c.x + lx * 3.5, c.y + ly * 3.5, 4.5 * bz); g.fill();
  // belt
  g.strokeStyle = OUT; g.lineWidth = 5.5; g.beginPath(); g.moveTo(h.x + ux * 3 - fx * 9, h.y + uy * 3 - fy * 9); g.lineTo(h.x + ux * 3 + fx * 9, h.y + uy * 3 + fy * 9); g.stroke();
  g.strokeStyle = p.leather; g.lineWidth = 3.4; g.stroke();
  g.fillStyle = p.trim; g.fillRect(h.x + ux * 3 + fx * 5 - 1.8, h.y + uy * 3 + fy * 5 - 1.8, 3.6, 3.6);
  g.strokeStyle = OUT; g.lineWidth = 2.2;
  // armour by tier
  const armor = a.look.armor || 0;
  if (armor >= 2) {
    g.fillStyle = p.metal; g.beginPath(); capsule(g, n.x + ux * -3, n.y + uy * -3, 6.5 * bz, c.x, c.y, 8 * bz); g.fill(); g.stroke();
    g.strokeStyle = p.trim; g.lineWidth = 1.6; g.beginPath(); g.moveTo(c.x - fx * 7, c.y - fy * 7); g.lineTo(c.x + fx * 7, c.y + fy * 7); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.45)'; g.beginPath(); g.ellipse(c.x + lx * 3 - ux * 4, c.y + ly * 3 - uy * 4, 2, 4, Math.atan2(uy, ux), 0, 7); g.fill();
    g.strokeStyle = OUT; g.lineWidth = 2.2;
  }
  // head
  const R = 10.5 * (boss ? 1.12 : 1);
  const hg = g.createRadialGradient(hd.x + lx * 4, hd.y + ly * 4, 1, hd.x, hd.y, R);
  hg.addColorStop(0, p.skinL); hg.addColorStop(1, p.skin);
  g.fillStyle = hg; g.beginPath(); g.arc(hd.x, hd.y, R, 0, 7); g.fill(); g.stroke();
  const hu = Math.hypot(hd.x - n.x, hd.y - n.y) || 1, hux = (hd.x - n.x) / hu, huy = (hd.y - n.y) / hu;
  g.save(); g.translate(hd.x, hd.y); g.rotate(Math.atan2(huy, hux) + Math.PI / 2); g.scale(f, 1);
  // face
  g.fillStyle = OUT;
  if (alive) { g.beginPath(); g.ellipse(5, -1, 1.5, 2.2, 0, 0, 7); g.fill(); g.fillRect(3, -5, 4.5, 1.3); }
  else { g.lineWidth = 1.4; g.beginPath(); g.moveTo(3.5, -3); g.lineTo(6.5, 0.5); g.moveTo(6.5, -3); g.lineTo(3.5, 0.5); g.stroke(); g.lineWidth = 2.2; }
  g.beginPath(); g.moveTo(R - 0.5, 0); g.quadraticCurveTo(R + 2.4, 1.5, R - 0.8, 3.2); g.fillStyle = p.skin; g.fill(); g.stroke();
  if (!a.hatOff) drawHat(g, a.look.hat, p, R, env.time);
  g.restore();
  if (armor >= 1) { // pauldron on the near shoulder
    g.fillStyle = p.metal; g.beginPath(); g.ellipse(n.x + fx * 1.5 - ux * 1, n.y + fy * 1.5 - uy * 1, 8 * bz, 6 * bz, Math.atan2(fy, fx), Math.PI, 0); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.4)'; g.beginPath(); g.ellipse(n.x + fx * 1.5 + lx * 2.5 + ux * 2, n.y + fy * 1.5 + ly * 2.5 + uy * 2, 3, 1.5, Math.atan2(fy, fx), 0, 7); g.fill();
    if (armor >= 3) for (const s of [-0.6, 0, 0.6]) {
      const bx = n.x + ux * 5 + fx * s * 7, by = n.y + uy * 5 + fy * s * 7;
      g.fillStyle = '#d9cfb8'; g.beginPath(); g.moveTo(bx - fx * 2.5, by - fy * 2.5); g.lineTo(bx + ux * 7, by + uy * 7); g.lineTo(bx + fx * 2.5, by + fy * 2.5); g.closePath(); g.fill(); g.stroke();
    }
  }
  if (a.cloth && p.scarf) ribbon(g, a.cloth, [3.2, 3, 2.7, 2.3, 1.8, 1.2], p.scarf, p.scarfD);
  // bow, then the near (bow) arm over the grip, then the string hand
  if (alive) {
    const grip = P[4], drawing = a.draw > 0.03;
    const nock = drawing ? [P[6].x, P[6].y] : null;
    const nk = drawBow(g, grip.x, grip.y, a.aim, a.draw, nock, a.vib || 0, boss);
    if (drawing) drawArrow(g, nk[0] + Math.cos(a.aim) * 44, nk[1] + Math.sin(a.aim) * 44, a.aim, a.arrowType, 44);
  }
  g.strokeStyle = OUT; g.lineWidth = 2.2;
  limb(g, n, P[3], 4.8 * bz, 4.1 * bz, p.tunic, p.tunicL, lx, ly);
  limb(g, P[3], P[4], 4.1 * bz, 3.4 * bz, p.skin, p.skinL, lx, ly);
  for (const i of [4, 6]) { g.fillStyle = armor >= 2 ? p.metal : p.leather; g.beginPath(); g.arc(P[i].x, P[i].y, 3.9 * bz, 0, 7); g.fill(); g.stroke(); }
}

function boot(g, F, K, f, col) {
  const dx = F.x - K.x, dy = F.y - K.y, d = Math.hypot(dx, dy) || 1;
  const fx = -dy / d * f, fy = dx / d * f; // foot points along the facing, perpendicular to the shin
  g.fillStyle = col; g.beginPath();
  g.ellipse(F.x + fx * 3.5, F.y + fy * 3.5 + 0.5, 6.5, 3.6, Math.atan2(fy, fx), 0, 7); g.fill(); g.stroke();
}

// Stuck arrows ride their bone: stored in bone-local coords, drawn after the body so they read as pinned.
export function drawStuck(g, a, time = 0) {
  const P = a.rag.pts;
  for (const s of a.stuck) {
    const [i, j] = BONES[s.bone], A = P[i], B = P[j];
    const ba = Math.atan2(B.y - A.y, B.x - A.x), c = Math.cos(ba), sn = Math.sin(ba);
    const x = A.x + c * s.u - sn * s.v, y = A.y + sn * s.u + c * s.v;
    const an = ba + s.ang + (s.q > 0 ? Math.sin(time * 60 + s.u) * 0.15 * (s.q / 0.4) : 0); // impact quiver
    drawArrow(g, x + Math.cos(an) * 5, y + Math.sin(an) * 5, an, s.type, 44 - (s.depth || 4) * 1.5);
  }
}

// Little arrow icons for the hub cards.
export function arrowIcon(type) {
  const cv = document.createElement('canvas'); cv.width = 120; cv.height = 28;
  const g = cv.getContext('2d'); g.scale(2, 2);
  drawArrow(g, 56, 7, 0, type, 48);
  return cv.toDataURL();
}

// Screen vignette, built per size.
export function vignette(W, H) {
  const cv = document.createElement('canvas'); cv.width = Math.ceil(W / 2); cv.height = Math.ceil(H / 2);
  const g = cv.getContext('2d'), w = cv.width, h = cv.height;
  const gr = g.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.72);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(8,4,16,.55)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  return cv;
}
