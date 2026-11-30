// Pitch Clash: 3v3 arcade football under floodlights. Landscape, 3D on the shared render stack (post, sky, fx3d, camfx).
import { createScene, THREE } from '../../lib/scene3d.js';
import { startLoop } from '../../lib/loop.js';
import { createJoystick, createButton } from '../../lib/controls.js';
import { createHud, panel, wire, toast, hint, difficultyHtml, upgradeRow } from '../../lib/hud.js';
import { clamp } from '../../lib/vec.js';
import { skyShader, envFromSky, sunShadows, stdMat, canvasTex } from '../../lib/look.js';
import { createFx3D } from '../../lib/fx3d.js';
import { createCamFx, springFollow } from '../../lib/camfx.js';
import * as L from './logic.js';
import { KITS, athleteMaterial, buildAthlete, lookFor, ballGeometry, geoBuilder } from './models.js';
import { buildStadium } from './stadium.js';

const T = L.TUNING, HL = T.halfLen, HW = T.halfWid;
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const ease = (t) => 1 - (1 - clamp(t, 0, 1)) ** 3;
const CSS = `
.pc-board{display:inline-flex;align-items:stretch;border-radius:10px;overflow:hidden;box-shadow:0 6px 20px #0009;font-weight:900;letter-spacing:.5px;text-shadow:none}
.pc-board>span{padding:5px 10px;background:#0b0f1cee;display:flex;align-items:center}
.pc-board .pc-team{background:var(--c);color:#fff;font-size:15px;font-style:italic}
.pc-board .pc-score{font-size:24px;line-height:1;font-variant-numeric:tabular-nums;min-width:20px;justify-content:center;color:#fff}
.pc-board .pc-clock{background:#1b2236ee;color:#cfe0ff;font-size:13px;letter-spacing:1px}
.pc-power{position:absolute;left:50%;bottom:calc(30px + env(safe-area-inset-bottom));transform:translateX(-50%);text-align:center;font-size:11px;letter-spacing:3px;color:#fff}
.pc-power .bar{width:200px;height:12px;border-radius:7px;background:#0009;border:1px solid #fff5;overflow:hidden;margin-top:4px}
.pc-power .bar>div{height:100%;background:linear-gradient(90deg,#4ade80,#facc15 60%,#ef4444)}
.ctl-btn.pc-btn{background:rgba(8,12,22,.64)!important;border:3px solid var(--ring)!important;color:#fff;box-shadow:0 0 16px color-mix(in srgb,var(--ring) 40%,transparent),0 6px 18px #0009!important;text-shadow:0 1px 3px #000}
.pc-goal{position:absolute;left:50%;top:30%;z-index:36;pointer-events:none;white-space:nowrap;text-align:center;font:italic 900 92px/1 system-ui,Arial,sans-serif;color:var(--c);-webkit-text-stroke:3px #fff;letter-spacing:2px;text-shadow:0 0 34px var(--c),0 6px 0 #000a;animation:pcSlam 1.95s forwards}
.pc-goal small{display:block;font-size:24px;-webkit-text-stroke:0;color:#fff;letter-spacing:4px;margin-top:6px}
@keyframes pcSlam{0%{transform:translate(-50%,-50%) scale(3.2);opacity:0}10%{transform:translate(-50%,-50%) scale(.86);opacity:1}17%{transform:translate(-50%,-50%) scale(1.08)}24%,82%{transform:translate(-50%,-50%) scale(1)}100%{transform:translate(-50%,-50%) scale(1.15);opacity:0}}
.ctl-btn.pc-btn.on{background:color-mix(in srgb,var(--ring) 55%,rgba(8,12,22,.6))!important;filter:none}`;

