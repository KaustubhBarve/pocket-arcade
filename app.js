// Shell: menu, hash router (#/ and #/game/<id>), mount/unmount, pause menu, orientation, visibility, updates.
import { GAMES } from './games/registry.js';
import { createStorage } from './storage.js';

const store = createStorage();
const $ = (s) => document.querySelector(s);
const menu = $('#menu'), gameEl = $('#game'), stage = $('#stage');
let current = null; // { meta, inst }
let quitting = false;
let pausedByShell = false;

// ---------- Menu ----------
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const fmt = (n) => Number(n).toLocaleString();
const phone = (o) => `<svg class="ori ${o}" viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="1.5" width="11" height="21" rx="2.5"/><path d="M10.5 19h3"/></svg>`;
const oriText = (o) => (o === 'portrait' ? 'Upright' : 'Sideways');
// Art rendered from the game (thumbs/, tools/make-thumbs.mjs); the drawn SVG icon replaces it if it fails to load.
const art = (g, large) => `<span class="art"><img src="thumbs/${g.id}${large ? '-hero' : ''}.webp" alt="" decoding="async"></span>`;
let launchFrom = null; // { rect, src } of the tapped card: the zoom transition starts there
const big = {}; // id -> decoded full-size art (same crop as the tile), used by the zoom once ready
let menuTok = 0;

async function renderMenu() {
  const tok = ++menuTok, grid = document.createElement('div');
  // Hero: the last game played, otherwise a daily pick. It is that game's tile, so no game shows twice.
  const last = GAMES.find((g) => g.id === store.get('last', null));
  const hero = last || GAMES[Math.floor(Date.now() / 864e5) % GAMES.length];
  grid.innerHTML = [hero, ...GAMES.filter((g) => g !== hero)].map((g, i, all) => {
    const best = store.getBest(g.id), label = `${g.name}, ${g.genre}, played ${oriText(g.orientation).toLowerCase()}${best != null ? `, best ${best}` : ''}`;
    // Orientation chip only where it is the exception (upright games); the hero states it in words.
    const chip = g.orientation === 'portrait' ? `<span class="chip">${phone(g.orientation)}${oriText(g.orientation)}</span>` : '<span></span>';
    if (g === hero) return `<button class="tile hero" data-game="${g.id}" style="--accent:${g.accent}" aria-label="Play ${label}">${art(g, true)}
      <span class="hero-body"><span class="eyebrow">${last ? 'Jump back in' : 'Featured today'}</span><b class="title">${g.name}</b>
      <span class="label">${g.genre} · ${phone(g.orientation)} ${oriText(g.orientation)}</span>
      <span class="hero-foot"><span class="play">▶ Play</span>${best != null ? `<span class="best"><small class="eyebrow">Best</small><i>${fmt(best)}</i></span>` : ''}</span></span></button>`;
    return `<button class="tile" data-game="${g.id}" style="--accent:${g.accent}" aria-label="${label}">${art(g, i === all.length - 1)}
      <span class="tile-top">${chip}${best != null ? `<span class="best">★ ${fmt(best)}</span>` : ''}</span>
      <span class="tile-body"><b class="title">${g.name}</b><span class="label">${g.genre}</span></span><span class="play-badge" aria-hidden="true">▶</span></button>`;
  }).join('');
  grid.querySelectorAll('img').forEach((img) => img.addEventListener('error', () => img.replaceWith(Object.assign(document.createElement('span'), { innerHTML: GAMES.find((g) => g.id === img.closest('[data-game]').dataset.game).icon }).firstChild)));
  grid.querySelectorAll('[data-game]').forEach((b) => b.addEventListener('click', () => {
    const g = GAMES.find((x) => x.id === b.dataset.game), img = b.querySelector('img');
    launchFrom = reduceMotion.matches || !img?.complete ? null : { rect: b.getBoundingClientRect(), src: big[g.id] || img.currentSrc };
    enterFullscreen(g.orientation);
    location.hash = `#/game/${g.id}`;
  }));
  // Swap in once the art is decoded (no placeholder flash), then fade the grid up.
  await Promise.race([Promise.all([...grid.querySelectorAll('img')].map((i) => i.decode().catch(() => {}))), new Promise((r) => setTimeout(r, 400))]);
  if (tok !== menuTok) return;
  $('#grid').replaceChildren(...grid.children);
  if (!reduceMotion.matches) $('#grid').animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
  // Decode every full-size image while idle, so a launch zoom never waits on one.
  (window.requestIdleCallback || setTimeout)(() => GAMES.forEach((g) => {
    if (big[g.id]) return;
    const i = new Image(); i.src = `thumbs/${g.id}-hero.webp`;
    i.decode().then(() => { big[g.id] = i.src; }, () => {});
  }));
}

