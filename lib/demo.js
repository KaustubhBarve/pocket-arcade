// Dev-only showroom for the shared render stack. Not precached (tools/served-files.js skips lib/demo.*).
import { createScene, THREE } from './scene3d.js';
import { sunShadows, shade, skyShader, envFromSky, pbrTex, stdMat, waterMat } from './look.js';
import { createFx3D } from './fx3d.js';
import { createCamFx } from './camfx.js';
import { startLoop } from './loop.js';

const Q = new URLSearchParams(location.search);
const usePost = Q.get('post') !== '0';
const s = createScene(document.getElementById('view'), {
  fov: 50, far: 900, fog: [35, 340],
  post: usePost && { quality: Q.get('q') || 'high', adaptive: Q.get('adapt') !== '0', bloom: { strength: 0.7, threshold: 1.0, radius: 0.8 }, grade: { saturation: 1.15, contrast: 1.1, warmth: 0.2 }, vignette: 0.45, exposure: 1.0 },
});
const { scene, camera } = s;
const sky = skyShader(s, { time: +(Q.get('t') ?? 18.1), clouds: 0.55, haze: 1.1 });
const env = envFromSky(s, { intensity: 1 });
s.hemi.intensity *= 0.35; // the environment map now carries most of the ambient light
const follow = sunShadows(s, { extent: 26, far: 220, hq: true });
const fx = createFx3D(s, { ground: 0 });
const cam = createCamFx(s);
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const add = (geo, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; scene.add(m); return shade(m); };

// Ground, road, markings, kerb and pavement.
const grass = add(new THREE.PlaneGeometry(600, 600), stdMat(s, 0xffffff, { tex: pbrTex(s, 'grass', { repeat: [120, 120] }), rough: 1 }), 0, 0, 0);
grass.rotation.x = -Math.PI / 2;
const road = add(new THREE.PlaneGeometry(400, 10), stdMat(s, 0xffffff, { tex: pbrTex(s, 'asphalt', { repeat: [50, 1.25] }), rough: 1 }), 0, 0.02, 0);
road.rotation.x = -Math.PI / 2;
const lineMat = stdMat(s, 0xe9e6dc, { rough: 0.55 });
const dash = new THREE.InstancedMesh(new THREE.PlaneGeometry(3, 0.16), lineMat, 60);
const m4 = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
for (let i = 0; i < 60; i++) { m4.setPosition(-180 + i * 6, 0.03, 0); dash.setMatrixAt(i, m4); }
dash.receiveShadow = true; scene.add(dash);
for (const z of [-4.7, 4.7]) add(new THREE.PlaneGeometry(400, 0.14), lineMat, 0, 0.03, z).rotation.x = -Math.PI / 2;
const concrete = pbrTex(s, 'concrete', { repeat: [100, 1] });
add(box(400, 0.18, 4), stdMat(s, 0xffffff, { tex: concrete, rough: 1 }), 0, 0.09, -7);
add(box(400, 0.18, 0.3), stdMat(s, 0xbdbab3, { rough: 0.8 }), 0, 0.09, -5.15);

// Buildings: lit facades and a brick block, with a glowing sign.
const facades = [[-26, 9, 28, 0xb9b1a6, 2], [-6, 9, 40, 0x7f8a96, 7], [16, 10, 22, 0xc7b8a0, 3]];
for (const [x, w, h, col, seed] of facades) {
  const t = pbrTex(s, 'facade', { seed, color: col, lit: 0.4, repeat: [w / 6, h / 6] });
  add(box(w * 2, h, 12), stdMat(s, 0xffffff, { tex: t, rough: 1, glow: 3 }), x, h / 2, -16);
}
const brick = pbrTex(s, 'brick', { repeat: [6, 3] });
add(box(14, 9, 10), stdMat(s, 0xffffff, { tex: brick, rough: 1 }), 34, 4.5, -15);
add(box(7, 1.1, 0.25), stdMat(s, 0xff2d7a, { preset: 'glow', glow: 6 }), -6, 6, -9.9);
add(box(5, 0.8, 0.25), stdMat(s, 0x35e0ff, { preset: 'glow', glow: 6 }), 16, 4.5, -9.9);

// Street lamps (chrome poles, glowing heads).
const chrome = stdMat(s, 0xdde3ea, { preset: 'chrome' });
for (let x = -36; x <= 40; x += 19) {
  add(new THREE.CylinderGeometry(0.08, 0.11, 6, 12), chrome, x, 3, -5.8);
  add(box(1.4, 0.1, 0.12), chrome, x + 0.6, 6, -5.8);
  add(box(0.7, 0.12, 0.35), stdMat(s, 0xffe2b0, { preset: 'glow', glow: 8 }), x + 1.1, 5.92, -5.8);
}

