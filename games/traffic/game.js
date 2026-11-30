// Traffic Rush: endless highway traffic racer through a city boulevard. Landscape, 3D.
import { createScene, toScreen } from '../../lib/scene3d.js';
import { startLoop } from '../../lib/loop.js';
import { createButton, createDrag, createTilt, keyDown } from '../../lib/controls.js';
import { createHud, panel, wire, toast, floatText, difficultyHtml, upgradeRow } from '../../lib/hud.js';
import { mulberry32 } from '../../lib/rng.js';
import { skyShader, envFromSky, sunShadows } from '../../lib/look.js';
import { createFx3D } from '../../lib/fx3d.js';
import { createCamFx, springFollow } from '../../lib/camfx.js';
import * as L from './logic.js';
import { buildVehicles, vehicleMaterial } from './cars.js';
import { createCity } from './city.js';

const T = L.TUNING;
// Lighting presets. sun: direction override after setTime (sun in view down the road); hemi: ambient multiplier.
const TOD = {
  Day:    { i: 0, hour: 13, sun: [0.3, 0.42, 1], hemi: 0.5, sunK: 1, env: 1, glow: 1, exposure: 0.95, clouds: 0.42, fog: [80, 340], bloom: 0.5, grade: { saturation: 1.14, contrast: 1.1, warmth: 0.06 } },
  Sunset: { i: 1, hour: 17.6, sun: [-0.42, 0.07, 1], hemi: 0.75, sunK: 1, env: 1.3, glow: 2.6, exposure: 1.05, clouds: 0.5, fog: [50, 300], bloom: 0.8, grade: { saturation: 1.2, contrast: 1.1, warmth: 0.32 } },
  Night:  { i: 2, hour: 22.5, sun: [0.35, 0.55, 0.6], hemi: 2.4, sunK: 1.6, env: 2.8, glow: 6, exposure: 1.3, clouds: 0.2, fog: [35, 250], bloom: 1.0, grade: { saturation: 1.15, contrast: 1.12, warmth: 0.04 } },
};
// Backdrop blur over a live WebGL canvas costs ~8 ms a frame on the GPU here: solid pills instead.
const PILL = 'backdrop-filter:none;-webkit-backdrop-filter:none;background:#05060cb8;';
const DENSITY = { easy: 0.8, normal: 1, hard: 1.25 };
const TRAFFIC_PAINT = [0xf2f2f0, 0xc9ccd0, 0x1b1d21, 0x2b4d7a, 0x8c1c22, 0x5f6b73, 0xd8cdb4, 0x2f5e46, 0x7a8fa6, 0xb5121b];

