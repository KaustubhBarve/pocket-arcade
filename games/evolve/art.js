// Evolve Arena art. Every sprite is painted here with Canvas 2D paths and gradients once at load and cached
// to offscreen canvases (no image files). Characters face +x; the game rotates them.
import { LEVELS, radiusFor, reachFor } from './logic.js';

export const SPR = 2; // sprite pixels per world unit
const OUT = '#130d17';
const TAU = Math.PI * 2;

const rgb = (c) => { const n = parseInt(c.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
export const mix = (a, b, t) => { const B = rgb(b); return '#' + rgb(a).map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
export const lt = (c, t) => mix(c, '#ffffff', t);
export const dk = (c, t) => mix(c, '#000000', t);
export const rgba = (c, a) => { const [r, g, b] = rgb(c); return `rgba(${r},${g},${b},${a})`; };
export function canvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// Small painting kit bound to a context. ow = outline width in the current units.
function kit(g, ow) {
  const k = {
    g, ow,
    C(x, y, r) { g.moveTo(x + r, y); g.arc(x, y, r, 0, TAU); },
    E(x, y, rx, ry, rot = 0) { g.moveTo(x + Math.cos(rot) * rx, y + Math.sin(rot) * rx); g.ellipse(x, y, rx, ry, rot, 0, TAU); },
    P(pts) { g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.closePath(); },
    // outline first, then fill on top: a chunky cartoon edge that also separates overlapping parts
    ink(fn, fill, w = ow) { g.beginPath(); fn(); g.lineJoin = 'round'; g.lineCap = 'round'; if (w > 0) { g.strokeStyle = OUT; g.lineWidth = w * 2; g.stroke(); } g.fillStyle = fill; g.fill(); },
    fill(fn, fill) { g.beginPath(); fn(); g.fillStyle = fill; g.fill(); },
    line(fn, c, w) { g.beginPath(); fn(); g.strokeStyle = c; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(); },
    rad(x, y, r, stops, fx = x, fy = y, r0 = 0) { const gr = g.createRadialGradient(fx, fy, r0, x, y, r); for (const [o, c] of stops) gr.addColorStop(o, c); return gr; },
    lin(x0, y0, x1, y1, stops) { const gr = g.createLinearGradient(x0, y0, x1, y1); for (const [o, c] of stops) gr.addColorStop(o, c); return gr; },
    dome(x, y, r, c, hi = 0.35) { return k.rad(x, y, r, [[0, lt(c, hi)], [0.55, c], [1, dk(c, 0.4)]], x - r * 0.25, y - r * 0.05); },
    metal(y0, y1, c) { return k.lin(0, y0, 0, y1, [[0, lt(c, 0.6)], [0.4, lt(c, 0.15)], [0.6, dk(c, 0.15)], [1, dk(c, 0.45)]]); },
  };
  return k;
}

// ---------------------------------------------------------------- characters (unit space: body radius = 1)
const SKINS = ['#f2c79b', '#d9a06e', '#a8704a', '#f6d7b8'];
function torso(k, c, trim) {
  k.ink(() => k.E(-0.14, 0, 0.5, 0.94), k.dome(-0.14, 0, 0.95, c, 0.25));
  if (trim) k.line(() => { k.g.ellipse(-0.14, 0, 0.42, 0.84, 0, Math.PI * 0.6, Math.PI * 1.4); }, trim, 0.07);
}
function pauldron(k, y, c, style, accent) {
  const s = Math.sign(y), g = k.g;
  if (style === 'fur') {
    k.ink(() => { for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU; k.C(-0.08 + Math.cos(a) * 0.24, y + Math.sin(a) * 0.24, 0.16); } }, k.dome(-0.08, y, 0.45, c, 0.3));
    k.line(() => { for (let i = 0; i < 7; i++) { const a = (i / 7) * TAU; g.moveTo(-0.08 + Math.cos(a) * 0.1, y + Math.sin(a) * 0.1); g.lineTo(-0.08 + Math.cos(a) * 0.3, y + Math.sin(a) * 0.3); } }, dk(c, 0.3), 0.035);
    return;
  }
  if (style === 'spiked' || style === 'bone' || style === 'titan') {
    const n = style === 'titan' ? 3 : 2, len = style === 'titan' ? 0.62 : 0.45;
    for (let i = 0; i < n; i++) {
      const bx = -0.3 + i * (0.36 / Math.max(1, n - 1)) + (n === 2 ? 0.05 : 0), tipx = bx - 0.18 - i * 0.04;
      const sc = style === 'bone' ? '#e9dfc9' : style === 'titan' ? '#2c2632' : lt(c, 0.2);
      k.ink(() => k.P([bx - 0.11, y + s * 0.2, tipx, y + s * (0.2 + len), bx + 0.11, y + s * 0.2]), k.lin(bx - 0.1, 0, bx + 0.1, 0, [[0, lt(sc, 0.45)], [1, dk(sc, 0.35)]]));
      if (style === 'titan') k.line(() => { g.moveTo(bx, y + s * 0.25); g.lineTo(tipx + 0.03, y + s * (0.15 + len)); }, '#ff9a3a', 0.035);
    }
  }
  if (style === 'scales') {
    k.ink(() => k.C(-0.06, y, 0.34), k.dome(-0.06, y, 0.34, c));
    for (let r = 0; r < 3; r++) for (let i = -2; i <= 2; i++) k.line(() => { g.arc(-0.2 + r * 0.12, y + i * 0.1, 0.07, -Math.PI / 2, Math.PI / 2); }, dk(c, 0.35), 0.025);
    return;
  }
  const pc = style === 'bone' ? '#d8ccb2' : c;
  k.ink(() => k.C(-0.06, y, 0.34), k.dome(-0.06, y, 0.34, pc, 0.45));
  if (style === 'plates' || style === 'spiked' || style === 'titan') {
    k.line(() => { g.arc(-0.06, y, 0.24, s > 0 ? -0.6 : Math.PI - 0.6 + 1.2, s > 0 ? 2.4 : Math.PI + 2.4 + 1.2); }, dk(pc, 0.3), 0.035);
    k.fill(() => { k.C(-0.18, y + s * 0.12, 0.04); k.C(0.06, y + s * 0.12, 0.04); k.C(-0.06, y + s * 0.26, 0.04); }, accent || lt(pc, 0.5));
  }
  if (style === 'bone') k.line(() => { for (let i = -1; i <= 1; i++) { g.moveTo(-0.22, y + i * 0.11); g.lineTo(0.1, y + i * 0.11); } }, '#8c7f68', 0.03);
  if (style === 'titan') k.line(() => { g.moveTo(-0.25, y - 0.05); g.lineTo(-0.1, y + 0.08); g.lineTo(0.05, y - 0.02); g.lineTo(0.14, y + 0.1); }, '#ff8a2a', 0.04);
}
function eyes(k, style, color = '#ffffff', x = 0.5, sp = 0.2) {
  const g = k.g;
  if (style === 'glow') {
    k.fill(() => { k.E(x, -sp, 0.15, 0.1); k.E(x, sp, 0.15, 0.1); }, k.rad(x, 0, 0.4, [[0, rgba(color, 0.5)], [1, rgba(color, 0)]]));
    k.fill(() => { k.E(x, -sp, 0.075, 0.05, 0.2); k.E(x, sp, 0.075, 0.05, -0.2); }, color);
    k.fill(() => { k.E(x, -sp, 0.035, 0.025); k.E(x, sp, 0.035, 0.025); }, '#ffffff');
    return;
  }
  k.ink(() => { k.E(x, -sp, 0.1, 0.12); k.E(x, sp, 0.1, 0.12); }, '#ffffff', k.ow * 0.7);
  k.fill(() => { k.C(x + 0.04, -sp, 0.065); k.C(x + 0.04, sp, 0.065); }, '#1b1420');
  k.fill(() => { k.C(x + 0.02, -sp - 0.03, 0.025); k.C(x + 0.02, sp - 0.03, 0.025); }, '#ffffff');
  if (style === 'angry') k.line(() => { g.moveTo(x - 0.12, -sp - 0.14); g.lineTo(x + 0.06, -sp + 0.0); g.moveTo(x - 0.12, sp + 0.14); g.lineTo(x + 0.06, sp - 0.0); }, OUT, 0.06);
}

const BODY = [
  // 0 Sprout: linen tunic, messy hair, a leaf sprouting on top
  (k, s) => {
    const g = k.g; torso(k, '#9c7a4f', '#6e5235'); pauldron(k, -0.66, '#8a6a43', 'round'); pauldron(k, 0.66, '#8a6a43', 'round');
    k.ink(() => k.C(0.06, 0, 0.58), k.dome(0.06, 0, 0.58, s));
    k.ink(() => { g.moveTo(0.18, -0.55); for (let i = 0; i <= 10; i++) { const a = -Math.PI / 2 - (i / 10) * Math.PI, r = i % 2 ? 0.5 : 0.66; g.lineTo(0.06 + Math.cos(a) * r, Math.sin(a) * r); } g.lineTo(0.18, 0.55); g.quadraticCurveTo(0.0, 0, 0.18, -0.55); }, k.dome(-0.1, 0, 0.7, '#7a4a2a'));
    k.line(() => { g.moveTo(-0.3, -0.2); g.quadraticCurveTo(-0.1, -0.05, -0.32, 0.15); g.moveTo(-0.15, -0.35); g.quadraticCurveTo(0.0, -0.1, -0.12, 0.05); }, '#a86d3f', 0.05);
    k.line(() => { g.moveTo(-0.05, 0); g.lineTo(0.05, -0.12); }, '#3f7a2a', 0.06);
    k.ink(() => { g.moveTo(0.05, -0.12); g.quadraticCurveTo(0.3, -0.38, 0.12, -0.42); g.quadraticCurveTo(-0.02, -0.3, 0.05, -0.12); }, k.lin(0, -0.4, 0.2, -0.1, [[0, '#a8e06a'], [1, '#4c9a33']]));
    k.ink(() => { g.moveTo(0.05, -0.12); g.quadraticCurveTo(-0.25, -0.3, -0.18, -0.08); g.quadraticCurveTo(-0.05, -0.04, 0.05, -0.12); }, k.lin(0, -0.4, 0.2, -0.1, [[0, '#8fd45a'], [1, '#3f8a2c']]));
    eyes(k, 'cute');
  },
  // 1 Brute: bald, bandana knot trailing, leather straps
  (k, s, c) => {
    const g = k.g; torso(k, '#7a4b2a'); pauldron(k, -0.66, '#6a3f22', 'round'); pauldron(k, 0.66, '#6a3f22', 'round');
    k.line(() => { g.moveTo(0.1, -0.85); g.lineTo(-0.4, 0.75); }, '#3d2414', 0.16); k.line(() => { g.moveTo(0.1, -0.85); g.lineTo(-0.4, 0.75); }, '#8a5a33', 0.08);
    k.ink(() => { g.moveTo(-0.45, 0.0); g.quadraticCurveTo(-0.8, -0.2, -0.95, 0.1); g.quadraticCurveTo(-0.75, 0.05, -0.5, 0.12); g.moveTo(-0.45, 0.05); g.quadraticCurveTo(-0.75, 0.25, -0.85, 0.45); g.quadraticCurveTo(-0.6, 0.3, -0.45, 0.15); }, dk(c, 0.2));
    k.ink(() => k.C(0.06, 0, 0.6), k.dome(0.06, 0, 0.6, s, 0.45));
    k.fill(() => k.E(-0.08, -0.18, 0.2, 0.12, -0.5), 'rgba(255,255,255,0.35)');
    k.ink(() => { g.arc(0.06, 0, 0.6, Math.PI * 0.62, Math.PI * 1.38); g.arc(0.06, 0, 0.44, Math.PI * 1.38, Math.PI * 0.62, true); g.closePath(); }, k.lin(-0.5, 0, 0, 0, [[0, dk(c, 0.3)], [1, c]]));
    k.line(() => { g.moveTo(0.3, -0.42); g.lineTo(0.42, -0.3); g.moveTo(0.34, -0.46); g.lineTo(0.38, -0.26); }, '#b5654a', 0.035);
    eyes(k, 'angry');
  },
  // 2 Rogue: pointed hood with a shadowed face and glowing eyes
  (k, s, c) => {
    const g = k.g, hood = mix(dk(c, 0.45), '#1d3b2c', 0.3);
    torso(k, '#3a2a20', dk(c, 0.3)); pauldron(k, -0.64, '#4a3426', 'round'); pauldron(k, 0.64, '#4a3426', 'round');
    k.line(() => { g.moveTo(-0.5, -0.8); g.lineTo(0.0, 0.85); }, '#2a1c14', 0.14);
    k.ink(() => { g.moveTo(0.62, 0); g.arc(0.06, 0, 0.62, 0, Math.PI * 0.82); g.quadraticCurveTo(-0.7, 0.2, -1.0, 0); g.quadraticCurveTo(-0.7, -0.2, -0.47, -0.37); g.arc(0.06, 0, 0.62, -Math.PI * 0.82, 0); }, k.dome(-0.05, 0, 0.9, hood, 0.3));
    k.line(() => { g.moveTo(-0.95, 0); g.quadraticCurveTo(-0.3, 0.02, 0.1, 0); g.moveTo(-0.6, -0.25); g.quadraticCurveTo(-0.2, -0.3, 0.1, -0.35); g.moveTo(-0.6, 0.25); g.quadraticCurveTo(-0.2, 0.3, 0.1, 0.35); }, dk(hood, 0.35), 0.035);
    k.ink(() => k.E(0.46, 0, 0.2, 0.4), k.rad(0.5, 0, 0.4, [[0, '#0b0a0d'], [1, '#231a22']]), k.ow * 0.6);
    eyes(k, 'glow', lt(c, 0.3), 0.5, 0.15);
  },
  // 3 Squire: chainmail, steel kettle hat with a brim
  (k, s, c) => {
    const g = k.g, st = '#aab6c6'; torso(k, '#7c8796');
    k.line(() => { for (let y = -0.8; y <= 0.8; y += 0.12) for (let x = -0.5; x <= 0.2; x += 0.12) { g.moveTo(x + 0.04, y); g.arc(x, y, 0.04, 0, Math.PI); } }, '#5a6474', 0.02);
    k.ink(() => k.P([-0.6, -0.25, 0.25, -0.25, 0.25, 0.25, -0.6, 0.25]), k.lin(0, -0.25, 0, 0.25, [[0, lt(c, 0.2)], [1, dk(c, 0.35)]]));
    pauldron(k, -0.66, st, 'plates'); pauldron(k, 0.66, st, 'plates');
    k.ink(() => k.C(0.06, 0, 0.56), k.dome(0.06, 0, 0.56, s));
    eyes(k, 'cute', '#fff', 0.48, 0.2);
    k.ink(() => { g.moveTo(0.06 + 0.78, 0); g.arc(0.06, 0, 0.78, 0, TAU); g.moveTo(0.06 + 0.66, 0); g.arc(0.06, 0, 0.66, 0, TAU, true); }, k.metal(-0.78, 0.78, st));
    k.ink(() => { g.moveTo(0.41, -0.3); g.arc(0.0, 0, 0.5, -0.65, 0.65); g.lineTo(0.41, 0.3); g.arc(0.0, 0, 0.5, 0.65, TAU - 0.65); }, k.dome(-0.05, 0, 0.55, st, 0.5));
    k.line(() => { g.moveTo(-0.5, 0); g.lineTo(0.45, 0); }, lt(st, 0.5), 0.06);
    k.fill(() => { for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; k.C(0.06 + Math.cos(a) * 0.72, Math.sin(a) * 0.72, 0.03); } }, '#e8eef6');
  },
  // 4 Raider: fur mantle, horned iron helm, braided beard
  (k, s, c) => {
    const g = k.g, iron = '#7f8a9a'; torso(k, dk(c, 0.35)); pauldron(k, -0.64, '#8b6b4a', 'fur'); pauldron(k, 0.64, '#8b6b4a', 'fur');
    for (const sy of [-1, 1]) {
      k.ink(() => { g.moveTo(0.0, sy * 0.4); g.bezierCurveTo(0.05, sy * 0.95, -0.3, sy * 1.25, -0.62, sy * 1.15); g.bezierCurveTo(-0.35, sy * 1.0, -0.2, sy * 0.75, -0.18, sy * 0.48); g.closePath(); }, k.lin(0, sy * 0.4, -0.6, sy * 1.15, [[0, '#d9c9a5'], [0.6, '#f4ecd6'], [1, '#fffaf0']]));
      k.line(() => { for (let i = 1; i < 4; i++) { const t = i / 4; g.moveTo(-0.1 - t * 0.45, sy * (0.55 + t * 0.55)); g.lineTo(-0.02 - t * 0.5, sy * (0.45 + t * 0.6)); } }, '#a8987a', 0.03);
    }
    k.ink(() => { g.moveTo(0.55, -0.12); g.quadraticCurveTo(0.95, -0.1, 0.98, 0); g.quadraticCurveTo(0.95, 0.1, 0.55, 0.12); }, k.lin(0.5, 0, 1, 0, [[0, '#c96a2a'], [1, '#f0a050']]));
    k.line(() => { for (let x = 0.62; x < 0.95; x += 0.08) { g.moveTo(x, -0.09); g.lineTo(x + 0.04, 0.09); } }, '#8a4518', 0.025);
    k.ink(() => k.C(0.06, 0, 0.58), k.dome(0.04, 0, 0.58, iron, 0.55));
    k.line(() => { g.moveTo(-0.52, 0); g.lineTo(0.64, 0); g.moveTo(0.06, -0.58); g.lineTo(0.06, 0.58); }, dk(iron, 0.35), 0.11);
    k.line(() => { g.moveTo(-0.52, 0); g.lineTo(0.64, 0); g.moveTo(0.06, -0.58); g.lineTo(0.06, 0.58); }, lt(iron, 0.35), 0.05);
    k.ink(() => k.P([0.55, -0.07, 0.78, -0.05, 0.78, 0.05, 0.55, 0.07]), k.metal(-0.07, 0.07, iron), k.ow * 0.7);
    eyes(k, 'glow', '#bfe3ff', 0.52, 0.24);
  },
  // 5 Legion: bronze helm with a transverse bristle crest, banded shoulders
  (k, s, c) => {
    const g = k.g, br = '#c98d3d'; torso(k, '#8a2c2c', br);
    for (const sy of [-1, 1]) for (let i = 0; i < 3; i++) k.ink(() => { g.ellipse(-0.1 + i * 0.05, sy * (0.55 + i * 0.1), 0.34 - i * 0.04, 0.16, 0, 0, TAU); }, k.metal(-0.2, 0.2, i % 2 ? dk(br, 0.1) : br), k.ow * 0.8);
    k.ink(() => k.C(0.06, 0, 0.58), k.dome(0.06, 0, 0.58, br, 0.55));
    k.ink(() => { k.E(0.38, -0.36, 0.22, 0.12, -0.5); k.E(0.38, 0.36, 0.22, 0.12, 0.5); }, k.metal(-0.4, 0.4, dk(br, 0.1)), k.ow * 0.7);
    k.ink(() => k.E(0.02, 0, 0.17, 0.98), k.lin(-0.17, 0, 0.17, 0, [[0, dk(c, 0.45)], [0.5, lt(c, 0.25)], [1, dk(c, 0.3)]]));
    k.line(() => { for (let y = -0.9; y <= 0.9; y += 0.07) { g.moveTo(-0.12, y); g.lineTo(0.14, y * 1.02); } }, dk(c, 0.5), 0.022);
    k.line(() => { g.moveTo(0.0, -0.95); g.lineTo(0.0, 0.95); }, lt(c, 0.5), 0.03);
    eyes(k, 'angry', '#fff', 0.5, 0.2);
  },
  // 6 Knight: great helm with a cross visor and plume, riveted spiked pauldrons
  (k, s, c) => {
    const g = k.g, st = '#9aa3b5', gold = '#e0b040'; torso(k, dk(c, 0.45), gold);
    pauldron(k, -0.66, st, 'spiked', gold); pauldron(k, 0.66, st, 'spiked', gold);
    k.ink(() => { g.moveTo(-0.1, 0); g.bezierCurveTo(-0.4, -0.3, -0.9, -0.2, -1.1, 0.05); g.bezierCurveTo(-0.8, 0.1, -0.4, 0.25, -0.1, 0); }, k.lin(-1.1, 0, 0, 0, [[0, lt(c, 0.3)], [1, dk(c, 0.2)]]));
    k.line(() => { for (let i = 1; i < 6; i++) { const x = -0.15 - i * 0.16; g.moveTo(x, -0.02); g.lineTo(x - 0.1, -0.12 + i * 0.01); g.moveTo(x, 0.02); g.lineTo(x - 0.1, 0.12); } }, dk(c, 0.35), 0.03);
    k.ink(() => { g.roundRect(-0.5, -0.56, 1.1, 1.12, 0.32); }, k.dome(0.02, 0, 0.75, st, 0.5));
    k.fill(() => { g.rect(0.5, -0.4, 0.09, 0.8); g.rect(0.3, -0.05, 0.3, 0.1); }, '#0c0a10');
    k.fill(() => { g.rect(0.52, -0.3, 0.05, 0.6); }, rgba(lt(c, 0.4), 0.85));
    k.line(() => { g.moveTo(-0.35, 0); g.lineTo(0.32, 0); g.moveTo(-0.05, -0.32); g.lineTo(-0.05, 0.32); }, gold, 0.07);
    k.fill(() => { for (const [x, y] of [[0.38, -0.42], [0.38, 0.42], [-0.38, -0.42], [-0.38, 0.42]]) k.C(x, y, 0.04); }, '#e8eef6');
  },
  // 7 Warden: elongated sallet with a flowing plume, big gold-trimmed spikes
  (k, s, c) => {
    const g = k.g, st = '#c3cbdb', gold = '#f0c050'; torso(k, dk(c, 0.5), gold);
    pauldron(k, -0.68, st, 'spiked', gold); pauldron(k, 0.68, st, 'spiked', gold);
    for (const [w, o] of [[0.36, 0], [0.22, -0.18], [0.22, 0.18]]) k.ink(() => { g.moveTo(0.1, o * 0.3); g.bezierCurveTo(-0.4, o - w, -0.9, o + w * 0.3, -1.3, o * 1.6); g.bezierCurveTo(-0.85, o + w * 0.9, -0.4, o + w, 0.1, o * 0.3); }, k.lin(-1.3, 0, 0.1, 0, [[0, lt(c, 0.45)], [0.5, c], [1, dk(c, 0.3)]]));
    k.ink(() => { g.moveTo(0.66, 0); g.bezierCurveTo(0.66, -0.62, -0.2, -0.66, -0.75, -0.18); g.quadraticCurveTo(-0.85, 0, -0.75, 0.18); g.bezierCurveTo(-0.2, 0.66, 0.66, 0.62, 0.66, 0); }, k.dome(0.0, 0, 0.8, st, 0.55));
    k.line(() => { g.moveTo(0.66, 0); g.bezierCurveTo(0.66, -0.5, -0.15, -0.54, -0.6, -0.15); g.moveTo(0.66, 0); g.bezierCurveTo(0.66, 0.5, -0.15, 0.54, -0.6, 0.15); }, gold, 0.06);
    k.ink(() => { g.moveTo(0.56, -0.38); g.quadraticCurveTo(0.72, 0, 0.56, 0.38); g.lineTo(0.48, 0.34); g.quadraticCurveTo(0.6, 0, 0.48, -0.34); g.closePath(); }, '#0c0a10', k.ow * 0.5);
    k.line(() => { g.moveTo(0.56, -0.26); g.quadraticCurveTo(0.65, 0, 0.56, 0.26); }, rgba(lt(c, 0.5), 0.9), 0.04);
  },
  // 8 Reaper: tattered cloak, bone pauldrons, deep hood with ember eyes
  (k, s, c) => {
    const g = k.g, cl = '#2a2232';
    k.ink(() => { g.moveTo(0.2, -0.9); for (let i = 0; i <= 12; i++) { const a = -Math.PI / 2 - (i / 12) * Math.PI, r = 0.95 + (i % 2 ? 0.18 : 0); g.lineTo(-0.15 + Math.cos(a) * r * 0.62, Math.sin(a) * r); } g.lineTo(0.2, 0.9); g.closePath(); }, k.dome(-0.2, 0, 1, cl, 0.2));
    pauldron(k, -0.66, '#d8ccb2', 'bone'); pauldron(k, 0.66, '#d8ccb2', 'bone');
    k.ink(() => { g.moveTo(0.64, 0); g.arc(0.06, 0, 0.62, 0, Math.PI * 0.78); g.quadraticCurveTo(-0.7, 0.25, -1.15, 0.05); g.lineTo(-0.95, -0.05); g.quadraticCurveTo(-0.7, -0.25, -0.43, -0.42); g.arc(0.06, 0, 0.62, -Math.PI * 0.78, 0); }, k.dome(-0.1, 0, 0.9, '#3a3044', 0.25));
    k.line(() => { g.moveTo(-1.0, 0); g.quadraticCurveTo(-0.4, 0.05, 0.2, 0); g.moveTo(-0.6, -0.3); g.quadraticCurveTo(-0.2, -0.35, 0.15, -0.4); g.moveTo(-0.6, 0.3); g.quadraticCurveTo(-0.2, 0.35, 0.15, 0.4); }, '#1a1420', 0.04);
    k.ink(() => k.E(0.44, 0, 0.24, 0.42), k.rad(0.48, 0, 0.42, [[0, '#1a0806'], [0.7, '#0a0608'], [1, '#2a1c26']]), k.ow * 0.6);
    eyes(k, 'glow', c, 0.5, 0.15);
  },
  // 9 Paladin: gold winged helm with a forehead gem, white and gold sun plates
  (k, s, c) => {
    const g = k.g, wh = '#f0ede6', gold = '#e9b949'; torso(k, '#e9e2d2', gold);
    k.fill(() => { k.C(-0.25, 0, 0.18); }, gold);
    pauldron(k, -0.68, wh, 'plates', gold); pauldron(k, 0.68, wh, 'plates', gold);
    k.line(() => { g.arc(-0.06, -0.68, 0.36, 0, TAU); g.moveTo(-0.06 + 0.36, 0.68); g.arc(-0.06, 0.68, 0.36, 0, TAU); }, gold, 0.06);
    for (const sy of [-1, 1]) for (let i = 2; i >= 0; i--) {
      const len = 1.05 - i * 0.18, sp = 0.5 + i * 0.12;
      k.ink(() => { g.moveTo(0.1, sy * 0.4); g.quadraticCurveTo(-0.2, sy * (sp + 0.45), -len, sy * (sp + 0.2 - i * 0.05)); g.quadraticCurveTo(-0.4, sy * (sp - 0.05), -0.1, sy * 0.3); g.closePath(); }, k.lin(0, 0, -len, sy * sp, [[0, wh], [1, i === 0 ? lt(gold, 0.3) : '#ffffff']]));
    }
    k.ink(() => k.C(0.06, 0, 0.58), k.dome(0.06, 0, 0.58, gold, 0.6));
    k.ink(() => { g.roundRect(-0.48, -0.12, 1.05, 0.24, 0.1); }, k.metal(-0.12, 0.12, wh), k.ow * 0.7);
    k.ink(() => { g.moveTo(0.62, -0.05); g.lineTo(0.62, 0.05); g.lineTo(0.38, 0.05); g.lineTo(0.38, -0.05); g.closePath(); }, '#1a1208', k.ow * 0.4);
    k.ink(() => k.P([0.4, 0, 0.5, -0.1, 0.6, 0, 0.5, 0.1]), k.rad(0.5, 0, 0.12, [[0, '#fff3c8'], [0.5, c], [1, dk(c, 0.4)]], 0.47, -0.03), k.ow * 0.6);
    k.fill(() => k.E(-0.05, -0.2, 0.22, 0.09, -0.3), 'rgba(255,255,255,0.45)');
  },
  // 10 Tidelord: teal scale armour, spiked gold crown with pearls, translucent fin crest
  (k, s, c) => {
    const g = k.g, tl = '#1f9e93', gold = '#ffd34d'; torso(k, dk(tl, 0.25), gold);
    pauldron(k, -0.66, tl, 'scales'); pauldron(k, 0.66, tl, 'scales');
    k.ink(() => k.C(0.06, 0, 0.6), k.dome(0.06, 0, 0.6, tl, 0.45));
    k.line(() => { for (let r = 0.15; r < 0.55; r += 0.13) for (let a = 0; a < TAU; a += 0.5) { g.moveTo(0.06 + Math.cos(a) * r + 0.05, Math.sin(a) * r); g.arc(0.06 + Math.cos(a) * r, Math.sin(a) * r, 0.05, 0, Math.PI); } }, dk(tl, 0.35), 0.02);
    k.ink(() => { for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU + 0.35, a0 = a - 0.22, a1 = a + 0.22; g.moveTo(0.06 + Math.cos(a0) * 0.6, Math.sin(a0) * 0.6); g.lineTo(0.06 + Math.cos(a) * (i % 2 ? 0.98 : 0.86), Math.sin(a) * (i % 2 ? 0.98 : 0.86)); g.lineTo(0.06 + Math.cos(a1) * 0.6, Math.sin(a1) * 0.6); g.closePath(); } }, k.rad(0.06, 0, 1, [[0.5, lt(gold, 0.4)], [1, dk(gold, 0.3)]]));
    k.ink(() => { g.moveTo(0.06 + 0.66, 0); g.arc(0.06, 0, 0.66, 0, TAU); g.moveTo(0.06 + 0.54, 0); g.arc(0.06, 0, 0.54, 0, TAU, true); }, k.rad(0.06, 0, 0.66, [[0.8, lt(gold, 0.3)], [1, dk(gold, 0.35)]]));
    k.fill(() => { for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU + 0.35; k.C(0.06 + Math.cos(a) * 0.6, Math.sin(a) * 0.6, 0.05); } }, '#f4f0ff');
    k.ink(() => { g.moveTo(0.55, 0); g.bezierCurveTo(0.3, -0.18, -0.4, -0.2, -0.95, 0); g.bezierCurveTo(-0.4, 0.2, 0.3, 0.18, 0.55, 0); }, k.lin(0, -0.2, 0, 0.2, [[0, rgba('#7ff5e6', 0.75)], [0.5, rgba('#e6fffb', 0.9)], [1, rgba('#2fbfae', 0.75)]]));
    k.line(() => { for (let x = -0.8; x < 0.5; x += 0.14) { g.moveTo(x, -0.12 * (1 - Math.abs(x) * 0.6)); g.lineTo(x + 0.06, 0.12 * (1 - Math.abs(x) * 0.6)); } }, rgba('#1f7f78', 0.6), 0.02);
    eyes(k, 'glow', c, 0.52, 0.24);
  },
  // 11 Titan: obsidian armour with molten cracks, curled ram horns, spiked crown, white-hot eyes
  (k, s, c) => {
    const g = k.g, ob = '#2c2632', lava = '#ff8a2a';
    k.fill(() => k.C(0, 0, 1.25), k.rad(0, 0, 1.25, [[0.55, rgba(lava, 0.35)], [1, rgba(lava, 0)]]));
    torso(k, ob); k.line(() => { g.moveTo(-0.55, -0.6); g.lineTo(-0.35, -0.3); g.lineTo(-0.5, 0); g.lineTo(-0.3, 0.35); g.lineTo(-0.45, 0.65); }, lava, 0.05);
    pauldron(k, -0.7, '#3a3340', 'titan'); pauldron(k, 0.7, '#3a3340', 'titan');
    for (const sy of [-1, 1]) {
      k.ink(() => { g.moveTo(0.1, sy * 0.45); g.bezierCurveTo(0.0, sy * 1.15, -0.75, sy * 1.25, -0.8, sy * 0.75); g.bezierCurveTo(-0.82, sy * 0.45, -0.45, sy * 0.45, -0.45, sy * 0.7); g.bezierCurveTo(-0.5, sy * 0.85, -0.25, sy * 0.9, -0.2, sy * 0.5); g.closePath(); }, k.lin(0, sy * 0.4, -0.6, sy * 1.2, [[0, '#4a4048'], [0.5, '#7a6a6a'], [1, '#d9cbb5']]));
      k.line(() => { for (let i = 1; i < 6; i++) { const t = i / 6; g.moveTo(0.05 - t * 0.7, sy * (0.55 + Math.sin(t * Math.PI) * 0.5)); g.lineTo(0.0 - t * 0.7, sy * (0.45 + Math.sin(t * Math.PI) * 0.62)); } }, '#2a2228', 0.03);
    }
    k.ink(() => k.C(0.06, 0, 0.6), k.dome(0.06, 0, 0.6, ob, 0.35));
    k.ink(() => { for (let i = 0; i < 7; i++) { const a = Math.PI * 0.55 + (i / 6) * Math.PI * 0.9, a0 = a - 0.16, a1 = a + 0.16; g.moveTo(0.06 + Math.cos(a0) * 0.45, Math.sin(a0) * 0.45); g.lineTo(0.06 + Math.cos(a) * 0.86, Math.sin(a) * 0.86); g.lineTo(0.06 + Math.cos(a1) * 0.45, Math.sin(a1) * 0.45); g.closePath(); } }, k.lin(-0.8, 0, 0, 0, [[0, '#b8a070'], [1, '#e8d090']]));
    k.ink(() => k.C(0.02, 0, 0.42), k.dome(0.02, 0, 0.42, '#3a3340', 0.4), k.ow * 0.7);
    k.line(() => { g.moveTo(-0.3, -0.2); g.lineTo(-0.1, -0.05); g.lineTo(-0.2, 0.15); g.lineTo(0.05, 0.25); g.moveTo(-0.1, -0.05); g.lineTo(0.15, -0.2); }, lava, 0.045);
    k.line(() => { g.moveTo(-0.3, -0.2); g.lineTo(-0.1, -0.05); g.lineTo(-0.2, 0.15); g.lineTo(0.05, 0.25); }, '#fff2c2', 0.015);
    eyes(k, 'glow', '#fff2c2', 0.52, 0.22);
    k.fill(() => { k.E(0.52, -0.22, 0.2, 0.12); k.E(0.52, 0.22, 0.2, 0.12); }, k.rad(0.52, 0, 0.45, [[0, rgba(lava, 0.55)], [1, rgba(lava, 0)]]));
  },
];