// Props: crates, a container, barriers, rocks on a sandy bank, and water.
const wood = pbrTex(s, 'wood');
for (const [x, z, sz, ry] of [[7, -8, 1.2, 0.2], [8.4, -8.3, 1, -0.3], [7.6, -8.1, 0.9, 0.7]]) add(box(sz, sz, sz), stdMat(s, 0xffffff, { tex: wood, rough: 1 }), x, sz / 2 + 0.18 + (sz < 1 ? 1.2 : 0), z, ry);
add(box(12, 2.6, 2.5), stdMat(s, 0x3f7fb5, { tex: pbrTex(s, 'metalPanel', { repeat: [4, 1] }), metal: 0.6, rough: 1 }), -14, 1.48, -8.2);
const barrierMat = stdMat(s, 0xffffff, { tex: pbrTex(s, 'concrete', { repeat: [1, 0.5], seed: 4 }), rough: 1 });
for (let x = -30; x < 30; x += 4.2) add(box(3.6, 0.9, 0.5), barrierMat, x, 0.45, 5.6);
const sand = add(new THREE.PlaneGeometry(400, 9), stdMat(s, 0xffffff, { tex: pbrTex(s, 'sand', { repeat: [80, 2] }), rough: 1 }), 0, 0.01, 10.3);
sand.rotation.x = -Math.PI / 2; // water starts where the sand ends (z 14.8)
const rockMat = stdMat(s, 0xffffff, { tex: pbrTex(s, 'rock', { repeat: [1.5, 1.5] }), rough: 1 });
for (const [x, z, r] of [[-9, 11, 1.4], [-6.5, 12.5, 0.9], [11, 11.5, 1.8], [14, 13, 1], [24, 12, 1.3]]) {
  const g = new THREE.DodecahedronGeometry(r, 1); const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) * 0.6 + Math.sin(p.getX(i) * 3 + p.getZ(i) * 2) * 0.12 * r);
  g.computeVertexNormals(); add(g, rockMat, x, r * 0.3, z);
}
const water = new THREE.Mesh(new THREE.PlaneGeometry(400, 300), waterMat(s, { repeat: [40, 30] }));
water.rotation.x = -Math.PI / 2; water.position.set(0, 0.03, 164.8); scene.add(water);

// Car: smooth superellipsoid body + bubble cabin (curved panels make reflections flow), clearcoat paint, chrome, glowing lights.
const car = new THREE.Group(); scene.add(car);
// Rounded box with continuous normals: a sphere pushed toward a box (e < 1 = squarer), then shaped per vertex.
function blobGeo(hx, hy, hz, e, shape) {
  const g = new THREE.SphereGeometry(1, 64, 32), p = g.attributes.position, v = new THREE.Vector3();
  const f = (x) => Math.sign(x) * Math.abs(x) ** e;
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); v.set(f(v.x) * hx, f(v.y) * hy, f(v.z) * hz); shape(v); p.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals();
  return g;
}
const bodyGeo = blobGeo(2.35, 0.33, 0.98, 0.32, (v) => {
  const t = v.x / 2.35, top = v.y > 0 ? v.y / 0.33 : 0;
  v.y += 0.6 - top * 0.13 * Math.max(0, t) + top * 0.04 * Math.max(0, -t); // wedge: low nose, higher tail
  v.z *= 1 - 0.1 * top * top - 0.07 * t * t;                                // tumblehome + tapered ends
});
const paint = stdMat(s, 0xa50d16, { preset: 'carPaint', metal: 0.35, rough: 0.42, tex: { normalMap: pbrTex(s, 'carPaint').normalMap }, normalScale: 0.15 });
car.add(shade(new THREE.Mesh(bodyGeo, paint)));
const cabGeo = blobGeo(1.05, 0.3, 0.74, 0.45, (v) => {
  const h = (v.y + 0.3) / 0.6;
  v.x -= h * h * 0.5 + 0.3; // raked windscreen, cabin set back
  v.z *= 1 - 0.18 * h;
  v.y += 1.02;
});
car.add(shade(new THREE.Mesh(cabGeo, stdMat(s, 0x0a1118, { preset: 'glass' }))));
const tyre = new THREE.LatheGeometry([[0.24, -0.16], [0.36, -0.16], [0.41, -0.11], [0.43, 0], [0.41, 0.11], [0.36, 0.16], [0.24, 0.16]].map(([x, y]) => new THREE.Vector2(x, y)), 24);
tyre.rotateX(Math.PI / 2);
const rim = new THREE.CylinderGeometry(0.28, 0.28, 0.27, 20); rim.rotateX(Math.PI / 2);
const spoke = box(0.07, 0.5, 0.04);
for (const [x, z] of [[1.42, 0.9], [-1.42, 0.9], [1.42, -0.9], [-1.42, -0.9]]) {
  const w = new THREE.Group(); w.position.set(x, 0.43, z); car.add(w);
  w.add(shade(new THREE.Mesh(tyre, stdMat(s, 0x151515, { preset: 'rubber' }))));
  w.add(new THREE.Mesh(rim, stdMat(s, 0x2a2d31, { metal: 1, rough: 0.35 })));
  for (let k = 0; k < 5; k++) { const sp = new THREE.Mesh(spoke, chrome); sp.rotation.z = (k / 5) * Math.PI * 2; sp.position.z = Math.sign(z) * 0.13; w.add(sp); }
}
for (const z of [-0.62, 0.62]) {
  const hl = new THREE.Mesh(box(0.08, 0.12, 0.42), stdMat(s, 0xfff4e0, { preset: 'glow', glow: 10 })); hl.position.set(2.28, 0.6, z); car.add(hl);
}
const tl = new THREE.Mesh(box(0.06, 0.09, 1.5), stdMat(s, 0xff1020, { preset: 'glow', glow: 7 })); tl.position.set(-2.32, 0.7, 0); car.add(tl);
const blob = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 2.3), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.35, depthWrite: false }));
blob.rotation.x = -Math.PI / 2; blob.position.y = 0.035; car.add(blob);
car.position.set(0, 0, 1.8);

