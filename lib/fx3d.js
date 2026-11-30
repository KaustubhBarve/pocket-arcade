// GPU-friendly 3D effects: soft billboards (additive + alpha), tumbling debris chunks and ribbon trails.
// Whole system = 4 draw calls; every pool has a hard cap (oldest particle is recycled when full).
//
//   const fx = createFx3D(s, { maxAdd: 1200, maxAlpha: 600, maxDebris: 100, trails: 8, lights: 2, ground: 0 });
//   fx.update(dt)                         once per frame (after moving the camera)
//   fx.explosion(pos, scale = 1)          flash + fireball + smoke column + sparks + debris + ground ring + light pulse
//                                         (also shakes s.camfx and flashes s.post when present, scaled by distance)
//   fx.muzzle(pos, dir, scale = 1)        muzzle flash along dir (Vector3, normalised)
//   fx.hitSpark(pos, normal, color)       bouncing sparks reflected off a surface
//   fx.dust(pos, scale = 1)               ground dust kick (landing, skids, footsteps)
//   fx.smokeTrail(pos, scale = 1)         one rising smoke puff (call every few frames for damaged things / rockets)
//   fx.confetti(pos, count = 60)          celebration burst
//   fx.speedLines(amount 0..1)            call every frame while fast: streaks rushing past the camera
//   fx.trail({ width, color, glow, life }) -> { push(pos), clear() }  ribbon (tracers, contrails, tail lights);
//                                         push the emitter position every frame; old points fade out over `life` s
//   fx.spawn('add' | 'alpha', p)          raw particle: p = { x,y,z, vx,vy,vz, life, size:[from,to], color:[r,g,b] (HDR ok),
//                                         color1, alpha, frame (0 puff 1 glow 2 flame 3 ring 4 shard 5 square 6 flare 7 spark),
//                                         drag, grav, rot, spin, stretch (velocity streak), flat (lies on the ground), bounce, delay, fadeIn }
//   fx.flashLight(pos, color, intensity, seconds)   pulse one pooled PointLight (pool is always in the scene: no shader recompiles)
// `pos` arguments accept a Vector3 or any { x, y, z }.
import * as THREE from './vendor/three.module.js';

const rand = (a, b) => a + Math.random() * (b - a);
const FIELDS = ['px', 'py', 'pz', 'vx', 'vy', 'vz', 'age', 'life', 's0', 's1', 'rot', 'spin', 'r0', 'g0', 'b0', 'r1', 'g1', 'b1', 'a', 'drag', 'grav', 'frame', 'mode', 'str', 'bounce', 'del', 'fin'];