// ---------------------------------------------------------------- weapons (world units, grip at the origin, pointing +x)
function grip(k, x0, x1, w, c, wrap = '#2a1a12') {
  const g = k.g;
  k.ink(() => { g.roundRect(x0, -w, x1 - x0, w * 2, w); }, k.metal(-w, w, c));
  k.line(() => { for (let x = x0 + w * 1.2; x < x1 - w; x += w * 1.6) { g.moveTo(x, -w); g.lineTo(x + w * 0.8, w); } }, wrap, w * 0.45);
}
function glove(k, size, c) {
  k.ink(() => k.E(0, 0, size * 0.85, size), k.dome(0, 0, size, c, 0.45));
  k.line(() => { k.g.moveTo(size * 0.3, -size * 0.6); k.g.lineTo(size * 0.3, size * 0.6); }, dk(c, 0.35), size * 0.18);
}
const STEEL = '#c9d3e0';
const WEAPON = [
  // 0 knobbly stick with a twig and a leaf
  (k, L, t) => {
    const g = k.g;
    k.ink(() => { g.moveTo(-6, -2.5 * t); g.quadraticCurveTo(L * 0.5, -4 * t, L, -2 * t); g.lineTo(L + 1, 2.5 * t); g.quadraticCurveTo(L * 0.5, 4.5 * t, -6, 2.8 * t); g.closePath(); }, k.lin(0, -4, 0, 4, [[0, '#b58552'], [0.5, '#8a5f36'], [1, '#5e3c20']]));
    k.ink(() => { g.moveTo(L * 0.55, -2); g.lineTo(L * 0.72, -10 * t); g.lineTo(L * 0.66, -2); }, '#7a522e');
    k.ink(() => { g.moveTo(L * 0.72, -10 * t); g.quadraticCurveTo(L * 0.9, -16 * t, L * 0.95, -8 * t); g.quadraticCurveTo(L * 0.82, -6 * t, L * 0.72, -10 * t); }, k.lin(L * 0.7, 0, L, 0, [[0, '#4c9a33'], [1, '#a8e06a']]));
    k.fill(() => { k.C(L * 0.3, 0.5, 1.6); k.C(L * 0.75, -0.5, 1.4); }, '#5e3c20');
  },
  // 1 studded club with iron bands
  (k, L, t) => {
    const g = k.g;
    k.ink(() => { g.moveTo(-6, -3 * t); g.lineTo(L * 0.45, -4 * t); g.quadraticCurveTo(L * 0.9, -9 * t, L + 2, -6 * t); g.quadraticCurveTo(L + 6, 0, L + 2, 6 * t); g.quadraticCurveTo(L * 0.9, 9 * t, L * 0.45, 4 * t); g.lineTo(-6, 3 * t); g.closePath(); }, k.lin(0, -9 * t, 0, 9 * t, [[0, '#c48a52'], [0.45, '#8c5a30'], [1, '#4e2e16']]));
    for (const x of [L * 0.5, L * 0.82]) k.ink(() => { g.rect(x - 1.5, -(x / L) * 9 * t - 1, 3, (x / L) * 18 * t + 2); }, k.metal(-9, 9, '#7d8796'), 1.2);
    k.ink(() => { for (const [x, y] of [[0.66, -0.55], [0.66, 0.55], [0.95, -0.4], [0.95, 0.4], [0.74, 0]]) k.C(L * x, y * 9 * t, 1.6 * t); }, '#d8dde6', 1);
  },
  // 2 dagger: leather grip, gold guard, leaf blade with a fuller
  (k, L, t) => {
    const g = k.g, b0 = L * 0.28;
    k.ink(() => { g.moveTo(b0, -4.5 * t); g.quadraticCurveTo(L * 0.75, -6 * t, L + 4, 0); g.quadraticCurveTo(L * 0.75, 6 * t, b0, 4.5 * t); g.closePath(); }, k.metal(-6 * t, 6 * t, STEEL));
    k.line(() => { g.moveTo(b0 + 2, 0); g.lineTo(L * 0.85, 0); }, '#8b95a5', 1.6 * t);
    k.line(() => { g.moveTo(b0 + 3, -3 * t); g.quadraticCurveTo(L * 0.7, -4.2 * t, L + 1, -0.6); }, 'rgba(255,255,255,0.85)', 0.9);
    k.ink(() => { g.roundRect(b0 - 3, -9 * t, 5, 18 * t, 2); }, k.metal(-9, 9, '#e0b040'));
    grip(k, -7, b0 - 3, 2.6 * t, '#6a3f22'); k.ink(() => k.C(-8, 0, 3 * t), k.dome(-8, 0, 3, '#e0b040'));
  },
  // 3 arming sword
  (k, L, t) => {
    const g = k.g, b0 = L * 0.2;
    k.ink(() => { g.moveTo(b0, -4.2 * t); g.lineTo(L * 0.9, -3.6 * t); g.lineTo(L + 5, 0); g.lineTo(L * 0.9, 3.6 * t); g.lineTo(b0, 4.2 * t); g.closePath(); }, k.metal(-4.2 * t, 4.2 * t, STEEL));
    k.line(() => { g.moveTo(b0 + 2, 0); g.lineTo(L * 0.92, 0); }, 'rgba(255,255,255,0.8)', 1);
    k.line(() => { g.moveTo(b0 + 2, -3.2 * t); g.lineTo(L * 0.88, -2.8 * t); }, 'rgba(255,255,255,0.55)', 0.8);
    k.ink(() => { g.moveTo(b0 - 4, -13 * t); g.quadraticCurveTo(b0, -6, b0 + 1, -13 * t); g.lineTo(b0 + 1, 13 * t); g.quadraticCurveTo(b0, 6, b0 - 4, 13 * t); g.closePath(); }, k.metal(-13, 13, '#d9a93a'));
    grip(k, -7, b0 - 4, 2.6 * t, '#3a5a8a'); k.ink(() => k.C(-8.5, 0, 3.6 * t), k.dome(-8.5, 0, 3.6, '#d9a93a'));
  },
  // 4 bearded axe on a wooden haft
  (k, L, t) => {
    const g = k.g, hx = L * 0.78;
    k.ink(() => { g.roundRect(-8, -2.6 * t, L + 6, 5.2 * t, 2.6 * t); }, k.lin(0, -3 * t, 0, 3 * t, [[0, '#b07a48'], [1, '#5a3a1e']]));
    k.ink(() => { g.moveTo(hx - 6 * t, -3 * t); g.quadraticCurveTo(hx - 8 * t, -16 * t, hx - 14 * t, -26 * t); g.quadraticCurveTo(hx + 8 * t, -24 * t, hx + 14 * t, -14 * t); g.quadraticCurveTo(hx + 8 * t, -6 * t, hx + 6 * t, -3 * t); g.closePath(); }, k.lin(hx, -26 * t, hx, -3 * t, [[0, '#f0f4fa'], [0.25, STEEL], [1, '#5c6676']]));
    k.line(() => { g.moveTo(hx - 13 * t, -25 * t); g.quadraticCurveTo(hx + 8 * t, -23 * t, hx + 13 * t, -14 * t); }, '#ffffff', 1.4);
    k.ink(() => { g.moveTo(hx - 4 * t, 3 * t); g.lineTo(hx + 4 * t, 3 * t); g.lineTo(hx + 1, 9 * t); g.closePath(); }, '#7d8796');
    k.ink(() => { g.rect(hx - 6 * t, -4 * t, 12 * t, 8 * t); }, k.metal(-4 * t, 4 * t, '#6d7686'), 1.2);
    k.fill(() => { k.C(hx - 3 * t, 0, 1.2 * t); k.C(hx + 3 * t, 0, 1.2 * t); }, '#e8eef6');
    k.line(() => { for (let x = -4; x < 8; x += 3) { g.moveTo(x, -2.6 * t); g.lineTo(x + 1.5, 2.6 * t); } }, '#2a1a12', 1.2);
  },
  // 5 spear with a leaf head, wraps and a tassel
  (k, L, t, c) => {
    const g = k.g, h0 = L * 0.72;
    k.ink(() => { g.roundRect(-14, -2.2 * t, h0 + 16, 4.4 * t, 2 * t); }, k.lin(0, -2.5 * t, 0, 2.5 * t, [[0, '#c89a62'], [1, '#6a4422']]));
    k.line(() => { for (const x0 of [-6, h0 * 0.5]) for (let x = x0; x < x0 + 10; x += 2.5) { g.moveTo(x, -2.4 * t); g.lineTo(x + 1.2, 2.4 * t); } }, '#3a2418', 1.4);
    for (let i = 0; i < 4; i++) k.line(() => { g.moveTo(h0 - 2, 0); g.quadraticCurveTo(h0 - 10 - i * 2, (i - 1.5) * 5 * t, h0 - 16 - i * 3, (i - 1.5) * 7 * t); }, i % 2 ? c : lt(c, 0.3), 2.4 * t);
    k.ink(() => { g.moveTo(h0, -3 * t); g.quadraticCurveTo(h0 + L * 0.2, -9 * t, L + 10, 0); g.quadraticCurveTo(h0 + L * 0.2, 9 * t, h0, 3 * t); g.closePath(); }, k.metal(-9 * t, 9 * t, STEEL));
    k.line(() => { g.moveTo(h0 + 2, 0); g.lineTo(L + 6, 0); }, 'rgba(255,255,255,0.85)', 1.1);
    k.ink(() => { g.rect(h0 - 4, -3.4 * t, 5, 6.8 * t); }, k.metal(-4, 4, '#c98d3d'), 1.2);
  },
  // 6 flanged, spiked mace
  (k, L, t) => {
    const g = k.g, hx = L * 0.86, R = 9 * t;
    grip(k, -8, hx - R * 0.6, 2.8 * t, '#7d8796', '#3a3a48');
    k.ink(() => { g.rect(-2, -3.6 * t, 4, 7.2 * t); }, k.metal(-4, 4, '#e0b040'), 1.2);
    k.ink(() => { for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, a0 = a - 0.25, a1 = a + 0.25; g.moveTo(hx + Math.cos(a0) * R * 0.9, Math.sin(a0) * R * 0.9); g.lineTo(hx + Math.cos(a) * R * 1.75, Math.sin(a) * R * 1.75); g.lineTo(hx + Math.cos(a1) * R * 0.9, Math.sin(a1) * R * 0.9); g.closePath(); } }, k.rad(hx, 0, R * 1.8, [[0.4, '#eef2f8'], [1, '#6c7584']]));
    k.ink(() => k.C(hx, 0, R), k.rad(hx, 0, R, [[0, '#f2f5fa'], [0.5, '#a8b2c2'], [1, '#4e5664']], hx - R * 0.35, -R * 0.35));
    k.fill(() => k.C(hx, 0, R * 0.35), k.rad(hx, 0, R * 0.35, [[0, '#ffe9a8'], [1, '#d56be6']]));
  },
  // 7 halberd: long pole, axe blade, top spike, back hook, ribbon
  (k, L, t, c) => {
    const g = k.g, hx = L * 0.84;
    k.ink(() => { g.roundRect(-16, -2.2 * t, hx + 12, 4.4 * t, 2 * t); }, k.lin(0, -2.5 * t, 0, 2.5 * t, [[0, '#8a6a8a'], [1, '#3a2638']]));
    k.ink(() => { g.moveTo(hx - 8, -2); g.bezierCurveTo(hx - 12, -12 * t, hx - 6, -24 * t, hx + 2, -26 * t); g.quadraticCurveTo(hx + 12, -16 * t, hx + 10, -2); g.closePath(); }, k.lin(hx, -26 * t, hx, 0, [[0, '#f4f7fb'], [0.3, STEEL], [1, '#596273']]));
    k.line(() => { g.moveTo(hx - 10, -14 * t); g.bezierCurveTo(hx - 7, -22 * t, hx - 2, -25 * t, hx + 2, -25 * t); }, '#ffffff', 1.3);
    k.ink(() => { g.moveTo(hx - 2, 2); g.quadraticCurveTo(hx + 2, 10 * t, hx - 6, 15 * t); g.lineTo(hx + 4, 2); g.closePath(); }, '#9aa3b5');
    k.ink(() => { g.moveTo(hx + 6, -3 * t); g.lineTo(L + 14, 0); g.lineTo(hx + 6, 3 * t); g.closePath(); }, k.metal(-3 * t, 3 * t, STEEL));
    k.ink(() => { g.rect(hx - 9, -4 * t, 16, 8 * t); }, k.metal(-4 * t, 4 * t, '#e0b040'), 1.2);
    k.ink(() => { g.moveTo(hx - 12, 1); g.bezierCurveTo(hx - 22, 8 * t, hx - 30, 2 * t, hx - 40, 10 * t); g.lineTo(hx - 34, 13 * t); g.bezierCurveTo(hx - 26, 6 * t, hx - 18, 13 * t, hx - 10, 5); g.closePath(); }, k.lin(hx - 40, 0, hx, 0, [[0, dk(c, 0.3)], [1, lt(c, 0.2)]]));
  },
  // 8 scythe: twisted dark haft, huge curved blade with an ember edge
  (k, L, t, c) => {
    const g = k.g, hx = L * 0.9;
    k.ink(() => { g.moveTo(-14, -2.6 * t); g.bezierCurveTo(L * 0.3, -5 * t, L * 0.6, 1 * t, hx + 4, -3 * t); g.lineTo(hx + 4, 3 * t); g.bezierCurveTo(L * 0.6, 6 * t, L * 0.3, 0, -14, 2.6 * t); g.closePath(); }, k.lin(0, -4 * t, 0, 4 * t, [[0, '#5a4a5e'], [1, '#1c141e']]));
    k.line(() => { for (let x = -10; x < hx; x += 9) { g.moveTo(x, -2.4 * t); g.lineTo(x + 5, 2.4 * t); } }, '#0e0a10', 1.2);
    k.ink(() => { g.moveTo(hx + 2, -4 * t); g.bezierCurveTo(hx + 4, -26 * t, hx - 26 * t, -44 * t, hx - 58 * t, -40 * t); g.bezierCurveTo(hx - 30 * t, -34 * t, hx - 8 * t, -20 * t, hx - 6, -3 * t); g.closePath(); }, k.lin(hx, -4 * t, hx - 30 * t, -44 * t, [[0, '#4a4550'], [0.6, '#8c8696'], [1, '#d8d2e0']]));
    k.line(() => { g.moveTo(hx - 56 * t, -40.5 * t); g.bezierCurveTo(hx - 26 * t, -44 * t, hx + 3, -26 * t, hx + 2, -6 * t); }, c, 2.6 * t);
    k.line(() => { g.moveTo(hx - 54 * t, -40.5 * t); g.bezierCurveTo(hx - 26 * t, -43 * t, hx + 2, -26 * t, hx + 1, -8 * t); }, '#fff1c8', 0.9 * t);
    k.ink(() => k.C(hx, 0, 5 * t), k.dome(hx, 0, 5 * t, '#d8ccb2'));
    k.fill(() => { k.C(hx + 1.5 * t, -1.5 * t, 1.2 * t); k.C(hx + 1.5 * t, 1.5 * t, 1.2 * t); }, '#ff6a3d');
  },
  // 9 greatsword with a winged gold guard, gem and runes
  (k, L, t, c) => {
    const g = k.g, b0 = L * 0.2;
    k.ink(() => { g.moveTo(b0, -7 * t); g.lineTo(L * 0.86, -6 * t); g.lineTo(L + 8, 0); g.lineTo(L * 0.86, 6 * t); g.lineTo(b0, 7 * t); g.closePath(); }, k.metal(-7 * t, 7 * t, '#d6dee9'));
    k.fill(() => { g.moveTo(b0 + 6, -1.6 * t); g.lineTo(L * 0.8, -1.2 * t); g.lineTo(L * 0.8, 1.2 * t); g.lineTo(b0 + 6, 1.6 * t); }, '#8a94a6');
    k.fill(() => { for (let x = b0 + 12; x < L * 0.7; x += 11) { g.moveTo(x, -1); g.lineTo(x + 3, 0); g.lineTo(x, 1); g.lineTo(x - 3, 0); } }, rgba(lt(c, 0.4), 0.95));
    k.line(() => { g.moveTo(b0 + 3, -5.8 * t); g.lineTo(L * 0.86, -5 * t); }, 'rgba(255,255,255,0.9)', 1);
    for (const sy of [-1, 1]) k.ink(() => { g.moveTo(b0 + 2, sy * 4); g.quadraticCurveTo(b0 - 2, sy * 16 * t, b0 - 12 * t, sy * 22 * t); g.quadraticCurveTo(b0 + 2, sy * 18 * t, b0 + 6, sy * 8 * t); g.quadraticCurveTo(b0 + 8, sy * 6, b0 + 5, sy * 4); g.closePath(); }, k.lin(b0, 0, b0 - 10, sy * 22 * t, [[0, '#ffe08a'], [1, '#b07a1e']]));
    k.ink(() => k.C(b0 + 1, 0, 4.2 * t), k.rad(b0 + 1, 0, 4.2 * t, [[0, '#fff0c8'], [0.5, c], [1, dk(c, 0.5)]], b0, -1.5 * t));
    grip(k, -10, b0 - 3, 3 * t, '#7a2a2a', '#d9a93a'); k.ink(() => k.C(-11, 0, 4 * t), k.dome(-11, 0, 4 * t, '#e9b949'));
  },
  // 10 trident: gold shaft, three barbed prongs, sea-glass glow
  (k, L, t, c) => {
    const g = k.g, hx = L * 0.74;
    k.fill(() => k.E(L * 0.9, 0, L * 0.25, 16 * t), k.rad(L * 0.9, 0, L * 0.25, [[0, 'rgba(120,255,235,0.45)'], [1, 'rgba(120,255,235,0)']]));
    k.ink(() => { g.roundRect(-16, -2.3 * t, hx + 18, 4.6 * t, 2.3 * t); }, k.metal(-2.3 * t, 2.3 * t, '#e9c24a'));
    k.line(() => { for (let x = -8; x < hx - 6; x += 12) { g.moveTo(x, -2.3 * t); g.lineTo(x, 2.3 * t); } }, '#8a6418', 1.4);
    k.ink(() => { g.moveTo(hx, -12 * t); g.quadraticCurveTo(hx - 6 * t, 0, hx, 12 * t); g.lineTo(hx + 4 * t, 12 * t); g.quadraticCurveTo(hx + 1, 0, hx + 4 * t, -12 * t); g.closePath(); }, k.metal(-12 * t, 12 * t, '#e9c24a'));
    for (const y of [-11, 0, 11]) {
      const len = y ? L * 0.22 : L * 0.3;
      k.ink(() => { g.moveTo(hx + 2, y * t - 2 * t); g.lineTo(hx + len, y * t - 1.4 * t); g.lineTo(hx + len + 8 * t, y * t); g.lineTo(hx + len, y * t + 1.4 * t); g.lineTo(hx + 2, y * t + 2 * t); g.closePath(); }, k.metal(y * t - 2 * t, y * t + 2 * t, '#7ff5e6'));
      k.ink(() => { g.moveTo(hx + len - 1, y * t + (y < 0 ? -1 : 1) * 1.2 * t); g.lineTo(hx + len - 6 * t, y * t + (y < 0 ? -1 : 1) * 5 * t); g.lineTo(hx + len - 4 * t, y * t); g.closePath(); }, '#5fd8c8', 1);
    }
    k.ink(() => k.C(hx + 1, 0, 3.4 * t), k.rad(hx + 1, 0, 3.4 * t, [[0, '#ffffff'], [0.5, '#7ff5e6'], [1, '#1f9e93']]), 1.2);
  },
  // 11 titan warhammer: spiked obsidian head, glowing runes, molten core
  (k, L, t) => {
    const g = k.g, hx = L * 0.84, H = 14 * t, W = 11 * t, lava = '#ff8a2a';
    k.fill(() => k.E(hx, 0, W * 2.2, H * 1.9), k.rad(hx, 0, H * 2, [[0, rgba(lava, 0.55)], [1, rgba(lava, 0)]]));
    k.ink(() => { g.roundRect(-16, -3 * t, hx + 10, 6 * t, 3 * t); }, k.lin(0, -3 * t, 0, 3 * t, [[0, '#5a4a52'], [1, '#1a1418']]));
    k.line(() => { for (let x = -10; x < hx - W; x += 10) { g.moveTo(x, -3 * t); g.lineTo(x + 3, 3 * t); } }, '#d9a93a', 1.6);
    k.ink(() => { for (const sy of [-1, 1]) { g.moveTo(hx - W * 0.5, sy * H); g.lineTo(hx, sy * (H + 12 * t)); g.lineTo(hx + W * 0.5, sy * H); g.closePath(); } g.moveTo(hx + W, -4 * t); g.lineTo(hx + W + 12 * t, 0); g.lineTo(hx + W, 4 * t); g.closePath(); }, k.lin(hx - 8, 0, hx + 8, 0, [[0, '#d6cbb8'], [1, '#6a5e58']]));
    k.ink(() => { g.roundRect(hx - W, -H, W * 2, H * 2, 3 * t); }, k.lin(hx - W, -H, hx + W, H, [[0, '#5a5060'], [0.5, '#2c2632'], [1, '#141016']]));
    k.ink(() => { g.roundRect(hx - W - 3 * t, -H * 0.45, W * 2 + 6 * t, H * 0.9, 2 * t); }, k.metal(-H * 0.45, H * 0.45, '#d9a93a'), 1.2);
    k.line(() => { g.moveTo(hx - W * 0.6, -H * 0.75); g.lineTo(hx - W * 0.1, -H * 0.55); g.lineTo(hx + W * 0.5, -H * 0.8); g.moveTo(hx - W * 0.6, H * 0.75); g.lineTo(hx, H * 0.6); g.lineTo(hx + W * 0.55, H * 0.8); }, lava, 2 * t);
    k.ink(() => k.C(hx, 0, 4.5 * t), k.rad(hx, 0, 4.5 * t, [[0, '#ffffff'], [0.4, '#fff2c2'], [1, lava]]), 1.2);
  },
];

