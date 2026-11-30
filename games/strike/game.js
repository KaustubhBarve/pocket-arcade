// Arena Strike: first-person arena shooter vs bots. Team Deathmatch 4v4 or Free-for-all. Landscape, 3D.
// Look: shader sky + IBL + HDR post (lib), per-map art direction (world.js), procedural guns and soldiers (models.js).
import { createScene } from '../../lib/scene3d.js';
import { startLoop } from '../../lib/loop.js';
import { createJoystick, createButton, createDrag } from '../../lib/controls.js';
import { createHud, panel, wire, toast, hint, floatText, difficultyHtml, esc } from '../../lib/hud.js';
import { clamp, angleDiff } from '../../lib/vec.js';
import { skyShader, envFromSky, sunShadows } from '../../lib/look.js';
import { createFx3D } from '../../lib/fx3d.js';
import { createCamFx } from '../../lib/camfx.js';
import { buildWorld, LOOKS, holeTex } from './world.js';
import { buildViewmodels, createSoldiers } from './models.js';
import { triMat, colorize } from './kit.js';
import * as L from './logic.js';

const T = L.TUNING, C = T.cell;
const TEAM_COL = [0x3b82f6, 0xef4444];
const FFA_COL = [0x3b82f6, 0xef4444, 0x22c55e, 0xf59e0b, 0xa855f7, 0x14b8a6, 0xec4899, 0xf8fafc];
const BOT_NAMES = ['Vex', 'Moro', 'Kite', 'Brask', 'Lumen', 'Tavi', 'Rook', 'Sable', 'Jinx', 'Orrin', 'Pell', 'Quill'];
const MAP_SUB = { warehouse: 'Container yard · dusk', rooftops: 'City roof · twilight', courtyard: 'Desert compound · afternoon' };
const KICK = { smg: 0.55, rifle: 0.8, shotgun: 1.7, sniper: 2 };
const FOV = 66;
// Sustained-fire climb per gun: [pitch, yaw] added for shot n of a burst. SMG wobbles right, rifle climbs then drifts left.
const KICKP = { smg: 0.014, rifle: 0.026, shotgun: 0.15, sniper: 0.12 }; // instant pitch kick (rad), springs back in ~0.25 s
const KEEP = { smg: 0.2, rifle: 0.3 }; // share of the sustained-fire climb left after recovery: the player pulls it down
const CLIMB = {
  smg: (n) => [0.0045, Math.sin(n * 0.9) * 0.004 + 0.0012],
  rifle: (n) => [n < 8 ? 0.01 : 0.0035, n < 6 ? 0.0012 : -0.0038],
  shotgun: () => [0, 0], sniper: () => [0, 0],
};
const hex = (c) => `#${c.toString(16).padStart(6, '0')}`;
const ICON = {
  fire: '<svg viewBox="0 0 24 24" width="34" height="34"><g fill="none" stroke="#fff" stroke-width="2"><circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/></g><circle cx="12" cy="12" r="1.6" fill="#fff"/></svg>',
  aim: '<svg viewBox="0 0 24 24" width="26" height="26"><g fill="none" stroke="#fff" stroke-width="2"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/></g></svg>',
  reload: '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M19 8a8 8 0 1 0 1 6" fill="none" stroke="#fff" stroke-width="2.4"/><path d="M20 3v6h-6" fill="none" stroke="#fff" stroke-width="2.4"/></svg>',
  jump: '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M5 15l7-7 7 7" fill="none" stroke="#fff" stroke-width="3"/></svg>',
  swap: '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M4 8h14l-4-4M20 16H6l4 4" fill="none" stroke="#fff" stroke-width="2.4"/></svg>',
};
const CSS = `
.sk-hub .gpanel{padding:12px 16px}.sk-hub .gpanel h2{font-size:28px;margin:0 0 2px}.sk-hub h3{margin:7px 0 4px!important}
.sk-hub .gpanel-btns{margin-top:8px}.sk-hub .pick button{min-height:50px}.sk-hub .sk-line{display:flex;gap:14px;font-size:13px;color:#c8cde6;margin-bottom:2px}
.sk-hub .pick.guns{grid-template-columns:1fr 1fr}.sk-hub .sk-note{color:#9aa3c7;font-size:12px;margin:6px 0 0}
.sk-res .gpanel{padding:12px 16px}.sk-res .gpanel h2{font-size:30px;margin-bottom:4px}.sk-res .sk-teams{display:grid;grid-template-columns:1fr 1fr;gap:4px 16px;margin-top:6px}
.sk-res .sk-row{display:flex;justify-content:space-between;font-size:13px;padding:2px 6px;border-radius:6px;background:#ffffff08}.sk-res .sk-row.me{background:#ffd16622;color:#ffd166}
.sk-res .gpanel-btns{margin-top:10px}
.sk-cross{position:absolute;left:50%;top:50%;width:0;height:0;transition:opacity .15s}.sk-cross i{position:absolute;background:#fff;box-shadow:0 0 3px #000c;border-radius:1px}
.sk-cross i:nth-child(1),.sk-cross i:nth-child(2){width:2px;height:10px;left:-1px}.sk-cross i:nth-child(3),.sk-cross i:nth-child(4){height:2px;width:10px;top:-1px}
.sk-cross b{position:absolute;left:-1.5px;top:-1.5px;width:3px;height:3px;border-radius:50%;background:#fff}
.sk-hit{position:absolute;left:50%;top:50%;width:0;height:0;opacity:0}.sk-hit i{position:absolute;width:3px;height:13px;left:-1.5px;top:-6.5px;background:#fff;box-shadow:0 0 4px #000}
.sk-hit i:nth-child(1){transform:rotate(45deg) translateY(-14px)}.sk-hit i:nth-child(2){transform:rotate(135deg) translateY(-14px)}.sk-hit i:nth-child(3){transform:rotate(225deg) translateY(-14px)}.sk-hit i:nth-child(4){transform:rotate(315deg) translateY(-14px)}
.sk-hit.go{animation:skhit .22s ease-out}.sk-hit.head i{background:#ffd166}.sk-hit.kill i{background:#ff3b4e;height:18px;width:4px;left:-2px;top:-9px}.sk-hit.kill.go{animation:skkill .5s ease-out}
@keyframes skhit{0%{opacity:1;transform:scale(1.35)}100%{opacity:0;transform:scale(1)}}@keyframes skkill{0%{opacity:1;transform:scale(1.8) rotate(0)}40%{opacity:1;transform:scale(1.1)}100%{opacity:0;transform:scale(1.25)}}
.sk-banner{position:absolute;left:50%;bottom:calc(88px + env(safe-area-inset-bottom));transform:translateX(-50%);font-size:13px;letter-spacing:3px;white-space:nowrap;opacity:0;text-align:center}
.sk-banner b{display:block;font-size:20px;letter-spacing:1px;font-style:italic}.sk-banner.go{animation:skban 1.6s ease-out}
@keyframes skban{0%{opacity:0;transform:translate(-50%,10px) scale(1.2)}12%{opacity:1;transform:translate(-50%,0) scale(1)}80%{opacity:1}100%{opacity:0}}
.sk-hp{position:absolute;left:calc(66px + env(safe-area-inset-left));top:calc(12px + env(safe-area-inset-top));display:flex;align-items:center;gap:8px;background:#0008;border:1px solid #ffffff1a;border-radius:10px;padding:4px 10px 4px 8px}
.sk-hp .n{font-size:24px;font-weight:900;min-width:38px;font-variant-numeric:tabular-nums}.sk-hp .bar{width:110px;height:8px;background:#ffffff1f;border-radius:4px;overflow:hidden}.sk-hp .bar div{height:100%;border-radius:4px;transition:width .15s}
.sk-map{position:absolute;left:calc(8px + env(safe-area-inset-left));top:calc(62px + env(safe-area-inset-top));width:92px;height:92px;border-radius:10px;border:1px solid #ffffff2a;background:#0009;box-shadow:0 4px 12px #0006}
.sk-ammo{position:absolute;left:50%;transform:translateX(-50%);bottom:calc(6px + env(safe-area-inset-bottom));display:flex;align-items:flex-end;gap:10px;background:linear-gradient(#0000,#0007);padding:4px 14px;border-radius:12px}
.sk-ammo .slots{display:flex;gap:4px;margin-bottom:6px}.sk-ammo .slots span{font-size:10px;letter-spacing:1.5px;padding:3px 7px;border-radius:6px;background:#ffffff14;color:#fffa}.sk-ammo .slots span.on{background:#ffd16633;color:#ffd166;box-shadow:inset 0 0 0 1px #ffd16688}
.sk-ammo .mag{font-size:36px;font-weight:900;line-height:1;font-variant-numeric:tabular-nums}.sk-ammo .res{opacity:.65;font-size:15px;margin-left:3px}
.sk-feed{position:absolute;right:calc(10px + env(safe-area-inset-right));top:calc(52px + env(safe-area-inset-top));font-size:12px;text-align:right;line-height:1.5}
.sk-feed div{background:#000a;padding:2px 9px;border-radius:6px;margin-bottom:3px;border-left:3px solid #fff3}.sk-feed div.me{border-left-color:#ffd166;background:#2a220dcc}.sk-feed i{font-style:normal;opacity:.7;font-size:10px;letter-spacing:1px;margin:0 6px}
.sk-low{position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse at center,#0000 55%,#c0102088 100%);opacity:0;transition:opacity .3s}
.sk-scope{position:absolute;inset:0;pointer-events:none;display:none;background:radial-gradient(circle at center,#0000 0,#0000 31vh,#000 31.4vh)}
.sk-scope:before,.sk-scope:after{content:'';position:absolute;background:#000c;left:50%;top:50%}.sk-scope:before{width:1px;height:62vh;transform:translate(-50%,-50%)}.sk-scope:after{height:1px;width:62vh;transform:translate(-50%,-50%)}
.sk-dmg{position:absolute;left:50%;top:50%;width:230px;height:230px;margin:-115px 0 0 -115px;border-radius:50%;border:7px solid transparent;border-top-color:#ff2d55;opacity:0;transition:opacity .45s;filter:drop-shadow(0 0 6px #ff2d55)}
.sk-dead{position:absolute;left:0;right:0;top:38%;text-align:center;font-size:22px;display:none}
.hint.sk-hint{bottom:auto;top:calc(54px + env(safe-area-inset-top));font-size:13px;letter-spacing:3px;animation:none;opacity:.9}.hint.sk-hint small{font-size:11px}
.sk-reload{position:absolute;left:50%;top:calc(50% + 62px);transform:translateX(-50%);font-size:10px;letter-spacing:3px;color:#ffd166;text-align:center;display:none}
.sk-reload div{width:64px;height:3px;background:#ffffff26;border-radius:2px;margin:3px auto 0;overflow:hidden}.sk-reload i{display:block;height:100%;background:#ffd166;width:0}
`;

