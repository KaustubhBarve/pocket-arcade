// Three.js scene helper: pixel ratio capped at 2 (R4.3), resize, and dispose-all (R6.5).
// Opt-in polished rendering: createScene(container, { ..., post: { bloom, grade, vignette, ... } }) adds s.post
// (see post.js) and then s.render() draws through HDR bloom + ACES grading with adaptive quality (s.quality).
// Without `post`, s.render() is exactly s.renderer.render(s.scene, s.camera), so existing games look identical.
import * as THREE from './vendor/three.module.js';
import { createPost } from './post.js';
export { THREE };

export function createScene(container, { fov = 60, near = 0.1, far = 600, bg = 0x87b5e0, fog = [60, 400], post = null } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping; // cinematic highlight roll-off (look-and-controls V2)
  renderer.toneMappingExposure = 1.15;
  renderer.domElement.className = 'game-canvas';
  container.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(bg);
  if (fog) scene.fog = new THREE.Fog(bg, fog[0], fog[1]);
  const camera = new THREE.PerspectiveCamera(fov, 1, near, far);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x445544, 1.6);
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(40, 80, 30);
  scene.add(hemi, sun);
  function resize() {
    const r = container.getBoundingClientRect();
    const w = Math.max(1, r.width), h = Math.max(1, r.height);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (s && s.post) s.post.setSize();
  }
  let s = null;
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();
  const extra = new Set(); // geometries/materials not attached to the scene graph
  s = {
    THREE, renderer, scene, camera, hemi, sun, resize, post: null,
    track(x) { extra.add(x); return x; },
    // Draw one frame: camera effects (camfx.js) if attached, post stack if opted in, else a plain render.
    render() {
      if (s.camfx) s.camfx.apply();
      if (s.post) s.post.render(scene, camera); else renderer.render(scene, camera);
      if (s.camfx) s.camfx.restore();
    },
    get quality() { return s.post ? s.post.quality : 'high'; },
    // Before the first visible frame: compile every shader program for the target the frame really uses (post draws
    // into a linear HDR target, whose program variants differ from the canvas ones), upload every texture, then draw
    // one hidden frame for the shadow-depth programs and one through the post chain, yielding between steps.
    // extra: objects that only appear later (pickups, bosses, rings): added or shown for the warm-up, then restored.
    // The canvas and any hub panel are hidden over a horizon-coloured backdrop meanwhile (the shell's splash covers it). Without this the
    // first frame links every program synchronously (1-2 s freeze). Call it in mount, before the loop starts.
    async prewarm(extra = []) {
      const idle = s.idle;
      const cv = renderer.domElement, bg = container.style.background;
      cv.style.visibility = 'hidden';
      const hubs = [...container.querySelectorAll('[data-q=hub]')]; // the hub shows once mount has resolved (game ready)
      hubs.forEach((h) => { h.style.visibility = 'hidden'; });
      container.style.background = '#' + (scene.fog ? scene.fog.color.getHexString() : '87b5e0');
      const undo = extra.map((o) => { const u = [o, o.parent, o.visible]; if (!o.parent) scene.add(o); o.visible = true; return u; });
      const target = s.post ? s.post.target : null;
      const draw = () => { renderer.shadowMap.needsUpdate = true; renderer.setRenderTarget(target); renderer.render(scene, camera); renderer.setRenderTarget(null); };
      renderer.setRenderTarget(target);
      const done = renderer.compileAsync ? renderer.compileAsync(scene, camera) : renderer.compile(scene, camera);
      renderer.setRenderTarget(null);
      await done; await idle();
      // Upload textures a few at a time; getError() is a sync point, so each batch's upload cost lands in its own task.
      const texs = new Set(), add = (t) => { if (t && t.isTexture) texs.add(t); };
      scene.traverse((o) => [].concat(o.material || []).forEach((m) => {
        for (const k in m) add(m[k]);
        if (m.uniforms) for (const k in m.uniforms) add(m.uniforms[k].value);
      }));
      const list = [...texs], gl = renderer.getContext();
      for (let i = 0; i < list.length; i += 4) { list.slice(i, i + 4).forEach((t) => renderer.initTexture(t)); gl.getError(); await idle(); }
      // The first draw of each program is slow too (depth variants link synchronously inside the shadow pass, and the
      // GPU driver builds pipeline state on first use), so draw hidden frames a few materials at a time first.
      const byMat = new Map(), shown = [];
      scene.traverse((o) => { if (o.visible && o.material && o.geometry) { const m = [].concat(o.material)[0]; if (!byMat.has(m)) byMat.set(m, []); byMat.get(m).push(o); shown.push(o); o.visible = false; } });
      const mats = [...byMat.values()];
      for (let i = 0; i < mats.length; i += 3) {
        const batch = mats.slice(i, i + 3).flat();
        batch.forEach((o) => { o.visible = true; }); draw(); batch.forEach((o) => { o.visible = false; });
        await idle();
      }
      shown.forEach((o) => { o.visible = true; });
      draw(); // full hidden frame: geometry uploads and the complete shadow map
      await idle();
      s.render(); // post chain programs
      await idle();
      undo.forEach(([o, parent, vis]) => { if (!parent) scene.remove(o); o.visible = vis; });
      cv.style.visibility = ''; container.style.background = bg;
      hubs.forEach((h) => { h.style.visibility = ''; });
    },
    // Yield to the browser between heavy loading steps in mount (keeps every task short): await s.idle().
    idle: () => new Promise((r) => setTimeout(r, 0)),
    // Disposes every geometry/material/texture reachable from the scene, then the renderer.
    dispose() {
      ro.disconnect();
      if (s.post) s.post.dispose();
      scene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        const m = o.material;
        if (m) (Array.isArray(m) ? m : [m]).forEach((mm) => { if (mm.map) mm.map.dispose(); mm.dispose(); });
      });
      extra.forEach((x) => x.dispose && x.dispose());
      const memory = { ...renderer.info.memory };
      window.__paLastMemory = memory; // read by leak.spec
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
      return memory;
    },
  };
  if (post) s.post = createPost(s, post === true ? {} : post);
  return s;
}

