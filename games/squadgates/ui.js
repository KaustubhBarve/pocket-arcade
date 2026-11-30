// Squad Gates screens: game-styled hub, HUD, results and pause skin. Plain DOM inside the game's own container;
// the stylesheet is injected with the root and removed with it. No backdrop blur (it cost ~20 fps over the 3D view).
const CSS = `
.sg-root{position:absolute;inset:0;pointer-events:none;z-index:35;font-family:'Arial Black','Segoe UI Black',Roboto,system-ui,sans-serif;font-weight:900;color:#fff;user-select:none;-webkit-user-select:none}
.sg-root *{box-sizing:border-box}
.sg-o{-webkit-text-stroke:5px #10203f;paint-order:stroke fill;text-shadow:0 4px 0 #0b1630aa}
.sg-coin{display:inline-block;width:1.1em;height:1.1em;border-radius:50%;vertical-align:-.18em;flex:none;background:radial-gradient(circle at 36% 30%,#fffbe0 0 14%,#ffe066 15% 48%,#f2b01e 49% 66%,#c98207 67% 100%);box-shadow:inset 0 0 0 .09em #a86a00,inset 0 -.12em 0 #b8790a,0 .1em 0 #0005;position:relative}
.sg-coin:after{content:'';position:absolute;inset:28%;border-radius:50%;border:.07em solid #c98207aa}
.sg-pill{display:inline-flex;align-items:center;gap:7px;height:38px;padding:0 14px 0 8px;border-radius:999px;background:linear-gradient(#20345f,#12203f);border:3px solid #0a1328;box-shadow:inset 0 2px 0 #ffffff26,0 3px 0 #0007;font-size:19px}
.sg-pill .sg-coin{font-size:24px}
.sg-bump{animation:sgbump .25s ease-out}
@keyframes sgbump{40%{transform:scale(1.22)}}
.sg-btn{pointer-events:auto;text-transform:uppercase;font:inherit;color:#fff;border:0;border-radius:18px;cursor:pointer;position:relative;min-height:52px;padding:8px 18px;background:linear-gradient(#5fd3ff,#2f8ef0 55%,#2370d0);box-shadow:inset 0 3px 0 #ffffff66,0 6px 0 #1a4e9a,0 9px 14px #0006;-webkit-text-stroke:3px #12305e;paint-order:stroke fill;font-size:20px;letter-spacing:.5px;transition:transform .08s}
.sg-btn:active{transform:translateY(4px);box-shadow:inset 0 3px 0 #ffffff66,0 2px 0 #1a4e9a,0 4px 8px #0006}
.sg-btn.green{background:linear-gradient(#9cf26a,#43c63a 55%,#2fa52a);box-shadow:inset 0 3px 0 #ffffff77,0 7px 0 #1f7a1d,0 10px 16px #0006;-webkit-text-stroke:3px #175c16}
.sg-btn.green:active{box-shadow:inset 0 3px 0 #ffffff77,0 2px 0 #1f7a1d}
.sg-btn:disabled{filter:grayscale(.85) brightness(.75);cursor:default}
/* hub */
.sg-hub{position:absolute;inset:0;display:flex;flex-direction:column;align-items:stretch;padding:calc(10px + env(safe-area-inset-top)) 12px calc(12px + env(safe-area-inset-bottom));background:linear-gradient(#07122ab0 0,#07122a00 26%,#07122a00 44%,#07122acc 70%,#07122af2)}
.sg-hub>*{pointer-events:auto}
.sg-top{display:flex;justify-content:flex-end;gap:8px;padding-left:56px;pointer-events:none}
.sg-top .sg-pill{font-size:17px}
.sg-logo{margin:6px auto 0;text-align:center;line-height:.86;font-size:clamp(40px,13vw,62px);letter-spacing:1px;transform:rotate(-3deg);pointer-events:none;color:#fff;-webkit-text-stroke:9px #10203f;paint-order:stroke fill;text-shadow:0 7px 0 #0b1630}
.sg-logo span{display:block;color:#ffd23f;font-size:1.12em}
.sg-logo small{display:block;margin-top:10px;text-shadow:none;font-size:13px;letter-spacing:3px;-webkit-text-stroke:3px #10203f;color:#bfe3ff}
.sg-gap{flex:1;min-height:12px;pointer-events:none}
.sg-sec{font-size:12px;letter-spacing:2.5px;color:#9fc4ff;margin:2px 4px 6px;-webkit-text-stroke:0;text-shadow:0 1px 0 #000}
.sg-levels{display:flex;gap:10px;overflow-x:auto;padding:6px 4px 12px;scrollbar-width:none;scroll-snap-type:x proximity}
.sg-levels::-webkit-scrollbar{display:none}
.sg-lv{flex:none;width:56px;height:56px;border-radius:50%;border:4px solid #0a1328;font:inherit;font-size:21px;color:#fff;-webkit-text-stroke:3px #10203f;paint-order:stroke fill;background:radial-gradient(circle at 50% 30%,#ffffff55,transparent 60%),var(--b);box-shadow:0 4px 0 #0008;position:relative;scroll-snap-align:center;cursor:pointer}
.sg-lv.on{outline:4px solid #ffd23f;outline-offset:2px;transform:scale(1.08)}
.sg-lv.boss:after{content:'';position:absolute;top:-9px;left:50%;width:22px;height:12px;margin-left:-11px;background:#ffd23f;clip-path:polygon(0 100%,0 20%,25% 60%,50% 0,75% 60%,100% 20%,100% 100%);filter:drop-shadow(0 1px 0 #000)}
.sg-lv:disabled{background:#2a3450;color:transparent;-webkit-text-stroke:0;cursor:default}
.sg-lv:disabled:before{content:'';position:absolute;left:50%;top:50%;width:18px;height:14px;margin:-3px 0 0 -9px;border-radius:3px;background:#8a96b2;box-shadow:0 -9px 0 -3px transparent}
.sg-lv:disabled i{position:absolute;left:50%;top:50%;width:12px;height:12px;margin:-13px 0 0 -6px;border:3px solid #8a96b2;border-bottom:0;border-radius:7px 7px 0 0}
.sg-cards{display:grid;grid-template-columns:repeat(3,1fr);gap:9px;margin-bottom:12px}
.sg-card{pointer-events:auto;font:inherit;color:#fff;border:0;border-radius:16px;padding:8px 6px 6px;display:flex;flex-direction:column;align-items:center;gap:4px;cursor:pointer;background:linear-gradient(#2c4a86,#1a2d57);box-shadow:inset 0 2px 0 #ffffff30,inset 0 0 0 3px #0a1328,0 5px 0 #0a1328;transition:transform .08s}
.sg-card:active{transform:translateY(3px)}
.sg-card b{font-size:12.5px;letter-spacing:.5px;-webkit-text-stroke:2.5px #10203f;paint-order:stroke fill}
.sg-card svg{width:46px;height:40px}
.sg-pips{display:flex;gap:3px}.sg-pips i{width:8px;height:8px;border-radius:2px;background:#0a1328}.sg-pips i.on{background:#ffd23f;box-shadow:0 0 6px #ffd23f}
.sg-cost{display:flex;align-items:center;justify-content:center;gap:5px;width:100%;border-radius:10px;padding:4px 0;font-size:15px;background:linear-gradient(#9cf26a,#3cb535);-webkit-text-stroke:2.5px #175c16;paint-order:stroke fill}
.sg-card.poor .sg-cost{background:linear-gradient(#6b7489,#4a5265);-webkit-text-stroke:2.5px #262b36}
.sg-card.max .sg-cost{background:linear-gradient(#ffe066,#e0a412);-webkit-text-stroke:2.5px #7a5200}
.sg-diff{display:flex;gap:6px;justify-content:center;margin-bottom:12px}
.sg-diff button{pointer-events:auto;font:inherit;font-size:14px;color:#cfe0ff;border:3px solid #0a1328;border-radius:12px;padding:6px 14px;background:#1a2d57;cursor:pointer;-webkit-text-stroke:2px #10203f;paint-order:stroke fill}
.sg-diff button.on{background:linear-gradient(#ffe066,#f2b01e);color:#fff;-webkit-text-stroke:2.5px #7a5200}
.sg-play{width:100%;font-size:34px;min-height:74px;border-radius:22px;line-height:1}
.sg-play small{display:block;font-size:13px;letter-spacing:1.5px;margin-top:4px;-webkit-text-stroke:2px #175c16}
/* HUD */
.sg-hudtop{position:absolute;top:calc(12px + env(safe-area-inset-top));left:64px;right:10px;display:flex;align-items:center;gap:8px}
.sg-lvchip{height:38px;min-width:54px;padding:0 10px;display:flex;align-items:center;justify-content:center;border-radius:12px;background:linear-gradient(#ffe066,#f2b01e);border:3px solid #0a1328;font-size:17px;-webkit-text-stroke:3px #7a3f00;paint-order:stroke fill;box-shadow:0 3px 0 #0007}
.sg-prog{flex:1;height:16px;border-radius:9px;background:#0a1328cc;border:3px solid #0a1328;position:relative;box-shadow:0 3px 0 #0006}
.sg-prog>i{position:absolute;left:0;top:0;bottom:0;border-radius:6px;background:linear-gradient(#9cf26a,#3cb535);box-shadow:inset 0 2px 0 #ffffff66}
.sg-prog>b{position:absolute;right:-10px;top:50%;width:26px;height:26px;margin-top:-13px;border-radius:50%;background:radial-gradient(circle at 50% 40%,#ff7b6b,#c8231f);border:3px solid #0a1328}
.sg-prog>b:before,.sg-prog>b:after{content:'';position:absolute;top:8px;width:5px;height:5px;border-radius:50%;background:#10203f}
.sg-prog>b:before{left:5px}.sg-prog>b:after{right:5px}
.sg-count{position:absolute;left:0;top:0;will-change:transform;display:flex;align-items:center;gap:5px;height:36px;padding:0 12px 0 8px;border-radius:12px;background:linear-gradient(#5fb4ff,#2f78e0);border:3px solid #0d2a5a;font-size:20px;-webkit-text-stroke:3px #0d2a5a;paint-order:stroke fill;box-shadow:0 4px 0 #0007}
.sg-count:after{content:'';position:absolute;left:50%;bottom:-11px;margin-left:-8px;border:8px solid transparent;border-top-color:#0d2a5a}
.sg-count svg{width:16px;height:20px}
.sg-bossbar{position:absolute;top:calc(64px + env(safe-area-inset-top));left:50%;width:min(300px,78vw);transform:translateX(-50%);display:none;text-align:center}
.sg-bossbar span{font-size:18px;letter-spacing:1px;-webkit-text-stroke:4px #3a0a0a;paint-order:stroke fill}
.sg-bossbar div{height:20px;margin-top:4px;border-radius:10px;background:#1a0606dd;border:3px solid #2a0505;overflow:hidden;box-shadow:0 3px 0 #0006}
.sg-bossbar i{display:block;height:100%;background:linear-gradient(#ff8a7a,#e1251b 60%,#a8140f);box-shadow:inset 0 2px 0 #ffffff55;transition:width .12s}
.sg-pop{position:absolute;transform:translate(-50%,-50%);pointer-events:none;white-space:nowrap;-webkit-text-stroke:6px #10203f;paint-order:stroke fill;animation:sgpop .95s cubic-bezier(.2,1.4,.4,1) forwards}
@keyframes sgpop{0%{transform:translate(-50%,-30%) scale(.3);opacity:0}18%{transform:translate(-50%,-50%) scale(1.15);opacity:1}70%{opacity:1}100%{transform:translate(-50%,-140%) scale(.95);opacity:0}}
.sg-banner{position:absolute;left:0;right:0;top:34%;text-align:center;padding:10px 0 14px;background:linear-gradient(90deg,#07122a00,#07122ad0 20%,#07122ad0 80%,#07122a00);font-size:54px;letter-spacing:2px;-webkit-text-stroke:9px #3a0a0a;paint-order:stroke fill;color:#ffd23f;text-shadow:0 6px 0 #0008;animation:sgban 1.6s ease-out forwards;pointer-events:none}
.sg-banner small{display:block;font-size:20px;color:#fff;-webkit-text-stroke:4px #3a0a0a;letter-spacing:4px}
@keyframes sgban{0%{transform:scale(2.4);opacity:0}14%{transform:scale(.92);opacity:1}22%{transform:scale(1)}80%{opacity:1}100%{opacity:0;transform:scale(1.04)}}
.sg-fly{position:absolute;left:0;top:0;font-size:22px;pointer-events:none;z-index:2}
.sg-hint{position:absolute;left:50%;top:44%;white-space:nowrap;transform:translateX(-50%);text-align:center;font-size:24px;letter-spacing:3px;-webkit-text-stroke:5px #10203f;paint-order:stroke fill;animation:sghint 3.2s ease-out forwards;pointer-events:none}
.sg-hint i{display:block;margin:10px auto 0;width:150px;height:10px;border-radius:5px;background:#ffffff55;position:relative}
.sg-hint i:after{content:'';position:absolute;top:-11px;width:32px;height:32px;border-radius:50%;background:#fff;border:4px solid #10203f;animation:sgslide 1s ease-in-out infinite alternate}
@keyframes sgslide{from{left:-6px}to{left:124px}}
@keyframes sghint{0%,85%{opacity:1}100%{opacity:0}}
/* results */
.sg-res{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:calc(64px + env(safe-area-inset-top)) 18px calc(20px + env(safe-area-inset-bottom));background:radial-gradient(ellipse at 50% 45%,#07122a66,#07122ae6 75%);pointer-events:auto;animation:sgfade .3s ease-out}
@keyframes sgfade{from{opacity:0}}
.sg-ribbon{position:relative;padding:12px 30px 14px;font-size:clamp(30px,10vw,44px);text-align:center;line-height:1;letter-spacing:1px;background:linear-gradient(#ffd75a,#f29d12);border:4px solid #0a1328;border-radius:14px;box-shadow:inset 0 4px 0 #ffffff77,0 7px 0 #0a1328;-webkit-text-stroke:6px #7a3f00;paint-order:stroke fill;animation:sgdrop .55s cubic-bezier(.2,1.5,.4,1)}
.sg-ribbon.lose{background:linear-gradient(#ff8a7a,#d8352b);-webkit-text-stroke:6px #5a0f0a}
.sg-ribbon small{display:block;font-size:15px;letter-spacing:3px;margin-bottom:6px;-webkit-text-stroke:3px #7a3f00}
.sg-ribbon.lose small{-webkit-text-stroke:3px #5a0f0a}
@keyframes sgdrop{from{transform:translateY(-60px) scale(.6);opacity:0}}
.sg-stars{display:flex;gap:6px;align-items:flex-end;height:66px}
.sg-star{width:58px;height:58px;background:#1a2440;clip-path:polygon(50% 0,63% 34%,100% 36%,71% 58%,81% 95%,50% 74%,19% 95%,29% 58%,0 36%,37% 34%);opacity:.9}
.sg-star.on{background:linear-gradient(#fff1a0,#ffd23f 45%,#f29d12);animation:sgstar .5s cubic-bezier(.2,1.6,.4,1) both}
.sg-star:nth-child(2){width:70px;height:70px}
@keyframes sgstar{from{transform:scale(0) rotate(-40deg)}}
.sg-box{width:min(340px,100%);border-radius:20px;padding:12px 16px;background:linear-gradient(#22396c,#14234a);border:4px solid #0a1328;box-shadow:inset 0 3px 0 #ffffff22,0 7px 0 #0a1328}
.sg-row{display:flex;justify-content:space-between;align-items:center;padding:6px 2px;font-size:17px;-webkit-text-stroke:3px #10203f;paint-order:stroke fill;border-bottom:2px solid #0a132888}
.sg-row:last-child{border:0}
.sg-row span:first-child{font-size:14px;color:#a9c8ff;letter-spacing:.5px}
.sg-earn{display:flex;align-items:center;justify-content:center;gap:10px;font-size:40px;margin:4px 0 2px;color:#ffe066;-webkit-text-stroke:7px #5a3a00;paint-order:stroke fill}
.sg-earn .sg-coin{font-size:40px}
.sg-new{display:inline-block;margin:0 auto;padding:4px 12px;border-radius:10px;background:#ff4d6d;font-size:15px;letter-spacing:2px;-webkit-text-stroke:3px #5a0f1a;paint-order:stroke fill;animation:sgbump .6s ease-out infinite alternate}
.sg-resbtns{display:flex;gap:12px;width:min(340px,100%)}
.sg-resbtns .sg-btn{flex:1;font-size:24px;min-height:62px}
/* shell pause card, re-skinned only while this game is open */
body:has(.sg-root) :is(#pause,#howto){backdrop-filter:none;-webkit-backdrop-filter:none;background:radial-gradient(ellipse at center,#07122a99,#07122af0);animation:none}
body:has(.sg-root) #howto .card{opacity:1;animation:none;color:#fff}
body:has(.sg-root) :is(#pause,#howto) .card{background:linear-gradient(#22396c,#14234a);border:4px solid #0a1328;border-radius:24px;box-shadow:inset 0 3px 0 #ffffff22,0 8px 0 #0a1328;font-family:'Arial Black','Segoe UI Black',Roboto,system-ui,sans-serif}
body:has(.sg-root) :is(#pause,#howto) h2{font:900 40px/1 'Arial Black','Segoe UI Black',Roboto,system-ui,sans-serif;color:#ffd23f;background:none;-webkit-text-fill-color:#ffd23f;-webkit-text-stroke:7px #10203f;paint-order:stroke fill;text-shadow:0 5px 0 #0008}
body:has(.sg-root) :is(#pause,#howto) .btn{font-weight:900;border:0;border-radius:16px;min-height:50px;color:#fff;background:linear-gradient(#5fd3ff,#2f8ef0 55%,#2370d0);box-shadow:inset 0 3px 0 #ffffff66,0 5px 0 #1a4e9a;-webkit-text-stroke:2.5px #12305e;paint-order:stroke fill;letter-spacing:.5px}
body:has(.sg-root) :is(#pause,#howto) .btn.primary{background:linear-gradient(#9cf26a,#43c63a 55%,#2fa52a);box-shadow:inset 0 3px 0 #ffffff77,0 6px 0 #1f7a1d;-webkit-text-stroke:2.5px #175c16}
`;

