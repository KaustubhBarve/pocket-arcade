// 2D canvas sized to the container at devicePixelRatio (R4.3). Draw in CSS pixels.
export function createCanvas(container) {
  const canvas = document.createElement('canvas');
  canvas.className = 'game-canvas';
  container.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  const view = { canvas, ctx, w: 0, h: 0, dpr: 1 };
  function resize() {
    const r = container.getBoundingClientRect();
    view.dpr = Math.min(window.devicePixelRatio || 1, 4);
    view.w = Math.max(1, r.width);
    view.h = Math.max(1, r.height);
    canvas.width = Math.round(view.w * view.dpr);
    canvas.height = Math.round(view.h * view.dpr);
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();
  view.resize = resize;
  view.destroy = () => { ro.disconnect(); canvas.remove(); };
  return view;
}

// Shared 2D juice: particles, screen shake, floating text.
export function createFx2D(max = 300) {
  const parts = [];
  const texts = [];
  let shake = 0;
  return {
    burst(x, y, color, n = 10, speed = 160, size = 3, life = 0.6, gravity = 300) {
      for (let i = 0; i < n && parts.length < max; i++) {
        const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
        parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - speed * 0.3, life, max: life, color, size: size * (0.5 + Math.random()), g: gravity });
      }
    },
    text(x, y, str, color = '#fff', size = 18) { texts.push({ x, y, str, color, size, life: 0.9 }); if (texts.length > 40) texts.shift(); },
    shake(a) { shake = Math.max(shake, a); },
    update(dt) {
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.life -= dt; if (p.life <= 0) { parts.splice(i, 1); continue; }
        p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      }
      for (let i = texts.length - 1; i >= 0; i--) { const t = texts[i]; t.life -= dt; t.y -= 40 * dt; if (t.life <= 0) texts.splice(i, 1); }
      shake = Math.max(0, shake - dt * 30);
    },
    applyShake(ctx) { if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake); },
    draw(ctx) {
      for (const p of parts) { ctx.globalAlpha = Math.max(0, p.life / p.max); ctx.fillStyle = p.color; ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size); }
      ctx.globalAlpha = 1;
      ctx.textAlign = 'center';
      for (const t of texts) {
        ctx.globalAlpha = Math.min(1, t.life * 2);
        ctx.font = `900 ${t.size}px system-ui, sans-serif`;
        ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.strokeText(t.str, t.x, t.y);
        ctx.fillStyle = t.color; ctx.fillText(t.str, t.x, t.y);
      }
      ctx.globalAlpha = 1;
    },
    clear() { parts.length = 0; texts.length = 0; shake = 0; },
  };
}
