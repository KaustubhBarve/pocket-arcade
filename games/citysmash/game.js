// City Smash: fly over a block city and wreck it while defenders fight back. Landscape, 3D.
import { createScene, toScreen, THREE } from '../../lib/scene3d.js';
import { startLoop } from '../../lib/loop.js';
import { createJoystick, createButton, createDrag } from '../../lib/controls.js';
import { createHud, panel, wire, toast, floatText, difficultyHtml, upgradeRow, hint } from '../../lib/hud.js';
import { skyShader, envFromSky, sunShadows, stdMat, pbrTex, canvasTex, shade } from '../../lib/look.js';
import { createFx3D } from '../../lib/fx3d.js';
import { createCamFx, springFollow } from '../../lib/camfx.js';
import { clamp } from '../../lib/vec.js';
import * as L from './logic.js';
import * as M from './models.js';
import { buildWorld, streetLine, GROUND } from './city.js';

const T = L.TUNING, B = T.block;
const TIER_NAMES = ['POLICE', 'HELICOPTERS', 'TANKS', 'JETS'];
const CSS = `
.cs-root [data-q=hub] .gpanel { padding: 12px 16px; }
.cs-root [data-q=hub] .gpanel h2 { font-size: 26px; margin: 0 0 4px; }
.cs-root [data-q=hub] .gpanel h3 { margin: 6px 0 4px; }
.cs-root [data-q=hub] .stat { padding: 2px 0; }
.cs-root [data-q=hub] .pick { grid-template-columns: 1fr 1fr; }
.cs-root [data-q=hub] .pick button { min-height: 44px; padding: 3px; }
.cs-root [data-q=hub] .uprow { padding: 1px 0; }
.cs-root [data-q=hub] .gpanel-btns { margin-top: 8px; }
.cs-root [data-q=hub] .note { color: #9aa3c7; font-size: 12px; margin: 6px 0 0; }
.cs-top { display: flex; align-items: center; gap: 8px; justify-content: center; }
.cs-pct { font: 900 26px/1 system-ui, sans-serif; color: #fff; text-shadow: 0 2px 8px #000a; min-width: 74px; text-align: right; }
.cs-goal { width: 170px; height: 10px; border-radius: 6px; background: #0008; box-shadow: inset 0 0 0 1px #fff3; position: relative; overflow: hidden; }
.cs-goal > i { position: absolute; inset: 0 auto 0 0; background: linear-gradient(90deg, #ffb703, #ff5a1f); box-shadow: 0 0 12px #ff8a00; }
.cs-side { position: absolute; left: calc(70px + env(safe-area-inset-left)); top: calc(10px + env(safe-area-inset-top)); width: 150px; font: 700 10px/1 system-ui, sans-serif; letter-spacing: 1.5px; color: #e8ecff; text-shadow: 0 1px 3px #000; }
.cs-side .lbl { display: flex; justify-content: space-between; margin: 6px 0 3px; }
.cs-bar { height: 8px; border-radius: 5px; background: #0008; box-shadow: inset 0 0 0 1px #fff2; overflow: hidden; }
.cs-bar > i { display: block; height: 100%; width: 100%; transform-origin: left; }
.cs-cross { position: absolute; left: 50%; top: 50%; width: 22px; height: 22px; margin: -11px 0 0 -11px; border-radius: 50%; border: 2px solid #ffffffb0; box-shadow: 0 0 6px #0008; pointer-events: none; transition: border-color .15s, transform .15s; }
.cs-cross.on { border-color: #ff4d3a; transform: scale(1.35); }
.cs-edge { position: absolute; left: 0; top: 0; width: 0; height: 0; margin: -14px 0 0 -12px; border-left: 12px solid transparent; border-right: 12px solid transparent; border-bottom: 22px solid #ffc14d; filter: drop-shadow(0 0 8px #ff8a00); pointer-events: none; display: none; }
.cs-root .gtoast.cs-td { top: 8%; font-size: 18px; padding: 5px 14px; }
.cs-arrow { position: absolute; left: 50%; top: 50%; width: 0; height: 0; margin-left: -16px; border-left: 16px solid transparent; border-right: 16px solid transparent; border-bottom: 26px solid #ff3b30; filter: drop-shadow(0 0 6px #ff0000); opacity: 0; transition: opacity .9s ease-out; pointer-events: none; }
`;

