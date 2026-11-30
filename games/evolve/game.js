// Evolve Arena: top-down brawler. Collect orbs, evolve (bigger reach, slower feet), beat 15 bots.
// Rendering: Canvas 2D with every character, weapon, orb and prop painted once into cached sprites (art.js).
import { createCanvas } from '../../lib/canvas.js';
import { startLoop } from '../../lib/loop.js';
import { mulberry32, pick } from '../../lib/rng.js';
import { clamp, angleDiff } from '../../lib/vec.js';
import { createJoystick, createButton } from '../../lib/controls.js';
import { createHud, panel, wire, difficultyHtml, upgradeRow, esc } from '../../lib/hud.js';
import * as L from './logic.js';
import * as A from './art.js';

const T = L.TUNING;
const TAU = Math.PI * 2;
const CAPES = ['#c0392b', '#2e86de', '#27ae60', '#8e44ad', '#d35400', '#16a085', '#e84393', '#34495e', '#6c5ce7', '#00a8a8', '#b33771', '#596275'];
const CRYSTAL = ['#b58cff', '#5ff0ff', '#ff7ab8'];
const REST = 0.95, WIND = 1.6, END = -1.4; // weapon angles relative to facing
const ease3 = (x) => 1 - (1 - x) ** 3;

const CSS = `
.ev-lb{position:absolute;right:calc(10px + env(safe-area-inset-right));top:calc(8px + env(safe-area-inset-top));min-width:170px;padding:7px 8px 6px;border-radius:12px;background:linear-gradient(180deg,#141824e6,#0b0d14d9);border:1px solid #ffffff1f;box-shadow:0 6px 18px #0008,inset 0 1px 0 #ffffff14;font:700 12px system-ui,sans-serif;text-shadow:none}
.ev-lb h4{margin:0 0 4px;font:900 10px system-ui;letter-spacing:2px;color:#ffd75e;display:flex;align-items:center;gap:6px}
.ev-row{display:flex;align-items:center;gap:6px;height:19px;padding:0 5px;border-radius:6px;color:#dfe5f2}
.ev-row .n{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:92px}
.ev-row .x{font-variant-numeric:tabular-nums;color:#9fb0cc}
.ev-row .r{width:14px;text-align:right;color:#7d8aa6;font-weight:900}
.ev-row.me{background:linear-gradient(90deg,#ffcc3340,#ffcc3310);color:#ffe27a}
.ev-row.me .x{color:#ffe27a}
.ev-pip{width:11px;height:11px;border-radius:50%;box-shadow:inset -2px -2px 0 #0005,0 0 0 1.5px #0009}
.ev-kf{position:absolute;right:calc(10px + env(safe-area-inset-right));top:calc(150px + env(safe-area-inset-top));display:flex;flex-direction:column;align-items:flex-end;gap:3px;font:800 12px system-ui;text-shadow:0 1px 2px #000}
.ev-kf div{background:linear-gradient(90deg,#0000,#000a 30%);padding:2px 8px 2px 18px;border-radius:6px;display:flex;align-items:center;gap:5px;color:#e6e9f2}
.ev-gal{display:grid;grid-template-columns:repeat(6,1fr);gap:4px;margin:4px 0 2px}
.ev-gal div{position:relative;border-radius:10px;background:radial-gradient(circle at 50% 40%,#2b3245,#121520);border:1px solid #ffffff14;aspect-ratio:1}
.ev-gal canvas{width:100%;height:100%;display:block}
.ev-gal span{position:absolute;left:3px;top:2px;font:900 9px system-ui;color:#fff9}
.ev-gal .lock{filter:grayscale(.7) brightness(.6)}
[data-q=hub] .gpanel{padding:12px 16px}
[data-q=hub] .gpanel h2{margin-bottom:4px;font-size:30px}
[data-q=hub] .gpanel h3{margin:8px 0 5px}
[data-q=hub] .gpanel-btns{margin-top:8px}
.ev-btn{background:radial-gradient(circle at 35% 30%,var(--c1),var(--c2) 70%)!important;border:2px solid #ffffff55!important;flex-direction:column;gap:1px;font-size:10px!important;letter-spacing:1.5px}
.ev-btn svg{width:46%;height:46%;filter:drop-shadow(0 2px 2px #0008)}
`;
const SWORD_SVG = '<svg viewBox="0 0 24 24"><path d="M20 3l1 0 0 1-9.5 9.5-1-1z" fill="#eef3fb" stroke="#1a1020" stroke-width="1.2" stroke-linejoin="round"/><path d="M6.5 13.5l4 4M9 17l-3.5 3.5M5 15.5l3.5 3.5" stroke="#1a1020" stroke-width="3" stroke-linecap="round"/><path d="M6.5 13.5l4 4M9 17l-3.5 3.5" stroke="#ffd34d" stroke-width="1.6" stroke-linecap="round"/></svg>';
const BOOT_SVG = '<svg viewBox="0 0 24 24"><path d="M13 2L5 13h6l-2 9 9-12h-6z" fill="#e8fbff" stroke="#0c2030" stroke-width="1.4" stroke-linejoin="round"/></svg>';

