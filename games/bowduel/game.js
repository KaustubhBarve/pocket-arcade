// Bow Duel: illustrated archery duel with verlet ragdolls. vs Computer (endless waves) or 2 players on one phone.
// Canvas 2D: painted parallax backdrops are pre-rendered per wave; characters, cloth, arrows and fx are drawn live.
import { createCanvas } from '../../lib/canvas.js';
import { startLoop } from '../../lib/loop.js';
import { mulberry32 } from '../../lib/rng.js';
import { createHud, panel, wire, toast, hint, difficultyHtml, upgradeRow } from '../../lib/hud.js';
import * as L from './logic.js';
import * as A from './art.js';
import { createFx, soft } from './fx.js';

const T = L.TUNING;
const WH = 600, GROUND = 520, DPR_CAP = 2, SLOW = 0.3;
const PLAYER_LOOK = { color: '#2f5d8c', pants: '#2a2f3a', skin: '#f0c39a', hat: 'band', scarf: '#3aa0ff', armor: 0 };
const P2_LOOK = { color: '#8c2f3a', pants: '#2e2626', skin: '#d9a074', hat: 'band', scarf: '#ff5a64', armor: 0 };
const CSS = `
[data-bd] .gpanel-wrap[data-q=hub]{background:linear-gradient(90deg,#05070ee6 0%,#05070e9c 42%,#05070e00 68%)}
[data-bd] .gpanel.wide{width:min(560px,100%);padding:12px 16px}
[data-bd] .gpanel h2{font-size:30px;margin-bottom:0}
[data-bd] .gpanel h3{margin:8px 0 5px}
[data-bd] .gpanel .stat{padding:2px 0}
[data-bd] .bd-pick{grid-template-columns:repeat(4,1fr)}
[data-bd] .gpanel .uprow{padding:1px 0}
[data-bd] .bd-pick button{min-height:50px;padding:4px}
[data-bd] .bd-pick img{display:block;width:54px;height:12px;margin:0 auto 2px}
[data-bd] .gpanel-btns{position:sticky;bottom:-16px;margin:8px -16px -16px;padding:8px 16px 12px;background:linear-gradient(#0e112000,#0e1120f0 35%)}`;

