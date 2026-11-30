// Squad Gates: lead a growing squad down a lane, shoot gates, fight a boss. Portrait, 3D.
// Render stack: post (bloom + grade), shader sky + env reflections, fx3d particles, camfx shake/kick/hit-stop.
// Characters: one merged low-poly humanoid per side in one InstancedMesh, animated in the vertex shader (models.js).
import { createScene, THREE, toScreen } from '../../lib/scene3d.js';
import { startLoop } from '../../lib/loop.js';
import { createDrag } from '../../lib/controls.js';
import { createHud } from '../../lib/hud.js';
import { skyShader, envFromSky, sunShadows, pbrTex, stdMat, waterMat } from '../../lib/look.js';
import { createFx3D } from '../../lib/fx3d.js';
import { createCamFx, springFollow } from '../../lib/camfx.js';
import { mulberry32 } from '../../lib/rng.js';
import { clamp } from '../../lib/vec.js';
import * as L from './logic.js';
import * as M from './models.js';
import { createUi, ICONS, SOLDIER_SVG } from './ui.js';

const T = L.TUNING;
const BIOMES = [
  { time: 15.4, clouds: 0.5, ground: ['grass'], lane: 0xe4dccb, curb: ['#e8433b', '#ffffff'], trees: ['broad', 'pine', 'broad'], tufts: [0x5fbf45, 0xffe066, 0xff8fb1, 0xffffff, 0x8fd94f], rock: 0x9a9ca4, hill: 0x4c8f45, accent: 0x34d0ff, css: '#4fb548' },
  { time: 17.4, clouds: 0.18, ground: ['sand', 0xe9c48a], lane: 0xdcc6a0, curb: ['#ff8a2a', '#fff4dc'], trees: ['cactus'], tufts: [0xb5a05a, 0x8d9c4a, 0xd9b26a], rock: 0xc4794a, hill: 0xc9774a, accent: 0xffa040, css: '#e0a050' },
  { time: 11.5, clouds: 0.35, ground: ['sand', 0xf2f7ff], lane: 0xbcc8d6, curb: ['#2f78e0', '#ffffff'], trees: ['snowpine', 'pine'], tufts: [0xffffff, 0xdfe9f5], rock: 0x8fa0b4, hill: 0xeef4fb, accent: 0x7fe0ff, css: '#8fc8ff', snow: true },
  { time: 18.6, clouds: 0.45, water: true, lane: 0xa6a6a6, curb: ['#ffd23f', '#2a2a2a'], accent: 0xff5ab0, css: '#2f9bd6' },
];
const SOLDIER_MAX = T.maxVisible, ENEMY_MAX = 60, SHADOW_MAX = SOLDIER_MAX + ENEMY_MAX * 4 + 40;
const GATE_COL = { x: ['#3bb8ff', '#1a62c8', 0x3bb8ff], p: ['#3fe07a', '#118a3e', 0x3fe07a], m: ['#ff5a5a', '#b8121c', 0xff4a4a] };
const gateKey = (v) => (v.kind === 'x' ? 'x' : v.value >= 0 ? 'p' : 'm');
const gateText = (v) => (v.kind === 'x' ? `×${v.value}` : v.value >= 0 ? `+${v.value}` : `${v.value}`);
const easeBack = (t) => { t = clamp(t, 0, 1); const c = 2.2; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };

