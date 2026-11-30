// Touch controls built from DOM layers so multi-touch works (R4.1): each element tracks its own pointer.
// Keyboard fallbacks make every game playable on desktop too.
import { clamp } from './vec.js';

const keys = new Set();
const presses = new Map(); // code -> keydown count, so a tap shorter than one frame is still seen
let keyUsers = 0;
const kd = (e) => { keys.add(e.code); if (!e.repeat) presses.set(e.code, (presses.get(e.code) || 0) + 1); };
const ku = (e) => keys.delete(e.code);
function useKeys() {
  if (keyUsers++ === 0) { addEventListener('keydown', kd); addEventListener('keyup', ku); addEventListener('blur', () => keys.clear()); }
  return () => { if (--keyUsers === 0) { removeEventListener('keydown', kd); removeEventListener('keyup', ku); keys.clear(); } };
}
export const keyDown = (code) => keys.has(code);

function layer(host, cls, style) {
  const el = document.createElement('div');
  el.className = cls;
  Object.assign(el.style, style);
  host.appendChild(el);
  return el;
}

// Floating joystick: appears where the thumb lands inside its zone (design 6).
export function createJoystick(host, { left = '0', width = '40%', radius = 55, keyboard = true } = {}) {
  const zone = layer(host, 'ctl-zone', { left, width, top: '0', bottom: '0' });
  const base = layer(zone, 'joy-base', { display: 'none' });
  const knob = layer(base, 'joy-knob', {});
  const st = { x: 0, y: 0, active: false, id: null, ox: 0, oy: 0 };
  const off = keyboard ? useKeys() : () => {};
  function move(e) {
    let dx = e.clientX - st.ox, dy = e.clientY - st.oy;
    const d = Math.hypot(dx, dy);
    if (d > radius) { dx *= radius / d; dy *= radius / d; }
    st.x = dx / radius; st.y = dy / radius;
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }
  zone.addEventListener('pointerdown', (e) => {
    if (st.id !== null) return;
    st.id = e.pointerId; st.active = true;
    zone.setPointerCapture?.(e.pointerId);
    const r = zone.getBoundingClientRect();
    st.ox = e.clientX; st.oy = e.clientY;
    base.style.display = 'block';
    base.style.left = `${e.clientX - r.left}px`; base.style.top = `${e.clientY - r.top}px`;
    move(e);
  });
  zone.addEventListener('pointermove', (e) => { if (e.pointerId === st.id) move(e); });
  const up = (e) => {
    if (e.pointerId !== st.id) return;
    st.id = null; st.active = false; st.x = st.y = 0;
    base.style.display = 'none'; knob.style.transform = '';
  };
  zone.addEventListener('pointerup', up);
  zone.addEventListener('pointercancel', up);
  return {
    get x() {
      if (st.active) return st.x;
      return (keyDown('KeyD') || keyDown('ArrowRight') ? 1 : 0) - (keyDown('KeyA') || keyDown('ArrowLeft') ? 1 : 0);
    },
    get y() {
      if (st.active) return st.y;
      return (keyDown('KeyS') || keyDown('ArrowDown') ? 1 : 0) - (keyDown('KeyW') || keyDown('ArrowUp') ? 1 : 0);
    },
    get active() { return st.active || this.x !== 0 || this.y !== 0; },
    el: zone,
    destroy() { off(); zone.remove(); },
  };
}