export default {
  id: 'bowduel',
  async mount(container, ctx) {
    const view = createCanvas(container);
    const g = view.ctx;
    const fx = createFx();
    container.dataset.bd = '';
    const style = document.createElement('style'); style.textContent = CSS; container.appendChild(style);
    const prog = Object.assign({ coins: 0, up: {}, arrows: ['wood'], arrow: 'wood', bestWave: 0 }, ctx.progress);
    let difficulty = ctx.difficulty;
    const save = () => ctx.onProgress(prog);
    save();
    const icons = Object.fromEntries(T.arrows.map((a) => [a.id, A.arrowIcon(a)]));

    // ---------- State ----------
    let state = 'hub'; // hub | play | between | over
    let mode = 'cpu';
    let wave = 1, kills = 0, heads = 0, earned = 0, score = 0, roundWins = [0, 0], combo = 0, comboT = 0;
    let archers = [], arrows = [], towers = [], props = [], time = 0, pal = A.TOD[0], wind = 0;
    let hitStop = 0, slowT = 0, killCam = null, shake = 0, kick = 0;
    let cur = null, gfx = null;
    const cam = { x: 0, y: 0, z: 1 };
    let baseC = { x: 0, y: 0, z: 1 };

    const scale = () => Math.max(view.h, 240) / WH; // floor guards a 0-height container
    function groundAt(x) { // tower top incl. the ledge overhang, with the corner merlons 16 units higher
      for (const t of towers) {
        const x0 = t.x - t.w / 2, x1 = t.x + t.w / 2;
        if (x > x0 - 7 && x < x1 + 7) return x < x0 + 9 || x > x1 - 9 ? t.top - 16 : t.top;
      }
      return GROUND;
    }

    function makeArcher(side, x, top, look, hp, dmg) {
      const facing = side === 0 ? 1 : -1;
      const rag = L.createRagdoll(x, top - 39, facing);
      const p = A.archerPalette(look);
      const n = rag.pts[1];
      const cloth = look.cape || look.scarf ? Array.from({ length: 6 }, (_, i) => ({ x: n.x - facing * 4, y: n.y + i * 6, ox: n.x - facing * 4, oy: n.y + i * 6 })) : null;
      return { side, rag, facing, aim: facing > 0 ? -0.3 : Math.PI + 0.3, draw: 0, hp, maxHp: hp, ghost: hp, dmg, reload: 0, hitFlash: 0, hurt: 0, stun: 0, burn: 0, dead: 0, look, pal: p, cloth, vib: 0, hatOff: false, ptr: null, sx: 0, sy: 0, cx: 0, cy: 0, power: 0, botT: 1.4, stuck: [], arrowType: T.arrows[0], home: x, stag: 0, rec: 1 };
    }

    function setupField() {
      const r = mulberry32(wave * 31 + 7);
      pal = A.TOD[(wave - 1) % A.TOD.length];
      wind = (r() - 0.5) * 1.6;
      const lx = 200, ltop = 360 + r() * 50;
      const dist = mode === 'cpu' ? 560 + r() * 200 : 700;
      const rtop = 320 + r() * 100;
      towers = [{ x: lx, top: ltop, w: 100 }, { x: lx + dist, top: rtop, w: 100 }];
      const ps = L.playerStats(prog.up);
      const prevHp = archers[0] && mode === 'cpu' && state === 'between' ? archers[0].hp : null;
      archers = [mode === 'cpu' ? makeArcher(0, lx, ltop, PLAYER_LOOK, ps.hp, ps.damage) : makeArcher(0, lx, ltop, PLAYER_LOOK, 100, T.baseDamage)];
      if (prevHp != null) archers[0].hp = archers[0].ghost = Math.min(archers[0].maxHp, prevHp + archers[0].maxHp * ps.heal);
      if (mode === 'cpu') {
        archers[0].arrowType = T.arrows.find((x) => x.id === prog.arrow) || T.arrows[0];
        const e = L.enemyForWave(wave);
        archers.push(makeArcher(1, lx + dist, rtop, e, e.hp, e.dmg));
      } else archers.push(makeArcher(1, lx + dist, rtop, P2_LOOK, 100, T.baseDamage));
      arrows = []; props = []; fx.clear();
      for (const c of [...archers.map((a) => a.pal.tunicL), '#ffffff', '#ffd27a', '#ffb347', '#ffd6a0', '#0a0610', '#d8ff8a', '#6b5a52', '#ff8c1a',
        A.mix(pal.dirt[0], '#ffffff', 0.35), A.mix(pal.dirt[0], '#ffffff', 0.4), A.mix(pal.stone, '#ffffff', 0.3)]) soft(c);
      hitStop = 0; slowT = 0; killCam = null;
      gfx = null;
      baseC = baseCam(); Object.assign(cam, state === 'hub' ? hubCam() : baseC);
    }

    // Frame both towers; zoom in as far as the field allows so the archers read big.
    function baseCam() {
      const s = scale(), visW = view.w / s, [Lt, Rt] = towers;
      // fit width (towers +-50, flags +-40, a little air) and height (name tags down to the grass)
      const top = Math.min(Lt.top, Rt.top) - 185, bottom = GROUND + 45;
      const z = Math.max(0.6, Math.min(1.7, visW / (Rt.x - Lt.x + 250), WH / (bottom - top)));
      const vh = WH / z;
      return { x: (Lt.x + Rt.x) / 2, y: Math.min(GROUND + 70 - vh / 2, top + vh / 2), z };
    }
    // Hub: the live scene, zoomed onto the opponent beside the menu.
    function hubCam() {
      const b = baseCam(), z = b.z * 1.55, S = scale() * z, Rt = towers[1];
      const panelR = Math.min(view.w * 0.66, 64 + 560), sx = (panelR + view.w) / 2;
      return { x: Rt.x - (sx - view.w / 2) / S, y: Rt.top - 45, z };
    }

    function ensureGfx() {
      if (view.dpr > DPR_CAP) { view.dpr = DPR_CAP; view.canvas.width = Math.round(view.w * DPR_CAP); view.canvas.height = Math.round(view.h * DPR_CAP); }
      const key = `${view.w}x${view.h}@${view.dpr}`;
      if (gfx && gfx.key === key) return;
      baseC = baseCam();
      if (!gfx && state !== 'hub') Object.assign(cam, baseC);
      const S = scale() * baseC.z, G = (GROUND - baseC.y) * S + view.h / 2;
      const back = A.buildBackdrop(view.w, view.h, view.dpr, pal, wave * 131 + 7, G);
      const sunLeft = pal.sun[0] < 0.5;
      const vw = view.w / S, minTop = Math.min(towers[0].top, towers[1].top);
      const rect = { x: baseC.x - vw / 2 - 160, y: minTop - 40, w: vw + 320 };
      rect.h = GROUND + 150 - rect.y;
      let k = S * view.dpr;
      if (rect.w * rect.h * k * k > 5e6) k = Math.sqrt(5e6 / (rect.w * rect.h));
      const world = A.buildWorld(rect, k, pal, wave * 77 + 3, towers, GROUND, sunLeft);
      const r = mulberry32(wave * 5 + 1);
      const clouds = [0, 1, 2].map((i) => A.cloudSprite(pal, wave * 9 + i, view.dpr));
      const cl = Array.from({ length: 6 }, (_, i) => ({ x: r() * 1.4, y: 0.06 + r() * 0.3, s: 0.45 + r() * 0.6, v: (6 + r() * 10) * (wind >= 0 ? 1 : -1), sp: clouds[i % 3], a: pal.stars ? 0.25 : 0.85 }));
      const blades = [];
      for (let x = -12; x < view.w + 12; x += 5 + r() * 6) {
        const edge = Math.max(0, 1 - Math.min(x, view.w - x) / (view.w * 0.22));
        blades.push({ x, h: (6 + r() * 14) * (1 + edge * 2.6), w: 2 + r() * 2.5, c: r() < 0.5 ? 0 : 1, ph: r() * 6 });
      }
      const motes = Array.from({ length: 28 }, () => ({ x: r() * view.w, y: r() * view.h * 0.85, s: 1 + r() * 2.2, ph: r() * 6, v: 6 + r() * 14 }));
      const birds = pal.birds ? Array.from({ length: 3 }, (_, i) => ({ x: r() * view.w, y: view.h * (0.12 + r() * 0.15), ph: r() * 6, s: 0.7 + i * 0.15 })) : [];
      gfx = {
        key, back, world, rect, sunLeft, clouds: cl, blades, motes, birds, vig: A.vignette(view.w, view.h),
        grass: [A.mix(pal.tree, pal.shade, 0.35), A.mix(pal.ground[1], pal.shade, 0.5)],
        light: { lx: sunLeft ? -0.6 : 0.6, ly: -0.8 },
      };
    }

    // ---------- Hub ----------
    function closePanel() { cur?.remove(); cur = null; }
    const upsHtml = () => Object.entries(T.upgrades).map(([k, u]) => upgradeRow(k, u.name, prog.up[k] || 0, u.max, L.upgradeCost(k, prog.up[k] || 0), prog.coins)).join('');
    function hub() {
      closePanel();
      state = 'hub';
      const arrowsHtml = T.arrows.map((a) => {
        const owned = prog.arrows.includes(a.id);
        return `<button class="${prog.arrow === a.id ? 'on' : ''}" data-act="arrow" data-v="${a.id}" ${!owned && prog.coins < a.cost ? 'disabled' : ''}><img src="${icons[a.id]}" alt="">${a.name}<small>${owned ? (prog.arrow === a.id ? 'equipped' : 'owned') : `● ${a.cost}`}</small></button>`;
      }).join('');
      cur = panel(container, {
        title: 'Bow Duel', q: 'hub', wide: true,
        html: `<div class="cols"><div><div class="stat"><span>Coins <span class="coins">● ${prog.coins}</span></span><span>Best ${ctx.getBest() ?? '-'} · wave ${prog.bestWave}</span></div><h3>Mode</h3><div class="seg"><button class="${mode === 'cpu' ? 'on' : ''}" data-act="mode" data-v="cpu">vs Computer</button><button class="${mode === 'pvp' ? 'on' : ''}" data-act="mode" data-v="pvp">2 Players</button></div>
          <h3>Difficulty</h3>${difficultyHtml(difficulty)}
          </div><div><h3>Upgrades (vs Computer)</h3>${upsHtml()}</div></div>
          <h3>Arrows</h3><div class="pick bd-pick">${arrowsHtml}</div>`,
        buttons: [{ label: 'Play', primary: true, onClick: () => startRun() }],
      });
      wire(cur, {
        mode: (v) => { mode = v; archers = []; setupField(); hub(); },
        diff: (v) => { difficulty = v; ctx.setDifficulty(v); hub(); },
        up: (k) => buyUp(k, hub),
        arrow: (id) => {
          const a = T.arrows.find((x) => x.id === id);
          if (!prog.arrows.includes(id)) { if (prog.coins < a.cost) return; prog.coins -= a.cost; prog.arrows.push(id); }
          prog.arrow = id; save(); if (archers[0]) archers[0].arrowType = a; hub();
        },
      });
    }
    function buyUp(k, back) {
      const lv = prog.up[k] || 0, c = L.upgradeCost(k, lv);
      if (lv >= T.upgrades[k].max || prog.coins < c) return;
      prog.coins -= c; prog.up[k] = lv + 1; save(); back();
    }

    function startRun() {
      closePanel();
      wave = 1; kills = 0; heads = 0; earned = 0; score = 0; roundWins = [0, 0];
      state = 'play';
      archers = [];
      setupField();
      toast(container, mode === 'cpu' ? 'Wave 1: defeat the archer!' : 'First to 3 wins!', 1800, 'gold');
      hint(container, 'PULL BACK & RELEASE', 'drag away from where you want to shoot', 3200);
    }

    function nextWave() {
      closePanel();
      wave++;
      setupField();
      state = 'play';
      toast(container, wave % 5 === 0 ? `BOSS WAVE ${wave}` : `Wave ${wave}: ${archers[1].look.name}`, 1600, wave % 5 === 0 ? 'red' : 'gold');
    }

    function betweenWaves(gain) {
      state = 'between';
      closePanel();
      cur = panel(container, {
        title: `Wave ${wave} cleared!`,
        html: `<div class="stat"><span>Coins earned</span><span class="coins">+${gain}</span></div><div class="stat"><span>Coins</span><span class="coins">● ${prog.coins}</span></div><div class="stat"><span>HP</span><span>${Math.ceil(archers[0].hp)} / ${archers[0].maxHp}</span></div><h3>Upgrades</h3>${upsHtml()}`,
        buttons: [{ label: `Wave ${wave + 1} ▶`, primary: true, onClick: nextWave }],
      });
      wire(cur, { up: (k) => buyUp(k, () => betweenWaves(gain)) });
    }

    function gameOver() {
      state = 'over';
      closePanel();
      const pvp = mode === 'pvp';
      if (!pvp) {
        score = kills * 100 + heads * 50 + (wave - 1) * 40;
        prog.bestWave = Math.max(prog.bestWave, wave);
        save();
      }
      const newBest = !pvp && ctx.onScore(score);
      if (newBest) toast(container, 'NEW BEST', 1600, 'gold');
      cur = panel(container, {
        title: pvp ? `${roundWins[0] > roundWins[1] ? 'Blue' : 'Red'} archer wins!` : 'Defeated',
        q: 'results',
        html: pvp
          ? `<div class="stat"><span>Rounds</span><span>${roundWins[0]} – ${roundWins[1]}</span></div>`
          : `${newBest ? '<div class="stat"><span>🏆</span><span class="coins">NEW BEST</span></div>' : ''}<div class="stat"><span>Score</span><span>${score}</span></div><div class="stat"><span>Wave reached</span><span>${wave}</span></div><div class="stat"><span>Kills / headshots</span><span>${kills} / ${heads}</span></div><div class="stat"><span>Coins earned</span><span class="coins">+${earned}</span></div><div class="stat"><span>Best</span><span>${ctx.getBest() ?? score}</span></div>`,
        buttons: [{ label: 'Play again', primary: true, onClick: startRun }, { label: 'Hub', onClick: hub }],
      });
    }

    // ---------- Input ----------
    const local = (e) => { const r = view.canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    function archerFor(e) {
      if (state !== 'play') return null;
      if (mode === 'cpu') return archers[0];
      return local(e)[0] < view.w / 2 ? archers[0] : archers[1];
    }
    function onDown(e) {
      const a = archerFor(e);
      if (!a || a.ptr !== null || a.hp <= 0) return;
      a.ptr = e.pointerId; [a.sx, a.sy] = local(e); a.cx = a.sx; a.cy = a.sy; a.power = 0;
      view.canvas.setPointerCapture?.(e.pointerId);
    }
    function onMove(e) {
      for (const a of archers) if (a.ptr === e.pointerId) {
        [a.cx, a.cy] = local(e);
        const dx = a.sx - a.cx, dy = a.sy - a.cy, d = Math.hypot(dx, dy);
        if (d > 6) a.aim = Math.atan2(dy, dx);
        a.power = Math.min(1, d / T.maxDrag);
      }
    }
    function onUp(e) {
      for (const a of archers) if (a.ptr === e.pointerId) {
        a.ptr = null;
        if (a.power > 0.12 && a.reload <= 0 && a.hp > 0 && state === 'play') shoot(a, a.aim, T.arrowSpeedMin + (T.arrowSpeedMax - T.arrowSpeedMin) * a.power);
        else if (a.power <= 0.12 && state === 'play') { a.weak = 0.9; a.wx = a.sx; a.wy = a.sy; } // too short: say so
        a.power = 0;
      }
    }
    view.canvas.addEventListener('pointerdown', onDown);
    view.canvas.addEventListener('pointermove', onMove);
    view.canvas.addEventListener('pointerup', onUp);
    view.canvas.addEventListener('pointercancel', onUp);

    function shoot(a, ang, speed) {
      const type = a.arrowType;
      const n = a.side === 0 && mode === 'cpu' ? L.playerStats(prog.up).arrows : 1;
      const hand = a.rag.pts[4];
      for (let i = 0; i < n; i++) {
        const an = ang + (i - (n - 1) / 2) * 0.07;
        arrows.push({ x: hand.x + Math.cos(an) * 14, y: hand.y + Math.sin(an) * 14, vx: Math.cos(an) * speed, vy: Math.sin(an) * speed, owner: a.side, type, stuck: null, life: 1, dmg: a.dmg * type.dmg, carry: null });
      }
      a.reload = a.side === 0 || mode === 'pvp' ? T.reload : 0;
      a.draw = 0; a.vib = 6;
      L.impulse(a.rag, 6, -Math.cos(ang) * 3, -Math.sin(ang) * 3); // string hand snaps back
      L.impulse(a.rag, 0, -Math.cos(ang) * 1.5, 0);
      fx.dust(hand.x, hand.y, 2, '#ffffff', 6, 10, 30);
      if (a.side === 0 || mode === 'pvp') kick = Math.max(kick, 0.015);
    }

    function stickInto(t, ar, h) {
      const [i, j] = L.BONES[h.bone], P = t.rag.pts, Pa = P[i], Pb = P[j];
      const ba = Math.atan2(Pb.y - Pa.y, Pb.x - Pa.x), c = Math.cos(ba), sn = Math.sin(ba);
      const ang = Math.atan2(ar.vy, ar.vx), qx = ar.x + Math.cos(ang) * 2 - Pa.x, qy = ar.y + Math.sin(ang) * 2 - Pa.y;
      if (t.stuck.length >= 14) t.stuck.shift();
      t.stuck.push({ bone: h.bone, u: qx * c + qy * sn, v: -qx * sn + qy * c, ang: ang - ba, type: ar.type, depth: 2 + Math.min(1, Math.hypot(ar.vx, ar.vy) / 1250) * 6, q: 0.4 });
    }

    function hitArcher(t, ar, h) {
      const ang = Math.atan2(ar.vy, ar.vx), head = h.part === 'head';
      ar.life = 0;
      fx.spark(ar.x, ar.y, ang + Math.PI, head ? 16 : 9, head ? 520 : 380, head ? '#ffe7a0' : '#fff2c2', 1.1);
      fx.chips(ar.x, ar.y, head ? 7 : 4, [t.pal.tunic, t.pal.tunicL, t.pal.trim], 220, 2.6, ang, 0.8);
      fx.dust(ar.x, ar.y, 3, t.pal.tunicL, 9, 20, 40);
      if (t.hp <= 0) { // corpse: arrow still sticks, body still reacts
        L.impulse(t.rag, h.idx, ar.vx * 0.01, ar.vy * 0.01);
        stickInto(t, ar, h);
        return;
      }
      const dmg = L.damageFor(h.part, ar.dmg);
      t.hp -= dmg; t.hitFlash = 0.14; t.hurt = 1; t.stun = head ? 0.4 : 0.3; t.rec = 0; // slack only through the out-swing; the return is critically damped
      const lethal = t.hp <= 0, kn = ar.type.knock || 1, dir = Math.sign(ar.vx) || 1;
      const k = kn * 0.012;
      // whole-body stagger: the hit point takes the blow, hips follow (feet slide), the head snaps
      L.impulse(t.rag, h.idx, ar.vx * k, ar.vy * k);
      L.impulse(t.rag, 2, ar.vx * k * (lethal ? 0.8 : 0.6), ar.vy * k * 0.15);
      if (!head) L.impulse(t.rag, 0, ar.vx * k * 0.6, ar.vy * k * 0.6);
      if (!lethal) t.stag = Math.max(-26, Math.min(26, t.stag + dir * kn * (head ? 12 : 8)));
      fx.text(ar.x - dir * 46, ar.y - 6, `-${Math.round(dmg)}`, head ? '#ffd166' : h.part === 'limb' ? '#e8e8f0' : '#ffffff', head ? 28 : 22, head ? 'HEAD' : '', 0.75);
      if (ar.type.burn) t.burn = 3;
      if (head) {
        fx.ring(ar.x, ar.y, 42, '#ffe7a0', 0.3, 5); fx.glow(ar.x, ar.y, 46, '#ffd27a', 0.22);
        shake = Math.max(shake, 11); hitStop = Math.max(hitStop, 0.09); kick = Math.max(kick, 0.07);
        if (ar.owner === 0 || mode === 'pvp') toast(container, 'HEADSHOT!', 1100, 'gold');
      } else { shake = Math.max(shake, 5); hitStop = Math.max(hitStop, 0.035); }
      if (lethal && !ar.type.splash && Math.random() < 0.38) { // ~38% of kills: dragged and pinned, usually off the tower (~1 in 3 tip-offs)
        // the killing arrow keeps flying and drags the body part with it, then pins it where it lands
        ar.life = 1; ar.carry = { a: t, idx: h.idx, t: 0.6 }; ar.vx *= 0.6; ar.vy *= 0.6;
      } else stickInto(t, ar, h);
      if (lethal && !t.dead) kill(t, head, ar.owner, ar);
    }

    function blast(x, y, ar) {
      fx.glow(x, y, 120, '#ffb347', 0.35); fx.ring(x, y, ar.type.splash * 1.3, '#ffd6a0', 0.4, 7);
      fx.spark(x, y, -Math.PI / 2, 26, 560, '#ffcf7a', Math.PI);
      fx.dust(x, y, 10, '#6b5a52', 20, 60, 120);
      fx.chips(x, y, 10, [pal.stone, pal.dirt[0], '#2a2226'], 360, 3);
      shake = Math.max(shake, 13); kick = Math.max(kick, 0.05);
      for (const t of archers) {
        if (t.side === ar.owner || t.hp <= 0) continue;
        const d = Math.hypot(t.rag.pts[11].x - x, t.rag.pts[11].y - y);
        if (d < ar.type.splash) {
          const dmg = ar.dmg * (1 - d / ar.type.splash);
          t.hp -= dmg; t.hitFlash = 0.15; t.hurt = 1; t.stun = 0.5;
          fx.text(t.rag.pts[0].x, t.rag.pts[0].y - 26, `-${Math.round(dmg)}`, '#ff9f1c', 24);
          for (let i = 0; i < t.rag.pts.length; i++) L.impulse(t.rag, i, (t.rag.pts[i].x - x) * 0.08, -6);
          if (t.hp <= 0 && !t.dead) kill(t, false, ar.owner, null);
        }
      }
    }

    function kill(t, head, by, ar) {
      t.dead = 0.001; t.hp = 0; t.ptr = null; t.draw = 0;
      const P = t.rag.pts;
      fx.dust(P[11].x, P[11].y, 8, t.pal.tunicL, 14, 30, 90);
      fx.ring(P[11].x, P[11].y, 60, '#ffffff', 0.4, 3);
      // bow drops, helmet pops on a headshot
      props.push({ kind: 'bow', x: P[4].x, y: P[4].y, vx: (Math.random() - 0.5) * 80, vy: -120, rot: t.aim, vr: (Math.random() - 0.5) * 8, f: t.facing, boss: !!t.look.boss });
      if (head && t.look.hat !== 'band') {
        t.hatOff = true;
        props.push({ kind: 'hat', hat: t.look.hat, pal: t.pal, x: P[0].x, y: P[0].y - 6, vx: (ar ? ar.vx * 0.3 : 0) + (Math.random() - 0.5) * 60, vy: -320, rot: 0, vr: (ar && ar.vx > 0 ? 1 : -1) * 14, f: t.facing, boss: !!t.look.boss });
      }
      // kill cam: slow motion, zoomed onto the victim
      slowT = 0.9; killCam = { t, age: 0 };
      for (const a of archers) L.scaleVelocity(a.rag, SLOW);
      if (mode === 'cpu' && by === 0) {
        kills++; if (head) heads++;
        const c = L.coinsForKill(wave, head);
        earned += c; prog.coins += c; save();
        fx.text(P[11].x - t.facing * 55, P[11].y - 10, `+${c} ●`, '#ffd166', 24);
        combo++; comboT = 2;
        if (combo === 2) toast(container, 'DOUBLE KILL', 1200, 'gold');
      }
    }

    // ---------- Simulation ----------
    function botThink(a, dt) {
      const target = archers[0];
      if (a.hp <= 0 || target.hp <= 0) return;
      a.botT -= dt;
      const aimTo = () => {
        const hand = a.rag.pts[4], tp = target.rag.pts[11];
        return L.solveAngle(tp.x - hand.x, tp.y - hand.y, T.arrowSpeedMax * 0.82) ?? -Math.PI * 0.75;
      };
      if (a.botT < 0.7) { const d = aimTo() - a.aim; a.aim += Math.atan2(Math.sin(d), Math.cos(d)) * 0.15; a.draw = Math.min(1, a.draw + dt * 1.8); }
      if (a.botT <= 0) {
        const err = L.botAimError(wave, difficulty);
        const n = (Math.random() + Math.random() + Math.random() - 1.5) / 1.5; // ~gaussian in [-1, 1]
        shoot(a, aimTo() + n * err, T.arrowSpeedMax * 0.82 * (1 + n * err * 0.4));
        a.botT = L.botCooldown(wave, difficulty) * (0.8 + Math.random() * 0.4);
      }
    }

    // Verlet velocity damping that makes a position spring of strength k critically damped:
    // (1 - k)(1 + d)^2 = 4d, lower root. Used while recovering from a hit so the body never overshoots.
    function critDamp(k) { const m = 1 - k, b = 4 - 2 * m; return (b - Math.sqrt(b * b - 4 * m * m)) / (2 * m); }

    function stepCloth(a, dt) {
      const c = a.cloth; if (!c) return;
      const P = a.rag.pts, n = P[1], h = P[2], hd = P[0], f = a.facing;
      const tl = Math.hypot(n.x - h.x, n.y - h.y) || 1, ux = (n.x - h.x) / tl, uy = (n.y - h.y) / tl, fx_ = -uy * f, fy_ = ux * f;
      const scarf = !!a.pal.scarf, seg = scarf ? 6 : 7.5;
      c[0].x = scarf ? hd.x - fx_ * 9 + ux * 3.5 : n.x - fx_ * 5; c[0].y = scarf ? hd.y - fy_ * 9 + uy * 3.5 : n.y - fy_ * 5;
      const ax = (wind * 220 + Math.sin(time * 2.7) * 60) * dt * dt, ay = 520 * dt * dt;
      for (let i = 1; i < c.length; i++) {
        const p = c[i], vx = (p.x - p.ox) * 0.95, vy = (p.y - p.oy) * 0.95;
        p.ox = p.x; p.oy = p.y;
        p.x += vx + ax * (1 + Math.sin(time * 6 + i) * 0.6) - fx_ * 30 * dt * dt * (scarf ? 1 : 0); p.y += vy + ay;
      }
      for (let it = 0; it < 2; it++) for (let i = 1; i < c.length; i++) {
        const A0 = c[i - 1], B = c[i], dx = B.x - A0.x, dy = B.y - A0.y, d = Math.hypot(dx, dy) || 1e-6;
        B.x = A0.x + (dx / d) * seg; B.y = A0.y + (dy / d) * seg;
      }
    }

    function stepArcher(a, dt, ts, live) {
      a.reload -= dt; a.hitFlash -= dt; a.stun -= dt; a.hurt = Math.max(0, a.hurt - dt * 2.5); a.vib *= 0.88;
      if (a.stun <= 0) a.rec = Math.min(1, a.rec + dt / 0.35);
      a.stag *= Math.exp(-dt * 7); a.rag.anchor.x = a.home + a.stag; // stagger eases back in ~0.4 s
      for (const s of a.stuck) if (s.q > 0) s.q -= dt;
      a.ghost = a.ghost > a.hp && a.hitFlash < -0.3 ? Math.max(a.hp, a.ghost - dt * a.maxHp * 0.8) : Math.max(a.ghost, a.hp); // damage chunk lingers, then drains
      if (live) {
        if (a.burn > 0 && a.hp > 0) {
          a.burn -= dt; a.hp -= 6 * dt;
          if (Math.random() < 0.5) fx.ember(a.rag.pts[11].x, a.rag.pts[11].y, '#ff8c1a');
          if (a.hp <= 0) kill(a, false, 1 - a.side, null);
        }
        if (a.side === 1 && mode === 'cpu' && state === 'play') botThink(a, dt);
        if (a.ptr !== null) a.draw += (a.power - a.draw) * Math.min(1, dt * 30);
        else if (!(a.side === 1 && mode === 'cpu')) a.draw = Math.max(0, a.draw - dt * 8);
      }
      const breathe = Math.sin(time * 2 + a.side) * 0.035;
      const pose = a.hp > 0 ? L.poseOffsets(a.facing, a.aim + breathe, a.draw, a.hurt) : null;
      // muscles go slack while stunned, then ramp back with heavy damping so recovery never overshoots
      const poseK = (a.stun > 0 ? 0.03 : 0.03 + 0.19 * a.rec) * ts;
      const damping = Math.pow(!pose ? 0.995 : a.stun > 0 ? 0.93 : a.rec < 1 ? critDamp(poseK / ts) : 0.985, ts);
      L.stepRagdoll(a.rag, dt, { pose, poseK, ground: groundAt, damping });
      if (a.rag.impact) {
        if (a.dead && a.rag.impact > 4) {
          const c = a.rag.pts[11], gy = groundAt(c.x);
          fx.dust(c.x, gy, 7, gy < GROUND ? A.mix(pal.stone, '#ffffff', 0.3) : A.mix(pal.dirt[0], '#ffffff', 0.4), 14, 25, 90);
          shake = Math.max(shake, Math.min(7, a.rag.impact));
        }
        a.rag.impact = 0;
      }
      stepCloth(a, dt);
      if (a.dead) a.dead += dt;
    }

    function stickArrow(ar, kind, clip) {
      ar.stuck = kind; ar.clip = clip; ar.ang = Math.atan2(ar.vy, ar.vx); ar.q = 0.4;
      const depth = 4 + Math.min(1, Math.hypot(ar.vx, ar.vy) / 1100) * 10; // faster arrows bury deeper
      ar.x += Math.cos(ar.ang) * depth; ar.y += Math.sin(ar.ang) * depth;
      if (ar.carry) {
        const r = ar.carry.a.rag, px = ar.x - Math.cos(ar.ang) * 12;
        r.pins.push({ i: ar.carry.idx, x: px, y: Math.min(ar.y - Math.sin(ar.ang) * 12, groundAt(px) - 1) });
        r.asleep = false; ar.carry = null;
        shake = Math.max(shake, 6);
      }
      fx.chips(ar.x, ar.y, 5, kind === 'wall' ? [pal.stone, A.mix(pal.stone, '#000000', 0.3)] : [pal.dirt[0], pal.ground[0]], 160, 2.2, ar.ang + Math.PI, 0.9);
      fx.dust(ar.x, ar.y, 4, kind === 'wall' ? A.mix(pal.stone, '#ffffff', 0.3) : A.mix(pal.dirt[0], '#ffffff', 0.35), 10, 15, 50);
      if (ar.type.splash) blast(ar.x, ar.y, ar);
      const stuck = arrows.filter((x) => x.stuck === 'ground' || x.stuck === 'wall');
      if (stuck.length > 40) stuck[0].life = 0;
    }

    function stepArrows(dt) {
      for (const ar of arrows) {
        if (ar.stuck) { if (ar.q > 0) ar.q -= dt; continue; }
        const px = ar.x, py = ar.y;
        L.stepArrow(ar, dt, T.gravity * ar.type.grav);
        if (ar.type.burn && Math.random() < 0.7) fx.ember(ar.x, ar.y);
        if (ar.carry) {
          // pull the carried part by steering its velocity toward the arrow (no hard position snap)
          const r = ar.carry.a.rag, p = r.pts[ar.carry.idx], an = Math.atan2(ar.vy, ar.vx);
          const tx = ar.x - Math.cos(an) * 12, ty = ar.y - Math.sin(an) * 12, vx = p.x - p.ox, vy = p.y - p.oy;
          p.ox = p.x - (vx + ((tx - p.x) * 0.5 - vx) * 0.35); p.oy = p.y - (vy + ((ty - p.y) * 0.5 - vy) * 0.35);
          r.asleep = false; ar.vx *= 0.97;
          if ((ar.carry.t -= dt) <= 0) ar.carry = null; // carry until the arrow sticks and pins (up to 0.6 s)
        } else {
          for (const t of archers) {
            if (t.side === ar.owner || ar.life <= 0) continue;
            const h = L.hitTest(t.rag, ar.x, ar.y);
            if (h) { const wasAlive = t.hp > 0; hitArcher(t, ar, h); if (ar.type.splash && wasAlive) blast(ar.x, ar.y, ar); }
          }
          if (ar.life <= 0) continue;
        }
        let hit = false;
        for (const t of towers) {
          const x0 = t.x - t.w / 2, x1 = t.x + t.w / 2;
          const top = groundAt(ar.x);
          if (ar.y > top && ar.x > x0 - 7 && ar.x < x1 + 7) {
            if (py <= top + 2) { ar.y = top; stickArrow(ar, 'ground', { y: top + 1 }); }
            else if (ar.x > x0 && ar.x < x1) { ar.x = px < t.x ? x0 : x1; stickArrow(ar, 'wall', px < t.x ? { x0: x0 } : { x1: x1 }); }
            else continue;
            hit = true; break;
          }
        }
        if (!hit && ar.y >= GROUND) { ar.y = GROUND; stickArrow(ar, 'ground', { y: GROUND + 1 }); }
        if (!ar.stuck && (ar.x < towers[0].x - 1200 || ar.x > towers[1].x + 1200 || ar.y > WH + 200)) ar.life = 0;
      }
      arrows = arrows.filter((a) => a.life > 0);
    }

    function stepProps(dt) {
      for (const p of props) {
        if (p.rest) continue;
        p.vy += 900 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        const gy = groundAt(p.x) - 3;
        if (p.y > gy) {
          p.y = gy; p.vy *= -0.35; p.vx *= 0.55; p.vr *= 0.5;
          if (Math.abs(p.vy) < 50) { p.rest = true; p.rot = p.kind === 'bow' ? Math.PI / 2 * Math.sign(Math.cos(p.rot) || 1) : 0; }
          else fx.dust(p.x, gy, 2, A.mix(pal.dirt[0], '#ffffff', 0.4), 8, 10, 30);
        }
      }
    }

    function fixedUpdate(dtRaw) {
      time += dtRaw;
      if (hitStop > 0) { hitStop -= dtRaw; return; }
      let ts = 1;
      if (slowT > 0) {
        slowT -= dtRaw; ts = SLOW;
        if (slowT <= 0) { for (const a of archers) L.scaleVelocity(a.rag, 1 / SLOW); ts = 1; }
      }
      const dt = dtRaw * ts;
      const live = state === 'play' || state === 'between';
      for (const a of archers) stepArcher(a, dt, ts, live);
      if (live) stepArrows(dt);
      stepProps(dt);
      if (comboT > 0) { comboT -= dt; if (comboT <= 0) combo = 0; }
      fx.update(dt, groundAt);
      // Outcome after the ragdoll has had time to collapse.
      if (state === 'play') {
        const [p, e] = archers;
        if ((p.dead > 1.4 || e.dead > 1.4) && !killCam) {
          if (mode === 'cpu') {
            if (p.dead) gameOver();
            else {
              const gain = T.coinsPerWave * wave;
              prog.coins += gain; earned += gain; prog.bestWave = Math.max(prog.bestWave, wave); save();
              toast(container, 'WAVE CLEARED', 1300, 'gold');
              betweenWaves(gain);
            }
          } else {
            roundWins[p.dead ? 1 : 0]++;
            if (Math.max(...roundWins) >= 3) gameOver();
            else { wave++; setupField(); toast(container, `Round ${roundWins[0] + roundWins[1] + 1}  ·  ${roundWins[0]} – ${roundWins[1]}`, 1500, 'gold'); }
          }
        }
      }
    }

    // Per-frame (real time): camera follow, kill cam, shake decay.
    function update(dt) {
      if (!towers.length) return;
      let tgt = state === 'hub' ? hubCam() : baseC;
      if (killCam) {
        killCam.age += dt;
        const c = killCam.t.rag.pts[11];
        if (killCam.age > 2.2 || (killCam.t.rag.asleep && killCam.age > 0.8)) killCam = null;
        else tgt = { x: baseC.x + (c.x - baseC.x) * 0.55, y: baseC.y + (c.y - 40 - baseC.y) * 0.5, z: baseC.z * 1.45 };
      }
      if (state === 'play' && !killCam) { // follow long shots: keep the highest flying arrow in frame
        let minY = Infinity;
        for (const ar of arrows) if (!ar.stuck && (ar.owner === 0 || mode === 'pvp')) minY = Math.min(minY, ar.y);
        const vh2 = view.h / (2 * scale() * tgt.z);
        if (minY < tgt.y - vh2 + 60) {
          const y = Math.max(minY - 60 + vh2, tgt.y - 140), need = y - minY + 60;
          tgt = { ...tgt, y, z: need > vh2 ? Math.max(baseC.z * 0.72, view.h / (2 * scale() * need)) : tgt.z };
        }
      }
      if (state === 'between' && archers[1]?.dead) { // showcase the fallen opponent beside the upgrade panel
        const c = archers[1].rag.pts[11], z = baseC.z * 1.25, S = scale() * z, sx = (Math.min(view.w * 0.6, 64 + 440) + view.w) / 2;
        tgt = { x: c.x - (sx - view.w / 2) / S, y: c.y - 25, z };
      } else if (state === 'play' || state === 'between') { // keep fallen bodies in frame
        const half = view.w / (2 * scale() * tgt.z) - 70;
        for (const a of archers) if (a.dead) { const x = a.rag.pts[11].x; tgt = { ...tgt, x: Math.min(Math.max(tgt.x, x - half), x + half) }; }
      }
      const k = Math.min(1, dt * (killCam ? 5 : 2.6));
      cam.x += (tgt.x - cam.x) * k; cam.y += (tgt.y - cam.y) * k; cam.z += (tgt.z - cam.z) * k;
      shake = Math.max(0, shake - dt * 40); kick = Math.max(0, kick - dt * 0.35);
      for (const a of archers) if (a.weak > 0) a.weak -= dt;
    }

    // ---------- Rendering ----------
    let shx = 0, shy = 0;
    function setWorld() {
      const S = scale() * cam.z * (1 + kick), d = view.dpr;
      g.setTransform(d * S, 0, 0, d * S, d * (view.w / 2 - cam.x * S + shx), d * (view.h / 2 - cam.y * S + shy));
    }
    function drawLayer(Lr, p) {
      const s = scale(), zs = 1 + (cam.z * (1 + kick) / baseC.z - 1) * p, d = view.dpr;
      const dx = (cam.x - baseC.x) * s * baseC.z * p, dy = (cam.y - baseC.y) * s * baseC.z * p;
      g.setTransform(d * zs, 0, 0, d * zs, d * (view.w / 2 * (1 - zs) - dx * zs + shx * p), d * (view.h / 2 * (1 - zs) - dy * zs + shy * p));
      g.drawImage(Lr.cv, -Lr.m, 0, Lr.cv.width / Lr.k, Lr.cv.height / Lr.k);
    }

    function drawFlag(px, py, color, emblem, dir) {
      g.strokeStyle = '#1b1420'; g.lineWidth = 3.4; g.beginPath(); g.moveTo(px, py); g.lineTo(px, py - 62); g.stroke();
      g.strokeStyle = '#6a5040'; g.lineWidth = 1.8; g.stroke();
      g.fillStyle = '#e6b84a'; g.beginPath(); g.arc(px, py - 63, 2.6, 0, 7); g.fill();
      const N = 7, W = 34, H = 20, top = [], bot = [];
      for (let i = 0; i <= N; i++) {
        const u = i / N, w = Math.sin(time * 6 - u * 5) * 3.5 * u;
        top.push([px + dir * u * W, py - 60 + w]); bot.push([px + dir * u * W * (i === N ? 0.92 : 1), py - 60 + H + w - (i === N ? 5 : 0)]);
      }
      g.fillStyle = color; g.strokeStyle = '#1b1420'; g.lineWidth = 1.6;
      g.beginPath(); top.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); for (let i = N; i >= 0; i--) g.lineTo(bot[i][0], bot[i][1]); g.closePath(); g.fill(); g.stroke();
      for (let i = 0; i < N; i++) { // folds shaded by slope
        const sl = top[i + 1][1] - top[i][1];
        g.fillStyle = sl > 0 ? 'rgba(0,0,0,.22)' : 'rgba(255,255,255,.16)';
        g.beginPath(); g.moveTo(top[i][0], top[i][1]); g.lineTo(top[i + 1][0], top[i + 1][1]); g.lineTo(bot[i + 1][0], bot[i + 1][1]); g.lineTo(bot[i][0], bot[i][1]); g.fill();
      }
      g.fillStyle = emblem; const m = top[3]; g.beginPath(); g.arc(m[0], m[1] + H / 2, 3.5, 0, 7); g.fill();
    }
    function drawBanner(t, color) {
      const N = 6, w = 28, h = 48, x0 = t.x - w / 2, y0 = t.top + 11;
      g.fillStyle = '#1b1420'; g.fillRect(x0 - 3, y0 - 2, w + 6, 4);
      const pts = [];
      for (let i = 0; i <= N; i++) { const v = i / N; pts.push(Math.sin(time * 2.2 + v * 3) * 2.2 * v + wind * 3 * v); }
      g.beginPath(); g.moveTo(x0, y0);
      for (let i = 0; i <= N; i++) g.lineTo(x0 + pts[i], y0 + (h * i) / N);
      g.lineTo(x0 + w / 2 + pts[N], y0 + h - 9); g.lineTo(x0 + w + pts[N], y0 + h);
      for (let i = N; i >= 0; i--) g.lineTo(x0 + w + pts[i], y0 + (h * i) / N);
      g.closePath(); g.fillStyle = color; g.fill(); g.strokeStyle = '#1b1420'; g.lineWidth = 1.6; g.stroke();
      const sh = g.createLinearGradient(x0, 0, x0 + w, 0);
      sh.addColorStop(0, gfx.sunLeft ? 'rgba(255,255,255,.18)' : 'rgba(0,0,0,.3)'); sh.addColorStop(1, gfx.sunLeft ? 'rgba(0,0,0,.3)' : 'rgba(255,255,255,.18)');
      g.fillStyle = sh; g.fill();
      const cx = t.x + pts[3], cy = y0 + h * 0.42;
      g.fillStyle = '#f1d58a'; g.beginPath(); g.moveTo(cx, cy - 9); g.lineTo(cx + 7, cy - 3); g.lineTo(cx + 5, cy + 7); g.lineTo(cx - 5, cy + 7); g.lineTo(cx - 7, cy - 3); g.closePath(); g.fill();
      g.strokeStyle = color; g.lineWidth = 1.6; g.beginPath(); g.moveTo(cx - 3, cy + 3); g.lineTo(cx, cy - 4); g.lineTo(cx + 3, cy + 3); g.stroke();
    }

    function drawStuckArrow(ar) {
      g.save(); g.beginPath();
      if (ar.clip.y != null) g.rect(ar.x - 80, ar.y - 120, 160, ar.clip.y - (ar.y - 120) - 1);
      else if (ar.clip.x0 != null) g.rect(ar.clip.x0 - 120, ar.y - 80, 120, 160);
      else g.rect(ar.clip.x1, ar.y - 80, 120, 160);
      g.clip();
      A.drawArrow(g, ar.x, ar.y, ar.ang + (ar.q > 0 ? Math.sin(time * 60) * 0.15 * (ar.q / 0.4) : 0), ar.type);
      g.restore();
    }

    function drawShadow(a) {
      const h = a.rag.pts[2], gy = groundAt(h.x), d = Math.max(0, gy - Math.max(a.rag.pts[8].y, a.rag.pts[10].y));
      const w = 26 * Math.max(0.3, 1 - d / 120);
      g.globalAlpha = 0.35 * Math.max(0.2, 1 - d / 150);
      g.drawImage(soft('#0a0610'), h.x - w, gy - 5, w * 2, 10);
      g.globalAlpha = 1;
    }

    function drawBars(a) {
      if (a.dead > 0.6 || killCam) return;
      const x = a.rag.anchor.x, y = a.rag.anchor.y - 112, w = 64, h = 8, f = Math.max(0, a.hp / a.maxHp), gf = Math.max(0, a.ghost / a.maxHp);
      g.fillStyle = 'rgba(10,6,16,.75)'; g.beginPath(); g.roundRect(x - w / 2 - 2, y - 2, w + 4, h + 4, 5); g.fill();
      g.fillStyle = '#ffffffcc'; g.beginPath(); g.roundRect(x - w / 2, y, w * gf, h, 3); g.fill();
      const col = f > 0.5 ? ['#7cf29a', '#2fb865'] : f > 0.25 ? ['#ffe27a', '#e0a020'] : ['#ff8a7a', '#d8323c'];
      const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, col[0]); gr.addColorStop(1, col[1]);
      if (f > 0) { g.fillStyle = gr; g.beginPath(); g.roundRect(x - w / 2, y, w * f, h, 3); g.fill(); }
      g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x - w / 2 + 2, y + 1, Math.max(0, w * f - 4), 1.5);
      g.font = '800 9px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#fff'; g.fillText(Math.ceil(a.hp), x, y + h / 2 + 0.5);
      const name = mode === 'pvp' ? (a.side ? 'RED' : 'BLUE') : a.side ? a.look.name.toUpperCase() : 'YOU';
      g.font = '900 11px system-ui, sans-serif'; g.lineWidth = 3; g.strokeStyle = 'rgba(10,6,16,.8)';
      const nc = a.look.boss ? '#ff6b5a' : a.side ? A.mix(a.pal.tunic, '#ffffff', 0.55) : '#9fd2ff';
      g.strokeText(name, x, y - 9); g.fillStyle = nc; g.fillText(name, x, y - 9);
      if ((a.side === 0 || mode === 'pvp') && a.reload > 0) { g.fillStyle = '#ffffffaa'; g.fillRect(x - w / 2, y + h + 4, w * (1 - a.reload / T.reload), 2.5); }
      g.textBaseline = 'alphabetic';
    }

    function drawAim(a) {
      if (a.ptr === null || a.power <= 0.05) return;
      const h = a.rag.pts[4], v = T.arrowSpeedMin + (T.arrowSpeedMax - T.arrowSpeedMin) * a.power;
      const vx = Math.cos(a.aim) * v, vy = Math.sin(a.aim) * v, grav = T.gravity * a.arrowType.grav;
      for (let i = 1; i <= 12; i++) { // only the first part of the arc
        const p = L.arrowAt(h.x + Math.cos(a.aim) * 16, h.y + Math.sin(a.aim) * 16, vx, vy, i * 0.032, grav), r = 3.6 - i * 0.18;
        if ((p.y - cam.y) * scale() * cam.z * (1 + kick) + view.h / 2 < 58) break; // keep clear of the HUD pills
        g.globalAlpha = 1 - i / 13;
        g.fillStyle = 'rgba(20,10,30,.55)'; g.beginPath(); g.arc(p.x, p.y, r + 1.4, 0, 7); g.fill();
        g.fillStyle = '#fff'; g.beginPath(); g.arc(p.x, p.y, r, 0, 7); g.fill();
      }
      g.globalAlpha = 1;
    }
    function drawPull(a) { // screen space: rubber band + power ring at the touch origin
      if (a.weak > 0) {
        g.globalAlpha = Math.min(1, a.weak * 2); g.font = '900 13px system-ui, sans-serif'; g.textAlign = 'center';
        g.lineWidth = 3; g.strokeStyle = 'rgba(10,6,16,.8)'; g.strokeText('PULL FURTHER BACK', a.wx, a.wy - 44 - (0.9 - a.weak) * 20);
        g.fillStyle = '#ffd9a0'; g.fillText('PULL FURTHER BACK', a.wx, a.wy - 44 - (0.9 - a.weak) * 20); g.globalAlpha = 1;
      }
      if (a.ptr === null) return;
      const p = a.power, full = p >= 0.999, col = full ? '#ff7a4a' : p > 0.7 ? '#ffd166' : p > 0.12 ? '#ffffff' : '#8f96a8';
      g.lineCap = 'round';
      g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 5; g.beginPath(); g.moveTo(a.sx, a.sy); g.lineTo(a.cx, a.cy); g.stroke();
      g.strokeStyle = col; g.lineWidth = 1.5 + (1 - p) * 1.5; g.setLineDash([6, 6]); g.stroke(); g.setLineDash([]);
      g.fillStyle = 'rgba(10,6,16,.35)'; g.beginPath(); g.arc(a.sx, a.sy, 34, 0, 7); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 6; g.beginPath(); g.arc(a.sx, a.sy, 34, 0, 7); g.stroke();
      g.strokeStyle = col; g.lineWidth = 6; g.beginPath(); g.arc(a.sx, a.sy, 34, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); g.stroke();
      if (full) { g.globalAlpha = 0.4 + 0.3 * Math.sin(time * 20); g.lineWidth = 2; g.beginPath(); g.arc(a.sx, a.sy, 42, 0, 7); g.stroke(); g.globalAlpha = 1; }
      g.font = 'italic 900 16px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = col; g.fillText(`${Math.round(p * 100)}`, a.sx, a.sy);
      g.fillStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.arc(a.cx, a.cy, 13, 0, 7); g.fill();
      g.fillStyle = col; g.beginPath(); g.arc(a.cx, a.cy, 6, 0, 7); g.fill();
      g.textBaseline = 'alphabetic';
    }

    let warm = false;
    function render() {
      if (!warm && view.w > 1) { // one-time font + composite warm-up so the first hit/kill does not stall
        warm = true; g.save(); g.globalAlpha = 0.01;
        for (const f of ['italic 900 28px', '900 13px', 'italic 900 16px', '800 9px', '900 11px']) { g.font = `${f} system-ui, sans-serif`; g.fillText('-0+9 ●HEAD', 2, 12); g.strokeText('0', 2, 12); }
        g.globalCompositeOperation = 'lighter'; g.drawImage(soft('#ffffff'), 0, 0, 4, 4); g.restore();
      }
      if (!towers.length) return;
      ensureGfx();
      const d = view.dpr;
      shx = shake ? (Math.random() - 0.5) * shake : 0; shy = shake ? (Math.random() - 0.5) * shake : 0;
      g.setTransform(d, 0, 0, d, 0, 0);
      g.fillStyle = pal.sky[0]; g.fillRect(0, 0, view.w, view.h);
      drawLayer(gfx.back.far, 0.08);
      // clouds and birds between the far and mid layers
      g.setTransform(d, 0, 0, d, d * (-(cam.x - baseC.x) * scale() * baseC.z * 0.15 + shx * 0.15), 0);
      for (const c of gfx.clouds) {
        const span = view.w * 1.5, x = ((((c.x * view.w + time * c.v) % span) + span) % span) - view.w * 0.25;
        g.globalAlpha = c.a; g.drawImage(c.sp.cv, x - c.sp.w * c.s / 2, c.y * view.h, c.sp.w * c.s, c.sp.h * c.s);
      }
      g.globalAlpha = 1;
      g.strokeStyle = A.mix(pal.shade, pal.sky[1], 0.3); g.lineWidth = 1.6; g.lineCap = 'round';
      for (const b of gfx.birds) {
        const x = (b.x + time * 22 * b.s) % (view.w + 60) - 30, y = b.y + Math.sin(time * 0.8 + b.ph) * 8, fl = Math.sin(time * 9 + b.ph) * 4 * b.s;
        g.beginPath(); g.moveTo(x - 6 * b.s, y - fl); g.quadraticCurveTo(x - 2, y - 2, x, y); g.quadraticCurveTo(x + 2, y - 2, x + 6 * b.s, y - fl); g.stroke();
      }
      drawLayer(gfx.back.mid, 0.35);

      // world
      setWorld();
      g.fillStyle = pal.dirt[1]; g.fillRect(cam.x - 3000, GROUND, 6000, 800);
      const R = gfx.rect;
      g.drawImage(gfx.world, R.x, R.y, R.w, R.h);
      drawBanner(towers[0], '#2f74c8');
      drawBanner(towers[1], mode === 'cpu' ? A.mix(archers[1]?.pal.tunic || '#a03040', '#000000', 0.1) : '#b8323e');
      drawFlag(towers[0].x - towers[0].w / 2 + 1, towers[0].top - 16, '#3a8ee6', '#ffffff', wind >= 0 ? 1 : -1);
      drawFlag(towers[1].x + towers[1].w / 2 - 1, towers[1].top - 16, '#d8434f', '#ffffff', wind >= 0 ? 1 : -1);
      for (const ar of arrows) if (ar.stuck) drawStuckArrow(ar);
      const light = { ...gfx.light, time };
      for (const a of archers) drawShadow(a);
      for (const a of archers) { A.drawArcher(g, a, light); A.drawStuck(g, a, time); }
      for (const p of props) {
        g.save(); g.translate(p.x, p.y); g.rotate(p.rot);
        if (p.kind === 'hat') { g.scale(p.f, 1); A.drawHat(g, p.hat, p.pal, p.boss ? 11.8 : 10.5, time); } else A.drawBow(g, 0, 0, 0, 0, null, 0, p.boss);
        g.restore();
      }
      for (const ar of arrows) if (!ar.stuck) {
        const ang = Math.atan2(ar.vy, ar.vx);
        g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
        g.strokeStyle = ar.type.burn ? 'rgba(255,150,60,.5)' : 'rgba(255,255,255,.28)'; g.lineWidth = 2.5;
        g.beginPath(); g.moveTo(ar.x - Math.cos(ang) * 40, ar.y - Math.sin(ang) * 40); g.lineTo(ar.x - ar.vx * 0.075, ar.y - ar.vy * 0.075); g.stroke();
        g.globalCompositeOperation = 'source-over';
        A.drawArrow(g, ar.x, ar.y, ang, ar.type);
      }
      fx.draw(g);
      for (const a of archers) drawAim(a);
      if (state === 'play' || state === 'between') for (const a of archers) drawBars(a);
      if (state === 'hub' && archers[1]) { // showcase tag over the next opponent
        const a = archers[1], x = a.rag.anchor.x, y = a.rag.anchor.y - 108;
        g.textAlign = 'center'; g.font = '800 8px system-ui, sans-serif'; g.fillStyle = '#ffffffb0'; g.fillText(mode === 'cpu' ? 'WAVE 1 OPPONENT' : 'PLAYER 2', x, y - 10);
        g.font = 'italic 900 15px system-ui, sans-serif'; g.lineWidth = 4; g.strokeStyle = 'rgba(10,6,16,.8)';
        const nm = mode === 'cpu' ? a.look.name.toUpperCase() : 'RED ARCHER';
        g.strokeText(nm, x, y + 4); g.fillStyle = '#ffd9a0'; g.fillText(nm, x, y + 4);
      }

      // screen space: foreground grass, motes, vignette, touch UI
      g.setTransform(d, 0, 0, d, 0, 0);
      const off = -(cam.x - baseC.x) * scale() * cam.z * 1.15;
      for (let c = 0; c < 2; c++) {
        g.fillStyle = gfx.grass[c]; g.beginPath();
        for (const b of gfx.blades) {
          if (b.c !== c) continue;
          const span = view.w + 24, x = ((((b.x + off) % span) + span) % span) - 12;
          const sw = Math.sin(time * 1.7 + b.x * 0.045 + b.ph) * 3 + wind * 5, y = view.h + 3;
          g.moveTo(x - b.w, y); g.quadraticCurveTo(x + sw * 0.4, y - b.h * 0.55, x + sw, y - b.h); g.quadraticCurveTo(x + sw * 0.4 + b.w * 0.4, y - b.h * 0.5, x + b.w, y);
        }
        g.fill();
      }
      const ff = pal.fx === 'fireflies';
      if (ff) g.globalCompositeOperation = 'lighter';
      for (const m of gfx.motes) {
        const x = ((m.x + time * m.v * (wind >= 0 ? 1 : -1) + Math.sin(time * 0.7 + m.ph) * 14) % view.w + view.w) % view.w, y = m.y + Math.sin(time * 0.9 + m.ph * 2) * 10;
        if (ff) { g.globalAlpha = 0.35 + 0.35 * Math.sin(time * 2.5 + m.ph * 3); const s = m.s * 4; g.drawImage(soft('#d8ff8a'), x - s, y - s, s * 2, s * 2); }
        else { g.globalAlpha = 0.45; g.fillStyle = pal.light; g.fillRect(x, y, m.s, m.s); }
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      g.drawImage(gfx.vig, 0, 0, view.w, view.h);
      if (slowT > 0) { g.fillStyle = 'rgba(255,240,220,.06)'; g.fillRect(0, 0, view.w, view.h); }
      for (const a of archers) drawPull(a);
      if (mode === 'pvp' && state === 'play') { g.fillStyle = '#ffffff14'; g.fillRect(view.w / 2 - 1, 56, 2, view.h - 56); }

      // HUD
      const showHud = state === 'play' || state === 'between';
      hud.root.style.display = showHud ? '' : 'none';
      if (showHud) {
        const html = mode === 'cpu'
          ? `<span class="pill">WAVE <b class="big">${wave}</b></span> <span class="pill" style="color:#ffd166">● ${prog.coins}</span> <span class="pill">⚔ ${kills}</span>${combo > 1 ? ` <span class="pill" style="color:#ffd166">x${combo} COMBO</span>` : ''}`
          : `<span class="pill">ROUND <b class="big">${roundWins[0]} – ${roundWins[1]}</b></span>`;
        if (html !== topEl._h) { topEl.innerHTML = html; topEl._h = html; }
      }
    }

    const hud = createHud(container);
    const topEl = hud.add('', 'center', { top: 'calc(8px + env(safe-area-inset-top))' });

    // ---------- Boot ----------
    archers = []; mode = 'cpu';
    setupField();
    hub();
    const loop = startLoop({ fixedUpdate, update, render });

    return {
      pause: () => loop.pause(),
      resume: () => loop.resume(),
      destroy() {
        loop.stop();
        closePanel();
        hud.destroy();
        style.remove();
        delete container.dataset.bd;
        view.destroy();
      },
      test: {
        start: startRun,
        end: () => { if (state === 'play') { archers[0].hp = 0; archers[0].dead = 2; gameOver(); } },
        get state() { return state; },
        get archers() { return archers; },
        wave(n) { if (state === 'play') { wave = n; setupField(); } },
        // Fires the player's bow at an opponent body point (0 head, 11 chest), for scripted capture runs.
        fire(idx = 11, err = 0) {
          const a = archers[0], t = archers[1], h = a.rag.pts[4], p = t.rag.pts[idx];
          const v = T.arrowSpeedMax * 0.9, ang = L.solveAngle(p.x - h.x, p.y - h.y, v, T.gravity * a.arrowType.grav);
          if (ang != null && state === 'play') { a.reload = 0; shoot(a, ang + err, v); }
        },
      },
    };
  },
};