export default {
  id: 'squadgates',
  async mount(container, ctx) {
    const coarse = matchMedia('(pointer:coarse)').matches, startQ = coarse ? 'mid' : 'high';
    let gateT = 0;
    const s = createScene(container, { fov: 58, far: 700, fog: [70, 230], post: { quality: startQ, bloom: { strength: 0.55, threshold: 1.0, radius: 0.7 }, grade: { saturation: 1.16, contrast: 1.08, warmth: 0.06 }, vignette: 0.3, exposure: 1.05 } });
    const { scene, camera } = s;
    const sky = skyShader(s, { time: 15, clouds: 0.5, hemi: 0.55 });
    await s.idle(); // yield: keep context creation, env baking and world building in separate short tasks
    envFromSky(s, { intensity: 0.9 });
    await s.idle();
    const followSun = sunShadows(s, { extent: 26, far: 170, hq: true });
    const fx = createFx3D(s, { maxAdd: 1400, maxAlpha: 700, maxDebris: 60, trails: 2, lights: 2, ground: 0 });
    const cam = createCamFx(s, { angle: 0.04, offset: 0.35 });
    const prog = Object.assign({ coins: 0, up: {}, level: 1, maxLevel: 1 }, ctx.progress);
    let difficulty = ctx.difficulty;
    const save = () => ctx.onProgress(prog);
    save();

    // ---------- Shared assets (built once) ----------
    const uTime = { value: 0 };
    const soldierMat = s.track(M.charMaterial(0x9fd8ff, uTime)), enemyMat = s.track(M.charMaterial(0xffa070, uTime));
    const soldiers = M.charMesh(M.soldierGeo(), soldierMat, SOLDIER_MAX);
    const enemyMesh = {};
    for (const k of Object.keys(L.ENEMY_TYPES)) enemyMesh[k] = M.charMesh(M.enemyGeo(k), enemyMat, ENEMY_MAX);
    const propMat = s.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, envMapIntensity: 0.6 }));
    const shinyMat = s.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.35 }));
    const barrels = new THREE.InstancedMesh(M.barrelGeo(), shinyMat, 30);
    barrels.castShadow = true; barrels.count = 0; barrels.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const tracerMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.6, 1.4), fog: false });
    const tracers = new THREE.InstancedMesh(s.track(new THREE.BoxGeometry(0.07, 0.07, 1.3)), s.track(tracerMat), T.maxBullets);
    tracers.instanceMatrix.setUsage(THREE.DynamicDrawUsage); tracers.count = 0;
    const blobTex = s.track(new THREE.CanvasTexture((() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 2, 32, 32, 31); r.addColorStop(0, 'rgba(0,0,0,.75)'); r.addColorStop(0.55, 'rgba(0,0,0,.4)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return c; })()));
    const blobGeo = s.track(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
    const blobs = new THREE.InstancedMesh(blobGeo, s.track(new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, opacity: 0.8 })), SHADOW_MAX);
    blobs.instanceMatrix.setUsage(THREE.DynamicDrawUsage); blobs.frustumCulled = false; blobs.renderOrder = 1;
    for (const m of [soldiers, ...Object.values(enemyMesh), barrels, tracers]) m.frustumCulled = false;
    // Boss wind-up telegraph: a red ring on the ground that grows until the slam lands.
    const slamRing = new THREE.Mesh(s.track(new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2)), s.track(new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.12, 0.08), transparent: true, depthWrite: false })));
    slamRing.add(new THREE.Mesh(s.track(new THREE.CircleGeometry(0.82, 48).rotateX(-Math.PI / 2)), s.track(new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0.22, depthWrite: false }))));
    slamRing.visible = false; slamRing.renderOrder = 1; scene.add(slamRing);
    scene.add(soldiers, ...Object.values(enemyMesh), barrels, tracers, blobs);
    const shared = new Set();
    const keep = (g) => { shared.add(g); return s.track(g); };
    const treeGeos = { broad: keep(M.treeGeo('broad')), pine: keep(M.treeGeo('pine')), snowpine: keep(M.treeGeo('snowpine')), cactus: keep(M.treeGeo('cactus')) };
    const rockG = keep(M.rockGeo(1)), tuftG = keep(M.tuftGeo()), frameG = keep(M.gateFrameGeo(T.laneHalf + 0.1));
    const boxG = keep(new THREE.BoxGeometry(1, 1, 1)), coneG = keep(new THREE.ConeGeometry(1, 1, 7)), icoG = keep(new THREE.IcosahedronGeometry(1, 1)), cylG = keep(new THREE.CylinderGeometry(1, 1, 1, 12));
    const planeG = keep(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), paneG = keep(new THREE.PlaneGeometry(1, 1).rotateY(Math.PI)); // faces the chase camera
    const metalMat = stdMat(s, 0xe9edf3, { rough: 0.28, metal: 0.65 });
    const glowBasic = (c, k = 3) => s.track(new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) }));
    const texCache = new Map();
    const tex = (kind, color) => { const k = kind + color; if (!texCache.has(k)) texCache.set(k, pbrTex(s, kind, color === undefined ? {} : { color })); return texCache.get(k); };
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e3 = new THREE.Euler(), v3 = new THREE.Vector3(), sc = new THREE.Vector3(), c3 = new THREE.Color();
    const put = (m, i, x, y, z, sx, sy = sx, sz = sx, ry = 0, rx = 0, rz = 0) => { q.setFromEuler(e3.set(rx, ry, rz)); m4.compose(v3.set(x, y, z), q, sc.set(sx, sy, sz)); m.setMatrixAt(i, m4); };

    // ---------- HUD + screens ----------
    const ui = createUi(container);
    const hud = createHud(container);
    hud.root.classList.add('sg-root');
    hud.root.style.zIndex = '20';
    const hudTop = ui.el(`<div class="sg-lvchip">LV 1</div><div class="sg-prog"><i></i><b></b></div><div class="sg-pill">${ui.coinHtml}<span>0</span></div>`, 'sg-hudtop', hud.root);
    const lvChip = hudTop.children[0], progBar = hudTop.querySelector('.sg-prog i'), coinPill = hudTop.children[2], coinTxt = coinPill.querySelector('span');
    const countEl = ui.el(`${SOLDIER_SVG}<span>0</span>`, 'sg-count', hud.root), countTxt = countEl.querySelector('span');
    const bossBar = ui.el('<span></span><div><i></i></div>', 'sg-bossbar', hud.root), bossName = bossBar.querySelector('span'), bossFill = bossBar.querySelector('i');
    const drag = createDrag(container, { left: '0', width: '100%' });
    const keys = new Set(), kd = (e) => keys.add(e.code), ku = (e) => keys.delete(e.code);
    addEventListener('keydown', kd); addEventListener('keyup', ku);

    // ---------- State ----------
    let state = 'hub', lvl = null, squad = 0, sq = { x: 0, z: 0, tx: 0, vx: 0 }, fireT = 0, coinsRun = 0, enemies = [], barrelList = [], bullets = [], boss = null, bossObj = null;
    let time = 0, stats = L.squadStats(prog.up), kills = 0, peak = 0, shownSquad = 0, shownCoins = 0, overT = 0, won = false, cur = null;
    const cx = new Float32Array(SOLDIER_MAX), cz = new Float32Array(SOLDIER_MAX), born = new Float32Array(SOLDIER_MAX);
    let vis = 0, form = L.formation(0), shape = L.formationShape(1), front = [0];
    const jx = Float32Array.from({ length: SOLDIER_MAX }, () => Math.random() - 0.5), jz = Float32Array.from({ length: SOLDIER_MAX }, () => Math.random() - 0.5), spd = Float32Array.from({ length: SOLDIER_MAX }, () => Math.random());
    const closePanel = () => { cur?.remove(); cur = null; };
    const proj = new THREE.Vector3(), scr = { x: 0, y: 0, vis: false };
    const screenOf = (x, y, z) => toScreen(s, proj.set(x, y, z), scr);

    // ---------- World (rebuilt per level) ----------
    let world = null, gateTex = [];
    function disposeWorld() {
      if (!world) return;
      scene.remove(world);
      world.traverse((o) => {
        if (o.geometry && !shared.has(o.geometry)) o.geometry.dispose();
        if (o.isInstancedMesh) o.dispose();
        if (o.material && !o.material.userData.shared && o.material !== propMat && o.material !== shinyMat) o.material.dispose();
      });
      gateTex.forEach((t) => t.dispose()); gateTex = [];
      if (bossObj) bossObj.userData.mats.forEach((m) => m.dispose());
      world = null; bossObj = null;
    }
    const scatter = (geo, mat, list, cast = true, colors = null) => {
      const m = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
      list.forEach((p, i) => { put(m, i, ...p); if (colors) m.setColorAt(i, c3.set(colors[i])); });
      m.count = list.length; m.castShadow = cast; m.receiveShadow = true; world.add(m); return m;
    };
    const mesh = (geo, mat, x, y, z, sx, sy = sx, sz = sx, cast = false) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.castShadow = cast; o.receiveShadow = true; world.add(o); return o; };
    const canvasTex = (w, h, draw, rep = [1, 1]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...rep); t.anisotropy = 4; gateTex.push(t); return t; };

    function buildWorld() {
      disposeWorld();
      world = new THREE.Group();
      const B = BIOMES[lvl.theme], len = lvl.length + 120, r = mulberry32(lvl.n * 31 + 7), H = T.laneHalf;
      sky.setTime(B.time); sky.uniforms.uClouds.value = B.clouds;
      const laneEnd = lvl.length + 8, zMid = (laneEnd - 40) / 2, zLen = laneEnd + 40;
      // Lane: textured concrete/asphalt, painted lines, striped curbs.
      const laneTex = tex(B.water ? 'asphalt' : 'concrete', B.lane);
      for (const t of Object.values(laneTex)) t.repeat.set(2, zLen / 9);
      mesh(planeG, stdMat(s, 0xffffff, { tex: laneTex, rough: 1 }), 0, 0, zMid, H * 2, 1, zLen);
      const dashes = []; for (let z = -30; z < laneEnd - 2; z += 7) dashes.push([0, 0.012, z, 0.22, 1, 3.2]);
      for (const x of [-H + 0.35, H - 0.35]) dashes.push([x, 0.012, zMid, 0.14, 1, zLen]);
      scatter(planeG, stdMat(s, 0xf4f1e8, { rough: 0.6 }), dashes, false);
      const curbTex = canvasTex(64, 64, (g) => { g.fillStyle = B.curb[0]; g.fillRect(0, 0, 64, 32); g.fillStyle = B.curb[1]; g.fillRect(0, 32, 64, 32); }, [1, zLen / 2.4]);
      const curbMat = s.track(new THREE.MeshStandardMaterial({ map: curbTex, roughness: 0.5 }));
      for (const x of [-1, 1]) mesh(boxG, curbMat, x * (H + 0.28), 0.12, zMid, 0.56, 0.24, zLen, true);
      if (B.water) buildBridge(B, len, r); else buildLand(B, len, r);
      buildGates();
      // Boss gate: pillars + banner at the end of the lane.
      const bannerTex = canvasTex(512, 96, (g, w, h) => {
        for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? '#1b1b22' : '#e1251b'; g.beginPath(); g.moveTo(i * 36, 0); g.lineTo(i * 36 + 36, 0); g.lineTo(i * 36, h); g.lineTo(i * 36 - 36, h); g.fill(); }
        g.fillStyle = '#10141c'; g.fillRect(120, 10, 272, 76);
        g.font = '900 60px "Arial Black", Roboto, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffd23f'; g.fillText('BOSS', w / 2, h / 2 + 3);
      });
      mesh(paneG, s.track(new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.7, side: THREE.DoubleSide })), 0, 5.1, lvl.length - 14, 2 * H + 1.2, 1.5, 1);
      for (const x of [-1, 1]) { mesh(boxG, metalMat, x * (H + 0.7), 2.9, lvl.length - 14, 0.6, 5.8, 0.6, true); mesh(boxG, glowBasic(B.accent, 4), x * (H + 0.7), 5.95, lvl.length - 14, 0.7, 0.18, 0.7); }
      // Boss arena: stone disc with a glowing rim, pillars with braziers behind the boss.
      const az = lvl.length + 20;
      const stone = tex('concrete', B.water ? 0x9a948a : 0xc9c1b0);
      mesh(cylG, stdMat(s, 0xffffff, { tex: stone, rough: 1 }), 0, -0.25, az, 13, 0.52, 13);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(13, 0.16, 6, 64), glowBasic(B.accent, 3.5)); ring.rotation.x = Math.PI / 2; ring.position.set(0, 0.02, az); world.add(ring);
      const pil = [];
      for (let i = 0; i < 7; i++) { const a = Math.PI * (0.12 + (i / 6) * 0.76); pil.push([Math.cos(a) * 14.5, 0, az + Math.sin(a) * 14.5]); }
      scatter(boxG, stdMat(s, 0xffffff, { tex: stone, rough: 1 }), pil.map(([x, , z]) => [x, 2.5, z, 1.2, 5, 1.2]));
      scatter(cylG, metalMat, pil.map(([x, , z]) => [x, 5.15, z, 0.85, 0.3, 0.85]), false);
      scatter(icoG, glowBasic(0xff9a3a, 5), pil.map(([x, , z]) => [x, 5.6, z, 0.45, 0.6, 0.45]), false);
      scatter(boxG, s.track(new THREE.MeshStandardMaterial({ color: B.accent, roughness: 0.8, side: THREE.DoubleSide })), pil.map(([x, , z]) => [x, 3.4, z - 0.65, 0.95, 2.2, 0.05]), false);
      // Boss: built with the level (no mid-run hitch) and standing in its arena from the start.
      const bt = lvl.boss, mats = [new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15 }), new THREE.MeshBasicMaterial({ color: 0xffffff })];
      const eye = { giant: [5, 2.4, 0.5], walker: [6, 0.5, 0.3], colossus: [0.6, 3.5, 6] }[bt.id];
      mats[1].color.setRGB(...eye);
      const rimU = { value: 0 };
      mats[0].onBeforeCompile = (sh) => { sh.uniforms.uHot = rimU; sh.fragmentShader = 'uniform float uHot;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', 'float fr = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.0);\noutgoingLight += vec3(1.0, 0.55, 0.4) * fr * 0.6 + vec3(2.6, 0.4, 0.12) * uHot * (0.12 + fr * 1.6);\n#include <opaque_fragment>'); };
      mats[0].customProgramCacheKey = () => 'sgboss';
      bossObj = M.bossModel(s, bt.id, mats[0], mats[1]);
      bossObj.userData.mats = mats; bossObj.userData.hot = rimU;
      bossObj.scale.setScalar(bt.id === 'colossus' ? 1.7 : bt.id === 'walker' ? 1.5 : 1.35);
      bossObj.position.set(0, 0, az); bossObj.rotation.y = Math.PI;
      world.add(bossObj);
      scene.add(world);
      warmUp();
    }

    function buildLand(B, len, r) {
      const gt = tex(B.ground[0], B.ground[1]);
      for (const t of Object.values(gt)) t.repeat.set(70, (len + 500) / 8);
      mesh(planeG, stdMat(s, 0xffffff, { tex: gt, rough: 1 }), 0, -0.03, len / 2 - 40, 560, 1, len + 500);
      const trees = Object.fromEntries(B.trees.map((k) => [k, []])), rocks = [], rockC = [], tufts = [], tuftC = [], hills = [], hillC = [];
      for (let z = -40; z < len + 60; z += 2.2) {
        for (const side of [-1, 1]) {
          if (r() < 0.62) { const k = B.trees[Math.floor(r() * B.trees.length)], d = 2.6 + r() ** 1.6 * 34; trees[k].push([side * (T.laneHalf + d), 0, z + r() * 2, 0.8 + r() * 0.9, 0.8 + r() * 1.1, 0.8 + r() * 0.9, r() * 6]); }
          if (r() < 0.35) { const s0 = 0.3 + r() * 1.3; rocks.push([side * (T.laneHalf + 1.5 + r() * 30), s0 * 0.2, z, s0, s0 * (0.6 + r() * 0.6), s0, r() * 6]); rockC.push(c3.set(B.rock).offsetHSL(0, 0, (r() - 0.5) * 0.12).getHex()); }
          for (let k = 0; k < 1; k++) { tufts.push([side * (T.laneHalf + 0.8 + r() ** 2 * 12), 0, z + r() * 2, 0.5 + r() * 0.7, 0.5 + r() * 0.8, 0.5 + r() * 0.7, r() * 6]); tuftC.push(B.tufts[Math.floor(r() * B.tufts.length)]); }
        }
      }
      for (let i = 0; i < 40; i++) { const side = i % 2 ? 1 : -1, h = 18 + r() * 40; hills.push([side * (120 + r() * 140), -6, (i / 40) * (len + 400) + 20, 40 + r() * 50, h, 40 + r() * 50, r() * 6]); hillC.push(c3.set(B.hill).offsetHSL(0, 0, (r() - 0.5) * 0.1).getHex()); }
      for (const [k, list] of Object.entries(trees)) scatter(treeGeos[k], propMat, list);
      scatter(rockG, propMat, rocks, false, rockC);
      scatter(tuftG, propMat, tufts, false, tuftC);
      scatter(B.water ? coneG : rockG, propMat, hills, false, hillC);
    }

    function buildBridge(B, len, r) {
      const wm = waterMat(s, { color: 0x0e4a63, repeat: [60, 60], speed: 0.6, normal: 0.8 });
      mesh(planeG, wm, 0, -9, len / 2, 1400, 1, len + 900);
      const H = T.laneHalf, zMid = len / 2 - 40, zLen = len + 80;
      const deck = tex('concrete', 0x8d8a84);
      for (const t of Object.values(deck)) t.repeat.set(1, zLen / 10);
      mesh(boxG, stdMat(s, 0xffffff, { tex: deck, rough: 1 }), 0, -0.6, zMid, 2 * H + 3.2, 1.2, zLen, true);
      const red = stdMat(s, 0xc8402e, { rough: 0.45, metal: 0.3 });
      for (const x of [-1, 1]) { mesh(boxG, red, x * (H + 1.4), 0.55, zMid, 0.3, 1.1, zLen, true); mesh(boxG, metalMat, x * (H + 1.4), 1.15, zMid, 0.4, 0.12, zLen); mesh(boxG, red, x * (H + 1.55), -1.4, zMid, 0.5, 1.6, zLen); }
      const posts = [], towers = [], cables = [], lamps = [], lampHeads = [];
      for (let z = -30; z < len; z += 3) for (const x of [-1, 1]) posts.push([x * (H + 1.4), 0.55, z, 0.12, 1.1, 0.12]);
      for (let z = 40; z < len - 20; z += 90) {
        for (const x of [-1, 1]) {
          towers.push([x * (H + 2.6), 10, z, 1.4, 22, 1.6]);
          for (let k = 1; k <= 6; k++) for (const dz of [-1, 1]) {
            const a = new THREE.Vector3(x * (H + 2.6), 20.5, z), b = new THREE.Vector3(x * (H + 1.5), 1.2, z + dz * k * 7), d = b.clone().sub(a), Lc = d.length();
            q.setFromUnitVectors(v3.set(0, 1, 0), d.normalize()); e3.setFromQuaternion(q, 'YXZ');
            cables.push({ p: a.clone().add(b).multiplyScalar(0.5), L: Lc, q: q.clone() });
          }
        }
        towers.push([0, 20.8, z, 2 * H + 6.6, 1.4, 1.4]);
      }
      for (let z = 10; z < len; z += 24) for (const x of [-1, 1]) { lamps.push([x * (H + 1.9), 3, z, 0.12, 6, 0.12]); lampHeads.push([x * (H + 1.5), 6, z, 0.9, 0.18, 0.4]); }
      scatter(boxG, metalMat, posts, false);
      scatter(boxG, red, towers);
      const cm = new THREE.InstancedMesh(cylG, metalMat, cables.length);
      cables.forEach((c, i) => { m4.compose(c.p, c.q, sc.set(0.07, c.L, 0.07)); cm.setMatrixAt(i, m4); });
      world.add(cm);
      scatter(boxG, metalMat, lamps, false);
      scatter(boxG, glowBasic(0xffd9a0, 6), lampHeads, false);
      // Islands and a lit skyline on the horizon.
      const isl = [], islC = [], city = [];
      for (let i = 0; i < 26; i++) { const side = i % 2 ? 1 : -1; isl.push([side * (70 + r() * 160), -10, i * (len + 300) / 26 - 40, 25 + r() * 40, 10 + r() * 22, 25 + r() * 40, r() * 6]); islC.push(c3.set(0x3e7a4a).offsetHSL(0, 0, (r() - 0.5) * 0.12).getHex()); }
      scatter(rockG, propMat, isl, false, islC);
      for (let i = 0; i < 22; i++) { const w = 10 + r() * 14, h = 20 + r() * 70; city.push([(r() - 0.5) * 260, h / 2 - 9, len + 140 + r() * 120, w, h, w]); }
      scatter(boxG, stdMat(s, 0xffffff, { tex: pbrTex(s, 'facade', { lit: 0.45, repeat: [2, 5] }), rough: 0.9, glow: 2.4 }), city, false);
    }

    // Gates: one instanced frame mesh, neon strips, and two glass panes per gate with canvas-drawn values.
    function drawGate(g, side) {
      const v = g[side], c = g.cv[side].getContext('2d'), [a, b] = GATE_COL[gateKey(v)];
      c.clearRect(0, 0, 256, 160);
      const gr = c.createLinearGradient(0, 0, 0, 160); gr.addColorStop(0, `${a}d0`); gr.addColorStop(1, `${b}90`);
      c.fillStyle = gr; c.fillRect(0, 0, 256, 160);
      c.fillStyle = 'rgba(255,255,255,0.16)'; c.beginPath(); c.moveTo(30, 0); c.lineTo(100, 0); c.lineTo(46, 160); c.lineTo(-24, 160); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.08)'; c.beginPath(); c.moveTo(120, 0); c.lineTo(140, 0); c.lineTo(86, 160); c.lineTo(66, 160); c.fill();
      c.lineWidth = 7; c.strokeStyle = a; c.strokeRect(3.5, 3.5, 249, 153);
      c.font = '900 96px "Arial Black", Roboto, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
      c.lineWidth = 16; c.strokeStyle = '#0d1b36'; c.strokeText(gateText(v), 128, 86); c.fillStyle = '#ffffff'; c.fillText(gateText(v), 128, 86);
      g.tex[side].needsUpdate = true;
      const k = gateKey(v); g.neonCol[side] = GATE_COL[k][2];
    }
    let neon = null;
    function buildGates() {
      const frames = new THREE.InstancedMesh(frameG, shinyMat, Math.max(1, lvl.gates.length));
      frames.castShadow = true; frames.receiveShadow = true;
      neon = new THREE.InstancedMesh(boxG, s.track(new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3.2, 3.2) })), Math.max(1, lvl.gates.length * 4));
      lvl.gates.forEach((g, i) => {
        put(frames, i, 0, 0, g.z, 1);
        g.cv = {}; g.tex = {}; g.pane = {}; g.neonCol = {}; g.hitT = { left: -9, right: -9 }; g.passT = { left: -9, right: -9 };
        for (const side of ['left', 'right']) {
          const cv = document.createElement('canvas'); cv.width = 256; cv.height = 160;
          const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; gateTex.push(t); // re-uploaded on hits: keep it cheap
          g.cv[side] = cv; g.tex[side] = t;
          const p = new THREE.Mesh(paneG, new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, side: THREE.DoubleSide, color: new THREE.Color(1.25, 1.25, 1.25) }));
          p.position.set(side === 'left' ? -T.laneHalf / 2 - 0.05 : T.laneHalf / 2 + 0.05, 1.62, g.z); p.scale.set(T.laneHalf - 0.4, 2.75, 1); p.renderOrder = 2;
          world.add(p); g.pane[side] = p;
        }
      });
      world.add(frames, neon);
    }
    function resetGates() {
      const src = L.generateLevel(lvl.n).gates;
      lvl.gates.forEach((g, i) => {
        g.left = { ...src[i].left }; g.right = { ...src[i].right }; g.used = false;
        for (const side of ['left', 'right']) { drawGate(g, side); g.pane[side].visible = true; g.hitT[side] = g.passT[side] = -9; }
      });
    }

    // Render once from the arena so every program (boss included) compiles at level load, not when the boss appears.
    let booting = true; // mount runs s.prewarm() first, then this
    function warmUp() {
      if (booting) return;
      // Several views along the lane so every buffer, texture and shadow program is uploaded before play.
      for (const z of [0, lvl.length * 0.35, lvl.length * 0.7, lvl.length - 8]) { camera.position.set(0, 10, z - 10); camera.lookAt(0, 1, z + 25); followSun(0, 0, z + 8); s.render(); }
      bossObj.visible = true;
      // One more frame with tracers, particles and the slam ring live so their first real use costs nothing.
      put(tracers, 0, 0, 1, lvl.length + 6, 1); tracers.count = 1; slamRing.visible = true; slamRing.position.set(0, 0.06, lvl.length + 10);
      fx.spawn('add', { x: 0, y: 2, z: lvl.length + 8, size: 1, life: 0.05, color: [2, 2, 2], frame: 6 }); fx.spawn('alpha', { x: 0, y: 2, z: lvl.length + 8, size: 1, life: 0.05, color: [1, 1, 1], alpha: 0.5, frame: 0 });
      fx.update(0.001); s.render(); tracers.count = 0; slamRing.visible = false;
      // Also compile meshes that are empty until play starts (tracers, particles) with the post target's settings.
      const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
      s.renderer.setRenderTarget(rt); s.renderer.compile(scene, camera); s.renderer.setRenderTarget(null); rt.dispose();
    }

    // ---------- Hub ----------
    function hub() {
      closePanel(); state = 'hub'; hud.root.style.display = 'none'; snapCam = true;
      if (!lvl || lvl.n !== prog.level) { lvl = L.generateLevel(prog.level); buildWorld(); }
      resetRun();
      const B = L.BIOMES;
      const levels = Array.from({ length: T.levels }, (_, i) => i + 1).map((n) => `<button class="sg-lv ${n === prog.level ? 'on' : ''} ${n % 10 === 0 ? 'boss' : ''}" style="--b:${BIOMES[L.biomeOf(n)].css}" data-act="lvl" data-v="${n}" ${n > prog.maxLevel ? 'disabled' : ''} aria-label="Level ${n}">${n > prog.maxLevel ? '<i></i>' : n}</button>`).join('');
      const cards = Object.entries(T.upgrades).map(([k, u]) => {
        const lv = prog.up[k] || 0, cost = L.upgradeCost(k, lv), maxed = lv >= u.max;
        const pips = Array.from({ length: u.max }, (_, i) => `<i class="${i < lv ? 'on' : ''}"></i>`).join('');
        return `<button class="sg-card ${maxed ? 'max' : prog.coins < cost ? 'poor' : ''}" data-act="up" data-v="${k}" ${maxed || prog.coins < cost ? 'aria-disabled="true"' : ''}><b>${u.name.toUpperCase()}</b>${ICONS[k]}<span class="sg-pips">${pips}</span><span class="sg-cost">${maxed ? 'MAX' : `${ui.coinHtml}${cost}`}</span></button>`;
      }).join('');
      cur = ui.el(`<div class="sg-top"><span class="sg-pill">${ui.coinHtml}<span>${prog.coins}</span></span><span class="sg-pill" style="padding-left:12px">BEST ${ctx.getBest() ?? 0}</span></div>
        <div class="sg-logo">SQUAD<span>GATES</span><small>${B[lvl.theme].toUpperCase()}</small></div><div class="sg-gap"></div>
        <div class="sg-sec">LEVEL</div><div class="sg-levels">${levels}</div>
        <div class="sg-cards">${cards}</div>
        <div class="sg-diff">${['easy', 'normal', 'hard'].map((d) => `<button class="${d === difficulty ? 'on' : ''}" data-act="diff" data-v="${d}">${d.toUpperCase()}</button>`).join('')}</div>
        <button class="sg-btn green sg-play" data-act="play">Play <small>level ${prog.level} · ${B[lvl.theme]}</small></button>`, 'sg-hub');
      cur.dataset.q = 'hub';
      cur.querySelector('.sg-lv.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
      wireAll(cur, {
        play: startRun,
        diff: (v) => { difficulty = v; ctx.setDifficulty(v); hub(); },
        lvl: (v) => { prog.level = +v; save(); hub(); },
        up: (k) => { const lv = prog.up[k] || 0, c = L.upgradeCost(k, lv); if (lv < T.upgrades[k].max && prog.coins >= c) { prog.coins -= c; prog.up[k] = lv + 1; save(); hub(); } },
      });
    }
    const wireAll = (el, h) => el.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); h[b.dataset.act]?.(b.dataset.v); }));

    function resetRun() {
      stats = L.squadStats(prog.up);
      squad = stats.start; peak = squad; sq = { x: 0, z: 0, tx: 0, vx: 0 }; fireT = 0; coinsRun = 0; kills = 0; overT = 0; won = false;
      shownSquad = squad; shownCoins = prog.coins;
      const hpm = T.hpMult[difficulty];
      enemies = lvl.enemies.map((e) => ({ ...e, hp: e.hp * hpm, max: e.hp * hpm, alive: true, active: false, flash: 0, dieT: -1, ph: Math.random() * 7 }));
      barrelList = lvl.barrels.map((b) => ({ ...b, alive: true, hit: 0 }));
      resetGates();
      bullets = []; boss = null; vis = 0; setFormation();
      bossObj.position.set(0, 0, lvl.length + 20); bossObj.rotation.set(0, Math.PI, 0); bossObj.visible = true;
      const u = bossObj.userData; u.body.rotation.set(0, 0, 0); u.arms.forEach((a) => a.rotation.set(0, 0, 0)); u.hot.value = 0;
    }

    function startRun() {
      closePanel();
      if (lvl.n !== prog.level) { lvl = L.generateLevel(prog.level); buildWorld(); }
      resetRun();
      state = 'run'; hud.root.style.display = '';
      s.post.resetQuality(); // fresh warm-up for the quality governor each run
      lvChip.textContent = `LV ${lvl.n}`;
      const h = ui.el('DRAG TO STEER<i></i>', 'sg-hint', hud.root); setTimeout(() => h.remove(), 3300);
    }

    function finish(win) {
      if (state === 'over') return;
      state = 'over'; won = win; overT = 0; bossBar.style.display = 'none';
      const bonus = L.coinsForLevel(lvl.n, squad, win), earned = coinsRun + bonus;
      prog.coins += earned;
      if (win && lvl.n === prog.maxLevel && prog.maxLevel < T.levels) prog.maxLevel++;
      if (win && prog.level < prog.maxLevel) prog.level++;
      save();
      const score = (win ? lvl.n * 1000 : 0) + peak * 10 + kills * 5;
      const nb = ctx.onScore(score);
      hud.root.style.display = 'none';
      const stars = win ? (squad >= peak * 0.5 ? 3 : squad >= peak * 0.2 ? 2 : 1) : 0;
      cur = ui.el(`<div class="sg-ribbon ${win ? '' : 'lose'}"><small>LEVEL ${lvl.n}</small>${win ? 'CLEARED!' : 'SQUAD LOST'}</div>
        <div class="sg-stars">${[0, 1, 2].map((i) => `<div class="sg-star ${i < stars ? 'on' : ''}" style="animation-delay:${0.35 + i * 0.22}s"></div>`).join('')}</div>
        <div class="sg-box"><div class="sg-earn">${ui.coinHtml}<span>+0</span></div>
          ${nb ? '<div style="text-align:center;margin:2px 0 6px"><span class="sg-new">NEW BEST</span></div>' : ''}
          <div class="sg-row"><span>SCORE</span><span>${score}</span></div><div class="sg-row"><span>BIGGEST SQUAD</span><span>${peak}</span></div><div class="sg-row"><span>ENEMIES DEFEATED</span><span>${kills}</span></div></div>
        <div class="sg-resbtns"><button class="sg-btn green" data-act="next">${win ? 'Next ▶' : 'Retry'}</button><button class="sg-btn" data-act="hub">Hub</button></div>`, 'sg-res');
      cur.dataset.q = 'results';
      wireAll(cur, { next: startRun, hub });
      const earnEl = cur.querySelector('.sg-earn span'), t0 = performance.now();
      const tick = () => { if (!earnEl.isConnected) return; const k = Math.min(1, (performance.now() - t0 - 350) / 900); earnEl.textContent = `+${Math.round(earned * Math.max(0, k) ** 0.6)}`; if (k < 1) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      if (win) fx.confetti({ x: sq.x, y: 3, z: sq.z + 4 }, 90);
    }

    // ---------- Gameplay helpers ----------
    function setFormation() {
      vis = Math.min(squad, SOLDIER_MAX);
      shape = L.formationShape(squad);
      form = L.formation(squad);
      front = [...form.keys()].sort((a, b) => form[b][1] - form[a][1]).slice(0, 5);
    }
    function changeSquad(n, at) {
      const before = squad, oldVis = vis;
      squad = Math.max(0, n); peak = Math.max(peak, squad);
      setFormation();
      for (let i = oldVis; i < vis; i++) { born[i] = time + (i - oldVis) * 0.004; cx[i] = (at ? at.x - sq.x : 0) * 0.5; cz[i] = shape.rz * 0.8; }
      if (vis < oldVis) for (let i = vis; i < Math.min(oldVis, vis + 10); i++) soldierPoof(sq.x + cx[i], sq.z + cz[i]);
      if (squad <= 0 && before > 0 && (state === 'run' || state === 'boss')) {
        state = 'dying'; ui.banner('SQUAD LOST'); cam.slowMo(0.8, 0.35);
        setTimeout(() => { if (state === 'dying') finish(false); }, 1100);
      }
    }
    function soldierPoof(x, z) {
      fx.spawn('alpha', { x, y: 0.7, z, vx: 0, vy: 1, vz: 0, size: [0.5, 1.6], life: 0.6, color: [0.75, 0.85, 1], alpha: 0.6, drag: 2, frame: 0 });
      for (let k = 0; k < 3; k++) fx.spawn('alpha', { x, y: 0.8, z, vx: (Math.random() - 0.5) * 6, vy: 3 + Math.random() * 4, vz: (Math.random() - 0.5) * 6, size: 0.16, life: 0.9, color: [0.18, 0.47, 0.88], alpha: 1, frame: 4, grav: 16, spin: 8, bounce: true });
    }
    function popAt(x, y, z, text, color, size) { const p = screenOf(x, y, z); if (p.vis) ui.pop(p.x, p.y, text, color, size); }
    // Squad changes pop beside the count pill (side -1 left, 1 right) so they never cover it.
    const popSquad = (text, color, size, side) => ui.pop(countEl.offsetLeft + countEl.offsetWidth / 2 + side * (countEl.offsetWidth / 2 + size), countEl.offsetTop + 14, text, color, size);
    let flying = 0;
    function flyCoins(x, y, z, n) {
      coinsRun += n;
      const p = screenOf(x, y, z);
      if (!p.vis || flying > 10) { shownCoins += n; return; }
      const target = coinPill.querySelector('.sg-coin').getBoundingClientRect(), base = container.getBoundingClientRect();
      for (let k = 0; k < Math.min(n, 3); k++) {
        const c = ui.el(ui.coinHtml, 'sg-fly', hud.root); flying++;
        const sx = p.x + (Math.random() - 0.5) * 24, sy = p.y + (Math.random() - 0.5) * 16, tx = target.left - base.left, ty = target.top - base.top;
        const a = c.animate([{ transform: `translate(${sx}px,${sy}px) scale(.6)` }, { transform: `translate(${sx + (Math.random() - 0.5) * 50}px,${sy - 60}px) scale(1.3)`, offset: 0.3 }, { transform: `translate(${tx}px,${ty}px) scale(.9)` }], { duration: 650 + k * 90, easing: 'ease-in' });
        a.onfinish = () => { c.remove(); flying--; if (k === Math.min(n, 3) - 1) { shownCoins += n; ui.bump(coinPill); } };
      }
    }
    function hurtEnemy(e, d, bx) {
      e.hp -= d; e.flash = 0.07;
      if (e.hp <= 0 && e.alive) {
        e.alive = false; e.dieT = 0; kills++;
        const t = L.ENEMY_TYPES[e.type], k = t.scale;
        c3.set(t.color);
        fx.spawn('add', { x: e.x, y: 0.9 * k, z: e.z, size: [1.2 * k, 2.4 * k], life: 0.14, color: [4, 4, 4], frame: 1 });
        for (let i = 0; i < 5; i++) fx.spawn('alpha', { x: e.x, y: 0.9 * k, z: e.z, vx: (Math.random() - 0.5) * 7, vy: 3 + Math.random() * 5, vz: 2 + Math.random() * 4, size: 0.18 * k, life: 1, color: [c3.r, c3.g, c3.b], alpha: 1, frame: 4, grav: 18, spin: 10, bounce: true });
        fx.spawn('alpha', { x: e.x, y: 0.5, z: e.z, vy: 0.6, size: [0.6 * k, 2 * k], life: 0.8, color: [0.8, 0.78, 0.74], alpha: 0.45, drag: 2, frame: 0 });
        e.knock = bx === undefined ? 0 : clamp(e.x - bx, -1, 1);
        flyCoins(e.x, 1.4 * k, e.z, L.KILL_COINS[e.type]);
        if (e.type === 'brute') cam.shake(0.18);
      }
    }
    function explode(b) {
      b.alive = false;
      fx.explosion({ x: b.x, y: 0.8, z: b.z }, 0.9);
      cam.hitStop(0.05); cam.kick(4);
      popAt(b.x, 2.5, b.z, 'BOOM!', '#ffb703', 40);
      for (const e of enemies) if (e.alive && Math.hypot(e.x - b.x, e.z - b.z) < 4.8) hurtEnemy(e, 999, b.x);
      flyCoins(b.x, 1, b.z, L.KILL_COINS.barrel);
      if (Math.abs(b.z - sq.z) < shape.rz + 2.5 && Math.abs(b.x - sq.x) < shape.rx + 2.5) changeSquad(squad - 3, null);
    }

    // ---------- Simulation ----------
    function fixedUpdate(dtReal) { const t0 = performance.now(); fixedStep(dtReal); prof.sim = Math.max(prof.sim * 0.97, performance.now() - t0); }
    function fixedStep(dtReal) {
      const dt = dtReal * cam.timeScale;
      time += dt;
      for (const e of enemies) if (e.dieT >= 0) e.dieT += dt;
      if (state === 'hub' || state === 'over') { overT += dt; return; }
      const R = shape;
      // steering (drag + keyboard), limited so the whole formation stays on the lane
      const d = drag.take(), kx = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
      const lim = T.laneHalf - Math.min(R.rx + 0.25, T.laneHalf - 0.4);
      // minus: the camera looks down +z, so world +x is screen-left; a rightward swipe must move the squad right
      if (state !== 'dying') sq.tx = clamp(sq.tx - d.dx * T.steer - kx * 9 * dt, -lim, lim);
      const px = sq.x;
      sq.x += (sq.tx - sq.x) * Math.min(1, dt * 11);
      sq.vx = (sq.x - px) / Math.max(dt, 1e-4);
      if (state === 'run') sq.z += T.runSpeed * dt;
      // firing
      fireT -= dt;
      if (fireT <= 0 && squad > 0 && state !== 'dying') {
        fireT = 1 / stats.fireRate;
        const n = Math.min(squad, T.shootersPerVolley), dmg = L.bulletDamage(squad, stats);
        for (let i = 0; i < n && bullets.length < T.maxBullets; i++) {
          const j = Math.floor(Math.random() * vis), x = sq.x + cx[j] + 0.04, z = sq.z + cz[j] + 0.8;
          bullets.push({ x, z, y: 0.92 * R.scale, vx: (Math.random() - 0.5) * 1.2, d: 0, dmg, g: false });
          if (i < 3) fx.muzzle({ x, y: 0.93 * R.scale, z: z - 0.05 }, v3.set(0, 0, 1), 0.55);
        }
      }
      // Gate shots: a fixed trickle from the front rank, not scaled by fire-rate upgrades (GSG-2: each hit is +1).
      gateT -= dt;
      if (gateT <= 0 && squad > 0 && state === 'run') {
        gateT = 1 / T.gateRate;
        const j = front[Math.floor(Math.random() * front.length)], x = sq.x + cx[j] + 0.04, z = sq.z + cz[j] + 0.8;
        bullets.push({ x, z, y: 0.92 * R.scale, vx: 0, d: 0, dmg: L.bulletDamage(squad, stats), g: true });
      }
      for (const b of bullets) {
        const pz = b.z;
        b.z += T.bulletSpeed * dt; b.x += b.vx * dt; b.d += T.bulletSpeed * dt;
        if (b.d > T.bulletRange) { b.dead = true; continue; }
        for (const g of lvl.gates) {
          if (!b.g || b.d > T.gateRange || g.used || pz > g.z || b.z < g.z) continue; // other bullets fly through the glass
          const side = b.x < 0 ? 'left' : 'right';
          if (g[side].kind !== 'x') {
            L.hitGate(g[side]); g.dirty = g.dirty || {}; g.dirty[side] = true; g.hitT[side] = time; b.dead = true;
            if (Math.random() < 0.35) fx.hitSpark({ x: b.x, y: b.y, z: g.z - 0.1 }, v3.set(0, 0.3, -1), GATE_COL[gateKey(g[side])][2]);
          }
          break;
        }
        if (b.dead) continue;
        for (const e of enemies) {
          if (!e.alive || !e.active) continue;
          const r = 0.45 * L.ENEMY_TYPES[e.type].scale;
          if (Math.abs(e.z - b.z) < r + 0.4 && Math.abs(e.x - b.x) < r + 0.1) {
            hurtEnemy(e, b.dmg, b.x); b.dead = true;
            if (Math.random() < 0.45) fx.hitSpark({ x: b.x, y: b.y + 0.2, z: e.z - 0.3 }, v3.set(0, 0.4, -1), 0xffc060);
            break;
          }
        }
        if (b.dead) continue;
        for (const br of barrelList) if (br.alive && Math.abs(br.z - b.z) < 0.7 && Math.abs(br.x - b.x) < 0.6) { br.hp -= 1; br.hit = time; b.dead = true; fx.hitSpark({ x: b.x, y: 0.8, z: br.z - 0.4 }, v3.set(0, 0.3, -1), 0xffd23f); if (br.hp <= 0) explode(br); break; }
        if (boss && !b.dead && boss.hp > 0 && boss.phase !== 'roar' && Math.abs(boss.z - b.z) < 1.6 && Math.abs(boss.x - b.x) < 2.4 * boss.k) {
          boss.hp -= b.dmg; boss.flash = 0.06; b.dead = true;
          if (Math.random() < 0.3) fx.hitSpark({ x: b.x, y: 2 + Math.random() * 3, z: boss.z - 1.2 }, v3.set(0, 0.3, -1), 0xffb060);
        }
      }
      bullets = bullets.filter((b) => !b.dead);
      // gates (trigger when the front of the squad reaches them)
      for (const g of lvl.gates) {
        if (g.used || sq.z + R.rz * 0.5 < g.z) continue;
        g.used = true;
        const side = sq.x < 0 ? 'left' : 'right', v = g[side];
        g.passT[side] = time;
        const before = squad;
        changeSquad(L.applyGate(squad, v), { x: g.pane[side].position.x });
        const diff = squad - before, col = GATE_COL[gateKey(v)][2];
        popSquad(diff >= 0 ? `+${diff}` : `${diff}`, diff >= 0 ? '#7dff9a' : '#ff6b6b', diff >= 0 ? 52 : 44, diff >= 0 ? -1 : 1);
        if (v.kind === 'x' && diff > 0) { ui.banner(`×${v.value}`, 'SQUAD DOUBLED'); countEl.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.6)' }, { transform: 'scale(1)' }], { duration: 500, easing: 'ease-out' }); }
        c3.set(col);
        for (let i = 0; i < 18; i++) fx.spawn('alpha', { x: g.pane[side].position.x + (Math.random() - 0.5) * 4, y: 0.5 + Math.random() * 2.6, z: g.z, vx: (Math.random() - 0.5) * 6, vy: 2 + Math.random() * 5, vz: 3 + Math.random() * 6, size: 0.3, life: 1.1, color: [c3.r, c3.g, c3.b], alpha: 0.8, frame: 4, grav: 14, spin: 9, bounce: true });
        fx.spawn('add', { x: g.pane[side].position.x, y: 1.6, z: g.z, size: [2, 6], life: 0.3, color: [c3.r * 3, c3.g * 3, c3.b * 3], frame: 3 });
        if (diff > 0) { cam.kick(diff > 15 ? 5 : 3); if (diff >= 20 && v.kind !== 'x') ui.banner(`+${diff}`, 'SOLDIERS!'); } else cam.shake(0.25);
      }
      // enemies
      for (const e of enemies) {
        if (!e.alive) continue;
        if (!e.active && e.z - sq.z < 42) e.active = true;
        if (!e.active) continue;
        e.flash -= dt;
        const t = L.ENEMY_TYPES[e.type];
        if (t.speed) { e.z -= t.speed * dt; e.x = clamp(e.x + clamp(sq.x - e.x, -1, 1) * t.speed * 0.4 * dt, -T.laneHalf + 0.5, T.laneHalf - 0.5); }
        const dx = (e.x - sq.x) / (R.rx + 0.5 * t.scale), dz = (e.z - sq.z) / (R.rz + 0.5 * t.scale);
        if (dx * dx + dz * dz < 1) {
          e.alive = false; e.dieT = 0; e.knock = 0;
          fx.spawn('add', { x: e.x, y: 1, z: e.z, size: [1, 2.6], life: 0.15, color: [5, 2.5, 1.5], frame: 1 });
          const lost = L.contactLoss(squad, t.power);
          changeSquad(squad - lost, null);
          popSquad(`-${lost}`, '#ff6b6b', 34, 1);
          cam.shake(0.12 + t.power * 0.03);
        }
        if (e.z < sq.z - R.rz - 6) e.alive = false;
      }
      for (const b of barrelList) if (b.alive && Math.abs(b.z - sq.z) < R.rz * 0.8 + 0.5 && Math.abs(b.x - sq.x) < R.rx + 0.5) explode(b);
      // boss phase
      if (state === 'run' && sq.z >= lvl.length) {
        state = 'boss';
        const hp = L.bossHp(lvl.boss.hp * T.hpMult[difficulty], squad, stats);
        boss = { ...lvl.boss, hp, max: hp, x: 0, z: lvl.length + 20, k: bossObj.scale.x, phase: 'roar', t: 0, flash: 0, walk: 0, slams: 0 };
        ui.banner('BOSS!', lvl.boss.name.toUpperCase()); cam.kick(6); cam.shake(0.3);
        bossName.textContent = boss.name.toUpperCase(); bossBar.style.display = 'block';
      }
      if (boss) updateBoss(dt, R);
      // gate labels redraw at most once per step
      for (const g of lvl.gates) if (g.dirty && time - (g.drawT || 0) > 0.1) { for (const side in g.dirty) drawGate(g, side); g.dirty = null; g.drawT = time; }
    }

    function updateBoss(dt, R) {
      boss.flash -= dt; boss.t += dt;
      if (boss.phase === 'dead') return;
      if (boss.hp <= 0) {
        boss.phase = 'dead'; boss.t = 0;
        const p = { x: boss.x, y: 3, z: boss.z };
        fx.explosion({ ...p, z: p.z + 1.5 }, 0.8); cam.hitStop(0.1); cam.slowMo(0.9, 0.3); cam.kick(10); cam.shake(0.9);
        setTimeout(() => fx.explosion({ x: boss.x - 1.5, y: 4.5, z: boss.z + 2 }, 0.55), 300);
        setTimeout(() => fx.explosion({ x: boss.x + 1.5, y: 2, z: boss.z + 2 }, 0.6), 600);
        fx.confetti({ x: sq.x, y: 4, z: sq.z + 6 }, 80);
        flyCoins(boss.x, 4, boss.z, 10);
        ui.banner('VICTORY!', 'BOSS DEFEATED');
        setTimeout(() => { if (state === 'boss') finish(true); }, 2300);
        return;
      }
      boss.x += (sq.x - boss.x) * dt * 0.6;
      const gap = boss.z - (sq.z + R.rz) - 2.4 * boss.k;
      if (boss.phase === 'roar') { if (boss.t > 1.1) { boss.phase = 'walk'; boss.t = 0; } }
      else if (boss.phase === 'walk') {
        if (gap > 0.3) { boss.z -= boss.speed * dt * 2.2; boss.walk += dt * boss.speed * 2.4; }
        else { boss.phase = 'wind'; boss.t = 0; }
      } else if (boss.phase === 'wind') { if (boss.t > 0.6) { boss.phase = 'slam'; boss.t = 0; } }
      else if (boss.phase === 'slam') {
        if (boss.t > 0.13) {
          boss.phase = 'recover'; boss.t = 0;
          const p = { x: boss.x, y: 0.1, z: boss.z - 2.2 * boss.k };
          cam.shake(0.65); cam.kick(-5); cam.hitStop(0.06); s.post.flash(0xffe0c0, 0.12);
          fx.spawn('add', { ...p, size: [1, 14], life: 0.5, color: [2.2, 1.7, 1.2], frame: 3, flat: true });
          for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.283; fx.spawn('alpha', { ...p, y: 0.4, vx: Math.cos(a) * 9, vz: Math.sin(a) * 9, vy: 0.5, size: [1, 3.4], life: 1.2, color: [0.62, 0.56, 0.48], alpha: 0.55, drag: 2.6, frame: 0, spin: 1 }); }
          for (let i = 0; i < 6; i++) fx.spawn('alpha', { ...p, vx: (Math.random() - 0.5) * 8, vy: 5 + Math.random() * 6, vz: (Math.random() - 0.5) * 8, size: 0.3, life: 1.3, color: [0.45, 0.4, 0.35], alpha: 1, frame: 4, grav: 20, spin: 6, bounce: true });
          const lost = L.slamLoss(squad, boss.crush);
          changeSquad(squad - lost, null); boss.slams++;
          popSquad(`-${lost}`, '#ff5a4a', 46, 1);
        }
      } else if (boss.phase === 'recover' && boss.t > 0.75) { boss.phase = gap > 0.3 ? 'walk' : 'wind'; boss.t = 0; }
    }

    // ---------- Render ----------
    const camPos = new THREE.Vector3(0, 10, -12), camVel = new THREE.Vector3(), look = new THREE.Vector3(0, 0, 10), lookVel = new THREE.Vector3(), tgt = new THREE.Vector3(), lookT = new THREE.Vector3();
    let snapCam = true, lastCount = -1, lastCoins = -1, lastProg = -1, lastBoss = -1, rdt = 1 / 60, lastNow = performance.now();
    let cpuMs = 0; const prof = { pre: 0, draw: 0, hud: 0, sim: 0 };
    function render() {
      const now = performance.now(); rdt = Math.min(0.05, (now - lastNow) / 1000); lastNow = now;
      uTime.value = time;
      const R = shape, running = state === 'run', S = R.scale;
      // soldiers: flow toward formation slots, pop in with overshoot, lean into turns
      const lean = clamp(-sq.vx * 0.035, -0.3, 0.3), cheer = state === 'over' && won;
      const amp = running ? 1 : state === 'boss' ? 0.22 : state === 'dying' ? 0 : 0.0;
      let bi = 0;
      for (let i = 0; i < vis; i++) {
        const f = form[i], k = Math.min(1, rdt * (running ? 7 : 4));
        cx[i] += (f[0] - cx[i]) * k; cz[i] += (f[1] - cz[i]) * k;
        const age = time - born[i], sz = S * (age < 0 ? 0 : easeBack(age / 0.35));
        const x = sq.x + cx[i] + jx[i] * R.sp * 0.7, z = sq.z + cz[i] + jz[i] * R.sp * 0.9; // jitter breaks the perfect egg
        const y = cheer ? Math.abs(Math.sin(time * 7 + i * 0.7)) * 0.45 : 0;
        put(soldiers, i, x, y, z, sz, sz, sz, state === 'hub' ? 0 : lean * 0.6, 0, lean);
        const a = soldiers.anim; a[i * 4] = i * 1.37; a[i * 4 + 1] = amp; a[i * 4 + 2] = 0; a[i * 4 + 3] = spd[i];
        put(blobs, bi++, x, 0.03, z, 0.75 * sz);
      }
      soldiers.count = vis; soldiers.instanceMatrix.needsUpdate = true; soldiers.geometry.attributes.iAnim.needsUpdate = true;
      // enemies: run cycle, hit flash, topple + flash on death, then sink
      const counts = { grunt: 0, runner: 0, brute: 0, shield: 0 };
      for (const e of enemies) {
        if ((!e.alive && (e.dieT < 0 || e.dieT > 0.9)) || e.z - sq.z > 95 || e.z < sq.z - 30) continue;
        const t = L.ENEMY_TYPES[e.type], m = enemyMesh[e.type], i = counts[e.type];
        if (i >= ENEMY_MAX) continue;
        counts[e.type]++;
        let rx = 0, y = 0, fl = e.flash > 0 ? 0.55 : 0, rz = 0;
        if (e.dieT >= 0) { const k = Math.min(1, e.dieT / 0.35); rx = -(k * k) * 1.45; rz = (e.knock || 0) * k * 0.4; fl = Math.max(0, 1 - e.dieT * 3.5); y = e.dieT > 0.45 ? -(e.dieT - 0.45) * 2.2 : 0; }
        const k = t.scale;
        put(m, i, e.x, y, e.z, k, k, k, Math.PI, rx, rz);
        const a = m.anim; a[i * 4] = e.ph; a[i * 4 + 1] = e.alive && e.active && t.speed ? 1 : 0; a[i * 4 + 2] = fl;
        if (e.dieT < 0.6) put(blobs, bi++, e.x, 0.03, e.z, 0.95 * k);
      }
      for (const [k, m] of Object.entries(enemyMesh)) { m.count = counts[k]; m.instanceMatrix.needsUpdate = true; m.geometry.attributes.iAnim.needsUpdate = true; }
      let bc = 0;
      for (const b of barrelList) if (b.alive && b.z - sq.z < 95) { const w = time - b.hit < 0.12 ? 1.08 : 1; put(barrels, bc++, b.x, 0, b.z, w, 1, w, b.z); put(blobs, bi++, b.x, 0.03, b.z, 1.3); }
      barrels.count = bc; barrels.instanceMatrix.needsUpdate = true;
      bullets.forEach((b, i) => put(tracers, i, b.x, b.y, b.z - 0.5, 1));
      tracers.count = bullets.length; tracers.instanceMatrix.needsUpdate = true;
      // gates: hit pulse, squash + fade when passed; neon strips follow the value colour
      let ni = 0;
      for (const g of lvl.gates) {
        for (const side of ['left', 'right']) {
          const p = g.pane[side], hit = Math.exp(-(time - g.hitT[side]) * 14) * 0.07, pass = (time - g.passT[side]) / 0.28;
          const bx = p.position.x, w = T.laneHalf - 0.4;
          if (g.used && pass >= 1) p.visible = false;
          if (p.visible) { const sq2 = g.used && pass >= 0 ? pass : 0; p.scale.set(w * (1 + hit + sq2 * 0.35), 2.75 * (1 + hit) * (1 - sq2), 1); p.position.y = 1.62 * (1 - sq2 * 0.6); }
          if (ni + 2 <= neon.count) {
            const on = p.visible ? 1 : 0;
            c3.set(g.neonCol[side]);
            for (const y of [0.22, 3.0]) { put(neon, ni, bx, y, g.z, on ? w + 0.1 : 0, 0.09, 0.12); neon.setColorAt(ni++, c3); }
          }
        }
      }
      neon.instanceMatrix.needsUpdate = true; if (neon.instanceColor) neon.instanceColor.needsUpdate = true;
      blobs.count = bi; blobs.instanceMatrix.needsUpdate = true;
      animateBoss();
      // camera: chase cam behind the squad, framed wider for big squads and the boss; front view on the hub
      const zoom = Math.min(7, R.rz * 0.45 + Math.sqrt(vis) * 0.18);
      if (state === 'hub') { tgt.set(sq.x + 1.3, 2.9, sq.z + 7.4); lookT.set(sq.x - 0.3, -0.1, sq.z); if (snapCam) { camPos.copy(tgt); look.copy(lookT); camVel.set(0, 0, 0); lookVel.set(0, 0, 0); snapCam = false; } }
      else if (boss && state !== 'over') { tgt.set(sq.x * 0.5, 7.5 + zoom * 0.6, sq.z - 6 - zoom * 0.7); lookT.set((sq.x + boss.x) * 0.3, 3, boss.z - 3); }
      else if (state === 'over') { tgt.set(sq.x * 0.5, 7 + zoom * 0.6, sq.z - 8 - zoom * 0.6); lookT.set(sq.x * 0.4, 1, sq.z + 4); }
      else { tgt.set(sq.x * 0.55, 9.5 + zoom, sq.z - 9.5 - zoom * 0.9); lookT.set(sq.x * 0.35, 0.5, sq.z + 13); }
      springFollow(camPos, tgt, camVel, state === 'hub' ? 0.6 : 0.22, rdt);
      springFollow(look, lookT, lookVel, 0.18, rdt);
      camera.position.copy(camPos); camera.lookAt(look);
      followSun(sq.x, 0, sq.z + 8);
      if (B().snow && Math.random() < 0.8) fx.spawn('alpha', { x: camPos.x + (Math.random() - 0.5) * 30, y: camPos.y + 4, z: camPos.z + 6 + Math.random() * 30, vx: 0.4, vy: -2.2, vz: -0.5, size: 0.09, life: 5, color: [1, 1, 1], alpha: 0.9, frame: 1 });
      const t1 = performance.now(); s.render(); const t2 = performance.now();
      updateHud(R);
      const t3 = performance.now();
      prof.pre = Math.max(prof.pre * 0.97, t1 - now); prof.draw = Math.max(prof.draw * 0.97, t2 - t1); prof.hud = Math.max(prof.hud * 0.97, t3 - t2);
      cpuMs += (t3 - now - cpuMs) * 0.05;
    }
    const B = () => BIOMES[lvl.theme];

    function animateBoss() {
      if (!bossObj) return;
      const u = bossObj.userData, t = time;
      let armX = Math.sin(t * 1.6) * 0.08, armZ = 0.12, lean = 0, jaw = 0.05 + Math.sin(t * 2) * 0.04, hot = 0, walkA = 0, y = 0, tilt = 0;
      if (boss) {
        const ph = boss.phase, k = Math.min(1, boss.t / 0.6);
        bossObj.position.set(boss.x, 0, boss.z);
        if (ph === 'roar') { jaw = 0.5; armX = -0.8 * Math.min(1, boss.t * 3); armZ = 0.7; lean = -0.2; }
        if (ph === 'walk') { walkA = Math.sin(boss.walk * 2.2); armX = -walkA * 0.5; y = Math.abs(walkA) * 0.18; }
        if (ph === 'wind') { armX = -2.7 * k * k; lean = -0.25 * k; jaw = 0.45 * k; hot = k * 0.2; bossObj.scale.setScalar(boss.k * (1 + 0.1 * k)); }
        if (ph === 'slam') { armX = -2.7 + 3.4 * Math.min(1, boss.t / 0.13); lean = 0.35; jaw = 0.5; hot = 0.2; }
        if (ph === 'recover') { const r = Math.max(0, 1 - boss.t / 0.75); armX = 0.7 * r; lean = 0.35 * r; jaw = 0.2 * r; bossObj.scale.setScalar(boss.k); }
        if (ph === 'dead') { const d = Math.min(1, boss.t / 1.1); tilt = -d * d * 1.5; y = boss.t > 1.6 ? -(boss.t - 1.6) * 3 : 0; jaw = 0.6; armX = -1.2; armZ = 1.2; hot = Math.max(0, 0.3 - boss.t * 0.3); }
        if (boss.flash > 0) hot = Math.max(hot, 0.06); // stays under the bloom threshold
      }
      const tele = boss && (boss.phase === 'wind' || boss.phase === 'slam');
      slamRing.visible = !!tele;
      if (tele) { const k = boss.phase === 'wind' ? Math.min(1, boss.t / 0.6) : 1; slamRing.position.set(boss.x, 0.06, boss.z - 2.2 * boss.k); slamRing.scale.setScalar(4.2 * boss.k * (0.25 + 0.75 * k)); slamRing.material.opacity = 0.5 + 0.5 * Math.abs(Math.sin(time * 18)); }
      u.legs[0].rotation.x = walkA * 0.5; u.legs[1].rotation.x = -walkA * 0.5;
      u.arms[0].rotation.set(armX, 0, -armZ); u.arms[1].rotation.set(boss && boss.phase === 'walk' ? walkA * 0.5 : armX, 0, armZ);
      u.body.rotation.x = lean; u.body.position.y = 2.2 + y; u.jaw.rotation.x = jaw;
      u.head.rotation.y = Math.sin(t * 0.7) * 0.15;
      bossObj.rotation.set(tilt, Math.PI, 0);
      bossObj.position.y = boss && boss.phase === 'dead' ? Math.min(0, y) : 0;
      u.hot.value = hot;
    }

    function updateHud(R) {
      if (state === 'hub' || state === 'over') return;
      shownSquad += (squad - shownSquad) * Math.min(1, rdt * 12);
      const c = Math.round(Math.abs(squad - shownSquad) < 0.5 ? squad : shownSquad);
      if (c !== lastCount) { if (Math.abs(c - lastCount) >= 1 && lastCount >= 0 && squad !== c) ui.bump(countEl); countTxt.textContent = c; lastCount = c; }
      const p = boss ? screenOf(sq.x, 0, sq.z - R.rz * 0.4) : screenOf(sq.x, 2.2 * R.scale + 0.4, sq.z + R.rz * 0.6); // boss fight: below the squad, clear of the boss's feet
      if (boss) p.y = Math.min(p.y + 70, hud.root.clientHeight - 40);
      countEl.style.left = `${p.x - countEl.offsetWidth / 2}px`; countEl.style.top = `${p.y - 52}px`; // not transform: the bump animation owns it
      const coins = Math.round(shownCoins);
      if (coins !== lastCoins) { coinTxt.textContent = coins; lastCoins = coins; }
      const pr = Math.round(clamp(sq.z / lvl.length, 0, 1) * 200);
      if (pr !== lastProg) { progBar.style.width = `${pr / 2}%`; lastProg = pr; }
      if (boss) { const b = Math.max(0, Math.round((boss.hp / boss.max) * 200)); if (b !== lastBoss) { bossFill.style.width = `${b / 2}%`; lastBoss = b; } }
    }

    lvl = L.generateLevel(prog.level); buildWorld();
    hub();
    await s.prewarm(); // compile every program for the post target before the first visible frame
    booting = false; warmUp(); hub();
    const loop = startLoop({ fixedUpdate, update: (dt) => { cam.update(dt); fx.update(dt * cam.timeScale); }, render });
    return {
      pause: () => loop.pause(),
      resume: () => loop.resume(),
      destroy() {
        loop.stop(); closePanel(); drag.destroy(); hud.destroy(); ui.destroy();
        removeEventListener('keydown', kd); removeEventListener('keyup', ku);
        disposeWorld();
        s.dispose();
      },
      test: {
        start: startRun,
        end: () => { if (state !== 'hub' && state !== 'over') finish(false); },
        get state() { return state; },
        get info() { const i = s.renderer.info.render; return { calls: i.calls, tris: i.triangles, quality: s.quality, cpuMs: +cpuMs.toFixed(2), prof: Object.fromEntries(Object.entries(prof).map(([k, v]) => [k, +v.toFixed(1)])), squad, fx: fx.counts, boss: boss && { hp: Math.round(boss.hp), max: Math.round(boss.max), phase: boss.phase, z: +boss.z.toFixed(1) } }; },
      },
    };
  },
};