export default {
  id: 'traffic',
  async mount(container, ctx) {
    const coarse = matchMedia('(pointer:coarse)').matches;
    const s = createScene(container, { fov: 60, far: 700, fog: [80, 340], post: { quality: coarse ? 'mid' : 'high', bloom: { strength: 0.55, threshold: 1.0, radius: 0.8 }, grade: TOD.Day.grade, vignette: 0.38, exposure: 1.0, aberration: 0.8 } });
    const { THREE, scene, camera } = s;
    const sky = skyShader(s, { time: 13, clouds: 0.42, haze: 1.1 });
    await s.idle(); // yield: keep context creation, env baking and world building in separate short tasks
    const env = envFromSky(s, { intensity: 1 });
    await s.idle();
    const followSun = sunShadows(s, { extent: 34, far: 220, hq: true });
    const fx = createFx3D(s, { ground: 0.02 });
    const cam = createCamFx(s, { angle: 0.035, offset: 0.25, freq: 14 });
    const prog = Object.assign({ coins: 0, car: 'coupe', owned: ['coupe'], up: {}, mode: 'endless', twoWay: false, time: 'Day', tilt: false, best: { endless: 0, time: 0 } }, ctx.progress);
    let difficulty = ctx.difficulty;
    const save = () => ctx.onProgress(prog);
    save();

    const RW = L.roadHalf() * 2;
    const city = createCity(s, { RH: L.roadHalf(), laneX: L.laneX, lanes: T.lanes });
    await s.idle();
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e3 = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color(), tmp = new THREE.Vector3();
    const put = (m, i, x, y, z, sx, sy, sz, ry = 0, rz = 0, rx = 0) => { q.setFromEuler(e3.set(rx, ry, rz, 'YXZ')); m4.compose(v.set(x, y, z), q, sc.set(sx, sy, sz)); m.setMatrixAt(i, m4); };
    const inst = (geo, material, n) => { const m = new THREE.InstancedMesh(geo, material, n); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; scene.add(m); return m; };

    // soft contact shadow under every vehicle
    const shCv = document.createElement('canvas'); shCv.width = shCv.height = 64;
    { const g = shCv.getContext('2d'), gr = g.createRadialGradient(32, 32, 4, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,0.85)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); }
    const shTex = s.track(new THREE.CanvasTexture(shCv));
    const shadowGeo = s.track(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
    const shadowMat = s.track(new THREE.MeshBasicMaterial({ map: shTex, transparent: true, depthWrite: false, opacity: 0.8 }));

    // ---------- Vehicles ----------
    await s.idle();
    const { M: VM, wheelGeo, partGeo } = buildVehicles(THREE);
    Object.values(VM).forEach((x) => s.track(x.geo));
    const vmat = s.track(vehicleMaterial(THREE));
    const wGeo = s.track(wheelGeo()); // r 0.35, w 0.3; scaled per model
    const tMesh = {};
    for (const t of L.TRAFFIC) { const m = inst(VM[t.id].geo, vmat, T.maxTraffic); m.castShadow = true; m.receiveShadow = true; m.count = 0; tMesh[t.id] = m; }
    const tWheels = inst(wGeo, vmat, T.maxTraffic * 6); tWheels.castShadow = true; tWheels.count = 0;
    const tShadow = inst(shadowGeo, shadowMat, T.maxTraffic + 1); tShadow.renderOrder = 1;
    const blinkMat = s.track(new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff9a1a).multiplyScalar(6) }));
    const tBlink = inst(s.track(new THREE.BoxGeometry(1, 1, 1)), blinkMat, T.maxTraffic * 2);
    const traffic = Array.from({ length: T.maxTraffic }, () => ({ active: false }));
    const mCar = new THREE.Matrix4(), mW = new THREE.Matrix4(), qW = new THREE.Quaternion();
    // wheel i of a vehicle whose world matrix is mCar; side -1 wheels are turned round so the spokes face out
    function putWheel(m, i, wd, sx, z, ang) {
      qW.setFromEuler(e3.set(sx < 0 ? -ang : ang, sx < 0 ? Math.PI : 0, 0, 'YXZ'));
      mW.compose(v.set(sx * wd.x, wd.r, z), qW, sc.set(wd.w / 0.3, wd.r / 0.35, wd.r / 0.35));
      m.setMatrixAt(i, m4.multiplyMatrices(mCar, mW));
    }

    // player: body + 4 spinning wheels under a pivot at the centre of mass, so crash tumbles turn about the middle
    const PIVOT = 0.6;
    const carObj = new THREE.Group(), pivot = new THREE.Group(); pivot.position.y = -PIVOT; carObj.add(pivot); scene.add(carObj);
    const pBody = new THREE.InstancedMesh(VM.coupe.geo, vmat, 1); pBody.castShadow = pBody.receiveShadow = true; pBody.frustumCulled = false; pivot.add(pBody);
    const pWheels = new THREE.InstancedMesh(wGeo, vmat, 4); pWheels.castShadow = true; pWheels.frustumCulled = false; pivot.add(pWheels);
    let wheelDef = null, spin = 0;
    const pShadow = new THREE.Mesh(shadowGeo, shadowMat); pShadow.renderOrder = 1; scene.add(pShadow);
    const headPool = new THREE.Mesh(s.track(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), city.M.pool); headPool.renderOrder = 2; scene.add(headPool);
    function buildCar(car) {
      pBody.geometry = VM[car.id].geo;
      pBody.setColorAt(0, col.set(car.color)); pBody.instanceColor.needsUpdate = true;
      wheelDef = VM[car.id].wheel;
    }

    // crash debris: real loose parts (hood, bumper, wheels, door) with simple bounce physics
    const flat = { x: 0, z: 0 };
    const DEB = [
      { geo: partGeo([['paint', -0.37, 0.03, 0, 0.76, 0.04, 1.2, 0, 0.12], ['paint', 0.37, 0.03, 0, 0.76, 0.04, 1.2, 0, -0.12], ['matte', 0, -0.005, 0, 1.4, 0.02, 1.12]]), half: 0.06, rest: flat, tint: 'p' }, // creased hood, dark underside
      { geo: partGeo([['plastic', 0, 0, 0, 1.8, 0.2, 0.24], ['white', 0, 0.02, 0.13, 0.5, 0.12, 0.02]]), half: 0.12, rest: { x: Math.PI / 2, z: 0 }, tint: 0 }, // bumper with plate
      { geo: wGeo, half: 0.15, rest: { x: 0, z: Math.PI / 2 }, tint: 0 },
      { geo: wGeo, half: 0.15, rest: { x: 0, z: Math.PI / 2 }, tint: 0 },
      { geo: partGeo([['paint', 0, 0, 0, 1.1, 0.07, 0.75], ['glass', 0, 0.045, 0.1, 0.85, 0.02, 0.38], ['plastic', 0.42, 0.06, -0.2, 0.18, 0.05, 0.05]]), half: 0.05, rest: flat, tint: 'c' }, // door
    ];
    const debris = DEB.map((o) => {
      const m = new THREE.InstancedMesh(o.geo === wGeo ? wGeo : s.track(o.geo), vmat, 1);
      m.castShadow = true; m.frustumCulled = false; m.visible = false; m.setColorAt(0, col.set(0xffffff)); m.rotation.order = 'YXZ'; scene.add(m);
      return { m, vel: new THREE.Vector3(), w: new THREE.Vector3(), half: o.half, rest: o.rest, tint: o.tint };
    });
    // small body fragments (one instanced mesh)
    const chips = inst(s.track(partGeo([['paint', 0, 0, 0, 0.3, 0.03, 0.22, 0, 0.3]])), vmat, 10); chips.castShadow = true; chips.count = 0;
    const chipS = Array.from({ length: 10 }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Vector3(), w: new THREE.Vector3() }));
    // ---------- Checkpoint arch (time attack) ----------
    const arch = new THREE.Group();
    const archMat = s.track(new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2d7a).multiplyScalar(3) }));
    const archFrame = s.track(new THREE.MeshStandardMaterial({ color: 0x2a2e33, roughness: 0.4, metalness: 0.6 }));
    const bx = s.track(new THREE.BoxGeometry(1, 1, 1));
    const archPart = (mat, x, y, w, h, d) => { const o = new THREE.Mesh(bx, mat); o.position.set(x, y, 0); o.scale.set(w, h, d); arch.add(o); };
    for (const sx of [-1, 1]) { archPart(archFrame, sx * (RW / 2 + 1.3), 3.6, 0.6, 7.2, 0.6); archPart(archMat, sx * (RW / 2 + 1.0), 3.6, 0.08, 7.0, 0.5); }
    archPart(archFrame, 0, 7.2, RW + 3.2, 1.2, 0.6); archPart(archMat, 0, 6.55, RW + 2.6, 0.12, 0.62); archPart(archMat, 0, 7.85, RW + 2.6, 0.12, 0.62);
    scene.add(arch);

    // ---------- Controls + HUD ----------
    const leftZ = createDrag(container, { left: '0', width: '50%', bottom: '110px' });
    const rightZ = createDrag(container, { left: '50%', width: '50%', bottom: '110px' });
    const brakeB = createButton(container, { label: 'BRAKE', left: 18, bottom: 18, size: 86, key: ['ArrowDown', 'KeyS'], color: '#ff4d6d55', cls: 'wide' });
    const nitroB = createButton(container, { label: 'NITRO', right: 18, bottom: 18, size: 86, key: ['Space', 'ArrowUp', 'KeyW'], color: '#4dd0ff66' });
    const tilt = createTilt();
    const hud = createHud(container);
    const topEl = hud.add('', 'center', { top: 'calc(10px + env(safe-area-inset-top))' });
    const speedEl = hud.add('', '', { position: 'absolute', right: 'calc(120px + env(safe-area-inset-right))', bottom: 'calc(18px + env(safe-area-inset-bottom))', textAlign: 'right' });
    const nitroEl = hud.add('', '', { position: 'absolute', left: 'calc(120px + env(safe-area-inset-left))', bottom: 'calc(26px + env(safe-area-inset-bottom))' });
    const comboEl = hud.add('', 'center', { top: '35%', fontSize: '26px', color: '#ffd166', textShadow: '0 2px 8px #000a' });
    // near-miss edge flash on the side you passed
    const edges = [-1, 1].map((sd) => hud.add('', '', { position: 'absolute', top: '0', bottom: '0', [sd < 0 ? 'left' : 'right']: '0', width: '22%', pointerEvents: 'none', opacity: '0',
      background: `linear-gradient(to ${sd < 0 ? 'right' : 'left'}, rgba(150,230,255,0.75), rgba(150,230,255,0.25) 35%, rgba(150,230,255,0))` }));
    const flashEdge = (screenLeft) => { const el = edges[screenLeft ? 0 : 1]; el.style.transition = 'none'; el.style.opacity = '1'; void el.offsetWidth; el.style.transition = 'opacity .45s ease-out'; el.style.opacity = '0'; };
    const setHtml = (el, h) => { if (el._h !== h) { el._h = h; el.innerHTML = h; } }; // touch the DOM only on change
    const showCtl = (on) => { for (const c of [brakeB, nitroB]) c.show(on); leftZ.el.style.display = rightZ.el.style.display = on ? '' : 'none'; hud.root.style.display = on ? '' : 'none'; };

    // ---------- State ----------
    let state = 'hub', p = null, stats = null, score = 0, misses = 0, combo = 0, comboT = 0, nitro = 0, nextRow = 0, rnd = mulberry32(1), timeLeft = 0, cpIndex = 0, coinsRun = 0, crashT = 0, time = 0, distance = 0, cur = null, boosting = false, wreck = null;
    const closePanel = () => { cur?.remove(); cur = null; };
    const carDef = () => L.CARS.find((c) => c.id === prog.car);

    function applyLight() {
      const D = TOD[prog.time] || TOD.Day;
      sky.uniforms.uClouds.value = D.clouds;
      sky.setTime(D.hour); sky.setSun(D.sun); env.update();
      s.hemi.intensity *= D.hemi; s.sun.intensity *= D.sunK; scene.environmentIntensity = D.env;
      scene.fog.near = D.fog[0]; scene.fog.far = D.fog[1];
      s.post.set({ exposure: D.exposure, grade: D.grade, bloom: { strength: D.bloom } });
      vmat.userData.uGlow.value = D.glow;
      city.setTime(D.i); city.setTwoWay(prog.twoWay);
      headPool.visible = D.i === 2;
    }

    function hub() {
      closePanel(); state = 'hub'; overT = 0; showCtl(false);
      const car = carDef();
      buildCar(car); applyLight();
      const cars = L.CARS.map((c) => {
        const owned = prog.owned.includes(c.id);
        return `<button class="${prog.car === c.id ? 'on' : ''}" data-act="car" data-v="${c.id}" ${!owned && prog.coins < c.cost ? 'disabled' : ''}><span style="color:#${c.color.toString(16).padStart(6, '0')}">■</span> ${c.name}<small>${owned ? `${L.kmh(c.top)} km/h` : `● ${c.cost}`}</small></button>`;
      }).join('');
      const up = prog.up[car.id] || {};
      const ups = Object.entries(L.UPGRADES).map(([k, u]) => upgradeRow(k, u.name, up[k] || 0, u.max, L.upgradeCost(k, up[k] || 0), prog.coins)).join('');
      const seg = (act, opts, curv) => `<div class="seg">${opts.map(([v2, l]) => `<button class="${curv === v2 ? 'on' : ''}" data-act="${act}" data-v="${v2}">${l}</button>`).join('')}</div>`;
      cur = panel(container, {
        title: 'Traffic Rush', q: 'hub', wide: true,
        html: `<div class="stat"><span>Coins <span class="coins">● ${prog.coins}</span></span><span>Best · Endless ${prog.best.endless} · Time ${prog.best.time}</span></div>
          <div class="cols"><div><h3>Mode</h3>${seg('mode', [['endless', 'Endless'], ['time', 'Time Attack']], prog.mode)}
          <h3>Traffic</h3>${seg('way', [['1', 'One-way'], ['2', 'Two-way']], prog.twoWay ? '2' : '1')}
          <h3>Time of day</h3>${seg('tod', L.TIMES.map((t2) => [t2, t2]), prog.time)}
          <h3>Difficulty</h3>${difficultyHtml(difficulty)}</div>
          <div><h3>Garage</h3><div class="pick">${cars}</div><h3>Upgrades: ${car.name}</h3>${ups}
          <h3>Tilt steering</h3>${seg('tilt', [['off', 'Off'], ['on', 'On']], prog.tilt ? 'on' : 'off')}</div></div>`,
        buttons: [{ label: 'Drive', primary: true, onClick: startRun }],
      });
      // Drive sits in the title row and rows are compact, so the whole menu fits a 915 x 412 phone screen
      const gp = cur.querySelector('.gpanel'), h2 = gp.querySelector('h2'), btns = gp.querySelector('.gpanel-btns'), head = document.createElement('div');
      head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:4px';
      gp.insertBefore(head, h2); head.append(h2, btns); h2.style.margin = '0'; btns.style.margin = '0';
      cur.querySelector('.gpanel-body').insertAdjacentHTML('afterbegin', '<style>[data-q=hub] .gpanel{padding:12px 16px}[data-q=hub] .gpanel-body h3{margin:6px 0 3px}[data-q=hub] .gpanel-body .stat{padding:2px 0}[data-q=hub] .seg{padding:3px}[data-q=hub] .seg button{min-height:36px}[data-q=hub] .pick button{min-height:46px;padding:4px}[data-q=hub] .uprow .btn.sm{min-height:34px}</style>');
      wire(cur, {
        mode: (v2) => { prog.mode = v2; save(); hub(); },
        way: (v2) => { prog.twoWay = v2 === '2'; save(); hub(); },
        tod: (v2) => { prog.time = v2; save(); hub(); },
        tilt: async (v2) => { prog.tilt = v2 === 'on' && (await tilt.enable()); save(); hub(); },
        diff: (v2) => { difficulty = v2; ctx.setDifficulty(v2); hub(); },
        car: (id) => { const c = L.CARS.find((x) => x.id === id); if (!prog.owned.includes(id)) { if (prog.coins < c.cost) return; prog.coins -= c.cost; prog.owned.push(id); toast(container, `${c.name} unlocked!`, 1300, 'gold'); } prog.car = id; save(); hub(); },
        up: (k) => { const u = (prog.up[car.id] ||= {}); const lv = u[k] || 0, c = L.upgradeCost(k, lv); if (lv < L.UPGRADES[k].max && prog.coins >= c) { prog.coins -= c; u[k] = lv + 1; save(); hub(); } },
      });
      resetWorld();
    }

    function resetWorld() {
      const car = carDef();
      stats = L.carStats(car, prog.up[car.id]);
      p = { x: L.laneX(1), z: 0, vx: 0, speed: state === 'hub' ? 20 : T.startSpeed, wid: car.wid, len: car.len };
      traffic.forEach((t) => (t.active = false));
      nextRow = T.firstRow; rnd = mulberry32((Math.random() * 1e9) | 0);
      score = 0; misses = 0; combo = 0; nitro = 0.35; distance = 0; coinsRun = 0; cpIndex = 0; timeLeft = T.startTime; crashT = 0; wreck = null; pw = null; boosting = false;
      for (const d of debris) d.m.visible = false;
      chips.count = 0;
      arch.visible = false;
      spawnTraffic();
      camPos.set(p.x, 3, -8); camVel.set(0, 0, 0);
    }

    async function startRun() {
      closePanel();
      if (prog.tilt && !tilt.on) prog.tilt = await tilt.enable();
      tilt.calibrate();
      state = 'play'; overT = 0; resetWorld(); showCtl(true);
      arch.visible = prog.mode === 'time'; arch.position.z = T.checkpointEvery;
      toast(container, prog.mode === 'time' ? 'Reach the checkpoint!' : 'Weave through traffic!', 1600, 'gold');
    }

    // Layered explosion: white flash, rolling fireball, stretched embers, slow smoke column, ground ring, light pulse.
    function boom(pos, S) {
      const R = Math.random;
      fx.spawn('add', { x: pos.x, y: pos.y, z: pos.z, size: [3 * S, 8 * S], life: 0.08, color: [9, 9, 9], frame: 6, fadeIn: 0.01 });
      for (let i = 0; i < 9; i++) {
        const a = R() * 6.283, r = R() * 1.2 * S;
        fx.spawn('add', { x: pos.x + Math.cos(a) * r, y: pos.y + R() * 0.6 * S, z: pos.z + Math.sin(a) * r, vx: Math.cos(a) * 2.5 * S, vy: 1.5 + R() * 2.5 * S, vz: Math.sin(a) * 2.5 * S + p.speed * 0.15,
          size: [1.2 * S, (3 + R() * 2) * S], life: 0.45 + R() * 0.2, color: [5, 2.6, 0.8], color1: [0.7, 0.12, 0.02], frame: 2, drag: 2.2, grav: -2, spin: (R() - 0.5) * 3, delay: i * 0.018, fadeIn: 0.02 });
      }
      for (let i = 0; i < 30; i++) {
        tmp.set(R() - 0.5, R() * 0.9 + 0.2, R() - 0.5).normalize().multiplyScalar((8 + R() * 14) * Math.sqrt(S));
        fx.spawn('add', { x: pos.x, y: pos.y, z: pos.z, vx: tmp.x, vy: tmp.y, vz: tmp.z + p.speed * 0.2, size: 0.09 * Math.max(1, S), life: 0.6 + R() * 0.9, color: [10, 5, 1.6], color1: [3, 0.5, 0.05], frame: 7, stretch: 0.05, drag: 1.1, grav: 14, bounce: true, fadeIn: 0.01 });
      }
      for (let i = 0; i < 14; i++) fx.spawn('alpha', { x: pos.x + (R() - 0.5) * 1.5 * S, y: pos.y + R() * S, z: pos.z + (R() - 0.5) * 1.5 * S, vx: (R() - 0.5) * 1.2, vy: 1.8 + R() * 2.8 * S, vz: (R() - 0.5) * 1.2,
        size: [1.6 * S, (5 + R() * 3) * S], life: 2 + R() * 1.2, color: [0.07, 0.06, 0.055], color1: [0.32, 0.3, 0.29], alpha: 0.9, frame: 0, drag: 0.9, grav: -0.4, spin: (R() - 0.5) * 0.8, delay: 0.05 + i * 0.03, fadeIn: 0.1 });
      fx.spawn('add', { x: pos.x, y: 0.05, z: pos.z, size: [1 * S, 14 * S], life: 0.5, color: [2.2, 1.6, 1.1], frame: 3, flat: true, fadeIn: 0.01 });
      fx.flashLight(pos, 0xff9a4a, 140 * S * S, 0.5);
      s.post.flash(0xfff2e0, 0.45);
      cam.shake(0.45 + 0.3 * S);
    }

    const impact = new THREE.Vector3(), center = new THREE.Vector3();
    let pw = null, orbitA = 0, openSide = 1, crashReal = 0, orbitFlipped = false, orbitExtra = 0;
    const orbitRad = () => 7.5;
    // true if the sight line from (x, y, z) to the player passes through a traffic box
    const losBlocked = (x, y, z) => {
      for (let k = 1; k < 9; k++) {
        const t = k / 9, px = x + (p.x - x) * t, py = y + (carObj.position.y - y) * t, pz = z + (p.z - z) * t;
        for (const c of traffic) if (c.active && c !== wreck?.c && py < c.type.h && Math.abs(px - c.x) < c.wid / 2 + 0.3 && Math.abs(pz - c.z) < c.len / 2 + 0.3) return true;
      }
      return false;
    };
    // height of the tallest traffic box (grown 1.3 m) containing the point, 0 if clear
    const blockedAt = (x, z) => { let h = 0; for (const c of traffic) if (c.active && Math.abs(x - c.x) < c.wid / 2 + 1.3 && Math.abs(z - c.z) < c.len / 2 + 1.3) h = Math.max(h, c.type.h); return h; };
    function crash(c) {
      state = 'crash'; crashT = 0; crashReal = 0; combo = 0; wasBoost = false;
      const ahead = Math.sign(c.z - p.z) || 1, side = Math.sign(p.x - c.x) || (p.x > 0 ? -1 : 1);
      const closing = Math.max(5, Math.abs(p.speed - c.speed * c.dir)), big = c.type.id === 'truck' || c.type.id === 'bus';
      impact.set((p.x + c.x) / 2, 0.9, p.z + ahead * p.len / 2);
      boom(impact, big ? 1 : 0.55);
      fx.hitSpark(impact, { x: side, y: 0.6, z: -ahead }, 0xffc060);
      for (let i = 0; i < 14; i++) { // glass and paint chips
        const glass = i % 2 === 0, k = col.set(i % 4 === 1 ? carDef().color : c.color);
        fx.spawn('alpha', { x: impact.x + (Math.random() - 0.5), y: 0.9 + Math.random() * 0.5, z: impact.z, vx: (Math.random() - 0.5) * 9, vy: 3 + Math.random() * 6, vz: (Math.random() - 0.2) * 8 + p.speed * 0.3,
          size: glass ? 0.09 : 0.14, life: 1.2 + Math.random(), color: glass ? [0.75, 0.9, 1] : [k.r, k.g, k.b], alpha: 1, frame: 4, grav: 16, drag: 0.6, spin: (Math.random() - 0.5) * 14, bounce: true, fadeIn: 0.01 });
      }
      debris.forEach((d, i) => { // hood, bumper, two wheels, a door from the other car
        d.m.visible = true; d.m.position.set(impact.x + (Math.random() - 0.5), 1 + i * 0.15, impact.z);
        d.vel.set((Math.random() - 0.5) * 6 + side * 2, 5 + Math.random() * 5, p.speed * 0.5 + (Math.random() - 0.3) * 6);
        d.w.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 14); d.m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
        d.m.setColorAt(0, col.set(d.tint === 'p' ? carDef().color : d.tint === 'c' ? c.color : 0xffffff)); d.m.instanceColor.needsUpdate = true;
      });
      chips.count = chipS.length;
      chipS.forEach((f, i) => {
        f.p.set(impact.x + (Math.random() - 0.5), 0.9 + Math.random() * 0.4, impact.z); f.v.set((Math.random() - 0.5) * 10, 3 + Math.random() * 7, p.speed * 0.45 + (Math.random() - 0.4) * 8);
        f.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6); f.w.set((Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20);
        chips.setColorAt(i, col.set(i % 3 === 0 ? 0x1a1c1f : i % 3 === 1 ? carDef().color : c.color));
      });
      chips.instanceColor.needsUpdate = true;
      cam.hitStop(0.06); cam.kick(-6);
      // tumble scaled by closing speed: light taps slew, fast hits barrel-roll and flip
      pw = { y: 0, vy: Math.min(7, 1.5 + closing * 0.15), vx: side * Math.min(5, 1 + closing * 0.07), roll: 0, pitch: 0, yaw: 0,
        rollV: side * Math.min(9, closing * (big ? 0.17 : 0.22)), pitchV: ahead * closing * (big ? 0.06 : 0.03), yawV: side * closing * 0.09 };
      wreck = { c, vx: -side * Math.min(5, 1 + closing * 0.1), spin: -side * closing * (big ? 0.015 : 0.12), y: 0, vy: big ? 0 : Math.min(4, closing * 0.07), roll: 0, rollV: big ? 0 : -side * closing * 0.08 };
      c.hit = true;
      // following traffic that could not stop in time is cleared; the rest brakes short of the wreck (yieldTo)
      for (const o of traffic) {
        if (!o.active || o === c) continue;
        if (o.dir > 0 && o.z < p.z + 8 && o.z > p.z - 32 && Math.abs(o.x - p.x) < 7.5) o.active = false;
        else if (o.dir < 0 && Math.abs(o.z - p.z) < 14 && Math.abs(o.x - p.x) < 4.5) o.active = false; // oncoming cars at the impact
      }
      // orbit on the side with less traffic along the arc (ties go toward the middle of the road)
      const arcCost = (sd) => { let k = 0; for (let a = 0.35; a < 1.6; a += 0.25) k += blockedAt(p.x + Math.sin(a * sd) * orbitRad(), p.z - Math.cos(a) * orbitRad()) + (Math.abs(p.x + sd * 7) > 11 ? 1 : 0); return k; };
      const cl = arcCost(1), cr = arcCost(-1);
      openSide = big ? Math.sign(p.x - c.x) || 1 : cl === cr ? (p.x > 0.5 ? -1 : 1) : cl < cr ? 1 : -1; // away from a long wreck
      orbitA = openSide * 0.35; orbitFlipped = false; orbitExtra = 0;
      toast(container, 'CRASH!', 1300, 'red');
      setTimeout(() => state === 'crash' && finish('crash'), 2600);
    }

    // No traffic box may overlap the tumbling player or the wreck: stop it, ease it out sideways, remove it if it is deep inside.
    function separate(dt) {
      const obs = [];
      if (pw) obs.push({ x: p.x, z: p.z, wid: p.wid, len: p.len, stop: () => { pw.vx = 0; p.speed = 0; } });
      if (wreck) obs.push({ x: wreck.c.x, z: wreck.c.z, wid: wreck.c.wid, len: wreck.c.len, stop: () => { wreck.vx = 0; wreck.c.speed = 0; } });
      for (const c of traffic) {
        if (!c.active || c === wreck?.c) continue;
        for (const o of obs) {
          const ox = (c.wid + o.wid) / 2 + 0.4 - Math.abs(c.x - o.x), oz = (c.len + o.len) / 2 + 0.4 - Math.abs(c.z - o.z);
          if (ox <= 0 || oz <= 0) continue;
          c.speed = c.cruise = 0; c.tx = c.x; o.stop();
          if (ox > 1.0 && oz > 1.0) { c.active = false; break; }
          if (ox <= oz) c.x += Math.sign(c.x - o.x || 1) * Math.min(ox, 0.5); else c.z += Math.sign(c.z - o.z || 1) * Math.min(oz, 0.5); // the 0.4 m margin hides the nudge
          c.tx = c.x;
        }
      }
    }

    // wreck, struck car and loose parts keep moving after the results panel opens
    function simWreck(dt) {
      for (const f of chipS) {
        if (!chips.count) break;
        f.v.y -= 20 * dt; f.p.addScaledVector(f.v, dt); f.r.addScaledVector(f.w, dt);
        if (f.p.y < 0.03) { f.p.y = 0.03; f.v.y *= -0.3; f.v.x *= 0.5; f.v.z *= 0.5; f.w.multiplyScalar(0.5); if (Math.abs(f.v.y) < 0.5) { f.r.x = 0; f.r.z = 0; } }
      }
      if (wreck) {
        const c = wreck.c;
        c.x += wreck.vx * dt; c.z += c.speed * c.dir * dt; c.speed *= 1 - Math.min(1, dt * 1.5); wreck.vx *= 1 - Math.min(1, dt * 2);
        c.yaw += wreck.spin * dt; wreck.spin *= 1 - Math.min(1, dt * 1.2);
        wreck.vy -= 20 * dt; wreck.y += wreck.vy * dt; wreck.roll += wreck.rollV * dt;
        if (wreck.y < 0) { wreck.y = 0; wreck.vy = wreck.vy < -2 ? -wreck.vy * 0.3 : 0; wreck.rollV *= 0.4; }
        if (wreck.y === 0) wreck.roll *= 1 - Math.min(1, dt * 3);
        c.y = wreck.y; c.roll = wreck.roll;
        if (Math.random() < 0.3) fx.smokeTrail({ x: c.x, y: 1.2, z: c.z }, 1.3);
      }
      if (pw) {
        p.speed *= 1 - Math.min(1, dt * 1.4); p.z += p.speed * dt;
        p.x = Math.max(-RW / 2 - 1, Math.min(RW / 2 + 1, p.x + pw.vx * dt)); pw.vx *= 1 - Math.min(1, dt * 1.5);
        pw.vy -= 22 * dt; pw.y += pw.vy * dt; pw.roll += pw.rollV * dt; pw.pitch += pw.pitchV * dt; pw.yaw += pw.yawV * dt; pw.yawV *= 1 - Math.min(1, dt * 0.8);
        if (pw.y < 0) {
          pw.y = 0;
          if (pw.vy < -2.5) { pw.vy *= -0.35; fx.dust({ x: p.x, y: 0.1, z: p.z }, 1.4); fx.hitSpark({ x: p.x, y: 0.2, z: p.z }, { x: 0, y: 1, z: -0.5 }, 0xffc060); cam.shake(0.2); } else pw.vy = 0;
          pw.rollV *= 0.55; pw.pitchV *= 0.5;
        }
        if (pw.y === 0 && pw.vy === 0) { // settle on wheels or roof
          pw.roll += (Math.round(pw.roll / Math.PI) * Math.PI - pw.roll) * Math.min(1, dt * 5); pw.pitch += (Math.round(pw.pitch / Math.PI) * Math.PI - pw.pitch) * Math.min(1, dt * 5);
          pw.rollV *= 1 - Math.min(1, dt * 5); pw.pitchV *= 1 - Math.min(1, dt * 5);
        }
        if (Math.random() < 0.45) fx.smokeTrail({ x: p.x, y: 1, z: p.z + p.len * 0.3 }, 1.4);
      }
      separate(dt);
      for (const d of debris) {
        if (!d.m.visible) continue;
        d.vel.y -= 20 * dt; d.m.position.addScaledVector(d.vel, dt);
        d.m.rotation.x += d.w.x * dt; d.m.rotation.y += d.w.y * dt; d.m.rotation.z += d.w.z * dt;
        if (d.m.position.y < d.half) {
          d.m.position.y = d.half;
          if (d.vel.y < -2) { d.vel.y *= -0.35; d.vel.x *= 0.6; d.vel.z *= 0.6; d.w.multiplyScalar(0.6); }
          else { d.vel.set(d.vel.x * (1 - Math.min(1, dt * 4)), 0, d.vel.z * (1 - Math.min(1, dt * 4))); d.w.multiplyScalar(1 - Math.min(1, dt * 6)); for (const k of ['x', 'z']) { const o = d.rest[k]; d.m.rotation[k] += (Math.round((d.m.rotation[k] - o) / Math.PI) * Math.PI + o - d.m.rotation[k]) * Math.min(1, dt * 6); } } // lie flat on the biggest face
        }
      }
    }

    function finish(reason) {
      state = 'over'; overT = 0; showCtl(false); s.post.setSpeed(0);
      score = Math.round(score);
      const coins = L.coinsFor(score) + coinsRun;
      prog.coins += coins;
      const key = prog.mode;
      const nb = score > (prog.best[key] || 0);
      if (nb) prog.best[key] = score;
      save();
      ctx.onScore(score);
      cur = panel(container, {
        title: reason === 'time' ? 'Time up!' : 'Wrecked!', q: 'results',
        html: `${nb ? '<div class="stat"><span>🏆</span><span class="coins">NEW BEST</span></div>' : ''}<div class="stat"><span>Score</span><span>${score}</span></div><div class="stat"><span>Distance</span><span>${(distance / 1000).toFixed(2)} km</span></div><div class="stat"><span>Near misses</span><span>${misses}</span></div>${prog.mode === 'time' ? `<div class="stat"><span>Checkpoints</span><span>${cpIndex}</span></div>` : ''}<div class="stat"><span>Coins earned</span><span class="coins">+${coins}</span></div><div class="stat"><span>Best (${prog.mode})</span><span>${prog.best[key]}</span></div>`,
        buttons: [{ label: 'Drive again', primary: true, onClick: startRun }, { label: 'Garage', onClick: hub }],
      });
    }

    function spawnTraffic() {
      const dens = L.density(distance) * DENSITY[difficulty];
      while (nextRow < p.z + T.spawnAhead) {
        let lanes = L.spawnRow(rnd, T.lanes, dens);
        if (nextRow < 110 && state !== 'hub') lanes = lanes.filter((li) => Math.abs(L.laneX(li) - p.x) > 1); // a clear lane to get going
        for (const li of lanes) {
          const c = traffic.find((t) => !t.active);
          if (!c) break;
          const type = L.pickTraffic(rnd());
          const dir = prog.twoWay && li >= T.lanes / 2 ? -1 : 1; // +x is screen-left: oncoming traffic keeps to the left
          const paint = type.colors ? type.colors[Math.floor(rnd() * type.colors.length)] : TRAFFIC_PAINT[Math.floor(rnd() * TRAFFIC_PAINT.length)];
          Object.assign(c, { active: true, type, x: L.laneX(li), tx: L.laneX(li), lane: li, z: nextRow + rnd() * 6, speed: T.trafficSpeed[0] + rnd() * (T.trafficSpeed[1] - T.trafficSpeed[0]), dir, wid: type.wid, len: type.len, color: paint, missed: false, hit: false, prevRel: undefined, blink: 0, yaw: 0, y: 0, roll: 0, odo: 0 });
          c.cruise = c.speed;
        }
        nextRow += L.rowGap(distance) * (0.8 + rnd() * 0.4) / DENSITY[difficulty];
      }
    }

    function nearMissFx(c) {
      misses++; combo++; comboT = 2.5; comboPop = true;
      const pts = T.nearMissScore * combo;
      score += pts; nitro = Math.min(1, nitro + T.nitroPerMiss);
      const sp = toScreen(s, tmp.set((p.x + c.x) / 2, 1.6, p.z));
      if (sp.vis) floatText(container, sp.x, sp.y, `+${pts}`, '#ffd166', 24);
      const side = Math.sign(c.x - p.x);
      for (let i = 0; i < 14; i++) fx.spawn('add', { x: p.x + side * (p.wid / 2 + 0.3), y: 0.5 + Math.random() * 1.1, z: p.z + (Math.random() - 0.5) * 2, vx: side * Math.random() * 2, vy: Math.random(), vz: -p.speed * 0.6, size: 0.05, life: 0.3, color: [2.4, 2.6, 3], frame: 7, stretch: 0.05, fadeIn: 0.01 });
      cam.kick(2.2); cam.shake(0.08); flashEdge(c.x > p.x); // +x is screen-left
      if (combo === 3 || combo === 5 || combo % 10 === 0) toast(container, `COMBO x${combo}`, 900, 'gold');
    }

    // Stop a car about 6 m short of an obstacle box ahead of it in its path (braking at 14 m/s^2).
    function yieldTo(c, ox, oz, ow, ol) {
      if (Math.abs(c.x - ox) > (c.wid + ow) / 2 + 0.6) return;
      const d = (oz - c.z) * c.dir - (c.len + ol) / 2;
      if (d > (state === 'play' ? -1 : -(c.len + ol)) && d < 45) c.speed = Math.min(c.speed, Math.sqrt(2 * 14 * Math.max(0, d - 6))); // alongside after a crash: stop
    }

    // ---------- Simulation ----------
    let comboPop = false, wasBoost = false, frameDt = 1 / 60, overT = 0, idleN = 0;
    function update(rdt) { cam.update(rdt); frameDt = rdt || 1 / 60; }
    function fixedUpdate(step) {
      if (state === 'crash') crashReal += step;
      const slow = state === 'crash' ? (crashReal < 0.6 ? 0.25 : Math.min(1, 0.25 + (crashReal - 0.6) * 0.8)) : 1; // crash slow-mo, then ramp back
      const dt = step * cam.timeScale * slow;
      time += step;
      if (!p) return;
      if (state === 'hub') { // attract mode: the car cruises behind the menu
        p.z += p.speed * dt; distance = 0; spawnTraffic();
        for (const c of traffic) if (c.active) { c.z += c.speed * c.dir * dt; if (c.z < p.z - 40 || (Math.abs(c.x - p.x) < 2.4 && Math.abs(c.z - p.z) < 14)) c.active = false; }
        fx.update(dt);
        return;
      }
      if (state === 'over') { overT += step; simWreck(dt); fx.update(dt); return; }
      boosting = false;
      if (state === 'play') {
        let steer = 0;
        if (leftZ.down) steer -= 1;
        if (rightZ.down) steer += 1;
        if (keyDown('ArrowLeft') || keyDown('KeyA')) steer -= 1;
        if (keyDown('ArrowRight') || keyDown('KeyD')) steer += 1;
        if (prog.tilt) steer += tilt.value;
        steer = Math.max(-1, Math.min(1, steer));
        boosting = nitroB.down && nitro > 0;
        if (boosting) nitro = Math.max(0, nitro - T.nitroDrain * dt / stats.nitro);
        if (boosting && !wasBoost) { cam.kick(7); cam.shake(0.15); toast(container, 'NITRO!', 600, 'gold'); }
        const z0 = p.z;
        L.stepCar(p, { steer: -steer, brake: brakeB.down, nitro: boosting }, stats, dt);
        if (p.scrape && Math.random() < 0.6) fx.hitSpark({ x: p.x + Math.sign(p.x) * p.wid / 2, y: 0.4, z: p.z }, { x: -Math.sign(p.x), y: 0.5, z: -1 }, 0xffc060);
        distance += p.z - z0;
        score += L.distanceScore(p.z - z0, p.speed) * 0.5;
        if (comboT > 0) { comboT -= dt; if (comboT <= 0) combo = 0; }
        if (prog.mode === 'time') {
          timeLeft -= dt;
          if (p.z >= arch.position.z) {
            const bonus = L.checkpointBonus(cpIndex++);
            timeLeft += bonus; arch.position.z += T.checkpointEvery;
            toast(container, `CHECKPOINT +${bonus}s`, 1400, 'gold');
            fx.confetti({ x: p.x, y: 3, z: p.z + 6 }, 70);
          }
          if (timeLeft <= 0) { timeLeft = 0; finish('time'); return; }
        }
      }
      wasBoost = boosting;
      spawnTraffic();
      for (const c of traffic) {
        if (!c.active || c === wreck?.c) continue;
        // car following: never drive through the car ahead in the same lane
        c.speed += (c.cruise - c.speed) * Math.min(1, dt * 0.5);
        for (const o of traffic) if (o !== c && o.active && o.dir === c.dir && Math.abs(o.x - c.x) < 2 && (o.z - c.z) * c.dir > 0 && (o.z - c.z) * c.dir < (o.len + c.len) / 2 + 7) c.speed = Math.min(c.speed, o.speed);
        if (state !== 'play' || c.dir > 0) yieldTo(c, p.x, p.z, p.wid, p.len); // cars behind you brake; after a crash everyone stops short
        if (wreck) yieldTo(c, wreck.c.x, wreck.c.z, wreck.c.wid + 0.6, wreck.c.len + 0.6);
        if (pw) yieldTo(c, camera.position.x, camera.position.z, 2.5, 2.5); // and short of the crash camera
        // same-direction cars sometimes change lane (with blinkers)
        if (c.dir > 0 && c.blink <= 0 && rnd() < 0.0015) {
          const nl = c.lane + (rnd() < 0.5 ? -1 : 1);
          const okLane = nl >= 0 && nl < (prog.twoWay ? T.lanes / 2 : T.lanes);
          if (okLane && Math.abs(c.z - p.z) > 18 && !traffic.some((o) => o !== c && o.active && o.lane === nl && Math.abs(o.z - c.z) < 18)) { c.lane = nl; c.tx = L.laneX(nl); c.blink = 2; }
        }
        c.blink -= dt;
        const dx = (c.tx - c.x) * Math.min(1, dt * 1.1);
        c.x += dx; c.yaw = (dx / Math.max(dt, 1e-4)) * 0.05 * c.dir;
        c.z += c.speed * c.dir * dt; c.odo += c.speed * dt;
        if (c.z < p.z - 40 || c.z > p.z + T.spawnAhead + 60) { c.active = false; continue; }
        if (state === 'play') {
          if (L.overlap(p, c)) { crash(c); break; }
          if (L.checkNearMiss(p, c)) nearMissFx(c);
        }
      }
      if (state === 'crash') crashT += dt;
      simWreck(dt);
      // nitro flames + speed lines + speed blur
      if (boosting) for (const sx of [-0.35, 0.35]) fx.spawn('add', { x: p.x + sx, y: 0.34, z: p.z - p.len / 2 - 0.15, vx: (Math.random() - 0.5) * 0.6, vy: Math.random() * 0.4, vz: p.speed - 14, size: [0.32, 0.05], life: 0.14, color: [1.6, 3, 8], color1: [2, 0.6, 0.2], frame: 2, fadeIn: 0.01 });
      const spdK = state === 'play' ? Math.max(0, (p.speed - 27) / 30) : 0; // streaks from ~100 km/h
      fx.speedLines(Math.min(1, spdK * 0.8 + (boosting ? 0.6 : 0)));
      const nStreak = state === 'play' ? spdK * 2.2 + (boosting ? 2 : 0) : 0; // bright roadside streaks that read in daylight
      for (let i = 0; i < nStreak; i++) if (Math.random() < nStreak - i) {
        const sd = Math.random() < 0.5 ? -1 : 1;
        fx.spawn('add', { x: p.x + sd * (2.6 + Math.random() * 4.5), y: 0.3 + Math.random() * 3.4, z: p.z + 6 + Math.random() * 22, vz: -p.speed * 1.3, size: 0.03, life: 0.22, color: [3.4, 3.5, 3.9], alpha: 0.85, frame: 7, stretch: 0.035, fadeIn: 0.2 });
      }
      s.post.setSpeed(Math.min(0.85, spdK * 0.32 + (boosting ? 0.4 : 0)));
      fx.update(dt);
    }

    // ---------- Render ----------
    const camPos = new THREE.Vector3(), camVel = new THREE.Vector3(), camTgt = new THREE.Vector3(), look = new THREE.Vector3();
    const glowSet = (m, i, x, y, z) => put(m, i, x, y, z, 0.2, 0.12, 0.12);
    function render() {
      if (!p || (overT > 1.2 && ++idleN % 30)) return; // results panel: 2 fps behind the blurred panel (blur over a live canvas is costly)
      city.update(p.z);
      const counts = {};
      let sc2 = 0, bl = 0, wc = 0;
      const blinkOn = Math.floor(time * 3) % 2 === 0;
      for (const c of traffic) {
        if (!c.active) continue;
        const id = c.type.id, i = counts[id] = (counts[id] ?? -1) + 1;
        put(tMesh[id], i, c.x, c.y, c.z, 1, 1, 1, (c.dir < 0 ? Math.PI : 0) + c.yaw, c.roll);
        tMesh[id].setColorAt(i, col.set(c.color));
        mCar.copy(m4);
        const wd = VM[id].wheel;
        for (const z of wd.z) for (const sx of [-1, 1]) if (wc < T.maxTraffic * 6) putWheel(tWheels, wc++, wd, sx, z, -c.odo / wd.r);
        put(tShadow, sc2++, c.x, 0.03, c.z, c.wid + 0.7, 1, c.len + 0.9, c.yaw);
        if (c.blink > 0 && blinkOn) {
          const sx = Math.sign(c.tx - c.x) || 1;
          glowSet(tBlink, bl++, c.x + sx * (c.wid / 2 - 0.12), c.type.h * 0.42, c.z - (c.len / 2 + 0.05) * c.dir);
          glowSet(tBlink, bl++, c.x + sx * (c.wid / 2 - 0.12), c.type.h * 0.36, c.z + (c.len / 2 + 0.05) * c.dir);
        }
      }
      for (const t of L.TRAFFIC) {
        const m = tMesh[t.id]; m.count = (counts[t.id] ?? -1) + 1;
        m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
      tShadow.count = sc2; tShadow.instanceMatrix.needsUpdate = true;
      tWheels.count = wc; tWheels.instanceMatrix.needsUpdate = true;
      tBlink.count = bl; tBlink.instanceMatrix.needsUpdate = true;
      // player car
      const yaw = -p.vx * 0.03, roll = p.vx * 0.012 * Math.min(1, p.speed / 20);
      if (pw) { // tumbling wreck: lift the pivot so the rotated body rests on the road
        const r = pw.roll, pt = pw.pitch, hs = (PIVOT * Math.abs(Math.cos(r)) + (p.wid / 2) * Math.abs(Math.sin(r))) * Math.abs(Math.cos(pt)) + (p.len / 2) * Math.abs(Math.sin(pt));
        carObj.position.set(p.x, hs + pw.y, p.z); carObj.rotation.set(pt, pw.yaw, r, 'YXZ');
      } else { carObj.position.set(p.x, PIVOT, p.z); carObj.rotation.set(boosting ? -0.012 : 0, yaw, roll, 'YXZ'); }
      if (!pw || pw.y > 0) spin -= p.speed * frameDt / wheelDef.r;
      let wi = 0;
      mCar.identity();
      for (const z of wheelDef.z) for (const sx of [-1, 1]) putWheel(pWheels, wi++, wheelDef, sx, z, spin);
      pWheels.instanceMatrix.needsUpdate = true;
      if (chips.count) { chipS.forEach((f, i) => put(chips, i, f.p.x, f.p.y, f.p.z, 1, 1, 1, f.r.y, f.r.z, f.r.x)); chips.instanceMatrix.needsUpdate = true; }
      pShadow.position.set(p.x, 0.035, p.z); pShadow.scale.set(p.wid + 0.8, 1, p.len + 1); pShadow.rotation.y = carObj.rotation.y;
      headPool.position.set(p.x, 0.04, p.z + 11); headPool.scale.set(9, 1, 16);
      // camera: spring chase, FOV opens with speed, pulls back on crash
      const spd = Math.min(1.3, p.speed / 55);
      if (state === 'hub') {
        const a = time * 0.18;
        camera.position.set(p.x + Math.sin(a) * 6.5, 1.6 + Math.sin(time * 0.3) * 0.4, p.z + Math.cos(a) * 7.5);
        camPos.set(p.x, 3, -8); camVel.set(0, 0, 0);
        look.set(p.x, 0.8, p.z + 0.5);
      } else if (pw && crashReal > 0.25) { // crash (after a beat of chase view): side orbit around the player, clear of every traffic box
        orbitA += openSide * 0.436 * frameDt;
        center.set(p.x, carObj.position.y, p.z);
        const rad = orbitRad(), lim = RW / 2 + 2, at = (a) => [Math.max(-lim, Math.min(lim, center.x + Math.sin(a) * rad)), center.z - Math.cos(a) * rad];
        let [cx, cz] = at(orbitA);
        if (blockedAt(cx, cz) > 2.4 && !orbitFlipped) { orbitFlipped = true; openSide = -openSide; orbitA = -orbitA; [cx, cz] = at(orbitA); }
        let cy = Math.max(3, blockedAt(cx, cz) + 1.8);
        while (losBlocked(cx, cy, cz) && orbitExtra < 0.9) { orbitExtra += 0.3; orbitA += openSide * 0.3; [cx, cz] = at(orbitA); cy = Math.max(3, blockedAt(cx, cz) + 1.8); }
        if (losBlocked(cx, cy, cz)) cy += 1.5;
        camTgt.set(cx, cy, cz - p.z);
        springFollow(camPos, camTgt, camVel, 0.28, frameDt);
        camera.position.set(camPos.x, camPos.y, p.z + camPos.z);
        look.copy(center);
      } else {
        const back = 6.4 + spd * 1.4, up = 2.55 + spd * 0.35;
        camTgt.set(p.x * 0.82, up, -back); // spring the offset from the car so speed never stretches the follow distance
        springFollow(camPos, camTgt, camVel, 0.14, frameDt);
        camera.position.set(camPos.x, camPos.y, p.z + camPos.z);
        look.set(p.x * 0.9, 1.05, p.z + 12);
      }
      camera.lookAt(look);
      if (state === 'play') camera.rotateZ(p.vx * 0.006);
      const fov = state === 'hub' ? 48 : pw && crashReal > 0.25 ? 50 : 60 + spd * 14 + (boosting ? 6 : 0);
      if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * 0.08; camera.updateProjectionMatrix(); }
      if (state === 'play' && p.speed > 40) cam.shake(0.012 * (p.speed - 40) / 20);
      followSun(p.x, 0, p.z + 8);
      s.render();
      if (state === 'play' || state === 'crash') {
        setHtml(topEl, `<span class="pill big" style="${PILL}">${Math.round(score)}</span>${prog.mode === 'time' ? ` <span class="pill big" style="${PILL}color:${timeLeft < 10 ? '#ff5577' : '#fff'}">⏱ ${timeLeft.toFixed(1)}</span> <span class="pill" style="${PILL}">CP ${cpIndex} · ${Math.max(0, Math.round(arch.position.z - p.z))} m</span>` : ` <span class="pill" style="${PILL}">${(distance / 1000).toFixed(2)} km</span>`}`);
        setHtml(speedEl, `<div class="big" style="font-size:40px;line-height:1">${L.kmh(p.speed)}</div><div style="font-size:12px">KM/H</div>`);
        setHtml(nitroEl, `<div style="font-size:12px">NITRO</div><div class="gbar" style="width:130px;height:12px"><div style="width:${Math.round(nitro * 100)}%;background:${boosting ? '#9ef0ff' : '#4dd0ff'}"></div></div>`);
        setHtml(comboEl, combo > 1 ? `<span style="display:inline-block">NEAR MISS x${combo}</span>` : '');
        if (comboPop && comboEl.firstChild) { comboPop = false; comboEl.firstChild.animate([{ transform: 'scale(1.7)', color: '#fff' }, { transform: 'scale(1)' }], { duration: 280, easing: 'cubic-bezier(.2,1.5,.4,1)' }); }
      }
    }

    buildCar(carDef());
    hub();
    await s.prewarm(); // compile every program for the post target before the first visible frame
    const loop = startLoop({ fixedUpdate, update, render });
    return {
      pause: () => loop.pause(),
      resume: () => loop.resume(),
      destroy() { loop.stop(); closePanel(); leftZ.destroy(); rightZ.destroy(); brakeB.destroy(); nitroB.destroy(); tilt.destroy(); hud.destroy(); s.dispose(); },
      test: {
        start: startRun,
        end: () => { if (state === 'play') finish('crash'); },
        get state() { return state; },
      },
    };
  },
};