const GLOVES = ['#f2c79b', '#e0a878', '#4a3426', '#8a94a6', '#6b4f3a', '#c98d3d', '#9aa3b5', '#c3cbdb', '#2a2232', '#f0ede6', '#1f9e93', '#3a3340'];

function silhouette(src, color = '#ffffff') {
  const c = canvas(src.width, src.height), g = c.getContext('2d');
  g.drawImage(src, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
  return c;
}

export function buildFighterArt() {
  const bodies = [], flashes = [], weapons = [], gloves = [];
  LEVELS.forEach((lvl, i) => {
    const r = radiusFor(i), E = 1.6, size = 2 * E * r * SPR;
    const c = canvas(size, size), g = c.getContext('2d');
    g.translate(size / 2, size / 2); g.scale(r * SPR, r * SPR);
    BODY[i](kit(g, 2.1 / r), SKINS[i % 2 ? 1 : 0], lvl.color);
    bodies.push({ c, ox: size / 2, oy: size / 2 });
    flashes.push({ c: silhouette(c), ox: size / 2, oy: size / 2 });
    const L = reachFor(i) - 0.3 * r, t = 1 + i * 0.09, hh = 18 + 48 * t, back = 20, w = (L + 40 + back) * SPR, h = hh * 2 * SPR;
    const wc = canvas(w, h), wg = wc.getContext('2d');
    wg.translate(back * SPR, h / 2); wg.scale(SPR, SPR);
    const wk = kit(wg, 1.5);
    WEAPON[i](wk, L, t, lvl.color);
    glove(wk, 4 + r * 0.16, GLOVES[i]);
    weapons.push({ c: wc, ox: back * SPR, oy: h / 2, len: L });
    const gs = (4 + r * 0.16) * 2.6 * SPR, gc = canvas(gs, gs), gg = gc.getContext('2d');
    gg.translate(gs / 2, gs / 2); gg.scale(SPR, SPR); glove(kit(gg, 1.5), 4 + r * 0.16, GLOVES[i]);
    gloves.push({ c: gc, ox: gs / 2, oy: gs / 2 });
  });
  return { bodies, flashes, weapons, gloves };
}

// ---------------------------------------------------------------- generic glows, shadows, orbs
export function glowSprite(color = '#ffffff', size = 64) {
  const c = canvas(size, size), g = c.getContext('2d'), h = size / 2;
  const gr = g.createRadialGradient(h, h, 0, h, h, h);
  gr.addColorStop(0, rgba(color, 1)); gr.addColorStop(0.25, rgba(color, 0.55)); gr.addColorStop(1, rgba(color, 0));
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  return c;
}
export function shadowSprite() {
  const c = canvas(64, 64), g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,0.6)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return c;
}
export const ORB_HUES = ['#5ff0ff', '#9dff6a', '#ff7ab8', '#ffb347', '#b58cff'];
// kind 0: glossy marble, 1: cut gold gem, 2: big crystal in a ring setting.
export function orbSprite(kind, r, color) {
  const S = 3, pad = r * 2.4, size = pad * 2 * S, c = canvas(size, size), g = c.getContext('2d');
  g.translate(size / 2, size / 2); g.scale(S, S);
  const k = kit(g, 0.9);
  k.fill(() => k.C(0, 0, pad), k.rad(0, 0, pad, [[0, rgba(color, 0.5)], [0.35, rgba(color, 0.18)], [1, rgba(color, 0)]]));
  if (kind === 0) {
    k.ink(() => k.C(0, 0, r), k.rad(0, 0, r, [[0, lt(color, 0.7)], [0.5, color], [1, dk(color, 0.45)]], -r * 0.35, -r * 0.4));
    k.fill(() => k.E(-r * 0.3, -r * 0.38, r * 0.38, r * 0.22, -0.6), 'rgba(255,255,255,0.9)');
  } else if (kind === 1) {
    const pts = []; for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + Math.PI / 8; pts.push(Math.cos(a) * r * 1.1, Math.sin(a) * r * 1.1); }
    k.ink(() => k.P(pts), k.rad(0, 0, r * 1.1, [[0, lt(color, 0.6)], [0.6, color], [1, dk(color, 0.4)]], -r * 0.3, -r * 0.3));
    const inner = []; for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + Math.PI / 8; inner.push(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55); }
    k.fill(() => k.P(inner), lt(color, 0.35));
    k.line(() => { for (let i = 0; i < 8; i++) { g.moveTo(inner[i * 2], inner[i * 2 + 1]); g.lineTo(pts[i * 2], pts[i * 2 + 1]); } }, dk(color, 0.25), 0.5);
    k.fill(() => k.P([-r * 0.55, -r * 0.2, -r * 0.2, -r * 0.55, -r * 0.05, -r * 0.4, -r * 0.4, -r * 0.05]), 'rgba(255,255,255,0.85)');
  } else {
    k.ink(() => { k.C(0, 0, r * 1.05); g.moveTo(r * 0.8, 0); g.arc(0, 0, r * 0.8, 0, TAU, true); }, k.metal(-r, r, '#e9b949'));
    k.ink(() => k.P([0, -r * 0.95, r * 0.7, -r * 0.2, r * 0.45, r * 0.75, -r * 0.45, r * 0.75, -r * 0.7, -r * 0.2]), k.rad(0, 0, r, [[0, lt(color, 0.6)], [0.6, color], [1, dk(color, 0.45)]], -r * 0.2, -r * 0.4));
    k.fill(() => k.P([0, -r * 0.35, r * 0.25, -r * 0.05, 0, r * 0.3, -r * 0.25, -r * 0.05]), lt(color, 0.45));
    k.line(() => { g.moveTo(0, -r * 0.95); g.lineTo(0, -r * 0.35); g.moveTo(r * 0.7, -r * 0.2); g.lineTo(r * 0.25, -r * 0.05); g.moveTo(-r * 0.7, -r * 0.2); g.lineTo(-r * 0.25, -r * 0.05); g.moveTo(r * 0.45, r * 0.75); g.lineTo(0, r * 0.3); g.moveTo(-r * 0.45, r * 0.75); g.lineTo(0, r * 0.3); }, dk(color, 0.2), 0.5);
    k.fill(() => k.P([-r * 0.5, -r * 0.25, -r * 0.1, -r * 0.75, -r * 0.02, -r * 0.55, -r * 0.35, -r * 0.12]), 'rgba(255,255,255,0.9)');
    for (const a of [0.5, 2.6, 4.3]) k.fill(() => k.C(Math.cos(a) * r * 0.92, Math.sin(a) * r * 0.92, r * 0.1), '#ffffff');
  }
  return { c, ox: size / 2, oy: size / 2, s: S };
}