// Launch: the tapped card's image grows to full screen, then fades to the loading splash beneath it.
const ZOOM_MS = 380;
// Compositor-only: a full-screen image scaled down onto the card (transform) and clipped to its shape (clip-path).
function zoomIn({ rect: r, src }) {
  const z = document.createElement('img');
  z.className = 'launch-zoom'; z.src = src; z.alt = '';
  document.body.appendChild(z);
  const e = z.getBoundingClientRect(), W = e.width, H = e.height; // full screen, or a 16:9 band in portrait (see .launch-zoom)
  const k = Math.max(r.width / W, r.height / H), ix = (W - r.width / k) / 2, iy = (H - r.height / k) / 2;
  const grow = z.animate([
    { transform: `translate(${r.left + r.width / 2 - e.left - W / 2}px, ${r.top + r.height / 2 - e.top - H / 2}px) scale(${k})`, clipPath: `inset(${iy}px ${ix}px round ${16 / k}px)` },
    { transform: 'none', clipPath: 'inset(0px 0px round 0px)' }], { duration: ZOOM_MS, easing: 'cubic-bezier(.3,0,.2,1)', fill: 'forwards' });
  // resolves after the grow and the crossfade to the splash, so mounting the game cannot stall either
  return grow.finished.then(() => z.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' }).finished)
    .then(() => { z.remove(); return new Promise(requestAnimationFrame); });
}

function enterFullscreen(orientation) {
  // No requestFullscreen: Chrome answers it with an "exit full screen" notice that covers the bottom of the screen
  // (and the games' Play buttons). The installed app is already fullscreen via the manifest, so only the orientation
  // lock is tried; in a browser tab it fails quietly and the rotate overlay asks the player to turn the phone.
  Promise.resolve().then(() => screen.orientation?.lock?.(orientation === 'portrait' ? 'portrait' : 'landscape')).catch(() => {});
}

// ---------- Router ----------
async function route() {
  const m = location.hash.match(/^#\/game\/(\w+)/);
  if (m) {
    const meta = GAMES.find((g) => g.id === m[1]);
    if (meta) return openGame(meta);
  }
  closeGame();
}

async function openGame(meta) {
  if (current?.meta.id === meta.id) return;
  closeGame(false);
  gameEl.hidden = false;
  store.set('last', meta.id);
  // Zoom from the tapped tile: the menu stays under the growing image, then the game host takes over.
  let zoomed = null;
  if (launchFrom) {
    zoomed = zoomIn(launchFrom);
    launchFrom = null;
    menu.style.transformOrigin = `50% ${scrollY + innerHeight / 2}px`;
    menu.classList.add('receding'); // the menu sinks back while the card grows
    gameEl.classList.add('launching');
    setTimeout(() => { gameEl.classList.remove('launching'); if (current?.meta === meta) menu.hidden = true; }, ZOOM_MS);
  } else menu.hidden = true;
  history.pushState({ guard: 1 }, '', location.href); // back gesture lands here and opens the pause menu (R3.3)
  current = { meta, inst: null };
  gameEl.style.setProperty('--accent', meta.accent);
  const t0 = performance.now();
  await mount(meta, zoomed);
  await new Promise((r) => setTimeout(r, Math.max(0, SPLASH_MIN + 350 - (performance.now() - t0)))); // let the splash clear first
  if (current?.meta !== meta) return;
  // First launch: how-to, but never stacked on the rotate card; it waits until the phone is turned.
  pendingHowTo = !store.get(`howto:${meta.id}`, false);
  if (!checkOrientation() && pendingHowTo) { pendingHowTo = false; showHowTo(true); }
}

let splashTok = 0, pendingHowTo = false;
const SPLASH_MIN = 600; // ms: covers the launch zoom and its fade
function showSplash(meta) {
  const el = $('#loading');
  $('#splash-name').textContent = meta.name;
  $('#splash-genre').textContent = `${meta.genre} · best played ${oriText(meta.orientation).toLowerCase()}`;
  $('#splash-tip').textContent = meta.howTo[0];
  el.querySelector('.splash-bg').style.backgroundImage = `url(thumbs/${meta.id}-hero.webp)`;
  el.classList.remove('done');
  el.querySelector('.loadbar div').getAnimations().forEach((a) => a instanceof CSSAnimation || a.cancel()); // drop the last run's finish
  el.hidden = false;
  return ++splashTok;
}
function hideSplash(tok, t0) {
  // Stay up until the zoom has finished, then fill the bar and fade.
  setTimeout(() => {
    if (tok !== splashTok) return;
    const el = $('#loading'), bar = el.querySelector('.loadbar div');
    // finish the bar visibly, then fade
    bar.animate([{ transform: getComputedStyle(bar).transform }, { transform: 'none' }], { duration: 260, easing: 'ease-out', fill: 'forwards' });
    setTimeout(() => {
      if (tok !== splashTok) return;
      el.classList.add('done');
      setTimeout(() => { if (tok === splashTok) el.hidden = true; }, 320);
    }, 260);
  }, Math.max(0, SPLASH_MIN - (performance.now() - t0)));
}

async function mount(meta, after) {
  const t0 = performance.now(), tok = showSplash(meta);
  $('#loading').classList.toggle('late', !!after);
  stage.innerHTML = '';
  try {
    const load = meta.load(); // fetch now; build the scene only once the zoom has played, so it never stalls
    await after;
    const mod = await load;
    if (current?.meta !== meta) return;
    const progress = store.getProgress(meta.id);
    current.inst = await mod.default.mount(stage, {
      progress,
      difficulty: store.get('difficulty', 'normal'),
      setDifficulty: (d) => store.set('difficulty', d),
      onScore: (s) => store.submitScore(meta.id, s, meta.scoreOrder),
      getBest: () => store.getBest(meta.id),
      onProgress: (p) => store.setProgress(meta.id, p),
    });
  } finally {
    hideSplash(tok, t0);
  }
}

function closeGame(showMenu = true) {
  if (current) {
    try { current.inst?.destroy(); } catch (e) { console.error(e); }
    current = null;
  }
  stage.innerHTML = '';
  ['#pause', '#howto', '#rotate', '#loading'].forEach((s) => ($(s).hidden = true));
  splashTok++;
  pendingHowTo = false;
  gameEl.classList.remove('launching');
  menu.classList.remove('receding');
  gameEl.hidden = true;
  menu.hidden = false;
  if (showMenu) renderMenu();
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  try { screen.orientation?.unlock?.(); } catch {}
}

function quit() {
  quitting = true;
  closeGame();
  history.replaceState(null, '', '#/');
  quitting = false;
}

// ---------- Pause ----------
function pauseGame() {
  if (!current?.inst) return;
  current.inst.pause();
  pausedByShell = true;
  $('#pause-game').textContent = current.meta.name;
  $('#pause').style.setProperty('--accent', current.meta.accent);
  $('#pause').hidden = false;
}
function resumeGame() {
  $('#pause').hidden = true;
  if (!checkOrientation() && current?.inst) { current.inst.resume(); pausedByShell = false; }
}

let taps = [];
$('#pause-btn').addEventListener('click', () => {
  const now = performance.now();
  taps = taps.filter((t) => now - t < 1500).concat(now);
  if (taps.length >= 5) { taps = []; toggleFps(); }
  if ($('#pause').hidden) pauseGame();
});
$('#pause').addEventListener('click', async (e) => {
  const act = e.target.dataset?.pause;
  if (act === 'resume') resumeGame();
  if (act === 'howto') showHowTo(false);
  if (act === 'quit') quit();
  if (act === 'restart' && current) {
    const meta = current.meta;
    current.inst?.destroy();
    current.inst = null;
    $('#pause').hidden = true;
    await mount(meta);
  }
});

function showHowTo(first) {
  const meta = current?.meta;
  if (!meta) return;
  $('#howto-game').textContent = meta.name;
  $('#howto').style.setProperty('--accent', meta.accent);
  $('#howto-list').innerHTML = meta.howTo.map((l) => `<li>${l}</li>`).join('');
  $('#howto').hidden = false;
  $('#howto-ok').onclick = () => {
    $('#howto').hidden = true;
    if (first) store.set(`howto:${meta.id}`, true);
  };
}

// ---------- Orientation (R4.2) ----------
function checkOrientation() {
  if (!current) return false;
  const want = current.meta.orientation;
  const portrait = innerHeight > innerWidth;
  const wrong = want === 'portrait' ? !portrait : portrait;
  const rot = $('#rotate');
  if (wrong && rot.hidden) {
    current.inst?.pause();
    $('#rotate-text').textContent = want === 'portrait' ? 'This game is played upright.' : 'This game is played sideways.';
    $('#rotate-game').textContent = current.meta.name;
    rot.style.setProperty('--accent', current.meta.accent);
    rot.hidden = false;
  } else if (!wrong && !rot.hidden) {
    rot.hidden = true;
    if ($('#pause').hidden) current.inst?.resume();
    if (pendingHowTo) { pendingHowTo = false; showHowTo(true); }
  }
  return wrong;
}
addEventListener('resize', checkOrientation);

// ---------- Visibility (R4.6) ----------
document.addEventListener('visibilitychange', () => {
  if (document.hidden && current?.inst) pauseGame();
});

addEventListener('popstate', () => {
  if (quitting) return;
  if (current && /#\/game\//.test(location.hash)) {
    history.pushState({ guard: 1 }, '', location.href);
    if ($('#pause').hidden) pauseGame();
  } else route();
});
addEventListener('hashchange', route);

// ---------- FPS counter (R6.4) ----------
let fpsRaf = 0;
function toggleFps() {
  const el = $('#fps');
  el.hidden = !el.hidden;
  cancelAnimationFrame(fpsRaf);
  if (el.hidden) return;
  let n = 0, t0 = performance.now();
  const tick = (t) => {
    n++;
    if (t - t0 >= 500) { el.textContent = `${Math.round((n * 1000) / (t - t0))} fps`; n = 0; t0 = t; }
    fpsRaf = requestAnimationFrame(tick);
  };
  fpsRaf = requestAnimationFrame(tick);
}

// ---------- About ----------
// fade at the bottom of the disclaimer while there is more to scroll
const aboutBody = $('.about-body'), aboutEnd = () => aboutBody.classList.toggle('end', aboutBody.scrollTop + aboutBody.clientHeight >= aboutBody.scrollHeight - 2);
aboutBody.addEventListener('scroll', aboutEnd);
$('#about-btn').addEventListener('click', () => { $('#about').hidden = false; aboutEnd(); });
$('#about-ok').addEventListener('click', () => ($('#about').hidden = true));

// ---------- Service worker + update banner (R1.2, R1.4) ----------
if ('serviceWorker' in navigator && !window.Capacitor) {
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const ready = (w) => {
      if (!navigator.serviceWorker.controller) return; // first install: nothing to update
      const b = $('#update');
      b.hidden = false;
      b.onclick = () => w.postMessage('SKIP_WAITING');
    };
    if (reg.waiting) ready(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed') ready(w); });
    });
  }).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded || !navigator.serviceWorker.controller) return;
    reloaded = true;
    location.reload();
  });
}

// Block pinch-zoom and double-tap zoom on iOS, where user-scalable=no is ignored (R4.8).
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => { if (!gameEl.hidden) e.preventDefault(); });
gameEl.addEventListener('contextmenu', (e) => e.preventDefault());

window.__pa = { get current() { return current; }, store, games: GAMES }; // used by e2e tests

renderMenu();
route();