export default {
  id: 'strike',
  async mount(container, ctx) {
    const coarse = matchMedia('(pointer:coarse)').matches;
    const s = createScene(container, { fov: FOV, near: 0.04, far: 420, fog: [30, 160], post: { quality: coarse ? 'mid' : 'high', bloom: { strength: 0.7, threshold: 1, radius: 0.8 }, grade: { saturation: 1.12, contrast: 1.08, warmth: 0.1 }, vignette: 0.42, grain: 0.02 } });
    const { THREE, scene, camera } = s;
    const skyOpts = { time: 18.5, clouds: 0.5, hemi: 0.8 };
    const sky = skyShader(s, skyOpts);
    await s.idle(); // yield: keep context creation, env baking and world building in separate short tasks
    const env = envFromSky(s, { intensity: 1 });
    await s.idle();
    const followSun = sunShadows(s, { extent: 30, far: 220, hq: true });
    s.renderer.shadowMap.autoUpdate = false; // refreshed every other frame in render()
    const fx = createFx3D(s, { maxAdd: 90, maxAlpha: 30, maxDebris: 12, trails: 1, trailLen: 2, lights: 2 });
    const cam = createCamFx(s, { angle: 0.025, offset: 0.05, freq: 18 });
    const prog = Object.assign({ coins: 0, mode: 'tdm', map: 'warehouse', maps: ['warehouse'], weapon: 'rifle', guns: ['smg', 'rifle'], kills: 0 }, ctx.progress);
    let difficulty = ctx.difficulty;
    const save = () => ctx.onProgress(prog);
    save();
    scene.add(camera);
    const v3 = () => new THREE.Vector3();
    const tmp = v3(), fwd = v3(), muzzleW = v3(), endW = v3(), nrm = v3();

    // ---------- Arena ----------
    let world = null, map = null, mapId = null, miniBase = null;
    function buildArena(mapDef) {
      if (mapId === mapDef.id) return;
      if (world) { scene.remove(world.group); world.dispose(); }
      map = L.parseMap(mapDef); mapId = mapDef.id;
      world = buildWorld(s, map, mapDef.id, C);
      scene.add(world.group);
      const lk = LOOKS[mapDef.id];
      skyOpts.hemi = lk.hemi; skyOpts.stars = lk.stars ?? 0;
      sky.uniforms.uClouds.value = lk.clouds; sky.uniforms.uCloudShade.value.set(lk.cloudShade);
      sky.setTime(lk.time);
      scene.fog.near = lk.fog[0]; scene.fog.far = lk.fog[1];
      s.post.set({ bloom: lk.bloom, grade: lk.grade, exposure: lk.exposure });
      vms.setEnv(lk.vmEnv, lk.vmFill);
      env.update();
      // minimap base layer
      miniBase = document.createElement('canvas'); miniBase.width = miniBase.height = 92;
      const g = miniBase.getContext('2d'), k = 92 / map.w;
      map.cells.forEach((row, z) => row.forEach((c, x) => { if (c === '#') { g.fillStyle = '#cfd6e6cc'; g.fillRect(x * k, z * k, k + 0.3, k + 0.3); } else if (c === 'c') { g.fillStyle = '#8b93a866'; g.fillRect(x * k + 0.6, z * k + 0.6, k - 1.2, k - 1.2); } }));
    }

    // ---------- Characters, viewmodel, decals ----------
    await s.idle(); // short loading tasks
    const soldiers = createSoldiers(s, 7);
    scene.add(soldiers.group);
    await s.idle();
    const vms = buildViewmodels(s);
    const vmRoot = new THREE.Group(), sway = new THREE.Group();
    vmRoot.scale.setScalar(0.5); camera.add(vmRoot); vmRoot.add(sway); sway.add(vms.root);
    let vmG = null, vmId = null;
    const vm = { sx: 0, sy: 0, bob: 0, kick: 0, kickV: 0, ads: 0, draw: 0, pump: 0, flashT: 0, lastYaw: 0, lastPitch: 0, roll: 0 };
    function setGun(id) {
      for (const k in vms.guns) vms.guns[k].group.visible = k === id;
      vmG = vms.guns[id]; vmId = id; vm.draw = 1; vm.pump = 0;
    }
    const holeMat = triMat(s, { color: 0xffffff, ...holeTex(s), transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const HOLES = 40, holes = new THREE.InstancedMesh(s.track(colorize(new THREE.PlaneGeometry(0.075, 0.075))), holeMat, HOLES);
    holes.frustumCulled = false; holes.renderOrder = 1;
    const zeroM = new THREE.Matrix4().makeScale(0, 0, 0), hm = new THREE.Matrix4(), hq = new THREE.Quaternion(), hs = v3();
    for (let i = 0; i < HOLES; i++) { holes.setMatrixAt(i, zeroM); holes.setColorAt(i, new THREE.Color(1, 1, 1)); }
    scene.add(holes);
    let holeI = 0;
    function bulletHole(p, n) {
      hq.setFromUnitVectors(tmp.set(0, 0, 1), n);
      hq.multiply(new THREE.Quaternion().setFromAxisAngle(tmp.set(0, 0, 1), Math.random() * 6.28));
      hm.compose(hs.copy(p).addScaledVector(n, 0.004), hq, tmp.setScalar(0.7 + Math.random() * 0.6));
      holes.setMatrixAt(holeI++ % HOLES, hm); holes.instanceMatrix.needsUpdate = true;
    }
    function tracer(a, b, col = [6, 4.6, 2.4]) {
      const d = a.distanceTo(b); if (d < 1) return;
      tmp.subVectors(b, a).divideScalar(d);
      const sp = 240;
      fx.spawn('add', { x: a.x + tmp.x * 0.5, y: a.y + tmp.y * 0.5, z: a.z + tmp.z * 0.5, vx: tmp.x * sp, vy: tmp.y * sp, vz: tmp.z * sp, size: 0.035, life: Math.max(0.02, (d - 0.5) / sp), color: col, frame: 7, stretch: 0.01, fadeIn: 0.01 });
    }

    // ---------- Controls + HUD ----------
    const joy = createJoystick(container);
    const look = createDrag(container, { left: '40%', width: '60%' });
    let mouseFire = false, mouseTap = false; // tap latches so a click shorter than one sim step still fires
    const onMouseDown = (e) => { if (e.pointerType === 'mouse' && e.button === 0 && state === 'play' && look.el.contains(e.target)) mouseFire = mouseTap = true; };
    const onMouseUp = (e) => { if (e.pointerType === 'mouse') mouseFire = false; };
    container.addEventListener('pointerdown', onMouseDown); window.addEventListener('pointerup', onMouseUp);
    const fireB = createButton(container, { label: '', right: 22, bottom: 26, size: 90, key: ['KeyF'], color: '#e11d4859' });
    const aimB = createButton(container, { label: '', right: 124, bottom: 20, size: 60, key: ['KeyE'], color: '#ffffff1a' });
    const jumpB = createButton(container, { label: '', right: 120, bottom: 92, size: 52, key: ['Space'], color: '#ffffff1a' });
    const reloadB = createButton(container, { label: '', right: 36, bottom: 126, size: 50, key: ['KeyR'], color: '#ffffff1a' });
    const swapB = createButton(container, { label: '', right: 194, bottom: 22, size: 48, key: ['KeyQ'], color: '#ffffff1a' });
    fireB.el.innerHTML = ICON.fire; aimB.el.innerHTML = ICON.aim; reloadB.el.innerHTML = ICON.reload; jumpB.el.innerHTML = ICON.jump; swapB.el.innerHTML = ICON.swap;
    const hud = createHud(container);
    const lowEl = hud.add('', 'sk-low');
    const scopeEl = hud.add('', 'sk-scope');
    const crossEl = hud.add('<i></i><i></i><i></i><i></i><b></b>', 'sk-cross');
    const hitEl = hud.add('<i></i><i></i><i></i><i></i>', 'sk-hit');
    const scoreEl = hud.add('', 'center', { top: 'calc(8px + env(safe-area-inset-top))' });
    const hpEl = hud.add('<span class="n">100</span><div class="bar"><div></div></div>', 'sk-hp');
    const mapEl = document.createElement('canvas'); mapEl.width = mapEl.height = 92; mapEl.className = 'sk-map'; hud.root.appendChild(mapEl);
    const mctx = mapEl.getContext('2d');
    const ammoEl = hud.add('', 'sk-ammo');
    const feedEl = hud.add('', 'sk-feed');
    const bannerEl = hud.add('', 'sk-banner');
    const reloadEl = hud.add('RELOADING<div><i></i></div>', 'sk-reload');
    const dmgEl = hud.add('', 'sk-dmg');
    const deadEl = hud.add('', 'sk-dead');
    const flash = hud.add('', 'flash');
    const styleEl = document.createElement('style'); styleEl.textContent = CSS; container.appendChild(styleEl);
    const allCtl = [fireB, aimB, reloadB, jumpB, swapB];
    const showCtl = (on) => { allCtl.forEach((c) => c.show(on)); joy.el.style.display = look.el.style.display = on ? '' : 'none'; hud.root.style.display = on ? '' : 'none'; };
    const pop = (el) => { el.classList.remove('go'); void el.offsetWidth; el.classList.add('go'); };

    // ---------- State ----------
    let state = 'hub', fighters = [], me = null, clock = 0, cur = null, time = 0, aiming = false, feed = [], spree = 0, multiT = 0, multi = 0, scores = [0, 0];
    let settled = true, recoilP = 0, recoilY = 0, climbP = 0, climbY = 0, burst = 0, sinceShot = 9, lastFireDrag = { dx: 0, dy: 0 }, firstSpawn = true, frameN = 0;
    const closePanel = () => { cur?.remove(); cur = null; };
    const W = (id) => L.WEAPONS.find((w) => w.id === id);
    const cellCenter = (c) => ({ x: c.x * C + C / 2, z: c.z * C + C / 2 });
    const enemiesOf = (f) => fighters.filter((o) => o !== f && o.alive && (prog.mode === 'ffa' || o.team !== f.team));

    function hub() {
      closePanel(); state = 'hub'; showCtl(false); vmRoot.visible = false;
      const seg = (act, opts, curv) => `<div class="seg">${opts.map(([v2, l]) => `<button class="${curv === v2 ? 'on' : ''}" data-act="${act}" data-v="${v2}">${l}</button>`).join('')}</div>`;
      const maps = L.MAPS.map((m) => { const own = prog.maps.includes(m.id); return `<button class="${prog.map === m.id ? 'on' : ''}" data-act="map" data-v="${m.id}" ${!own && prog.coins < m.cost ? 'disabled' : ''}>${m.name}<small>${own ? MAP_SUB[m.id].split(' · ')[1] : `● ${m.cost}`}</small></button>`; }).join('');
      const guns = L.WEAPONS.map((w) => { const own = prog.guns.includes(w.id); return `<button class="${prog.weapon === w.id ? 'on' : ''}" data-act="gun" data-v="${w.id}" ${!own && prog.coins < w.cost ? 'disabled' : ''}>${w.name}<small>${own ? `${w.mag} rds · ${Math.round(w.dmg * w.pellets)} dmg` : `● ${w.cost}`}</small></button>`; }).join('');
      cur = panel(container, {
        title: 'Arena Strike', q: 'hub', wide: true,
        html: `<div class="sk-line"><span class="coins">● ${prog.coins}</span><span>Career kills <b>${prog.kills}</b></span><span style="opacity:.7">${MAP_SUB[prog.map]}</span></div>
          <div class="cols"><div><h3>Mode</h3>${seg('mode', [['tdm', 'Team 4v4'], ['ffa', 'Free-for-all']], prog.mode)}<h3>Map</h3><div class="pick">${maps}</div><h3>Bots</h3>${difficultyHtml(difficulty)}</div>
          <div><h3>Primary weapon</h3><div class="pick guns">${guns}</div><p class="sk-note">${prog.mode === 'tdm' ? 'First team to 30 kills.' : 'First to 20 kills.'} Bots only shoot what they can see: use cover.</p></div></div>`,
        buttons: [{ label: 'Deploy', primary: true, onClick: startRun }],
      });
      cur.classList.add('sk-hub');
      wire(cur, {
        mode: (m) => { prog.mode = m; save(); hub(); },
        diff: (d) => { difficulty = d; ctx.setDifficulty(d); hub(); },
        map: (id) => { const m = L.MAPS.find((x) => x.id === id); if (!prog.maps.includes(id)) { if (prog.coins < m.cost) return; prog.coins -= m.cost; prog.maps.push(id); toast(container, `${m.name} unlocked`, 1200, 'gold'); } prog.map = id; save(); buildArena(m); prewarm(true); hub(); },
        gun: (id) => { const w = W(id); if (!prog.guns.includes(id)) { if (prog.coins < w.cost) return; prog.coins -= w.cost; prog.guns.push(id); toast(container, `${w.name} unlocked`, 1200, 'gold'); } prog.weapon = id; save(); hub(); },
      });
    }

    function newFighter(team, name, isMe, color, si) {
      return { team, name, isMe, si, x: 0, z: 0, y: 0, vy: 0, yaw: 0, pitch: 0, hp: T.hp, alive: false, respawnT: 0, kills: 0, deaths: 0, gun: null, guns: [], gi: 0, color, walk: Math.random() * 6, dieT: 0, fallDir: 1, fallTwist: 0, flash: 0, kick: 0,
        bot: isMe ? null : { think: 0, path: null, pi: 0, target: null, strafe: 1, strafeT: 0, seen: 0, lastX: 0, lastZ: 0, memory: 0, repath: 0 } };
    }
    function spawn(f) {
      let sp;
      if (firstSpawn && prog.mode === 'tdm') { // opening: each team starts on its own side so the fight comes to the middle
        const side = map.spawns.filter((p) => (p.x < map.w / 2) === (f.team === 0));
        sp = side[(fighters.indexOf(f) * 3) % side.length];
      } else {
        const enemies = fighters.filter((o) => o !== f && o.alive && (prog.mode === 'ffa' || o.team !== f.team)).map((o) => ({ x: o.x / C, z: o.z / C }));
        sp = L.pickSpawn(map.spawns, enemies);
      }
      const c = cellCenter(sp);
      Object.assign(f, { x: c.x + (Math.random() - 0.5), z: c.z + (Math.random() - 0.5), y: 0, vy: 0, hp: T.hp, alive: true, dieT: 0, flash: 0, yaw: Math.atan2(c.x - map.w, c.z - map.h) });
      const ids = f.isMe ? [...new Set([prog.weapon, ...prog.guns])] : [L.WEAPONS[Math.floor(Math.random() * 4)].id];
      f.guns = ids.map((id) => L.createGun(W(id))); f.gi = 0; f.gun = f.guns[0];
      if (f.bot) { f.bot.path = null; f.bot.target = null; f.bot.memory = 0; f.bot.think = 0.2 + Math.random() * 0.4; }
      if (f.isMe) { setGun(f.gun.wp.id); recoilP = recoilY = climbP = climbY = 0; me.pitch = 0; }
    }

    // Compile every shader now (all guns, soldiers, fx) so the first shot / first bot on screen never hitches.
    // async: compileAsync polls link status instead of blocking, so the hub appears while shaders finish in the background.
    // mode 'boot': full shared warm-up (s.prewarm) awaited by mount before the first frame.
    function prewarm(async = false) {
      const vis = vms.root.children.map((g) => g.visible), was = vmRoot.visible;
      vms.root.children.forEach((g) => { g.visible = true; }); vmRoot.visible = true;
      Object.values(vms.guns).forEach((g) => { g.flash.visible = true; });
      fx.muzzle({ x: 0, y: -50, z: 0 }, { x: 0, y: 1, z: 0 }, 0.1); fx.hitSpark({ x: 0, y: -50, z: 0 }, { x: 0, y: 1, z: 0 }); fx.update(0.001);
      const restore = () => {
        Object.values(vms.guns).forEach((g) => { g.flash.visible = false; });
        vms.root.children.forEach((g, i) => { g.visible = vis[i]; }); vmRoot.visible = was;
      };
      if (async === 'boot') return s.prewarm().then(restore);
      s.renderer.setRenderTarget(s.post.target); // post renders to a linear HDR target: compile those variants
      const done = async ? s.renderer.compileAsync(scene, camera) : s.renderer.compile(scene, camera);
      s.renderer.setRenderTarget(null);
      if (!async) s.render();
      restore();
      return done;
    }

    function startRun() {
      closePanel();
      buildArena(L.MAPS.find((m) => m.id === prog.map));
      fighters = []; scores = [0, 0]; feed = []; clock = 0; spree = 0; firstSpawn = true; aiming = false;
      me = newFighter(0, 'You', true, TEAM_COL[0], -1);
      fighters.push(me);
      const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
      for (let i = 1; i < 8; i++) {
        const team = prog.mode === 'tdm' ? (i < 4 ? 0 : 1) : i;
        fighters.push(newFighter(team, names[i], false, prog.mode === 'tdm' ? TEAM_COL[team] : FFA_COL[i], i - 1));
      }
      fighters.forEach(spawn);
      firstSpawn = false;
      // face the enemy side
      const foes = enemiesOf(me); if (foes.length) { const ax = foes.reduce((a, o) => a + o.x, 0) / foes.length, az = foes.reduce((a, o) => a + o.z, 0) / foes.length; me.yaw = Math.atan2(-(ax - me.x), -(az - me.z)); }
      vm.lastYaw = me.yaw; vm.lastPitch = 0;
      state = 'play'; showCtl(true); vmRoot.visible = true;
      s.post.resetQuality?.();
      prewarm();
      toast(container, prog.mode === 'tdm' ? 'TEAM DEATHMATCH · FIRST TO 30' : 'FREE-FOR-ALL · FIRST TO 20', 1800, 'gold');
      setTimeout(() => { if (state === 'play') hint(container, 'DRAG RIGHT SIDE TO LOOK', 'hold FIRE and drag it to aim while shooting', 2600).classList.add('sk-hint'); }, 1900); // after the mode toast
    }

    function finish() {
      state = 'over'; showCtl(false); vmRoot.visible = false; aiming = false; scopeEl.style.display = 'none';
      const won = prog.mode === 'tdm' ? scores[0] > scores[1] : fighters.slice().sort((a, b) => b.kills - a.kills)[0] === me;
      const coins = L.coinsFor(me.kills, won);
      prog.coins += coins; prog.kills += me.kills; save();
      const nb = ctx.onScore(me.kills * 100 + (won ? 500 : 0) - me.deaths * 20);
      const row = (f) => `<div class="sk-row ${f.isMe ? 'me' : ''}"><span><span style="color:${hex(f.color)}">■</span> ${esc(f.name)}</span><span>${f.kills} / ${f.deaths}</span></div>`;
      const sorted = fighters.slice().sort((a, b) => b.kills - a.kills);
      const cols = prog.mode === 'tdm' ? [sorted.filter((f) => f.team === 0), sorted.filter((f) => f.team === 1)] : [sorted.slice(0, 4), sorted.slice(4)];
      const teams = cols[0].map((f, i) => row(f) + (cols[1][i] ? row(cols[1][i]) : '<div></div>')).join('');
      cur = panel(container, {
        title: won ? 'Victory' : 'Defeat', q: 'results',
        html: `<div class="stat"><span>${prog.mode === 'tdm' ? `<b style="color:#60a5fa;font-size:20px">${scores[0]}</b> – <b style="color:#f87171;font-size:20px">${scores[1]}</b>` : `Your kills <b>${me.kills}</b>`}${nb ? ' <span class="coins">· NEW BEST</span>' : ''}</span><span class="coins">+${coins} ●</span></div>
          <div class="sk-teams">${teams}</div>`,
        buttons: [{ label: 'Play again', primary: true, onClick: startRun }, { label: 'Hub', onClick: hub }],
      });
      cur.classList.add('sk-res');
    }

    // ---------- Combat ----------
    function addFeed(html, mine) { feed.unshift({ html, t: 4.5, mine }); if (feed.length > 5) feed.pop(); }
    function hurt(target, dmg, attacker, head) {
      if (!target.alive) return;
      target.hp -= dmg;
      if (target.isMe) {
        cam.shake(0.2); s.post.flash(0xff2030, 0.1); flash.style.opacity = 0.12; setTimeout(() => (flash.style.opacity = 0), 110);
        const a = Math.atan2(attacker.x - me.x, attacker.z - me.z) - (me.yaw + Math.PI);
        dmgEl.style.transform = `rotate(${-a}rad)`; dmgEl.style.opacity = 1; setTimeout(() => (dmgEl.style.opacity = 0), 380);
      } else { target.flash = 0.12; if (target.bot) { target.bot.target = attacker; target.bot.think = 0; target.bot.lastX = attacker.x; target.bot.lastZ = attacker.z; target.bot.memory = 4; } }
      const kill = target.hp <= 0;
      if (attacker.isMe) {
        hitEl.className = `sk-hit${kill ? ' kill' : head ? ' head' : ''}`; pop(hitEl);
        const sp = toScreenPt(target.x, target.y + 2.0, target.z);
        if (sp) floatText(container, sp.x + (Math.random() - 0.5) * 20, sp.y, Math.round(dmg), head ? '#ffd166' : '#fff', head ? 24 : 17);
      }
      if (kill) {
        target.alive = false; target.respawnT = T.respawn; target.deaths++; target.dieT = 0;
        const fx2 = -Math.sin(target.yaw), fz2 = -Math.cos(target.yaw);
        target.fallDir = (attacker.x - target.x) * fx2 + (attacker.z - target.z) * fz2 > 0 ? 1 : -1;
        target.fallTwist = (Math.random() - 0.5) * 0.7;
        attacker.kills++;
        if (prog.mode === 'tdm') scores[attacker.team]++;
        fx.spawn('add', { x: target.x, y: target.y + 1.3, z: target.z, size: [0.6, 1.8], life: 0.25, color: [3, 2.4, 1.8], frame: 1, fadeIn: 0.01 });
        fx.dust({ x: target.x, y: 0, z: target.z }, 0.7);
        const wn = attacker.gun ? attacker.gun.wp.name.toUpperCase() : '';
        addFeed(`<b style="color:${hex(attacker.color)}">${esc(attacker.name)}</b><i>${head ? '◎ ' : ''}${wn}</i><span style="color:${hex(target.color)}">${esc(target.name)}</span>`, attacker.isMe || target.isMe);
        if (attacker.isMe) {
          spree++; multi = multiT > 0 ? multi + 1 : 1; multiT = 3;
          cam.hitStop(0.035); cam.kick(2.2);
          bannerEl.innerHTML = `${head ? 'HEADSHOT' : multi >= 2 ? (multi === 2 ? 'DOUBLE KILL' : 'MULTI KILL') : spree === 5 ? 'KILLING SPREE' : 'ELIMINATED'}<b style="color:${hex(target.color)}">${esc(target.name)} <span style="color:#ffd166">+100</span></b>`;
          bannerEl.className = 'sk-banner'; pop(bannerEl);
          if (head || multi >= 2 || spree === 5) toast(container, head ? 'HEADSHOT' : multi >= 2 ? (multi === 2 ? 'DOUBLE KILL' : 'MULTI KILL') : 'KILLING SPREE', 1000, 'gold');
        }
        if (target.isMe) { spree = 0; deadEl.style.display = ''; aiming = false; }
        const limit = prog.mode === 'tdm' ? T.tdmLimit : T.ffaLimit;
        if ((prog.mode === 'tdm' ? Math.max(...scores) : attacker.kills) >= limit) setTimeout(() => state === 'play' && finish(), 900);
      }
    }
    const projV = v3();
    function toScreenPt(x, y, z) {
      projV.set(x, y, z).project(camera);
      if (projV.z > 1) return null;
      const r = container.getBoundingClientRect();
      return { x: (projV.x * 0.5 + 0.5) * r.width, y: (-projV.y * 0.5 + 0.5) * r.height };
    }
    // Ray against floor, walls (per-cell height) and cover. Returns distance and the face normal (null = no hit).
    const ray = { t: 0, n: v3(), hit: false, cover: false };
    function rayWorld(ox, oy, oz, dx, dy, dz, max = 100) {
      let pcx = Math.floor(ox / C), py = oy;
      ray.hit = false; ray.cover = false;
      for (let t = 0.05; t < max; t += 0.08) {
        const x = ox + dx * t, y = oy + dy * t, z = oz + dz * t;
        if (y < 0) { ray.t = -oy / dy; ray.n.set(0, 1, 0); ray.hit = true; return ray; }
        const cx = Math.floor(x / C), cz = Math.floor(z / C), c = map.cells[cz]?.[cx];
        const top = c === '#' ? world.hgt[cz][cx] : c === 'c' ? T.crateH : 0;
        if (top && y < top) {
          ray.hit = true; ray.cover = c === 'c';
          if (py >= top) { ray.t = (top - oy) / dy; ray.n.set(0, 1, 0); }
          else if (cx !== pcx) { ray.t = ((dx > 0 ? cx * C : (cx + 1) * C) - ox) / dx; ray.n.set(-Math.sign(dx), 0, 0); }
          else { ray.t = ((dz > 0 ? cz * C : (cz + 1) * C) - oz) / dz; ray.n.set(0, 0, -Math.sign(dz)); }
          return ray;
        }
        pcx = cx; py = y;
      }
      ray.t = max; return ray;
    }
    function rayHit(f, ox, oy, oz, dx, dy, dz) {
      const px = f.x - ox, pz = f.z - oz, hd = Math.hypot(dx, dz) || 1e-6, t = (px * dx + pz * dz) / (hd * hd);
      if (t <= 0) return null;
      const ax = ox + dx * t - f.x, az = oz + dz * t - f.z, ay = oy + dy * t, side = Math.hypot(ax, az);
      if (side < 0.24 && Math.abs(ay - (f.y + 1.72)) < 0.24) return { t, head: true };
      if (side < 0.42 && ay > f.y && ay < f.y + 1.55) return { t, head: false };
      return null;
    }
    function playerFire() {
      const g = me.gun;
      if (!L.tryFire(g)) { if (g.mag === 0) L.startReload(g); return; }
      const wp = g.wp, k = aiming ? 0.55 : 1;
      recoilP += KICKP[wp.id] * k * (0.85 + Math.random() * 0.3); recoilY += (Math.random() - 0.5) * (wp.id === 'smg' ? 0.014 : KICKP[wp.id] * 0.5) * k;
      settled = false;
      burst = sinceShot < 0.25 ? burst + 1 : 0; sinceShot = 0;
      const cl = CLIMB[wp.id](burst);
      climbP = Math.min(0.14, climbP + cl[0] * k); climbY = clamp(climbY + cl[1] * k, -0.06, 0.06);
      vm.kickV += KICK[wp.id] * 9; cam.shake(Math.min(0.35, wp.recoil * 3.5)); cam.kick(wp.id === 'shotgun' || wp.id === 'sniper' ? 1.6 : 0.4);
      if (wp.id === 'shotgun') vm.pump = 0.001;
      vm.flashT = 0.07; vmG.flash.rotation.z = Math.random() * 6.28; vmG.flash.scale.setScalar(0.8 + Math.random() * 0.5 + (wp.id === 'shotgun' ? 0.5 : 0));
      camera.updateMatrixWorld(true);
      vmG.flash.getWorldPosition(muzzleW);
      camera.getWorldDirection(fwd);
      fx.muzzle(muzzleW, fwd, 0.15); fx.flashLight(muzzleW.clone().addScaledVector(fwd, 0.4), 0xffa850, 14, 0.07);
      const moving = Math.hypot(joy.x, joy.y) > 0.2;
      const spread = wp.spread * (aiming ? 0.35 : 1) * (moving ? 1.6 : 1) * (wp.id === 'sniper' && !aiming ? 25 : 1);
      const ox = camera.position.x, oy = camera.position.y, oz = camera.position.z;
      let sparks = 0;
      for (let p = 0; p < wp.pellets; p++) {
        const dx = fwd.x + (Math.random() - 0.5) * spread * 2, dy = fwd.y + (Math.random() - 0.5) * spread * 2, dz = fwd.z + (Math.random() - 0.5) * spread * 2;
        const l = Math.hypot(dx, dy, dz), ux = dx / l, uy = dy / l, uz = dz / l;
        rayWorld(ox, oy, oz, ux, uy, uz);
        let best = null, bt = ray.t;
        for (const f of enemiesOf(me)) { const h = rayHit(f, ox, oy, oz, ux, uy, uz); if (h && h.t < bt) { bt = h.t; best = { f, head: h.head }; } }
        endW.set(ox + ux * bt, oy + uy * bt, oz + uz * bt);
        if (p < 3) tracer(muzzleW, endW);
        if (best) {
          hurt(best.f, L.damage(wp, bt, best.head), me, best.head);
          if (sparks++ < 3) fx.hitSpark(endW, nrm.set(-ux, -uy, -uz), best.head ? 0xffd166 : 0xff5a3a);
        } else if (ray.hit) {
          if (sparks++ < 3) { fx.hitSpark(endW, ray.n, 0xffc890); if (!ray.cover) fx.spawn('alpha', { x: endW.x, y: endW.y, z: endW.z, vx: ray.n.x * 1.5, vy: ray.n.y * 1.5 + 0.3, vz: ray.n.z * 1.5, size: [0.08, 0.45], life: 0.55, color: [0.82, 0.78, 0.7], alpha: 0.22, drag: 3, frame: 0 }); }
          bulletHole(endW, ray.n);
        }
      }
    }
    function botFire(f, target) {
      const g = f.gun;
      if (!L.lineOfSight(map, f.x, f.z, target.x, target.z)) return; // GAS-3: never fire blind
      if (!L.tryFire(g)) { if (g.mag === 0) L.startReload(g); return; }
      const d = Math.hypot(target.x - f.x, target.z - f.z);
      const acc = T.bot.accuracy[difficulty] * clamp(1.25 - d / 45, 0.35, 1.2) * (target.isMe && Math.hypot(joy.x, joy.y) > 0.3 ? 0.8 : 1);
      soldiers.muzzle(f.si, muzzleW);
      fwd.set(target.x - f.x, 0, target.z - f.z).normalize();
      fx.muzzle(muzzleW, fwd, 0.3);
      f.kick = 1;
      for (let p = 0; p < g.wp.pellets; p++) {
        const hit = Math.random() < acc;
        endW.set(target.x + (hit ? 0 : (Math.random() - 0.5) * 2.5), target.y + (hit ? 1.2 : 0.4 + Math.random() * 2), target.z + (hit ? 0 : (Math.random() - 0.5) * 2.5));
        if (p === 0) {
          if (hit) tracer(muzzleW, endW, [5, 3.4, 1.6]);
          else { tmp.subVectors(endW, muzzleW).normalize(); rayWorld(muzzleW.x, muzzleW.y, muzzleW.z, tmp.x, tmp.y, tmp.z, 60); endW.copy(muzzleW).addScaledVector(tmp, ray.t); tracer(muzzleW, endW, [5, 3.4, 1.6]); if (ray.hit && endW.distanceToSquared(camera.position) < 900) fx.hitSpark(endW, ray.n, 0xffc890); }
        }
        if (hit) hurt(target, L.damage(g.wp, d, Math.random() < 0.12), f, false);
      }
    }

    // ---------- Bot brain: patrol / hunt -> engage with line of sight -> back off when hurt -> reload ----------
    function botStep(f, dt) {
      const b = f.bot;
      b.think -= dt; b.strafeT -= dt; b.memory -= dt; b.repath -= dt;
      if (b.think <= 0) {
        b.think = T.bot.reaction[difficulty] * (0.7 + Math.random() * 0.6);
        let best = null, bd = T.bot.sight;
        for (const o of enemiesOf(f)) {
          const d = Math.hypot(o.x - f.x, o.z - f.z);
          if (d < bd && L.lineOfSight(map, f.x, f.z, o.x, o.z)) { bd = d; best = o; }
        }
        if (best) { b.target = best; b.seen = 1; b.lastX = best.x; b.lastZ = best.z; b.memory = 4; b.path = null; }
        else if (b.target && (!b.target.alive || b.seen <= 0)) b.target = null;
        if (!b.target && (!b.path || b.pi >= b.path.length || b.repath <= 0)) {
          let gx, gz;
          if (b.memory > 0) { gx = Math.floor(b.lastX / C); gz = Math.floor(b.lastZ / C); }
          else {
            // hunt: head for an enemy (the player more often) so fights keep happening in view
            const foes = enemiesOf(f);
            const pickMe = foes.includes(me) && Math.random() < (prog.mode === 'ffa' ? 0.25 : f.team !== me.team ? 0.45 : 0);
            const e = pickMe ? me : foes.sort((a, c) => Math.hypot(a.x - f.x, a.z - f.z) - Math.hypot(c.x - f.x, c.z - f.z))[Math.random() < 0.7 ? 0 : Math.floor(Math.random() * foes.length)];
            if (e) { gx = Math.floor(e.x / C); gz = Math.floor(e.z / C); }
            else for (let k = 0; k < 20; k++) { gx = Math.floor(Math.random() * map.w); gz = Math.floor(Math.random() * map.h); if (!map.blocked(gx, gz)) break; }
          }
          b.path = L.astar(map, Math.floor(f.x / C), Math.floor(f.z / C), gx, gz); b.pi = 1; b.repath = 3 + Math.random() * 2;
        }
      }
      b.seen -= dt;
      let mx = 0, mz = 0;
      const sp = T.speed * 0.9;
      if (b.target && b.target.alive) {
        const t = b.target, d = Math.hypot(t.x - f.x, t.z - f.z);
        const want = Math.atan2(-(t.x - f.x), -(t.z - f.z));
        f.yaw += clamp(angleDiff(f.yaw, want), -5 * dt, 5 * dt);
        if (b.strafeT <= 0) { b.strafeT = 0.6 + Math.random() * 1.2; b.strafe = Math.random() < 0.5 ? -1 : 1; }
        const st = T.bot.strafe[difficulty];
        mx = Math.cos(f.yaw) * b.strafe * st; mz = -Math.sin(f.yaw) * b.strafe * st;
        if (d > 14) { mx += -Math.sin(f.yaw) * 0.8; mz += -Math.cos(f.yaw) * 0.8; }
        if (f.hp < 35 && d < 12) { mx -= -Math.sin(f.yaw); mz -= -Math.cos(f.yaw); } // back off when hurt
        if (Math.abs(angleDiff(f.yaw, want)) < 0.12) botFire(f, t);
      } else if (b.path && b.pi < b.path.length) {
        const n = cellCenter(b.path[b.pi]);
        const dx = n.x - f.x, dz = n.z - f.z, d = Math.hypot(dx, dz);
        if (d < 0.5) b.pi++;
        else { mx = dx / d; mz = dz / d; f.yaw += clamp(angleDiff(f.yaw, Math.atan2(-dx, -dz)), -7 * dt, 7 * dt); }
      }
      if (f.gun.mag === 0) L.startReload(f.gun);
      moveFighter(f, mx * sp, mz * sp, dt);
    }

    function moveFighter(f, vx, vz, dt) {
      const r = T.radius;
      const nx = f.x + vx * dt;
      if (!map.blocked(Math.floor((nx + Math.sign(vx) * r) / C), Math.floor(f.z / C))) f.x = nx;
      const nz = f.z + vz * dt;
      if (!map.blocked(Math.floor(f.x / C), Math.floor((nz + Math.sign(vz) * r) / C))) f.z = nz;
      for (const p of world.props) { // push out of barrels / pots / vents
        const dx = f.x - p.x, dz = f.z - p.z, d = Math.hypot(dx, dz), m = p.r + r * 0.6;
        if (d < m && d > 1e-4) { f.x = p.x + (dx / d) * m; f.z = p.z + (dz / d) * m; }
      }
      f.speed = Math.hypot(vx, vz);
      f.moving = f.speed > 0.5;
      if (f.moving) f.walk += dt * f.speed * 1.7;
      f.vy -= T.gravity * dt; f.y = Math.max(0, f.y + f.vy * dt); if (f.y === 0) f.vy = 0;
    }

    // ---------- Simulation ----------
    function fixedUpdate(rawDt) {
      const dt = rawDt * cam.timeScale;
      time += rawDt;
      recoilP *= Math.exp(-dt / 0.075); recoilY *= Math.exp(-dt / 0.075); // recoil springs back in ~0.25 s
      sinceShot += dt;
      if (sinceShot > 0.12) {
        if (!settled && me) { settled = true; const keep = KEEP[me.gun.wp.id] || 0; me.pitch = clamp(me.pitch + climbP * keep, -1.3, 1.3); me.yaw += climbY * keep; climbP *= 1 - keep; climbY *= 1 - keep; }
        const k = Math.exp(-dt / 0.08); climbP *= k; climbY *= k;
      }
      if (state !== 'play' || dt === 0) return;
      clock += dt;
      if (clock > T.timeLimit) return finish();
      multiT -= dt;
      for (const f of fighters) {
        for (const g of f.guns) L.stepGun(g, dt);
        f.kick = Math.max(0, f.kick - dt * 8); f.flash = Math.max(0, f.flash - dt);
        if (!f.alive) { f.respawnT -= dt; f.dieT += dt; if (f.respawnT <= 0) { spawn(f); if (f.isMe) deadEl.style.display = 'none'; } continue; }
        if (f.bot) botStep(f, dt);
      }
      if (me.alive) {
        const perPx = (Math.PI * 1.1) / Math.max(320, container.clientWidth) / (aiming ? me.gun.wp.zoom : 1);
        const lk = look.take();
        const fd = fireB.drag, fdx = fd.dx - lastFireDrag.dx, fdy = fd.dy - lastFireDrag.dy;
        lastFireDrag = fireB.down ? { ...fd } : { dx: 0, dy: 0 };
        me.yaw -= (lk.dx + (fireB.down ? fdx : 0)) * perPx;
        me.pitch = clamp(me.pitch - (lk.dy + (fireB.down ? fdy : 0)) * perPx, -1.3, 1.3);
        const sp = T.speed * (aiming ? 0.55 : 1);
        const fx2 = -Math.sin(me.yaw), fz2 = -Math.cos(me.yaw), rx = Math.cos(me.yaw), rz = -Math.sin(me.yaw);
        const wasAir = me.y > 0;
        moveFighter(me, (fx2 * -joy.y + rx * joy.x) * sp, (fz2 * -joy.y + rz * joy.x) * sp, dt);
        if (wasAir && me.y === 0) { cam.shake(0.12); vm.kickV -= 6; }
        if (jumpB.take() && me.y === 0) me.vy = T.jump;
        if (aimB.take()) aiming = !aiming;
        if (reloadB.take()) L.startReload(me.gun);
        if (swapB.take() && me.guns.length > 1) { me.gi = (me.gi + 1) % me.guns.length; me.gun = me.guns[me.gi]; setGun(me.gun.wp.id); aiming = false; }
        if ((fireB.down || mouseFire || mouseTap) && vm.draw < 0.3) { playerFire(); mouseTap = false; }
      }
      for (const f of feed) f.t -= dt;
      feed = feed.filter((f) => f.t > 0);
    }

    // ---------- Render ----------
    let lastNow = performance.now();
    const E = new THREE.Euler(), HAND_OFF = new THREE.Vector3(0, -0.05, -0.12), HIDDEN = { hidden: true };
    function animateViewmodel(rdt) {
      const g = vmG, wp = me.gun.wp, gun = me.gun;
      vm.ads += ((aiming ? 1 : 0) - vm.ads) * Math.min(1, rdt * 14);
      const dyaw = angleDiff(vm.lastYaw, me.yaw), dpit = me.pitch - vm.lastPitch; vm.lastYaw = me.yaw; vm.lastPitch = me.pitch;
      const sk = 1 - vm.ads * 0.8;
      vm.sx += (clamp(-dyaw * 0.9, -0.08, 0.08) * sk - vm.sx) * Math.min(1, rdt * 9);
      vm.sy += (clamp(-dpit * 0.9, -0.06, 0.06) * sk - vm.sy) * Math.min(1, rdt * 9);
      const mv = me.alive && me.moving && me.y === 0 ? Math.min(1, me.speed / T.speed) : 0;
      vm.bob += rdt * (mv ? 9 : 1.6);
      vm.kickV += (-vm.kick * 420 - vm.kickV * 32) * rdt; vm.kick += vm.kickV * rdt;
      vm.draw = Math.max(0, vm.draw - rdt * 3);
      const ba = (mv ? 0.012 : 0.003) * sk;
      let px = 0.15 + (0 - 0.15) * vm.ads, py = -0.15 + (-g.sightY - -0.15) * vm.ads, pz = -0.31 + (-0.4 - -0.31) * vm.ads;
      px += Math.sin(vm.bob) * ba + vm.sx * 0.6; py += -Math.abs(Math.cos(vm.bob)) * ba * 1.2 + vm.sy * 0.6;
      let rx = vm.sy * 1.2 + vm.kick * 0.09, ry = vm.sx * 1.5 - 0.015 * (1 - vm.ads), rz = vm.sx * 2 + Math.sin(vm.bob) * ba * 2;
      pz += vm.kick * 0.035;
      // reload: tilt the gun, drop the mag, bring a fresh one up with the support hand
      const mag = g.mag, hand = g.handL;
      mag.position.copy(g.magHome); mag.visible = true; hand.position.copy(g.handLHome);
      if (gun.reloading > 0 && !g.pump) {
        const p = 1 - gun.reloading / wp.reload, r = Math.sin(Math.min(1, p * 1.15) * Math.PI);
        rz += 0.38 * r; rx += 0.06 * r; ry += 0.06 * r; py += 0.015 * r; px -= 0.03 * r;
        if (p > 0.15 && p < 0.42) { const k = (p - 0.15) / 0.27; mag.position.y -= k * k * 0.35; }
        else if (p >= 0.42 && p < 0.55) mag.visible = false;
        else if (p >= 0.55 && p < 0.85) { const k = 1 - (p - 0.55) / 0.3; mag.position.y -= k * k * 0.25; mag.position.z += k * 0.05; }
        const hk = p > 0.3 && p < 0.88 ? Math.sin(((p - 0.3) / 0.58) * Math.PI) : 0;
        hand.position.lerp(tmp.copy(mag.position).add(HAND_OFF), hk * 0.9);
      } else if (gun.reloading > 0 && g.pump) { // shell-by-shell feel
        const p = 1 - gun.reloading / wp.reload, r = Math.sin(Math.min(1, p * 1.1) * Math.PI);
        rz += 0.4 * r; py -= 0.03 * r; rx -= 0.1 * r;
        hand.position.y -= Math.abs(Math.sin(p * Math.PI * 6)) * 0.05 * r; hand.position.z += 0.08 * r;
      }
      if (vm.pump > 0) { // shotgun pump after each shot
        vm.pump += rdt; const k = vm.pump < 0.16 ? 0 : Math.sin(Math.min(1, (vm.pump - 0.16) / 0.3) * Math.PI);
        mag.position.z += k * 0.09; hand.position.z += k * 0.09; if (vm.pump > 0.5) vm.pump = 0;
      }
      if (wp.id === 'sniper' && gun.cool > 0.2) { const k = Math.sin(((wp.rate - gun.cool) / wp.rate) * Math.PI); rx -= 0.12 * k; rz -= 0.25 * k; }
      py -= vm.draw * vm.draw * 0.35; rx -= vm.draw * vm.draw * 1.1;
      if (!me.alive) py -= 0.5;
      sway.position.set(px, py, pz); sway.rotation.copy(E.set(rx, ry, rz));
      vm.flashT -= rdt; g.flash.visible = vm.flashT > 0;
      const scoped = wp.id === 'sniper' && vm.ads > 0.85;
      vmRoot.visible = !scoped; scopeEl.style.display = scoped ? 'block' : 'none';
    }
    function render() {
      const now = performance.now(), rdt = Math.min(0.05, (now - lastNow) / 1000); lastNow = now;
      cam.update(rdt);
      frameN++;
      fighters.forEach((f) => {
        if (f.isMe) return;
        const st = Object.assign(f.st || (f.st = {}), { x: f.x, y: f.y, z: f.z, yaw: f.yaw, walk: f.walk, moving: f.moving && f.alive, fall: f.alive ? -1 : f.dieT, fallDir: f.fallDir, fallTwist: f.fallTwist, flash: f.flash, color: f.color, aim: 0, kick: f.kick * 0.12, hidden: !f.alive && f.dieT > 2.3 });
        soldiers.set(f.si, st);
      });
      for (let i = Math.max(0, fighters.length - 1); i < 7; i++) soldiers.set(i, HIDDEN);
      soldiers.commit();
      if (me && state !== 'hub') {
        camera.position.set(me.x, me.y + T.eye, me.z);
        camera.rotation.set(me.pitch + recoilP + climbP, me.yaw + recoilY + climbY, 0, 'YXZ');
        const fov = FOV / (aiming ? me.gun.wp.zoom : 1);
        if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, rdt * 14); camera.updateProjectionMatrix(); }
        if (vmG && state === 'play') animateViewmodel(rdt);
        if (frameN % 2 === 0) { followSun(me.x, 0, me.z); s.renderer.shadowMap.needsUpdate = true; }
      } else {
        const cx = map ? map.w * C / 2 : 24;
        camera.position.set(cx + Math.cos(time * 0.08) * 26, 14, cx + Math.sin(time * 0.08) * 26);
        camera.lookAt(cx, 1.5, cx);
        if (camera.fov !== FOV) { camera.fov = FOV; camera.updateProjectionMatrix(); }
        if (frameN % 2 === 0) { followSun(cx, 0, cx); s.renderer.shadowMap.needsUpdate = true; }
      }
      fx.update(rdt * cam.timeScale);
      s.render();
      if (state === 'play') updateHud();
    }
    const setHtml = (el, h) => { if (el._h !== h) { el._h = h; el.innerHTML = h; } };
    const setStyle = (el, k, v) => { if (el.style[k] !== v) el.style[k] = v; };
    function updateHud() {
      const g = me.gun;
      const moving = Math.hypot(joy.x, joy.y) > 0.2;
      const gap = 5 + (g.wp.spread * (aiming ? 0.35 : 1) * (moving ? 1.6 : 1) + recoilP * 0.6) * 520;
      const [a, b2, c2, d2] = crossEl.children, gp = Math.round(gap);
      if (crossEl._g !== gp) { crossEl._g = gp; a.style.top = `${-gp - 10}px`; b2.style.top = `${gp}px`; c2.style.left = `${-gp - 10}px`; d2.style.left = `${gp}px`; }
      setStyle(crossEl, 'opacity', vm.ads > 0.6 ? '0' : '1');
      const hp = Math.min(100, Math.max(0, Math.ceil(me.hp))), low = hp <= 35;
      if (hpEl._hp !== hp) {
        hpEl._hp = hp; hpEl.children[0].textContent = hp; hpEl.children[0].style.color = low ? '#ff5577' : '#fff';
        hpEl.children[1].firstChild.style.width = `${hp}%`; hpEl.children[1].firstChild.style.background = low ? '#ef4444' : 'linear-gradient(90deg,#22c55e,#86efac)';
      }
      setStyle(lowEl, 'opacity', me.alive && low ? (0.55 + Math.sin(time * 6) * 0.25).toFixed(1) : '0');
      const rl = g.reloading > 0 ? Math.round((1 - g.reloading / g.wp.reload) * 20) * 5 : -1;
      if (reloadEl._r !== rl) { reloadEl._r = rl; reloadEl.style.display = rl < 0 ? 'none' : 'block'; if (rl >= 0) reloadEl.firstElementChild.firstChild.style.width = rl + '%'; }
      setHtml(ammoEl, `<div class="slots">${me.guns.map((x, i) => `<span class="${i === me.gi ? 'on' : ''}">${x.wp.name.toUpperCase()}</span>`).join('')}</div><div><span class="mag" style="color:${g.mag <= g.wp.mag * 0.25 ? '#ff6b6b' : '#fff'}">${g.reloading > 0 ? '··' : g.mag}</span><span class="res">/ ${g.reserve}</span></div>`);
      const limit = prog.mode === 'tdm' ? T.tdmLimit : T.ffaLimit, left = Math.max(0, T.timeLimit - clock);
      const lead = prog.mode === 'ffa' ? fighters.slice().sort((x, y) => y.kills - x.kills)[0] : null, tm = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
      setHtml(scoreEl, prog.mode === 'tdm'
        ? `<span class="pill"><b class="big" style="color:#60a5fa">${scores[0]}</b> <span style="opacity:.6">/ ${limit}</span> <b class="big" style="color:#f87171">${scores[1]}</b></span> <span class="pill">${tm}</span>`
        : `<span class="pill">You <b class="big">${me.kills}</b> · Lead ${esc(lead.name)} ${lead.kills} / ${limit}</span> <span class="pill">${tm}</span>`);
      setHtml(feedEl, feed.map((f) => `<div class="${f.mine ? 'me' : ''}" style="opacity:${Math.min(1, Math.round(f.t * 4) / 4)}">${f.html}</div>`).join(''));
      if (!me.alive) setHtml(deadEl, `<span class="pill">Respawning in ${Math.ceil(me.respawnT)}…</span>`);
      if (frameN % 3 === 0 && miniBase) drawMini();
    }
    function drawMini() {
      const k = 92 / (map.w * C);
      mctx.clearRect(0, 0, 92, 92); mctx.drawImage(miniBase, 0, 0);
      for (const f of fighters) {
        if (!f.alive || f.isMe) continue;
        const ally = prog.mode === 'tdm' && f.team === me.team;
        if (!ally && !(f.kick > 0 || L.lineOfSight(map, me.x, me.z, f.x, f.z))) continue; // enemies show when seen or firing
        mctx.fillStyle = ally ? '#60a5fa' : '#ff4d5e'; mctx.beginPath(); mctx.arc(f.x * k, f.z * k, 2.6, 0, 7); mctx.fill();
      }
      mctx.save(); mctx.translate(me.x * k, me.z * k); mctx.rotate(-me.yaw);
      mctx.fillStyle = '#ffffff22'; mctx.beginPath(); mctx.moveTo(0, 0); mctx.arc(0, 0, 26, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55); mctx.fill();
      mctx.fillStyle = '#ffd166'; mctx.beginPath(); mctx.moveTo(0, -5); mctx.lineTo(3.6, 3.5); mctx.lineTo(-3.6, 3.5); mctx.fill();
      mctx.restore();
    }

    await s.idle();
    buildArena(L.MAPS.find((m) => m.id === prog.map));
    await s.idle();
    hub();
    await prewarm('boot');
    const loop = startLoop({ fixedUpdate, render });
    return {
      pause: () => loop.pause(),
      resume: () => loop.resume(),
      destroy() { container.removeEventListener('pointerdown', onMouseDown); window.removeEventListener('pointerup', onMouseUp); loop.stop(); closePanel(); joy.destroy(); look.destroy(); allCtl.forEach((c) => c.destroy()); hud.destroy(); styleEl.remove(); world?.dispose(); vms.dispose(); soldiers.dispose(); s.dispose(); },
      test: {
        start: startRun,
        end: () => { if (state === 'play') finish(); },
        get state() { return state; },
        get me() { return me; },
        get s() { return s; },
        open: (x, z) => !map.blocked(Math.floor(x / C), Math.floor(z / C)),
        get fighters() { return fighters; },
        info: () => ({ calls: s.renderer.info.render.calls, tris: s.renderer.info.render.triangles, quality: s.quality }),
      },
    };
  },
};