// ---------------------------------------------------------------- floor, props, decals
// Hex stone floor: a large tile-able pattern with per-tile tone, bevels, speckle and cracks.
export function floorPattern() {
  const W = 900, s = W / (10 * Math.sqrt(3)), H = Math.round(12 * s), hw = Math.sqrt(3) * s;
  const c = canvas(W, H), g = c.getContext('2d'), R = rng(11);
  g.fillStyle = '#0c0e13'; g.fillRect(0, 0, W, H);
  const tones = []; for (let i = 0; i < 80; i++) tones.push(R());
  const hexPath = (x, y, sz) => { g.beginPath(); for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + (i / 6) * TAU; g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * sz, y + Math.sin(a) * sz); } g.closePath(); };
  for (let row = -1; row <= 8; row++) for (let col = -1; col <= 10; col++) {
    const x = col * hw + (row & 1 ? hw / 2 : 0), y = row * 1.5 * s;
    const id = (((row % 8) + 8) % 8) * 10 + (((col % 10) + 10) % 10), tn = tones[id];
    const base = tn < 0.1 ? '#2e3546' : tn < 0.16 ? '#302e2e' : tn < 0.22 ? '#28312f' : mix('#22272f', '#343b4b', tn);
    hexPath(x, y, s - 2.6);
    const gr = g.createLinearGradient(x - s, y - s, x + s, y + s);
    gr.addColorStop(0, lt(base, 0.14)); gr.addColorStop(0.5, base); gr.addColorStop(1, dk(base, 0.25));
    g.fillStyle = gr; g.fill();
    hexPath(x, y, s - 4.5); g.strokeStyle = 'rgba(255,255,255,0.07)'; g.lineWidth = 2.5; g.stroke();
    g.fillStyle = 'rgba(0,0,0,0.18)';
    const rr = rng(id * 7 + 3);
    for (let i = 0; i < 18; i++) { const a = rr() * TAU, d = rr() * s * 0.75; g.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d, 1.5 + rr() * 2.5, 1.5 + rr() * 2); }
    g.fillStyle = 'rgba(255,255,255,0.05)';
    for (let i = 0; i < 10; i++) { const a = rr() * TAU, d = rr() * s * 0.75; g.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d, 2, 2); }
    if (tones[(id + 13) % 80] < 0.22) {
      g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 2; g.beginPath();
      let px = x + (rr() - 0.5) * s, py = y - s * 0.7; g.moveTo(px, py);
      for (let i = 0; i < 4; i++) { px += (rr() - 0.5) * s * 0.5; py += s * 0.35; g.lineTo(px, py); }
      g.stroke();
    }
    if (tones[(id + 29) % 80] < 0.15) { g.fillStyle = 'rgba(70,120,60,0.35)'; for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + (((rr() * 6) | 0) / 6) * TAU; g.beginPath(); g.arc(x + Math.cos(a) * s, y + Math.sin(a) * s, 3 + rr() * 5, 0, TAU); g.fill(); } }
  }
  return { c, scale: 1.4 };
}

