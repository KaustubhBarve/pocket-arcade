// Fixed-step game loop: physics at 60 Hz regardless of screen refresh rate (R4.4).
export const STEP = 1 / 60;

export function createStepper(fixedUpdate, step = STEP) {
  let acc = 0;
  return {
    advance(dt) {
      acc += Math.min(dt, 0.05); // clamp to 50 ms so a stall never explodes the sim
      while (acc >= step) { fixedUpdate(step); acc -= step; }
      return acc / step; // interpolation alpha
    },
  };
}

export function startLoop({ fixedUpdate = () => {}, update = () => {}, render = () => {} }) {
  const stepper = createStepper(fixedUpdate);
  let last = performance.now(), raf = 0, paused = false, stopped = false;
  function frame(now) {
    if (stopped) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.max(0, Math.min((now - last) / 1000, 0.05)); // rAF time can predate `last` on the first frame
    last = now;
    if (!paused) { const a = stepper.advance(dt); update(dt); render(a); }
  }
  raf = requestAnimationFrame(frame);
  return {
    pause() { paused = true; },
    resume() { paused = false; last = performance.now(); },
    get paused() { return paused; },
    stop() { stopped = true; cancelAnimationFrame(raf); },
  };
}