// A drone circling overhead with a contrail ribbon.
const drone = add(new THREE.SphereGeometry(0.25, 16, 8), stdMat(s, 0x35e0ff, { preset: 'glow', glow: 5 }), 0, 6, 0);
const contrail = fx.trail({ width: 0.12, color: 0x7fe8ff, glow: 2.5, life: 1.2 });

// Loop: orbit camera, explosion every 2 s, sparks, stats.
const camAngle = Q.has('cam') ? +Q.get('cam') : null;
let t = 0, boomT = 1.2, sparkT = 0;
const statsEl = document.getElementById('stats'), showStats = Q.get('stats') !== '0';
let frames = 0, cpuMs = 0;
const ft = [];
window.__demo = { s, fx, env, sky, get fps() { return 1000 / (ft.reduce((a, b) => a + b, 0) / Math.max(1, ft.length)); }, get cpuMs() { return cpuMs; }, frameTimes: ft, boom: (scale = 1) => fx.explosion(new THREE.Vector3(3.5, 0.3, -6.6), scale) };
let last = performance.now();
startLoop({
  update(dt) {
    cam.update(dt);
    dt *= cam.timeScale;
    t += dt;
    const a = camAngle ?? 0.6 + t * 0.12;
    camera.position.set(Math.cos(a) * 7.8, 1.5, 1.8 + Math.sin(a) * 7.8);
    camera.lookAt(0.4, 1.6, 0.2);
    follow(0, 0, 0);
    drone.position.set(Math.cos(t * 0.9) * 12, 7 + Math.sin(t * 1.7), Math.sin(t * 0.9) * 12 - 4);
    contrail.push(drone.position);
    boomT -= dt;
    if (boomT <= 0 && !Q.has('noboom')) { boomT = 2; window.__demo.boom(1); }
    sparkT -= dt;
    if (sparkT <= 0) { sparkT = 0.35; fx.hitSpark({ x: -14 + Math.random() * 8, y: 1 + Math.random(), z: -6.9 }, { x: 0, y: 0.3, z: 1 }); }
    const speed = +(Q.get('speed') || 0); // ?speed=0.8 previews speed blur + speed lines
    if (speed && s.post) { s.post.setSpeed(speed); fx.speedLines(speed); }
    fx.update(dt);
  },
  render() {
    const t0 = performance.now();
    s.render();
    cpuMs = performance.now() - t0;
    const now = performance.now(); ft.push(now - last); if (ft.length > 300) ft.shift(); last = now;
    frames++;
    if (showStats && frames % 20 === 0) {
      const info = s.renderer.info.render;
      statsEl.textContent = `${s.quality} | calls ${info.calls} | tris ${(info.triangles / 1000).toFixed(0)}k | cpu ${cpuMs.toFixed(1)} ms | fx ${JSON.stringify(fx.counts)}`;
    }
  },
});