function stone(k, R, r, base, n = 9, jitter = 0.22) {
  const pts = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU + R() * 0.3, d = r * (1 - jitter / 2 + R() * jitter); pts.push(Math.cos(a) * d, Math.sin(a) * d); }
  k.ink(() => k.P(pts), k.rad(-r * 0.15, -r * 0.2, r * 1.2, [[0, lt(base, 0.3)], [0.6, base], [1, dk(base, 0.45)]], -r * 0.35, -r * 0.4));
  const top = pts.map((v, i) => v * 0.55 + (i % 2 ? -r * 0.15 : -r * 0.12));
  k.fill(() => k.P(top), rgba(lt(base, 0.35), 0.5));
  return pts;
}
// Obstacle sprite with its drop shadow baked in. type: pillar | boulder | crystal | brazier
export function propSprite(type, r, seed, tint = '#b58cff') {
  const S = 1.6, E = r * 1.9, size = 2 * E * S, c = canvas(size, size), g = c.getContext('2d'), R = rng(seed);
  g.translate(size / 2, size / 2); g.scale(S, S);
  const k = kit(g, 2);
  k.fill(() => k.E(r * 0.22, r * 0.28, r * 1.12, r * 1.0), k.rad(r * 0.22, r * 0.28, r * 1.2, [[0.5, 'rgba(0,0,0,0.5)'], [1, 'rgba(0,0,0,0)']]));
  if (type === 'pillar') {
    k.ink(() => { for (let i = 0; i < 20; i++) { const a = (i / 20) * TAU; k.C(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9, r * 0.14); } }, '#6e7482');
    k.ink(() => k.C(0, 0, r * 0.92), k.rad(0, 0, r, [[0, '#a9afbc'], [0.7, '#7c8290'], [1, '#4e5360']], -r * 0.3, -r * 0.3));
    k.line(() => { g.arc(0, 0, r * 0.72, 0, TAU); }, 'rgba(0,0,0,0.3)', 2.5);
    k.line(() => { g.arc(0, 0, r * 0.7, Math.PI * 0.9, Math.PI * 1.6); }, 'rgba(255,255,255,0.35)', 2);
    k.line(() => { g.moveTo(-r * 0.2, -r * 0.6); g.lineTo(0, -r * 0.2); g.lineTo(-r * 0.1, r * 0.1); g.lineTo(r * 0.2, r * 0.35); }, 'rgba(20,20,30,0.7)', 2.2);
    k.fill(() => { k.C(r * 0.5, r * 0.4, r * 0.25); k.C(r * 0.65, r * 0.15, r * 0.16); k.C(r * 0.3, r * 0.6, r * 0.18); }, 'rgba(80,130,70,0.75)');
  } else if (type === 'boulder') {
    for (let i = 0; i < 3; i++) { const a = R() * TAU; g.save(); g.translate(Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85); stone(k, R, r * 0.3, '#6a6660'); g.restore(); }
    stone(k, R, r, '#7a766e', 10);
    k.line(() => { g.moveTo(-r * 0.3, r * 0.2); g.lineTo(r * 0.1, r * 0.05); g.lineTo(r * 0.35, r * 0.4); }, 'rgba(20,18,16,0.6)', 2);
    k.fill(() => { k.C(r * 0.3, -r * 0.45, r * 0.2); k.C(r * 0.48, -r * 0.3, r * 0.14); }, 'rgba(90,140,70,0.7)');
  } else if (type === 'crystal') {
    stone(k, R, r * 0.75, '#3d3a4a', 8);
    k.fill(() => k.C(0, 0, r * 1.5), k.rad(0, 0, r * 1.5, [[0, rgba(tint, 0.35)], [1, rgba(tint, 0)]]));
    const n = 5 + ((R() * 3) | 0);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + R() * 0.5, len = r * (0.7 + R() * 0.6), w = r * (0.16 + R() * 0.1), bx = Math.cos(a) * r * 0.15, by = Math.sin(a) * r * 0.15;
      g.save(); g.translate(bx, by); g.rotate(a);
      k.ink(() => k.P([0, -w, len * 0.8, -w * 0.8, len, 0, len * 0.8, w * 0.8, 0, w]), k.lin(0, -w, 0, w, [[0, lt(tint, 0.6)], [0.5, tint], [1, dk(tint, 0.45)]]));
      k.line(() => { g.moveTo(2, -w * 0.3); g.lineTo(len * 0.85, -w * 0.2); }, 'rgba(255,255,255,0.7)', 1.4);
      g.restore();
    }
    k.ink(() => k.P([0, -r * 0.3, r * 0.26, 0, 0, r * 0.3, -r * 0.26, 0]), lt(tint, 0.5));
  } else if (type === 'brazier') {
    const oct = []; for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + Math.PI / 8; oct.push(Math.cos(a) * r, Math.sin(a) * r); }
    k.ink(() => k.P(oct), k.rad(0, 0, r, [[0, '#8a8f9c'], [1, '#4a4e5a']], -r * 0.3, -r * 0.3));
    k.ink(() => k.C(0, 0, r * 0.72), k.metal(-r, r, '#4a3a30'));
    k.fill(() => k.C(0, 0, r * 0.56), k.rad(0, 0, r * 0.56, [[0, '#fff1b0'], [0.35, '#ff9a2a'], [0.75, '#b8341a'], [1, '#3a1208']]));
    k.fill(() => { for (let i = 0; i < 9; i++) { const a = R() * TAU, d = R() * r * 0.4; k.C(Math.cos(a) * d, Math.sin(a) * d, r * 0.09); } }, 'rgba(60,15,5,0.65)');
  }
  return { c, ox: size / 2, oy: size / 2, s: S };
}
// Breakable barrel / crate, drawn at radius r. crack 0..1 adds damage lines.
export function breakableSprite(type, r, crack = 0) {
  const S = 2, E = r * 1.6, size = 2 * E * S, c = canvas(size, size), g = c.getContext('2d');
  g.translate(size / 2, size / 2); g.scale(S, S);
  const k = kit(g, 1.8);
  k.fill(() => k.E(r * 0.25, r * 0.3, r * 1.05, r * 0.95), k.rad(r * 0.25, r * 0.3, r * 1.1, [[0.5, 'rgba(0,0,0,0.5)'], [1, 'rgba(0,0,0,0)']]));
  if (type === 'barrel') {
    k.ink(() => k.C(0, 0, r), k.rad(0, 0, r, [[0, '#d0874a'], [0.75, '#9a5a2c'], [1, '#5a2e14']], -r * 0.3, -r * 0.3));
    k.line(() => { for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; g.moveTo(Math.cos(a) * r * 0.62, Math.sin(a) * r * 0.62); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } }, 'rgba(60,25,10,0.6)', 1.2);
    k.line(() => g.arc(0, 0, r * 0.86, 0, TAU), '#4a4f5c', 3);
    k.line(() => g.arc(0, 0, r * 0.86, Math.PI, Math.PI * 1.5), '#a8b0bf', 1.2);
    k.ink(() => k.C(0, 0, r * 0.6), k.rad(0, 0, r * 0.6, [[0, '#c88a52'], [1, '#8a5530']], -r * 0.2, -r * 0.2), 1.2);
    k.line(() => { g.moveTo(-r * 0.6, -r * 0.2); g.lineTo(r * 0.6, -r * 0.2); g.moveTo(-r * 0.6, r * 0.2); g.lineTo(r * 0.6, r * 0.2); }, 'rgba(60,25,10,0.55)', 1.2);
    k.fill(() => k.C(r * 0.3, 0, r * 0.08), '#2a1a10');
  } else {
    k.ink(() => { g.rect(-r * 0.9, -r * 0.9, r * 1.8, r * 1.8); }, k.lin(-r, -r, r, r, [[0, '#d9a066'], [1, '#8a5a30']]));
    k.line(() => { for (const y of [-0.3, 0.3]) { g.moveTo(-r * 0.9, y * r); g.lineTo(r * 0.9, y * r); } }, 'rgba(70,35,12,0.55)', 1.3);
    k.ink(() => { g.moveTo(-r * 0.7, -r * 0.9); g.lineTo(r * 0.9, r * 0.7); g.lineTo(r * 0.7, r * 0.9); g.lineTo(-r * 0.9, -r * 0.7); g.closePath(); }, '#b47a44', 1.2);
    k.ink(() => { for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) g.rect(x * r * 0.9 - (x > 0 ? r * 0.3 : 0), y * r * 0.9 - (y > 0 ? r * 0.3 : 0), r * 0.3, r * 0.3); }, k.metal(-r, r, '#7d8796'), 1.2);
  }
  if (crack > 0) k.line(() => { g.moveTo(-r * 0.5, -r * 0.7); g.lineTo(-r * 0.1, -r * 0.2); g.lineTo(-r * 0.3, r * 0.2); g.lineTo(r * 0.1, r * 0.6); g.moveTo(-r * 0.1, -r * 0.2); g.lineTo(r * 0.45, -r * 0.35); }, '#1a0e08', 2);
  return { c, ox: size / 2, oy: size / 2, s: S };
}
// Floor decals: cracks, moss with grass, bones, pebbles, puddles, glowing runes.
export function decalSprite(type, seed) {
  const R = rng(seed), S = 1.4, E = 60, size = 2 * E * S, c = canvas(size, size), g = c.getContext('2d');
  g.translate(size / 2, size / 2); g.scale(S, S);
  const k = kit(g, 1.4);
  if (type === 'moss') {
    for (let i = 0; i < 10; i++) { const a = R() * TAU, d = R() * 26; k.fill(() => k.C(Math.cos(a) * d, Math.sin(a) * d, 5 + R() * 9), rgba(R() < 0.5 ? '#2f4f2c' : '#3a5a30', 0.5)); }
    k.line(() => { for (let i = 0; i < 16; i++) { const a = R() * TAU, d = R() * 28, x = Math.cos(a) * d, y = Math.sin(a) * d; g.moveTo(x, y); g.lineTo(x + (R() - 0.5) * 6, y - 4 - R() * 5); } }, '#5f8a42', 1.3);
  } else if (type === 'bones') {
    for (let i = 0; i < 3; i++) {
      g.save(); g.translate((R() - 0.5) * 40, (R() - 0.5) * 40); g.rotate(R() * TAU);
      const l = 10 + R() * 8;
      k.ink(() => { g.rect(-l, -1.8, l * 2, 3.6); k.C(-l, -2.4, 2.8); k.C(-l, 2.4, 2.8); k.C(l, -2.4, 2.8); k.C(l, 2.4, 2.8); }, '#d9d0bc');
      g.restore();
    }
    k.ink(() => { k.C(14, -10, 9); }, k.dome(14, -10, 9, '#e3dac6'));
    k.fill(() => { k.C(17, -13, 2.4); k.C(17, -7, 2.4); }, '#2a2420');
  } else if (type === 'pebbles') {
    for (let i = 0; i < 4; i++) { g.save(); g.translate((R() - 0.5) * 50, (R() - 0.5) * 50); stone(k, R, 3 + R() * 5, R() < 0.5 ? '#45464e' : '#504a44', 6); g.restore(); }
  } else if (type === 'puddle') {
    k.fill(() => k.E(0, 0, 40, 24, R()), k.rad(0, 0, 40, [[0, 'rgba(40,70,110,0.75)'], [0.8, 'rgba(25,45,75,0.7)'], [1, 'rgba(25,45,75,0)']]));
    k.fill(() => k.E(-10, -6, 16, 4, -0.3), 'rgba(170,210,255,0.28)');
  } else if (type === 'rune') {
    k.line(() => { g.arc(0, 0, 32, 0, TAU); }, 'rgba(110,200,255,0.35)', 2);
    k.line(() => { for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; g.moveTo(Math.cos(a) * 32, Math.sin(a) * 32); g.lineTo(Math.cos(a + 2.1) * 32, Math.sin(a + 2.1) * 32); } }, 'rgba(110,200,255,0.3)', 1.6);
    k.fill(() => k.C(0, 0, 44), k.rad(0, 0, 44, [[0, 'rgba(110,200,255,0.18)'], [1, 'rgba(110,200,255,0)']]));
  } else {
    k.line(() => { for (let b = 0; b < 3; b++) { let x = 0, y = 0; g.moveTo(0, 0); const a0 = R() * TAU; for (let i = 0; i < 5; i++) { const a = a0 + (R() - 0.5) * 1.2; x += Math.cos(a) * 9; y += Math.sin(a) * 9; g.lineTo(x, y); } } }, 'rgba(0,0,0,0.55)', 2.2);
  }
  return { c, ox: size / 2, oy: size / 2, s: S };
}
// The central plaza: concentric stone rings, a glowing rune circle and a star emblem.
export function plazaSprite(R0 = 280) {
  const S = 1.2, size = 2 * (R0 + 20) * S, c = canvas(size, size), g = c.getContext('2d'), R = rng(5);
  g.translate(size / 2, size / 2); g.scale(S, S);
  const k = kit(g, 2);
  k.fill(() => k.C(0, 0, R0 + 14), k.rad(0, 0, R0 + 14, [[0.85, 'rgba(0,0,0,0.45)'], [1, 'rgba(0,0,0,0)']]));
  const rings = [[R0, 16, '#3a3f4c'], [R0 * 0.78, 12, '#343946'], [R0 * 0.56, 9, '#3d4250']];
  for (const [rr, n, col] of rings) {
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * TAU + 0.01, a1 = ((i + 1) / n) * TAU - 0.01, inner = rr * 0.78;
      k.ink(() => { g.arc(0, 0, rr, a0, a1); g.arc(0, 0, inner, a1, a0, true); g.closePath(); }, k.lin(Math.cos(a0) * rr, Math.sin(a0) * rr, Math.cos(a1) * inner, Math.sin(a1) * inner, [[0, lt(mix(col, '#4a5060', R()), 0.12)], [1, dk(col, 0.2)]]), 1.6);
    }
  }
  k.fill(() => k.C(0, 0, R0 * 0.44), k.rad(0, 0, R0 * 0.44, [[0, '#2a3242'], [1, '#1c2230']]));
  k.line(() => { g.arc(0, 0, R0 * 0.4, 0, TAU); g.moveTo(R0 * 0.3, 0); g.arc(0, 0, R0 * 0.3, 0, TAU); }, 'rgba(120,210,255,0.55)', 2.5);
  k.line(() => { for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU, x = Math.cos(a) * R0 * 0.35, y = Math.sin(a) * R0 * 0.35; g.moveTo(x - 3, y - 4); g.lineTo(x + 3, y); g.lineTo(x - 3, y + 4); } }, 'rgba(150,225,255,0.6)', 1.5);
  const star = []; for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU - Math.PI / 2, d = i % 2 ? R0 * 0.1 : R0 * 0.26; star.push(Math.cos(a) * d, Math.sin(a) * d); }
  k.ink(() => k.P(star), k.rad(0, 0, R0 * 0.26, [[0, '#f2d27a'], [1, '#9a7420']]));
  k.fill(() => k.C(0, 0, R0 * 0.5), k.rad(0, 0, R0 * 0.5, [[0, 'rgba(120,200,255,0.25)'], [1, 'rgba(120,200,255,0)']]));
  return { c, ox: size / 2, oy: size / 2, s: S };
}
