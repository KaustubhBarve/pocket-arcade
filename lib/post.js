// Post-processing for 3D games: HDR scene target (MSAA), mip-chain bloom, ACES + colour grade composite, adaptive quality.
//
// Usually created for you: createScene(container, { post: { ...preset } }) then call s.render() each frame.
//   const post = createPost(s, opts)      opts (all optional):
//     bloom:   { strength: 0.6, threshold: 1.1, radius: 0.75 } | false
//     grade:   { saturation: 1.08, contrast: 1.06, warmth: 0, lift: 0 | [r,g,b], gain: 1 | [r,g,b] }
//     exposure: 1.15, vignette: 0.35 (0..1), grain: 0.018, aberration: 1 (chromatic split at full speed)
//     quality: 'high' | 'mid' | 'low' (start tier and ceiling), adaptive: true
//   post.render(scene, camera)   draw a frame (scene -> HDR target -> bloom -> tonemapped screen)
//   post.set(opts)               change any preset value at runtime (same shape as above)
//   post.setSpeed(0..1)          radial speed blur + chromatic aberration (0 = off, costs nothing)
//   post.flash(color, strength)  full-screen flash that fades out in ~0.3 s (hits, explosions)
//   post.quality                 current tier name (read-only); post.onQuality(fn) is called on tier change
//   post.resetQuality()          back to the start tier with a fresh warm-up (call at the start of each run)
//   post.setSize() / dispose()   called by createScene's resize / dispose
// Tiers: high = DPR<=2 + MSAA4 + 5-level bloom from 1/4 res; mid = DPR<=1.5 + MSAA4 + 4 levels from 1/8;
// low = DPR 1, no MSAA, 3 levels from 1/8. Governor (createGovernor below): judges the MEDIAN frame time over a
// rolling 3 s window, so isolated stalls (shader warm-up, GC) never count; ignores the first 3 s after start, resize,
// tier change, tab return or a >1 s gap; drops a tier when the median is over 20 ms, climbs back after 5 s with
// the median at or under 17.2 ms (a 60 Hz panel is vsync-locked at 16.7 ms), waiting 2x longer per earlier failure.
import * as THREE from './vendor/three.module.js';

const TIERS = {
  high: { dpr: 2, samples: 4, start: 2, levels: 5 },
  mid: { dpr: 1.5, samples: 4, start: 3, levels: 4 },
  low: { dpr: 1, samples: 0, start: 3, levels: 3 },
};
const ORDER = ['low', 'mid', 'high'];

// Pure frame-time governor: feed frame(dtMs) every frame, read .tier (0 low .. 2 high). Unit-tested in tests/unit/post.test.js.
export function createGovernor({ start = 2, max = start, warmMs = 3000, windowMs = 3000, downMs = 20, upMs = 17.2, upHoldMs = 5000 } = {}) {
  const fails = [0, 0, 0];
  let tier = start, warm = warmMs, upTime = 0, total = 0;
  const win = [];
  const g = {
    get tier() { return tier; },
    warmup() { warm = warmMs; win.length = 0; total = 0; upTime = 0; },
    reset() { tier = start; g.warmup(); },
    frame(dt) { // returns true when the tier changed
      if (!(dt >= 0) || dt > 1000) { g.warmup(); return false; } // paused, hidden or resumed: start over
      if (warm > 0) { warm -= dt; return false; }
      win.push(dt); total += dt;
      while (total - win[0] > windowMs) total -= win.shift();
      if (total < windowMs * 0.9) return false;
      const med = win.slice().sort((a, b) => a - b)[win.length >> 1];
      if (med > downMs && tier > 0) { fails[tier]++; tier--; g.warmup(); return true; }
      if (med <= upMs && tier < max) {
        upTime += dt;
        if (upTime > upHoldMs * 2 ** fails[tier + 1]) { tier++; g.warmup(); return true; }
      } else upTime = 0;
      return false;
    },
  };
  return g;
}

const VERT = 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';