// Round action button anchored bottom-right by default. `take()` returns true once per press.
export function createButton(host, { label = '', right = 24, bottom = 24, left, top, size = 72, key, color = '#ffffff33', cls = '' } = {}) {
  const el = layer(host, `ctl-btn ${cls}`, {
    width: `${size}px`, height: `${size}px`, background: color,
    ...(left != null ? { left: `calc(${left}px + env(safe-area-inset-left))` } : { right: `calc(${right}px + env(safe-area-inset-right))` }),
    ...(top != null ? { top: `calc(${top}px + env(safe-area-inset-top))` } : { bottom: `calc(${bottom}px + env(safe-area-inset-bottom))` }),
  });
  el.textContent = label;
  const st = { down: false, pressed: false, released: false, id: null, sx: 0, sy: 0, dx: 0, dy: 0, swipe: { dx: 0, dy: 0 }, t0: 0 };
  const off = key ? useKeys() : () => {};
  let keyWas = false, seen = 0;
  const pressCount = () => [].concat(key).reduce((n, c) => n + (presses.get(c) || 0), 0);
  if (key) seen = pressCount();
  el.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (st.id !== null) return;
    st.id = e.pointerId; st.down = true; st.pressed = true; st.sx = e.clientX; st.sy = e.clientY; st.dx = st.dy = 0; st.t0 = performance.now();
    el.setPointerCapture?.(e.pointerId);
    el.classList.add('on');
  });
  el.addEventListener('pointermove', (e) => { if (e.pointerId === st.id) { st.dx = e.clientX - st.sx; st.dy = e.clientY - st.sy; } });
  const up = (e) => {
    if (e.pointerId !== st.id) return;
    st.id = null; st.down = false; st.released = true; st.swipe = { dx: st.dx, dy: st.dy };
    el.classList.remove('on');
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  const keyState = () => {
    if (!key) return;
    const k = [].concat(key).some(keyDown);
    const n = pressCount(), tapped = n !== seen; seen = n;
    if ((k || tapped) && !keyWas) { st.pressed = true; st.t0 = performance.now(); }
    if (!k && (keyWas || tapped)) { st.released = true; st.swipe = { dx: 0, dy: 0 }; }
    keyWas = k;
  };
  return {
    el,
    get down() { keyState(); return st.down || keyWas; },
    take() { keyState(); const p = st.pressed; st.pressed = false; return p; },
    takeRelease() { keyState(); const r = st.released; st.released = false; return r; },
    get heldFor() { return (st.down || keyWas) ? (performance.now() - st.t0) / 1000 : 0; },
    get swipe() { return st.swipe; },
    get drag() { return { dx: st.dx, dy: st.dy }; },
    setLabel(t) { el.textContent = t; },
    show(v) { el.style.display = v ? '' : 'none'; },
    destroy() { off(); el.remove(); },
  };
}

// Drag zone: accumulates relative movement (camera look, steering). Supports one pointer.
export function createDrag(host, { left = '40%', width = '60%', top = '0', bottom = '0' } = {}) {
  const zone = layer(host, 'ctl-zone', { left, width, top, bottom });
  const st = { dx: 0, dy: 0, id: null, lx: 0, ly: 0, x: 0, y: 0, down: false, tapped: false, t0: 0 };
  zone.addEventListener('pointerdown', (e) => {
    if (st.id !== null) return;
    st.id = e.pointerId; st.lx = e.clientX; st.ly = e.clientY; st.down = true; st.t0 = performance.now(); st.moved = 0;
    const r = zone.getBoundingClientRect();
    st.x = (e.clientX - r.left) / r.width; st.y = (e.clientY - r.top) / r.height;
    zone.setPointerCapture?.(e.pointerId);
  });
  zone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== st.id) return;
    st.dx += e.clientX - st.lx; st.dy += e.clientY - st.ly; st.moved += Math.abs(e.clientX - st.lx) + Math.abs(e.clientY - st.ly);
    st.lx = e.clientX; st.ly = e.clientY;
    const r = zone.getBoundingClientRect();
    st.x = clamp((e.clientX - r.left) / r.width, 0, 1); st.y = clamp((e.clientY - r.top) / r.height, 0, 1);
  });
  const up = (e) => {
    if (e.pointerId !== st.id) return;
    if (performance.now() - st.t0 < 250 && st.moved < 12) st.tapped = true;
    st.id = null; st.down = false;
  };
  zone.addEventListener('pointerup', up);
  zone.addEventListener('pointercancel', up);
  return {
    el: zone,
    take() { const d = { dx: st.dx, dy: st.dy }; st.dx = st.dy = 0; return d; },
    takeTap() { const t = st.tapped; st.tapped = false; return t; },
    get down() { return st.down; },
    get x() { return st.x; }, get y() { return st.y; },
    destroy() { zone.remove(); },
  };
}

// Optional tilt steering (design 6). On iOS motion access needs a permission prompt from a tap.
export function createTilt() {
  const st = { raw: 0, zero: 0, on: false };
  const landscape = () => (screen.orientation?.angle ?? window.orientation ?? 0);
  function onOri(e) {
    const a = landscape();
    // In landscape the steering axis is beta; in portrait it is gamma.
    let v = Math.abs(a) === 90 ? (e.beta || 0) * (a === 90 ? 1 : -1) : (e.gamma || 0);
    st.raw = v;
  }
  return {
    async enable() {
      try {
        if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) {
          const r = await DeviceOrientationEvent.requestPermission();
          if (r !== 'granted') return false;
        }
      } catch { return false; }
      addEventListener('deviceorientation', onOri);
      st.on = true; st.zero = st.raw;
      return true;
    },
    calibrate() { st.zero = st.raw; },
    get value() { return st.on ? clamp((st.raw - st.zero) / 25, -1, 1) : 0; },
    get on() { return st.on; },
    destroy() { removeEventListener('deviceorientation', onOri); st.on = false; },
  };
}
