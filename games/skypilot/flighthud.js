// Sky Pilot flight HUD on one 2D canvas: speed tape, altitude tape with climb rate, attitude indicator, heading strip,
// target marker with distance (clamped to the screen edge when off-screen) and master warnings.
const FONT = 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
const C = { glass: 'rgba(8,16,28,0.42)', edge: 'rgba(255,255,255,0.22)', tick: 'rgba(255,255,255,0.85)', dim: 'rgba(214,232,255,0.7)', cyan: '#5fe3ff', gold: '#ffd23f', red: '#ff4d5e', amber: '#ffb020', green: '#4ade80' };

export function createFlightHud(host) {
  const cv = document.createElement('canvas');
  Object.assign(cv.style, { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', pointerEvents: 'none' });
  host.appendChild(cv);
  const g = cv.getContext('2d');
  let W = 0, H = 0, dpr = 1;
  const rr = (x, y, w, h, r) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); };
  const text = (t, x, y, size, color, align = 'center', weight = 700) => { g.font = `${weight} ${size}px ${FONT}`; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(t, x, y); };

  // Vertical tape: value at centre, ticks every `step`, labels every `label`; `bands` = [[from, to, colour]].
  function tape(x, cy, w, h, value, scale, step, label, side, bands = [], unit = '') {
    g.save();
    rr(x, cy - h / 2, w, h, 10); g.fillStyle = C.glass; g.fill(); g.strokeStyle = C.edge; g.lineWidth = 1; g.stroke();
    g.clip();
    for (const [a, b, col] of bands) { const y0 = cy - (Math.min(b, value + h / scale) - value) * scale, y1 = cy - (Math.max(a, value - h / scale) - value) * scale; if (y1 > y0) { g.fillStyle = col; g.fillRect(side > 0 ? x : x + w - 5, y0, 5, y1 - y0); } }
    const v0 = Math.floor((value - h / 2 / scale) / step) * step;
    g.strokeStyle = C.tick; g.lineWidth = 1.5;
    for (let v = v0; v <= value + h / 2 / scale; v += step) {
      if (v < 0) continue;
      const y = cy - (v - value) * scale, major = Math.round(v) % label === 0, len = major ? 12 : 6;
      g.beginPath(); if (side > 0) { g.moveTo(x + w, y); g.lineTo(x + w - len, y); } else { g.moveTo(x, y); g.lineTo(x + len, y); } g.stroke();
      if (major) text(String(Math.round(v)), side > 0 ? x + w - 16 : x + 16, y, 11, C.dim, side > 0 ? 'right' : 'left', 600);
    }
    g.restore();
    // value box with a pointer
    const bw = w + 8, bh = 26, bx = x - 4;
    g.beginPath();
    if (side > 0) { g.moveTo(bx, cy - bh / 2); g.lineTo(bx + bw, cy - bh / 2); g.lineTo(bx + bw + 7, cy); g.lineTo(bx + bw, cy + bh / 2); g.lineTo(bx, cy + bh / 2); }
    else { g.moveTo(bx + bw, cy - bh / 2); g.lineTo(bx, cy - bh / 2); g.lineTo(bx - 7, cy); g.lineTo(bx, cy + bh / 2); g.lineTo(bx + bw, cy + bh / 2); }
    g.closePath(); g.fillStyle = 'rgba(4,10,18,0.88)'; g.fill(); g.strokeStyle = C.cyan; g.lineWidth = 1.5; g.stroke();
    text(String(Math.round(value)), bx + bw / 2, cy + 1, 16, '#fff', 'center', 800);
    if (unit) text(unit, x + w / 2, cy - h / 2 - 10, 10, C.dim, 'center', 700);
  }

  function adi(cx, cy, r, pitch, roll) {
    g.save(); g.translate(cx, cy);
    g.beginPath(); g.arc(0, 0, r + 5, 0, 7); g.fillStyle = 'rgba(4,10,18,0.75)'; g.fill(); g.strokeStyle = C.edge; g.lineWidth = 1; g.stroke();
    g.save(); g.beginPath(); g.arc(0, 0, r, 0, 7); g.clip();
    g.rotate(-roll); const py = pitch * r * 1.6;
    const sky = g.createLinearGradient(0, -r * 2 + py, 0, py); sky.addColorStop(0, '#1f5fae'); sky.addColorStop(1, '#5aa8ec');
    g.fillStyle = sky; g.fillRect(-r * 2, -r * 2 + py, r * 4, r * 2);
    const gnd = g.createLinearGradient(0, py, 0, py + r * 2); gnd.addColorStop(0, '#8a5a30'); gnd.addColorStop(1, '#4a2f18');
    g.fillStyle = gnd; g.fillRect(-r * 2, py, r * 4, r * 2);
    g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-r * 2, py); g.lineTo(r * 2, py); g.stroke();
    g.lineWidth = 1;
    for (const k of [-2, -1, 1, 2]) { const y = py - k * r * 0.28, w = Math.abs(k) === 1 ? r * 0.22 : r * 0.38; g.beginPath(); g.moveTo(-w, y); g.lineTo(w, y); g.stroke(); }
    g.restore();
    // bank scale + pointer
    g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 1.5;
    for (const d of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) { const a = (d - 90) * Math.PI / 180, l = d % 30 ? 4 : 8; g.beginPath(); g.moveTo(Math.cos(a) * r, Math.sin(a) * r); g.lineTo(Math.cos(a) * (r - l), Math.sin(a) * (r - l)); g.stroke(); }
    g.save(); g.rotate(-roll); g.fillStyle = C.gold; g.beginPath(); g.moveTo(0, -r + 2); g.lineTo(-5, -r + 10); g.lineTo(5, -r + 10); g.fill(); g.restore();
    g.strokeStyle = C.gold; g.lineWidth = 3.5; g.lineCap = 'round';
    g.beginPath(); g.moveTo(-r * 0.62, 0); g.lineTo(-r * 0.22, 0); g.lineTo(-r * 0.1, r * 0.12); g.moveTo(r * 0.62, 0); g.lineTo(r * 0.22, 0); g.lineTo(r * 0.1, r * 0.12); g.stroke();
    g.fillStyle = C.gold; g.beginPath(); g.arc(0, 0, 2.5, 0, 7); g.fill();
    g.restore();
  }

  function heading(cx, y, w, hdg, tgtRel) {
    g.save();
    rr(cx - w / 2, y - 13, w, 26, 13); g.fillStyle = C.glass; g.fill(); g.strokeStyle = C.edge; g.lineWidth = 1; g.stroke(); g.clip();
    const k = 2.2; // px per degree
    for (let d = Math.floor((hdg - w / 2 / k) / 5) * 5; d <= hdg + w / 2 / k; d += 5) {
      const x = cx + (d - hdg) * k, n = ((d % 360) + 360) % 360;
      g.strokeStyle = C.tick; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y + 13); g.lineTo(x, y + (n % 15 ? 9 : 5)); g.stroke();
      if (n % 30 === 0) text({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[n] ?? String(n / 10), x, y - 3, n % 90 ? 10 : 12, n % 90 ? C.dim : '#fff', 'center', 800);
    }
    if (tgtRel !== null) { const x = cx + Math.max(-w / 2 + 6, Math.min(w / 2 - 6, tgtRel * k)); g.fillStyle = C.gold; g.beginPath(); g.moveTo(x, y + 12); g.lineTo(x - 6, y + 4); g.lineTo(x + 6, y + 4); g.fill(); }
    g.restore();
    g.fillStyle = C.cyan; g.beginPath(); g.moveTo(cx, y + 15); g.lineTo(cx - 5, y + 21); g.lineTo(cx + 5, y + 21); g.fill();
  }

  function marker(t) {
    const pad = 46;
    let { x, y } = t;
    const on = t.on && x > 150 && x < W - 200 && y > pad + 50 && y < H - pad; // keep clear of the tapes
    if (on) {
      g.save(); g.translate(x, y);
      const s = 13 + Math.sin(t.time * 6) * 1.5;
      g.strokeStyle = C.gold; g.lineWidth = 2.5; g.shadowColor = C.gold; g.shadowBlur = 8;
      g.beginPath(); g.moveTo(0, -s); g.lineTo(s, 0); g.lineTo(0, s); g.lineTo(-s, 0); g.closePath(); g.stroke();
      g.shadowBlur = 0; g.restore();
      text(t.label, x, y + s + 14, 12, C.gold, 'center', 800);
    } else {
      // off-screen: arrow on an ellipse around the centre pointing at the target
      const cx = W / 2, cy = H / 2;
      let dx = x - cx, dy = y - cy; if (!t.on) { dx = -dx; dy = -dy; }
      if (Math.abs(dx) + Math.abs(dy) < 1) dy = -1;
      const a = Math.atan2(dy, dx), ex = W * 0.29, ey = H * 0.32;
      const px = cx + Math.cos(a) * ex, py = cy + Math.sin(a) * ey;
      g.save(); g.translate(px, py); g.rotate(a);
      g.fillStyle = C.gold; g.shadowColor = '#000'; g.shadowBlur = 6;
      g.beginPath(); g.moveTo(16, 0); g.lineTo(-8, -11); g.lineTo(-3, 0); g.lineTo(-8, 11); g.closePath(); g.fill();
      g.restore();
      text(t.label, px - Math.cos(a) * 26, py - Math.sin(a) * 22, 12, C.gold, 'center', 800);
    }
  }

  function chip(x, y, label, on, color) {
    g.font = `800 11px ${FONT}`; const w = g.measureText(label).width + 18;
    rr(x - w / 2, y - 10, w, 20, 10); g.fillStyle = on ? color : 'rgba(8,16,28,0.5)'; g.fill(); g.strokeStyle = on ? color : C.edge; g.lineWidth = 1; g.stroke();
    text(label, x, y + 0.5, 11, on ? '#071218' : C.dim, 'center', 800);
  }

  return {
    // d: { kmh, stallKmh, alt, vs, pitch, roll, hdg, tgtRel, thr, flaps, gear, warn: { text, color } | null, target, time, cockpit }
    draw(d) {
      const r = host.getBoundingClientRect(), nd = Math.min(2, window.devicePixelRatio || 1);
      if (Math.round(r.width * nd) !== cv.width || Math.round(r.height * nd) !== cv.height) { dpr = nd; cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
      W = r.width; H = r.height;
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
      const th = Math.min(170, H * 0.4), cy = H * 0.5;
      if (!d.cockpit) { // the cockpit panel has its own gauges
      tape(78, cy, 54, th, d.kmh, 1.6, 10, 50, 1, [[0, d.stallKmh, 'rgba(255,77,94,0.9)'], [d.stallKmh, d.stallKmh * 1.3, 'rgba(255,176,32,0.9)']], 'KM/H');
      tape(W - 176, cy, 58, th, d.alt, 1.1, 10, 50, -1, [], 'ALT M');
      // climb rate bar next to the altitude tape
      const vx = W - 112, vh = th * 0.5, vs = Math.max(-1, Math.min(1, d.vs / 15));
      g.fillStyle = C.glass; rr(vx, cy - vh, 8, vh * 2, 4); g.fill();
      g.fillStyle = d.vs < -6 ? C.red : C.cyan; g.fillRect(vx + 1, vs > 0 ? cy - vs * vh : cy, 6, Math.abs(vs) * vh);
      text(`${d.vs >= 0 ? '+' : ''}${d.vs.toFixed(1)}`, W - 147, cy + th / 2 + 14, 11, d.vs < -6 ? C.red : C.dim, 'center', 800);
      }
      const ax = W - 375; // clear of the CAM / FLAPS / GEAR buttons
      if (!d.cockpit) adi(ax, H - 56, 42, d.pitch, d.roll);
      heading(W / 2, 62, Math.min(300, W * 0.34), d.hdg, d.tgtRel);
      const cx2 = d.cockpit ? 150 : ax - 132, by = H - 24;
      chip(cx2 - 62, by, `THR ${Math.round(d.thr * 100)}%`, false, C.cyan);
      chip(cx2 + 6, by, 'FLAPS', d.flaps, C.gold);
      chip(cx2 + 64, by, 'GEAR', d.gear, C.green);
      if (d.target) marker({ ...d.target, time: d.time });
      if (d.warn && (d.time * 2.5) % 1 < 0.72) {
        g.font = `900 26px ${FONT}`; const w = g.measureText(d.warn.text).width + 40;
        rr(W / 2 - w / 2, H * 0.3 - 22, w, 44, 10); g.fillStyle = 'rgba(10,2,4,0.62)'; g.fill(); g.strokeStyle = d.warn.color; g.lineWidth = 2.5; g.stroke();
        text(d.warn.text, W / 2, H * 0.3 + 1, 26, d.warn.color, 'center', 900);
      }
    },
    clear() { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); },
    destroy() { cv.remove(); },
  };
}
