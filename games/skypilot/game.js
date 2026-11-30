// Sky Pilot: arcade flight with 10 missions over a procedural island. Landscape, 3D.
// Rendering: shader sky + env reflections + post (bloom, grade), fx3d particles, camfx shake/kicks. See world.js,
// aircraft.js and flighthud.js for the island, the planes and the HUD.
import { createScene, THREE } from '../../lib/scene3d.js';
import { startLoop } from '../../lib/loop.js';
import { createJoystick, createButton, createDrag, createTilt, keyDown } from '../../lib/controls.js';
import { createHud, panel, wire, toast, difficultyHtml } from '../../lib/hud.js';
import { clamp } from '../../lib/vec.js';
import { skyShader, envFromSky, sunShadows, stdMat, glowSprite } from '../../lib/look.js';
import { createFx3D } from '../../lib/fx3d.js';
import { createCamFx, springFollow } from '../../lib/camfx.js';
import * as L from './logic.js';
import { createAircraft } from './aircraft.js';
import { buildWorld } from './world.js';
import { createFlightHud } from './flighthud.js';

const T = L.TUNING;
const DIFF = { easy: { vs: 1.5, ring: 1.35 }, normal: { vs: 1, ring: 1 }, hard: { vs: 0.75, ring: 0.8 } };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const rand = (a, b) => a + Math.random() * (b - a);