// 4 x 2 atlas of soft shapes drawn on a canvas once per page.
let atlasCvs = null;
function atlas() {
  if (atlasCvs) return atlasCvs;
  const C = 128, cv = document.createElement('canvas'); cv.width = C * 4; cv.height = C * 2;
  const g = cv.getContext('2d');
  let seed = 7; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const cell = (i, draw) => { g.save(); g.translate((i % 4) * C + C / 2, Math.floor(i / 4) * C + C / 2); draw(); g.restore(); };
  const blob = (x, y, rad, a) => { const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill(); };
  cell(0, () => { for (let k = 0; k < 30; k++) { const a = r() * 6.28, d = r() * 28; blob(Math.cos(a) * d, Math.sin(a) * d, 14 + r() * 22, 0.3 + r() * 0.25); } }); // smoke puff
  cell(1, () => { blob(0, 0, 60, 1); blob(0, 0, 18, 1); }); // glow
  cell(2, () => { for (let k = 0; k < 14; k++) { const a = r() * 6.28, d = r() * 22; blob(Math.cos(a) * d, Math.sin(a) * d, 14 + r() * 20, 0.35 + r() * 0.3); } blob(0, 0, 30, 0.9); }); // flame
  cell(3, () => { const gr = g.createRadialGradient(0, 0, 30, 0, 0, 62); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.7, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(-64, -64, 128, 128); }); // ring
  cell(4, () => { g.fillStyle = '#fff'; g.beginPath(); g.moveTo(-30, -40); g.lineTo(38, -18); g.lineTo(12, 44); g.lineTo(-24, 20); g.closePath(); g.fill(); }); // shard
  cell(5, () => { g.fillStyle = '#fff'; g.fillRect(-36, -50, 72, 100); }); // confetti square
  cell(6, () => { blob(0, 0, 40, 1); g.globalCompositeOperation = 'lighter'; for (let k = 0; k < 4; k++) { g.rotate(Math.PI / 4 + (k % 2) * 0.3); const gr = g.createLinearGradient(-62, 0, 62, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(-62, -2.5, 124, 5); } }); // flare
  cell(7, () => { const gr = g.createLinearGradient(-20, 0, 20, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; for (let y = -60; y < 60; y++) { g.globalAlpha = Math.min(1, (60 - Math.abs(y)) / 24); g.fillRect(-20, y, 40, 1); } }); // spark streak (no 'destination-in': it clears the whole canvas)
  atlasCvs = cv;
  return cv;
}

const SPRITE_VERT = `attribute vec3 iPos, iVel; attribute vec4 iCol, iData; uniform float uFogNear, uFogFar;
varying vec2 vUv; varying vec4 vCol; varying float vFog;
void main() {
  vec2 q = position.xy; float size = iData.x; vec4 mv;
  if (iData.w > 1.5) { // flat on the ground
    float c = cos(iData.y), s = sin(iData.y);
    mv = viewMatrix * vec4(iPos + vec3(q.x * c - q.y * s, 0.03, q.x * s + q.y * c) * size, 1.0);
  } else {
    mv = viewMatrix * vec4(iPos, 1.0);
    if (iData.w > 0.5) { // stretched along screen-space velocity
      vec3 vv = (viewMatrix * vec4(iVel, 0.0)).xyz; vec2 d = vv.xy; float l = length(d);
      d = l > 1e-4 ? d / l : vec2(0.0, 1.0);
      mv.xy += d * q.y * (size + l * iData.y) + vec2(-d.y, d.x) * q.x * size;
    } else { float c = cos(iData.y), s = sin(iData.y); mv.xy += vec2(q.x * c - q.y * s, q.x * s + q.y * c) * size; }
  }
  gl_Position = projectionMatrix * mv;
  float col = mod(iData.z, 4.0), row = floor(iData.z / 4.0);
  vUv = vec2((col + q.x + 0.5) / 4.0, 1.0 - (row + 0.5 - q.y) / 2.0);
  vCol = iCol; vFog = smoothstep(uFogNear, uFogFar, -mv.z);
#ifndef ADDITIVE
  if (iData.z < 0.5) vCol.rgb *= 0.55 + 0.9 * (q.y + 0.5); // smoke puffs: lit top, shaded underside
#endif
}`;
const SPRITE_FRAG = `uniform sampler2D map; uniform vec3 uFogColor; varying vec2 vUv; varying vec4 vCol; varying float vFog;
void main() {
  vec4 t = texture2D(map, vUv); float a = t.a * vCol.a;
#ifdef ADDITIVE
  gl_FragColor = vec4(vCol.rgb * a * (1.0 - vFog), 1.0);
#else
  if (a < 0.004) discard;
  gl_FragColor = vec4(mix(vCol.rgb, uFogColor, vFog), a);
#endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function spriteSystem(max, additive, tex, fogU) {
  const P = {}; FIELDS.forEach((f) => { P[f] = new Float32Array(max); });
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const A = {};
  for (const [n, k] of [['iPos', 3], ['iVel', 3], ['iCol', 4], ['iData', 4]]) {
    A[n] = new THREE.InstancedBufferAttribute(new Float32Array(max * k), k).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute(n, A[n]);
  }
  geo.instanceCount = 0;
  const mat = new THREE.ShaderMaterial({
    vertexShader: SPRITE_VERT, fragmentShader: SPRITE_FRAG, uniforms: { map: { value: tex }, ...fogU },
    defines: additive ? { ADDITIVE: 1 } : {}, transparent: true, depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = additive ? 3 : 2;
  let n = 0, over = 0;
  const kill = (i) => { n--; if (i !== n) for (const f of FIELDS) P[f][i] = P[f][n]; };
  return {
    mesh, get count() { return n; },
    spawn(p) {
      const i = n < max ? n++ : (over++ % max);
      const c = p.color || [1, 1, 1], c1 = p.color1 || c, sz = p.size === undefined ? 1 : p.size;
      P.px[i] = p.x; P.py[i] = p.y; P.pz[i] = p.z; P.vx[i] = p.vx || 0; P.vy[i] = p.vy || 0; P.vz[i] = p.vz || 0;
      P.age[i] = 0; P.life[i] = p.life || 1; P.s0[i] = sz.length ? sz[0] : sz; P.s1[i] = sz.length ? sz[1] : sz;
      P.rot[i] = p.rot ?? Math.random() * 6.28; P.spin[i] = p.spin || 0;
      P.r0[i] = c[0]; P.g0[i] = c[1]; P.b0[i] = c[2]; P.r1[i] = c1[0]; P.g1[i] = c1[1]; P.b1[i] = c1[2];
      P.a[i] = p.alpha ?? 1; P.drag[i] = p.drag || 0; P.grav[i] = p.grav || 0; P.frame[i] = p.frame || 0;
      P.mode[i] = p.flat ? 2 : p.stretch ? 1 : 0; P.str[i] = p.stretch || 0; P.bounce[i] = p.bounce ? 1 : 0; P.del[i] = p.delay || 0; P.fin[i] = p.fadeIn || 0.06;
    },
    update(dt, ground) {
      const pos = A.iPos.array, vel = A.iVel.array, col = A.iCol.array, dat = A.iData.array;
      for (let i = 0; i < n; i++) {
        if (P.del[i] > 0) { P.del[i] -= dt; } else P.age[i] += dt;
        const t = P.age[i] / P.life[i];
        if (t >= 1) { kill(i); i--; continue; }
        if (P.del[i] <= 0) {
          const k = Math.max(0, 1 - P.drag[i] * dt);
          P.vx[i] *= k; P.vy[i] = P.vy[i] * k - P.grav[i] * dt; P.vz[i] *= k;
          P.px[i] += P.vx[i] * dt; P.py[i] += P.vy[i] * dt; P.pz[i] += P.vz[i] * dt;
          if (P.bounce[i] && P.py[i] < ground && P.vy[i] < 0) { P.py[i] = ground; P.vy[i] *= -0.35; P.vx[i] *= 0.6; P.vz[i] *= 0.6; }
          P.rot[i] += P.spin[i] * dt;
        }
        const e = 1 - (1 - t) * (1 - t), fade = P.del[i] > 0 ? 0 : Math.min(1, t / P.fin[i]) * (1 - t) ** 1.3;
        const j3 = i * 3, j4 = i * 4;
        pos[j3] = P.px[i]; pos[j3 + 1] = P.py[i]; pos[j3 + 2] = P.pz[i];
        vel[j3] = P.vx[i]; vel[j3 + 1] = P.vy[i]; vel[j3 + 2] = P.vz[i];
        col[j4] = P.r0[i] + (P.r1[i] - P.r0[i]) * t; col[j4 + 1] = P.g0[i] + (P.g1[i] - P.g0[i]) * t; col[j4 + 2] = P.b0[i] + (P.b1[i] - P.b0[i]) * t; col[j4 + 3] = P.a[i] * fade;
        dat[j4] = P.s0[i] + (P.s1[i] - P.s0[i]) * e; dat[j4 + 1] = P.mode[i] === 1 ? P.str[i] : P.rot[i]; dat[j4 + 2] = P.frame[i]; dat[j4 + 3] = P.mode[i];
      }
      geo.instanceCount = n;
      for (const a of Object.values(A)) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
    },
    dispose() { geo.dispose(); mat.dispose(); },
  };
}

const TRAIL_VERT = `attribute vec4 aCol; attribute float aSide; varying vec4 vCol; varying float vSide;
void main() { vCol = aCol; vSide = aSide; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const TRAIL_FRAG = `varying vec4 vCol; varying float vSide;
void main() { gl_FragColor = vec4(vCol.rgb * vCol.a * (1.0 - vSide * vSide), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createFx3D(s, { maxAdd = 1200, maxAlpha = 600, maxDebris = 100, trails = 8, trailLen = 32, lights = 2, ground = 0 } = {}) {
  const { scene, camera } = s;
  const tex = new THREE.CanvasTexture(atlas());
  tex.colorSpace = THREE.NoColorSpace;
  const fogU = { uFogNear: { value: 1e6 }, uFogFar: { value: 2e6 }, uFogColor: { value: new THREE.Color() } };
  const add = spriteSystem(maxAdd, true, tex, fogU), alpha = spriteSystem(maxAlpha, false, tex, fogU);
  scene.add(add.mesh, alpha.mesh);

  // Debris: low-poly chunks, lit, tumbling, bouncing.
  const dGeo = new THREE.DodecahedronGeometry(0.5, 0);
  const dMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.1, flatShading: true });
  const debris = new THREE.InstancedMesh(dGeo, dMat, maxDebris);
  debris.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  debris.frustumCulled = false; debris.count = 0;
  debris.setColorAt(0, new THREE.Color());
  scene.add(debris);
  const D = Array.from({ length: maxDebris }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), age: 0, life: 0, size: 0 }));
  let dn = 0, dOver = 0;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), tmpC = new THREE.Color();

  // Ribbon trails: one shared buffer, `trails` ribbons of `trailLen` points.
  const TV = trails * trailLen * 2, tPos = new Float32Array(TV * 3), tCol = new Float32Array(TV * 4), tSide = new Float32Array(TV), tIdx = [];
  for (let t = 0; t < trails; t++) for (let i = 0; i < trailLen - 1; i++) { const b = (t * trailLen + i) * 2; tIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
  for (let v = 0; v < TV; v++) tSide[v] = v % 2 ? 1 : -1;
  const tGeo = new THREE.BufferGeometry();
  tGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3).setUsage(THREE.DynamicDrawUsage));
  tGeo.setAttribute('aCol', new THREE.BufferAttribute(tCol, 4).setUsage(THREE.DynamicDrawUsage));
  tGeo.setAttribute('aSide', new THREE.BufferAttribute(tSide, 1));
  tGeo.setIndex(tIdx);
  const tMat = new THREE.ShaderMaterial({ vertexShader: TRAIL_VERT, fragmentShader: TRAIL_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const tMesh = new THREE.Mesh(tGeo, tMat);
  tMesh.frustumCulled = false; tMesh.renderOrder = 4;
  scene.add(tMesh);
  const T = Array.from({ length: trails }, () => ({ used: false, pts: [], width: 0.3, col: [1, 1, 1], life: 0.4, minD: 0.25 }));

  // Pooled point lights (always present at intensity 0 so materials never recompile).
  const L = Array.from({ length: lights }, () => { const l = new THREE.PointLight(0xffffff, 0, 40, 2); scene.add(l); return { l, t: 0, dur: 1, k: 0 }; });
  let lOver = 0;

  let time = 0;
  const camPos = new THREE.Vector3(), fwd = new THREE.Vector3(), tmp = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  const spawn = (kind, p) => (kind === 'add' ? add : alpha).spawn(p);
  const at = (pos, o) => ({ x: pos.x, y: pos.y, z: pos.z, ...o });

  function flashLight(pos, color = 0xffaa55, intensity = 60, dur = 0.3) {
    if (!L.length) return;
    const e = L[lOver++ % L.length];
    e.l.position.set(pos.x, pos.y, pos.z); e.l.color.set(color); e.k = intensity; e.t = 0; e.dur = dur;
  }

  function chunk(pos, v, size, color, life) {
    const d = D[dn < maxDebris ? dn++ : (dOver++ % maxDebris)];
    d.p.set(pos.x, pos.y, pos.z); d.v.copy(v); d.r.set(Math.random() * 6, Math.random() * 6, 0); d.w.set(rand(-9, 9), rand(-9, 9), rand(-9, 9));
    d.age = 0; d.life = life; d.size = size; d.color = color;
  }

  const fx = {
    spawn, flashLight,
    get counts() { return { add: add.count, alpha: alpha.count, debris: dn }; },
    explosion(pos, scale = 1) {
      const S = scale;
      spawn('add', at(pos, { size: [3 * S, 7 * S], life: 0.12, color: [6, 4.6, 3], frame: 6, fadeIn: 0.01 }));
      spawn('add', at(pos, { size: [3 * S, 5 * S], life: 0.25, color: [3, 1.6, 0.6], frame: 1, fadeIn: 0.01 }));
      for (let i = 0; i < 16; i++) {
        tmp.set(rand(-1, 1), rand(-0.2, 1), rand(-1, 1)).normalize().multiplyScalar(rand(2, 6) * S);
        spawn('add', at(pos, { x: pos.x + tmp.x * 0.15, y: pos.y + tmp.y * 0.15, z: pos.z + tmp.z * 0.15, vx: tmp.x, vy: tmp.y + 2 * S, vz: tmp.z,
          size: [rand(1.6, 2.6) * S, rand(3.5, 5) * S], life: rand(0.5, 0.9), color: [3.2, 1.3, 0.35], color1: [0.5, 0.08, 0.01], frame: 2, drag: 2.6, grav: -2 * S, spin: rand(-2, 2), fadeIn: 0.02 }));
      }
      for (let i = 0; i < 18; i++) {
        const h = rand(0, 1);
        spawn('alpha', at(pos, { x: pos.x + rand(-1, 1) * S, y: pos.y + rand(0, 1) * S, z: pos.z + rand(-1, 1) * S, vx: rand(-1.5, 1.5) * S, vy: rand(1.5, 5) * S * (0.6 + h), vz: rand(-1.5, 1.5) * S,
          size: [rand(1.8, 2.6) * S, rand(6, 9) * S], life: rand(2.4, 3.8), color: [0.06, 0.05, 0.045], color1: [0.3, 0.28, 0.27], alpha: 0.95, frame: 0, drag: 1.1, grav: -0.6 * S, spin: rand(-0.6, 0.6), delay: rand(0.02, 0.2), fadeIn: 0.08 }));
      }
      for (let i = 0; i < 34; i++) {
        tmp.set(rand(-1, 1), rand(0.1, 1.2), rand(-1, 1)).normalize().multiplyScalar(rand(9, 26) * Math.sqrt(S));
        spawn('add', at(pos, { vx: tmp.x, vy: tmp.y, vz: tmp.z, size: 0.13 * S, life: rand(0.5, 1.3), color: [10, 5, 1.6], color1: [3, 0.5, 0.05], frame: 7, stretch: 0.045, drag: 1.2, grav: 14, bounce: true, fadeIn: 0.01 }));
      }
      for (let i = 0; i < 9; i++) {
        tmp.set(rand(-1, 1), rand(0.6, 1.6), rand(-1, 1)).multiplyScalar(rand(5, 13) * Math.sqrt(S));
        chunk(pos, tmp, rand(0.15, 0.45) * S, i % 3 ? 0x2a2622 : 0x5a4a3a, rand(2, 3.2));
      }
      const gy = Math.min(pos.y, ground + 0.02);
      if (pos.y - ground < 6 * S) {
        spawn('add', at(pos, { y: gy, size: [1 * S, 16 * S], life: 0.55, color: [2.2, 1.6, 1.1], frame: 3, flat: true, fadeIn: 0.01 }));
        for (let i = 0; i < 10; i++) {
          const an = (i / 10) * 6.283 + rand(-0.2, 0.2);
          spawn('alpha', at(pos, { y: gy + 0.4 * S, vx: Math.cos(an) * 9 * S, vz: Math.sin(an) * 9 * S, vy: 0.4, size: [1.2 * S, 4 * S], life: rand(1.2, 1.8), color: [0.36, 0.32, 0.27], alpha: 0.5, drag: 2.6, frame: 0, spin: rand(-1, 1) }));
        }
      }
      flashLight(pos, 0xff9a4a, 140 * S * S, 0.45);
      const dist = camPos.distanceTo(tmp.set(pos.x, pos.y, pos.z));
      if (s.camfx) s.camfx.shake(Math.min(0.9, (S * 14) / (dist + 6)));
      if (s.post) s.post.flash(0xffd2a0, Math.min(0.35, (S * 5) / (dist + 8)));
    },
    muzzle(pos, dir, scale = 1) {
      const S = scale;
      spawn('add', at(pos, { size: 0.7 * S, life: 0.05, color: [8, 6, 3.5], frame: 6, fadeIn: 0.01 }));
      spawn('add', at(pos, { x: pos.x + dir.x * 0.25 * S, y: pos.y + dir.y * 0.25 * S, z: pos.z + dir.z * 0.25 * S, vx: dir.x * 30, vy: dir.y * 30, vz: dir.z * 30, size: 0.28 * S, life: 0.05, color: [7, 4, 1.6], frame: 2, stretch: 0.025, fadeIn: 0.01 }));
      for (let i = 0; i < 3; i++) {
        tmp.set(dir.x + rand(-0.25, 0.25), dir.y + rand(-0.25, 0.25), dir.z + rand(-0.25, 0.25)).normalize().multiplyScalar(rand(14, 26));
        spawn('add', at(pos, { vx: tmp.x, vy: tmp.y, vz: tmp.z, size: 0.04 * S, life: rand(0.08, 0.16), color: [8, 4.5, 1.5], frame: 7, stretch: 0.03, fadeIn: 0.01 }));
      }
      spawn('alpha', at(pos, { vx: dir.x * 2, vy: dir.y * 2 + 0.5, vz: dir.z * 2, size: [0.25 * S, 1.2 * S], life: 0.7, color: [0.55, 0.53, 0.5], alpha: 0.22, drag: 2, frame: 0, spin: rand(-1, 1) }));
      flashLight(pos, 0xffb060, 12 * S, 0.06);
    },
    hitSpark(pos, normal, color = 0xffb060) {
      tmpC.set(color);
      const c = [tmpC.r * 6, tmpC.g * 6, tmpC.b * 6];
      spawn('add', at(pos, { size: 0.9, life: 0.08, color: c, frame: 6, fadeIn: 0.01 }));
      for (let i = 0; i < 10; i++) {
        tmp.set(normal.x + rand(-0.8, 0.8), normal.y + rand(-0.8, 0.8), normal.z + rand(-0.8, 0.8)).normalize().multiplyScalar(rand(5, 14));
        spawn('add', at(pos, { vx: tmp.x, vy: tmp.y, vz: tmp.z, size: 0.05, life: rand(0.2, 0.5), color: c, color1: [c[0] * 0.4, c[1] * 0.15, c[2] * 0.05], frame: 7, stretch: 0.035, grav: 12, drag: 1.5, bounce: true, fadeIn: 0.01 }));
      }
      spawn('alpha', at(pos, { vx: normal.x, vy: normal.y + 0.4, vz: normal.z, size: [0.3, 1.1], life: 0.6, color: [0.5, 0.48, 0.45], alpha: 0.3, drag: 2, frame: 0 }));
    },
    dust(pos, scale = 1) {
      for (let i = 0; i < 6; i++) spawn('alpha', at(pos, { y: pos.y + 0.2 * scale, vx: rand(-2.5, 2.5) * scale, vy: rand(0.3, 1.2) * scale, vz: rand(-2.5, 2.5) * scale, size: [0.6 * scale, 2.4 * scale], life: rand(0.9, 1.4), color: [0.46, 0.41, 0.34], alpha: 0.35, drag: 2.2, frame: 0, spin: rand(-1, 1) }));
    },
    smokeTrail(pos, scale = 1) {
      spawn('alpha', at(pos, { vx: rand(-0.3, 0.3), vy: rand(0.6, 1.2), vz: rand(-0.3, 0.3), size: [0.4 * scale, 1.9 * scale], life: rand(1.1, 1.6), color: [0.12, 0.115, 0.11], color1: [0.38, 0.37, 0.36], alpha: 0.55, drag: 0.8, frame: 0, spin: rand(-1, 1) }));
    },
    confetti(pos, count = 60) {
      const cols = [[1, 0.25, 0.3], [1, 0.8, 0.15], [0.25, 0.8, 1], [0.4, 1, 0.45], [0.9, 0.4, 1]];
      for (let i = 0; i < count; i++) {
        tmp.set(rand(-1, 1), rand(1.2, 2.2), rand(-1, 1)).normalize().multiplyScalar(rand(7, 14));
        spawn('alpha', at(pos, { vx: tmp.x, vy: tmp.y, vz: tmp.z, size: 0.2, life: rand(2.2, 3.4), color: cols[i % cols.length], alpha: 1, frame: 5, drag: 2.2, grav: 5, spin: rand(-12, 12), fadeIn: 0.01 }));
      }
    },
    speedLines(amount = 1) {
      if (amount <= 0) return;
      camera.getWorldDirection(fwd);
      a.set(0, 1, 0).cross(fwd).normalize(); b.copy(fwd).cross(a);
      const n = Math.random() < amount * 3 % 1 ? Math.ceil(amount * 3) : Math.floor(amount * 3);
      for (let i = 0; i < n; i++) {
        const an = rand(0, 6.283), r = rand(2.5, 7), d = rand(12, 26);
        tmp.copy(camPos).addScaledVector(fwd, d).addScaledVector(a, Math.cos(an) * r).addScaledVector(b, Math.sin(an) * r * 0.7);
        spawn('add', { x: tmp.x, y: tmp.y, z: tmp.z, vx: -fwd.x * 70, vy: -fwd.y * 70, vz: -fwd.z * 70, size: 0.03, life: 0.3, color: [1.6, 1.7, 1.9], alpha: 0.45 * amount, frame: 7, stretch: 0.05, fadeIn: 0.2 });
      }
    },
    trail({ width = 0.3, color = 0xffffff, glow = 2, life = 0.4, minDist = 0.25 } = {}) {
      const tr = T.find((t) => !t.used) || T[0];
      tmpC.set(color);
      Object.assign(tr, { used: true, pts: [], width, life, minD: minDist, col: [tmpC.r * glow, tmpC.g * glow, tmpC.b * glow] });
      return {
        push(p) {
          const pts = tr.pts, h = pts[0];
          if (h && pts.length > 1 && Math.hypot(p.x - pts[1].x, p.y - pts[1].y, p.z - pts[1].z) < tr.minD) { h.x = p.x; h.y = p.y; h.z = p.z; h.t = time; }
          else { pts.unshift({ x: p.x, y: p.y, z: p.z, t: time }); if (pts.length > trailLen) pts.pop(); }
        },
        clear() { tr.pts.length = 0; },
        release() { tr.used = false; tr.pts.length = 0; },
      };
    },
    update(dt) {
      time += dt;
      camera.getWorldPosition(camPos);
      const fog = scene.fog;
      if (fog && fog.isFog) { fogU.uFogNear.value = fog.near; fogU.uFogFar.value = fog.far; fogU.uFogColor.value.copy(fog.color); }
      else { fogU.uFogNear.value = 1e6; fogU.uFogFar.value = 2e6; }
      add.update(dt, ground); alpha.update(dt, ground);
      for (let i = 0; i < dn; i++) {
        const d = D[i];
        d.age += dt;
        if (d.age >= d.life) { dn--; const t = D[i]; D[i] = D[dn]; D[dn] = t; i--; continue; }
        d.v.y -= 22 * dt; d.p.addScaledVector(d.v, dt);
        if (d.p.y < ground + d.size * 0.4) { d.p.y = ground + d.size * 0.4; d.v.y *= -0.3; d.v.x *= 0.55; d.v.z *= 0.55; d.w.multiplyScalar(0.6); }
        d.r.x += d.w.x * dt; d.r.y += d.w.y * dt; d.r.z += d.w.z * dt;
        const k = d.size * Math.min(1, (d.life - d.age) * 3);
        m4.compose(d.p, q.setFromEuler(d.r), sc.set(k, k * 0.8, k * 1.1));
        debris.setMatrixAt(i, m4); debris.setColorAt(i, tmpC.set(d.color));
      }
      debris.count = dn;
      debris.instanceMatrix.needsUpdate = true; if (debris.instanceColor) debris.instanceColor.needsUpdate = true;
      for (const e of L) { e.t += dt; e.l.intensity = e.t < e.dur ? e.k * (1 - e.t / e.dur) ** 2 : 0; }
      // Rebuild ribbons facing the camera.
      for (let ti = 0; ti < trails; ti++) {
        const tr = T[ti], pts = tr.pts;
        while (pts.length && time - pts[pts.length - 1].t > tr.life) pts.pop();
        for (let i = 0; i < trailLen; i++) {
          const v = (ti * trailLen + i) * 2, p = pts[Math.min(i, pts.length - 1)];
          if (!p || pts.length < 2) { tCol[v * 4 + 3] = tCol[v * 4 + 7] = 0; continue; }
          const p0 = pts[Math.min(pts.length - 1, Math.max(0, i - 1))], p1 = pts[Math.min(pts.length - 1, i + 1)];
          a.set(p0.x - p1.x, p0.y - p1.y, p0.z - p1.z); b.set(camPos.x - p.x, camPos.y - p.y, camPos.z - p.z);
          a.cross(b); const L2 = a.length() || 1;
          const f = i < pts.length ? Math.max(0, 1 - (time - p.t) / tr.life) : 0, w = tr.width * (0.35 + 0.65 * f) / L2;
          tPos.set([p.x + a.x * w, p.y + a.y * w, p.z + a.z * w, p.x - a.x * w, p.y - a.y * w, p.z - a.z * w], v * 3);
          const c = tr.col; tCol.set([c[0], c[1], c[2], f, c[0], c[1], c[2], f], v * 4);
        }
      }
      tGeo.attributes.position.needsUpdate = true; tGeo.attributes.aCol.needsUpdate = true;
    },
    dispose() {
      add.dispose(); alpha.dispose(); dGeo.dispose(); dMat.dispose(); debris.dispose(); tGeo.dispose(); tMat.dispose(); tex.dispose();
      [add.mesh, alpha.mesh, debris, tMesh, ...L.map((e) => e.l)].forEach((o) => scene.remove(o));
    },
  };
  s.track(fx);
  return fx;
}