export default {
  id: 'evolve',
  async mount(container, ctx) {
    const view = createCanvas(container);
    const g = view.ctx;
    const prog = Object.assign({ coins: 0, up: {}, bestLevel: 0 }, ctx.progress);
    let difficulty = ctx.difficulty;
    const save = () => ctx.onProgress(prog);
    save();
    const styleEl = document.createElement('style'); styleEl.textContent = CSS; container.appendChild(styleEl);

    // ---------- Art (painted once) ----------
    const ART = A.buildFighterArt();
    const glowCache = new Map();
    const glow = (c) => { let s = glowCache.get(c); if (!s) glowCache.set(c, s = A.glowSprite(c)); return s; };
    const SHADOW = A.shadowSprite();
    const ORB_SPR = [A.ORB_HUES.map((h) => A.orbSprite(0, T.orbKinds[0].r, h)), [A.orbSprite(1, T.orbKinds[1].r, '#ffd84a')], [A.orbSprite(2, T.orbKinds[2].r, '#ff5fd2')]];
    const FLOOR = A.floorPattern();
    const floorPat = g.createPattern(FLOOR.c, 'repeat');
    floorPat.setTransform(new DOMMatrix().scale(1 / FLOOR.scale));
    const PLAZA = A.plazaSprite(280);
    const BRK = { barrel: [A.breakableSprite('barrel', 22), A.breakableSprite('barrel', 22, 1)], crate: [A.breakableSprite('crate', 22), A.breakableSprite('crate', 22, 1)] };

    // ---------- World ----------
    const rnd = mulberry32(7);
    const rocks = [];
    for (let i = 0; i < 16; i++) {
      const a = rnd() * 7, d = 380 + rnd() * (T.mapRadius - 520), r = 30 + rnd() * 45, type = ['pillar', 'boulder', 'crystal'][i % 3];
      const tint = CRYSTAL[i % 3];
      rocks.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, r, type, tint, spr: A.propSprite(type, r, i + 1, tint), ph: rnd() * 7 });
    }
    for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU + 0.15, d = T.mapRadius - 70; rocks.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, r: 20, type: 'brazier', spr: A.propSprite('brazier', 20, 50 + i), ph: rnd() * 7 }); }
    for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + Math.PI / 4, d = 330; rocks.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, r: 20, type: 'brazier', spr: A.propSprite('brazier', 20, 70 + i), ph: rnd() * 7 }); }
    const blocked = (x, y, m) => rocks.some((r) => Math.hypot(r.x - x, r.y - y) < r.r + m);
    const decals = [];
    const DECAL_SPR = ['moss', 'bones', 'pebbles', 'puddle', 'rune', 'crack'].map((t, i) => [A.decalSprite(t, i * 3 + 1), A.decalSprite(t, i * 3 + 2)]);
    for (let i = 0; i < 240; i++) {
      const a = rnd() * 7, d = 300 + Math.sqrt(rnd()) * (T.mapRadius - 330), w = rnd();
      const kind = w < 0.3 ? 0 : w < 0.42 ? 1 : w < 0.62 ? 2 : w < 0.72 ? 3 : w < 0.8 ? 4 : 5;
      decals.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, spr: DECAL_SPR[kind][i & 1], rot: rnd() * 7, s: 0.7 + rnd() * 0.6 });
    }
    const breakables = [];
    for (let i = 0; i < T.breakables; i++) {
      let x = 0, y = 0;
      for (let k = 0; k < 40; k++) { const a = rnd() * 7, d = 420 + rnd() * (T.mapRadius - 560); x = Math.cos(a) * d; y = Math.sin(a) * d; if (!blocked(x, y, 70)) break; }
      breakables.push({ x, y, r: 22, type: i % 3 ? 'barrel' : 'crate', rot: rnd() * 7, hp: T.breakableHp, alive: true, respawn: 0, wob: 0, spawnT: 1 });
    }
    // Static lighting overlay: shadowed blotches, moss tint, warm pools by the braziers, cool plaza glow, dark rim.
    const LM_SPAN = (T.mapRadius + 120) * 2, lightmap = A.canvas(640, 640);
    {
      const lg = lightmap.getContext('2d'), k = 640 / LM_SPAN, blob = (x, y, r, c) => { const gr = lg.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, c); gr.addColorStop(1, c.replace(/[\d.]+\)$/, '0)')); lg.fillStyle = gr; lg.fillRect(x - r, y - r, r * 2, r * 2); };
      lg.translate(320, 320); lg.scale(k, k);
      for (let i = 0; i < 40; i++) { const a = rnd() * 7, d = Math.sqrt(rnd()) * T.mapRadius; blob(Math.cos(a) * d, Math.sin(a) * d, 150 + rnd() * 260, 'rgba(0,0,0,0.32)'); }
      for (let i = 0; i < 18; i++) { const a = rnd() * 7, d = Math.sqrt(rnd()) * T.mapRadius; blob(Math.cos(a) * d, Math.sin(a) * d, 120 + rnd() * 200, 'rgba(60,120,70,0.16)'); }
      for (let i = 0; i < 10; i++) { const a = rnd() * 7, d = Math.sqrt(rnd()) * T.mapRadius; blob(Math.cos(a) * d, Math.sin(a) * d, 160 + rnd() * 200, 'rgba(90,70,150,0.14)'); }
      for (const r of rocks) if (r.type === 'brazier') blob(r.x, r.y, 300, 'rgba(255,140,50,0.26)'); else if (r.type === 'crystal') blob(r.x, r.y, 220, r.tint === '#5ff0ff' ? 'rgba(90,230,255,0.16)' : r.tint === '#ff7ab8' ? 'rgba(255,110,180,0.16)' : 'rgba(170,130,255,0.16)');
      blob(0, 0, 560, 'rgba(90,170,255,0.12)');
      const rim = lg.createRadialGradient(0, 0, T.mapRadius * 0.7, 0, 0, T.mapRadius);
      rim.addColorStop(0, 'rgba(0,0,0,0)'); rim.addColorStop(1, 'rgba(0,0,0,0.5)');
      lg.fillStyle = rim; lg.beginPath(); lg.arc(0, 0, T.mapRadius, 0, TAU); lg.fill();
    }

    // ---------- Orbs ----------
    const orbs = Array.from({ length: T.orbs + 60 }, () => ({ alive: false, x: 0, y: 0, xp: 1, r: 5, k: 0, hue: 0, ph: 0, vx: 0, vy: 0, mv: false, age: 9 }));
    const freePos = (margin = 60) => {
      for (let k = 0; k < 30; k++) {
        const a = Math.random() * 7, d = Math.sqrt(Math.random()) * (T.mapRadius - margin);
        const x = Math.cos(a) * d, y = Math.sin(a) * d;
        if (!blocked(x, y, margin) && !breakables.some((b) => b.alive && Math.hypot(b.x - x, b.y - y) < b.r + margin)) return { x, y };
      }
      return { x: 0, y: 0 };
    };
    function spawnOrb(o, x, y, ki, speed = 0) {
      const k = ki ?? (() => { const w = Math.random() * 100; return w < 70 ? 0 : w < 95 ? 1 : 2; })();
      const kd = T.orbKinds[k], p = x != null ? { x, y } : freePos(20), a = Math.random() * TAU, s = speed * (0.4 + Math.random() * 0.6);
      Object.assign(o, { alive: true, x: p.x, y: p.y, xp: kd.xp, r: kd.r, k, hue: (Math.random() * A.ORB_HUES.length) | 0, ph: Math.random() * 7, vx: Math.cos(a) * s, vy: Math.sin(a) * s, mv: speed > 0, age: 0 });
    }
    let orbLive = 0;
    for (const o of orbs) if (orbLive++ < T.orbs) spawnOrb(o);
    const dropOrbs = (x, y, n, ki, speed) => { for (const o of orbs) { if (n <= 0) break; if (!o.alive) { spawnOrb(o, x, y, typeof ki === 'function' ? ki() : ki, speed); n--; } } };

    // ---------- Particles ----------
    const parts = [];
    // effects far off screen are never seen: skipping them was the biggest win in a 16-titan stress run
    const emit = (p) => { if (parts.length < 600 && vis(p.x, p.y, 350)) parts.push(Object.assign({ vx: 0, vy: 0, drag: 0, rot: 0, vr: 0, size: 6, add: true, grow: 0 }, p, { max: p.life })); };
    function burst(x, y, color, n, speed, size, life) {
      for (let i = 0; i < n; i++) { const a = Math.random() * TAU, s = speed * (0.3 + Math.random() * 0.7); emit({ t: 'glow', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: life * (0.6 + Math.random() * 0.6), size: size * (0.7 + Math.random() * 0.8), col: color, drag: 3 }); }
    }
    function sparks(x, y, dir, color, n, speed) {
      for (let i = 0; i < n; i++) { const a = dir + (Math.random() - 0.5) * 1.6, s = speed * (0.4 + Math.random() * 0.8); emit({ t: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.18 + Math.random() * 0.22, size: 2 + Math.random() * 2, col: color, drag: 6 }); }
    }
    function chunks(x, y, colors, n, speed, size = 5) {
      for (let i = 0; i < n; i++) { const a = Math.random() * TAU, s = speed * (0.3 + Math.random() * 0.7); emit({ t: 'chunk', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.6 + Math.random() * 0.5, size: size * (0.6 + Math.random() * 0.8), col: colors[i % colors.length], drag: 4, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 20, add: false }); }
    }
    const ring = (x, y, r0, r1, col, life = 0.35, w = 6) => emit({ t: 'ring', x, y, size: r0, grow: r1, life, col, w });
    const dust = (x, y, n = 2, s = 40) => { for (let i = 0; i < n; i++) { const a = Math.random() * TAU; emit({ t: 'dust', x: x + Math.cos(a) * 6, y: y + Math.sin(a) * 6, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.5, size: 10 + Math.random() * 8, grow: 18, col: '#8a90a0', drag: 3, add: false }); } };
    const floatText = (x, y, str, col, size = 20) => { // stack above texts still rising nearby instead of overlapping them
      let n = 0;
      for (const p of parts) if (p.t === 'text' && p.life > 0.3 && Math.abs(p.x - x) < 70 && Math.abs(p.y - y) < 60) n++;
      emit({ t: 'text', x, y: y - n * 30, vy: -60, life: 0.9, str, col, size, drag: 1.5, add: false });
    };

    // ---------- Camera ----------
    const cam = { x: 0, y: 0, z: 1, trauma: 0, kx: 0, ky: 0, punch: 0 };
    const shake = (a) => { cam.trauma = Math.min(1, cam.trauma + a / 20); };
    const kick = (ang, a) => { cam.kx += Math.cos(ang) * a; cam.ky += Math.sin(ang) * a; };
    let hitStop = 0, hurtT = 0;

    // ---------- Fighters ----------
    let fighters = [], player = null, state = 'hub', runTime = 0, clock = 0, kills = 0, killedBy = '', streak = 0, streakT = 0, cur = null, lastRank = 99;
    const feed = [];
    const usedNames = new Set();
    function newFighter(isPlayer, xpOverride) {
      let name = 'You';
      if (!isPlayer) { const free = L.BOT_NAMES.filter((n) => !usedNames.has(n)); name = pick(Math.random, free.length ? free : L.BOT_NAMES); usedNames.add(name); }
      let p = freePos();
      for (let k = 0; k < 10 && player && !isPlayer && Math.hypot(p.x - player.x, p.y - player.y) < 500; k++) p = freePos();
      const xp = xpOverride ?? (isPlayer ? 0 : Math.floor(Math.random() ** 2.5 * 420));
      const seed = Math.random() * 100;
      return { ...p, vx: 0, vy: 0, kx: 0, ky: 0, xp, hp: L.hpFor(L.levelFor(xp)), facing: Math.random() * 7, swingT: 0, swingDur: T.swingTime, rec: 0, trail: 0, cool: 0, hitDone: true, name, isPlayer, dead: false, respawn: 0, kills: 0, shield: isPlayer ? (prog.up.shield || 0) * T.upgrades.shield.per + 3 : 1, think: 0, goal: null, flash: 0, sprint: false, lv: L.levelFor(xp), bob: Math.random() * 7, seed, cape: isPlayer ? '#f5c542' : CAPES[((seed * 7) | 0) % CAPES.length], sq: 0, sqv: 0, evoT: 0, dlv: L.levelFor(xp), dlvT: 0, deathT: 0, emote: '', emoteT: 0, lastMode: '', step: 0 };
    }

    // ---------- Controls + HUD ----------
    const joy = createJoystick(container);
    const atk = createButton(container, { label: '', size: 88, right: 24, bottom: 24, key: ['Space', 'KeyJ'], cls: 'ev-btn' });
    const spr = createButton(container, { label: '', size: 64, right: 124, bottom: 34, key: ['ShiftLeft', 'KeyK'], cls: 'ev-btn' });
    atk.el.innerHTML = `${SWORD_SVG}<span>ATTACK</span>`; atk.el.style.setProperty('--c1', '#ff7a7a'); atk.el.style.setProperty('--c2', '#a01834cc');
    spr.el.innerHTML = `${BOOT_SVG}<span>SPRINT</span>`; spr.el.style.setProperty('--c1', '#7fe0ff'); spr.el.style.setProperty('--c2', '#1360a0cc');
    const hud = createHud(container);
    const lbEl = hud.add('', 'ev-lb');
    const feedEl = hud.add('', 'ev-kf');
    const showCtl = (v) => { atk.show(v); spr.show(v); joy.el.style.display = v ? '' : 'none'; hud.root.style.display = v ? '' : 'none'; };

    // ---------- Callouts (canvas) ----------
    const callouts = [];
    // Queued by priority (slain 4 > kill 3 > evolve 2 > info 1 > top-1 0): a busy moment plays KILL, then EVOLVED.
    const callout = (text, sub = '', col = '#ffd75e', dur = 1.5, pri = 1) => {
      const head = callouts[0];
      if (pri === 0 && head) return;
      if (head && head.pri === pri && head.t < head.dur) { Object.assign(head, { text, sub, col, dur: Math.max(head.dur, head.t + dur) }); return; } // DOUBLE KILL upgrades KILL in place
      const c = { text, sub, col, t: 0, dur, pri };
      if (head && pri > head.pri && head.t < 0.2) callouts.unshift(c); else callouts.push(c);
      const rest = callouts.slice(1).sort((a, b) => b.pri - a.pri);
      callouts.length = 1; callouts.push(...rest.slice(0, 2));
    };
    let xpPop = 0; // scale-pop of the form name on the XP bar after evolving

    function closePanel() { cur?.remove(); cur = null; }
    function portrait(cv, lv) {
      const c2 = cv.getContext('2d'), s = cv.width, r = L.radiusFor(lv), k = (s * 0.27) / r;
      c2.translate(s * 0.45, s * 0.58); c2.scale(k, k); c2.rotate(-0.5);
      const w = ART.weapons[lv], b = ART.bodies[lv];
      c2.save(); c2.rotate(-0.75); c2.drawImage(w.c, r * 0.7 - w.ox / A.SPR, -w.oy / A.SPR, w.c.width / A.SPR, w.c.height / A.SPR); c2.restore();
      c2.drawImage(b.c, -b.ox / A.SPR, -b.oy / A.SPR, b.c.width / A.SPR, b.c.height / A.SPR);
    }
    function hub() {
      closePanel(); state = 'hub'; showCtl(false);
      const ups = Object.entries(T.upgrades).map(([k, u]) => upgradeRow(k, u.name, prog.up[k] || 0, u.max, L.upgradeCost(k, prog.up[k] || 0), prog.coins)).join('');
      const gal = L.LEVELS.map((l, i) => `<div title="${l.name}" style="border-color:${i <= prog.bestLevel ? l.color + '88' : '#ffffff14'}"><canvas width="96" height="96" data-lv="${i}" class="${i > prog.bestLevel + 1 ? 'lock' : ''}"></canvas><span>${i + 1}</span></div>`).join('');
      cur = panel(container, {
        title: 'Evolve Arena', q: 'hub', wide: true,
        html: `<div class="stat"><span>Coins <span class="coins">● ${prog.coins}</span></span><span>Best ${ctx.getBest() ?? '-'} XP · ${L.LEVELS[prog.bestLevel].name}</span></div>
          <div class="cols"><div><h3>Difficulty</h3>${difficultyHtml(difficulty)}<h3 title="Each form hits farther but moves slower">Evolution ladder · 12 forms</h3><div class="ev-gal">${gal}</div></div><div><h3>Upgrades</h3>${ups}</div></div>`,
        buttons: [{ label: 'Enter arena', primary: true, onClick: startRun }],
      });
      cur.querySelectorAll('canvas[data-lv]').forEach((cv) => portrait(cv, +cv.dataset.lv));
      wire(cur, {
        diff: (v) => { difficulty = v; ctx.setDifficulty(v); hub(); },
        up: (k) => { const lv = prog.up[k] || 0, c = L.upgradeCost(k, lv); if (lv < T.upgrades[k].max && prog.coins >= c) { prog.coins -= c; prog.up[k] = lv + 1; save(); hub(); } },
      });
    }

    function startRun() {
      closePanel();
      usedNames.clear();
      fighters = []; player = null;
      player = newFighter(true);
      fighters.push(player);
      for (let i = 0; i < T.bots; i++) fighters.push(newFighter(false));
      state = 'play'; runTime = 0; kills = 0; streak = 0; feed.length = 0; lastRank = 99; parts.length = 0;
      cam.x = player.x; cam.y = player.y;
      showCtl(true);
      callout('COLLECT ORBS & EVOLVE', 'Tap ATTACK to swing · hold SPRINT to run', '#ffd75e', 2.6);
    }

    function gameOver() {
      state = 'over'; showCtl(false); callouts.length = 0;
      const xp = Math.floor(player.xp), lv = L.levelFor(xp);
      const coins = L.coinsFor(xp, kills);
      prog.coins += coins; prog.bestLevel = Math.max(prog.bestLevel, lv); save();
      const nb = ctx.onScore(xp);
      cur = panel(container, {
        title: killedBy ? `Slain by ${esc(killedBy)}` : 'Run over', q: 'results',
        html: `<div style="display:flex;gap:12px;align-items:center"><canvas class="ev-port" width="192" height="192" style="flex:none;width:96px;height:96px;border-radius:50%;background:radial-gradient(circle,${L.LEVELS[lv].color}66,#0000 70%)"></canvas><div style="flex:1">${nb ? '<div class="stat"><span>🏆</span><span class="coins">NEW BEST</span></div>' : ''}<div class="stat"><span>XP</span><span>${xp}</span></div><div class="stat"><span>Form reached</span><span>${L.LEVELS[lv].name} (Lv ${lv + 1})</span></div><div class="stat"><span>Kills</span><span>${kills}</span></div></div></div><div class="stat"><span>Survived</span><span>${Math.floor(runTime)} s</span></div><div class="stat"><span>Coins earned</span><span class="coins ev-coins">+0</span></div><div class="stat"><span>Best</span><span>${ctx.getBest() ?? xp} XP</span></div>`,
        buttons: [{ label: 'Respawn', primary: true, onClick: startRun }, { label: 'Hub', onClick: hub }],
      });
      portrait(cur.querySelector('.ev-port'), lv);
      const coinEl = cur.querySelector('.ev-coins'), t0 = performance.now();
      const count = () => { const k = Math.min(1, (performance.now() - t0) / 900); coinEl.textContent = `+${Math.round(coins * ease3(k))}`; if (k < 1 && coinEl.isConnected) requestAnimationFrame(count); };
      requestAnimationFrame(count);
    }

    // ---------- Simulation ----------
    function swing(f) {
      if (f.cool > 0 || f.dead) return;
      const sp = f.isPlayer ? 1 - (prog.up.swing || 0) * T.upgrades.swing.per : 1;
      if (f.isPlayer) { // light aim assist: turn toward the nearest target close to the facing direction
        const reach = L.reachFor(f.lv) * 1.15 + L.radiusFor(f.lv);
        let best = null, bd = Infinity;
        for (const o of [...fighters, ...breakables]) {
          if (o === f || o.dead || o.alive === false) continue;
          const d = Math.hypot(o.x - f.x, o.y - f.y), a = Math.abs(angleDiff(f.facing, Math.atan2(o.y - f.y, o.x - f.x)));
          if (d < reach + (o.r || L.radiusFor(o.lv)) && a < 1.3 && d < bd) { bd = d; best = o; }
        }
        if (best) f.facing = Math.atan2(best.y - f.y, best.x - f.x);
      }
      f.swingT = f.swingDur = T.swingTime * sp; f.cool = T.swingCooldown * sp; f.hitDone = false; f.trail = 0;
      f.sqv += 2.5;
    }
    function addFeed(k, v) { feed.unshift({ k: k.name, kc: L.LEVELS[k.lv].color, v: v.name, vc: L.LEVELS[v.lv].color, t: 2.5 }); if (feed.length > 2) feed.pop(); }
    function killFighter(v, k) {
      v.dead = true; v.respawn = T.botRespawn; v.deathT = 0.45;
      const gain = L.killXp(v.xp) * (!k.isPlayer && k.lv >= T.botSlowLevel ? T.botTopGain : 1), col = L.LEVELS[v.lv].color;
      k.xp += gain; k.kills++;
      burst(v.x, v.y, col, 20, 380, 18, 0.6); burst(v.x, v.y, '#ffffff', 5, 200, 12, 0.3);
      chunks(v.x, v.y, [col, A.dk(col, 0.4), '#d8dde6'], 14, 420, 7);
      ring(v.x, v.y, L.radiusFor(v.lv), L.radiusFor(v.lv) * 4, col, 0.45, 10);
      dropOrbs(v.x, v.y, Math.min(18, Math.floor(v.xp / 15)) + 3, () => (Math.random() < 0.2 ? 2 : 1), 380);
      if (k.isPlayer || v.isPlayer) { shake(14); hitStop = Math.max(hitStop, 0.09); }
      addFeed(k, v);
      if (k.isPlayer) {
        kills++; streak++; streakT = 3;
        callout(streak >= 2 ? `${['', '', 'DOUBLE', 'TRIPLE', 'MEGA'][Math.min(4, streak)]} KILL!` : (killedBy === v.name ? 'REVENGE!' : 'KILL!'), `${v.name} · +${Math.round(gain)} XP`, '#ffd75e', 1.3, 3);
      }
      if (v.isPlayer) { killedBy = k.name; setTimeout(() => state === 'dying' && gameOver(), 1100); state = 'dying'; callouts.length = 0; callout('SLAIN', `by ${k.name}`, '#ff6b6b', 1.4, 4); }
    }
    function hitBreakable(b, f) {
      b.hp--; b.wob = 1; shake(f.isPlayer ? 4 : 0);
      chunks(b.x, b.y, ['#b07a48', '#7a4a24', '#d9a066'], 5, 220, 5); dust(b.x, b.y, 2, 60);
      if (b.hp > 0) return;
      b.alive = false; b.respawn = T.breakableRespawn;
      chunks(b.x, b.y, ['#b07a48', '#7a4a24', '#d9a066', '#6d7686'], 16, 420, 8); dust(b.x, b.y, 5, 120);
      ring(b.x, b.y, 10, 90, '#ffd84a', 0.35, 6);
      dropOrbs(b.x, b.y, T.breakableOrbs, () => (Math.random() < 0.25 ? 2 : 1), 300);
      if (f.isPlayer) { shake(8); hitStop = Math.max(hitStop, 0.04); floatText(b.x, b.y - 26, 'LOOT!', '#ffd84a', 18); }
    }

    function stepFighter(f, dt) {
      if (f.dead) {
        f.deathT -= dt;
        if (!f.isPlayer) { f.respawn -= dt; if (f.respawn <= 0) { usedNames.delete(f.name); Object.assign(f, newFighter(false)); ring(f.x, f.y, 10, 60, '#ffffff', 0.4, 4); } }
        return;
      }
      const lv = L.levelFor(f.xp);
      if (lv > f.lv) {
        f.hp = L.hpFor(lv);
        if (f.isPlayer) { callout('EVOLVED!', '', L.LEVELS[lv].color, 1.6, 2); cam.punch = 1; shake(6); }
      }
      f.lv = lv;
      // the drawn form steps through every skipped tier with a quick flash each (a big kill can jump several)
      if (f.dlv < lv) {
        f.dlvT -= dt;
        if (f.dlvT <= 0) {
          f.dlv++; f.dlvT = 0.15; f.evoT = 0.9; f.sqv += 6;
          const col = L.LEVELS[f.dlv].color, rr = L.radiusFor(f.dlv), last = f.dlv === lv;
          ring(f.x, f.y, 10, rr * (last ? 4 : 2.5), col, 0.5, last ? 12 : 6);
          if (last) { burst(f.x, f.y, col, 14, 300, 14, 0.7); for (let i = 0; i < 10; i++) emit({ t: 'glow', x: f.x + (Math.random() - 0.5) * rr * 2, y: f.y + (Math.random() - 0.5) * 20, vy: -120 - Math.random() * 160, life: 0.9, size: 12, col, drag: 1 }); }
          if (f.isPlayer) xpPop = 0.7;
        }
      } else f.dlv = lv;
      let mx = 0, my = 0, wantSprint = false;
      if (f.isPlayer) {
        if (state === 'play') { mx = joy.x; my = joy.y; wantSprint = spr.down; if (atk.take()) swing(f); }
      } else {
        f.think -= dt;
        if (f.think <= 0) {
          f.think = T.reaction[difficulty] * (0.7 + Math.random() * 0.6);
          f.goal = L.botDecide(f, runTime < T.graceTime ? botView : fighters, orbs, difficulty);
          if ((f.goal.mode === 'orb' || f.goal.mode === 'wander') && Math.random() < 0.6) { // bots smash nearby loot too
            let bb = null, bd = 380;
            for (const b of breakables) { if (!b.alive) continue; const d = Math.hypot(b.x - f.x, b.y - f.y); if (d < bd) { bd = d; bb = b; } }
            if (bb) f.goal = { mode: 'loot', tx: bb.x, ty: bb.y, attack: L.inSwing(f.x, f.y, Math.atan2(bb.y - f.y, bb.x - f.x), lv, bb.x, bb.y, bb.r) };
          }
          if (f.goal.mode !== f.lastMode) { if (f.goal.mode === 'attack') { f.emote = '!'; f.emoteT = 0.9; } else if (f.goal.mode === 'flee') { f.emote = 'sweat'; f.emoteT = 0.9; } f.lastMode = f.goal.mode; }
        }
        if (f.goal) {
          const dx = f.goal.tx - f.x, dy = f.goal.ty - f.y, d = Math.hypot(dx, dy);
          if (d > 8) { mx = dx / d; my = dy / d; }
          if (f.goal.mode === 'flee') wantSprint = true;
          if (f.goal.attack && (f.goal.mode === 'attack' || f.goal.mode === 'loot')) swing(f);
        }
      }
      const m = Math.hypot(mx, my);
      if (m > 0.1) f.facing = f.swingT > 0 ? f.facing + clamp(angleDiff(f.facing, Math.atan2(my, mx)), -4 * dt, 4 * dt) : f.facing + angleDiff(f.facing, Math.atan2(my, mx)) * Math.min(1, dt * 18);
      if (!f.isPlayer && (f.goal?.mode === 'attack' || f.goal?.mode === 'loot') && f.swingT <= 0) f.facing = Math.atan2(f.goal.ty - f.y, f.goal.tx - f.x);
      let sp = L.speedFor(lv) * Math.min(1, m);
      f.sprint = false;
      if (wantSprint && m > 0.1) {
        const s = L.applySprint(f.xp, dt); f.xp = s.xp;
        if (s.sprinting) {
          sp *= T.sprintMult; f.sprint = true;
          if (Math.random() < 0.5) emit({ t: 'glow', x: f.x - Math.cos(f.facing) * L.radiusFor(lv), y: f.y - Math.sin(f.facing) * L.radiusFor(lv), vx: -Math.cos(f.facing) * 60 + (Math.random() - 0.5) * 40, vy: -Math.sin(f.facing) * 60 + (Math.random() - 0.5) * 40, life: 0.45, size: 9, col: '#5ff0ff', drag: 2 });
        }
      }
      // accelerate quickly, stop a little softer: snappy but weighty
      const acc = m > 0.1 ? 12 : 8;
      f.vx += ((mx / (m || 1)) * sp - f.vx) * Math.min(1, dt * acc);
      f.vy += ((my / (m || 1)) * sp - f.vy) * Math.min(1, dt * acc);
      f.x += (f.vx + f.kx) * dt; f.y += (f.vy + f.ky) * dt;
      f.kx *= Math.pow(0.02, dt); f.ky *= Math.pow(0.02, dt);
      const r = L.radiusFor(lv);
      const speed = Math.hypot(f.vx, f.vy);
      f.step += dt * speed / (r * 1.6);
      if (speed > 60 && Math.floor(f.step) !== Math.floor(f.step - dt * speed / (r * 1.6)) && Math.random() < 0.5) dust(f.x - Math.cos(f.facing) * r * 0.6, f.y - Math.sin(f.facing) * r * 0.6, 1, 25);
      for (const rk of rocks) { const dx = f.x - rk.x, dy = f.y - rk.y, d = Math.hypot(dx, dy), min = rk.r + r; if (d < min && d > 0) { f.x = rk.x + (dx / d) * min; f.y = rk.y + (dy / d) * min; } }
      for (const b of breakables) { if (!b.alive) continue; const dx = f.x - b.x, dy = f.y - b.y, d = Math.hypot(dx, dy), min = b.r + r; if (d < min && d > 0) { f.x = b.x + (dx / d) * min; f.y = b.y + (dy / d) * min; } }
      const dc = Math.hypot(f.x, f.y);
      if (dc > T.mapRadius - r) { f.x *= (T.mapRadius - r) / dc; f.y *= (T.mapRadius - r) / dc; }
      f.cool -= dt; f.shield -= dt; f.flash -= dt; f.evoT -= dt; f.emoteT -= dt; f.bob += dt * (2.2 + speed / 30);
      f.sqv += (-f.sq * 320 - f.sqv * 13) * dt; f.sq += f.sqv * dt; // squash-and-stretch spring
      if (f.swingT > 0) {
        f.swingT -= dt; f.rec = 1;
        const p = 1 - f.swingT / f.swingDur;
        if (p > 0.2) f.trail = 1;
        if (!f.hitDone && f.swingT < f.swingDur * 0.5) {
          f.hitDone = true;
          const dmg = L.damageFor(lv);
          for (const o of fighters) {
            if (o === f || o.dead || o.shield > 0) continue;
            if (!L.inSwing(f.x, f.y, f.facing, lv, o.x, o.y, L.radiusFor(o.lv))) continue;
            o.hp -= dmg; o.flash = 0.14; o.sq = 0; o.sqv = -7;
            const a = Math.atan2(o.y - f.y, o.x - f.x), orr = L.radiusFor(o.lv);
            o.kx += Math.cos(a) * T.knockback; o.ky += Math.sin(a) * T.knockback;
            const hx = o.x - Math.cos(a) * orr * 0.6, hy = o.y - Math.sin(a) * orr * 0.6;
            sparks(hx, hy, a, '#fff3c0', 10, 520); burst(hx, hy, L.LEVELS[o.lv].color, 6, 200, 14, 0.4); ring(hx, hy, 6, 46, '#ffffff', 0.18, 5);
            if (f.isPlayer || o.isPlayer) {
              floatText(o.x + (Math.random() - 0.5) * 20, o.y - orr * 1.3 - 34, `-${dmg}`, o.isPlayer ? '#ff6b6b' : '#ffffff', o.isPlayer ? 22 : 24);
              shake(o.isPlayer ? 10 : 6); kick(a, o.isPlayer ? -10 : 8); hitStop = Math.max(hitStop, o.isPlayer ? 0.06 : 0.045);
              if (o.isPlayer) hurtT = 0.5;
            }
            if (o.hp <= 0) killFighter(o, f);
          }
          for (const b of breakables) if (b.alive && L.inSwing(f.x, f.y, f.facing, lv, b.x, b.y, b.r)) hitBreakable(b, f);
        }
      } else { f.rec = Math.max(0, f.rec - dt * 3.2); f.trail = Math.max(0, f.trail - dt * 5); }
      // orbs
      const pickR = r + (f.isPlayer ? (prog.up.magnet || 0) * T.upgrades.magnet.per : 0) + 6;
      for (const o of orbs) {
        if (!o.alive || o.age < 0.25) continue;
        const dx = o.x - f.x, dy = o.y - f.y;
        if (Math.abs(dx) > pickR + 60 || Math.abs(dy) > pickR + 60) continue;
        const d = Math.hypot(dx, dy);
        if (d < pickR + o.r) {
          o.alive = false; f.xp += o.xp;
          if (f.isPlayer) { emit({ t: 'glow', x: o.x, y: o.y, vx: f.vx, vy: f.vy, life: 0.25, size: o.r * 3, col: o.k ? (o.k === 1 ? '#ffd84a' : '#ff5fd2') : A.ORB_HUES[o.hue], drag: 0 }); if (o.k === 2) floatText(o.x, o.y - 10, `+${o.xp}`, '#ff9be6', 16); }
        } else if (d < pickR + 55) { const pull = (f.isPlayer ? 260 : 150) * (1 - d / (pickR + 55)) + 60; o.x -= (dx / d) * pull * dt; o.y -= (dy / d) * pull * dt; }
      }
    }

    let orbTimer = 0, botView = [];
    function stepWorld(dt) {
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.life -= dt; if (p.life <= 0) { parts.splice(i, 1); continue; }
        const k = Math.exp(-p.drag * dt); p.vx *= k; p.vy *= k; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      }
      if (callouts.length) {
        const c = callouts[0]; c.t += dt;
        if (callouts.length > 1 && c.t > 0.9 && c.dur > c.t + 0.2) c.dur = c.t + 0.2; // next one waits 0.9 s, then this fades fast
        if (c.t > c.dur) callouts.shift();
      }
      xpPop = Math.max(0, xpPop - dt);
      cam.trauma = Math.max(0, cam.trauma - dt * 1.6); cam.punch = Math.max(0, cam.punch - dt * 2.5);
      const kd = Math.exp(-dt * 14); cam.kx *= kd; cam.ky *= kd;
      hurtT = Math.max(0, hurtT - dt);
      for (const o of orbs) {
        if (!o.alive) continue;
        o.age += dt;
        if (o.mv) { const k = Math.exp(-dt * 4); o.vx *= k; o.vy *= k; o.x += o.vx * dt; o.y += o.vy * dt; if (Math.abs(o.vx) + Math.abs(o.vy) < 5) o.mv = false; const dc = Math.hypot(o.x, o.y); if (dc > T.mapRadius - 20) { o.x *= (T.mapRadius - 20) / dc; o.y *= (T.mapRadius - 20) / dc; } }
      }
      for (const b of breakables) { b.wob = Math.max(0, b.wob - dt * 4); if (!b.alive) { b.respawn -= dt; if (b.respawn <= 0) { b.alive = true; b.hp = T.breakableHp; b.spawnT = 0; } } else b.spawnT = Math.min(1, b.spawnT + dt * 2); }
    }
    function fixedUpdate(dt) {
      clock += dt;
      stepWorld(dt);
      if (state !== 'play' && state !== 'dying') return;
      if (hitStop > 0) { hitStop -= dt; return; } // hit-stop: freeze fighters for a few frames
      if (state === 'dying') dt *= 0.4; // slow motion while you fall
      runTime += dt;
      botView = fighters.filter((f) => !f.isPlayer); // grace period: bots leave a fresh spawn alone
      for (const f of fighters) stepFighter(f, dt);
      // soft push between fighters
      for (let i = 0; i < fighters.length; i++) for (let j = i + 1; j < fighters.length; j++) {
        const a = fighters[i], b = fighters[j];
        if (a.dead || b.dead) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), min = L.radiusFor(a.lv) + L.radiusFor(b.lv);
        if (d < min && d > 0) { const k = (min - d) / d * 0.5; a.x -= dx * k; a.y -= dy * k; b.x += dx * k; b.y += dy * k; }
      }
      orbTimer -= dt;
      if (orbTimer <= 0) { orbTimer = 0.08; if (orbs.reduce((n, o) => n + o.alive, 0) < T.orbs) { const o = orbs.find((x) => !x.alive); if (o) spawnOrb(o); } }
      for (const f of feed) f.t -= dt;
      while (feed.length && feed[feed.length - 1].t <= 0) feed.pop();
      if (streakT > 0) { streakT -= dt; if (streakT <= 0) streak = 0; }
    }

    // ---------- Rendering ----------
    let W = 0, H = 0, vx0 = 0, vx1 = 0, vy0 = 0, vy1 = 0;
    const vis = (x, y, m) => x > vx0 - m && x < vx1 + m && y > vy0 - m && y < vy1 + m;
    const drawSpr = (s, x, y, scale = 1, sp = A.SPR) => g.drawImage(s.c, x - (s.ox / sp) * scale, y - (s.oy / sp) * scale, (s.c.width / sp) * scale, (s.c.height / sp) * scale);
    function weaponAngle(f) {
      if (f.swingT > 0) {
        const p = 1 - f.swingT / f.swingDur;
        if (p < 0.2) return REST + (WIND - REST) * ease3(p / 0.2);
        return WIND + (END - WIND) * ease3(Math.min(1, (p - 0.2) / 0.42));
      }
      return REST + (END - REST) * ease3(f.rec);
    }
    function drawCape(f, r, mv) {
      const lv = f.lv, len = r * (0.4 + Math.min(lv, 9) * 0.04) * (1 + mv * 0.4), w = r * 0.8, wave = Math.sin(clock * 9 + f.seed) * r * 0.1 * (0.3 + mv);
      g.beginPath();
      g.moveTo(-r * 0.05, -w);
      g.quadraticCurveTo(-r * 0.5 - len * 0.4, -w * 1.05 + wave * 0.5, -r * 0.3 - len, -w * 0.7 + wave);
      g.quadraticCurveTo(-r * 0.45 - len, wave * 0.6, -r * 0.3 - len, w * 0.7 + wave);
      g.quadraticCurveTo(-r * 0.5 - len * 0.4, w * 1.05 + wave * 0.5, -r * 0.05, w);
      g.closePath();
      g.lineJoin = 'round'; g.strokeStyle = '#130d17'; g.lineWidth = 4.2; g.stroke();
      const gr = g.createLinearGradient(0, 0, -r - len, 0); gr.addColorStop(0, A.dk(f.cape, 0.25)); gr.addColorStop(0.5, f.cape); gr.addColorStop(1, A.dk(f.cape, 0.4));
      g.fillStyle = gr; g.fill();
    }
    function drawFighter(f) {
      const lv = f.dlv, r = L.radiusFor(lv), col = L.LEVELS[lv].color;
      const speed = Math.hypot(f.vx, f.vy), mv = Math.min(1.5, speed / L.speedFor(lv));
      const hop = Math.abs(Math.sin(f.step * Math.PI)) * 3 * Math.min(1, mv);
      const breathe = 1 + Math.sin(clock * 2.4 + f.seed) * 0.025;
      g.globalAlpha = 0.8; g.drawImage(SHADOW, f.x - r * 1.15 + 4, f.y - r * 0.9 + 6, r * 2.3, r * 2.0); g.globalAlpha = 1;
      if (f.isPlayer) { g.strokeStyle = 'rgba(255,215,94,0.55)'; g.lineWidth = 3; g.beginPath(); g.ellipse(f.x, f.y + 3, r * 1.25, r * 1.25, 0, 0, TAU); g.stroke(); }
      if (lv >= 8) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.35 + Math.sin(clock * 4 + f.seed) * 0.1; g.drawImage(glow(col), f.x - r * 2.2, f.y - r * 2.2, r * 4.4, r * 4.4); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
      const wa = weaponAngle(f), w = ART.weapons[lv];
      g.save(); g.translate(f.x, f.y - hop); g.rotate(f.facing);
      const sq = clamp(f.sq, -0.35, 0.35), evo = f.evoT > 0 ? 1 + Math.sin((0.9 - f.evoT) * 12) * 0.12 * f.evoT : 1;
      g.scale((1 + sq) * breathe * evo, (1 - sq * 0.8) * breathe * evo);
      g.rotate(Math.sin(f.step * Math.PI) * 0.07 * Math.min(1, mv));
      drawCape(f, r, mv);
      // swing trail: a motion-blur crescent fading behind the leading edge
      if (f.trail > 0.01 && (f.swingT > 0 || f.rec > 0)) {
        const span = Math.min(1.7, WIND - wa), outer = r * 0.7 + w.len + 6, inner = r * 0.7 + w.len * 0.45, tc = lv === 11 ? '#ffb45a' : col;
        if (span > 0.05) {
          const cg = g.createConicGradient(wa, 0, 0), e = span / TAU;
          cg.addColorStop(0, A.rgba('#ffffff', 0.9 * f.trail)); cg.addColorStop(e * 0.15, A.rgba(tc, 0.75 * f.trail)); cg.addColorStop(e, A.rgba(tc, 0)); cg.addColorStop(1, A.rgba(tc, 0));
          g.globalCompositeOperation = 'lighter'; g.fillStyle = cg;
          g.beginPath(); g.arc(0, 0, outer, wa, wa + span); g.arc(0, 0, inner, wa + span, wa, true); g.closePath(); g.fill();
          g.strokeStyle = cg; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, outer + 2, wa, wa + span); g.stroke();
          g.globalCompositeOperation = 'source-over';
        }
      }
      const gl = ART.gloves[lv], off = -1.15 + (wa - REST) * 0.25;
      drawSpr(gl, Math.cos(off) * r * 0.78, Math.sin(off) * r * 0.78);
      g.save(); g.rotate((wa - REST) * 0.16); drawSpr(ART.bodies[lv], 0, 0, 1.12);
      // flash capped at 0.6 and gone within 0.25 s so the new silhouette reads straight away
      if (f.flash > 0 || f.evoT > 0.65) { g.globalAlpha = f.flash > 0 ? Math.min(0.8, f.flash / 0.1) : ((f.evoT - 0.65) / 0.25) * 0.6; drawSpr(ART.flashes[lv], 0, 0, 1.12); g.globalAlpha = 1; }
      g.restore();
      g.save(); g.rotate(wa); drawSpr(w, r * 0.7, 0); if (f.flash > 0) { g.globalAlpha = 0.5; g.globalCompositeOperation = 'lighter'; drawSpr(w, r * 0.7, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; } g.restore();
      g.restore();
      if (f.shield > 0) {
        g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.25 + Math.sin(clock * 10) * 0.1;
        g.drawImage(glow('#7dd3fc'), f.x - r * 1.9, f.y - r * 1.9, r * 3.8, r * 3.8);
        g.globalAlpha = 0.7; g.strokeStyle = '#a5e4ff'; g.lineWidth = 2.5; g.beginPath(); g.arc(f.x, f.y, r * 1.35, 0, TAU); g.stroke();
        g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      }
    }
    function drawDeath(f) {
      const k = f.deathT / 0.45, r = L.radiusFor(f.lv);
      g.globalAlpha = k * 0.6; g.save(); g.translate(f.x, f.y); g.rotate(f.facing); g.scale(1 + (1 - k) * 0.25, 1 + (1 - k) * 0.25);
      drawSpr(ART.flashes[f.lv], 0, 0, 1.12); g.restore(); g.globalAlpha = 1;
      g.globalCompositeOperation = 'lighter'; g.globalAlpha = k * 0.6; g.drawImage(glow(L.LEVELS[f.lv].color), f.x - r * 1.5, f.y - r * 1.5, r * 3, r * 3); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }
    const tagCache = new Map();
    function nameTag(f) {
      const key = `${f.name}|${f.lv}|${f.isPlayer}`;
      let c = tagCache.get(key);
      if (!c) {
        const s = 2, font = `800 ${12 * s}px system-ui, sans-serif`;
        c = A.canvas(10, 10); let t = c.getContext('2d'); t.font = font;
        const tw = t.measureText(f.name).width, w = tw + 30 * s, h = 22 * s;
        c.width = w; c.height = h; t = c.getContext('2d');
        const col = L.LEVELS[f.lv].color;
        t.fillStyle = A.rgba(f.isPlayer ? '#3a2a00' : '#000000', 0.45); t.beginPath(); t.roundRect(8 * s, 3 * s, w - 9 * s, h - 6 * s, 7 * s); t.fill();
        const gr = t.createRadialGradient(9 * s, 9 * s, 0, 11 * s, 11 * s, 10 * s); gr.addColorStop(0, A.lt(col, 0.5)); gr.addColorStop(1, A.dk(col, 0.35));
        t.fillStyle = gr; t.strokeStyle = '#130d17'; t.lineWidth = 2 * s; t.beginPath(); t.arc(11 * s, 11 * s, 9.5 * s, 0, TAU); t.fill(); t.stroke();
        t.font = `900 ${11 * s}px system-ui, sans-serif`; t.textAlign = 'center'; t.textBaseline = 'middle'; t.fillStyle = '#130d17'; t.fillText(String(f.lv + 1), 11 * s, 11.5 * s);
        t.font = font; t.textAlign = 'left'; t.lineWidth = 3 * s; t.strokeStyle = '#000000b0'; t.strokeText(f.name, 24 * s, 11.5 * s);
        t.fillStyle = f.isPlayer ? '#ffe066' : '#ffffff'; t.fillText(f.name, 24 * s, 11.5 * s);
        if (tagCache.size > 400) tagCache.clear();
        tagCache.set(key, c);
      }
      return c;
    }
    let vignette = null, hurtVig = null, warmed = false;
    function makeVignettes() {
      vignette = A.canvas(W, H); let v = vignette.getContext('2d'), gr = v.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.58);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.6)'); v.fillStyle = gr; v.fillRect(0, 0, W, H);
      hurtVig = A.canvas(W, H); v = hurtVig.getContext('2d'); gr = v.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.hypot(W, H) * 0.55);
      gr.addColorStop(0, 'rgba(255,0,40,0)'); gr.addColorStop(1, 'rgba(255,20,50,0.55)'); v.fillStyle = gr; v.fillRect(0, 0, W, H);
    }
    const embers = Array.from({ length: 36 }, () => ({ x: Math.random(), y: Math.random(), vy: 0.02 + Math.random() * 0.04, vx: (Math.random() - 0.5) * 0.02, s: 2 + Math.random() * 4, ph: Math.random() * 7, c: Math.random() < 0.7 ? '#ffb45a' : '#8fd8ff' }));

    function render() {
      W = view.w; H = view.h;
      if (view.dpr > 2) { view.dpr = 2; view.canvas.width = Math.round(W * 2); view.canvas.height = Math.round(H * 2); } // phone perf: cap DPR at 2
      if (!vignette || vignette.width !== Math.ceil(W) || vignette.height !== Math.ceil(H)) makeVignettes();
      g.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
      const inRun = player && state !== 'hub';
      const fl = inRun ? player : null;
      const dtR = 1 / 60;
      // camera: smooth follow with velocity lookahead, zoom out as you grow
      const tx = fl ? fl.x + fl.vx * 0.32 : Math.cos(clock * 0.06) * 260, ty = fl ? fl.y + fl.vy * 0.32 : Math.sin(clock * 0.06) * 200;
      const kf = 1 - Math.exp(-dtR * 5.5);
      cam.x += (tx - cam.x) * kf; cam.y += (ty - cam.y) * kf;
      const zt = Math.max(0.35, H / 430) / (1 + (fl ? fl.lv : 2) * 0.05) * (fl?.sprint ? 0.95 : 1);
      cam.z += (zt - cam.z) * (1 - Math.exp(-dtR * 3));
      const z = cam.z * (1 + cam.punch * 0.07);
      const tr = cam.trauma * cam.trauma, sx = (Math.sin(clock * 47) + Math.sin(clock * 31) * 0.5) * tr * 14 + cam.kx, sy = (Math.cos(clock * 43) + Math.sin(clock * 37) * 0.5) * tr * 14 + cam.ky;
      vx0 = cam.x - W / 2 / z; vx1 = cam.x + W / 2 / z; vy0 = cam.y - H / 2 / z; vy1 = cam.y + H / 2 / z;
      const R = T.mapRadius;

      if (!warmed) { // upload every big sprite to the GPU once, behind the hub, so the first evolve does not hitch
        warmed = true;
        for (const set of [ART.bodies, ART.flashes, ART.weapons, ART.gloves]) for (const s of set) g.drawImage(s.c, 0, 0, 2, 2);
      }
      // abyss outside the arena
      g.fillStyle = '#05060a'; g.fillRect(0, 0, W, H);
      g.save();
      g.translate(W / 2 + sx, H / 2 + sy); g.scale(z, z); g.translate(-cam.x, -cam.y);
      // floor
      g.fillStyle = floorPat; g.beginPath(); g.arc(0, 0, R, 0, TAU); g.fill();
      if (vis(0, 0, 340)) drawSpr(PLAZA, 0, 0, 1, PLAZA.s);
      for (const d of decals) if (vis(d.x, d.y, 90)) { g.save(); g.translate(d.x, d.y); g.rotate(d.rot); drawSpr(d.spr, 0, 0, d.s, d.spr.s); g.restore(); }
      g.drawImage(lightmap, -LM_SPAN / 2, -LM_SPAN / 2, LM_SPAN, LM_SPAN);
      // arena wall
      g.beginPath(); g.arc(0, 0, R + 70, 0, TAU); g.arc(0, 0, R, 0, TAU, true);
      const wg = g.createRadialGradient(0, 0, R, 0, 0, R + 70); wg.addColorStop(0, '#4a4f5e'); wg.addColorStop(0.25, '#353946'); wg.addColorStop(1, '#101218');
      g.fillStyle = wg; g.fill();
      g.strokeStyle = '#0a0b10'; g.lineWidth = 3; g.beginPath();
      for (let i = 0; i < 150; i++) { const a = (i / 150) * TAU, c = Math.cos(a), s = Math.sin(a); if (!vis(c * R, s * R, 120)) continue; g.moveTo(c * R, s * R); g.lineTo(c * (R + 60), s * (R + 60)); }
      g.stroke();
      g.strokeStyle = 'rgba(160,170,190,0.5)'; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, R + 1, 0, TAU); g.stroke();
      // props with baked drop shadows
      for (const rk of rocks) if (vis(rk.x, rk.y, rk.r * 2)) drawSpr(rk.spr, rk.x, rk.y, 1, rk.spr.s);
      for (const b of breakables) if (b.alive && vis(b.x, b.y, 50)) {
        g.save(); g.translate(b.x, b.y); g.rotate(b.rot + Math.sin(b.wob * 20) * b.wob * 0.15); const s = (1 + b.wob * 0.12) * (0.6 + 0.4 * ease3(b.spawnT)); g.globalAlpha = b.spawnT;
        const sp = BRK[b.type][b.hp < T.breakableHp ? 1 : 0]; drawSpr(sp, 0, 0, s, sp.s); g.restore(); g.globalAlpha = 1;
      }
      // orbs: glossy gems with glow, bobbing; pulled ones stretch toward you
      for (const o of orbs) if (o.alive && vis(o.x, o.y, 30)) {
        const sp = ORB_SPR[o.k][o.k ? 0 : o.hue], pop = o.age < 0.25 ? ease3(o.age / 0.25) * 1.2 : 1, s = pop * (1 + Math.sin(clock * 4 + o.ph) * 0.08);
        drawSpr(sp, o.x, o.y + Math.sin(clock * 3 + o.ph) * 1.5, s * 1.3, sp.s);
      }
      // brazier flames and crystal pulses (additive light)
      g.globalCompositeOperation = 'lighter';
      for (const rk of rocks) {
        if (!vis(rk.x, rk.y, 200)) continue;
        if (rk.type === 'brazier') {
          const fl2 = 0.85 + Math.sin(clock * 13 + rk.ph) * 0.08 + Math.sin(clock * 29 + rk.ph * 2) * 0.06;
          g.globalAlpha = 0.28 * fl2; g.drawImage(glow('#ff8a3a'), rk.x - 170, rk.y - 170, 340, 340);
          for (let i = 0; i < 4; i++) { const a = clock * (5 + i) + rk.ph + i * 1.7, s = (22 - i * 4) * fl2; g.globalAlpha = 0.9; g.drawImage(glow(i < 2 ? '#ff7a2a' : '#ffe08a'), rk.x + Math.cos(a) * 4 - s, rk.y + Math.sin(a) * 4 - s - i * 3, s * 2, s * 2); }
          if (Math.random() < 0.08) emit({ t: 'glow', x: rk.x + (Math.random() - 0.5) * 16, y: rk.y, vx: (Math.random() - 0.5) * 30, vy: -60 - Math.random() * 60, life: 1, size: 5, col: '#ffb45a', drag: 0.5 });
        } else if (rk.type === 'crystal') {
          g.globalAlpha = 0.25 + Math.sin(clock * 2 + rk.ph) * 0.12; g.drawImage(glow(rk.tint), rk.x - rk.r * 2.4, rk.y - rk.r * 2.4, rk.r * 4.8, rk.r * 4.8);
        }
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      // fighters: smaller forms first so the big ones tower over them
      const order = fighters.filter((f) => !f.dead).sort((a, b) => a.lv - b.lv || a.isPlayer - b.isPlayer);
      for (const f of fighters) if (f.dead && f.deathT > 0 && vis(f.x, f.y, 150)) drawDeath(f);
      for (const f of order) if (vis(f.x, f.y, L.reachFor(f.lv) + 60)) drawFighter(f);
      // level-up light pillars
      g.globalCompositeOperation = 'lighter';
      for (const f of order) if (f.evoT > 0 && vis(f.x, f.y, 200)) {
        const r = L.radiusFor(f.lv), k = f.evoT / 0.9, gr = g.createLinearGradient(0, f.y - 400, 0, f.y);
        gr.addColorStop(0, A.rgba(L.LEVELS[f.lv].color, 0)); gr.addColorStop(1, A.rgba(L.LEVELS[f.lv].color, 0.35 * k));
        g.fillStyle = gr; g.fillRect(f.x - r * 0.9 * k, f.y - 400, r * 1.8 * k, 400);
      }
      // particles
      for (const p of parts) {
        const k = p.life / p.max;
        if (p.t === 'glow') { const s = p.size * (0.4 + 0.6 * k); g.globalAlpha = Math.min(1, k * 1.6); g.drawImage(glow(p.col), p.x - s, p.y - s, s * 2, s * 2); }
        else if (p.t === 'spark') { g.globalAlpha = k; g.strokeStyle = p.col; g.lineWidth = p.size; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04); g.stroke(); }
        else if (p.t === 'ring') { g.globalAlpha = k; g.strokeStyle = p.col; g.lineWidth = p.w * k + 1; g.beginPath(); g.arc(p.x, p.y, p.size + (p.grow - p.size) * ease3(1 - k), 0, TAU); g.stroke(); }
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      for (const p of parts) {
        const k = p.life / p.max;
        if (p.t === 'chunk') { g.globalAlpha = Math.min(1, k * 3); g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillStyle = p.col; g.strokeStyle = '#130d17'; g.lineWidth = 1.5; g.beginPath(); g.rect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66); g.fill(); g.stroke(); g.restore(); }
        else if (p.t === 'dust') { const s = p.size + p.grow * (1 - k); g.globalAlpha = k * 0.35; g.drawImage(glow(p.col), p.x - s, p.y - s, s * 2, s * 2); }
      }
      g.globalAlpha = 1;
      g.restore();
      const toScreen = (x, y) => [(x - cam.x) * z + W / 2 + sx, (y - cam.y) * z + H / 2 + sy];
      // screen-space: floating texts, name tags, emotes
      g.textAlign = 'center'; g.textBaseline = 'middle';
      for (const p of parts) if (p.t === 'text') {
        const [px, py] = toScreen(p.x, p.y), k = p.life / p.max, pop = k > 0.8 ? 1 + (k - 0.8) * 3 : 1;
        g.globalAlpha = Math.min(1, k * 2.5); g.font = `italic 900 ${p.size * pop}px system-ui, sans-serif`; g.lineWidth = 5; g.strokeStyle = '#130d17'; g.strokeText(p.str, px, py); g.fillStyle = p.col; g.fillText(p.str, px, py);
      }
      g.globalAlpha = 1;
      for (const f of order) {
        if (!vis(f.x, f.y, 80) || (f.isPlayer && (f.evoT > 0 || callouts.length))) continue; // keep payoff moments uncluttered
        const r = L.radiusFor(f.lv), [px, py] = toScreen(f.x, f.y - r * 1.3), tag = nameTag(f), tw = tag.width / 2, th = tag.height / 2;
        g.drawImage(tag, px - tw / 2, py - th - 6, tw, th);
        const mh = L.hpFor(f.lv);
        if (f.hp < mh) { g.fillStyle = '#000000a0'; g.beginPath(); g.roundRect(px - 24, py - 4, 48, 6, 3); g.fill(); g.fillStyle = f.isPlayer ? '#5be37a' : f.hp / mh < 0.35 ? '#ff5d5d' : '#ffd24a'; g.beginPath(); g.roundRect(px - 23, py - 3, 46 * Math.max(0, f.hp / mh), 4, 2); g.fill(); }
        if (f.emoteT > 0) {
          const ex = px + tw / 2 + 8, ey = py - th - 2 - Math.max(0, f.emoteT - 0.7) * 30, a = Math.min(1, f.emoteT * 3);
          g.globalAlpha = a;
          if (f.emote === '!') { g.fillStyle = '#ff3b4f'; g.strokeStyle = '#130d17'; g.lineWidth = 2; g.beginPath(); g.arc(ex, ey, 8, 0, TAU); g.fill(); g.stroke(); g.fillStyle = '#fff'; g.font = '900 12px system-ui'; g.fillText('!', ex, ey + 1); }
          else { g.fillStyle = '#7fd4ff'; g.strokeStyle = '#0c2030'; g.lineWidth = 1.5; for (const [dx, dy] of [[0, 0], [8, 5]]) { g.beginPath(); g.moveTo(ex + dx, ey + dy - 6); g.quadraticCurveTo(ex + dx + 5, ey + dy + 1, ex + dx, ey + dy + 3); g.quadraticCurveTo(ex + dx - 5, ey + dy + 1, ex + dx, ey + dy - 6); g.fill(); g.stroke(); } }
          g.globalAlpha = 1;
        }
      }
      // ambient embers
      g.globalCompositeOperation = 'lighter';
      for (const e of embers) {
        e.y -= e.vy * dtR; e.x += (e.vx + Math.sin(clock + e.ph) * 0.01) * dtR; if (e.y < -0.05) { e.y = 1.05; e.x = Math.random(); }
        g.globalAlpha = 0.35 + Math.sin(clock * 3 + e.ph) * 0.25; g.drawImage(glow(e.c), e.x * W - e.s * 2, e.y * H - e.s * 2, e.s * 4, e.s * 4);
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      g.drawImage(vignette, 0, 0, W, H);
      if (hurtT > 0) { g.globalAlpha = hurtT * 2; g.drawImage(hurtVig, 0, 0, W, H); g.globalAlpha = 1; }
      if (inRun) { drawIndicators(toScreen, z); drawMinimap(); drawXpBar(); }
      drawCallouts();
      updateHud();
    }
    function drawIndicators(toScreen) {
      for (const f of fighters) {
        if (f.dead || f.isPlayer || vis(f.x, f.y, 0)) continue;
        const d = Math.hypot(f.x - player.x, f.y - player.y);
        if (d > 1100) continue;
        const a = Math.atan2(f.y - player.y, f.x - player.x), m = 26, [px, py] = toScreen(f.x, f.y);
        const ex = clamp(px, m, W - m), ey = clamp(py, m + 4, H - m);
        const threat = f.lv >= player.lv + 2, prey = f.lv < player.lv;
        g.save(); g.translate(ex, ey); g.rotate(a); g.globalAlpha = 0.9 - d / 1600;
        g.fillStyle = threat ? '#ff4d5e' : prey ? '#7cf29a' : '#ffffff'; g.strokeStyle = '#130d17'; g.lineWidth = 2;
        const s = 7 + f.lv * 0.6; g.beginPath(); g.moveTo(s, 0); g.lineTo(-s * 0.7, -s * 0.8); g.lineTo(-s * 0.3, 0); g.lineTo(-s * 0.7, s * 0.8); g.closePath(); g.fill(); g.stroke();
        g.restore(); g.globalAlpha = 1;
      }
    }
    let miniBase = null;
    function drawMinimap() {
      const R = 46, cx = 14 + R + 4, cy = 64 + R;
      if (!miniBase) {
        miniBase = A.canvas(R * 4 + 8, R * 4 + 8); const m = miniBase.getContext('2d'); m.scale(2, 2); m.translate(R + 2, R + 2);
        const gr = m.createRadialGradient(0, 0, 0, 0, 0, R); gr.addColorStop(0, '#2a3244'); gr.addColorStop(1, '#10131b');
        m.fillStyle = gr; m.beginPath(); m.arc(0, 0, R, 0, TAU); m.fill();
        m.strokeStyle = '#ffffff14'; m.lineWidth = 1; for (const rr of [R * 0.33, R * 0.66]) { m.beginPath(); m.arc(0, 0, rr, 0, TAU); m.stroke(); }
        for (const rk of rocks) { m.fillStyle = rk.type === 'brazier' ? '#ff9a3a' : rk.type === 'crystal' ? rk.tint : '#6b7180'; m.beginPath(); m.arc((rk.x / T.mapRadius) * R, (rk.y / T.mapRadius) * R, rk.type === 'brazier' ? 1.3 : Math.max(1.5, (rk.r / T.mapRadius) * R), 0, TAU); m.fill(); }
        m.strokeStyle = '#c9d3e0aa'; m.lineWidth = 2.5; m.beginPath(); m.arc(0, 0, R, 0, TAU); m.stroke();
        m.strokeStyle = '#130d17'; m.lineWidth = 1; m.beginPath(); m.arc(0, 0, R + 1.5, 0, TAU); m.stroke();
      }
      g.drawImage(miniBase, cx - R - 2, cy - R - 2, R * 2 + 4, R * 2 + 4);
      const top = fighters.reduce((b, f) => (!f.dead && (!b || f.xp > b.xp) ? f : b), null);
      const mp = (x, y) => [cx + (x / T.mapRadius) * R, cy + (y / T.mapRadius) * R];
      g.strokeStyle = '#ffffff55'; g.lineWidth = 1;
      const [ax, ay] = mp(vx0, vy0), [bx, by] = mp(vx1, vy1); g.strokeRect(ax, ay, bx - ax, by - ay);
      for (const f of fighters) {
        if (f.dead || f.isPlayer) continue;
        const [x, y] = mp(f.x, f.y);
        g.fillStyle = L.LEVELS[f.lv].color; g.beginPath(); g.arc(x, y, 1.8 + f.lv * 0.18, 0, TAU); g.fill();
        if (f === top) { g.fillStyle = '#ffd75e'; g.beginPath(); g.moveTo(x - 4, y - 4); g.lineTo(x - 4, y - 9); g.lineTo(x - 2, y - 6.5); g.lineTo(x, y - 10); g.lineTo(x + 2, y - 6.5); g.lineTo(x + 4, y - 9); g.lineTo(x + 4, y - 4); g.fill(); }
      }
      const [px, py] = mp(player.x, player.y);
      g.save(); g.translate(px, py); g.rotate(player.facing); g.fillStyle = '#ffe066'; g.strokeStyle = '#130d17'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(6, 0); g.lineTo(-4, -4.5); g.lineTo(-2, 0); g.lineTo(-4, 4.5); g.closePath(); g.fill(); g.stroke(); g.restore();
    }
    // Weapon-shaped XP bar: pommel shows the level, the blade fills toward the next form.
    function drawXpBar() {
      const lv = player.lv, next = L.LEVELS[lv + 1], col = L.LEVELS[lv].color, ncol = next ? next.color : col;
      const frac = next ? clamp((player.xp - L.LEVELS[lv].xp) / (next.xp - L.LEVELS[lv].xp), 0, 1) : 1;
      const bw = Math.min(360, W * 0.42), x0 = W / 2 - bw / 2, y = H - 22, bx0 = x0 + 46, bx1 = x0 + bw, hh = 8;
      g.lineJoin = 'round';
      // blade
      const blade = () => { g.beginPath(); g.moveTo(bx0, y - hh); g.lineTo(bx1 - 18, y - hh); g.lineTo(bx1, y); g.lineTo(bx1 - 18, y + hh); g.lineTo(bx0, y + hh); g.closePath(); };
      blade(); g.strokeStyle = '#130d17'; g.lineWidth = 5; g.stroke();
      g.fillStyle = '#1b2030e6'; g.fill();
      g.save(); blade(); g.clip();
      const fx1 = bx0 + (bx1 - bx0) * frac, fg = g.createLinearGradient(0, y - hh, 0, y + hh);
      fg.addColorStop(0, A.lt(ncol, 0.55)); fg.addColorStop(0.45, ncol); fg.addColorStop(1, A.dk(ncol, 0.45));
      g.fillStyle = fg; g.fillRect(bx0, y - hh, fx1 - bx0, hh * 2);
      const sh = bx0 + ((clock * 160) % (bx1 - bx0 + 80)) - 40;
      if (sh < fx1) { const sgr = g.createLinearGradient(sh - 30, 0, sh + 30, 0); sgr.addColorStop(0, 'rgba(255,255,255,0)'); sgr.addColorStop(0.5, 'rgba(255,255,255,0.55)'); sgr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = sgr; g.fillRect(Math.max(bx0, sh - 30), y - hh, Math.min(60, fx1 - sh + 30), hh * 2); }
      g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(bx0, y - hh + 2, bx1 - bx0, 1.5);
      g.restore();
      // grip, guard, pommel
      g.fillStyle = '#5a3420'; g.strokeStyle = '#130d17'; g.lineWidth = 2.5; g.beginPath(); g.roundRect(x0 + 14, y - 5, 30, 10, 4); g.fill(); g.stroke();
      g.strokeStyle = '#2a160c'; g.lineWidth = 2; g.beginPath(); for (let i = 0; i < 4; i++) { g.moveTo(x0 + 20 + i * 6, y - 5); g.lineTo(x0 + 23 + i * 6, y + 5); } g.stroke();
      const gold = g.createLinearGradient(0, y - 18, 0, y + 18); gold.addColorStop(0, '#fff0a8'); gold.addColorStop(0.5, '#e9b949'); gold.addColorStop(1, '#8a5a12');
      g.fillStyle = gold; g.strokeStyle = '#130d17'; g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(bx0 - 6, y - 17); g.quadraticCurveTo(bx0 + 2, y - 8, bx0 + 2, y); g.quadraticCurveTo(bx0 + 2, y + 8, bx0 - 6, y + 17); g.lineTo(bx0 - 12, y + 14); g.quadraticCurveTo(bx0 - 6, y, bx0 - 12, y - 14); g.closePath(); g.fill(); g.stroke();
      const pg = g.createRadialGradient(x0 + 8, y - 6, 2, x0 + 12, y, 17); pg.addColorStop(0, A.lt(col, 0.6)); pg.addColorStop(0.6, col); pg.addColorStop(1, A.dk(col, 0.45));
      g.fillStyle = pg; g.beginPath(); g.arc(x0 + 12, y, 16, 0, TAU); g.fill(); g.lineWidth = 3; g.stroke();
      g.strokeStyle = '#e9b949'; g.lineWidth = 2; g.beginPath(); g.arc(x0 + 12, y, 13, 0, TAU); g.stroke();
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '900 17px system-ui, sans-serif'; g.lineWidth = 4; g.strokeStyle = '#130d17'; g.strokeText(String(lv + 1), x0 + 12, y + 1); g.fillStyle = '#fff'; g.fillText(String(lv + 1), x0 + 12, y + 1);
      // labels
      g.font = 'italic 900 15px system-ui, sans-serif'; g.textAlign = 'left'; g.lineWidth = 4;
      const nm = L.LEVELS[lv].name.toUpperCase(), nw = g.measureText(nm).width, pk = xpPop > 0 ? 1 + Math.sin(Math.min(1, (0.7 - xpPop) / 0.25) * Math.PI) * 0.45 : 1;
      g.save(); g.translate(bx0 + 2, y - 20); g.scale(pk, pk);
      g.strokeText(nm, 0, 0); g.fillStyle = A.lt(col, 0.3); g.fillText(nm, 0, 0); g.restore();
      g.font = '800 12px system-ui, sans-serif'; g.strokeText(`${Math.floor(player.xp)} XP  ⚔ ${kills}`, bx0 + nw + 10, y - 19); g.fillStyle = '#e8ecf6'; g.fillText(`${Math.floor(player.xp)} XP  ⚔ ${kills}`, bx0 + nw + 10, y - 19);
      if (next) { g.textAlign = 'right'; g.font = '800 11px system-ui, sans-serif'; g.strokeText(`next: ${next.name}`, bx1, y - 19); g.fillStyle = '#9fb0cc'; g.fillText(`next: ${next.name}`, bx1, y - 19); }
    }
    function drawCallouts() {
      const c = callouts[0];
      if (!c) return;
      const t = c.t, a = Math.min(1, (c.dur - t) / 0.3), pop = t < 0.18 ? 0.6 + 0.55 * Math.sin((t / 0.18) * Math.PI * 0.75) : 1;
      g.save(); g.translate(W / 2, H * 0.16); g.scale(pop, pop); g.globalAlpha = Math.max(0, a);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      const size = Math.min(40, W * 0.05) | 0;
      g.font = `italic 900 ${size}px system-ui, sans-serif`;
      // dark backing plate keeps the callout legible over bright light pools
      const tw = g.measureText(c.text).width, ph = size * 1.2 + (c.sub ? 20 : 0);
      g.fillStyle = 'rgba(10,8,18,0.62)'; g.strokeStyle = A.rgba(c.col, 0.55); g.lineWidth = 1.5;
      g.beginPath(); g.roundRect(-tw / 2 - 20, -size * 0.62, tw + 40, ph, 14); g.fill(); g.stroke();
      g.lineJoin = 'round'; g.lineWidth = 11; g.strokeStyle = '#130d17'; g.strokeText(c.text, 0, 0);
      const gr = g.createLinearGradient(0, -size / 2, 0, size / 2); gr.addColorStop(0, A.lt(c.col, 0.6)); gr.addColorStop(0.45, c.col); gr.addColorStop(1, A.dk(c.col, 0.3));
      g.fillStyle = gr; g.fillText(c.text, 0, 0);
      if (c.sub) { g.font = '800 13px system-ui, sans-serif'; g.lineWidth = 4; g.strokeText(c.sub, 0, size * 0.72); g.fillStyle = '#e8ecf6'; g.fillText(c.sub, 0, size * 0.72); }
      g.restore();
    }
    let hudT = 0;
    function updateHud() {
      if (state !== 'play' && state !== 'dying') return;
      if (player && !player.dead) { const cd = clamp(player.cool / T.swingCooldown, 0, 1); atk.el.style.boxShadow = cd > 0 ? `inset 0 0 0 ${4}px #0006, 0 0 0 ${cd * 6}px #ff4d6d55` : ''; }
      if ((hudT = (hudT + 1) % 6) !== 0) return; // DOM update ~10 Hz is plenty
      const top = fighters.filter((f) => !f.dead || f.isPlayer).sort((a, b) => b.xp - a.xp);
      const rank = top.indexOf(player) + 1;
      if (rank === 1 && lastRank > 1 && runTime > 3 && state === 'play') callout('TOP 1!', 'You lead the arena', '#ffd75e', 1.6, 0);
      lastRank = rank;
      const row = (f, i) => `<div class="ev-row ${f.isPlayer ? 'me' : ''}"><span class="r">${i + 1}</span><span class="ev-pip" style="background:radial-gradient(circle at 35% 35%,${A.lt(L.LEVELS[f.lv].color, 0.5)},${L.LEVELS[f.lv].color} 60%,${A.dk(L.LEVELS[f.lv].color, 0.4)})"></span><span class="n">${esc(f.name)}</span><span class="x">${Math.floor(f.xp)}</span></div>`;
      lbEl.innerHTML = `<h4><svg width="13" height="10" viewBox="0 0 13 10"><path d="M1 9V2l3 3 2.5-4L9 5l3-3v7z" fill="#ffd75e" stroke="#130d17"/></svg>LEADERBOARD</h4>${top.slice(0, 5).map(row).join('')}${rank > 5 ? row(player, rank - 1) : ''}`;
      feedEl.innerHTML = feed.map((f) => `<div style="opacity:${Math.min(1, f.t)}"><b style="color:${f.kc}">${esc(f.k)}</b><svg width="14" height="14" viewBox="0 0 24 24"><path d="M4 20L18 6M15 3h6v6M6 15l3 3" stroke="#e8ecf6" stroke-width="2.5" fill="none" stroke-linecap="round"/></svg><span style="color:${f.vc}">${esc(f.v)}</span></div>`).join('');
    }

    // hub backdrop: a parade of forms wandering around the plaza
    fighters = Array.from({ length: 12 }, (_, i) => { const f = newFighter(false, L.LEVELS[i].xp); const a = (i / 12) * TAU; f.x = Math.cos(a) * 420; f.y = Math.sin(a) * 300; return f; });
    const idle = (dt) => {
      for (const f of fighters) {
        f.think -= dt;
        if (f.think <= 0) { f.think = 1 + Math.random(); f.goal = { tx: f.x + (Math.random() - 0.5) * 300, ty: f.y + (Math.random() - 0.5) * 300 }; if (Math.hypot(f.goal.tx, f.goal.ty) > 600) { f.goal.tx *= 0.5; f.goal.ty *= 0.5; } if (Math.random() < 0.3) swing(f); }
        const dx = f.goal.tx - f.x, dy = f.goal.ty - f.y, d = Math.hypot(dx, dy) || 1, sp = d > 10 ? 60 : 0;
        f.vx = (dx / d) * sp; f.vy = (dy / d) * sp; f.x += f.vx * dt; f.y += f.vy * dt;
        if (sp) f.facing += angleDiff(f.facing, Math.atan2(dy, dx)) * Math.min(1, dt * 6);
        f.bob += dt * 3; f.step += dt * sp / (L.radiusFor(f.lv) * 1.6); f.cool -= dt;
        f.sqv += (-f.sq * 320 - f.sqv * 13) * dt; f.sq += f.sqv * dt;
        if (f.swingT > 0) { f.swingT -= dt; f.rec = 1; if (1 - f.swingT / f.swingDur > 0.2) f.trail = 1; } else { f.rec = Math.max(0, f.rec - dt * 3.2); f.trail = Math.max(0, f.trail - dt * 5); }
      }
    };
    hub();
    const loop = startLoop({ fixedUpdate: (dt) => { if (state === 'hub') idle(dt); fixedUpdate(dt); }, render });

    return {
      pause: () => loop.pause(),
      resume: () => loop.resume(),
      destroy() { loop.stop(); closePanel(); joy.destroy(); atk.destroy(); spr.destroy(); hud.destroy(); view.destroy(); styleEl.remove(); },
      test: {
        start: startRun,
        end: () => { if (state === 'play') { killedBy = ''; gameOver(); } },
        get state() { return state; },
        get player() { return player; },
        get fighters() { return fighters; },
      },
    };
  },
};
