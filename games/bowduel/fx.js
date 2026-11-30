// Bow Duel juice: additive sparks, soft dust puffs, spinning chips that bounce, glows, shock rings and pop-up numbers.
const softCache = new Map();
// Soft round sprite tinted to one colour, built once per colour (procedural, no image files).
export function soft(color) {
  let c = softCache.get(color);
  if (c) return c;
  c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, color); gr.addColorStop(0.35, color + 'aa'); gr.addColorStop(1, color + '00');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  softCache.set(color, c);
  return c;
}

export function createFx(max = 520) {
  const P = [], T = [];
  const add = (p) => { if (P.length < max) P.push(p); };
  const rnd = (a, b) => a + Math.random() * (b - a);
  return {
    // Bright streaks thrown around a direction (radians); spread 0..PI.
    spark(x, y, dir, n = 10, speed = 420, color = '#fff2c2', spread = 1.2) {
      for (let i = 0; i < n; i++) {
        const a = dir + rnd(-spread, spread), s = speed * rnd(0.35, 1);
        add({ k: 0, x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rnd(0.15, 0.35), max: 0.35, size: rnd(1.2, 2.4), color, g: 500, drag: 3 });
      }
    },
    dust(x, y, n = 6, color = '#d8c8a8', size = 14, rise = 30, speed = 60) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, s = speed * Math.random();
        add({ k: 1, x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.5 - rise, life: rnd(0.5, 0.9), max: 0.9, size: size * rnd(0.6, 1.2), color, g: -10, drag: 2.2 });
      }
    },
    // Splinters / stone chips / cloth bits: little quads that spin and bounce once on the ground.
    chips(x, y, n = 6, colors = ['#c9a36a'], speed = 260, size = 3, dir = -Math.PI / 2, spread = 1.4) {
      for (let i = 0; i < n; i++) {
        const a = dir + rnd(-spread, spread), s = speed * rnd(0.3, 1);
        add({ k: 2, x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rnd(0.7, 1.3), max: 1.3, size: size * rnd(0.6, 1.4), color: colors[i % colors.length], g: 900, drag: 0.6, rot: Math.random() * 6, vr: rnd(-14, 14), bounce: 1 });
      }
    },
    glow(x, y, size = 40, color = '#ffd27a', life = 0.25) { add({ k: 3, x, y, vx: 0, vy: 0, life, max: life, size, color, g: 0, drag: 0 }); },
    ember(x, y, color = '#ffb347') { add({ k: 3, x: x + rnd(-3, 3), y: y + rnd(-3, 3), vx: rnd(-20, 20), vy: rnd(-70, -20), life: rnd(0.3, 0.6), max: 0.6, size: rnd(5, 10), color, g: -40, drag: 1 }); },
    ring(x, y, size = 60, color = '#ffffff', life = 0.35, width = 4) { add({ k: 4, x, y, vx: 0, vy: 0, life, max: life, size, color, g: 0, drag: 0, w: width }); },
    // Damage number that pops big then settles and floats up.
    text(x, y, str, color = '#fff', size = 22, sub = '', life = 1.1) { T.push({ x, y, str, color, size, sub, life, max: life, vx: (Math.random() - 0.5) * 30 }); if (T.length > 30) T.shift(); },
    update(dt, groundAt) {
      for (let i = P.length - 1; i >= 0; i--) {
        const p = P[i];
        p.life -= dt; if (p.life <= 0) { P.splice(i, 1); continue; }
        const d = Math.max(0, 1 - p.drag * dt);
        p.vx *= d; p.vy = p.vy * d + p.g * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.k === 2) {
          p.rot += p.vr * dt;
          const gy = groundAt(p.x);
          if (p.y > gy && p.y < gy + 20) { p.y = gy; if (p.bounce-- > 0) { p.vy *= -0.35; p.vx *= 0.5; p.vr *= 0.5; } else { p.vy = 0; p.vx = 0; p.vr = 0; } }
        }
      }
      for (let i = T.length - 1; i >= 0; i--) { const t = T[i]; t.life -= dt; t.y -= 34 * dt; t.x += t.vx * dt; if (t.life <= 0) T.splice(i, 1); }
    },
    draw(g) {
      // soft (normal blend) first, then additive
      for (const p of P) if (p.k === 1) {
        const f = p.life / p.max, s = p.size * (1.6 - f * 0.6);
        g.globalAlpha = f * 0.55; g.drawImage(soft(p.color), p.x - s, p.y - s, s * 2, s * 2);
      }
      for (const p of P) if (p.k === 2) {
        g.globalAlpha = Math.min(1, p.life * 3);
        g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillStyle = p.color; g.fillRect(-p.size, -p.size * 0.35, p.size * 2, p.size * 0.7); g.restore();
      }
      g.globalCompositeOperation = 'lighter';
      g.lineCap = 'round';
      for (const p of P) {
        const f = p.life / p.max;
        if (p.k === 0) {
          g.globalAlpha = Math.min(1, f * 2.5); g.strokeStyle = p.color; g.lineWidth = p.size;
          g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035); g.stroke();
        } else if (p.k === 3) {
          const s = p.size * (0.6 + f * 0.4);
          g.globalAlpha = f; g.drawImage(soft(p.color), p.x - s, p.y - s, s * 2, s * 2);
        } else if (p.k === 4) {
          g.globalAlpha = f; g.strokeStyle = p.color; g.lineWidth = p.w * f;
          g.beginPath(); g.arc(p.x, p.y, p.size * (1 - f * f) + 4, 0, Math.PI * 2); g.stroke();
        }
      }
      g.globalCompositeOperation = 'source-over';
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      for (const t of T) {
        const age = 1 - t.life / t.max;
        const sc = age < 0.12 ? 0.5 + (age / 0.12) * 1.0 : 1.5 - Math.min(0.5, (age - 0.12) * 4);
        g.globalAlpha = Math.min(1, t.life * 2.5);
        g.save(); g.translate(t.x, t.y); g.scale(sc, sc); g.rotate(-0.06);
        g.font = `italic 900 ${t.size}px system-ui, sans-serif`;
        g.lineWidth = 5; g.strokeStyle = '#1a0f14'; g.strokeText(t.str, 0, 0);
        g.fillStyle = t.color; g.fillText(t.str, 0, 0);
        if (t.sub) { g.font = `900 ${t.size * 0.45}px system-ui, sans-serif`; g.lineWidth = 3; g.strokeText(t.sub, 0, -t.size * 0.75); g.fillStyle = '#fff'; g.fillText(t.sub, 0, -t.size * 0.75); }
        g.restore();
      }
      g.globalAlpha = 1; g.textBaseline = 'alphabetic';
    },
    clear() { P.length = 0; T.length = 0; },
    get count() { return P.length; },
  };
}