export default {
  id: 'skypilot',
  async mount(container, ctx) {
    const coarse = matchMedia('(pointer:coarse)').matches;
    const s = createScene(container, {
      fov: 60, near: 0.5, far: 9000, fog: [900, 6200],
      post: { quality: coarse ? 'mid' : 'high', adaptive: true, bloom: { strength: 0.5, threshold: 1.0, radius: 0.75 }, grade: { saturation: 1.12, contrast: 1.07, warmth: 0.12 }, vignette: 0.32, exposure: 1.0 },
    });
    const { scene, camera } = s;
    const idle = (stage = '') => new Promise((res) => setTimeout(res, 0, stage)); // let the page breathe between loading steps
    const backdrop = document.createElement('div'); // sky-coloured backdrop until the first frame is drawn
    Object.assign(backdrop.style, { position: 'absolute', inset: 0, zIndex: 1, pointerEvents: 'none', background: 'linear-gradient(#2a6cd0, #bcd7ef 58%, #7aa36a 60%, #4f7d3c)' });
    container.appendChild(backdrop); s.renderer.domElement.style.visibility = 'hidden';
    const sky = skyShader(s, { time: 16.2, clouds: 0.32, haze: 0.85 });
    sky.setColors(0x2a6cd0, 0xbcd7ef, 0x6d7a84);
    sky.setSun([0.62, 0.42, -0.66], 0xffe2b8); // low afternoon sun behind-left of the runway A start: lit plane, shadow ahead on the runway
    s.sun.color.set(0xffe6c8); s.sun.intensity = 3.1;
    envFromSky(s, { intensity: 0.6 });
    s.hemi.intensity *= 0.35;
    await idle('env');
    const followSun = sunShadows(s, { extent: 45, far: 400, hq: true });
    const fx = createFx3D(s, { ground: 0, maxAdd: 900, maxAlpha: 700, maxDebris: 60, trails: 4, trailLen: 40, lights: 2 });
    const cam = createCamFx(s, { angle: 0.04, offset: 0.45 });
    s.renderer.info.autoReset = false; // count every pass of a frame (post, shadows) for the draw-call budget
    await idle();

    const prog = Object.assign({ done: 0, stars: [], plane: 'prop', coins: 0, invert: false }, ctx.progress);
    let difficulty = ctx.difficulty;
    const save = () => ctx.onProgress(prog);
    save();
    const terrain = L.makeTerrain(3);
    const ground = (x, z) => terrain.height(x, z);
    await idle('terrain');

    // Aircraft models are built once per type and reused (crash parts are re-attached on reset).
    const models = {};
    const model = (id) => (models[id] ||= createAircraft(s, L.PLANES.find((x) => x.id === id)));
    const parkedGeo = model('prop').bakeStatic(); await idle();
    const world = await buildWorld(s, terrain, L, { parked: parkedGeo });
    let ac = null;
    const trails = [fx.trail({ width: 0.16, color: 0xffffff, glow: 0.55, life: 1.3, minDist: 1.5 }), fx.trail({ width: 0.16, color: 0xffffff, glow: 0.55, life: 1.3, minDist: 1.5 })];
    function usePlane(id) {
      if (ac) { scene.remove(ac.root); ac.reset(); }
      ac = model(id); ac.reset(); ac.setCockpit(false); scene.add(ac.root);
      trails.forEach((t) => t.clear());
    }

    // ---------- Rings: gold active ring with glow and a beacon beam, white upcoming rings ----------
    const torus = s.track(new THREE.TorusGeometry(1, 0.17, 16, 64));
    const ringAct = stdMat(s, 0xffc23a, { glow: 3.2, metal: 0.5, rough: 0.3 });
    const ringNext = stdMat(s, 0xbfe6ff, { glow: 1.1, rough: 0.35, transparent: true, opacity: 0.9 });
    const beamGeo = s.track(new THREE.CylinderGeometry(1, 1, 1, 20, 1, true)); beamGeo.translate(0, 0.5, 0);
    const beam = new THREE.Mesh(beamGeo, new THREE.ShaderMaterial({ // soft light column: fades at its silhouette and toward the top
      vertexShader: 'varying float vF; varying float vH; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vec3 n = normalize(mat3(modelMatrix) * normal); vF = abs(dot(n, normalize(cameraPosition - w.xyz))); vH = uv.y; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'varying float vF; varying float vH; void main() { float a = vF * vF * (1.0 - vH) * smoothstep(0.0, 0.08, vH) * 0.5; gl_FragColor = vec4(vec3(1.6, 1.2, 0.35) * a, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    beam.visible = false; scene.add(beam);
    const ringGlow = glowSprite(s, 0xffd36a, 70, 0.32); ringGlow.material.fog = false; ringGlow.visible = false; scene.add(ringGlow);
    const ringMeshes = [];
    function showRings(rs) {
      ringMeshes.forEach((m) => scene.remove(m)); ringMeshes.length = 0;
      for (const rg of rs) { const m = new THREE.Mesh(torus, ringNext); m.position.set(rg.x, rg.y, rg.z); m.rotation.y = rg.yaw; m.scale.setScalar(rg.r); scene.add(m); ringMeshes.push(m); }
      highlightRing();
    }
    function highlightRing() {
      ringMeshes.forEach((m, i) => { m.visible = i >= ringI && i <= ringI + 2; m.material = i === ringI ? ringAct : ringNext; m.castShadow = false; });
      const rg = rings[ringI];
      beam.visible = ringGlow.visible = !!rg;
      if (rg) { const gy = Math.max(0, ground(rg.x, rg.z)); beam.position.set(rg.x, gy, rg.z); beam.scale.set(7, rg.y - gy + 420, 7); ringGlow.position.set(rg.x, rg.y, rg.z); }
    }

    // ---------- Controls + HUD ----------
    const joy = createJoystick(container, { width: '45%' });
    const thr = createDrag(container, { left: 'calc(100% - 96px)', width: '96px', top: '70px', bottom: '16px' });
    const thrBar = document.createElement('div');
    Object.assign(thrBar.style, { position: 'absolute', right: 'calc(30px + env(safe-area-inset-right))', top: '84px', bottom: '26px', width: '34px', borderRadius: '17px', background: 'linear-gradient(90deg,#0a1220b0,#18243ab0)', border: '1px solid #ffffff38', boxShadow: 'inset 0 2px 8px #000a', zIndex: 21, pointerEvents: 'none', overflow: 'hidden' });
    const thrFill = document.createElement('div'); Object.assign(thrFill.style, { position: 'absolute', left: '3px', right: '3px', bottom: '3px', borderRadius: '14px', background: 'linear-gradient(#ffd23f,#ff8a00)', boxShadow: '0 0 12px #ffb02088' });
    const thrLbl = document.createElement('div'); Object.assign(thrLbl.style, { position: 'absolute', left: 0, right: 0, top: '6px', textAlign: 'center', font: '800 10px system-ui, sans-serif', color: '#fff', textShadow: '0 1px 2px #000' });
    thrLbl.textContent = 'THR';
    thrBar.append(thrFill, thrLbl); container.appendChild(thrBar);
    const fogEl = document.createElement('div'); // white-out while inside a cloud
    Object.assign(fogEl.style, { position: 'absolute', inset: 0, zIndex: 15, pointerEvents: 'none', opacity: 0, background: 'radial-gradient(ellipse at center, #f4f7fbcc 0%, #eef2f7f2 70%, #e8edf4 100%)' });
    container.appendChild(fogEl);
    const gearB = createButton(container, { label: 'GEAR', right: 112, bottom: 22, size: 60, key: 'KeyG', color: '#0b1626aa' });
    const flapsB = createButton(container, { label: 'FLAPS', right: 182, bottom: 22, size: 60, key: 'KeyF', color: '#0b1626aa' });
    const camB = createButton(container, { label: 'CAM', right: 252, bottom: 26, size: 52, key: 'KeyC', color: '#0b162688' });
    const tilt = createTilt();
    const thrHint = document.createElement('div'); // pulsing cue next to the throttle while parked
    Object.assign(thrHint.style, { position: 'absolute', right: 'calc(74px + env(safe-area-inset-right))', top: 'calc(80px + env(safe-area-inset-top))', zIndex: 22, pointerEvents: 'none', font: '800 13px system-ui, sans-serif', color: '#ffd23f', background: '#0a1422c0', border: '1px solid #ffd23f88', borderRadius: '10px', padding: '6px 10px', display: 'none', animation: 'sp-pulse 1s ease-in-out infinite alternate' });
    thrHint.textContent = 'Slide up to roll ▲'; container.appendChild(thrHint);
    const style = document.createElement('style'); // hub: a narrower glass panel so the plane shows beside it
    style.textContent = '.sp-game .gpanel.wide{width:min(590px,100%);background:linear-gradient(160deg,#101c30d0,#0a1220e8)}.sp-game .gpanel-wrap[data-q=hub]{background:linear-gradient(90deg,#05070ed0 0%,#05070e70 55%,transparent 72%)}{from{transform:translateY(4px);opacity:.75}to{transform:translateY(-4px);opacity:1}}';
    container.appendChild(style); container.classList.add('sp-game');
    const hud = createHud(container);
    const fhud = createFlightHud(hud.root);
    const objEl = hud.add('', 'center', { top: 'calc(8px + env(safe-area-inset-top))' });
    const showCtl = (v2) => { for (const c of [flapsB, gearB, camB]) c.show(v2); if (!v2) thrHint.style.display = 'none'; joy.el.style.display = thr.el.style.display = thrBar.style.display = v2 ? '' : 'none'; hud.root.style.display = v2 ? '' : 'none'; };

    // ---------- State ----------
    let snap = false, state = 'hub', mission = 0, step = 0, p = null, throttle = 0, camMode = 0, rings = [], ringI = 0, timer = 0, stepTimer = 0, landed = false, rollT = 0, wind = 0, cur = null, time = 0, crashT = 0, touchVs = 0, failMsg = '';
    let wreck = [], burn = null, sinkY = 0, hintT = 0, orbitA = 0, lastWarn = null, warnT = 0;
    const scorch = (() => { // burnt ground under a crash
      const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
      const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64); gr.addColorStop(0, 'rgba(8,6,5,0.95)'); gr.addColorStop(0.55, 'rgba(14,11,9,0.75)'); gr.addColorStop(1, 'rgba(20,16,12,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.4})`; g.beginPath(); g.arc(64 + (Math.random() - 0.5) * 90, 64 + (Math.random() - 0.5) * 90, 2 + Math.random() * 7, 0, 7); g.fill(); }
      const geo = s.track(new THREE.CircleGeometry(10, 28)); geo.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: s.track(new THREE.CanvasTexture(cv)), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
      m.visible = false; scene.add(m); return m;
    })();
    const ctl = { pitch: 0, roll: 0, throttle: 0 };
    const closePanel = () => { cur?.remove(); cur = null; };
    const planeDef = () => L.PLANES.find((x) => x.id === prog.plane) || L.PLANES[0];

    function hub() {
      closePanel(); state = 'hub'; showCtl(false); fogEl.style.opacity = 0;
      const list = L.MISSIONS.map((m, i) => `<button class="${i === mission ? 'on' : ''}" data-act="m" data-v="${i}" ${i > prog.done ? 'disabled' : ''}>${i > prog.done ? '🔒 ' : `${i + 1}. `}${m.name}<small>${'★'.repeat(prog.stars[i] || 0)}${'☆'.repeat(3 - (prog.stars[i] || 0))}</small></button>`).join('');
      const planes = L.PLANES.map((pl) => `<button class="${prog.plane === pl.id ? 'on' : ''}" data-act="pl" data-v="${pl.id}" ${prog.done < pl.unlock ? 'disabled' : ''}>${pl.name}<small>${prog.done < pl.unlock ? `🔒 clear ${pl.unlock} missions` : `stall ${Math.round(pl.stall * 3.6)} km/h`}</small></button>`).join('');
      cur = panel(container, {
        title: 'Sky Pilot', q: 'hub', wide: true,
        html: `<div class="stat"><span>Coins</span><span class="coins">● ${prog.coins}</span></div><div class="stat"><span>Missions cleared</span><span>${prog.done} / 10 · ${prog.stars.reduce((a, b) => a + (b || 0), 0)} ★</span></div>
          <div class="cols"><div><h3>Mission</h3><div class="pick">${list}</div><p style="color:#9aa3c7;font-size:13px;margin:6px 0">${L.MISSIONS[mission].brief}</p></div>
          <div><h3>Aircraft</h3><div class="pick">${planes}</div><h3>Difficulty</h3>${difficultyHtml(difficulty)}
          <h3>Controls</h3><div class="seg"><button class="${prog.invert ? '' : 'on'}" data-act="inv" data-v="0">Pull down = climb</button><button class="${prog.invert ? 'on' : ''}" data-act="inv" data-v="1">Push up = climb</button></div>
          <div class="seg" style="margin-top:4px"><button class="${tilt.on ? '' : 'on'}" data-act="tilt" data-v="0">Stick roll</button><button class="${tilt.on ? 'on' : ''}" data-act="tilt" data-v="1">Tilt roll</button></div></div></div>`,
        buttons: [{ label: 'Fly', primary: true, onClick: startRun }],
      });
      wire(cur, {
        m: (i) => { mission = +i; hub(); },
        pl: (id) => { prog.plane = id; save(); hub(); },
        diff: (d) => { difficulty = d; ctx.setDifficulty(d); hub(); },
        inv: (x) => { prog.invert = x === '1'; save(); hub(); },
        tilt: async (x) => { if (x === '1') await tilt.enable(); else tilt.destroy(); hub(); },
      });
      // attract: the selected plane cruising in wide circles over airport A
      const pl = planeDef();
      p = L.createPlane(pl, -700, 190, 0, 0.4, pl.stall * 1.7); p.gear = 0;
      usePlane(pl.id); clearWreck(); rings = []; showRings([]); snap = true;
    }
    function clearWreck() { wreck = []; burn = null; sinkY = 0; scorch.visible = false; }

    function spawn(where) {
      const pl = planeDef();
      if (where === 'A') { const rw = L.RUNWAYS.A; const pp = L.createPlane(pl, rw.x - Math.sin(rw.yaw) * (rw.len / 2 - 30), ground(rw.x, rw.z), rw.z - Math.cos(rw.yaw) * (rw.len / 2 - 30), rw.yaw, 0); pp.onGround = true; throttle = 0; return pp; }
      if (where === 'airA' || where === 'airB') { throttle = L.APPROACH.throttle; return L.approachPlane(pl, L.RUNWAYS[where[3]]); }
      throttle = 0.7;
      const pp = L.createPlane(pl, -900, 220, -700, Math.atan2(900 - 300, 700), pl.stall * 1.5); pp.gear = 0; return pp;
    }

    function startRun() {
      closePanel();
      const M = L.MISSIONS[mission];
      p = spawn(M.start); step = 0; timer = 0; stepTimer = 0; landed = false; rollT = 0; crashT = 0; wind = M.wind || 0; touchVs = 0; hintT = 0;
      usePlane(planeDef().id); clearWreck(); ac.setCockpit(camMode === 1);
      rings = []; showRings([]);
      setupStep();
      state = 'play'; showCtl(true); snap = true;
      s.post?.resetQuality?.();
      toast(container, M.brief, 2400, 'gold');
    }
    function setupStep() {
      const st = L.MISSIONS[mission].steps[step];
      stepTimer = 0;
      if (st.t === 'rings') {
        rings = L.buildRings(st.set, { x: p.x, z: p.z }).map((rg) => ({ ...rg, r: rg.r * DIFF[difficulty].ring, y: Math.max(rg.y, ground(rg.x, rg.z) + 60) }));
        ringI = 0; showRings(rings);
      } else { rings = []; showRings([]); }
    }
    function nextStep() {
      step++;
      if (step >= L.MISSIONS[mission].steps.length) return complete();
      setupStep();
      toast(container, 'Next: ' + stepText(), 1600, 'gold');
    }
    function stepText() {
      const st = L.MISSIONS[mission].steps[step];
      if (!st) return '';
      if (st.t === 'alt') return `Climb to ${st.h} m`;
      if (st.t === 'rings') return `Ring ${ringI + 1} / ${rings.length}${st.time ? ` · ${Math.max(0, st.time - stepTimer).toFixed(0)} s` : ''}`;
      return `Land at ${L.RUNWAYS[st.rw].name}${st.stop ? ' and stop' : ''}`;
    }
    function complete() {
      state = 'over'; showCtl(false); fogEl.style.opacity = 0;
      const stars = touchVs ? (touchVs < 1.2 ? 3 : touchVs < 2.2 ? 2 : 1) : timer < 90 ? 3 : timer < 150 ? 2 : 1;
      const coins = L.missionCoins(mission, stars);
      const first = mission >= prog.done;
      if (first) prog.done = Math.min(10, mission + 1);
      prog.stars[mission] = Math.max(prog.stars[mission] || 0, stars);
      prog.coins += coins; save();
      const score = prog.stars.reduce((a, b) => a + (b || 0), 0) * 100 + prog.done * 50;
      ctx.onScore(score);
      fx.confetti(V(p.x, p.y + 4, p.z), 80);
      const jetNow = first && prog.done === L.PLANES[1].unlock;
      cur = panel(container, {
        title: 'Mission complete!', q: 'results',
        html: `<div class="stat"><span>${L.MISSIONS[mission].name}</span><span class="coins">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</span></div><div class="stat"><span>Time</span><span>${timer.toFixed(1)} s</span></div>${touchVs ? `<div class="stat"><span>Touchdown</span><span>${touchVs.toFixed(1)} m/s</span></div>` : ''}<div class="stat"><span>Coins earned</span><span class="coins">+${coins}</span></div>${jetNow ? '<div class="stat"><span>✈ Unlocked</span><span class="coins">Jet</span></div>' : ''}`,
        buttons: [{ label: mission < 9 ? 'Next mission' : 'Fly again', primary: true, onClick: () => { mission = Math.min(9, mission + 1); startRun(); } }, { label: 'Hub', onClick: hub }],
      });
    }
    function fail(reason) {
      if (state === 'over') return;
      state = 'over'; showCtl(false); fogEl.style.opacity = 0;
      cur = panel(container, {
        title: 'Mission failed', q: 'results',
        html: `<div class="stat"><span>Reason</span><span>${reason}</span></div><div class="stat"><span>Mission</span><span>${L.MISSIONS[mission].name}</span></div><div class="stat"><span>Coins earned</span><span class="coins">+0</span></div><p style="color:#9aa3c7">Tip: ${/landing|runway|Ditched/i.test(reason) ? `lower gear and flaps early, keep the nose slightly up and the sink rate under ${(T.maxTouchdownVs * DIFF[difficulty].vs).toFixed(1)} m/s.` : /terrain/i.test(reason) ? 'climb as soon as PULL UP shows and keep 100 m above the hills.' : 'follow the gold marker and plan turns early.'}</p>`,
        buttons: [{ label: 'Retry', primary: true, onClick: startRun }, { label: 'Hub', onClick: hub }],
      });
    }
    const velocity = () => V(Math.sin(p.yaw) * p.speed * Math.cos(p.pitch), p.vy, Math.cos(p.yaw) * p.speed * Math.cos(p.pitch));
    function crash(reason) {
      if (p.crashed) return;
      p.crashed = true; state = 'crash'; crashT = 0; failMsg = reason; throttle = 0;
      wreck = ac.crash(scene, velocity()); // detach wings, tail and prop before the fuselage settles
      const pos = V(p.x, p.y + 1.2, p.z), water = ground(p.x, p.z) < 0.5;
      if (water) {
        for (let i = 0; i < 46; i++) { const a = rand(0, 6.28), sp = rand(2, 9); fx.spawn('alpha', { x: pos.x, y: 0.5, z: pos.z, vx: Math.cos(a) * sp, vy: rand(8, 22), vz: Math.sin(a) * sp, size: [rand(1.5, 3), rand(5, 9)], life: rand(1.2, 2.2), color: [0.92, 0.96, 1], alpha: 0.85, grav: 14, drag: 0.6, frame: 0, spin: rand(-1, 1) }); }
        fx.spawn('add', { x: pos.x, y: 0.2, z: pos.z, size: [3, 30], life: 0.9, color: [1.2, 1.3, 1.4], frame: 3, flat: true });
        cam.shake(0.6); s.post?.flash(0xe8f4ff, 0.3);
      } else {
        fx.explosion(V(pos.x, pos.y + 2.5, pos.z), 3.2); // a little above the ground so the fireball is not cut by it
        fx.explosion(V(pos.x + rand(-3, 3), pos.y + 4.5, pos.z + rand(-3, 3)), 2.2);
        // painted skin shards in the livery colours
        const cols = [[1, 1, 1], [0.85, 0.12, 0.16], [0.9, 0.9, 0.92]];
        for (let i = 0; i < 26; i++) { tmp.set(rand(-1, 1), rand(0.4, 1.4), rand(-1, 1)).normalize().multiplyScalar(rand(8, 20)); fx.spawn('alpha', { x: pos.x, y: pos.y + 1, z: pos.z, vx: tmp.x, vy: tmp.y, vz: tmp.z, size: rand(0.35, 0.8), life: rand(2.5, 4), color: cols[i % 3], alpha: 1, frame: 4, grav: 16, drag: 0.6, spin: rand(-10, 10), bounce: true, fadeIn: 0.01 }); }
        const gy = ground(pos.x, pos.z);
        scorch.position.set(pos.x, gy + 0.12, pos.z); scorch.rotation.z = rand(0, 6.28); scorch.visible = true;
        ac.root.position.y = gy + 0.9; ac.root.rotation.set(rand(-0.25, 0.1), p.yaw + rand(-0.6, 0.6), rand(-0.5, 0.5)); // the fuselage lies broken on the ground
        burn = V(pos.x, gy + 0.6, pos.z);
      }
      cam.hitStop(0.07); cam.slowMo(1.3, 0.35); cam.kick(9);
      if (water) burn = null;
      sinkY = water ? 1 : 0; orbitA = Math.atan2(camPos.x - pos.x, camPos.z - pos.z);
      toast(container, reason.toUpperCase(), 1500, 'red');
      showCtl(false); fhud.clear(); // the crash camera gets the whole screen
    }

    // ---------- Simulation (fixed 60 Hz) ----------
    const prev = { x: 0, y: 0, z: 0 };
    function fixedUpdate(dt) {
      time += dt;
      if (state === 'hub' && p) { // lazy circle
        L.stepPlane(p, { pitch: (190 - p.y) * 0.01 - p.pitch, roll: 0.32, throttle: 0.62 }, dt, () => -999);
        ctl.pitch = 0; ctl.roll = 0.32; ctl.throttle = 0.62;
        return;
      }
      if (state !== 'play' || !p) return;
      timer += dt; stepTimer += dt;
      if (flapsB.take()) { p.flaps = p.flaps ? 0 : 1; toast(container, p.flaps ? 'Flaps down' : 'Flaps up', 700); }
      if (gearB.take()) { p.gear = p.gear ? 0 : 1; toast(container, p.gear ? 'Gear down' : 'Gear up', 700); }
      if (camB.take()) { camMode = (camMode + 1) % 2; ac.setCockpit(camMode === 1); snap = true; }
      const d = thr.take(); throttle = clamp(throttle - d.dy / 220, 0, 1);
      if (keyDown('KeyE') || keyDown('ShiftLeft')) throttle = Math.min(1, throttle + dt * 0.6);
      if (keyDown('KeyQ') || keyDown('ControlLeft')) throttle = Math.max(0, throttle - dt * 0.6);
      const pin = prog.invert ? -joy.y : joy.y;
      const roll = tilt.on ? tilt.value : joy.x;
      ctl.pitch += (pin - ctl.pitch) * Math.min(1, dt * 10); ctl.roll += (roll - ctl.roll) * Math.min(1, dt * 10); ctl.throttle = throttle;
      prev.x = p.x; prev.y = p.y; prev.z = p.z;
      const wasGround = p.onGround, wasSpeed = p.speed;
      const gust = wind ? wind * (0.7 + Math.sin(time * 0.7) * 0.3) : 0;
      L.stepPlane(p, { pitch: pin, roll, throttle }, dt, ground, gust);
      // terrain / water contact
      const st = L.MISSIONS[mission].steps[step];
      const rwKey = Object.keys(L.RUNWAYS).find((k) => L.onRunway(L.RUNWAYS[k], p.x, p.z));
      if (p.onGround && !wasGround) {
        const vs = p.touchdownVs || 0;
        const lim = T.maxTouchdownVs * DIFF[difficulty].vs;
        if (ground(p.x, p.z) < 0.5) return crash('Ditched in the sea');
        if (!rwKey) { if (p.speed > T.crashSpeedTerrain || vs > lim) return crash('Crashed into terrain'); }
        else if (!L.touchdownOk({ vs: vs / DIFF[difficulty].vs, gear: p.gear, onRunway: true, roll: p.roll })) return crash(p.gear ? 'Hard landing' : 'Belly landing');
        else {
          touchVs = vs;
          touchdownFx(vs);
          if (st?.t === 'land' && rwKey === st.rw) { landed = true; rollT = 0; toast(container, vs < 1.2 ? 'BUTTER LANDING!' : 'NICE LANDING', 1300, 'gold'); }
        }
      }
      if (p.onGround && !rwKey && p.speed > T.crashSpeedTerrain) return crash('Ran off the runway');
      if (p.onGround && !p.gear && p.speed > 2) return crash('Belly landing');
      if (p.onGround && wasSpeed < 3 && p.speed >= 3) fx.dust(V(p.x, p.y, p.z), 1.2);
      if (Math.abs(p.x) > T.worldSize * 0.9 || Math.abs(p.z) > T.worldSize * 0.9) p.yaw += Math.PI * dt;
      // objectives
      if (st?.t === 'alt' && p.y - ground(p.x, p.z) >= st.h) nextStep();
      else if (st?.t === 'rings') {
        const rg = rings[ringI];
        if (rg && L.ringCrossed(prev, p, rg)) {
          ringBurst(rg);
          ringI++; highlightRing();
          toast(container, `RING ${ringI} / ${rings.length}`, 900, 'gold');
          if (ringI >= rings.length) nextStep();
        }
        if (st.time && stepTimer > st.time) return fail('Out of time');
      } else if (st?.t === 'land' && landed) {
        rollT += dt;
        if (st.stop ? p.speed < 2 : rollT > 1.5) return complete();
        if (st.stop && !L.onRunway(L.RUNWAYS[st.rw], p.x, p.z)) return crash('Overran the runway');
      }
    }
    const wheel = V();
    function touchdownFx(vs) {
      for (const sx of [-1.3, 1.3]) {
        wheel.set(sx, -1.6, 0.6).applyQuaternion(ac.root.quaternion).add(ac.root.position);
        fx.dust(wheel, 0.9 + vs * 0.25);
        for (let i = 0; i < 4; i++) fx.spawn('alpha', { x: wheel.x, y: wheel.y + 0.3, z: wheel.z, vx: rand(-1, 1) - Math.sin(p.yaw) * 4, vy: rand(0.5, 1.5), vz: rand(-1, 1) - Math.cos(p.yaw) * 4, size: [0.8, 3.5], life: rand(0.8, 1.3), color: [0.86, 0.86, 0.86], alpha: 0.55, drag: 1.8, frame: 0, spin: rand(-1, 1) });
      }
      cam.shake(Math.min(0.4, 0.08 + vs * 0.07)); cam.kick(2.5);
    }
    function ringBurst(rg) {
      const n = V(Math.sin(rg.yaw), 0, Math.cos(rg.yaw)), side = V(Math.cos(rg.yaw), 0, -Math.sin(rg.yaw));
      for (let i = 0; i < 48; i++) {
        const a = (i / 48) * 6.283, ox = Math.cos(a) * rg.r, oy = Math.sin(a) * rg.r;
        const x = rg.x + side.x * ox, y = rg.y + oy, z = rg.z + side.z * ox;
        fx.spawn('add', { x, y, z, vx: side.x * Math.cos(a) * 9 + n.x * 14, vy: Math.sin(a) * 9, vz: side.z * Math.cos(a) * 9 + n.z * 14, size: 0.5, life: rand(0.5, 0.9), color: [5, 3.6, 1], color1: [2, 0.8, 0.1], frame: 7, stretch: 0.05, drag: 1.5, fadeIn: 0.01 });
      }
      fx.spawn('add', { x: rg.x, y: rg.y, z: rg.z, size: [rg.r * 0.4, rg.r * 1.1], life: 0.3, color: [2.2, 1.7, 0.7], frame: 1, fadeIn: 0.01 });
      s.post?.flash(0xffe08a, 0.06); cam.kick(4); cam.shake(0.12);
    }

    // ---------- Per-frame: effects, wreck, camera, HUD ----------
    const camPos = V(), camVel = V(), look = V(), fwd = V(), tmp = V(), q = new THREE.Quaternion(), flipY = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), Math.PI);
    let fovNow = 60, smokeT = 0, fogNow = 0;
    function update(rdt) {
      cam.update(rdt);
      const dt = rdt * cam.timeScale;
      if (!p) return;
      // plane pose + animation
      const pl = p.plane;
      if (!p.crashed) { ac.root.position.set(p.x, p.y + 1.6, p.z); ac.root.rotation.set(-p.pitch, p.yaw, p.roll); }
      else if (sinkY) { ac.root.position.y -= dt * 0.8; ac.root.rotation.z += dt * 0.2; }
      ac.update(p, ctl, dt, time);
      // wingtip vapour trails at speed in hard turns or pulls
      const vap = clamp((Math.abs(p.roll) - 0.55) * 2.2 + (Math.abs(ctl.pitch) - 0.55) * 1.6, 0, 1) * clamp((p.speed - pl.stall * 1.5) / (pl.stall * 0.5), 0, 1);
      if (vap > 0.05 && !p.crashed && state !== 'hub') ac.tips.forEach((t, i) => trails[i].push(tmp.copy(t).applyQuaternion(ac.root.quaternion).add(ac.root.position)));
      // jet afterburner flame
      if (pl.id === 'jet' && !p.crashed && ctl.throttle > 0.75 && camMode === 0) {
        tmp.set(0, 0.17, -6.1).applyQuaternion(ac.root.quaternion).add(ac.root.position);
        const b = velocity().multiplyScalar(0.9);
        fx.spawn('add', { x: tmp.x, y: tmp.y, z: tmp.z, vx: b.x - Math.sin(p.yaw) * 30, vy: b.y, vz: b.z - Math.cos(p.yaw) * 30, size: [0.9, 0.3], life: 0.09, color: [4, 1.8, 0.6], frame: 2, fadeIn: 0.01 });
      }
      // speed feel
      const sp = state === 'play' ? clamp((p.speed - pl.stall * 2.1) / (pl.stall * 0.8), 0, 0.7) : 0;
      if (sp > 0) fx.speedLines(sp);
      s.post?.setSpeed(sp * 0.5);
      // wreck: tumbling parts with smoke, burning fuselage with a rising column
      for (const pt of wreck) {
        if (pt.rest) continue;
        pt.v.y -= 9.81 * dt; pt.o.position.addScaledVector(pt.v, dt);
        pt.o.rotation.x += pt.w.x * dt; pt.o.rotation.y += pt.w.y * dt; pt.o.rotation.z += pt.w.z * dt;
        const gy = Math.max(0, ground(pt.o.position.x, pt.o.position.z)) + 0.3;
        if (pt.o.position.y < gy) {
          pt.o.position.y = gy; pt.v.multiplyScalar(0.35); pt.v.y = Math.abs(pt.v.y) * 0.4; pt.w.multiplyScalar(0.4);
          if (gy > 0.5) fx.dust(pt.o.position, 1.4);
          if (pt.v.length() < 1.5) pt.rest = true;
        }
        pt.smoke -= dt;
        if (pt.smoke <= 0) { pt.smoke = 0.05; fx.smokeTrail(pt.o.position, 1.8); }
      }
      if (burn && state !== 'hub') {
        smokeT -= dt;
        if (smokeT <= 0) {
          smokeT = 0.05;
          for (let k = 0; k < 2; k++) fx.spawn('add', { x: burn.x + rand(-3, 3), y: burn.y + rand(0, 1), z: burn.z + rand(-3, 3), vx: rand(-0.5, 0.5), vy: rand(2.5, 5), vz: rand(-0.5, 0.5), size: [rand(2, 3.5), rand(4, 6.5)], life: rand(0.5, 0.9), color: [3.4, 1.4, 0.35], color1: [0.7, 0.12, 0.02], frame: 2, spin: rand(-2, 2) });
          if (Math.random() < 0.3) fx.flashLight(burn, 0xff8a30, rand(25, 45), 0.25); // flickering firelight
          fx.spawn('alpha', { x: burn.x + rand(-1, 1), y: burn.y + 2, z: burn.z + rand(-1, 1), vx: rand(-0.6, 0.6) + 1.5, vy: rand(5, 8), vz: rand(-0.6, 0.6), size: [rand(2, 3), rand(12, 18)], life: rand(3, 4.5), color: [0.08, 0.075, 0.07], color1: [0.36, 0.35, 0.34], alpha: 0.8, drag: 0.4, frame: 0, spin: rand(-0.4, 0.4) });
        }
      }
      if (state === 'crash') { crashT += rdt; if (crashT > 4) fail(failMsg); }
      fx.update(dt);
      world.update(dt, time, camera.position, wind);
      world.papi(p.x, p.y, p.z);
      fogNow += (world.inCloud * (camMode ? 1 : 0.85) - fogNow) * Math.min(1, rdt * 6);
      fogEl.style.opacity = state === 'hub' ? 0 : Math.min(0.92, fogNow * 1.6).toFixed(3);
    }

    function render() {
      if (!p) return;
      fwd.set(Math.sin(p.yaw) * Math.cos(p.pitch * 0.35), Math.sin(p.pitch * 0.35), Math.cos(p.yaw) * Math.cos(p.pitch * 0.35));
      const dt = 1 / 60, pl = p.plane;
      let fovT = 60;
      if (state === 'hub') {
        const fh = -4 + Math.sin(time * 0.2) * 5; // side view from the right (nose points into the open screen), drifting slowly
        tmp.set(p.x + Math.sin(p.yaw) * fh + Math.cos(p.yaw) * -27, p.y + 4 + Math.sin(time * 0.3) * 1.2, p.z + Math.cos(p.yaw) * fh - Math.sin(p.yaw) * -27);
        if (snap) { camPos.copy(tmp); camVel.set(0, 0, 0); snap = false; } else springFollow(camPos, tmp, camVel, 0.06, dt);
        camera.position.copy(camPos); camera.up.set(0, 1, 0);
        // keep the plane to the right of the menu panel
        look.set(p.x, p.y + 1.5, p.z); camera.lookAt(look);
        camera.getWorldDirection(tmp); const right = V().crossVectors(tmp, camera.up).normalize();
        camera.lookAt(look.addScaledVector(right, -24));
      } else if (camMode === 1 && state === 'play') {
        ac.root.updateMatrixWorld(true);
        camera.position.copy(ac.eye).applyMatrix4(ac.root.matrixWorld);
        camera.quaternion.copy(ac.root.quaternion).multiply(flipY);
        camPos.copy(camera.position); camVel.set(0, 0, 0);
        fovT = 68;
      } else {
        const back = pl.id === 'jet' ? 13 : 10.5, up = pl.id === 'jet' ? 3.3 : 3.0;
        const wr = state !== 'play' && (burn || sinkY); // slow orbit around the wreck
        if (wr) { const R = 26 + crashT * 5, a = orbitA + crashT * 0.3; tmp.set(p.x + Math.sin(a) * R, Math.max(p.y, 0) + 9 + crashT * 2.5, p.z + Math.cos(a) * R); }
        else tmp.set(p.x - fwd.x * back, p.y + 1.6 + up - fwd.y * back * 0.6, p.z - fwd.z * back);
        const gy = Math.max(0, ground(tmp.x, tmp.z)) + 2.5; if (tmp.y < gy) tmp.y = gy;
        if (snap) { camPos.copy(tmp); camVel.set(0, 0, 0); snap = false; } else springFollow(camPos, tmp, camVel, p.onGround ? 0.12 : 0.085, dt);
        camera.position.copy(camPos); camera.up.set(0, 1, 0);
        if (wr) look.set(p.x, Math.max(p.y, 0) + 3, p.z); else look.set(p.x, p.y + 1.2, p.z).addScaledVector(fwd, 22);
        camera.lookAt(look);
        if (state === 'play') camera.rotateZ(-p.roll * 0.3);
        if (state === 'play' && p.onGround) { camera.position.y += Math.sin(time * 37) * (0.01 + ctl.throttle * 0.04) + Math.sin(time * 1.1) * 0.22; camera.position.x += Math.sin(time * 0.7) * 0.3; } // engine rumble + idle sway
        fovT = 60 + clamp((p.speed / pl.stall - 1.4) * 4.5, 0, 9);
      }
      fovNow += (fovT - fovNow) * 0.08;
      if (Math.abs(camera.fov - fovNow) > 0.01) { camera.fov = fovNow; camera.updateProjectionMatrix(); }
      ringMeshes.forEach((m, i) => { if (i === ringI) m.scale.setScalar(rings[i].r * (1 + Math.sin(time * 4) * 0.025)); });
      ringGlow.material.opacity = 0.25 + Math.sin(time * 4) * 0.07;
      followSun(p.x, p.y, p.z);
      s.renderer.info.reset();
      s.render();
      if (state === 'play') updateHud(); else fhud.clear();
    }

    const proj = V();
    function updateHud() {
      const st = L.MISSIONS[mission].steps[step];
      objEl.innerHTML = `<span class="pill">${mission + 1}. ${L.MISSIONS[mission].name}</span> <span class="pill" style="color:#ffd23f">${stepText()}</span> <span class="pill">⏱ ${timer.toFixed(0)}s</span>${wind ? ' <span class="pill">💨 crosswind</span>' : ''}`;
      thrFill.style.height = `calc(${throttle * 100}% - 6px)`;
      const agl = p.y - ground(p.x, p.z);
      // target: active ring, or the landing runway's near threshold
      let tgt = null;
      if (st?.t === 'rings' && rings[ringI]) tgt = V(rings[ringI].x, rings[ringI].y, rings[ringI].z);
      if (st?.t === 'land') { const rw = L.RUNWAYS[st.rw]; tgt = V(rw.x - Math.sin(rw.yaw) * rw.len * 0.42, 9, rw.z - Math.cos(rw.yaw) * rw.len * 0.42); }
      let target = null, tgtRel = null;
      const hdg = ((-p.yaw * 180 / Math.PI) % 360 + 360) % 360;
      if (tgt) {
        const dist = Math.hypot(tgt.x - p.x, tgt.y - p.y, tgt.z - p.z);
        proj.copy(tgt).project(camera);
        const r = container.getBoundingClientRect();
        target = { x: (proj.x * 0.5 + 0.5) * r.width, y: (-proj.y * 0.5 + 0.5) * r.height, on: proj.z < 1, label: dist > 950 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m` };
        const b = -Math.atan2(tgt.x - p.x, tgt.z - p.z) * 180 / Math.PI;
        tgtRel = ((b - hdg) % 360 + 540) % 360 - 180;
      }
      // warnings: terrain first, then stall, configuration, boundary
      const look4 = 4, ax = p.x + Math.sin(p.yaw) * p.speed * look4, az = p.z + Math.cos(p.yaw) * p.speed * look4;
      const lim = T.maxTouchdownVs * DIFF[difficulty].vs;
      const nearRw = Object.values(L.RUNWAYS).some((rw) => L.onRunway({ ...rw, len: rw.len + 900, wid: rw.wid + 80 }, ax, az) || L.onRunway({ ...rw, len: rw.len + 200, wid: rw.wid + 60 }, p.x, p.z));
      const air = !p.onGround && !p.crashed && p.speed > 8;
      // terrain ahead (4 s) or a fast sink close to the ground; over or near a runway this is a configuration problem instead
      const gAhead = Math.max(0, ground(ax, az));
      const terrain = air && (p.y + p.vy * look4 < gAhead + 12 || (agl < 40 && p.vy < -7));
      const rwLevel = nearRw && gAhead < 14 && agl < 200; // ahead is the runway itself, not a hill in front of it
      let warn = null;
      if (terrain && !rwLevel) warn = { text: 'PULL UP', color: '#ff4d5e' };
      else if (p.stalled && !(p.gear && rwLevel && agl < 4)) warn = { text: 'STALL', color: '#ff4d5e' }; // a flare at touchdown is not a stall
      else if (air && nearRw && !p.gear && agl < 150 && p.vy < -0.3) warn = { text: agl < 45 ? 'TOO LOW - GEAR' : 'GEAR DOWN', color: agl < 45 ? '#ff4d5e' : '#ffb020' };
      else if (air && agl < 60 && p.vy < -lim * 1.4) warn = { text: 'SINK RATE', color: '#ffb020' };
      else if (st?.t === 'land' && air && !p.gear && agl < 150 && p.vy < -0.3) warn = { text: 'GEAR DOWN', color: '#ffb020' };
      else if (Math.abs(p.x) > T.worldSize * 0.9 || Math.abs(p.z) > T.worldSize * 0.9) warn = { text: 'TURN BACK', color: '#ffb020' };
      // hold a warning for 0.8 s so two rules never flicker against each other (PULL UP may always take over)
      if (warn?.text !== lastWarn?.text && lastWarn && time - warnT < 0.8 && warn?.text !== 'PULL UP') warn = lastWarn;
      else if (warn?.text !== lastWarn?.text) { lastWarn = warn; warnT = time; }
      fhud.draw({ kmh: p.speed * 3.6, stallKmh: p.plane.stall * 3.6, alt: Math.max(0, agl), vs: p.vy, pitch: p.pitch, roll: p.roll, hdg, tgtRel, thr: throttle, flaps: !!p.flaps, gear: !!p.gear, warn, target, time, cockpit: camMode === 1 });
      hintT += 1 / 60;
      thrHint.style.display = st?.t === 'alt' && p.onGround && throttle < 0.05 && hintT > 2.2 ? '' : 'none';
    }

    await idle('ui');
    hub();
    cur.style.visibility = 'hidden'; // the menu appears together with the first frame, once mount has resolved
    await idle('hub');
    // Before the first frame: compile every program a run can show (rings, beam, glow, scorch, cockpit, jet) with
    // parallel compile, upload every texture, draw one hidden frame (post + shadow programs), then reveal the canvas.
    {
      const extra = [new THREE.Mesh(torus, ringAct), new THREE.Mesh(torus, ringNext), model('jet').root];
      extra.forEach((o) => { o.position.set(0, -400, 0); scene.add(o); });
      beam.visible = ringGlow.visible = scorch.visible = true; ac.showCockpitParts(true);
      // compile against an off-screen target: the post stack renders the scene into one, and programs differ by target
      // (no tone mapping, linear output), so compiling for the canvas would only build variants that are never used
      const tiny = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
      s.renderer.setRenderTarget(tiny);
      if (s.renderer.compileAsync) await s.renderer.compileAsync(scene, camera); else s.renderer.compile(scene, camera);
      s.renderer.setRenderTarget(null);
      await idle();
      const seen = new Set();
      scene.traverse((o) => [].concat(o.material || []).forEach((m) => { for (const k of ['map', 'normalMap', 'roughnessMap', 'emissiveMap']) if (m[k] && !seen.has(m[k])) { seen.add(m[k]); s.renderer.initTexture(m[k]); } }));
      await idle();
      fhud.draw({ kmh: 0, stallKmh: 80, alt: 0, vs: 0, pitch: 0, roll: 0, hdg: 0, tgtRel: null, thr: 0, flaps: false, gear: true, warn: null, target: null, time: 0, cockpit: false }); fhud.clear();
      s.renderer.setRenderTarget(tiny); s.renderer.render(scene, camera); s.renderer.setRenderTarget(null); tiny.dispose(); await idle('plain'); // shadow programs
      render(); await idle('post');
      extra.forEach((o) => scene.remove(o)); beam.visible = ringGlow.visible = scorch.visible = false; ac.showCockpitParts(false);
      s.renderer.domElement.style.visibility = ''; backdrop.remove(); if (cur) cur.style.visibility = '';
      window.__spPrograms = s.renderer.info.programs?.length; // dev: shader program count
    }    const loop = startLoop({ fixedUpdate, update, render });
    return {
      pause: () => loop.pause(),
      resume: () => loop.resume(),
      destroy() {
        loop.stop(); closePanel(); joy.destroy(); thr.destroy(); flapsB.destroy(); gearB.destroy(); camB.destroy(); tilt.destroy(); fhud.destroy(); hud.destroy(); thrBar.remove(); fogEl.remove(); thrHint.remove(); style.remove(); container.classList.remove('sp-game');
        Object.values(models).forEach((m) => { scene.remove(m.root); m.reset(); m.dispose(); });
        s.dispose();
      },
      test: {
        start: (m) => { if (m !== undefined) mission = m; startRun(); },
        end: () => { if (state === 'play') fail('Ended'); },
        debug: () => ({ p: { ...p, plane: p.plane.id }, step, ringI, rings, throttle, cam: camera.position.toArray(), g: ground(p.x, p.z), calls: s.renderer.info.render.calls, tris: s.renderer.info.render.triangles, quality: s.quality, fx: fx.counts, shadow: { on: s.renderer.shadowMap.enabled, cast: s.sun.castShadow, map: s.sun.shadow.map?.width, pos: s.sun.position.toArray().map(Math.round), tgt: s.sun.target.position.toArray().map(Math.round), int: s.sun.intensity } }),
        crash: (r = 'Crashed into terrain') => crash(r),
        get state() { return state; },
        get scene() { return s; }, // dev captures
      },
    };
  },
};