// 13-tap downsample (dual box filter). PREFILTER adds a soft-knee bright pass and clamps fireflies.
const DOWN = `uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold, uKnee; varying vec2 vUv;
vec3 s(float x, float y) { return texture2D(tSrc, vUv + vec2(x, y) * uTexel).rgb; }
void main() {
  vec3 c = s(0., 0.) * 0.125 + (s(-2., 2.) + s(2., 2.) + s(-2., -2.) + s(2., -2.)) * 0.03125
    + (s(0., 2.) + s(-2., 0.) + s(2., 0.) + s(0., -2.)) * 0.0625 + (s(-1., 1.) + s(1., 1.) + s(-1., -1.) + s(1., -1.)) * 0.125;
#ifdef PREFILTER
  float br = max(c.r, max(c.g, c.b));
  float soft = clamp(br - uThreshold + uKnee, 0., 2. * uKnee); soft = soft * soft / (4. * uKnee + 1e-4);
  c *= max(soft, br - uThreshold) / max(br, 1e-4);
  c = min(c, vec3(40.));
#endif
  gl_FragColor = vec4(c, 1.);
}`;

// 9-tap tent upsample of the smaller level, added onto this level's downsample.
const UP = `uniform sampler2D tSrc, tBase; uniform vec2 uTexel; uniform float uRadius; varying vec2 vUv;
vec3 s(float x, float y) { return texture2D(tSrc, vUv + vec2(x, y) * uTexel).rgb; }
void main() {
  vec3 u = (s(-1., 1.) + s(1., 1.) + s(-1., -1.) + s(1., -1.) + 2. * (s(0., 1.) + s(-1., 0.) + s(1., 0.) + s(0., -1.)) + 4. * s(0., 0.)) / 16.;
  gl_FragColor = vec4(texture2D(tBase, vUv).rgb + u * uRadius, 1.);
}`;

const COMPOSITE = `uniform sampler2D tScene, tBloom; uniform float uBloom, uExposure, uSat, uCon, uWarm, uVig, uGrain, uTime, uSpeed, uCA, uAspect;
uniform vec3 uFlash, uLift, uGain; varying vec2 vUv;
vec3 rrt(vec3 v) { return (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081); }
vec3 aces(vec3 c) {
  c = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * c;
  c = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * rrt(c);
  return clamp(c, 0., 1.);
}
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(0.41666)) - 0.055, step(0.0031308, c)); }
void main() {
  vec2 d = vUv - 0.5;
  vec3 c;
  if (uSpeed > 0.001) {
    vec2 o = d * uSpeed * 0.022 * smoothstep(0.08, 0.6, length(d));
    float j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453); // dithered taps: smooth streaks, no ghost copies
    c = vec3(texture2D(tScene, vUv + o * 0.5 * uCA).r, texture2D(tScene, vUv).g, texture2D(tScene, vUv - o * 0.5 * uCA).b);
    c += texture2D(tScene, vUv - o * (0.5 + j)).rgb + texture2D(tScene, vUv - o * (1.5 + j)).rgb + texture2D(tScene, vUv - o * (2.5 + j)).rgb;
    c *= 0.25;
  } else c = texture2D(tScene, vUv).rgb;
  c += texture2D(tBloom, vUv).rgb * uBloom;
  c = aces(c * uExposure);
  c *= vec3(1. + uWarm * 0.08, 1. + uWarm * 0.01, 1. - uWarm * 0.09);
  c = max(mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uSat), 0.);
  c = srgb(clamp(c, 0., 1.));
  c = clamp((c - 0.5) * uCon + 0.5, 0., 1.);
  c = c * uGain + uLift * (1. - c);
  c *= 1. - uVig * smoothstep(0.25, 0.85, length(d * vec2(uAspect, 1.)) / max(uAspect, 1.) * 1.35);
  c += uFlash * (1. - c);
  c += (fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 97.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * uGrain;
  gl_FragColor = vec4(c, 1.);
}`;

const vec3Of = (v) => (Array.isArray(v) ? new THREE.Vector3(...v) : new THREE.Vector3(v, v, v));