// Instanced cube particles for hits, explosions and debris. One draw call.
export function createBurst3D(s, max = 200) {
  const { THREE, scene } = s;
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const mesh = new THREE.InstancedMesh(geo, mat, max);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const P = Array.from({ length: max }, () => ({ life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 0, max: 1, g: 20 }));
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  let next = 0;
  for (let i = 0; i < max; i++) { m4.makeScale(0, 0, 0); mesh.setMatrixAt(i, m4); mesh.setColorAt(i, col.set(0xffffff)); }
  return {
    mesh,
    emit(x, y, z, color, n = 10, speed = 8, size = 0.4, life = 0.8, g = 20) {
      for (let k = 0; k < n; k++) {
        const p = P[next]; const i = next; next = (next + 1) % max;
        const a = Math.random() * Math.PI * 2, b = Math.random() * Math.PI - Math.PI / 2;
        const sp = speed * (0.3 + Math.random() * 0.7);
        Object.assign(p, { life, max: life, x, y, z, vx: Math.cos(a) * Math.cos(b) * sp, vy: Math.abs(Math.sin(b)) * sp + speed * 0.3, vz: Math.sin(a) * Math.cos(b) * sp, s: size * (0.6 + Math.random() * 0.8), g });
        mesh.setColorAt(i, col.set(color));
      }
      mesh.instanceColor.needsUpdate = true;
    },
    update(dt) {
      for (let i = 0; i < max; i++) {
        const p = P[i];
        if (p.life <= 0) { if (p.s) { m4.makeScale(0, 0, 0); mesh.setMatrixAt(i, m4); p.s = 0; } continue; }
        p.life -= dt; p.vy -= p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.y < 0.1) { p.y = 0.1; p.vy *= -0.3; p.vx *= 0.7; p.vz *= 0.7; }
        const sc = p.life > 0 ? p.s * Math.min(1, (p.life / p.max) * 2) : 0;
        m4.makeScale(sc, sc, sc); m4.setPosition(p.x, p.y, p.z); mesh.setMatrixAt(i, m4);
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

// Projects a 3D point to CSS pixels in the container (for floating text / markers).
export function toScreen(s, v, out = { x: 0, y: 0, vis: false }) {
  const p = v.clone().project(s.camera);
  const r = s.renderer.domElement.getBoundingClientRect();
  out.x = (p.x * 0.5 + 0.5) * r.width; out.y = (-p.y * 0.5 + 0.5) * r.height; out.vis = p.z < 1 && p.z > -1;
  return out;
}

// Flat-colour material cache so each colour is created once.
export function matCache(s) {
  const cache = new Map();
  return (color, opts = {}) => {
    const key = color + JSON.stringify(opts);
    if (!cache.has(key)) { const m = new s.THREE.MeshLambertMaterial({ color, ...opts }); m.userData.shared = true; cache.set(key, m); }
    return cache.get(key);
  };
}

// Soft dark disc used as a fake shadow under vehicles and characters (design 6).
export function blobShadowGeo(s) {
  const g = new s.THREE.CircleGeometry(1, 16);
  g.rotateX(-Math.PI / 2);
  return g;
}
