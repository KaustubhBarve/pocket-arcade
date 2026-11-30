// Arena Strike building blocks: geometry merge, a small procedural PBR texture baker, a world-space (triplanar-style)
// UV material for instanced walls, rounded boxes, limbs and extruded side profiles. Everything is generated in code.
import { THREE } from '../../lib/scene3d.js';

// ---------- noise ----------
export function hash(x, y, seed = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed + 1, 982451653);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function vnoise(u, v, fx, fy, seed = 0) {
  const x = u * fx, y = v * fy, ix = Math.floor(x), iy = Math.floor(y);
  let tx = x - ix, ty = y - iy; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
  const x0 = ((ix % fx) + fx) % fx, y0 = ((iy % fy) + fy) % fy, x1 = (x0 + 1) % fx, y1 = (y0 + 1) % fy;
  const a = hash(x0, y0, seed), b = hash(x1, y0, seed), c = hash(x0, y1, seed), d = hash(x1, y1, seed);
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}
export function fbm(u, v, f, oct, seed = 0) {
  let s = 0, a = 0.5, n = 0;
  for (let o = 0; o < oct; o++) { s += a * vnoise(u, v, f, f, seed + o * 17); n += a; f *= 2; a *= 0.5; }
  return s / n;
}
export const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const rgb = (c) => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];

// ---------- texture baker ----------
// px(u, v, o) sets o.c [r,g,b] 0..1, o.h height, o.ro roughness, o.a alpha, o.e [r,g,b] emissive. Canvases cached per page.
const bakes = new Map();
export function bakeTex(s, key, size, px, { normal = 2, repeat = [1, 1], emissive = false } = {}) {
  let cv = bakes.get(key);
  if (!cv) {
    const n = size, H = new Float32Array(n * n), mk = () => { const c = document.createElement('canvas'); c.width = c.height = n; return c; };
    cv = { map: mk(), normalMap: mk(), roughnessMap: mk() };
    if (emissive) cv.emissiveMap = mk();
    const img = {}; for (const k in cv) img[k] = cv[k].getContext('2d').createImageData(n, n);
    const o = {};
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = y * n + x, j = i * 4;
      o.c = [1, 1, 1]; o.h = 0; o.ro = 0.8; o.a = 1; o.e = null;
      px((x + 0.5) / n, (y + 0.5) / n, o);
      H[i] = o.h;
      const m = img.map.data; m[j] = o.c[0] * 255; m[j + 1] = o.c[1] * 255; m[j + 2] = o.c[2] * 255; m[j + 3] = o.a * 255;
      const r = img.roughnessMap.data; r[j] = r[j + 1] = r[j + 2] = o.ro * 255; r[j + 3] = 255;
      if (emissive) { const e = img.emissiveMap.data, ee = o.e || [0, 0, 0]; e[j] = ee[0] * 255; e[j + 1] = ee[1] * 255; e[j + 2] = ee[2] * 255; e[j + 3] = 255; }
    }
    const st = normal * (n / 256), nd = img.normalMap.data, at = (x, y) => H[((y + n) % n) * n + ((x + n) % n)];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const gx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
      const gy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
      let nx = -gx * st * 0.125, ny = gy * st * 0.125; const il = 1 / Math.hypot(nx, ny, 1); nx *= il; ny *= il;
      const j = (y * n + x) * 4;
      nd[j] = (nx * 0.5 + 0.5) * 255; nd[j + 1] = (ny * 0.5 + 0.5) * 255; nd[j + 2] = (il * 0.5 + 0.5) * 255; nd[j + 3] = 255;
    }
    for (const k in cv) cv[k].getContext('2d').putImageData(img[k], 0, 0);
    bakes.set(key, cv);
  }
  const out = {};
  for (const k in cv) {
    const t = new THREE.CanvasTexture(cv[k]);
    t.colorSpace = k === 'map' || k === 'emissiveMap' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]);
    t.anisotropy = Math.min(8, s.renderer.capabilities.getMaxAnisotropy());
    out[k] = s.track(t);
  }
  return out;
}