export function createPost(s, opts = {}) {
  const { renderer } = s;
  const cfg = {
    bloom: { strength: 0.6, threshold: 1.1, radius: 0.75 },
    grade: { saturation: 1.08, contrast: 1.06, warmth: 0, lift: 0, gain: 1 },
    exposure: 1.15, vignette: 0.35, grain: 0.018, aberration: 1, quality: 'high', adaptive: true,
  };
  const ext = renderer.extensions;
  const hdrType = ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float') ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const quad = new THREE.Mesh(tri);
  quad.frustumCulled = false;
  const qScene = new THREE.Scene(); qScene.add(quad);
  const qCam = new THREE.OrthographicCamera();
  const mk = (frag, uniforms, defines) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, defines: defines || {}, depthTest: false, depthWrite: false, toneMapped: false });
  const pre = mk(DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1 }, uKnee: { value: 0.5 } }, { PREFILTER: 1 });
  const down = mk(DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 0 }, uKnee: { value: 0 } });
  const up = mk(UP, { tSrc: { value: null }, tBase: { value: null }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 0.75 } });
  const U = {
    tScene: { value: null }, tBloom: { value: null }, uBloom: { value: 0 }, uExposure: { value: 1 }, uSat: { value: 1 }, uCon: { value: 1 },
    uWarm: { value: 0 }, uVig: { value: 0 }, uGrain: { value: 0 }, uTime: { value: 0 }, uSpeed: { value: 0 }, uCA: { value: 1 }, uAspect: { value: 1 },
    uFlash: { value: new THREE.Vector3() }, uLift: { value: new THREE.Vector3() }, uGain: { value: new THREE.Vector3(1, 1, 1) },
  };
  const comp = mk(COMPOSITE, U);
  const black = new THREE.DataTexture(new Uint8Array(4), 1, 1); black.needsUpdate = true;

  let tierI = ORDER.indexOf(cfg.quality), sceneRT = null, downs = [], ups = [];
  let gov = createGovernor({ start: tierI });
  const listeners = [], size = new THREE.Vector2();
  const rtOpts = { type: hdrType, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };

  function build() {
    const t = TIERS[ORDER[tierI]];
    renderer.getDrawingBufferSize(size);
    const w = Math.max(1, size.x), h = Math.max(1, size.y);
    if (!sceneRT || sceneRT.samples !== t.samples) {
      if (sceneRT) sceneRT.dispose();
      sceneRT = new THREE.WebGLRenderTarget(w, h, { ...rtOpts, depthBuffer: true, samples: t.samples });
    } else sceneRT.setSize(w, h);
    downs.forEach((r) => r.dispose()); ups.forEach((r) => r.dispose());
    downs = []; ups = [];
    if (!cfg.bloom) return;
    for (let i = 0; i < t.levels; i++) {
      const lw = Math.max(1, w >> (t.start + i)), lh = Math.max(1, h >> (t.start + i));
      downs.push(new THREE.WebGLRenderTarget(lw, lh, rtOpts));
      if (i < t.levels - 1) ups.push(new THREE.WebGLRenderTarget(lw, lh, rtOpts));
    }
  }

  function setTier(i) {
    tierI = i;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, TIERS[ORDER[i]].dpr));
    s.resize();
    setSize();
    listeners.forEach((fn) => fn(ORDER[i]));
  }

  function set(o = {}) {
    if (o.bloom !== undefined) cfg.bloom = o.bloom && { ...(cfg.bloom || { strength: 0.6, threshold: 1.1, radius: 0.75 }), ...o.bloom };
    if (o.grade) cfg.grade = { ...cfg.grade, ...o.grade };
    for (const k of ['exposure', 'vignette', 'grain', 'aberration', 'adaptive']) if (o[k] !== undefined) cfg[k] = o[k];
    if (o.quality) { tierI = ORDER.indexOf(o.quality); gov = createGovernor({ start: tierI }); }
    const g = cfg.grade;
    U.uExposure.value = cfg.exposure / 0.6; // same exposure scale as three's ACESFilmicToneMapping
    U.uSat.value = g.saturation; U.uCon.value = g.contrast; U.uWarm.value = g.warmth;
    U.uLift.value.copy(vec3Of(g.lift)); U.uGain.value.copy(vec3Of(g.gain));
    U.uVig.value = cfg.vignette; U.uGrain.value = cfg.grain; U.uCA.value = cfg.aberration;
    if (cfg.bloom) { pre.uniforms.uThreshold.value = cfg.bloom.threshold; pre.uniforms.uKnee.value = Math.max(0.05, cfg.bloom.threshold * 0.5); up.uniforms.uRadius.value = cfg.bloom.radius; }
    if (sceneRT && o.quality) setTier(tierI); else if (sceneRT && o.bloom !== undefined) build();
  }

  function setSize() { build(); U.uAspect.value = size.x / Math.max(1, size.y); gov.warmup(); }

  function pass(mat, target) { quad.material = mat; renderer.setRenderTarget(target); renderer.render(qScene, qCam); }

  let last = 0, flashK = 0;
  const flashC = new THREE.Vector3();
  function govern(now) {
    const dt = last ? now - last : 16.7; last = now;
    if (cfg.adaptive && gov.frame(dt)) setTier(gov.tier);
    return Math.min(dt, 100);
  }
  const onVis = () => { if (!document.hidden) { gov.warmup(); last = 0; } };
  document.addEventListener('visibilitychange', onVis);

  set(opts);
  setTier(tierI);

  return {
    get quality() { return ORDER[tierI]; },
    get target() { return sceneRT; },
    onQuality(fn) { listeners.push(fn); fn(ORDER[tierI]); },
    resetQuality() { gov.reset(); if (gov.tier !== tierI) setTier(gov.tier); },
    set,
    setSize,
    setSpeed(v) { U.uSpeed.value = Math.max(0, Math.min(1, v)); },
    flash(color = 0xffffff, strength = 0.6) {
      const c = new THREE.Color(color);
      flashC.set(c.r, c.g, c.b).multiplyScalar(strength); flashK = 1;
    },
    render(scene, camera) {
      const now = performance.now(), dt = govern(now) / 1000;
      flashK *= Math.exp(-Math.min(dt, 0.1) * 9);
      U.uFlash.value.copy(flashC).multiplyScalar(flashK > 0.01 ? flashK : 0);
      U.uTime.value = (now / 1000) % 100;
      renderer.info.autoReset = false; renderer.info.reset(); // count the whole frame, not just the last pass
      renderer.setRenderTarget(sceneRT);
      renderer.render(scene, camera);
      let bloomTex = black;
      if (cfg.bloom && downs.length) {
        const st = TIERS[ORDER[tierI]].start;
        pre.uniforms.tSrc.value = sceneRT.texture;
        pre.uniforms.uTexel.value.set(2 ** (st - 1) / sceneRT.width, 2 ** (st - 1) / sceneRT.height);
        pass(pre, downs[0]);
        for (let i = 1; i < downs.length; i++) {
          down.uniforms.tSrc.value = downs[i - 1].texture;
          down.uniforms.uTexel.value.set(1 / downs[i - 1].width, 1 / downs[i - 1].height);
          pass(down, downs[i]);
        }
        let src = downs[downs.length - 1];
        for (let i = ups.length - 1; i >= 0; i--) {
          up.uniforms.tSrc.value = src.texture; up.uniforms.tBase.value = downs[i].texture;
          up.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
          pass(up, ups[i]); src = ups[i];
        }
        bloomTex = src.texture;
      }
      U.tScene.value = sceneRT.texture; U.tBloom.value = bloomTex;
      U.uBloom.value = cfg.bloom ? cfg.bloom.strength / downs.length : 0;
      pass(comp, null);
    },
    dispose() {
      [sceneRT, ...downs, ...ups, pre, down, up, comp, tri, black].forEach((x) => x && x.dispose());
      renderer.info.autoReset = true;
      document.removeEventListener('visibilitychange', onVis);
    },
  };
}
