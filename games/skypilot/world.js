// Sky Pilot island: splatted terrain, sea with shallow lagoon and shoreline foam, two airports (runway markings,
// taxiways, aprons, hangars, tower, terminal, edge lights, PAPI, windsocks, parked planes), a coastal town and a
// village, forests, sailboats, a lighthouse and soft billboard clouds you can fly through.
// Everything repeated is instanced or merged; the whole island is ~40 draw calls.
import { THREE } from '../../lib/scene3d.js';
import { pbrTex, stdMat, waterMat } from '../../lib/look.js';
import { mulberry32 } from '../../lib/rng.js';
import { merge } from './aircraft.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const M = (x, y, z, ry = 0, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), ry), V(sx, sy, sz));

// Smooth value noise (world units) for forests, town layout and macro colour.
function vnoise(seed) {
  const h = (x, y) => { let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 982451653); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  return (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = h(ix, iy), b = h(ix + 1, iy), c = h(ix, iy + 1), d = h(ix + 1, iy + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

// Runway surface: asphalt, edge lines, centre dashes, threshold bars, numbers, touchdown and aiming-point marks.
// Canvas top = the runway's local -z end (PlaneGeometry rotated flat puts v = 1 there).
function runwayTex(s, len, wid, numS, numN) {
  const W = 256, H = len > 700 ? 2048 : 1024, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), px = W / wid, py = H / len, r = mulberry32(len);
  g.fillStyle = '#44474c'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 9000; i++) { const v = r(); g.fillStyle = v > 0.5 ? `rgba(255,255,255,${(v - 0.5) * 0.09})` : `rgba(0,0,0,${v * 0.16})`; g.fillRect(r() * W, r() * H, 1 + r() * 3, 1 + r() * 6); }
  for (let i = 0; i < 18; i++) { g.fillStyle = `rgba(0,0,0,${0.04 + r() * 0.05})`; const y = r() * H; g.fillRect(0, y, W, 4 + r() * 40); } // resurfacing patches
  const tire = (y0, y1) => { const gr = g.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, 'rgba(15,15,18,0)'); gr.addColorStop(0.3, 'rgba(15,15,18,0.45)'); gr.addColorStop(1, 'rgba(15,15,18,0)'); g.fillStyle = gr; g.fillRect(W / 2 - 9 * px, y0, 18 * px, y1 - y0); };
  tire(70 * py, 520 * py); tire(H - 520 * py, H - 70 * py);
  g.fillStyle = '#eceae4';
  const rect = (cx, cy, w, h) => g.fillRect(W / 2 + (cx - w / 2) * px, cy * py - (h / 2) * py, w * px, h * py); // cx metres from centre, cy metres from top
  for (const sx of [-1, 1]) g.fillRect(W / 2 + sx * (wid / 2 - 1.2) * px - 0.45 * px, 0, 0.9 * px, H); // edge lines
  for (let y = 95; y < len - 95; y += 50) rect(0, y + 15, 0.9, 30); // centre dashes
  const keys = Math.floor(wid / 5) * 2;
  for (const top of [true, false]) {
    for (let k = 0; k < keys / 2; k++) for (const sx of [-1, 1]) rect(sx * (3.4 + k * 2.6), top ? 21 : len - 21, 1.7, 30); // piano keys
    const tz = (m) => (top ? m : len - m);
    for (const [m, n] of [[150, 3], [300, 0], [450, 2], [600, 2]]) {
      if (m > len / 2 - 40) continue;
      if (n === 0) for (const sx of [-1, 1]) rect(sx * 7.5, tz(m), 5, 45); // aiming point
      else for (const sx of [-1, 1]) for (let j = 0; j < n; j++) rect(sx * (4 + j * 2.4), tz(m), 1.6, 22);
    }
    // runway number, readable by a pilot landing toward the far end
    g.save(); g.translate(W / 2, (top ? 66 : len - 66) * py); g.rotate(top ? Math.PI : 0); g.scale(wid / 25, 1);
    g.font = `bold ${Math.round(18 * py)}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(top ? numN : numS, 0, 0); g.restore();
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(8, s.renderer.capabilities.getMaxAnisotropy());
  return s.track(t);
}

function taxiTex(s) {
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 256;
  const g = cv.getContext('2d'), r = mulberry32(9);
  g.fillStyle = '#4b4e53'; g.fillRect(0, 0, 64, 256);
  for (let i = 0; i < 1500; i++) { const v = r(); g.fillStyle = v > 0.5 ? `rgba(255,255,255,${(v - 0.5) * 0.1})` : `rgba(0,0,0,${v * 0.15})`; g.fillRect(r() * 64, r() * 256, 1 + r() * 2, 1 + r() * 3); }
  g.fillStyle = '#e8b520'; g.fillRect(30, 0, 4, 256); g.fillRect(2, 0, 2, 256); g.fillRect(60, 0, 2, 256);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return s.track(t);
}

// Soft cumulus puff (alpha only).
function puffTex(s) {
  const n = 128, cv = document.createElement('canvas'); cv.width = cv.height = n;
  const g = cv.getContext('2d'), r = mulberry32(4);
  const blob = (x, y, rad, a) => { const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(0.7, `rgba(255,255,255,${a * 0.9})`); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill(); };
  blob(64, 66, 50, 0.7);
  for (let k = 0; k < 22; k++) { const a = r() * 6.28, d = 10 + r() * 24; blob(64 + Math.cos(a) * d, 64 + Math.sin(a) * d * 0.75, 12 + r() * 16, 0.45 + r() * 0.35); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.NoColorSpace;
  return s.track(t);
}

const CLOUD_VERT = `attribute vec3 iPos; attribute vec4 iData;
uniform vec3 uSunDir, uSunCol, uShadow, uFogColor; uniform float uFogNear, uFogFar;
varying vec2 vUv; varying vec3 vCol; varying float vA; varying float vWY;
void main() {
  vec4 mv = viewMatrix * vec4(iPos, 1.0);
  float c = cos(iData.z), s = sin(iData.z); vec2 q = position.xy;
  vec2 o = vec2(q.x * c - q.y * s, q.x * s + q.y * c);
  mv.xy += o * iData.x;
  vWY = iPos.y + (o.x * viewMatrix[1][0] + o.y * viewMatrix[1][1]) * iData.x; // world height of this corner (camera up . world y)
  gl_Position = projectionMatrix * mv;
  vUv = q + 0.5;
  float d = -mv.z;
  float h = clamp(iData.y + o.y * 0.55, 0.0, 1.0);
  vec3 lit = mix(uShadow, uSunCol, h * h * (3.0 - 2.0 * h));
  float sc = pow(max(dot(normalize(iPos - cameraPosition), uSunDir), 0.0), 8.0);
  vCol = lit + uSunCol * sc * 0.45 * (1.0 - h * 0.5);
  float fog = smoothstep(uFogNear, uFogFar, d);
  vCol = mix(vCol, uFogColor, fog * 0.85);
  vA = iData.w * smoothstep(iData.x * 0.55, iData.x * 1.3, d) * (1.0 - fog * 0.5); // fade well before a puff reaches the camera
}`;
const CLOUD_FRAG = `uniform sampler2D map; varying vec2 vUv; varying vec3 vCol; varying float vA; varying float vWY;
void main() { float a = texture2D(map, vUv).a * vA * smoothstep(200.0, 250.0, vWY); if (a < 0.008) discard; // soft base: never cut by hills gl_FragColor = vec4(vCol, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Async: yields to the browser between sections so loading never blocks the page for long.
export async function buildWorld(s, terrain, L, { parked }) {
  const idle = () => new Promise((res) => setTimeout(res, 0));
  const { scene } = s, T = terrain, ground = (x, z) => T.height(x, z), S = T.S;
  const r = mulberry32(11), nForest = vnoise(5), nTown = vnoise(8), nDry = vnoise(13);
  const cleanups = [];
  const add = (o) => { scene.add(o); return o; };
  const normalY = (x, z) => { const e = 6, hx = ground(x + e, z) - ground(x - e, z), hz = ground(x, z + e) - ground(x, z - e); return 2 * e / Math.hypot(hx, 2 * e, hz); };
  const rwLocal = (rw, a, c, y = 8) => V(rw.x + Math.sin(rw.yaw) * a + Math.cos(rw.yaw) * c, y, rw.z + Math.cos(rw.yaw) * a - Math.sin(rw.yaw) * c);
  const nearAirport = (x, z, m) => Object.values(L.RUNWAYS).some((rw) => {
    const dx = x - rw.x, dz = z - rw.z, c = Math.cos(rw.yaw), sn = Math.sin(rw.yaw);
    return Math.abs(dx * sn + dz * c) < rw.len / 2 + rw.pad[0] + m && Math.abs(dx * c - dz * sn) < rw.wid / 2 + rw.pad[1] + m;
  });

  // ---------- Terrain: one 128x128 mesh, splatted grass / dirt / rock / sand by height, slope and macro noise ----------
  const tex = (k, o) => pbrTex(s, k, { size: 128, ...o }).map;
  const macro = (() => { // low-frequency noise texture: R = meadow patches, G = finer variation
    const n = 128, d = new Uint8Array(n * n * 4), a = vnoise(21), b = vnoise(22);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = (j * n + i) * 4, f = (fn, sc) => { let v = 0, amp = 0.5, t = 0; for (let o = 0; o < 4; o++) { const p = sc * 2 ** o; v += amp * fn(((i / n) * p) % p, ((j / n) * p) % p); t += amp; amp *= 0.5; } return v / t; };
      d[k] = f(a, 6) * 255; d[k + 1] = f(b, 16) * 255; d[k + 3] = 255;
    }
    const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
    return s.track(t);
  })();
  await idle();
  const mask = (() => { // per terrain cell: R = forest density, G = farmland (flat lowland away from airfields and woods)
    const n = T.N, d = new Uint8Array(n * n * 4);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = (i / (n - 1) - 0.5) * S, z = (j / (n - 1) - 0.5) * S, h = ground(x, z), k = (j * n + i) * 4;
      const f = h > 6 && h < 158 ? sstep(0.42, 0.66, nForest(x * 0.006, z * 0.006)) : 0;
      d[k] = f * 255;
      d[k + 1] = h > 3 && h < 75 && f < 0.35 && normalY(x, z) > 0.93 && !nearAirport(x, z, 30) ? 255 : 0;
      d[k + 3] = 255;
    }
    const t = new THREE.DataTexture(d, n, n); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
    return s.track(t);
  })();
  {
    const geo = new THREE.PlaneGeometry(S, S, T.N - 1, T.N - 1); geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, ground(pos.getX(i), pos.getZ(i)));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.93, metalness: 0, envMapIntensity: 0.55 });
    const U = { tGrass: { value: tex('grass') }, tRock: { value: tex('rock') }, tSand: { value: tex('sand') }, tDirt: { value: tex('dirt') }, tMacro: { value: macro }, tMask: { value: mask } };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = 'varying vec3 vTW; varying vec3 vTN;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvTW = (modelMatrix * vec4(transformed, 1.0)).xyz; vTN = normalize(mat3(modelMatrix) * objectNormal);');
      sh.fragmentShader = 'uniform sampler2D tGrass, tRock, tSand, tDirt, tMacro, tMask; varying vec3 vTW; varying vec3 vTN;\n' + sh.fragmentShader.replace('#include <map_fragment>', `
        vec2 tuv = vTW.xz * 0.07;
        float m1 = texture2D(tMacro, vTW.xz * 0.00045).r, m2 = texture2D(tMacro, vTW.xz * 0.0021).g;
        vec3 gr = texture2D(tGrass, tuv).rgb * 0.55 + texture2D(tGrass, tuv * 0.23 + 0.37).rgb * 0.45;
        gr *= mix(vec3(0.74, 0.88, 0.52), vec3(1.3, 1.06, 0.58), smoothstep(0.4, 0.7, m1)) * (0.72 + 0.45 * m2);
        vec3 rk = texture2D(tRock, tuv * 0.6).rgb * 0.6 + texture2D(tRock, tuv * 0.17).rgb * 0.4;
        vec3 sd = texture2D(tSand, tuv * 1.4).rgb * 1.08;
        vec3 dt = texture2D(tDirt, tuv * 0.8).rgb;
        float h = vTW.y, slope = 1.0 - normalize(vTN).y;
        float wRock = clamp(smoothstep(0.16, 0.34, slope + (m2 - 0.5) * 0.12) + smoothstep(125.0, 175.0, h) * 0.85, 0.0, 1.0);
        float wSand = smoothstep(4.0, 1.2, h + (m2 - 0.5) * 2.5);
        float wDirt = smoothstep(0.66, 0.82, m2) * (1.0 - wSand) * 0.55;
        vec4 mk = texture2D(tMask, vTW.xz / ${S.toFixed(1)} + 0.5);
        gr *= mix(vec3(1.0), vec3(0.6, 0.7, 0.58), mk.r); // shaded forest floor
        vec2 fp = mat2(0.94, -0.34, 0.34, 0.94) * vTW.xz / vec2(95.0, 62.0), fcl = floor(fp), ff = fract(fp);
        float fh = fract(sin(dot(fcl, vec2(12.9898, 78.233))) * 43758.5453);
        vec3 crop = fh < 0.22 ? gr * vec3(1.9, 1.3, 0.45) : fh < 0.36 ? dt * 1.15 * (0.9 + 0.1 * sin(ff.x * 70.0)) : fh < 0.58 ? gr * vec3(0.95, 1.18, 0.72) : gr;
        float hedge = smoothstep(0.0, 0.035, min(min(ff.x, 1.0 - ff.x), min(ff.y, 1.0 - ff.y)));
        gr = mix(gr, crop * mix(0.55, 1.0, hedge), mk.g); // patchwork fields with darker hedgerows in the lowlands
        if (abs(h - 8.0) < 0.06 && slope < 0.004) gr *= 0.9 + 0.14 * step(0.5, fract((vTW.x < 0.0 ? vTW.x : vTW.z) / 14.0)); // mowed stripes on the airfields
        vec3 tc = mix(gr, dt, wDirt); tc = mix(tc, rk, wRock); tc = mix(tc, sd, wSand);
        tc *= mix(0.5, 1.0, smoothstep(-7.0, 0.0, h));
        diffuseColor.rgb *= tc;`);
    };
    mat.customProgramCacheKey = () => 'sp-terrain';
    const land = add(new THREE.Mesh(geo, mat)); land.receiveShadow = true;
  }

  await idle();
  // ---------- Sea: animated water, turquoise shallows and foam bands where the seabed meets the shore ----------
  {
    const n = T.N, d = new Uint8Array(n * n * 4);
    for (let i = 0; i < n * n; i++) { d[i * 4] = Math.max(0, Math.min(255, ((T.h[i] + 40) / 50) * 255)); d[i * 4 + 3] = 255; }
    const land = new THREE.DataTexture(d, n, n); land.magFilter = land.minFilter = THREE.LinearFilter; land.needsUpdate = true; s.track(land);
    const m = waterMat(s, { color: 0x0a3550, repeat: [380, 380], speed: 1, normal: 0.55 });
    const orig = m.onBeforeCompile;
    m.onBeforeCompile = (sh, ren) => {
      orig(sh, ren);
      Object.assign(sh.uniforms, { tLand: { value: land }, uWorld: { value: S }, uShallow: { value: new THREE.Color(0x1fa3a8) } });
      sh.vertexShader = 'varying vec3 vWW;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = 'uniform sampler2D tLand; uniform float uWorld; uniform vec3 uShallow; varying vec3 vWW;\n' + sh.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          float hL = texture2D(tLand, vWW.xz / uWorld + 0.5).r * 50.0 - 40.0;
          diffuseColor.rgb = mix(diffuseColor.rgb, uShallow, smoothstep(-20.0, -1.5, hL) * 0.9);
          float fn = texture2D(normalMap, vWW.xz * 0.013 + uWaterT * 0.006).r;
          float band = 0.5 + 0.5 * sin(hL * 2.2 + uWaterT * 1.5 + fn * 5.0);
          float foam = clamp(smoothstep(-2.8, -0.3, hL) * smoothstep(0.5, 0.92, band) * (0.5 + 0.7 * fn) + smoothstep(-0.7, 0.2, hL), 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.94, 0.95), foam * 0.9);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.85, foam);');
    };
    m.customProgramCacheKey = () => 'sp-water';
    const sea = add(new THREE.Mesh(new THREE.PlaneGeometry(16000, 16000), m)); sea.rotation.x = -Math.PI / 2; // no shadow receiving: at grazing angles the shadow lookup paints blocky bands on the far sea
  }

  await idle();
  // ---------- Airports ----------
  const asph = pbrTex(s, 'asphalt', { size: 128, repeat: [4, 120] });
  const conc = pbrTex(s, 'concrete', { size: 128, repeat: [1, 1] });
  const deco = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 };
  const taxiMat = stdMat(s, 0xffffff, { map: taxiTex(s), normalMap: asph.normalMap, rough: 0.9, ...deco });
  const apronMat = stdMat(s, 0xd8d6d0, { tex: conc, rough: 1, ...deco });
  const lightPts = []; // [pos, colorHDR]
  const papis = []; // { pos, rw, dir }
  const socks = [];
  const flat = (w, l, a, c, rw, y, uvScale = 0) => { // flat quad in runway space, uv in metres / uvScale
    const g = new THREE.PlaneGeometry(w, l); g.rotateX(-Math.PI / 2);
    if (uvScale) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (uvScale > 0 ? 1 : w / -uvScale), uv.getY(i) * (uvScale > 0 ? l / uvScale : l / -uvScale)); }
    const p = rwLocal(rw, a, c, y);
    return [g, M(p.x, p.y, p.z, rw.yaw)];
  };
  const hangarSlots = [], parkedSlots = [];
  const towers = [];
  for (const [key, rw] of Object.entries(L.RUNWAYS)) {
    const big = key === 'A';
    const hdg = (y) => String(Math.round(((((-y * 180) / Math.PI) % 360) + 360) % 360 / 10) || 36).padStart(2, '0');
    const rwT = runwayTex(s, rw.len, rw.wid, hdg(rw.yaw + Math.PI), hdg(rw.yaw));
    const nrm = pbrTex(s, 'asphalt', { size: 128, repeat: [rw.wid / 10, rw.len / 10] });
    const strip = add(new THREE.Mesh(new THREE.PlaneGeometry(rw.wid, rw.len), stdMat(s, 0xffffff, { map: rwT, normalMap: nrm.normalMap, roughnessMap: nrm.roughnessMap, rough: 1, ...deco })));
    strip.geometry.rotateX(-Math.PI / 2); strip.position.set(rw.x, 8.06, rw.z); strip.rotation.y = rw.yaw; strip.receiveShadow = true;
    // Taxiway, connectors and apron
    const taxis = [], aprons = [];
    const tc = big ? 62 : 0;
    if (big) {
      taxis.push(flat(18, rw.len - 60, 0, tc, rw, 8.05, 40));
      for (const a of [-(rw.len / 2 - 40), -120, 220, rw.len / 2 - 40]) taxis.push(flat(18, tc - rw.wid / 2, a, (tc + rw.wid / 2) / 2, rw, 8.045, 40).map((x, i) => (i === 1 ? x.multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)) : x)));
      aprons.push(flat(470, 120, -130, 131, rw, 8.04).map((x, i) => (i === 1 ? x.multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)) : x)));
    } else {
      taxis.push(flat(16, 56, 40, 42, rw, 8.045, 40).map((x, i) => (i === 1 ? x.multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)) : x)));
      aprons.push(flat(200, 70, 40, 105, rw, 8.04).map((x, i) => (i === 1 ? x.multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)) : x)));
    }
    for (const g of [taxis, aprons]) {
      const m = add(new THREE.Mesh(merge(g), g === taxis ? taxiMat : apronMat)); m.receiveShadow = true;
      if (g === aprons) { const uv = m.geometry.attributes.uv, p = m.geometry.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 12, p.getZ(i) / 12); }
    }
    // Edge lights every 60 m, green/red threshold bars, blue taxiway edges
    for (let a = -rw.len / 2; a <= rw.len / 2 + 1; a += 60) for (const c of [-1, 1]) lightPts.push([rwLocal(rw, a, c * (rw.wid / 2 + 1.5), 8.35), [3.2, 2.7, 1.8]]);
    for (const end of [-1, 1]) for (let c = -rw.wid / 2; c <= rw.wid / 2 + 0.1; c += rw.wid / 8) lightPts.push([rwLocal(rw, end * (rw.len / 2 + 1.5), c, 8.3), end < 0 ? [0.4, 3.2, 0.9] : [3.2, 0.35, 0.3]]);
    if (big) for (let a = -rw.len / 2 + 40; a <= rw.len / 2 - 30; a += 70) for (const c of [tc - 10, tc + 10]) lightPts.push([rwLocal(rw, a, c, 8.3), [0.35, 0.8, 3.2]]);
    // PAPI: four boxes left of each touchdown zone; colours follow the approach angle (see papi())
    for (const dir of [1, -1]) for (let k = 0; k < 4; k++) papis.push({ pos: rwLocal(rw, -dir * (rw.len / 2 - (big ? 300 : 150)), dir * (rw.wid / 2 + 12 + k * 4), 8.6), rw, dir, k });
    // Windsock
    const sp = rwLocal(rw, -rw.len / 2 + 90, -(rw.wid / 2 + 30));
    socks.push(sp);
    // Buildings
    if (big) {
      for (const a of [-250, -170, -90]) hangarSlots.push({ p: rwLocal(rw, a, 208), yaw: rw.yaw - Math.PI / 2, w: 62, d: 44, h: 9 });
      parkedSlots.push(...[-340, -300, -20, 25].map((a, i) => ({ p: rwLocal(rw, a, 150 + (i % 2) * 6, 8.04 + 1.6), yaw: Math.atan2(-Math.cos(rw.yaw), Math.sin(rw.yaw)) + (i % 2 ? 0.25 : -0.15) })));
      towers.push({ p: rwLocal(rw, -40, 192), term: rwLocal(rw, 50, 212), yaw: rw.yaw, tanks: rwLocal(rw, -420, 205) });
    } else {
      hangarSlots.push({ p: rwLocal(rw, -20, 156), yaw: rw.yaw - Math.PI / 2, w: 48, d: 36, h: 7 });
      parkedSlots.push(...[50, 95].map((a) => ({ p: rwLocal(rw, a, 110, 8.04 + 1.6), yaw: Math.atan2(-Math.cos(rw.yaw), Math.sin(rw.yaw)) })));
    }
  }

  await idle();
  // Hangars: barrel-vault roof + walls + gable ends (merged), doors as a second instanced mesh.
  {
    const wallH = 1, R = 1; // unit hangar: width 2, depth 1, wall height 1, arch height 0.6
    const arch = new THREE.CylinderGeometry(R, R, 1, 28, 1, true, -Math.PI / 2, Math.PI); arch.rotateX(-Math.PI / 2); arch.scale(1, 0.6, 1); arch.translate(0, wallH, 0);
    const walls = new THREE.BoxGeometry(2, wallH, 1); walls.translate(0, wallH / 2, 0);
    const endF = new THREE.CircleGeometry(R, 28, 0, Math.PI); endF.scale(1, 0.6, 1); endF.translate(0, wallH, 0.5);
    const endB = endF.clone(); endB.rotateY(Math.PI);
    const hg = merge([[walls], [arch], [endF], [endB]]);
    const mp = pbrTex(s, 'metalPanel', { size: 128, repeat: [8, 3] });
    const hm = new THREE.InstancedMesh(hg, stdMat(s, 0xffffff, { tex: mp, metal: 0.55, rough: 0.9 }), hangarSlots.length);
    const door = new THREE.BoxGeometry(1.7, 1.45, 0.04); door.translate(0, 0.725, 0.52);
    const dm = new THREE.InstancedMesh(door, stdMat(s, 0xffffff, { tex: pbrTex(s, 'metalPanel', { size: 128, repeat: [6, 2] }), metal: 0.4, rough: 0.9 }), hangarSlots.length);
    const cols = [0xdfe3e6, 0xc9cfd4, 0xe8e0d2, 0xd5dde6], dcols = [0x3f6e9a, 0xb7412f, 0x4a5560, 0x3f6e9a];
    hangarSlots.forEach((h, i) => {
      const m = M(h.p.x, 8, h.p.z, h.yaw, h.w / 2, h.h, h.d);
      hm.setMatrixAt(i, m); dm.setMatrixAt(i, m);
      hm.setColorAt(i, new THREE.Color(cols[i % 4])); dm.setColorAt(i, new THREE.Color(dcols[i % 4]));
      lightPts.push([V(h.p.x, 8 + h.h * 1.62, h.p.z), [3.5, 0.3, 0.2]]);
    });
    hm.castShadow = hm.receiveShadow = dm.receiveShadow = true;
    add(hm); add(dm);
  }
  // Tower, terminal, fuel tanks (merged per material).
  {
    const concParts = [], glassParts = [], facadeParts = [];
    for (const t of towers) {
      concParts.push([new THREE.CylinderGeometry(2.6, 3.4, 26, 16), M(t.p.x, 8 + 13, t.p.z), 0xe9e7e2]);
      concParts.push([new THREE.CylinderGeometry(6, 6, 0.6, 12), M(t.p.x, 8 + 26.3, t.p.z), 0xdedbd5]);
      concParts.push([new THREE.CylinderGeometry(6.4, 6.4, 0.9, 12), M(t.p.x, 8 + 31.4, t.p.z), 0xf2f2f2]);
      concParts.push([new THREE.CylinderGeometry(0.15, 0.15, 7, 6), M(t.p.x, 8 + 35, t.p.z), 0x8a8f96]);
      glassParts.push([new THREE.CylinderGeometry(5.8, 4.9, 4.6, 12), M(t.p.x, 8 + 28.9, t.p.z), 0xffffff]);
      lightPts.push([V(t.p.x, 8 + 38.6, t.p.z), [5, 0.4, 0.2]]);
      const tb = new THREE.BoxGeometry(70, 12, 26); tb.translate(0, 6, 0);
      facadeParts.push([tb, M(t.term.x, 8, t.term.z, t.yaw + Math.PI / 2)]);
      concParts.push([new THREE.BoxGeometry(72, 1, 28), M(t.term.x, 8 + 12.4, t.term.z, t.yaw + Math.PI / 2), 0xb9b6b0]);
      for (const o of [-9, 9]) { const g = new THREE.CylinderGeometry(7, 7, 9, 18); concParts.push([g, M(t.tanks.x + o * Math.cos(t.yaw), 8 + 4.5, t.tanks.z - o * Math.sin(t.yaw)), 0xf0f0ee]); }
    }
    const cm = add(new THREE.Mesh(merge(concParts), stdMat(s, 0xffffff, { vertexColors: true, rough: 0.75 }))); cm.castShadow = cm.receiveShadow = true;
    add(new THREE.Mesh(merge(glassParts), stdMat(s, 0x23405a, { preset: 'glass' })));
    const fm = add(new THREE.Mesh(merge(facadeParts), stdMat(s, 0xffffff, { tex: pbrTex(s, 'facade', { size: 256, cols: 10, rows: 2, lit: 0.12, color: 0xd9d2c4, seed: 6, repeat: [1, 1] }), rough: 1, glow: 1.2 })));
    { const uv = fm.geometry.attributes.uv, p = fm.geometry.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + p.getZ(i)) / 28, p.getY(i) / 12); }
    fm.castShadow = fm.receiveShadow = true;
  }
  // Parked planes (instanced copies of the baked prop model).
  {
    const pm = new THREE.InstancedMesh(parked, stdMat(s, 0xffffff, { preset: 'carPaint', metal: 0.08, rough: 0.32, env: 1.2, vertexColors: true, side: THREE.DoubleSide }), parkedSlots.length);
    const tints = [0xffffff, 0xffe9a8, 0xbfe0ff, 0xffffff, 0xffc6c0, 0xd9ffd0];
    parkedSlots.forEach((p, i) => { pm.setMatrixAt(i, M(p.p.x, p.p.y, p.p.z, p.yaw)); pm.setColorAt(i, new THREE.Color(tints[i % tints.length])); });
    pm.castShadow = pm.receiveShadow = true; add(pm);
  }
  await idle();
  // Apron clutter: service vehicles, flood-light masts and yellow stand markings.
  {
    const veh = merge([[new THREE.BoxGeometry(2.4, 2.2, 5.2), M(0, 1.5, -0.6)], [new THREE.BoxGeometry(2.4, 1.9, 1.8), M(0, 1.35, 2.6), 0xdfe6ee],
      [new THREE.BoxGeometry(2.2, 0.8, 1.7), M(0, 1.6, 3.6), 0x1b2430], ...[-1.9, 2.6].flatMap((z) => [-1.2, 1.2].map((x) => [new THREE.CylinderGeometry(0.45, 0.45, 0.4, 10), new THREE.Matrix4().makeRotationZ(Math.PI / 2).premultiply(new THREE.Matrix4().makeTranslation(x, 0.45, z)), 0x16171a]))]);
    const spots = [];
    for (const [key, rw] of Object.entries(L.RUNWAYS)) {
      const list = key === 'A' ? [[-320, 120, 0], [-280, 172, 1], [-210, 100, 2], [-130, 182, 0], [-60, 118, 3], [10, 170, 1], [70, 110, 2], [-400, 175, 3]] : [[0, 85, 0], [70, 130, 1], [110, 95, 2]];
      for (const [a, c, kind] of list) { const p = rwLocal(rw, a, c, 8.04); spots.push([p, rw.yaw + (kind % 2 ? Math.PI / 2 : 0.3) + a * 0.01, kind]); }
    }
    const vm = new THREE.InstancedMesh(veh, stdMat(s, 0xffffff, { vertexColors: true, rough: 0.45, metal: 0.2 }), spots.length);
    const vcols = [0xffc21a, 0xf4f4f2, 0xd8352a, 0x3d7fd9];
    spots.forEach(([p, yaw, kind], i) => { vm.setMatrixAt(i, M(p.x, p.y, p.z, yaw)); vm.setColorAt(i, new THREE.Color(vcols[kind])); });
    vm.castShadow = vm.receiveShadow = true; add(vm);
    const masts = [], lines = [];
    for (const [key, rw] of Object.entries(L.RUNWAYS)) {
      const big = key === 'A';
      for (const a of big ? [-350, -230, -110, 10] : [-40, 110]) { const p = rwLocal(rw, a, big ? 192 : 138); masts.push(p); lightPts.push([V(p.x, 8 + 21, p.z), [4, 3.7, 3]]); }
      // stand lead-in lines and stop bars for the parked planes, plus an apron edge line
      for (const a of big ? [-340, -300, -20, 25, -250, -170] : [50, 95]) {
        lines.push(flat(0.35, big ? 70 : 60, a, big ? 118 : 75, rw, 8.07).map((x, i) => (i === 1 ? x.multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)) : x)));
        lines.push(flat(0.5, 6, a, big ? 156 : 112, rw, 8.07));
      }
      lines.push(flat(0.4, big ? 470 : 200, big ? -130 : 40, big ? 72 : 71, rw, 8.07));
    }
    const mm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.35, 21, 6).translate(0, 10.5, 0), stdMat(s, 0xb9bec5, { metal: 0.7, rough: 0.4 }), masts.length);
    masts.forEach((p, i) => mm.setMatrixAt(i, M(p.x, 8, p.z))); mm.castShadow = true; add(mm);
    add(new THREE.Mesh(merge(lines), stdMat(s, 0xf2c230, { rough: 0.7, ...deco })));
  }  // Windsocks: striped tapered sleeve on a pole (one merged mesh; the sleeve swings with the wind).
  const sockMeshes = [];
  {
    const sleeve = new THREE.CylinderGeometry(0.55, 0.25, 4.5, 12, 5, true); sleeve.rotateZ(Math.PI / 2); sleeve.translate(2.25, 0, 0);
    const c = new THREE.Color(), col = [], p = sleeve.attributes.position;
    for (let i = 0; i < p.count; i++) { c.set(Math.floor((p.getX(i) / 4.5) * 5 - 0.001) % 2 ? 0xffffff : 0xff5a1a); col.push(c.r, c.g, c.b); }
    sleeve.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const poleMat = stdMat(s, 0xc8ccd2, { metal: 0.8, rough: 0.35 }), sockMat = stdMat(s, 0xffffff, { vertexColors: true, rough: 0.8, side: THREE.DoubleSide });
    for (const sp of socks) {
      const pole = add(new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 8, 8), poleMat)); pole.position.set(sp.x, 12, sp.z); pole.castShadow = true;
      const sk = add(new THREE.Mesh(sleeve, sockMat)); sk.position.set(sp.x, 15.6, sp.z); sk.castShadow = true;
      sockMeshes.push(sk);
    }
  }

  await idle();
  // ---------- Town (west coast grid) and village (east): instanced houses + gable roofs ----------
  const houses = [];
  const occupied = (x, z) => houses.some((h) => Math.abs(h.x - x) < 14 && Math.abs(h.z - z) < 14);
  const tryHouse = (x, z, yaw) => {
    const h = ground(x, z);
    if (h < 2.2 || h > 45 || normalY(x, z) < 0.93 || nearAirport(x, z, 25) || occupied(x, z)) return false;
    const w = 8 + r() * 6, d = 7 + r() * 5, hh = 5 + r() * 4 + (r() < 0.15 ? 4 : 0);
    houses.push({ x, z, y: h, yaw, w, d, hh }); return true;
  };
  const roads = [];
  // Coastal ring road: a loop ~90 m inland of the shoreline (gaps where it would cross an airfield), with towns
  // strung along it where the town noise is high, plus access roads to both airports.
  {
    const ring = [];
    for (let k = 0; k < 180; k++) {
      const a = (k / 180) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
      let rc = 0; for (let d = 1500; d > 300; d -= 10) if (ground(dx * d, dz * d) > 6) { rc = d; break; }
      ring.push(rc ? rc - 110 : 0);
    }
    const sm = ring.map((_, k) => { let s2 = 0, n = 0; for (let j = -4; j <= 4; j++) { const v = ring[(k + j + 180) % 180]; if (v) { s2 += v; n++; } } return n ? s2 / n : 0; });
    let cur = [];
    for (let k = 0; k <= 180; k++) {
      const a = (k / 180) * Math.PI * 2, d = sm[k % 180], x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (!d || nearAirport(x, z, 25) || ground(x, z) < 2) { if (cur.length > 2) roads.push(cur); cur = []; continue; }
      cur.push([x, z]);
    }
    if (cur.length > 2) roads.push(cur);
    const ringPts = roads.flat();
    const nearest = (x, z) => ringPts.reduce((b, q) => (Math.hypot(q[0] - x, q[1] - z) < Math.hypot(b[0] - x, b[1] - z) ? q : b), ringPts[0]);
    for (const rw of Object.values(L.RUNWAYS)) { // access road from the apron side
      const st = rwLocal(rw, rw === L.RUNWAYS.A ? -200 : 40, rw.wid / 2 + rw.pad[1] - 5), en = nearest(st.x, st.z), pts = [];
      const n = Math.max(2, Math.ceil(Math.hypot(en[0] - st.x, en[1] - st.z) / 15));
      for (let i = 0; i <= n; i++) pts.push([st.x + (en[0] - st.x) * (i / n), st.z + (en[1] - st.z) * (i / n)]);
      roads.push(pts);
    }
    // towns along the ring road: houses on both sides, two rows deep where the town noise peaks
    for (const pts of roads.slice(0, roads.length - 2)) for (let i = 1; i < pts.length - 1; i += 1) {
      const [x, z] = pts[i], [x1, z1] = pts[i + 1], tx = x1 - x, tz = z1 - z, l = Math.hypot(tx, tz) || 1, nx = tz / l, nz = -tx / l;
      const town = nTown(x * 0.004 + 3, z * 0.004 + 3);
      if (town < 0.55) continue;
      const yaw = Math.atan2(tx, tz) + Math.PI / 2;
      for (let s2 = 0; s2 < l; s2 += 19) for (const side of [-1, 1]) for (const row of town > 0.68 ? [16, 34] : [16]) {
        const f = s2 / l; tryHouse(x + tx * f + nx * side * (row + r() * 3), z + tz * f + nz * side * (row + r() * 3), yaw + (side > 0 ? Math.PI : 0) + (r() - 0.5) * 0.15);
      }
    }
  }
  for (const sx of [-985, -1045]) { // west town: two streets along the coast
    const pts = [];
    for (let z = -260; z <= 660; z += 10) pts.push([sx + Math.sin(z * 0.004) * 25, z]);
    roads.push(pts);
    for (const [x, z] of pts) if (Math.round(z) % 20 === 0) for (const side of [-1, 1]) if (nTown(x * 0.02, z * 0.02) > 0.3 || r() < 0.5) tryHouse(x + side * (14 + r() * 4), z + r() * 4, (side > 0 ? -Math.PI / 2 : Math.PI / 2) + (r() - 0.5) * 0.1);
  }
  for (let k = 0; k < 160; k++) { // east village, scattered
    const x = 350 + r() * 420, z = -330 + r() * 180;
    tryHouse(x, z, Math.floor(r() * 4) * Math.PI / 2 + (r() - 0.5) * 0.3);
  }
  {
    const pts = []; for (let x = 330; x <= 800; x += 10) pts.push([x, -250 + Math.sin(x * 0.01) * 18]); roads.push(pts);
  }  {
    const body = new THREE.BoxGeometry(1, 1, 1); body.translate(0, 0.5, 0);
    // gable roof prism: ridge along x, slopes to z = +-0.5
    const rp = new Float32Array([-0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 1, 0, -0.5, 0, 0.5, 0.5, 1, 0, -0.5, 1, 0, 0.5, 0, -0.5, -0.5, 0, -0.5, -0.5, 1, 0, 0.5, 0, -0.5, -0.5, 1, 0, 0.5, 1, 0,
      -0.5, 0, -0.5, -0.5, 0, 0.5, -0.5, 1, 0, 0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 1, 0]);
    const roof = new THREE.BufferGeometry(); roof.setAttribute('position', new THREE.BufferAttribute(rp, 3)); roof.computeVertexNormals();
    const fac = pbrTex(s, 'facade', { size: 128, cols: 2, rows: 1, lit: 0.06, color: 0xf2ece2, seed: 3, repeat: [1, 1] });
    const hm = new THREE.InstancedMesh(body, stdMat(s, 0xffffff, { tex: fac, rough: 1, glow: 1 }), houses.length);
    const rm = new THREE.InstancedMesh(roof, stdMat(s, 0xffffff, { rough: 0.7 }), houses.length);
    const wall = [0xfff6e8, 0xffe7c4, 0xe7f1ff, 0xf6ffe9, 0xffd9cf, 0xffffff], rcol = [0xb8482e, 0xa63f2a, 0x5a6672, 0x8c5a3c, 0xc0583a];
    houses.forEach((h, i) => {
      hm.setMatrixAt(i, M(h.x, h.y - 2, h.z, h.yaw, h.w, h.hh + 2, h.d));
      rm.setMatrixAt(i, M(h.x, h.y + h.hh, h.z, h.yaw, h.w * 1.08, h.d * 0.45, h.d * 1.12));
      hm.setColorAt(i, new THREE.Color(wall[i % wall.length])); rm.setColorAt(i, new THREE.Color(rcol[Math.floor(r() * rcol.length)]));
    });
    hm.castShadow = hm.receiveShadow = rm.castShadow = rm.receiveShadow = true;
    add(hm); add(rm);
    // roads draped on the terrain
    // roads: one draped strip mesh (vertices follow the terrain) with painted centre dashes and edge lines
    const pos = [], uv = [], idx = [];
    for (const pts of roads) {
      let v = 0; const base = pos.length / 3;
      pts.forEach(([x, z], i) => {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], tx = b[0] - a[0], tz = b[1] - a[1], l = Math.hypot(tx, tz) || 1, nx = tz / l * 4, nz = -tx / l * 4;
        if (i) v += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]) / 16;
        for (const sd of [1, -1]) { const px = x + nx * sd, pz = z + nz * sd; pos.push(px, Math.max(ground(px, pz), ground(x, z)) + 0.35, pz); uv.push(sd > 0 ? 0 : 1, v); }
        if (i) { const k = base + i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
      });
    }
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); rg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); rg.setIndex(idx); rg.computeVertexNormals();
    const rcv = document.createElement('canvas'); rcv.width = 32; rcv.height = 64; const rgx = rcv.getContext('2d');
    rgx.fillStyle = '#55585d'; rgx.fillRect(0, 0, 32, 64); rgx.fillStyle = '#e8e6df'; rgx.fillRect(1, 0, 2, 64); rgx.fillRect(29, 0, 2, 64); rgx.fillRect(15, 0, 2, 30);
    const rtex = new THREE.CanvasTexture(rcv); rtex.colorSpace = THREE.SRGBColorSpace; rtex.wrapS = rtex.wrapT = THREE.RepeatWrapping; rtex.anisotropy = 4; s.track(rtex);
    const road = add(new THREE.Mesh(rg, stdMat(s, 0xffffff, { map: rtex, rough: 0.92, ...deco }))); road.receiveShadow = true;
  }

  await idle();
  const roadCells = new Set(), cell = (x, z) => `${Math.round(x / 8)},${Math.round(z / 8)}`;
  for (const pts of roads) for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[i + 1], n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 4);
    for (let j = 0; j <= n; j++) { const x = x0 + (x1 - x0) * j / n, z = z0 + (z1 - z0) * j / n; for (const ox of [-8, 0, 8]) for (const oz of [-8, 0, 8]) roadCells.add(cell(x + ox, z + oz)); }
  }
  // ---------- Lighthouse on the south-west headland ----------
  {
    let lp = null;
    for (let d = 1500; d > 600 && !lp; d -= 10) { const x = -0.62 * d, z = -0.78 * d; if (ground(x, z) > 4) lp = V(x, ground(x, z), z); }
    if (lp) {
      const tw = new THREE.CylinderGeometry(2.2, 3.4, 22, 16, 6); tw.translate(0, 11, 0);
      const c = new THREE.Color(), col = [], p = tw.attributes.position;
      for (let i = 0; i < p.count; i++) { c.set(Math.floor(p.getY(i) / 3.7 + 0.01) % 2 ? 0xc8302a : 0xf4f2ee); col.push(c.r, c.g, c.b); }
      tw.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      const lh = add(new THREE.Mesh(merge([[tw], [new THREE.CylinderGeometry(3.2, 3.2, 0.6, 16), new THREE.Matrix4().makeTranslation(0, 22.3, 0), 0x2b2f35],
        [new THREE.ConeGeometry(2.4, 2.4, 16), new THREE.Matrix4().makeTranslation(0, 26.8, 0), 0xc8302a], [new THREE.CylinderGeometry(3.2, 3.6, 2.5, 16), new THREE.Matrix4().makeTranslation(0, -1, 0), 0x8c8a86]]),
      stdMat(s, 0xffffff, { vertexColors: true, rough: 0.6 })));
      lh.position.copy(lp); lh.castShadow = true;
      lightPts.push([V(lp.x, lp.y + 24.4, lp.z), [6, 5, 3]]);
    }
  }

  // ---------- Runway, taxiway, hangar and tower lights: one instanced mesh with HDR colours ----------
  {
    const lm = new THREE.InstancedMesh(new THREE.SphereGeometry(0.32, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), lightPts.length);
    lightPts.forEach(([p, c], i) => { lm.setMatrixAt(i, M(p.x, p.y, p.z, 0)); lm.setColorAt(i, new THREE.Color(...c)); });
    add(lm);
  }
  const papiMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.4, 0.8, 0.8), new THREE.MeshBasicMaterial({ color: 0xffffff }), papis.length);
  papis.forEach((pp, i) => { papiMesh.setMatrixAt(i, M(pp.pos.x, pp.pos.y, pp.pos.z, pp.rw.yaw)); papiMesh.setColorAt(i, new THREE.Color(3, 3, 3)); });
  add(papiMesh);

  await idle();
  // ---------- Forests: conifers and broadleaf trees, two instanced meshes ----------
  {
    const vc = (g, f) => { const p = g.attributes.position, c = new THREE.Color(), col = []; for (let i = 0; i < p.count; i++) { f(c, p.getX(i), p.getY(i), p.getZ(i)); col.push(c.r, c.g, c.b); } g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); return g; };
    const green = (lo, hi) => (c, x, y) => c.setRGB(lo[0] + (hi[0] - lo[0]) * y, lo[1] + (hi[1] - lo[1]) * y, lo[2] + (hi[2] - lo[2]) * y);
    const trunk = vc(new THREE.CylinderGeometry(0.04, 0.06, 0.3, 4, 1, true), (c) => c.set(0x4a3524)); trunk.translate(0, 0.15, 0);
    const cones = [[0.36, 0.42, 0.36], [0.3, 0.36, 0.54], [0.23, 0.3, 0.7], [0.15, 0.26, 0.86]].map(([rad, h, y]) => { const g = new THREE.ConeGeometry(rad, h, 6, 1, true); g.translate(0, y, 0); return vc(g, (c, x, yy) => green([0.05, 0.13, 0.06], [0.14, 0.3, 0.12])(c, 0, Math.min(1, Math.max(0, (yy - (y - h / 2)) / h)) * 0.8 + yy * 0.2)); });
    const conifer = merge([[trunk], ...cones.map((g) => [g])]);
    const nz = vnoise(31);
    const blob = (rad, det, cx, cy, cz) => { // lumpy sphere with round normals and a dark-underside gradient
      const g = new THREE.IcosahedronGeometry(rad, det), cp = g.attributes.position, nn = [];
      for (let i = 0; i < cp.count; i++) {
        const x = cp.getX(i), y = cp.getY(i), z = cp.getZ(i), k = 0.82 + nz(x * 9 + cx * 7 + 10, z * 9 + y * 6 + 10) * 0.36;
        nn.push(x / rad, y / rad, z / rad); cp.setXYZ(i, cx + x * k, cy + y * k * 0.85, cz + z * k);
      }
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3));
      return vc(g, (c, x, y) => green([0.07, 0.15, 0.05], [0.3, 0.44, 0.13])(c, 0, Math.min(1, Math.max(0, (y - 0.25) / 0.7))));
    };
    // broadleaf: a cluster of lumps low on a short trunk (reads as a tree, not a lollipop)
    const broad = merge([[trunk, new THREE.Matrix4().makeScale(1.3, 1.3, 1.3)], [blob(0.34, 1, 0, 0.55, 0)], [blob(0.25, 0, 0.24, 0.45, 0.08)], [blob(0.24, 0, -0.21, 0.47, -0.13)], [blob(0.22, 0, 0.04, 0.8, 0.02)]]);
    const mat = stdMat(s, 0xffffff, { vertexColors: true, rough: 0.92 });
    const CAP = [1500, 900], lists = [[], []];
    for (let k = 0; k < 26000 && (lists[0].length < CAP[0] || lists[1].length < CAP[1]); k++) {
      const x = (r() - 0.5) * S * 0.9, z = (r() - 0.5) * S * 0.9, h = ground(x, z);
      if (h < 6 || h > 158) continue;
      const dens = sstep(0.48, 0.62, nForest(x * 0.006, z * 0.006)) + (r() < 0.012 ? 1 : 0); // dense woods, few strays
      if (r() > dens) continue;
      if (normalY(x, z) < 0.72 || nearAirport(x, z, 40) || roadCells.has(cell(x, z)) || houses.some((hh) => Math.abs(hh.x - x) < 16 && Math.abs(hh.z - z) < 16)) continue;
      const kind = h > 70 || nDry(x * 0.01, z * 0.01) > 0.55 ? 0 : 1;
      if (lists[kind].length >= CAP[kind]) continue;
      lists[kind].push([x, h, z, 6 + r() * 7]);
    }
    [conifer, broad].forEach((g, kind) => {
      const im = new THREE.InstancedMesh(g, mat, lists[kind].length), c = new THREE.Color();
      lists[kind].forEach(([x, h, z, sc], i) => { im.setMatrixAt(i, M(x, h - 0.4, z, r() * 6.28, sc * (kind ? 1.3 : 1), sc * (kind ? 1.05 : 1.35), sc * (kind ? 1.3 : 1))); im.setColorAt(i, c.setRGB(0.8 + r() * 0.35, 0.85 + r() * 0.3, 0.75 + r() * 0.3)); });
      im.receiveShadow = true; add(im);
    });
  }

  // ---------- Sailboats bobbing offshore ----------
  const boats = [];
  const boatMesh = (() => {
    const hull = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2); hull.scale(1.3, 0.8, 4.2);
    const deck = new THREE.CircleGeometry(1, 12); deck.rotateX(-Math.PI / 2); deck.scale(1.3, 1, 4.2);
    const sail = new THREE.BufferGeometry(); sail.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 1.2, 0, 10, 0.2, 0, 1, -2.4], 3)); sail.computeVertexNormals();
    const jib = new THREE.BufferGeometry(); jib.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 3.6, 0, 8.5, 0.4, 0, 1, 1.4], 3)); jib.computeVertexNormals();
    const g = merge([[hull, null, 0xf4f4f2], [deck, new THREE.Matrix4().makeTranslation(0, 0.02, 0), 0xb58a5a], [new THREE.CylinderGeometry(0.08, 0.08, 10.5, 5), new THREE.Matrix4().makeTranslation(0, 5.3, 0.3), 0xdddddd], [sail, null, 0xfafafa], [jib, null, 0xfafafa]]);
    const im = new THREE.InstancedMesh(g, stdMat(s, 0xffffff, { vertexColors: true, rough: 0.6, side: THREE.DoubleSide }), 7);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < 7; i++) {
      let x = 0, z = 0;
      for (let t = 0; t < 40; t++) { const a = r() * 6.28, d = 1250 + r() * 500; x = Math.cos(a) * d; z = Math.sin(a) * d; if (ground(x, z) < -10) break; }
      boats.push({ x, z, yaw: r() * 6.28, ph: r() * 6.28 });
    }
    return add(im);
  })();

  await idle();
  // ---------- Clouds: soft billboard puffs (one draw call, sorted back to front) ----------
  const clouds = [], puffs = [];
  {
    const rc = mulberry32(5);
    // keep clouds out of the ring courses so a ring pass is not a white-out
    const segs = []; for (const set of L.RING_SETS) for (let i = 0; i < set.length; i++) segs.push([set[Math.max(0, i - 1)], set[i]]);
    const segDist = (x, z) => Math.min(...segs.map(([a, b]) => { const dx = b[0] - a[0], dz = b[2] - a[2], l2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / l2)); return Math.hypot(x - a[0] - dx * u, z - a[2] - dz * u); }));
    for (let i = 0, tries = 0; i < 30 && tries < 400; tries++) {
      const size = 60 + rc() * 90, c = { x: (rc() - 0.5) * 5200, y: 290 + rc() * 210, z: (rc() - 0.5) * 5200, rx: size, ry: size * 0.42, rz: size * 0.7 };
      if (segDist(c.x, c.z) < size * 1.6 + 160) continue;
      i++;
      clouds.push(c);
      const n = 6 + Math.floor(rc() * 4);
      for (let k = 0; k < n; k++) {
        const a = rc() * 6.28, d = Math.sqrt(rc()), oy = (rc() - 0.35) * 0.6;
        const top = Math.max(0, oy);
        puffs.push({ c, ox: Math.cos(a) * d * size * 0.85, oy: oy * size * 0.55, oz: Math.sin(a) * d * size * 0.55, size: size * (0.75 + rc() * 0.55) * (1 - Math.abs(oy) * 0.4) * 1.6, shade: 0.42 + top * 1.1 + rc() * 0.08, rot: rc() * 6.28, alpha: 0.9 });
      }
    }
  }
  const NP = puffs.length;
  const cg = new THREE.InstancedBufferGeometry();
  cg.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); cg.setIndex([0, 1, 2, 0, 2, 3]);
  const iPos = new THREE.InstancedBufferAttribute(new Float32Array(NP * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const iData = new THREE.InstancedBufferAttribute(new Float32Array(NP * 4), 4).setUsage(THREE.DynamicDrawUsage);
  cg.setAttribute('iPos', iPos); cg.setAttribute('iData', iData); cg.instanceCount = NP;
  const CU = { map: { value: puffTex(s) }, uSunDir: { value: s.sunDir || V(0.5, 0.6, 0.3).normalize() }, uSunCol: { value: new THREE.Color(1.0, 0.96, 0.9) }, uShadow: { value: new THREE.Color(0.56, 0.62, 0.72) },
    uFogColor: { value: new THREE.Color() }, uFogNear: { value: 1000 }, uFogFar: { value: 6000 } };
  const cloudMesh = add(new THREE.Mesh(cg, new THREE.ShaderMaterial({ vertexShader: CLOUD_VERT, fragmentShader: CLOUD_FRAG, uniforms: CU, transparent: true, depthWrite: false })));
  cloudMesh.frustumCulled = false; cloudMesh.renderOrder = 1;
  const order = Array.from({ length: NP }, (_, i) => i), dist = new Float32Array(NP);

  let windT = 0, frame = 0;
  const bq = new THREE.Quaternion(), be = new THREE.Euler(), bm = new THREE.Matrix4(), bp = V(0, 0, 0), ONE = V(1, 1, 1); // per-frame scratch (no allocations)
  const PAPI_W = new THREE.Color(3.2, 3.2, 3), PAPI_R = new THREE.Color(3.6, 0.25, 0.2);
  const api = {
    inCloud: 0,
    // Per-frame: clouds drift and sort, boats bob, socks swing. cam = camera position.
    update(dt, time, cam, wind) {
      windT += dt; frame++;
      const drift = 5 + Math.abs(wind) * 0.6;
      let inC = 0;
      for (const c of clouds) {
        c.x += drift * dt; if (c.x > 2700) c.x -= 5400;
        const dx = (cam.x - c.x) / c.rx, dy = (cam.y - c.y) / c.ry, dz = (cam.z - c.z) / c.rz;
        inC = Math.max(inC, 1 - Math.hypot(dx, dy, dz));
      }
      api.inCloud = Math.max(0, inC);
      if (s.scene.fog) { CU.uFogColor.value.copy(s.scene.fog.color); CU.uFogNear.value = s.scene.fog.near; CU.uFogFar.value = s.scene.fog.far * 1.3; }
      for (let i = 0; i < NP; i++) { const p = puffs[i], x = p.c.x + p.ox - cam.x, y = p.c.y + p.oy - cam.y, z = p.c.z + p.oz - cam.z; dist[i] = x * x + y * y + z * z; }
      if (frame % 3 === 1) order.sort((a, b) => dist[b] - dist[a]);
      const P = iPos.array, D = iData.array;
      for (let k = 0; k < NP; k++) {
        const p = puffs[order[k]];
        P[k * 3] = p.c.x + p.ox; P[k * 3 + 1] = p.c.y + p.oy; P[k * 3 + 2] = p.c.z + p.oz;
        D[k * 4] = p.size; D[k * 4 + 1] = p.shade; D[k * 4 + 2] = p.rot + time * 0.01; D[k * 4 + 3] = p.alpha;
      }
      iPos.needsUpdate = iData.needsUpdate = true;
      boats.forEach((b, i) => {
        bq.setFromEuler(be.set(Math.sin(time * 0.9 + b.ph) * 0.06, b.yaw, Math.sin(time * 0.7 + b.ph) * 0.1 - 0.12));
        boatMesh.setMatrixAt(i, bm.compose(bp.set(b.x, Math.sin(time * 1.1 + b.ph) * 0.25, b.z), bq, ONE));
      });
      boatMesh.instanceMatrix.needsUpdate = true;
      for (const sk of sockMeshes) { sk.rotation.y = wind ? 0 : 0.6 + Math.sin(time * 0.8) * 0.25; sk.rotation.z = -0.35 - Math.sin(time * 3.1) * 0.05 + (wind ? 0.25 : 0); }
    },
    // PAPI lights: red when below ~3 degrees on approach, white above.
    papi(px, py, pz) {
      papis.forEach((pp, i) => {
        const dx = pp.pos.x - px, dz = pp.pos.z - pz, along = (dx * Math.sin(pp.rw.yaw) + dz * Math.cos(pp.rw.yaw)) * pp.dir;
        const ang = along > 0 ? Math.atan2(py - pp.pos.y, Math.hypot(dx, dz)) * 57.3 : 0;
        const white = ang > 2.5 + pp.k * 0.33;
        papiMesh.setColorAt(i, white ? PAPI_W : PAPI_R);
      });
      papiMesh.instanceColor.needsUpdate = true;
    },
    dispose() { cleanups.forEach((f) => f()); },
  };
  return api;
}
