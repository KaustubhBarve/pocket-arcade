// DOM overlay helpers shared by all games: HUD layer, panels (hub / results), toasts, floating text, bars.
export function createHud(container) {
  const root = document.createElement('div');
  root.className = 'hud';
  root.dataset.q = 'hud';
  container.appendChild(root);
  return {
    root,
    add(html, cls = '', style = {}) {
      const el = document.createElement('div');
      el.className = cls;
      el.innerHTML = html;
      Object.assign(el.style, style);
      root.appendChild(el);
      return el;
    },
    destroy() { root.remove(); },
  };
}

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Modal panel inside a game. buttons: [{ label, onClick, primary, disabled, cls }]. q marks it for tests (hub/results).
export function panel(container, { title = '', html = '', buttons = [], q = '', wide = false }) {
  const el = document.createElement('div');
  el.className = 'gpanel-wrap';
  if (q) el.dataset.q = q;
  el.innerHTML = `<div class="gpanel ${wide ? 'wide' : ''}">${title ? `<h2>${title}</h2>` : ''}<div class="gpanel-body">${html}</div><div class="gpanel-btns"></div></div>`;
  const row = el.querySelector('.gpanel-btns');
  for (const b of buttons) {
    const btn = document.createElement('button');
    btn.className = `btn ${b.primary ? 'primary' : ''} ${b.cls || ''}`;
    btn.textContent = b.label;
    btn.disabled = !!b.disabled;
    btn.addEventListener('click', (e) => { e.stopPropagation(); b.onClick?.(); });
    row.appendChild(btn);
  }
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  container.appendChild(el);
  return el;
}

// Wire every [data-act] button inside el to handlers[act](value).
export function wire(el, handlers) {
  el.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    handlers[b.dataset.act]?.(b.dataset.v);
  }));
}

export function toast(container, msg, ms = 1400, cls = '') {
  const el = document.createElement('div');
  el.className = `gtoast ${cls}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), ms);
  return el;
}

// Floating text at container coordinates (3D games project positions first).
export function floatText(container, x, y, text, color = '#fff', size = 20) {
  const el = document.createElement('div');
  el.className = 'gfloat';
  el.textContent = text;
  Object.assign(el.style, { left: `${x}px`, top: `${y}px`, color, fontSize: `${size}px` });
  container.appendChild(el);
  setTimeout(() => el.remove(), 900);
}

export const bar = (frac, color = '#4ade80', w = 120) =>
  `<div class="gbar" style="width:${w}px"><div style="width:${Math.max(0, Math.min(1, frac)) * 100}%;background:${color}"></div></div>`;

// Difficulty picker shown on each game's hub; the shell persists the choice (R4.10).
export function difficultyHtml(current) {
  return `<div class="seg" role="group" aria-label="Difficulty">${['easy', 'normal', 'hard']
    .map((d) => `<button class="${d === current ? 'on' : ''}" data-act="diff" data-v="${d}">${d[0].toUpperCase() + d.slice(1)}</button>`).join('')}</div>`;
}

// Upgrade row HTML: name, level pips, cost button.
export function upgradeRow(key, name, level, max, cost, coins) {
  const pips = Array.from({ length: max }, (_, i) => `<i class="${i < level ? 'on' : ''}"></i>`).join('');
  const maxed = level >= max;
  return `<div class="uprow"><span>${name}</span><span class="pips">${pips}</span><button class="btn sm" data-act="up" data-v="${key}" ${maxed || coins < cost ? 'disabled' : ''}>${maxed ? 'MAX' : `● ${cost}`}</button></div>`;
}

// Animated gesture hint shown at the start of a run (look-and-controls V12).
export function hint(container, text, sub = '', ms = 3000) {
  const el = document.createElement('div');
  el.className = 'hint';
  el.innerHTML = `${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ''}`;
  container.appendChild(el);
  setTimeout(() => el.remove(), ms);
  return el;
}