// ---------- world material ----------
// One shader family for (almost) everything in the arena, so a map compiles a handful of programs instead of dozens:
// always map + normalMap + roughnessMap (neutral 1x1 stand-ins when a surface has none), vertex colours and instance
// colours. tp > 0 samples the maps in world metres x tp (top faces xz, sides xy / zy) so instanced boxes of any size tile;
// tp = 0 keeps the mesh UVs. ao darkens the first metre of wall height; roof paints top faces dark and unlit.
const neutrals = new WeakMap();
function neutral(s) {
  if (!neutrals.has(s)) {
    const t = (r, g, b, cs) => { const d = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1); d.colorSpace = cs; d.needsUpdate = true; return s.track(d); };
    neutrals.set(s, { map: t(255, 255, 255, THREE.SRGBColorSpace), normalMap: t(128, 128, 255, THREE.NoColorSpace), roughnessMap: t(255, 255, 255, THREE.NoColorSpace) });
  }
  return neutrals.get(s);
}
// lambert: cheap diffuse-only variant for the distant skyline (no normal / roughness maps).
export function triMat(s, P, { tp = 0, ao = 0, roof = 0, roofColor = 0x1c1e22, lambert = false } = {}) {
  const N = neutral(s);
  const m = lambert
    ? new THREE.MeshLambertMaterial({ vertexColors: true, color: P.color, map: P.map || N.map, emissive: P.emissive, emissiveMap: P.emissiveMap, emissiveIntensity: P.emissiveIntensity })
    : new THREE.MeshStandardMaterial({ vertexColors: true, ...P, map: P.map || N.map, normalMap: P.normalMap || N.normalMap, roughnessMap: P.roughnessMap || N.roughnessMap });
  const U = { uTp: { value: tp }, uAo: { value: ao }, uRoof: { value: roof }, uRoofC: { value: new THREE.Color(roofColor) } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'uniform float uTp;\nvarying vec3 vTpW;\nvarying float vTpTop;\n' + sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
      #ifdef USE_INSTANCING
        vec4 tpW = modelMatrix * instanceMatrix * vec4(position, 1.0);
      #else
        vec4 tpW = modelMatrix * vec4(position, 1.0);
      #endif
      vTpW = tpW.xyz; vTpTop = normal.y;
      if (uTp > 0.0) {
        vec3 tpN = abs(normal);
        vec2 tpUv = (tpN.y > 0.5 ? tpW.xz : (tpN.x > 0.5 ? tpW.zy : tpW.xy)) * uTp;
        vMapUv = (mapTransform * vec3(tpUv, 1.0)).xy;
        #ifdef USE_NORMALMAP
          vNormalMapUv = (normalMapTransform * vec3(tpUv, 1.0)).xy;
        #endif
        #ifdef USE_ROUGHNESSMAP
          vRoughnessMapUv = (roughnessMapTransform * vec3(tpUv, 1.0)).xy;
        #endif
        #ifdef USE_EMISSIVEMAP
          vEmissiveMapUv = (emissiveMapTransform * vec3(tpUv, 1.0)).xy;
        #endif
      }`);
    sh.fragmentShader = 'uniform float uAo, uRoof;\nuniform vec3 uRoofC;\nvarying vec3 vTpW;\nvarying float vTpTop;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        float tpTop = step(0.5, vTpTop) * uRoof;
        diffuseColor.rgb *= mix(1.0 - uAo, 1.0, smoothstep(0.0, 1.2, vTpW.y));
        diffuseColor.rgb = mix(diffuseColor.rgb, uRoofC, tpTop);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= 1.0 - step(0.5, vTpTop) * uRoof;');
  };
  m.customProgramCacheKey = () => 'striketp';
  return s.track(m);
}
// Adds a white vertex-colour attribute when a geometry has none (the world material always reads vertex colours).
export function colorize(g) {
  if (!g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
  return g;
}

// ---------- geometry ----------
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
// parts: [{ geo, pos, rot (euler xyz), q (Quaternion), scl (number | [x,y,z]), color, tint (0..1) }] -> one geometry with color + aTint.
export function merge(parts) {
  let n = 0;
  const gs = parts.map((pt) => {
    const g = pt.geo.index ? pt.geo.toNonIndexed() : pt.geo.clone();
    const sc = pt.scl ?? 1;
    _m.compose(_p.set(...(pt.pos || [0, 0, 0])), pt.q || _q.setFromEuler(_e.set(...(pt.rot || [0, 0, 0]))), typeof sc === 'number' ? _s.setScalar(sc) : _s.set(...sc));
    g.applyMatrix4(_m);
    n += g.attributes.position.count;
    return g;
  });
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), UV = new Float32Array(n * 2), C = new Float32Array(n * 3), T = new Float32Array(n);
  let o = 0;
  gs.forEach((g, k) => {
    const pa = g.attributes.position, na = g.attributes.normal, ua = g.attributes.uv;
    _c.set(parts[k].color ?? 0xffffff);
    for (let i = 0; i < pa.count; i++, o++) {
      P[o * 3] = pa.getX(i); P[o * 3 + 1] = pa.getY(i); P[o * 3 + 2] = pa.getZ(i);
      N[o * 3] = na.getX(i); N[o * 3 + 1] = na.getY(i); N[o * 3 + 2] = na.getZ(i);
      if (ua) { UV[o * 2] = ua.getX(i); UV[o * 2 + 1] = ua.getY(i); }
      C[o * 3] = _c.r; C[o * 3 + 1] = _c.g; C[o * 3 + 2] = _c.b; T[o] = parts[k].tint || 0;
    }
    g.dispose();
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
  out.setAttribute('color', new THREE.BufferAttribute(C, 3));
  out.setAttribute('aTint', new THREE.BufferAttribute(T, 1));
  out.computeBoundingSphere();
  return out;
}

// Rounded box centred on the origin.
export function rbox(w, h, d, r = 0.02, seg = 2) {
  r = Math.min(r, w / 2.2, h / 2.2, d / 2.2);
  const iw = w / 2 - r, ih = h / 2 - r, k = Math.min(iw, ih) * 0.35, sh = new THREE.Shape();
  sh.moveTo(-iw + k, -ih); sh.lineTo(iw - k, -ih); sh.quadraticCurveTo(iw, -ih, iw, -ih + k); sh.lineTo(iw, ih - k);
  sh.quadraticCurveTo(iw, ih, iw - k, ih); sh.lineTo(-iw + k, ih); sh.quadraticCurveTo(-iw, ih, -iw, ih - k); sh.lineTo(-iw, -ih + k);
  sh.quadraticCurveTo(-iw, -ih, -iw + k, -ih);
  const g = new THREE.ExtrudeGeometry(sh, { depth: Math.max(0.001, d - 2 * r), bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: seg, curveSegments: 3 });
  g.translate(0, 0, -(d - 2 * r) / 2);
  return g;
}

// Side profile (points [forward, up] in metres) extruded to `width`, facing -Z, centred on x.
export function profile(pts, width, bevel = 0.004) {
  const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const depth = Math.max(0.001, width - 2 * bevel);
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 2, curveSegments: 4 });
  g.rotateY(Math.PI / 2);
  g.translate(-depth / 2, 0, 0);
  return g;
}

// A cylinder/capsule part from point a to point b (arrays). capsule: rounded ends.
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
export function limb(a, b, r, { capsule = true, seg = 8, color, tint, r2 } = {}) {
  _a.set(...a); _b.set(...b);
  const len = _a.distanceTo(_b);
  const geo = capsule ? new THREE.CapsuleGeometry(r, Math.max(0.001, len), 3, seg) : new THREE.CylinderGeometry(r2 ?? r, r, len, seg);
  const q = new THREE.Quaternion().setFromUnitVectors(UP, _b.clone().sub(_a).normalize());
  return { geo, pos: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], q, color, tint };
}

// Cylinder along -Z (gun barrels, scopes) from z0 to z1 (z0 > z1 for forward), centred on (x, y).
export function tube(x, y, z0, z1, r, { seg = 14, color, r2 } = {}) {
  const geo = new THREE.CylinderGeometry(r2 ?? r, r, Math.abs(z1 - z0), seg);
  return { geo, pos: [x, y, (z0 + z1) / 2], rot: [Math.PI / 2, 0, 0], color };
}
export const box = (w, h, d, x, y, z, color, rot) => ({ geo: new THREE.BoxGeometry(w, h, d), pos: [x, y, z], rot, color });