export default {
  id: 'citysmash',
  async mount(container, ctx) {
    const coarse = matchMedia('(pointer:coarse)').matches;
    const s = createScene(container, { fov: 68, far: 1700, fog: [160, 1350], post: { quality: coarse ? 'mid' : 'high', bloom: { strength: 0.7, threshold: 1, radius: 0.8 }, grade: { saturation: 1.12, contrast: 1.08, warmth: 0.14 }, vignette: 0.4, exposure: 1.0 } });
    // A CPU (software) WebGL renderer cannot keep up with the full stack: lowest tier, no sun shadows.
    const gl = s.renderer.getContext(), dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const soft = /swiftshader|llvmpipe|software/i.test(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '');
    if (soft) s.post.set({ quality: 'low' });
    skyShader(s, { time: 17.5, clouds: 0.45, haze: 1.1 });
    await s.idle(); // yield: keep context creation, env baking and world building in separate short tasks
    envFromSky(s);
    await s.idle();
    s.hemi.intensity *= 0.45;
    const followSun = soft ? () => {} : sunShadows(s, { extent: 85, far: 420, hq: true });
    const fx = createFx3D(s, { maxAdd: 1600, maxAlpha: 800, maxDebris: 60, trails: 4, lights: 2, ground: GROUND });
    const cam = createCamFx(s, { angle: 0.04, offset: 0.5 });
    const { scene, camera } = s;
    container.classList.add('cs-root');
    const style = document.createElement('style'); style.textContent = CSS; container.appendChild(style);
    const prog = Object.assign({ coins: 0, up: {}, done: 0, challenge: 0 }, ctx.progress);
    let difficulty = ctx.difficulty;
    const save = () => ctx.onProgress(prog);
    save();

    let city = L.buildCity(9);
    const W = buildWorld(s, city), { blocks: blockMesh, heatAttr, size, mid, lines } = W;
    await s.idle();
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), e = new THREE.Euler(), col = new THREE.Color(), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
    const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
    const inst = (geo, mat, n, cast = true) => { const m = new THREE.InstancedMesh(geo, mat, n); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.castShadow = cast; m.receiveShadow = true; m.count = 0; scene.add(m); return m; };
    const put = (m, i, x, y, z, ry = 0, rx = 0, rz = 0, s1 = 1, s2 = s1, s3 = s1) => { m4.compose(v.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz, 'YXZ')), sc.set(s1, s2, s3)); m.setMatrixAt(i, m4); };
    const hdr = (hex, k) => new THREE.Color(hex).multiplyScalar(k);

    // ---------- Blocks: matrices + dirty ranges (only changed instances are uploaded) ----------
    const heat = heatAttr.array, hot = new Set();
    let dMin = Infinity, dMax = -1, hMin = Infinity, hMax = -1;
    const mark = (i) => { if (i < dMin) dMin = i; if (i > dMax) dMax = i; };
    const markH = (i) => { if (i < hMin) hMin = i; if (i > hMax) hMax = i; };
    const homeOf = (i, out) => { const bl = city.blocks[i]; return out.set(bl.i * B + B / 2, bl.k * B + B / 2 + GROUND, bl.j * B + B / 2); };
    function resetBlocks() {
      city.blocks.forEach((bl, i) => { m4.makeScale(B, B, B).setPosition(homeOf(i, v)); blockMesh.setMatrixAt(i, m4); });
      heat.fill(0); hot.clear();
      blockMesh.instanceMatrix.clearUpdateRanges(); blockMesh.instanceMatrix.needsUpdate = true;
      heatAttr.clearUpdateRanges(); heatAttr.needsUpdate = true;
      dMin = hMin = Infinity; dMax = hMax = -1;
    }
    const hideProps = (i) => W.props.hide(i);
    const hideBlock = (i) => { blockMesh.setMatrixAt(i, ZERO); mark(i); hideProps(i); if (heat[i]) { heat[i] = 0; markH(i); } };
    function flush() {
      if (dMax >= 0) { const a = blockMesh.instanceMatrix; a.clearUpdateRanges(); a.addUpdateRange(dMin * 16, (dMax - dMin + 1) * 16); a.needsUpdate = true; dMin = Infinity; dMax = -1; }
      if (hMax >= 0) { heatAttr.clearUpdateRanges(); heatAttr.addUpdateRange(hMin, hMax - hMin + 1); heatAttr.needsUpdate = true; hMin = Infinity; hMax = -1; }
    }
    const voxel = (x, y, z) => L.cell(city, Math.floor(x / B), Math.floor(z / B), Math.floor((y - GROUND) / B));
    const losV = new THREE.Vector3();
    // Share of the way from `from` to `to` that is clear of standing blocks (1 = fully clear).
    const occlude = (from, to) => { const span = from.distanceTo(to); for (let t = 1; t < span; t += 0.8) { losV.copy(from).lerp(to, t / span); if (voxel(losV.x, losV.y, losV.z) >= 0) return Math.max(0, (t - 1.2) / span); } return 1; };

    // ---------- Debris: fixed ring of 400 chunks (GCS-3), colour written once at spawn ----------
    // Two kinds share the 400-piece cap (GCS-3): concrete stones and facade chunks that still show their windows.
    const rubbleMat = stdMat(s, 0xffffff, { tex: pbrTex(s, 'concrete', { repeat: [0.5, 0.5], seed: 5 }), rough: 0.85, metal: 0.1, flatShading: true });
    const chunkMat = stdMat(s, 0xffffff, { tex: pbrTex(s, 'facade', { color: 0xd8d2c8, lit: 0.42, cols: 4, rows: 6, seed: 3, size: 512, repeat: [0.25, 1 / 6] }), rough: 1, glow: 0.8 });
    const kinds = [inst(M.rubbleGeo(), rubbleMat, T.maxDebris / 2), inst(new THREE.BoxGeometry(1, 1, 1), chunkMat, T.maxDebris / 2)].map((mesh) => {
      mesh.setColorAt(0, col.set(0xffffff));
      return { mesh, ring: { next: 0, count: 0 }, D: Array.from({ length: T.maxDebris / 2 }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, wx: 0, wy: 0, s: 1, rest: 0 })), dirty: false };
    });
    function piece(x, y, z, vx, vy, vz, size, color) {
      const K = kinds[Math.random() < 0.25 ? 1 : 0], i = L.debrisSlot(K.ring, T.maxDebris / 2), p = K.D[i];
      Object.assign(p, { x, y, z, vx, vy, vz, s: size, rest: 0, rx: Math.random() * 6, ry: Math.random() * 6, wx: (Math.random() - 0.5) * 12, wy: (Math.random() - 0.5) * 12 });
      K.mesh.setColorAt(i, col.set(color).multiplyScalar(R(0.7, 1))); K.dirty = true;
    }
    const MOUND = 360, moundRing = { next: 0, count: 0 };
    const moundR = inst(M.rubbleGeo(), rubbleMat, MOUND), moundF = inst(new THREE.BoxGeometry(1, 1, 1), chunkMat, MOUND);
    moundR.setColorAt(0, col.set(0xffffff)); moundF.setColorAt(0, col.set(0xffffff));
    function stepDebris(dt) {
      for (const K of kinds) for (let i = 0; i < K.ring.count; i++) {
        const p = K.D[i];
        if (p.rest > 1) continue;
        p.vy -= 26 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rx += p.wx * dt; p.ry += p.wy * dt;
        const fl = GROUND + p.s * 0.4;
        if (p.y < fl) { p.y = fl; p.vy *= -0.3; p.vx *= 0.55; p.vz *= 0.55; p.wx *= 0.5; p.wy *= 0.5; if (Math.abs(p.vy) < 1.2) p.rest += dt * 4; }
      }
    }
    function drawDebris() {
      for (const K of kinds) {
        for (let i = 0; i < K.ring.count; i++) {
          const p = K.D[i];
          if ((p.x - camera.position.x) ** 2 + (p.y - camera.position.y) ** 2 + (p.z - camera.position.z) ** 2 < 9) K.mesh.setMatrixAt(i, ZERO);
          else if (K === kinds[1]) put(K.mesh, i, p.x, p.y, p.z, p.ry, p.rx, 0, p.s * 1.3, p.s * 1.3, p.s * 0.3); // a broken wall panel, windows and all
          else put(K.mesh, i, p.x, p.y, p.z, p.ry, p.rx, 0, p.s, p.s * 0.7, p.s * 1.1);
        }
        K.mesh.count = K.ring.count; K.mesh.instanceMatrix.needsUpdate = true;
        if (K.dirty) { K.mesh.instanceColor.needsUpdate = true; K.dirty = false; }
      }
    }

    // ---------- Effects helpers (fx3d billboards) ----------
    const R = (a, b) => a + Math.random() * (b - a);
    let boomBudget = 3;
    const boom = (p, k) => { // full explosions are rationed: a burst of them is a smoke wall that costs a lot of fill
      if (boomBudget >= 1) { boomBudget--; fx.explosion(p, k); return; }
      fx.spawn('add', { x: p.x, y: p.y, z: p.z, size: [2 * k, 5 * k], life: 0.2, color: [5, 2.6, 1], frame: 6, fadeIn: 0.01 });
      fx.hitSpark(p, tmp2.set(0, 1, 0), 0xffa040);
    };
    const glass = (x, y, z, vx, vz, n) => { for (let k = 0; k < n; k++) fx.spawn('add', { x, y, z, vx: vx + R(-6, 6), vy: R(1, 8), vz: vz + R(-6, 6), size: R(0.18, 0.38), life: R(0.9, 1.6), color: [1.6, 2.4, 3.2], color1: [0.4, 0.6, 0.9], frame: 4, grav: 20, drag: 0.4, spin: R(-14, 14), bounce: true, fadeIn: 0.01 }); };
    const puff = (x, y, z, s0, s1, life, a = 0.55, vy = 1.5, spread = 2) => fx.spawn('alpha', { x, y, z, vx: R(-spread, spread), vy: R(0.2, vy), vz: R(-spread, spread), size: [s0, s1], life, color: [0.5, 0.46, 0.41], color1: [0.62, 0.58, 0.53], alpha: a, drag: 1.4, frame: 0, spin: R(-0.5, 0.5), fadeIn: 0.1 });
    function breakFx(bl, vx, vy, vz, heavy, n) {
      const c = city.buildings[bl.b].color, x = bl.i * B + B / 2, y = bl.k * B + B / 2 + GROUND, z = bl.j * B + B / 2;
      for (let k = 0; k < (heavy ? 3 : 1); k++) piece(x + R(-1, 1), y + R(-1, 1), z + R(-1, 1), vx + R(-7, 7), vy + R(0, 6), vz + R(-7, 7), R(0.45, 1.1), c);
      if (n % 3 === 0) glass(x, y, z, vx * 0.3, vz * 0.3, heavy ? 5 : 2);
      if (n % 7 === 0) puff(x, y, z, 1.5, 6, R(1.2, 2), 0.45);
    }

    // ---------- Hero ----------
    const hero = new THREE.Group(); scene.add(hero);
    const heroBody = new THREE.Mesh(M.heroGeo(), stdMat(s, 0xffffff, { vertexColors: true, rough: 0.42, metal: 0.2, rim: 0x6fc8ff, rimPower: 2.4 }));
    hero.add(heroBody);
    const capeGeo = new THREE.PlaneGeometry(0.72, 1.45, 5, 12).translate(0, -0.725, 0);
    const capeBase = capeGeo.attributes.position.array.slice();
    const cape = new THREE.Mesh(capeGeo, stdMat(s, 0xb0101c, { rough: 0.7, side: THREE.DoubleSide }));
    cape.position.set(0, 0.74, -0.24); hero.add(cape);
    shade(hero, true, false);
    const eyes = new THREE.Mesh(M.merge([M.P(new THREE.SphereGeometry(0.05, 8, 6), 0xffffff, -0.08, 1.08, 0.2), M.P(new THREE.SphereGeometry(0.05, 8, 6), 0xffffff, 0.08, 1.08, 0.2)]), new THREE.MeshBasicMaterial({ color: hdr(0xff3020, 8) }));
    eyes.visible = false; hero.add(eyes);
    const softTex = canvasTex(s, 128, 128, (g, w) => { const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.18, 'rgba(255,255,255,0.45)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.1)'); gr.addColorStop(0.75, 'rgba(255,255,255,0.02)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, w); });
    const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, color: hdr(0x6fb8ff, 1.4), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.5 }));
    aura.scale.setScalar(6); hero.add(aura);
    hero.scale.setScalar(1.35);
    const trailA = fx.trail({ width: 0.3, color: 0x7fd0ff, glow: 2.5, life: 0.35 }), trailB = fx.trail({ width: 0.3, color: 0x7fd0ff, glow: 2.5, life: 0.35 });

    // Laser beam: white-hot core + red additive glow.
    const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true).translate(0, 0.5, 0);
    const beamCore = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: hdr(0xffd0c0, 7) }));
    const beamGlow = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: hdr(0xff2a1a, 2.4), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    beamCore.visible = beamGlow.visible = false; scene.add(beamCore, beamGlow);

    // ---------- Civilian cars ----------
    const CARS = 46;
    const carMesh = inst(M.carGeo(), stdMat(s, 0xffffff, { vertexColors: true, rough: 0.32, metal: 0.45, env: 1.6 }), CARS);
    const carCols = [0xc0161e, 0xe8e8e8, 0x1d4ed8, 0x111111, 0xf2b705, 0x2f7d4a, 0x8a8f98, 0xff7a1a];
    const cars = Array.from({ length: CARS }, (_, i) => ({ axis: i % 2 ? 'x' : 'z', line: lines[i % lines.length], lane: Math.random() < 0.5 ? -1 : 1, t: Math.random() * size, sp: R(9, 14), alive: true, back: 0 }));
    cars.forEach((c, i) => carMesh.setColorAt(i, col.set(carCols[i % carCols.length])));
    carMesh.count = CARS;
    const carPos = (c, out) => (c.axis === 'z' ? out.set(c.line + c.lane * 2.3, 0, c.t) : out.set(c.t, 0, c.line - c.lane * 2.3));
    function wreckCar(c) {
      if (!c.alive) return;
      c.alive = false; c.back = R(8, 14);
      carPos(c, tmp2); tmp2.y = 1;
      boom(tmp2, 0.8); addChaos(5);
      for (let k = 0; k < 4; k++) piece(tmp2.x, 1.2, tmp2.z, R(-8, 8), R(4, 10), R(-8, 8), R(0.3, 0.7), carCols[k % 8]);
    }

    // ---------- Defenders + projectiles ----------
    const DMAX = T.maxDefenders;
    const dMesh = {
      police: inst(M.policeGeo(), stdMat(s, 0xffffff, { vertexColors: true, rough: 0.35, metal: 0.4 }), DMAX),
      heli: inst(M.heliGeo(), stdMat(s, 0xffffff, { vertexColors: true, rough: 0.45, metal: 0.5 }), DMAX),
      tank: inst(M.tankGeo(), stdMat(s, 0xffffff, { vertexColors: true, rough: 0.8, metal: 0.2 }), DMAX),
      jet: inst(M.jetGeo(), stdMat(s, 0xffffff, { vertexColors: true, rough: 0.35, metal: 0.6 }), DMAX),
    };
    const lightbar = inst(new THREE.BoxGeometry(0.9, 0.18, 0.32), new THREE.MeshBasicMaterial({ color: 0xffffff }), DMAX, false);
    const rotor = inst(M.rotorGeo(), stdMat(s, 0xffffff, { vertexColors: true, rough: 0.6 }), DMAX, false);
    const turret = inst(M.turretGeo(), stdMat(s, 0xffffff, { vertexColors: true, rough: 0.8, metal: 0.2 }), DMAX);
    const projMesh = inst(new THREE.BoxGeometry(0.22, 0.22, 2.6), new THREE.MeshBasicMaterial({ color: hdr(0xffa040, 6) }), 120, false);
    const RED = hdr(0xff2020, 7), BLUE = hdr(0x2060ff, 7), WHITE = new THREE.Color(3, 3, 3);
    let defenders = [], projs = [];
    const orbs = [], orbMesh = inst(new THREE.IcosahedronGeometry(0.55, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 2.4, 0.8) }), 8, false);

    // ---------- Controls + HUD ----------
    const joy = createJoystick(container);
    const look = createDrag(container, { left: '40%', width: '60%' });
    const dashB = createButton(container, { label: 'DASH', right: 24, bottom: 24, size: 84, key: ['Space'], color: '#7fb6ff55' });
    const laserB = createButton(container, { label: 'LASER', right: 122, bottom: 28, size: 76, key: ['KeyL', 'KeyJ'], color: '#ff2d5566' });
    const boostB = createButton(container, { label: 'BOOST', right: 30, bottom: 124, size: 64, key: ['ShiftLeft'], color: '#facc1555' });
    const hud = createHud(container);
    const topEl = hud.add('<div class="cs-top"><span class="pill cs-ch"></span><span class="cs-pct">0%</span><div class="cs-goal"><i></i></div><span class="pill cs-time"></span></div>', 'center', { top: 'calc(8px + env(safe-area-inset-top))' });
    const sideEl = hud.add('<div class="lbl"><span>HEALTH</span></div><div class="cs-bar"><i class="hp" style="background:linear-gradient(90deg,#3ddc84,#a3f7b5)"></i></div><div class="lbl"><span>CHAOS</span><span class="tier"></span></div><div class="cs-bar"><i class="ch" style="background:linear-gradient(90deg,#facc15,#ef4444)"></i></div><div class="lbl"><span>LASER</span><span class="cnt"></span></div><div class="cs-bar"><i class="en" style="background:linear-gradient(90deg,#ff6a3d,#ffd0a0)"></i></div>', 'cs-side');
    const cross = hud.add('', 'cs-cross');
    const arrows = Array.from({ length: 4 }, () => hud.add('', 'cs-arrow'));
    const flash = hud.add('', 'flash');
    const edge = hud.add('', 'cs-edge');
    const ndc = new THREE.Vector3();
    function edgeArrow() { // a falling tower off screen: point the player at it
      const c = collapses[collapses.length - 1];
      let show = false;
      if (c && state === 'play' && c.t < 2.5) {
        ndc.set(c.cx, GROUND + c.top * 0.5 - c.drop * 0.5, c.cz).project(camera);
        const behind = ndc.z > 1;
        if (behind) ndc.multiplyScalar(-1);
        if (behind || Math.abs(ndc.x) > 0.92 || Math.abs(ndc.y) > 0.9) {
          const w = container.clientWidth, h = container.clientHeight, k = 1 / Math.max(Math.abs(ndc.x) / 0.85, Math.abs(ndc.y) / 0.75, 1e-3);
          const x = (ndc.x * k * 0.5 + 0.5) * w, y = (-ndc.y * k * 0.5 + 0.5) * h;
          edge.style.transform = `translate(${x}px, ${y}px) rotate(${Math.atan2(ndc.x, ndc.y)}rad)`;
          show = true;
        }
      }
      if (edge.style.display !== (show ? 'block' : 'none')) edge.style.display = show ? 'block' : 'none';
    }
    const H = { ch: topEl.querySelector('.cs-ch'), pct: topEl.querySelector('.cs-pct'), goal: topEl.querySelector('.cs-goal > i'), time: topEl.querySelector('.cs-time'), hp: sideEl.querySelector('.hp'), chaos: sideEl.querySelector('.ch'), en: sideEl.querySelector('.en'), tier: sideEl.querySelector('.tier'), cnt: sideEl.querySelector('.cnt') };
    const last = {};
    const setText = (k, el, t) => { if (last[k] !== t) { last[k] = t; el.textContent = t; } };
    const setBar = (k, el, f) => { f = Math.round(clamp(f, 0, 1) * 200) / 200; if (last[k] !== f) { last[k] = f; el.style.transform = `scaleX(${f})`; } };
    const showCtl = (on) => { for (const c of [dashB, laserB, boostB]) c.show(on); joy.el.style.display = look.el.style.display = on ? '' : 'none'; hud.root.style.display = on ? '' : 'none'; };
    let arrowI = 0;
    function damageArrow(sx, sz) {
      const fx0 = Math.sin(pl.yaw), fz0 = Math.cos(pl.yaw), dx = sx - pl.x, dz = sz - pl.z;
      const ang = Math.atan2(dx * -fz0 + dz * fx0, dx * fx0 + dz * fz0);
      const a = arrows[arrowI++ % arrows.length];
      a.style.transition = 'none'; a.style.opacity = '1'; a.style.transform = `rotate(${ang}rad) translateY(-118px)`;
      void a.offsetWidth; a.style.transition = ''; a.style.opacity = '0';
    }

    // ---------- State ----------
    let state = 'hub', pl = null, chaos = 0, chaosTotal = 0, tier = 0, timeLeft = 0, ch = null, cur = null, time = 0, kills = 0, laserT = 0, spawnT = 0, towersDown = 0, energy = 1, aimT = 0, fov = 68, warned = false;
    const collapses = [], dirtyB = new Set(), dashedB = new Set();
    const closePanel = () => { cur?.remove(); cur = null; };
    const addChaos = (n) => { chaos += n; chaosTotal += n; };

    function hub() {
      closePanel(); state = 'hub'; showCtl(false);
      const list = T.challenges.map((c, i) => `<button class="${i === prog.challenge ? 'on' : ''}" data-act="c" data-v="${i}" ${i > prog.done ? 'disabled' : ''}>${i > prog.done ? '🔒 ' : ''}${c.name}<small>${c.pct}% in ${Math.floor(c.time / 60)}:${String(c.time % 60).padStart(2, '0')}</small></button>`).join('');
      const ups = Object.entries(T.upgrades).map(([k, u]) => upgradeRow(k, u.name, prog.up[k] || 0, u.max, L.upgradeCost(k, prog.up[k] || 0), prog.coins)).join('');
      cur = panel(container, {
        title: 'City Smash', q: 'hub', wide: true,
        html: `<div class="stat"><span>Coins <span class="coins">● ${prog.coins}</span></span><span>Best chaos ${ctx.getBest() ?? '-'}</span></div>
          <div class="cols"><div><h3>Challenge</h3><div class="pick">${list}</div><h3>Difficulty</h3>${difficultyHtml(difficulty)}</div><div><h3>Powers</h3>${ups}<p class="note">Cut a storey or dash through the ground floor and the tower above comes down. Defenders escalate: police → helicopters → tanks → jets.</p></div></div>`,
        buttons: [{ label: 'Smash!', primary: true, onClick: startRun }],
      });
      wire(cur, {
        c: (i) => { prog.challenge = +i; save(); hub(); },
        diff: (d) => { difficulty = d; ctx.setDifficulty(d); hub(); },
        up: (k) => { const lv = prog.up[k] || 0, c = L.upgradeCost(k, lv); if (lv < T.upgrades[k].max && prog.coins >= c) { prog.coins -= c; prog.up[k] = lv + 1; save(); hub(); } },
      });
    }

    function startRun() {
      closePanel();
      city = L.buildCity(9); resetBlocks(); W.props.reset(); s.post.resetQuality();
      for (const K of kinds) K.ring.next = K.ring.count = 0;
      moundRing.next = moundRing.count = 0; moundF.count = moundR.count = 0; orbs.length = 0;
      collapses.length = 0; dirtyB.clear();
      defenders = []; projs = [];
      cars.forEach((c) => { c.alive = true; });
      const maxHp = T.health + (prog.up.health || 0) * T.upgrades.health.per;
      pl = { x: mid + 9, y: 30, z: -6, yaw: 0, pitch: -0.22, vx: 0, vy: 0, vz: 0, hp: maxHp, max: maxHp, calm: 0, dash: 0, dashCool: 0, hurt: 0, hits: 0, stopped: false, dx: 0, dy: 0, dz: 1, laser: false, hitP: new THREE.Vector3(), hitOk: false };
      ch = T.challenges[prog.challenge]; timeLeft = ch.time;
      chaos = chaosTotal = 0; tier = 0; kills = 0; towersDown = 0; spawnT = 0; energy = 1; warned = false;
      state = 'play'; showCtl(true);
      setText('ch', H.ch, ch.name);
      toast(container, `Destroy ${ch.pct}% of the city!`, 1800, 'gold');
      hint(container, 'Hold LASER and sweep across a tower', 'or DASH through its ground floor', 3800);
    }

    function finish(won, reason) {
      state = 'over'; showCtl(false); if (pl) pl.dash = 0; witness = null; beamCore.visible = beamGlow.visible = eyes.visible = false; s.post.setSpeed(0);
      const pct = L.destructionPct(city);
      const coins = L.coinsFor(pct, won) + kills * 3;
      prog.coins += coins;
      if (won && prog.challenge >= prog.done) prog.done = Math.min(T.challenges.length - 1, prog.challenge + 1);
      save();
      const score = Math.round(chaosTotal);
      const nb = ctx.onScore(score);
      cur = panel(container, {
        title: won ? 'Challenge complete!' : reason, q: 'results',
        html: `${nb ? '<div class="stat"><span>🏆</span><span class="coins">NEW BEST</span></div>' : ''}<div class="stat"><span>Destroyed</span><span>${pct.toFixed(1)}% (target ${ch.pct}%)</span></div><div class="stat"><span>Towers flattened</span><span>${towersDown}</span></div><div class="stat"><span>Defenders downed</span><span>${kills}</span></div><div class="stat"><span>Chaos score</span><span>${score}</span></div><div class="stat"><span>Coins earned</span><span class="coins">+${coins}</span></div>`,
        buttons: [{ label: 'Again', primary: true, onClick: startRun }, { label: 'Hub', onClick: hub }],
      });
    }

    // ---------- Destruction ----------
    let breakN = 0;
    function smash(idx, vx, vy, vz, heavy) {
      const bl = city.blocks[idx];
      if (!bl?.alive) return 0;
      const fallen = L.removeBlock(city, idx);
      hideBlock(idx); breakFx(bl, vx, vy, vz, heavy, breakN++);
      for (const f of fallen) { hideBlock(f); breakFx(city.blocks[f], 0, -2, 0, false, breakN++); }
      dirtyB.add(bl.b); if (heavy) dashedB.add(bl.b);
      addChaos((1 + fallen.length) * T.chaosPerBlock);
      return 1 + fallen.length;
    }
    function heatAround(i, j, k) {
      for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const id = L.cell(city, i + a, j + b, k + c);
        if (id >= 0) { heat[id] = 1; hot.add(id); markH(id); }
      }
    }
    function checkCollapses() {
      for (const b of dirtyB) {
        const bd = city.buildings[b];
        const c = L.findCollapse(city, b, dashedB.has(b) ? T.dashCollapseFrac : T.collapseFrac);
        if (c) startCollapse(b, c);
        if (!bd.down && bd.alive <= bd.blocks * 0.15) towerDown(bd, 0);
      }
      dirtyB.clear(); dashedB.clear();
    }
    function towerDown(bd, chunk) { bd.down = true; towersDown++; celebrate(bd, chunk); }
    function celebrate(bd, chunk) {
      const pct = ((chunk || bd.blocks * 0.3) / city.total) * 100;
      toast(container, `${chunk ? 'TOWER DOWN!' : 'FLATTENED!'}  +${pct.toFixed(1)}%`, 1600, 'gold cs-td');
      if (witness) return; // the shot is about the tower; no floating numbers over it
      const p = toScreen(s, tmp.set((bd.x0 + bd.fw / 2) * B, (bd.h * 0.6) * B, (bd.z0 + bd.fd / 2) * B));
      if (p.vis) floatText(container, p.x, p.y, `+${pct.toFixed(1)}%`, '#ffd166', 22);
    }
    // Tip sideways across the view (in profile), on the side away from the hero.
    function fallDir(x, z, from, out) {
      let ux = x - from.x, uz = z - from.z; const ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul;
      out.set(-uz, 0, ux);
      if (pl && out.x * (pl.x - x) + out.z * (pl.z - z) > 0) out.negate();
      return out;
    }
    // A camera spot that sees both the tower and where it will hit the street; the fall direction comes with it.
    function witnessSpot(x, z, y, top) {
      const look = new THREE.Vector3(x, y, z), base = Math.atan2(pl.x - x, pl.z - z), D = 14 + top * 0.35, out = new THREE.Vector3(), dir = new THREE.Vector3(), hit = new THREE.Vector3();
      for (const h of [top * 0.75 + 6, top + 10]) for (const da of [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9, 2.6, -2.6, Math.PI]) {
        out.set(x + Math.sin(base + da) * D, h, z + Math.cos(base + da) * D);
        fallDir(x, z, out, dir); hit.set(x + dir.x * top * 0.45, GROUND + 3, z + dir.z * top * 0.45);
        if (voxel(out.x, out.y, out.z) < 0 && occlude(look, out) >= 1 && occlude(hit, out) >= 1) return { pos: out, dir };
      }
      out.set(x + Math.sin(base) * D, top + 10, z + Math.cos(base) * D);
      return { pos: out, dir: fallDir(x, z, out, dir) };
    }
    function startCollapse(b, c) {
      const bd = city.buildings[b];
      const cx = (bd.x0 + bd.fw / 2) * B, cz = (bd.z0 + bd.fd / 2) * B, top = GROUND + bd.h * B, big = c.ids.length >= 24;
      const dist = pl ? Math.hypot(cx - pl.x, cz - pl.z) : 200, shoot = dist < 140 && state === 'play' && big;
      const spot = shoot ? witnessSpot(cx, cz, GROUND + bd.h * B * 0.45, top) : { dir: fallDir(cx, cz, camera.position, new THREE.Vector3()) };
      const dx = spot.dir.x, dz = spot.dir.z;
      const by = (c.level + 1) * B + GROUND;
      const pivot = new THREE.Vector3(cx + dx * bd.fw * B * 0.5, by, cz + dz * bd.fd * B * 0.5);
      const ids = Int32Array.from(c.ids), homes = new Float32Array(ids.length * 3), slab = new Uint8Array(ids.length);
      // Split into 3-4 storey slabs that later twist and lag on their own, so the tower crumples instead of falling as a box.
      const slabH = Math.random() < 0.5 ? 3 : 4, slabs = [];
      ids.forEach((id, k) => {
        homeOf(id, v);
        const si = Math.floor(Math.max(0, Math.floor((v.y - by) / B)) / slabH);
        v.sub(pivot); homes.set([v.x, v.y, v.z], k * 3);
        slab[k] = si;
        const S = slabs[si] || (slabs[si] = { n: 0, home: new THREE.Vector3(), axis: new THREE.Vector3(R(-1, 1), R(-0.3, 0.3), R(-1, 1)).normalize(), w: (Math.random() < 0.5 ? -1 : 1) * R(0.15, 0.3), lag: si * 0.045, q: new THREE.Quaternion(), qq: new THREE.Quaternion(), wc: new THREE.Vector3(), drop: 0 });
        S.home.add(v); S.n++;
      });
      slabs.forEach((S) => S && S.home.multiplyScalar(1 / S.n));
      const col = { b, ids, homes, slab, slabs, gone: new Uint8Array(ids.length), left: ids.length, pivot, axis: new THREE.Vector3(dz, 0, -dx), dx, dz, ang: 0, w: R(0.7, 1.2), vy: 0, drop: 0, t: 0, landed: false, cx, cz, rad: Math.max(bd.fw, bd.fd) * B * 0.6, color: bd.color, q: new THREE.Quaternion(), bd, top: bd.h * B, celebrate: false, sunkAll: 0, layers: 0 };
      collapses.push(col);
      addChaos(ids.length * T.chaosPerBlock);
      for (const id of ids) hideProps(id);
      if (!bd.down && big) { bd.down = true; towersDown++; col.celebrate = true; } // callout waits for the landing
      // The cut: a ring of dust bursting out at the break, a crack of glass.
      for (let k = 0; k < 9; k++) { const a = (k / 9) * 6.28; puff(cx + Math.cos(a) * bd.fw * B * 0.55, by, cz + Math.sin(a) * bd.fd * B * 0.55, 2, 9, R(1.5, 2.5), 0.5, 2, 4); }
      glass(cx, by, cz, 0, 0, 24);
      cam.shake(Math.min(0.45, 30 / (dist + 20)));
      if (shoot) witness = { t: 0, x: cx, y: GROUND + bd.h * B * 0.45, z: cz, top, c: col, land: -1, pos: spot.pos };
    }
    // Slab poses for this instant: each slab turns about its own centre and lags a little behind the one below.
    function poseSlabs(c) {
      const k = clamp((c.t - 0.5) / 0.6, 0, 1), tt = Math.max(0, c.t - 0.5);
      for (const S of c.slabs) {
        if (!S) continue;
        S.q.setFromAxisAngle(S.axis, S.w * tt);
        S.qq.multiplyQuaternions(S.q, c.q);
        S.wc.copy(S.home).applyQuaternion(c.q);
        S.drop = c.drop * (1 - S.lag * k);
      }
    }
    function blockPos(c, k, out) {
      const S = c.slabs[c.slab[k]];
      out.set(c.homes[k * 3], c.homes[k * 3 + 1], c.homes[k * 3 + 2]).applyQuaternion(c.q).sub(S.wc).applyQuaternion(S.q).add(S.wc).add(c.pivot);
      out.y -= S.drop;
      return S.qq;
    }
    function stepCollapses(dt) {
      for (let ci = collapses.length - 1; ci >= 0; ci--) {
        const c = collapses[ci];
        c.t += dt; c.vy += (c.t < 0.6 ? 12 : 25) * dt; c.drop += c.vy * dt; // a beat of hang time before it really drops
        c.ang = Math.min(1.2, c.ang + c.w * dt * Math.min(1, c.t * 1.5));
        c.q.setFromAxisAngle(c.axis, c.ang);
        poseSlabs(c);
        let sunk = 0;
        for (let k = 0; k < c.ids.length; k++) {
          if (c.gone[k]) continue;
          blockPos(c, k, tmp);
          if (tmp.y < GROUND - B * 0.2) {
            c.gone[k] = 1; c.left--; hideBlock(c.ids[k]); sunk++;
            if (sunk % 3 === 1) { piece(tmp.x, GROUND + 1, tmp.z, R(-9, 9), R(3, 11), R(-9, 9), R(0.6, 1.4), c.color); if (sunk % 6 === 1) glass(tmp.x, GROUND + 2, tmp.z, 0, 0, 3); }
          }
        }
        c.sunkAll += sunk;
        while (c.layers < Math.min(3, Math.floor(c.sunkAll / 25))) moundLayer(c, c.layers++);
        if (sunk && !c.landed) { // first contact with the street: shockwave, dust wall, heavy shake, slow-mo
          c.landed = true;
          const ix = c.cx + c.dx * c.rad, iz = c.cz + c.dz * c.rad;
          fx.spawn('add', { x: ix, y: GROUND + 0.1, z: iz, size: [4, 60], life: 0.8, color: [2.2, 1.8, 1.3], frame: 3, flat: true, fadeIn: 0.01 });
          for (let k = 0; k < 14; k++) { const a = (k / 14) * 6.28; fx.spawn('alpha', { x: ix + Math.cos(a) * c.rad, y: GROUND + 1.5, z: iz + Math.sin(a) * c.rad, vx: Math.cos(a) * R(12, 20), vy: R(0.5, 2), vz: Math.sin(a) * R(12, 20), size: [4, 13], life: R(2, 2.8), color: [0.52, 0.48, 0.42], color1: [0.66, 0.62, 0.56], alpha: 0.7, drag: 1.6, frame: 0, spin: R(-0.4, 0.4), fadeIn: 0.05 }); }
          const dist = pl ? Math.hypot(ix - pl.x, iz - pl.z) : 300;
          cam.shake(Math.min(0.9, 70 / (dist + 30)));
          if (witness && witness.c === c) cam.slowMo(0.5, 0.6);
          fx.flashLight({ x: ix, y: 6, z: iz }, 0xffc890, 40, 0.5);
          for (let k = 0; k < 9; k++) fx.spawn('alpha', { x: ix + R(-0.6, 0.6) * c.rad, y: GROUND + 4 + (k / 9) * c.top * 0.75, z: iz + R(-0.6, 0.6) * c.rad, vx: R(-1.5, 1.5), vy: R(2.5, 5), vz: R(-1.5, 1.5), size: [R(16, 24), R(36, 60)], life: R(3.6, 4.4), color: [0.5, 0.46, 0.4], color1: [0.7, 0.66, 0.6], alpha: 0.55, drag: 0.4, frame: 0, spin: R(-0.2, 0.2), delay: k * 0.04, fadeIn: 0.12 }); // dust column over the rooftops
          if (c.celebrate) celebrate(c.bd, c.ids.length);
          for (const d of defenders) if (!d.dead && !d.def.alt && Math.hypot(d.x - ix, d.z - iz) < c.rad + 10) hitDefender(d, 999);
          for (const car of cars) if (car.alive && carPos(car, tmp).distanceTo(tmp2.set(ix, 0, iz)) < c.rad + 8) wreckCar(car);
        }
        if (c.landed && Math.random() < 0.3) puff(c.cx + c.dx * c.rad + R(-1, 1) * c.rad, GROUND + R(1, 6), c.cz + c.dz * c.rad + R(-1, 1) * c.rad, R(5, 8), R(14, 20), R(2, 3), 0.6, 4.5, 3);
        if (c.left <= 0) collapses.splice(ci, 1);
      }
    }
    function drawCollapses() {
      for (const c of collapses) {
        poseSlabs(c);
        for (let k = 0; k < c.ids.length; k++) {
          if (c.gone[k]) continue;
          const qq = blockPos(c, k, v);
          if (v.distanceToSquared(camera.position) < 30) blockMesh.setMatrixAt(c.ids[k], ZERO); // never fill the lens with a falling block
          else { m4.compose(v, qq, sc.set(B, B, B)); blockMesh.setMatrixAt(c.ids[k], m4); }
          mark(c.ids[k]);
        }
      }
    }
    // Rubble mound left where the tower came down: one layer per 25 sunk blocks, at most 3, each smaller than the last.
    function moundLayer(c, L2) {
      const r0 = c.rad * (1.25 - L2 * 0.3), n = Math.min(40, Math.round(r0 * r0 * 0.6) + 8), ix = c.cx + c.dx * c.rad * 0.6, iz = c.cz + c.dz * c.rad * 0.6;
      for (let k = 0; k < n; k++) {
        const a = R(0, 6.283), rr = Math.sqrt(Math.random()) * r0, sz = R(2.6, 4.4) * (1 - L2 * 0.15);
        const i = L.debrisSlot(moundRing, MOUND), facade = Math.random() < 0.3, m = facade ? moundF : moundR;
        put(m, i, ix + Math.cos(a) * rr, GROUND + L2 * B * 0.75 + sz * 0.3 * (1 - rr / r0), iz + Math.sin(a) * rr, R(0, 6), R(-0.6, 0.6), R(-0.6, 0.6), ...(facade ? [sz * 1.3, sz * 1.1, sz * 0.3] : [sz, sz * R(0.5, 0.8), sz * R(0.8, 1.2)]));
        (facade ? moundR : moundF).setMatrixAt(i, ZERO);
        m.setColorAt(i, col.set(c.color).multiplyScalar(R(0.75, 1)));
      }
      moundF.count = moundR.count = moundRing.count;
      for (const m of [moundF, moundR]) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
    }
    function stepHeat(dt) {
      for (const id of hot) {
        heat[id] = Math.max(0, heat[id] - dt * 0.45); markH(id);
        if (!heat[id] || !city.blocks[id].alive) { heat[id] = 0; hot.delete(id); }
      }
    }

    function damagePlayer(d, sx, sz) {
      pl.hp -= d * T.dmgMult[difficulty]; pl.hurt = 0.25; pl.calm = 0; cam.shake(0.25);
      damageArrow(sx, sz);
      flash.style.opacity = 0.14; setTimeout(() => (flash.style.opacity = 0), 90);
      if (pl.hp <= 0 && state === 'play') { fx.explosion(tmp.set(pl.x, pl.y, pl.z), 1.5); finish(false, 'Knocked out!'); }
    }
    function hitDefender(d, dmg) {
      d.hp -= dmg; d.flash = 0.08;
      if (d.hp <= 0 && !d.dead) {
        d.dead = true; kills++; addChaos(15);
        boom(tmp.set(d.x, d.y + 1, d.z), d.def.id === 'tank' ? 1.6 : 1.2);
        for (let k = 0; k < 5; k++) piece(d.x, d.y + 1, d.z, R(-10, 10), R(5, 12), R(-10, 10), R(0.3, 0.8), 0x2a2d33);
        if (orbs.length < 8 && Math.random() < 0.6) orbs.push({ x: d.x, y: Math.max(d.y, 2) + 1.5, z: d.z, life: 25 }); // health pickup
        const sp = toScreen(s, tmp.set(d.x, d.y + 3, d.z));
        if (sp.vis) floatText(container, sp.x, sp.y, '+15 CHAOS', '#ffb703', 18);
      }
    }

    // ---------- Defender AI ----------
    function spawnDefender() {
      const allowed = L.DEFENDERS.slice(0, tier + 1);
      const def = allowed[Math.floor(Math.random() * allowed.length)];
      const d = { def, x: 0, z: 0, y: def.alt || 0, yaw: 0, hp: def.hp, cool: 1.5 + Math.random() * 2, axis: 'z', flash: 0, dead: false, orbit: Math.random() * 7, orbitR: R(34, 60), orbitW: R(0.25, 0.55) * (Math.random() < 0.5 ? -1 : 1), vx: 0, vz: 0, aimYaw: 0, bank: 0 };
      if (!def.alt) {
        d.axis = Math.random() < 0.5 ? 'z' : 'x';
        const ln = lines[Math.floor(Math.random() * lines.length)], along = clamp((d.axis === 'z' ? pl.z : pl.x) + (Math.random() < 0.5 ? -1 : 1) * R(70, 110), 0, size);
        if (d.axis === 'z') { d.x = ln; d.z = along; } else { d.z = ln; d.x = along; }
      } else {
        const a = Math.random() * 6.28, rr = def.id === 'jet' ? 420 : 170;
        d.x = pl.x + Math.cos(a) * rr; d.z = pl.z + Math.sin(a) * rr; d.y = def.alt + R(0, 15);
      }
      defenders.push(d);
    }
    function fire(d, ox, oy, oz) {
      const D2 = d.def, big = D2.id === 'tank' || D2.id === 'jet';
      const sp = D2.id === 'tank' ? 45 : D2.id === 'jet' ? 60 : 70;
      const dist = Math.hypot(pl.x - ox, pl.y - oy, pl.z - oz), lead = (dist / sp) * 0.5;
      const tx = pl.x + pl.vx * lead - ox, ty = pl.y + pl.vy * lead - oy, tz = pl.z + pl.vz * lead - oz, tl = Math.hypot(tx, ty, tz) || 1, spr = 0.045;
      const p = { x: ox, y: oy, z: oz, vx: (tx / tl + R(-spr, spr)) * sp, vy: (ty / tl + R(-spr, spr)) * sp, vz: (tz / tl + R(-spr, spr)) * sp, dmg: D2.dmg, life: 3, big, sx: d.x, sz: d.z };
      projs.push(p);
      if (projs.length > 120) projs.shift();
      fx.muzzle(tmp.set(ox, oy, oz), tmp2.set(p.vx, p.vy, p.vz).normalize(), big ? 1.6 : 0.9);
    }
    function stepDefender(d, dt) {
      const D2 = d.def;
      const dx = pl.x - d.x, dz = pl.z - d.z, dist = Math.hypot(dx, dz, pl.y - d.y);
      if (!D2.alt) { // ground units drive the street grid toward the hero
        const target = d.axis === 'z' ? pl.z : pl.x, curv = d.axis === 'z' ? d.z : d.x;
        const step = clamp(target - curv, -D2.speed * dt, D2.speed * dt);
        if (d.axis === 'z') { d.z += step; d.x += (streetLine(d.x) - d.x) * 0.2; } else { d.x += step; d.z += (streetLine(d.z) - d.z) * 0.2; }
        if (Math.abs(step) > 0.01) d.yaw = d.axis === 'z' ? (step > 0 ? 0 : Math.PI) : (step > 0 ? Math.PI / 2 : -Math.PI / 2);
        const near = Math.abs(target - curv) < 2;
        const atCross = Math.abs((d.axis === 'z' ? d.z : d.x) - streetLine(d.axis === 'z' ? d.z : d.x)) < 1.5;
        if (near && atCross) d.axis = d.axis === 'z' ? 'x' : 'z';
        d.x = clamp(d.x, 2, size - 2); d.z = clamp(d.z, 2, size - 2);
        d.aimYaw = Math.atan2(dx, dz);
      } else if (D2.id === 'heli') {
        d.orbit += dt * d.orbitW;
        const tx = pl.x + Math.cos(d.orbit) * d.orbitR, tz = pl.z + Math.sin(d.orbit) * d.orbitR;
        const mx = clamp(tx - d.x, -D2.speed * dt, D2.speed * dt), mz = clamp(tz - d.z, -D2.speed * dt, D2.speed * dt);
        d.x += mx; d.z += mz; d.bank = clamp(mx * 3, -0.35, 0.35);
        d.y += (Math.max(D2.alt, pl.y + 8) - d.y) * dt;
        d.yaw = Math.atan2(dx, dz);
      } else { // jet: strafing passes
        if (!d.vx || Math.hypot(d.x - mid, d.z - mid) > size * 2.2) { const a = Math.atan2(dx, dz); d.vx = Math.sin(a) * D2.speed; d.vz = Math.cos(a) * D2.speed; }
        d.x += d.vx * dt; d.z += d.vz * dt; d.yaw = Math.atan2(d.vx, d.vz);
        d.y += (Math.max(D2.alt, pl.y + 4) - d.y) * dt * 0.5;
        if (Math.random() < 0.5) fx.spawn('add', { x: d.x - d.vx * 0.11, y: d.y, z: d.z - d.vz * 0.11, size: [1.1, 0.3], life: 0.12, color: [6, 3, 1.2], frame: 1 });
      }
      d.cool -= dt; d.flash -= dt;
      if (d.cool <= 0 && dist < D2.range) {
        d.cool = D2.rate * R(0.8, 1.2);
        if (D2.id === 'tank') fire(d, d.x + Math.sin(d.aimYaw) * 5.6, 2.0, d.z + Math.cos(d.aimYaw) * 5.6);
        else if (D2.id === 'police') fire(d, d.x, 1.6, d.z);
        else fire(d, d.x + Math.sin(d.yaw) * 2.5, d.y - 0.5, d.z + Math.cos(d.yaw) * 2.5);
      }
    }

    // ---------- Simulation ----------
    let witness = null;
    const lookP = new THREE.Vector3();
    const fwd = new THREE.Vector3(), aimDir = new THREE.Vector3(), camPos = new THREE.Vector3(), camVel = new THREE.Vector3(), camWant = new THREE.Vector3();
    // Aim always comes from the player's own chase camera (aimO/aimD), even while a witness shot is on screen,
    // so a dash pressed during the shot still goes where the player was looking.
    const aimO = new THREE.Vector3(), aimD = new THREE.Vector3(0, 0, 1);
    function aimRay(maxT) { // march the crosshair ray; returns hit distance, sets pl.hitP and pl.hitId
      aimDir.copy(aimD);
      pl.hitId = -1;
      for (let t = 4; t < maxT; t += 0.5) {
        const x = aimO.x + aimDir.x * t, y = aimO.y + aimDir.y * t, z = aimO.z + aimDir.z * t;
        const id = voxel(x, y, z);
        if (id >= 0 || y < GROUND) { pl.hitP.set(x, Math.max(y, GROUND), z); pl.hitId = id; return t; }
      }
      pl.hitP.copy(aimO).addScaledVector(aimDir, maxT);
      return maxT;
    }
    function laserTick() {
      const lv = prog.up.laser || 0;
      aimRay(T.laserRange);
      const h = pl.hitP;
      if (pl.hitId >= 0) {
        // Cut a swath: the hit block, the blocks behind it along the beam, and one storey above and below each.
        const seen = new Set();
        for (let t = 0; t < T.laserDepth * B; t += 0.6) {
          const i = Math.floor((h.x + aimDir.x * t) / B), j = Math.floor((h.z + aimDir.z * t) / B), k = Math.floor((h.y + aimDir.y * t - GROUND) / B);
          for (const dk of [0, 1, -1]) {
            const key = (k + dk) * 100000 + j * 300 + i;
            if (seen.has(key)) continue; seen.add(key);
            const id = L.cell(city, i, j, k + dk);
            if (id >= 0) { smash(id, aimDir.x * 4, 2, aimDir.z * 4, false); heatAround(i, j, k + dk); }
          }
        }
        fx.hitSpark(h, tmp.copy(aimDir).negate(), 0xff7a30);
        if (Math.random() < 0.4) fx.smokeTrail(h, 1.6);
      } else if (h.y <= GROUND + 0.01) {
        fx.hitSpark(h, tmp.set(0, 1, 0), 0xff7a30);
        for (const c of cars) if (c.alive && carPos(c, tmp).distanceTo(tmp2.set(h.x, 0, h.z)) < 3.5) wreckCar(c);
      }
      for (const d of defenders) { // anything near the beam burns
        if (d.dead) continue;
        const rx = d.x - aimO.x, ry = d.y + 1 - aimO.y, rz = d.z - aimO.z, t = rx * aimDir.x + ry * aimDir.y + rz * aimDir.z;
        if (t > 0 && t < aimO.distanceTo(h) + 2 && Math.hypot(rx - aimDir.x * t, ry - aimDir.y * t, rz - aimDir.z * t) < 3.2) hitDefender(d, 7 * (1 + lv * 0.2));
      }
      laserT = T.laserRate / (1 + lv * T.upgrades.laser.per);
    }

    function fixedUpdate(rdt) {
      const dt = rdt * cam.timeScale;
      time += dt;
      boomBudget = Math.min(3, boomBudget + dt * 1.5);
      stepDebris(dt); stepCollapses(dt); stepHeat(dt);
      for (const c of cars) {
        if (!c.alive) { c.back -= dt; if (c.back <= 0 && state !== 'play') c.alive = true; else if (c.back <= 0 && pl && carPos(c, tmp).distanceTo(tmp2.set(pl.x, 0, pl.z)) > 120) c.alive = true; continue; }
        c.t += c.sp * c.lane * dt;
        if (c.t > size + 15) c.t = -15; else if (c.t < -15) c.t = size + 15;
      }
      if (state !== 'play') return;
      timeLeft -= dt;
      const lk = look.take();
      const perPx = Math.PI / Math.max(320, container.clientWidth); // one full-width swipe = half a turn
      pl.yaw -= lk.dx * perPx + joy.x * 2.2 * dt;
      pl.pitch = clamp(pl.pitch - lk.dy * perPx, -1.2, 0.95);
      fwd.set(Math.sin(pl.yaw) * Math.cos(pl.pitch), Math.sin(pl.pitch), Math.cos(pl.yaw) * Math.cos(pl.pitch));
      const boost = boostB.down ? T.boost : 1, push = -joy.y;
      // Level flight by default: only a clear look up/down climbs or dives.
      const climb = Math.abs(pl.pitch) > 0.3 ? Math.sin(pl.pitch - Math.sign(pl.pitch) * 0.3) * 1.6 : 0;
      pl.dashCool -= dt;
      if (dashB.take() && pl.dashCool <= 0) {
        aimRay(70);
        tmp.copy(pl.hitP).sub(tmp2.set(pl.x, pl.y, pl.z)).normalize();
        pl.dx = tmp.x; pl.dy = tmp.y; pl.dz = tmp.z;
        pl.dash = T.dashTime; pl.dashCool = T.dashCooldown; pl.hits = 0; pl.stopped = false; pl.extra = 0;
        cam.shake(0.15); cam.kick(5);
      }
      if (pl.dash > 0) {
        pl.dash -= dt;
        pl.vx = pl.dx * T.dashSpeed; pl.vy = pl.dy * T.dashSpeed; pl.vz = pl.dz * T.dashSpeed;
        const Rr = T.dashRadius + (prog.up.dash || 0) * T.upgrades.dash.per, ri = Math.ceil(Rr / B);
        const ci = Math.floor(pl.x / B), cj = Math.floor(pl.z / B), ck = Math.floor((pl.y - GROUND) / B);
        let n = 0;
        for (let a = -ri; a <= ri; a++) for (let b2 = -ri; b2 <= ri; b2++) for (let c = -ri; c <= ri; c++) {
          const id = L.cell(city, ci + a, cj + b2, ck + c);
          if (id >= 0 && Math.hypot(a, b2, c) * B <= Rr + B * 0.4) n += smash(id, pl.dx * 26, 4, pl.dz * 26, true);
        }
        if (n) {
          pl.hits += n; cam.shake(Math.min(0.5, 0.12 + n * 0.02));
          fx.spawn('add', { x: pl.x + pl.dx * 2, y: pl.y, z: pl.z + pl.dz * 2, size: [3, 8], life: 0.15, color: [4, 3.4, 2.6], frame: 6, fadeIn: 0.01 });
          if (pl.hits >= 5 && !pl.stopped) { pl.stopped = true; cam.hitStop(0.07); cam.kick(7); s.post.flash(0xfff0d0, 0.18); if (pl.hits > 30) toast(container, 'MEGA SMASH!', 700, 'gold'); }
        }
        for (const d of defenders) if (!d.dead && Math.hypot(d.x - pl.x, d.y - pl.y, d.z - pl.z) < Rr + 3) hitDefender(d, 80);
        for (const c of cars) if (c.alive && carPos(c, tmp).distanceTo(tmp2.set(pl.x, pl.y, pl.z)) < Rr + 2) wreckCar(c);
        let buried = 0; // a dash never stops inside a tower: while walled in, it keeps punching through
        if (pl.dash <= 0) { const ci3 = Math.floor(pl.x / B), cj3 = Math.floor(pl.z / B), ck3 = Math.floor((pl.y - GROUND) / B); for (let a = -2; a <= 2; a += 2) for (let b2 = -2; b2 <= 2; b2 += 2) for (let c = -2; c <= 2; c += 2) if ((a || b2 || c) && L.cell(city, ci3 + a, cj3 + b2, ck3 + c) >= 0) buried++; }
        if (pl.dash <= 0 && buried > 3 && pl.extra < 0.6) { pl.dash = 0.04; pl.extra += 0.04; if (pl.dy < -0.2) { pl.dy = -0.2; const k = Math.hypot(pl.dx, pl.dy, pl.dz); pl.dx /= k; pl.dy /= k; pl.dz /= k; } }
        if (pl.dash <= 0) {
          pl.vx *= 0.35; pl.vy *= 0.2; pl.vz *= 0.35;
          const ci2 = Math.floor(pl.x / B), cj2 = Math.floor(pl.z / B), ck2 = Math.floor((pl.y - GROUND) / B);
          if (L.cell(city, ci2, cj2, ck2) >= 0) for (let a = -1; a <= 1; a++) for (let b2 = -1; b2 <= 1; b2++) for (let c = -1; c <= 1; c++) { const id = L.cell(city, ci2 + a, cj2 + b2, ck2 + c); if (id >= 0) smash(id, a * 6, 3, b2 * 6, true); }
        }
      } else {
        const spd = T.speed * boost, k = Math.min(1, dt * 4);
        const hx = Math.sin(pl.yaw) * push, hz = Math.cos(pl.yaw) * push;
        pl.vx += (hx * spd - pl.vx) * k; pl.vz += (hz * spd - pl.vz) * k; pl.vy += (climb * push * spd - pl.vy) * k;
      }
      // Soft boundary: the air thickens past the city edge and turns you back.
      const ox = pl.x - mid, oz = pl.z - mid, od = Math.hypot(ox, oz), RB = size * 0.5 + 55;
      if (od > RB) {
        const f = Math.min(1, (od - RB) / 50) * 40 * dt;
        pl.vx -= (ox / od) * f; pl.vz -= (oz / od) * f;
        if (!warned) { warned = true; toast(container, 'The city is behind you!', 1200); }
      } else if (od < RB - 30) warned = false;
      // Move axis by axis so the hero slides along walls.
      const tryMove = (k, d) => { const old = pl[k]; pl[k] += d; if (pl.dash <= 0 && voxel(pl.x, pl.y, pl.z) >= 0) { pl[k] = old; if (k === 'x') pl.vx = 0; else if (k === 'y') pl.vy = 0; else pl.vz = 0; } };
      tryMove('x', pl.vx * dt); tryMove('z', pl.vz * dt); tryMove('y', pl.vy * dt);
      pl.y = clamp(pl.y, GROUND + 1.6, 160);
      if (od > RB + 60) { pl.x = mid + (ox / od) * (RB + 60); pl.z = mid + (oz / od) * (RB + 60); }
      checkCollapses();
      // Laser: energy drains while held, refills when released.
      laserT -= dt;
      pl.laser = laserB.down && energy > 0.02 && pl.dash <= 0;
      if (pl.laser) { energy = Math.max(0, energy - dt * 0.2); if (laserT <= 0) { laserTick(); checkCollapses(); } }
      else energy = Math.min(1, energy + dt * (laserB.down ? 0 : 0.18));
      // Chaos, tiers, defenders.
      chaos = Math.max(0, chaos - T.chaosDecay * dt);
      const nt = L.defenderTier(chaos + chaosTotal * 0.12);
      if (nt > tier) toast(container, `CHAOS TIER ${nt + 1}: ${TIER_NAMES[nt]}!`, 1600, 'red');
      tier = Math.max(tier, nt);
      spawnT -= dt;
      let alive = 0; for (const d of defenders) if (!d.dead) alive++;
      if (spawnT <= 0 && alive < L.defenderTarget(tier) && chaosTotal > 4) { spawnT = 2.2; spawnDefender(); }
      for (const d of defenders) if (!d.dead) stepDefender(d, dt);
      if (defenders.some((d) => d.dead)) defenders = defenders.filter((d) => !d.dead);
      for (const p of projs) {
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.life -= dt;
        if (p.big && Math.random() < 0.35) fx.smokeTrail(p, 0.8);
        if (Math.hypot(p.x - pl.x, p.y - pl.y, p.z - pl.z) < (p.big ? 2.6 : 1.8)) { p.life = 0; damagePlayer(p.dmg, p.sx, p.sz); fx.hitSpark(p, tmp.set(-p.vx, -p.vy, -p.vz).normalize(), 0xffb050); }
        else if (p.y < GROUND) { p.life = 0; if (p.big) boom(tmp.set(p.x, GROUND, p.z), 0.5); }
        else { const id = voxel(p.x, p.y, p.z); if (id >= 0) { p.life = 0; if (p.big) { smash(id, p.vx * 0.2, 3, p.vz * 0.2, true); boom(p, 0.5); } else fx.hitSpark(p, tmp.set(-p.vx, -p.vy, -p.vz).normalize(), 0xffc070); } }
      }
      if (projs.some((p) => p.life <= 0)) projs = projs.filter((p) => p.life > 0);
      for (let i = orbs.length - 1; i >= 0; i--) { // health orbs drift to a nearby hero
        const o = orbs[i], dx = pl.x - o.x, dy = pl.y - o.y, dz = pl.z - o.z, dd = Math.hypot(dx, dy, dz) || 1;
        o.life -= dt;
        if (dd < 18) { const k = Math.min(dd, 28 * dt) / dd; o.x += dx * k; o.y += dy * k; o.z += dz * k; }
        if (dd < 3) { pl.hp = Math.min(pl.max, pl.hp + 20); const sp = toScreen(s, tmp.set(pl.x, pl.y + 2, pl.z)); if (sp.vis) floatText(container, sp.x, sp.y, '+20 HP', '#5dff8a', 18); orbs.splice(i, 1); }
        else if (o.life <= 0) orbs.splice(i, 1);
      }
      pl.calm += dt; if (pl.calm > 2) pl.hp = Math.min(pl.max, pl.hp + T.regen * dt); pl.hurt -= dt; // regen waits for 3 s without a hit
      if (L.destructionPct(city) >= ch.pct) { toast(container, 'TARGET REACHED', 1200, 'gold'); finish(true); }
      else if (timeLeft <= 0) finish(false, 'Time up!');
    }

    // ---------- Camera (per frame) ----------
    function update(rdt) {
      cam.update(rdt);
      const dt = rdt * cam.timeScale;
      const P = pl && state !== 'hub' ? pl : null;
      let speedK = 0;
      if (P) {
        aimT += ((P.laser ? 1 : 0) - aimT) * Math.min(1, rdt * 7);
        fwd.set(Math.sin(P.yaw) * Math.cos(P.pitch), Math.sin(P.pitch), Math.cos(P.yaw) * Math.cos(P.pitch));
        const rx = -Math.cos(P.yaw), rz = Math.sin(P.yaw); // screen right
        const dist = 10.5 + (6.5 - 10.5) * aimT, side = 4.5 * aimT, up = 3.6 + (1.0 - 3.6) * aimT;
        camWant.set(P.x - fwd.x * dist + rx * side, P.y - fwd.y * dist + up, P.z - fwd.z * dist + rz * side);
        // Pull the camera in front of any building between it and the hero; if that would press it into a wall, lift it over him.
        tmp.set(P.x, P.y + up * 0.5, P.z);
        let f = occlude(tmp, camWant), alt = false;
        if (f < 1 && tmp.distanceTo(camWant) * f < 5) { // walled in behind (e.g. just burst out of a tower): find another clear angle
          let best = tmp.distanceTo(camWant) * f;
          const fh = Math.hypot(fwd.x, fwd.z) || 1, hx = fwd.x / fh, hz = fwd.z / fh;
          for (const [b, u, sd] of [[-5, 7, 0], [0, 9, 0], [-2, 4, 7], [-2, 4, -7], [5, 8, 0]]) {
            v.set(P.x + hx * b + rx * sd, P.y + u, P.z + hz * b + rz * sd);
            const f2 = occlude(tmp, v), d2 = tmp.distanceTo(v) * f2;
            if (d2 > best + 0.5) { best = d2; camWant.copy(v); f = f2; alt = true; if (f2 >= 1) break; }
          }
        }
        camWant.lerpVectors(tmp, v.copy(camWant), f); // (copy first: lerping a vector toward itself after overwriting it is a no-op)
        aimO.copy(camWant); aimD.copy(fwd).normalize(); // the chase camera, before any witness blend
        lookP.copy(camWant).addScaledVector(fwd, 40);
        if (alt) lookP.set(P.x + fwd.x * 12, P.y + fwd.y * 12, P.z + fwd.z * 12);
        let wk = 0;
        if (witness) { // a tower is coming down nearby: a high shot that frames the fall, from the hero's side
          witness.t += rdt; // hold until a second after the chunk hits the street (max 4 s), then ease back
          if (witness.land < 0 && witness.c.landed) witness.land = witness.t;
          const end = Math.min(4, witness.land < 0 ? 4 : witness.land + 1), ss = (x) => x * x * (3 - 2 * x), u = witness.t >= end ? 1 : 0;
          wk = ss(Math.min(1, witness.t / 0.35)) * (1 - ss(clamp((witness.t - end) / 0.45, 0, 1)));
          camWant.lerp(witness.pos, wk);
          const hk = Math.hypot(P.x - witness.x, P.z - witness.z) < 60 ? 0.35 : 0.1; // near: frame the hero too
          lookP.lerp(tmp.set(witness.x + (P.x - witness.x) * hk, witness.y + (P.y - witness.y) * hk, witness.z + (P.z - witness.z) * hk), wk);
          if (u && witness.t > end + 0.45) witness = null;
        }
        camWant.y = Math.max(camWant.y, GROUND + 1.2);
        springFollow(camPos, camWant, camVel, wk > 0 ? 0.18 : P.dash > 0 ? 0.14 : 0.07, rdt);
        camera.position.copy(camPos);
        camera.lookAt(wk > 0 || alt ? lookP : tmp.copy(camPos).addScaledVector(fwd, 40));
        if (alt && wk <= 0) { camera.getWorldDirection(aimD); aimO.copy(camPos); } // lifted over the hero: aim where the screen points
        const hs = Math.hypot(P.vx, P.vy, P.vz);
        speedK = state !== 'play' ? 0 : P.dash > 0 ? 1 : boostB.down && hs > 30 ? 0.55 : 0;
      } else {
        const a = time * 0.06;
        camWant.set(mid + Math.cos(a) * 175, 85, mid + Math.sin(a) * 175);
        camPos.lerp(camWant, Math.min(1, rdt * 2)); camera.position.copy(camPos); camera.lookAt(mid, 18, mid);
      }
      const fovT = 68 + speedK * 16;
      fov += (fovT - fov) * Math.min(1, rdt * (speedK > 0.9 ? 12 : 4));
      if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
      s.post.setSpeed(speedK * 0.75);
      if (speedK) fx.speedLines(speedK);
      fx.update(dt);
    }

    // ---------- Render ----------
    function render() {
      drawCollapses(); drawDebris();
      // Cars.
      cars.forEach((c, i) => { if (!c.alive) { carMesh.setMatrixAt(i, ZERO); return; } carPos(c, tmp); put(carMesh, i, tmp.x, 0, tmp.z, c.axis === 'z' ? (c.lane > 0 ? 0 : Math.PI) : (c.lane > 0 ? Math.PI / 2 : -Math.PI / 2)); });
      carMesh.instanceMatrix.needsUpdate = true;
      // Defenders.
      const n = { police: 0, heli: 0, tank: 0, jet: 0 };
      let nr = 0, nt = 0, nl = 0;
      for (const d of defenders) {
        const id = d.def.id, i = n[id]++, m = dMesh[id];
        if (id === 'police') { put(m, i, d.x, 0, d.z, d.yaw, 0, 0, 1.15); put(lightbar, nl, d.x, 1.88, d.z, d.yaw, 0, 0, 1.15); lightbar.setColorAt(nl++, (Math.floor(time * 8) + i) % 2 ? RED : BLUE); }
        else if (id === 'heli') { put(m, i, d.x, d.y, d.z, d.yaw, 0.12, d.bank); put(rotor, nr++, d.x, d.y + 1.5, d.z, time * 22 + i); }
        else if (id === 'tank') { put(m, i, d.x, 0, d.z, d.yaw); put(turret, nt++, d.x, 2.1, d.z, d.aimYaw); }
        else put(m, i, d.x, d.y, d.z, d.yaw, 0, Math.sin(time * 2 + i) * 0.4, 1.3);
        m.setColorAt(i, d.flash > 0 ? WHITE : col.set(0xffffff));
      }
      for (const k in dMesh) { const m = dMesh[k]; m.count = n[k]; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
      rotor.count = nr; turret.count = nt; lightbar.count = nl;
      for (const m of [rotor, turret, lightbar]) m.instanceMatrix.needsUpdate = true;
      if (lightbar.instanceColor) lightbar.instanceColor.needsUpdate = true;
      projs.forEach((p, i) => { m4.lookAt(v.set(0, 0, 0), tmp.set(-p.vx, -p.vy, -p.vz), tmp2.set(0, 1, 0)); const k = p.big ? 2.2 : 1; m4.scale(sc.set(k, k, k)).setPosition(p.x, p.y, p.z); projMesh.setMatrixAt(i, m4); });
      projMesh.count = projs.length; projMesh.instanceMatrix.needsUpdate = true;
      orbs.forEach((o, i) => put(orbMesh, i, o.x, o.y + Math.sin(time * 4 + i) * 0.3, o.z, time * 2, 0, 0, 1 + Math.sin(time * 8) * 0.12));
      orbMesh.count = orbs.length; orbMesh.instanceMatrix.needsUpdate = true;
      // Hero.
      hero.visible = !!pl && state !== 'hub' && camera.position.distanceTo(tmp.set(pl.x, pl.y, pl.z)) > 3.5; // never fill the screen with the hero
      if (pl && hero.visible) {
        const hs = Math.hypot(pl.vx, pl.vz, pl.vy), fly = pl.dash > 0 ? 1 : Math.min(1, hs / 26);
        hero.position.set(pl.x, pl.y + Math.sin(time * 2.2) * 0.12 * (1 - fly), pl.z);
        const lean = pl.laser ? 0.25 : 0.1 + fly * 1.25 + (pl.dash > 0 ? 0.15 : 0);
        hero.rotation.set(lean - (pl.dash > 0 ? pl.dy : 0), pl.laser ? pl.yaw : Math.atan2(pl.vx, pl.vz) * (hs > 3 ? 1 : 0) + (hs > 3 ? 0 : pl.yaw), -joy.x * 0.45 * fly, 'YXZ');
        const a = capeGeo.attributes.position.array, wave = 0.4 + fly;
        for (let i = 0; i < a.length; i += 3) {
          const y0 = capeBase[i + 1], t = -y0 / 1.45;
          a[i] = capeBase[i] * (1 + t * 0.45);
          a[i + 2] = -t * (0.35 + fly * 0.9) + Math.sin(time * (8 + fly * 10) - t * 5 + capeBase[i] * 2) * 0.13 * t * wave;
          a[i + 1] = y0 * (1 - fly * 0.25);
        }
        capeGeo.attributes.position.needsUpdate = true; capeGeo.computeVertexNormals();
        aura.material.opacity = pl.dash > 0 ? 0.9 : pl.hurt > 0 ? 0.8 : 0.35 + Math.sin(time * 3) * 0.06;
        aura.material.color.copy(pl.hurt > 0 ? hdr(0xff3040, 1.6) : hdr(0x6fb8ff, 1.4));
        eyes.visible = pl.laser;
        if (fly > 0.6) { trailA.push(tmp.set(-0.5, -0.2, 0).applyMatrix4(hero.matrixWorld)); trailB.push(tmp.set(0.5, -0.2, 0).applyMatrix4(hero.matrixWorld)); }
        else { trailA.clear(); trailB.clear(); }
      }
      // Laser beam from the eyes to the crosshair hit.
      if (pl && pl.laser && state === 'play') {
        hero.updateMatrixWorld();
        const o = tmp.set(0, 1.08, 0.25).applyMatrix4(hero.matrixWorld), d = tmp2.copy(pl.hitP).sub(o), len = d.length();
        d.normalize();
        for (const [m, w] of [[beamCore, 0.07], [beamGlow, 0.32 + Math.sin(time * 50) * 0.05]]) { m.visible = true; m.position.copy(o); m.quaternion.setFromUnitVectors(v.set(0, 1, 0), d); m.scale.set(w, len, w); }
        fx.spawn('add', { x: pl.hitP.x, y: pl.hitP.y, z: pl.hitP.z, size: R(2.5, 4), life: 0.05, color: [8, 2.4, 1], frame: 6, fadeIn: 0.01 });
        if (Math.random() < 0.3) fx.flashLight(pl.hitP, 0xff5a20, 30, 0.1);
      } else beamCore.visible = beamGlow.visible = false;
      // The shadow pass redraws all 13k blocks: refresh it every other frame (sun box moves with it, so no swimming).
      W.props.beacons.visible = time % 1.4 < 0.35;
      edgeArrow();
      if (++shadowFrame % 2 === 0) { followSun(camera.position.x + fwd.x * 30, 0, camera.position.z + fwd.z * 30); s.renderer.shadowMap.needsUpdate = true; }
      flush();
      s.render();
      if (state === 'play') hudUpdate();
    }
    let hudT = 0;
    function hudUpdate() {
      const pct = L.destructionPct(city);
      setText('pct', H.pct, `${pct.toFixed(1)}%`);
      setBar('goal', H.goal, pct / ch.pct);
      setBar('hp', H.hp, pl.hp / pl.max); setBar('en', H.en, energy);
      const lo = T.tiers[tier], hi = T.tiers[tier + 1] ?? lo * 1.6;
      setBar('ch', H.chaos, (chaos + chaosTotal * 0.12 - lo) / (hi - lo));
      if (++hudT % 6) return;
      setText('time', H.time, `⏱ ${Math.floor(timeLeft / 60)}:${String(Math.floor(Math.max(0, timeLeft) % 60)).padStart(2, '0')}`);
      setText('tier', H.tier, TIER_NAMES[tier]);
      setText('cnt', H.cnt, `🏢 ${towersDown}  ⚔ ${kills}`);
      cross.classList.toggle('on', !!pl.laser);
    }

    let shadowFrame = 0;
    resetBlocks();
    camPos.set(mid + 175, 85, mid);
    hub();
    await s.prewarm(); // every program for the post target (first dash / explosion included) before the first frame
    s.renderer.shadowMap.autoUpdate = false;
    const loop = startLoop({ fixedUpdate, update, render });
    return {
      pause: () => loop.pause(),
      resume: () => loop.resume(),
      destroy() { loop.stop(); closePanel(); joy.destroy(); look.destroy(); dashB.destroy(); laserB.destroy(); boostB.destroy(); hud.destroy(); style.remove(); container.classList.remove('cs-root'); s.dispose(); },
      test: {
        start: startRun,
        end: () => { if (state === 'play') finish(false, 'Ended'); },
        get state() { return state; },
        get pct() { return L.destructionPct(city); },
        get scene() { return s; },
        get info() { return { calls: s.renderer.info.render.calls, tris: s.renderer.info.render.triangles, quality: s.quality, towers: towersDown, collapsing: collapses.length, witness: !!witness, chunks: collapses.map((c) => [+c.t.toFixed(2), c.left, +c.drop.toFixed(1), c.ids.length, Math.round(c.cx), Math.round(c.cz)]), mound: moundRing.count, defenders: defenders.length, debris: kinds[0].ring.count + kinds[1].ring.count, fx: fx.counts, pl: pl && { x: pl.x, y: pl.y, z: pl.z, hp: pl.hp, pitch: pl.pitch, inWall: voxel(pl.x, pl.y, pl.z) >= 0 }, cam: camera.position.toArray().map((x) => +x.toFixed(1)), heroShown: hero.visible }; },
      },
    };
  },
};