export const SOLDIER_SVG = '<svg viewBox="0 0 16 20"><circle cx="8" cy="5" r="4" fill="#fff" stroke="#0d2a5a" stroke-width="1.5"/><path d="M3 9.5h10l1 9H2z" fill="#fff" stroke="#0d2a5a" stroke-width="1.5"/></svg>';
export const ICONS = {
  fireRate: '<svg viewBox="0 0 46 40"><g stroke="#10203f" stroke-width="2.5"><path d="M6 30l8-20h5l-8 20z" fill="#ffd23f"/><path d="M18 30l8-20h5l-8 20z" fill="#ffb02e"/><path d="M30 30l8-20h5l-8 20z" fill="#ff7a2e"/></g></svg>',
  damage: '<svg viewBox="0 0 46 40"><g stroke="#10203f" stroke-width="3" fill="none"><circle cx="23" cy="20" r="13" stroke="#ff5a4a"/><path d="M23 2v10M23 28v10M5 20h10M31 20h10" stroke="#fff"/></g><circle cx="23" cy="20" r="4" fill="#ff5a4a" stroke="#10203f" stroke-width="2"/></svg>',
  squad: '<svg viewBox="0 0 46 40"><g stroke="#10203f" stroke-width="2.2"><circle cx="12" cy="12" r="5" fill="#5fb4ff"/><path d="M5 34l2-14h10l2 14z" fill="#5fb4ff"/><circle cx="34" cy="12" r="5" fill="#5fb4ff"/><path d="M27 34l2-14h10l2 14z" fill="#5fb4ff"/><circle cx="23" cy="10" r="6" fill="#9cd2ff"/><path d="M15 36l2-16h12l2 16z" fill="#9cd2ff"/></g></svg>',
};

export function createUi(container) {
  const root = document.createElement('div');
  root.className = 'sg-root';
  root.innerHTML = `<style>${CSS}</style>`;
  container.appendChild(root);
  const el = (html, cls = '', parent = root) => { const d = document.createElement('div'); if (cls) d.className = cls; d.innerHTML = html; parent.appendChild(d); return d; };
  const coinHtml = '<i class="sg-coin"></i>';
  return {
    root, el, coinHtml,
    // Big rising number/callout at container coordinates.
    pop(x, y, text, color = '#fff', size = 34) {
      const d = el(text, 'sg-pop'); Object.assign(d.style, { left: `${x}px`, top: `${y}px`, color, fontSize: `${size}px` });
      setTimeout(() => d.remove(), 1000);
    },
    banner(text, sub = '') { const d = el(`${text}${sub ? `<small>${sub}</small>` : ''}`, 'sg-banner'); setTimeout(() => d.remove(), 1650); },
    bump(node) { node.classList.remove('sg-bump'); void node.offsetWidth; node.classList.add('sg-bump'); },
    destroy() { root.remove(); },
  };
}