export default {
  id: 'pitch',
  async mount(container, ctx) {
    const coarse = matchMedia('(pointer:coarse)').matches;
    const s = createScene(container, {
      fov: 46, far: 700, fog: [160, 600],
      post: { quality: coarse ? 'mid' : 'high', bloom: { strength: 0.8, threshold: 1.0, radius: 0.8 }, grade: { saturation: 1.14, contrast: 1.08, warmth: 0.12 }, vignette: 0.4, exposure: 1.02 },
    });
    const { scene, camera } = s;
    skyShader(s, { top: 0x0a1233, horizon: 0xd8734a, bottom: 0x0d1018, sun: [-0.55, 0.05, -0.83], sunColor: 0xff8a4a, sunSize: 0.05, haze: 1.3, clouds: 0.42, cloudColor: 0xffb08a, cloudShade: 0x352c48, stars: 0.6 });
    await s.idle(); // yield: keep context creation, env baking and world building in separate short tasks
    envFromSky(s, { intensity: 0.75 });
    await s.idle();
    s.sunDir = new THREE.Vector3(0.32, 1, 0.48).normalize(); // floodlight key light, independent of the low sky sun
    s.sun.intensity = 2.7; s.sun.color.set(0xfff4e4);
    s.hemi.intensity = 0.55; s.hemi.color.set(0x8ea2d6); s.hemi.groundColor.set(0x2c3a24);
    const followSun = sunShadows(s, { extent: 26, far: 140, hq: true });
    const fx = createFx3D(s, { maxAdd: 1100, maxAlpha: 500, maxDebris: 30, trails: 2, lights: 0, ground: 0 });
    const cam = createCamFx(s, { angle: 0.035, offset: 0.25 });
    const venue = buildStadium(s, T);
    const style = document.createElement('style'); style.textContent = CSS; container.appendChild(style);

    const prog = Object.assign({ coins: 0, up: {}, lock: false, wins: 0, played: 0 }, ctx.progress);
    let difficulty = ctx.difficulty;
    const save = () => ctx.onProgress(prog);
    save();

    // ---------- Athletes (built once, reused every match: no kickoff hitch) ----------
    const mats = [athleteMaterial(s, stdMat, 0), athleteMaterial(s, stdMat, 1)];
    const rigs = [0, 1].map((t) => [0, 1, 2].map((i) => { const r = buildAthlete(s, mats[t], lookFor(t, i)); scene.add(r.mesh); return r; }));
    const ballMesh = new THREE.Mesh(s.track(ballGeometry(T.ballR)), stdMat(s, 0xffffff, { vertexColors: true, rough: 0.32, env: 1.1 }));
    ballMesh.castShadow = true; scene.add(ballMesh);
    const trail = fx.trail({ width: 0.11, color: 0xffffff, glow: 0.9, life: 0.22, minDist: 0.3 });
    // warm-up: draw every particle system once behind the menu so its shader is compiled before the first goal
    fx.spawn('add', { x: 0, y: -30, z: 0, life: 0.5, alpha: 0 }); fx.spawn('alpha', { x: 0, y: -30, z: 0, life: 0.5, alpha: 0 });
    trail.push({ x: 0, y: -30, z: 0 }); trail.push({ x: 1, y: -30, z: 0 });
    // contact shadows (players + ball) and the control marker (ring + facing chevron)
    const blobTex = canvasTex(s, 64, 64, (g, w) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,0.65)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, w); });
    const blobGeo = s.track(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
    const blobs = new THREE.InstancedMesh(blobGeo, new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false }), 7);
    blobs.instanceMatrix.setUsage(THREE.DynamicDrawUsage); blobs.frustumCulled = false; blobs.renderOrder = 1; scene.add(blobs);
    const mB = geoBuilder();
    mB.add(new THREE.RingGeometry(0.62, 0.78, 40), { rot: [-Math.PI / 2, 0, 0] });
    { const sh = new THREE.Shape([new THREE.Vector2(-0.22, 0), new THREE.Vector2(0.22, 0), new THREE.Vector2(0, 0.3)]); mB.add(new THREE.ShapeGeometry(sh), { at: [0, 0, 0.92], rot: [Math.PI / 2, 0, 0] }); }
    const markMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });
    markMat.color.setRGB(0.35, 2.2, 0.8);
    const marker = new THREE.Mesh(mB.build(), markMat); marker.renderOrder = 2; scene.add(marker);

    // ---------- Controls + HUD ----------
    const joy = createJoystick(container);
    const btn = (o, ring) => { const b = createButton(container, { ...o, cls: 'pc-btn' }); b.el.style.setProperty('--ring', ring); return b; };
    const shootB = btn({ label: 'SHOOT', right: 22, bottom: 22, size: 92, key: ['Space'] }, '#4ade80');
    const passB = btn({ label: 'PASS', right: 128, bottom: 18, size: 72, key: ['KeyK'] }, '#7dd3fc');
    const sprintB = btn({ label: 'SPRINT', right: 34, bottom: 128, size: 66, key: ['ShiftLeft'] }, '#facc15');
    const tackleB = btn({ label: 'TACKLE', right: 124, bottom: 104, size: 64, key: ['KeyJ'] }, '#f87171');
    const hud = createHud(container);
    const boardEl = hud.add('', 'center', { top: 'calc(8px + env(safe-area-inset-top))' });
    const powerEl = hud.add('<div>POWER</div><div class="bar"><div></div></div>', 'pc-power', { display: 'none' });
    const powerFill = powerEl.querySelector('.bar > div');
    const showCtl = (on) => { for (const c of [shootB, passB, sprintB, tackleB]) c.show(on); joy.el.style.display = on ? '' : 'none'; hud.root.style.display = on ? '' : 'none'; };

    // ---------- State ----------
    let teams = L.createTeams(), ball = L.createBall(), clock = L.createClock();
    let state = 'hub', ctl = null, pause = 0, switchT = 0, cur = null, time = 0, celebrate = 0, keeperHold = 0, lastShotCurve = 0, lastKicker = null, scorer = null, goalT = 0, excite = 0.1, waveT = -1;
    const attach = () => { for (const t of teams) for (const p of t.players) { p.rig = rigs[t.id][p.i]; p.ph = p.i * 1.7; } };
    attach();
    const closePanel = () => { cur?.remove(); cur = null; };
    const skill = () => T.aiSkill[difficulty];
    const human = () => teams[0];
    const speedMult = (p) => (p.team === 0 ? 1 + (prog.up.pace || 0) * T.upgrades.pace.per : 1) * (ball.owner === p ? T.dribbleSlow : 1);

    function hub() {
      closePanel(); state = 'hub'; showCtl(false);
      const ups = Object.entries(T.upgrades).map(([k, u]) => upgradeRow(k, u.name, prog.up[k] || 0, u.max, L.upgradeCost(k, prog.up[k] || 0), prog.coins)).join('');
      cur = panel(container, {
        title: 'Pitch Clash', q: 'hub', wide: true,
        html: `<div class="stat"><span>Coins</span><span class="coins">● ${prog.coins}</span></div><div class="stat"><span>Record</span><span>${prog.wins} wins / ${prog.played} played</span></div>
          <div class="cols"><div><h3>Opponent</h3>${difficultyHtml(difficulty)}<h3>Player switching</h3><div class="seg"><button class="${prog.lock ? '' : 'on'}" data-act="lock" data-v="0">Auto</button><button class="${prog.lock ? 'on' : ''}" data-act="lock" data-v="1">Locked</button></div>
          <p style="color:#9aa3c7;font-size:12px">3v3 · two halves of 2 minutes · tackle from behind = free kick</p></div><div><h3>Training</h3>${ups}</div></div>`,
        buttons: [{ label: 'Kick off', primary: true, onClick: startRun }],
      });
      wire(cur, {
        diff: (d) => { difficulty = d; ctx.setDifficulty(d); hub(); },
        lock: (x) => { prog.lock = x === '1'; save(); hub(); },
        up: (k) => { const lv = prog.up[k] || 0, c = L.upgradeCost(k, lv); if (lv < T.upgrades[k].max && prog.coins >= c) { prog.coins -= c; prog.up[k] = lv + 1; save(); hub(); } },
      });
    }

    function startRun() {
      closePanel();
      teams = L.createTeams(); ball = L.createBall(); clock = L.createClock();
      attach();
      ctl = L.kickoff(teams, ball, 0);
      state = 'play'; pause = 1.2; showCtl(true); camSmooth = 0.9; trail.clear();
      camP.set(-14, 8, 15); lookP.set(0, 0.5, 0); camV.set(0, 0, 0); lookV.set(0, 0, 0); // swoop in from inside the bowl, never from behind a roof
      toast(container, 'KICK OFF', 1200, 'gold');
      hint(container, 'HOLD SHOOT', 'swipe while releasing to curve', 3200);
    }

    function finish() {
      state = 'over'; showCtl(false); powerEl.style.display = 'none';
      const gf = teams[0].score, ga = teams[1].score;
      const coins = L.coinsFor(gf, ga);
      prog.coins += coins; prog.played++; if (gf > ga) prog.wins++; save();
      const nb = ctx.onScore(L.matchScore(gf, ga)) && gf > ga; // a draw or a loss is never a "best"
      cur = panel(container, {
        title: gf > ga ? 'Victory!' : gf === ga ? 'Draw' : 'Defeat', q: 'results',
        html: `${nb ? '<div class="stat"><span>🏆</span><span class="coins">NEW BEST</span></div>' : ''}<div class="stat"><span>Full time</span><span style="font-size:22px;font-weight:900">${KITS[0].name} ${gf} – ${ga} ${KITS[1].name}</span></div><div class="stat"><span>Coins earned</span><span class="coins">+${coins}</span></div>`,
        buttons: [{ label: 'Rematch', primary: true, onClick: startRun }, { label: 'Hub', onClick: hub }],
      });
    }

    // ---------- Ball actions ----------
    const grassBits = (x, z, n = 8, sp = 3) => { for (let i = 0; i < n; i++) fx.spawn('alpha', { x, y: 0.1, z, vx: (Math.random() - 0.5) * sp, vy: 1.5 + Math.random() * 2.5, vz: (Math.random() - 0.5) * sp, size: 0.07, life: 0.8 + Math.random() * 0.5, color: [0.16, 0.42, 0.12], frame: 5, grav: 9, spin: (Math.random() - 0.5) * 14, bounce: true }); };
    function kick(p, vx, vy, vz, curve = 0, pow = 0.6) {
      ball.owner = null; ball.vx = vx; ball.vy = vy; ball.vz = vz; ball.curve = curve; ball.lastTouch = p.team; ball.y = Math.max(ball.y, T.ballR + 0.02);
      p.kickT = 0.28; p.kickPow = pow; p.noTouch = 0.3; lastKicker = p;
    }
    function shoot(p, power, aimZ = 0, curve = 0, lift = 0.15) {
      const t = teams[p.team];
      const tx = t.dir * (HL + 1), tz = clamp(aimZ, -T.goalW / 2 + 0.4, T.goalW / 2 - 0.4);
      const mult = p.team === 0 ? 1 + (prog.up.power || 0) * T.upgrades.power.per : 1;
      const vel = L.shotVelocity(ball.x, ball.z, tx, tz - curve * 2.2, power, lift, mult);
      kick(p, vel.vx, vel.vy, vel.vz, curve, 0.6 + power * 0.4);
      lastShotCurve = Math.abs(curve);
      fx.dust({ x: ball.x, y: 0, z: ball.z }, 0.3 + power * 0.3); grassBits(ball.x, ball.z, 6 + Math.round(power * 8));
      fx.spawn('add', { x: ball.x, y: ball.y, z: ball.z, size: [0.4, 1.6], life: 0.14, color: [2.5, 2.5, 2.2], frame: 3, fadeIn: 0.01 });
      if (power > 0.7) { cam.shake(0.12 * power); cam.kick(2.5 * power); }
      excite = Math.max(excite, 0.35);
    }
    function pass(p) {
      const mates = teams[p.team].players.filter((m) => m !== p && m.role !== 'keeper');
      let best = mates[0], bs = -Infinity;
      for (const m of mates) {
        const a = Math.atan2(m.z - p.z, m.x - p.x), d = Math.hypot(m.x - p.x, m.z - p.z);
        const sc2 = -Math.abs(angDiff(a, p.face)) * 3 - d * 0.05 + (m.x - p.x) * teams[p.team].dir * 0.05;
        if (sc2 > bs) { bs = sc2; best = m; }
      }
      const lead = 0.35, tx = best.x + best.vx * lead, tz = best.z + best.vz * lead, d = Math.hypot(tx - ball.x, tz - ball.z) || 1;
      const sp = Math.min(22, T.passSpeed + d * 0.25);
      kick(p, ((tx - ball.x) / d) * sp, 0.5, ((tz - ball.z) / d) * sp, 0, 0.35);
      if (p.team === 0 && !prog.lock) ctl = best;
    }
    function tackle(p) {
      p.tackleCool = T.tackleCool; p.lunge = 0.5;
      p.vx += Math.cos(p.face) * 3.5; p.vz += Math.sin(p.face) * 3.5;
      fx.dust({ x: p.x, y: 0, z: p.z }, 0.5); grassBits(p.x, p.z, 10, 4);
      const o = ball.owner, whiff = () => { p.stun = T.whiff; };
      const reach = T.tackleR * (p.team === 0 ? 1 + (prog.up.tackle || 0) * T.upgrades.tackle.per : 1);
      if (!o || o.team === p.team || o.role === 'keeper' || Math.hypot(o.x - p.x, o.z - p.z) > reach) return whiff();
      if (L.fromBehind(p, o)) return freeKick(o.team, o.x, o.z);
      const chance = p.team === 0 ? T.tackleWin[difficulty] + (prog.up.tackle || 0) * 0.05 : 0.35 + skill() * 0.4;
      if (Math.random() >= chance) return whiff();
      {
        ball.owner = null; o.stun = 0.7; o.noTouch = 0.5; o.windup = 0;
        ball.vx = (p.x < o.x ? 1 : -1) * 2 + (Math.random() - 0.5) * 2; ball.vz = (Math.random() - 0.5) * 4;
        fx.dust({ x: o.x, y: 0, z: o.z }, 0.7); cam.shake(0.18); excite = Math.max(excite, 0.3);
      }
    }
    function freeKick(teamId, x, z) {
      toast(container, 'FOUL · FREE KICK', 1300, 'red');
      const taker = teams[teamId].players.find((p) => p.role === 'attacker');
      ball.owner = null; Object.assign(ball, { x: clamp(x, -HL + 1, HL - 1), y: T.ballR, z: clamp(z, -HW + 1, HW - 1), vx: 0, vy: 0, vz: 0, curve: 0 });
      taker.x = ball.x - teams[teamId].dir * 0.8; taker.z = ball.z;
      for (const p of teams[1 - teamId].players) if (p.role !== 'keeper' && Math.hypot(p.x - ball.x, p.z - ball.z) < 6) { const a = Math.atan2(p.z - ball.z, p.x - ball.x); p.x = ball.x + Math.cos(a) * 6; p.z = ball.z + Math.sin(a) * 6; }
      ball.owner = taker; pause = 0.9;
      if (teamId === 0) ctl = taker;
    }

    // ---------- AI ----------
    function moveTo(p, tx, tz, dt, fast = false, slow = 1) {
      const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
      const sp = (fast ? T.sprint : T.speed) * speedMult(p) * (p.role === 'keeper' ? T.keeperSpeed / T.speed : 1) * slow;
      const k = d > 0.3 ? Math.min(1, d / 1.5) : 0;
      steer(p, d ? (dx / d) * sp * k : 0, d ? (dz / d) * sp * k : 0, dt);
    }
    function steer(p, wx, wz, dt) {
      p.vx += clamp(wx - p.vx, -T.accel * dt, T.accel * dt);
      p.vz += clamp(wz - p.vz, -T.accel * dt, T.accel * dt);
      if (Math.hypot(p.vx, p.vz) > 0.4) p.face = Math.atan2(p.vz, p.vx);
    }
    const faceTo = (p, x, z) => { p.face = Math.atan2(z - p.z, x - p.x); };
    function aiKeeper(p, dt) {
      const t = teams[p.team], gx = -t.dir * HL, lineX = -t.dir * (HL - 1.2);
      const o = ball.owner;
      // smother: a carrier who dribbles at the keeper gets closed down and robbed
      if (o && o.team !== p.team && Math.hypot(o.x - gx, o.z) < 9) {
        const d = Math.hypot(o.x - p.x, o.z - p.z);
        moveTo(p, o.x, o.z, dt, true);
        if (d < 1.15 && Math.random() < dt * T.smother * (p.team === 0 ? 0.6 : 0.6 + skill() * 0.6)) {
          ball.owner = p; keeperHold = 1; p.dive = 0.35; p.diveSide = Math.sign(o.z - p.z) || 1; o.stun = 0.4; o.windup = 0;
          toast(container, 'SAVE!', 900, 'gold'); fx.dust({ x: p.x, y: 0, z: p.z }, 0.6); excite = Math.max(excite, 0.6);
        }
        return;
      }
      const pred = L.predictCross(ball, lineX);
      let tx, tz;
      if (pred && pred.t < 1.6 && !ball.owner) { tx = lineX; tz = clamp(pred.z, -T.goalW / 2, T.goalW / 2); }
      else { // narrow the angle: stand on the ball-goal line, a little off the line
        const bx = ball.x - gx, bz = ball.z, d = Math.hypot(bx, bz) || 1, adv = clamp(d * 0.11, 1.0, 2.6);
        tx = gx + (bx / d) * adv; tz = clamp((bz / d) * adv, -T.goalW / 2 + 0.3, T.goalW / 2 - 0.3);
      }
      const rush = !ball.owner && Math.abs(ball.x - lineX) < 7 && Math.abs(ball.z) < 8 && Math.hypot(ball.vx, ball.vz) < 6;
      moveTo(p, rush ? ball.x : tx, rush ? ball.z : tz, dt, true);
      if (!rush && Math.hypot(p.vx, p.vz) < 2) faceTo(p, ball.x, ball.z);
      const d = Math.hypot(ball.x - p.x, ball.z - p.z), bs = Math.hypot(ball.vx, ball.vz);
      if (!ball.owner && ball.lastTouch !== p.team && d < T.keeperReach && ball.y < T.goalH + 0.3 && bs > 6 && !p.dive) {
        const corner = Math.abs(ball.z) > T.goalW / 2 - 0.9 ? 0.7 : 1, rocket = bs > 23 ? 0.8 : 1;
        const ks = p.team === 0 ? 0.6 : skill(); // the player's keeper is a fixed, fair bot
        if (Math.random() < (0.5 + ks * 0.45) * corner * rocket) {
          p.dive = 0.6; p.diveSide = Math.sign(ball.z - p.z) || 1;
          if (bs < 15) { ball.owner = p; keeperHold = 1; }
          else { ball.vx = -ball.vx * 0.35; ball.vz = ball.vz * 0.4 + (Math.random() - 0.5) * 8; ball.vy = 3.5; ball.curve = 0; ball.lastTouch = p.team; }
          toast(container, 'SAVE!', 1000, 'gold');
          fx.hitSpark({ x: ball.x, y: ball.y, z: ball.z }, { x: t.dir, y: 0.4, z: 0 }, 0xffffff);
          cam.shake(0.25); excite = Math.max(excite, 0.7);
        } else { p.dive = 0.6; p.diveSide = Math.sign(ball.z - p.z) || 1; } // beaten: dives anyway
      }
    }
    function aiPlayer(p, dt) {
      const t = teams[p.team], dir = t.dir, opp = teams[1 - p.team];
      if (p.role === 'keeper') return aiKeeper(p, dt);
      if (ball.owner === p) {
        if (p.windup > 0) { p.windup -= dt; p.vx *= 0.9; p.vz *= 0.9; if (p.windup <= 0) shoot(p, ...p.pending); return; }
        const goalX = dir * HL, dGoal = Math.hypot(goalX - p.x, p.z);
        const presser = opp.players.find((o) => o.role !== 'keeper' && Math.hypot(o.x - p.x, o.z - p.z) < 2.4);
        p.think = (p.think || 0) - dt;
        if (dGoal < 14 && p.think <= 0) {
          p.think = 0.4;
          if (Math.random() < 0.5 + skill() * 0.4) { // aim inside the post away from the keeper
            const k = opp.players[0], side = -Math.sign(k.z - p.z * 0.15 || (Math.random() - 0.5));
            p.windup = 0.16; p.pending = [0.75 + Math.random() * 0.25, side * (T.goalW / 2 - 0.55) + (Math.random() - 0.5) * (1.4 - skill()), (Math.random() - 0.5) * 0.8 * skill(), 0.12 + Math.random() * 0.2]; return;
          }
        }
        if (p.dodge > 0) { p.dodge -= dt; steer(p, Math.cos(p.dodgeDir) * T.sprint * speedMult(p), Math.sin(p.dodgeDir) * T.sprint * speedMult(p), dt); return; }
        if (presser && Math.random() < dt * (1.5 + skill() * 3)) {
          if (Math.random() < 0.5) return pass(p);
          const away = angDiff(Math.atan2(presser.z - p.z, presser.x - p.x), p.face) > 0 ? -1 : 1; // sidestep 70-90 deg away from the challenge
          p.dodge = 0.3; p.dodgeDir = p.face + away * (1.22 + Math.random() * 0.35); return;
        }
        moveTo(p, goalX, clamp(p.z * 0.9 + Math.sin(time * 1.3 + p.i) * 3, -HW + 2, HW - 2), dt, dGoal > 12);
        return;
      }
      const hasBall = ball.owner && ball.owner.team === p.team;
      if (hasBall) {
        if (p.team === 1 && p.role === 'support' && ball.x * dir > -6) { moveTo(p, dir * (HL - 4), -Math.sign(ball.z || 1) * 2.8, dt, true); return; } // bot support attacks the far post
        const ahead = p.role === 'attacker' ? 9 : 2, side = p.role === 'attacker' ? -Math.sign(ball.z || 1) * 6 : Math.sign(ball.z || 1) * 7;
        moveTo(p, clamp(ball.x + dir * ahead, -HL + 3, HL - 3), clamp(ball.z + side, -HW + 2, HW - 2), dt);
        return;
      }
      if (p.team === 0 && ctl && ctl.role !== 'keeper') { const mark = opp.players.find((o) => o.role === 'support') || opp.players[2]; moveTo(p, (mark.x + -dir * HL) / 2, mark.z * 0.8, dt); return; } // the human presses; his teammate marks, no double-team
      const presser = t.players.filter((x) => x.role !== 'keeper').sort((a, b) => Math.hypot(a.x - ball.x, a.z - ball.z) - Math.hypot(b.x - ball.x, b.z - ball.z))[0];
      if (presser === p) {
        moveTo(p, ball.x + ball.vx * 0.3, ball.z + ball.vz * 0.3, dt, true);
        if (ball.owner && p.tackleCool <= 0 && Math.hypot(ball.owner.x - p.x, ball.owner.z - p.z) < T.tackleR && Math.random() < dt * (0.8 + skill() * 3)) tackle(p);
      } else moveTo(p, (ball.x + -dir * HL) / 2, ball.z * 0.5, dt);
    }

    // ---------- Simulation ----------
    function goal(g) {
      const team = teams.find((t) => t.dir === g);
      team.score++; ball.scoredBy = team.id;
      scorer = lastKicker && lastKicker.team === team.id ? lastKicker : team.players[1];
      state = 'goal'; celebrate = 4.2; goalT = 0; orbitA = null; shootB.take(); passB.take(); // drop stale presses so the celebration is not skipped
      container.querySelectorAll('.gtoast, .pc-goal').forEach((e) => e.remove()); // nothing stacks on the goal callout
      const slam = document.createElement('div'); slam.className = 'pc-goal'; slam.style.setProperty('--c', KITS[team.id].css);
      slam.innerHTML = `GOAL!${lastShotCurve > 0.5 && team.id === 0 ? '<small>WHAT A CURLER!</small>' : ''}`;
      container.appendChild(slam); setTimeout(() => slam.remove(), 2000);
      cam.slowMo(1.1, 0.25); cam.shake(0.55); cam.kick(-5);
      s.post.flash(0xfff1d0, 0.3);
      excite = 1; waveT = 0.01; venue.crowd.U.uCheer.value = team.id === 0 ? -1 : 1;
      const gx = Math.sign(ball.x) * (HL + 0.5);
      fx.spawn('add', { x: gx, y: 1.2, z: ball.z, size: [0.5, 2.2], life: 0.25, color: [1.5, 1.4, 1.2], frame: 6, fadeIn: 0.01 });
      fx.confetti({ x: gx - Math.sign(ball.x) * 2, y: 2, z: ball.z }, 70);
      const kc = new THREE.Color(KITS[team.id].shirt);
      for (let k = 0; k < 7; k++) { // fireworks over the roofs
        const fxx = (Math.random() - 0.5) * 70, fz = -(HW + 8 + Math.random() * 10), fy = 26 + Math.random() * 10, d = 0.35 + k * 0.28;
        fx.spawn('add', { x: fxx, y: 17, z: fz, vy: (fy - 17) / d, size: 0.35, life: d, color: [3, 2.4, 1.6], frame: 1, stretch: 0.03 });
        const c = k % 2 ? [kc.r * 6, kc.g * 6, kc.b * 6] : [5, 4.4, 3];
        fx.spawn('add', { x: fxx, y: fy, z: fz, size: [2, 9], life: 0.4, color: c, frame: 1, delay: d, fadeIn: 0.01 });
        for (let i = 0; i < 40; i++) {
          const a = Math.random() * 6.283, b = Math.acos(Math.random() * 2 - 1), v = 9 + Math.random() * 5;
          fx.spawn('add', { x: fxx, y: fy, z: fz, vx: Math.sin(b) * Math.cos(a) * v, vy: Math.cos(b) * v, vz: Math.sin(b) * Math.sin(a) * v, size: 0.22, life: 1 + Math.random() * 0.6, color: c, color1: [c[0] * 0.3, c[1] * 0.2, c[2] * 0.1], frame: 7, stretch: 0.05, drag: 1.4, grav: 5, delay: d, fadeIn: 0.01 });
        }
      }
      for (const sx of [-1, 1]) fx.confetti({ x: sx * 20, y: 8, z: -(HW + 7) }, 50);
      ball.vx *= 0.5; ball.vz *= 0.5;
    }
    function netCollide() { // inside a goal: the net stops the ball and ripples
      const ax = Math.abs(ball.x);
      if (ax < HL || ax > HL + 3 || Math.abs(ball.z) > T.goalW / 2 + 0.3) return;
      const sx = Math.sign(ball.x), D = venue.nets.depth, sp = Math.hypot(ball.vx, ball.vy, ball.vz);
      const roof = T.goalH + (venue.nets.backH - T.goalH) * clamp((ax - HL) / D, 0, 1);
      let hit = false;
      if (ax > HL + D - T.ballR + 0.35 && ball.vx * sx > 0) { ball.x = sx * (HL + D - T.ballR + 0.35); ball.vx *= -0.12; hit = true; } // the ball sinks into the bulge
      if (Math.abs(ball.z) > T.goalW / 2 - T.ballR && ball.vz * Math.sign(ball.z) > 0) { ball.vz *= -0.15; hit = true; }
      if (ball.y > roof - T.ballR && ball.vy > 0) { ball.vy *= -0.1; hit = true; }
      if (hit && sp > 2) { ball.vx *= 0.5; ball.vz *= 0.5; venue.nets.hit(ball.x, ball.y, ball.z, clamp(sp / 20, 0.72, 0.85)); } // bulge ~0.5-0.6 m at the contact point
    }
    function celebrateStep(dt) {
      for (const t of teams) for (const p of t.players) {
        if (t.id === ball.scoredBy) {
          if (p === scorer) {
            const tx = Math.sign(p.x || 1) * (HL - 5), tz = clamp(p.z * 0.5 + Math.sign(p.z || 1) * 6, -HW + 3, HW - 3);
            if (goalT < 1.2 && Math.hypot(p.x - tx, p.z - tz) > 1) moveTo(p, tx, tz, dt, true); else { p.vx *= 0.9; p.vz *= 0.9; faceTo(p, camera.position.x, camera.position.z); }
          } else if (p.role !== 'keeper') { const sd = p.i > scorer.i ? 1.2 : -1.2; moveTo(p, scorer.x - Math.sin(scorer.face) * sd - Math.cos(scorer.face) * 0.4, scorer.z + Math.cos(scorer.face) * sd - Math.sin(scorer.face) * 0.4, dt, true); } // flank the scorer, never inside him
          else { p.vx *= 0.9; p.vz *= 0.9; }
        } else { p.vx *= 0.92; p.vz *= 0.92; }
      }
      stepPlayers(dt, false);
    }
    function fixedUpdate(step) {
      const dt = step * cam.timeScale;
      time += dt;
      venue.nets.update(dt, time);
      if (state === 'hub') { // attract mode: the home striker juggles near the centre spot
        const j = teams[0].players[1];
        j.x = -3; j.z = 3; j.vx = j.vz = 0; j.face = 0.35;
        const k = Math.abs(Math.sin(time * 3.1));
        ball.x = j.x + Math.cos(j.face) * 0.35 - 0.06; ball.z = j.z + Math.sin(j.face) * 0.35; ball.y = 0.3 + k * 1.1; ball.vx = 0;
        j.juggle = 1 - k;
        return;
      }
      if (state !== 'play' && state !== 'goal') return;
      if (state === 'goal') {
        celebrate -= dt; goalT += step;
        if (goalT > 1.5 && (shootB.take() || passB.take())) celebrate = 0;
        if (celebrate <= 0) { const conceded = ball.scoredBy === 0 ? 1 : 0; const tk = L.kickoff(teams, ball, conceded); if (conceded === 0) ctl = tk; state = 'play'; pause = 1; camSmooth = 0.8; trail.clear(); }
        celebrateStep(dt);
        L.stepBall(ball, dt); netCollide();
        return;
      }
      if (pause > 0) { pause -= dt; stepPlayers(dt, true); return; }
      const ev = L.tickClock(clock, dt, teams);
      if (ev === 'half') { toast(container, 'HALF TIME · SWITCH ENDS', 1800, 'gold'); L.kickoff(teams, ball, 1); ctl = teams[0].players[1]; pause = 2; camSmooth = 1.2; return; }
      if (ev === 'end') { toast(container, 'FULL TIME', 1500, 'gold'); return finish(); }
      // human control
      const H = human();
      if (!prog.lock) {
        switchT -= dt;
        const own = ball.owner && ball.owner.team === 0;
        if (own && ball.owner.role !== 'keeper') ctl = ball.owner;
        else if (!own && switchT <= 0) {
          switchT = 0.35;
          const near = H.players.filter((p) => p.role !== 'keeper').sort((a, b) => Math.hypot(a.x - ball.x, a.z - ball.z) - Math.hypot(b.x - ball.x, b.z - ball.z))[0];
          if (!ctl || ctl.role === 'keeper' || Math.hypot(near.x - ball.x, near.z - ball.z) < Math.hypot(ctl.x - ball.x, ctl.z - ball.z) - 1.5) ctl = near;
        }
      }
      if (ctl && ctl.stun <= 0) {
        const sp = (sprintB.down ? T.sprint : T.speed) * speedMult(ctl);
        steer(ctl, joy.x * sp, joy.y * sp, dt);
        if (ball.owner === ctl) {
          if (passB.take()) pass(ctl);
          if (shootB.down) { const pw = Math.min(1, shootB.heldFor / 0.9); powerEl.style.display = ''; powerFill.style.width = `${pw * 100}%`; ctl.charge = pw; }
          if (shootB.takeRelease()) {
            powerEl.style.display = 'none';
            const sw = shootB.swipe, dir = H.dir;
            const curve = clamp((sw.dy * dir) / 70, -1, 1); // swipe up/down while releasing bends the shot that way
            const lift = clamp((sw.dx * dir) / 120, 0, 1) + 0.1;
            shoot(ctl, ctl.charge || 0.3, ctl.z + joy.y * 4, curve, lift);
            ctl.charge = 0;
          }
        } else {
          shootB.takeRelease(); passB.take(); powerEl.style.display = 'none'; ctl.charge = 0;
          if (tackleB.take() && ctl.tackleCool <= 0) tackle(ctl);
        }
      }
      for (const t of teams) for (const p of t.players) if (p !== ctl && p.stun <= 0) aiPlayer(p, dt);
      stepPlayers(dt);
      if (ball.owner) {
        const o = ball.owner;
        if (o.role === 'keeper') {
          ball.x = o.x + Math.cos(o.face) * 0.32; ball.z = o.z + Math.sin(o.face) * 0.32; ball.y = 1.12; ball.vx = ball.vz = ball.vy = 0;
          keeperHold -= dt;
          if (keeperHold <= 0) { const t = teams[o.team]; const mate = t.players.find((m) => m.role === 'support'); const d = Math.hypot(mate.x - o.x, mate.z - o.z) || 1; kick(o, ((mate.x - o.x) / d) * 17, 4, ((mate.z - o.z) / d) * 17, 0, 0.8); }
        } else {
          ball.x += (o.x + Math.cos(o.face) * T.dribbleDist - ball.x) * Math.min(1, dt * 18);
          ball.z += (o.z + Math.sin(o.face) * T.dribbleDist - ball.z) * Math.min(1, dt * 18);
          ball.y = T.ballR; ball.vx = o.vx; ball.vz = o.vz; ball.vy = 0;
        }
      } else {
        L.stepBall(ball, dt);
        for (const t of teams) for (const p of t.players) {
          if (p.stun > 0 || (p.noTouch || 0) > 0) continue;
          const d = Math.hypot(ball.x - p.x, ball.z - p.z);
          if (d < T.controlR && ball.y < 1.2 && Math.hypot(ball.vx, ball.vz) < (p.role === 'keeper' ? 30 : 19)) {
            ball.owner = p; ball.lastTouch = p.team; ball.curve = 0;
            if (p.role === 'keeper') keeperHold = 1;
            break;
          }
        }
        for (const sx of [-1, 1]) for (const pz of [-T.goalW / 2, T.goalW / 2]) if (Math.hypot(ball.x - sx * HL, ball.z - pz) < 0.3 && ball.y < T.goalH) {
          ball.vx *= -0.6; ball.vz *= -0.6; cam.shake(0.3); toast(container, 'OFF THE POST!', 900); excite = Math.max(excite, 0.7);
          fx.hitSpark({ x: sx * HL, y: ball.y, z: pz }, { x: -sx, y: 0.3, z: 0 }, 0xffffff);
        }
      }
      const g = ball.owner && ball.owner.role === 'keeper' ? 0 : L.goalScored(ball); // a keeper's claim on the line is a save
      if (g) return goal(g);
      const out = L.outOfPlay(ball);
      if (out) {
        const to = 1 - (ball.lastTouch ?? 0);
        const x = out === 'end' ? Math.sign(ball.x) * (HL - 6) : clamp(ball.x, -HL + 1, HL - 1), z = out === 'side' ? Math.sign(ball.z) * (HW - 0.5) : 0;
        const taker = teams[to].players.filter((p) => p.role !== 'keeper').sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
        Object.assign(ball, { x, z, y: T.ballR, vx: 0, vy: 0, vz: 0, curve: 0, owner: taker });
        taker.x = x; taker.z = z - Math.sign(z || 1) * 0.6;
        pause = 0.8; trail.clear();
        if (to === 0) ctl = taker;
      }
    }
    function stepPlayers(dt, idle = false) {
      for (const t of teams) for (const p of t.players) {
        p.tackleCool -= dt; p.stun -= dt; p.noTouch = (p.noTouch || 0) - dt; p.kickT = (p.kickT || 0) - dt; p.lunge = (p.lunge || 0) - dt; p.dive = Math.max(0, (p.dive || 0) - dt);
        if (idle) { p.vx *= 0.85; p.vz *= 0.85; }
        if (p.stun > 0) { p.vx *= 0.9; p.vz *= 0.9; }
        if (p.lunge > 0) { p.vx *= 0.97; p.vz *= 0.97; }
        p.x = clamp(p.x + p.vx * dt, -HL - 2, HL + 2); p.z = clamp(p.z + p.vz * dt, -HW - 2, HW + 2);
      }
      const all = teams[0].players.concat(teams[1].players);
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
        const a = all[i], b = all[j], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
        if (d < 0.8 && d > 0) { const k = (0.8 - d) / d / 2; a.x -= dx * k; a.z -= dz * k; b.x += dx * k; b.z += dz * k; }
      }
    }

    // ---------- Animation: procedural run cycle, wind-up, strike, slide, dive, celebrations ----------
    function pose(p, t, dt) {
      const { mesh: m, b, rest } = p.rig;
      const sp = Math.hypot(p.vx, p.vz), run = Math.min(1, sp / 8.5), keeper = p.role === 'keeper';
      p.ph = (p.ph || 0) + dt * (sp > 0.4 ? 3.2 + sp * 1.15 : 0);
      const turn = angDiff(p.face, p.pf ?? p.face) / Math.max(dt, 1e-3); p.pf = p.face;
      p.turn = (p.turn || 0) + (clamp(turn, -6, 6) - (p.turn || 0)) * 0.15;
      const ph = p.ph, s1 = Math.sin(ph), c1 = Math.cos(ph), A = 0.1 + run * 0.9;
      // base: run / idle
      let thL = -s1 * A, thR = s1 * A, shL = 0.12 + run * (0.25 + 1.25 * Math.max(0, c1)), shR = 0.12 + run * (0.25 + 1.25 * Math.max(0, -c1));
      let uL = s1 * A * 0.85, uR = -s1 * A * 0.85, zL = 0.12 + run * 0.08, zR = -0.12 - run * 0.08, fL = -(0.25 + run * 1.15), fR = fL;
      let spine = 0.05 + run * 0.32 + Math.sin(t * 2 + p.i) * 0.015 * (1 - run), twist = -s1 * 0.22 * run, head = 0, hipY = rest[0].y + (Math.abs(c1) * 0.07 - 0.05) * run, hipTwist = s1 * 0.14 * run;
      let mx = 0, mz = clamp(-p.turn * 0.07 * run, -0.32, 0.32), my = 0;
      if (keeper && sp < 3 && !(ball.owner === p)) { // set position: crouched, gloves ready
        thL = thR = -0.45; shL = shR = 0.85; spine = 0.32; hipY -= 0.12; uL = uR = -0.55; zL = 0.5; zR = -0.5; fL = fR = -0.75; head = -0.15;
        thL += s1 * 0.25 * Math.min(1, sp); thR -= s1 * 0.25 * Math.min(1, sp);
      }
      if (keeper && ball.owner === p) { uL = uR = -1.05; zL = 0.12; zR = -0.12; fL = fR = -1.0; spine = 0.12; }
      if (p.juggle !== undefined && state === 'hub' && p.role === 'attacker' && p.team === 0) { const k = p.juggle; thR = -0.2 - k * 0.9; shR = 0.3 + k * 0.6; uL = -0.2; zL = 0.45; zR = -0.45; spine = 0.08; head = 0.35; }
      const charge = p.charge > 0 ? p.charge : p.windup > 0 ? 0.8 : 0;
      if (charge > 0) { thR = 0.35 + charge * 0.55; shR = 0.5 + charge * 1.0; thL = -0.15; shL = 0.25; spine = 0.18; zL = 0.55 + charge * 0.3; zR = -0.65; uL = -0.35; uR = 0.3; twist = -0.25 * charge; }
      if (p.kickT > 0) { // strike and follow-through
        const k = 1 - p.kickT / 0.28, pw = p.kickPow ?? 0.6, sw = ease(k * 2.6);
        thR = 0.8 * pw + (-1.25 * (0.55 + pw * 0.45) - 0.8 * pw) * sw; shR = (1.2 - 1.15 * ease(k * 3.2)) * pw + 0.1;
        thL = 0.12; shL = 0.25; spine = -0.12 * pw; zL = 0.9 * pw; zR = -0.7 * pw; uL = -0.45 * pw; uR = 0.35; twist = 0.3 * pw * sw;
      }
      if (p.lunge > 0) { // slide tackle: lean back, lead leg out
        const k = Math.sin(clamp(1 - p.lunge / 0.5, 0, 1) * Math.PI);
        mx = -1.0 * k; my = -0.15 * k; thR = -1.2 * k; shR = 0.05; thL = 0.2 * k; shL = 1.6 * k; uL = 0.6 * k; uR = 0.6 * k; zL = 0.9 * k; zR = -0.9 * k; spine = 0.4 * k; head = 0.3 * k;
      }
      if (p.stun > 0 && !(p.lunge > 0)) { spine = 0.6; zL = 1.3 + Math.sin(t * 20) * 0.3; zR = -1.3 - Math.cos(t * 20) * 0.3; mx = 0.22; head = 0.3; }
      if (p.dive > 0) { // keeper dive: full stretch, gloves first
        const k = Math.sin(clamp(1 - p.dive / 0.6, 0, 1) * Math.PI * 0.5 + 0.0), side = p.diveSide || 1;
        const lx = Math.cos(Math.PI / 2 - p.face); // dot of the model's +x axis with world z
        const toLeft = side * lx > 0 ? 1 : -1;
        mz = -toLeft * 1.35 * k; my = 0.35 * Math.sin(k * Math.PI * 0.9);
        uL = uR = -0.2; zL = 2.7 * k; zR = -2.7 * k; fL = fR = -0.1; thL = -0.2 * toLeft; thR = 0.2 * toLeft; shL = shR = 0.2; spine = 0.05;
      }
      if (state === 'goal') {
        const mine = p.team === ball.scoredBy;
        if (mine && p === scorer && goalT < 1.2) { zL = 1.5; zR = -1.5; uL = uR = 0.1; fL = fR = -0.1; spine = 0.25; } // airplane run
        else if (mine && p !== scorer && sp < 2.5 || mine && p === scorer) { const j = Math.abs(Math.sin(t * 7 + p.i)); zL = 2.7; zR = -2.7; uL = uR = -0.1 * j; fL = fR = -0.4; my = j * 0.32; thL = thR = -0.2 * j; shL = shR = 0.6 * j; spine = -0.1; head = -0.2; }
        else if (!mine && sp < 2.5 && p.i % 2) { uL = uR = -2.5; zL = 0.55; zR = -0.55; fL = fR = -2.2; head = 0.55; spine = 0.3; } // hands on head, chin down
        else if (!mine && sp < 2.5) { spine = 0.95; head = 0.2; thL = thR = -0.35; shL = shR = 0.55; hipY -= 0.08; uL = uR = -0.75; zL = 0.15; zR = -0.15; fL = fR = -0.25; } // bent over, hands on knees
      }
      m.position.set(p.x, my, p.z); m.rotation.set(mx, Math.PI / 2 - p.face, mz);
      b.hips.position.y = hipY; b.hips.rotation.set(0, hipTwist, 0);
      b.spine.rotation.set(spine, twist, 0); b.head.rotation.set(head - spine * 0.45, -twist * 0.6, 0);
      b.thighL.rotation.set(thL, 0, 0.03); b.thighR.rotation.set(thR, 0, -0.03); b.shinL.rotation.x = shL; b.shinR.rotation.x = shR;
      b.uArmL.rotation.set(uL, 0, zL); b.uArmR.rotation.set(uR, 0, zR); b.fArmL.rotation.x = fL; b.fArmR.rotation.x = fR;
      // footstep dust when sprinting
      if (run > 0.85 && Math.floor(ph / Math.PI) !== p.step) { p.step = Math.floor(ph / Math.PI); if (Math.random() < 0.5) fx.spawn('alpha', { x: p.x, y: 0.12, z: p.z, vx: -p.vx * 0.1, vy: 0.4, vz: -p.vz * 0.1, size: [0.25, 0.9], life: 0.6, color: [0.5, 0.48, 0.4], alpha: 0.22, drag: 2, frame: 0 }); }
    }

    // ---------- Camera ----------
    const camP = new THREE.Vector3(-3, 2.5, 9.5), camV = new THREE.Vector3(), lookP = new THREE.Vector3(), lookV = new THREE.Vector3(), tP = new THREE.Vector3(), tL = new THREE.Vector3();
    let camSmooth = 0.5, fov = 46, orbitA = null, dbgCam = null;
    function updateCamera(dt) {
      let smooth = camSmooth, wantFov = 44;
      camSmooth = Math.max(0.42, camSmooth - dt * 0.4);
      if (state === 'hub' || state === 'over') {
        const a = time * 0.09, j = teams[0].players[1];
        tP.set(j.x + Math.sin(a) * 6.5, 1.9 + Math.sin(a * 0.7) * 0.5, j.z + Math.cos(a) * 6.5);
        tL.set(j.x, 1.1, j.z); // look past the juggler so he sits right of the menu
        const rx = Math.cos(a), rz = -Math.sin(a); tL.x -= rx * 5.6; tL.z -= rz * 5.6;
        wantFov = 50; smooth = 0.6;
      } else if (state === 'goal' && goalT < 1.3) { // push in on the net
        const gx = Math.sign(ball.x || 1) * HL;
        tP.set(gx - Math.sign(gx) * 7.5, 2.6, clamp(ball.z, -4, 4) + 6.5); tL.set(gx + Math.sign(gx) * 1.2, 1.1, ball.z * 0.6);
        smooth = 0.35; wantFov = 40;
      } else if (state === 'goal' && scorer) { // orbit the celebrating scorer
        const cut = orbitA === null;
        if (cut) orbitA = Math.atan2(-scorer.x, HW + 10 - scorer.z) + 0.4; // start on the broadcast side of the scorer
        const a = orbitA + (goalT - 1.3) * 0.45;
        tP.set(scorer.x + Math.sin(a) * 5.2, 1.9, scorer.z + Math.cos(a) * 5.2); tL.set(scorer.x, 1.25, scorer.z);
        if (cut) { camP.copy(tP); lookP.copy(tL); camV.set(0, 0, 0); lookV.set(0, 0, 0); } // hard cut: no pan across empty grass
        smooth = 0.4; wantFov = 40;
      } else { // broadcast: low and close, leaning toward the goal the player attacks
        const d = teams[0].dir, carrier = ball.owner && ball.owner.team === 0;
        const fx0 = ctl && state === 'play' ? ball.x * 0.7 + ctl.x * 0.3 : ball.x, fz0 = ctl && state === 'play' ? ball.z * 0.7 + ctl.z * 0.3 : ball.z;
        const ax = clamp(fx0 + d * (carrier ? 3 : 1), -HL + 7, HL - 7);
        tP.set(ax - d * 1.5, 6.3, clamp(fz0 * 0.55, -9, 7) + 10.8);
        tL.set(clamp(fx0 + d * (carrier ? 3.5 : 1.5), -HL + 3, HL - 3), 0.5, fz0 * 0.75 - 2.2);
      }
      if (dbgCam) { tP.set(...dbgCam[0]); tL.set(...dbgCam[1]); smooth = 0.05; }
      springFollow(camP, tP, camV, smooth, dt); springFollow(lookP, tL, lookV, smooth * 0.7, dt);
      camera.position.copy(camP); camera.lookAt(lookP);
      fov += (wantFov - fov) * Math.min(1, dt * 3);
      if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
    }

    // ---------- Render ----------
    const m4 = new THREE.Matrix4(), q0 = new THREE.Quaternion(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), axis = new THREE.Vector3();
    let lastBoard = '', lastReal = performance.now();
    function update(realDt) { cam.update(realDt); }
    function render() {
      const now = performance.now(), rdt = Math.min(0.05, (now - lastReal) / 1000); lastReal = now;
      const dt = rdt * cam.timeScale;
      let bi = 0;
      for (const t of teams) for (const p of t.players) {
        pose(p, time, dt);
        m4.compose(v1.set(p.x, 0.02, p.z), q0.identity(), v2.set(1.3, 1, 1.3)); blobs.setMatrixAt(bi++, m4);
      }
      const bh = Math.max(0, ball.y - T.ballR), bs = 0.7 / (1 + bh * 0.6);
      m4.compose(v1.set(ball.x, 0.021, ball.z), q0.identity(), v2.set(bs, 1, bs)); blobs.setMatrixAt(bi, m4);
      blobs.instanceMatrix.needsUpdate = true;
      ballMesh.position.set(ball.x, ball.y, ball.z);
      const gv = Math.hypot(ball.vx, ball.vz);
      if (gv > 0.05) { axis.set(ball.vz, 0, -ball.vx).normalize(); ballMesh.rotateOnWorldAxis(axis, (gv * dt) / T.ballR); }
      if (!ball.owner && Math.hypot(gv, ball.vy) > 11 && (state === 'play' || state === 'goal')) trail.push(ballMesh.position);
      const showMark = !!ctl && state === 'play';
      marker.position.y = -50; // hidden by moving it away (not .visible) so its shader is compiled while the menu is up
      if (showMark) {
        marker.position.set(ctl.x, 0.03, ctl.z); marker.rotation.y = Math.PI / 2 - ctl.face; marker.scale.setScalar(1 + Math.sin(time * 6) * 0.06);
        const c = ctl.charge || 0; markMat.color.setRGB(0.35 + c * 2.2, 2.2 - c * 1.2, 0.8 - c * 0.6);
      }
      // crowd + boards + screen
      excite += ((state === 'goal' ? 1 : 0.1) - excite) * Math.min(1, rdt * (excite > 0.15 ? 0.6 : 2));
      const U = venue.crowd.U; U.uTime.value = time; U.uExcite.value = excite;
      if (waveT > 0) { waveT += rdt; if (waveT > 6) { waveT = -1; U.uCheer.value = 0; } }
      U.uWaveT.value = waveT;
      venue.boards.tex.offset.x = (venue.boards.tex.offset.x + rdt * 0.02) % 1;
      venue.boards.mat.color.setScalar(1.55 + (state === 'goal' ? Math.max(0, Math.sin(time * 14)) * 1.5 : 0));
      const mm = Math.floor(clock.t / 60), ss = Math.floor(clock.t % 60), clk = `${clock.half === 1 ? '1ST' : '2ND'} ${mm}:${String(ss).padStart(2, '0')}`;
      venue.screen(teams[0].score, teams[1].score, state === 'hub' ? 'TONIGHT · 3V3' : clk, state === 'goal' ? 'GOAL!' : '');
      updateCamera(rdt);
      followSun(lookP.x, 0, lookP.z);
      fx.update(dt);
      s.render();
      if (state === 'play' || state === 'goal') {
        const key = `${teams[0].score}|${teams[1].score}|${clk}`;
        if (key !== lastBoard) {
          lastBoard = key;
          boardEl.innerHTML = `<span class="pc-board"><span class="pc-team" style="--c:${KITS[0].css}">${KITS[0].name}</span><span class="pc-score">${teams[0].score}</span><span class="pc-score" style="padding:0 1px;opacity:.55;font-size:18px">:</span><span class="pc-score">${teams[1].score}</span><span class="pc-team" style="--c:${KITS[1].css}">${KITS[1].name}</span><span class="pc-clock">${clk}</span></span>`;
        }
      }
    }

    L.kickoff(teams, ball, 0); ball.owner = null;
    hub();
    camera.position.copy(camP); camera.lookAt(0, 0, 0);
    await s.prewarm(); // every program for the post target now, so the first goal or kickoff never stalls on a shader
    const loop = startLoop({ fixedUpdate, update, render });
    return {
      pause: () => loop.pause(),
      resume: () => { loop.resume(); lastReal = performance.now(); },
      destroy() { loop.stop(); closePanel(); joy.destroy(); shootB.destroy(); passB.destroy(); sprintB.destroy(); tackleB.destroy(); hud.destroy(); style.remove(); s.dispose(); },
      test: {
        start: startRun,
        end: () => { if (state === 'play' || state === 'goal') finish(); },
        get state() { return state; },
        get world() { return { ball, teams, ctl, fans: venue.crowd.count }; },
        set cam(v) { dbgCam = v; }, // dev screenshots: [[x,y,z],[lookX,lookY,lookZ]] or null
      },
    };
  },
};
