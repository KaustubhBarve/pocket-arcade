// Camera feel: trauma-based shake (smooth noise), FOV kick, hit-stop / slow-mo time scale, spring follow for chase cams.
//
//   const cam = createCamFx(s, { angle: 0.05, offset: 0.3, freq: 16 });  // sets s.camfx; s.render() applies it
//   cam.shake(0.4)        add trauma (0..1); shake = trauma^2, decays by itself (~1 s from full)
//   cam.kick(6)           FOV kick in degrees that springs back (boost, landing, big hit)
//   cam.hitStop(0.06)     freeze game time briefly;   cam.slowMo(0.8, 0.3) slow time then ease back
//   cam.timeScale         multiply your game dt by this (1 normally)
//   cam.update(realDt)    once per frame with the real (unscaled) dt
//   cam.apply() / cam.restore()  only if you call renderer.render yourself instead of s.render()
//   springFollow(current, target, velocity, smoothTime, dt)  critically damped follow for Vector3s (chase cameras)

function smooth1D(t, seed) { // value noise in -1..1, smooth in t
  const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f);
  const h = (n) => { const x = Math.sin((n + seed * 157.31) * 12.9898) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; };
  return h(i) + (h(i + 1) - h(i)) * u;
}

export function createCamFx(s, { angle = 0.05, offset = 0.3, freq = 16 } = {}) {
  const cam = s.camera;
  let trauma = 0, t = 0, kickV = 0, kickX = 0, stop = 0, slowT = 0, slowDur = 0, slowK = 1;
  let saved = null;
  const pos = cam.position.clone(), quat = cam.quaternion.clone();
  const fx = {
    get trauma() { return trauma; },
    get timeScale() {
      if (stop > 0) return 0;
      return slowT > 0 ? slowK + (1 - slowK) * (1 - slowT / slowDur) ** 2 : 1;
    },
    shake(amount) { trauma = Math.min(1, trauma + amount); },
    kick(deg) { kickV += deg * 14; },
    hitStop(sec = 0.06) { stop = Math.max(stop, sec); },
    slowMo(sec = 0.8, scale = 0.3) { slowT = slowDur = sec; slowK = scale; },
    update(dt) {
      dt = Math.max(0, dt);
      t += dt; stop = Math.max(0, stop - dt); slowT = Math.max(0, slowT - dt);
      trauma = Math.max(0, trauma - dt * 1.1);
      kickV += (-kickX * 180 - kickV * 18) * dt; kickX += kickV * dt; // damped spring back to 0
    },
    apply() {
      const k = trauma * trauma;
      saved = { fov: cam.fov };
      pos.copy(cam.position); quat.copy(cam.quaternion);
      if (k > 0.0001) {
        const n = t * freq;
        cam.translateX(smooth1D(n, 1) * offset * k); cam.translateY(smooth1D(n, 2) * offset * k);
        cam.rotateX(smooth1D(n, 3) * angle * k); cam.rotateY(smooth1D(n, 4) * angle * k); cam.rotateZ(smooth1D(n, 5) * angle * k * 0.6);
      }
      if (Math.abs(kickX) > 0.01) { cam.fov += kickX; cam.updateProjectionMatrix(); }
    },
    restore() {
      if (!saved) return;
      cam.position.copy(pos); cam.quaternion.copy(quat);
      if (cam.fov !== saved.fov) { cam.fov = saved.fov; cam.updateProjectionMatrix(); }
      saved = null;
    },
  };
  s.camfx = fx;
  return fx;
}

// Critically damped spring (no overshoot): moves `current` toward `target`, reaching it in about `smoothTime` seconds.
export function springFollow(current, target, velocity, smoothTime, dt) {
  const w = 2 / Math.max(1e-4, smoothTime), x = w * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  for (const k of ['x', 'y', 'z']) {
    const c = current[k] - target[k], tmp = (velocity[k] + w * c) * dt;
    velocity[k] = (velocity[k] - w * tmp) * e;
    current[k] = target[k] + (c + tmp) * e;
  }
  return current;
}
