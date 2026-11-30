// Game list shown in the menu. Tiles show thumbs/<id>.webp (rendered from our own games by tools/make-thumbs.mjs);
// the inline SVG icon is the fallback if a thumbnail is missing. genre: short generic label for the menu.
const svg = (bg, body) => `<svg viewBox="0 0 160 80" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${bg[0]}"/><stop offset="1" stop-color="${bg[1]}"/></linearGradient></defs><rect width="160" height="80" fill="${bg[1]}"/><rect width="160" height="80" fill="${bg[0]}" opacity=".55"/>${body}</svg>`;

export const GAMES = [
  {
    id: 'squadgates', genre: 'Crowd runner', accent: '#4dabff', name: 'Squad Gates', orientation: 'portrait', is3d: true, scoreOrder: 'high',
    howTo: ['Drag left or right to steer your squad.', 'Your squad fires on its own. Shoot gates to raise their number.', 'Pass + and × gates, avoid − gates, smash the boss.', 'Spend coins on fire rate, damage and squad size.'],
    icon: svg(['#5aa9ff', '#1d3d7a'], '<path d="M40 80 L70 20 L90 20 L120 80Z" fill="#c9d3e6"/><rect x="38" y="28" width="34" height="18" rx="3" fill="#2ecc71"/><text x="55" y="42" font-size="13" text-anchor="middle" font-weight="900" fill="#fff">+12</text><rect x="88" y="28" width="34" height="18" rx="3" fill="#e74c3c"/><text x="105" y="42" font-size="13" text-anchor="middle" font-weight="900" fill="#fff">−8</text>' + [0, 1, 2, 3, 4, 5].map((i) => `<circle cx="${68 + (i % 3) * 12}" cy="${58 + Math.floor(i / 3) * 10}" r="5" fill="#3498ff" stroke="#fff"/>`).join('')),
    load: () => import('./squadgates/game.js'),
  },
  {
    id: 'bowduel', genre: 'Archery duel', accent: '#ffb86b', name: 'Bow Duel', orientation: 'landscape', is3d: false, scoreOrder: 'high',
    howTo: ['Drag back from your archer to aim, release to shoot.', 'Headshots do double damage.', 'Survive the waves, earn coins, buy upgrades.', '2 Players: each player uses their half of the screen.'],
    icon: svg(['#ffb86b', '#5b2a2a'], '<rect y="60" width="160" height="20" fill="#3a2020"/><rect x="18" y="42" width="24" height="18" fill="#7a4a3a"/><rect x="118" y="42" width="24" height="18" fill="#7a4a3a"/><g stroke="#fff" stroke-width="3" fill="none"><circle cx="30" cy="20" r="5"/><path d="M30 25v10M30 35l-5 7M30 35l5 7M30 28l8-3"/><circle cx="130" cy="20" r="5"/><path d="M130 25v10M130 35l-5 7M130 35l5 7M130 28l-8-3"/></g><path d="M40 22 Q80 0 122 22" stroke="#fff" stroke-dasharray="4 4" fill="none"/>'),
    load: () => import('./bowduel/game.js'),
  },
  {
    id: 'evolve', genre: 'Arena brawler', accent: '#7ee787', name: 'Evolve Arena', orientation: 'landscape', is3d: false, scoreOrder: 'high',
    howTo: ['Use the joystick to move.', 'Tap Attack to swing. Collect orbs to evolve.', 'Each level: bigger reach, slower feet.', 'Sprint burns XP but never drops your level.'],
    icon: svg(['#6be675', '#1d4a2a'], '<circle cx="50" cy="44" r="14" fill="#ffd34d" stroke="#000" stroke-width="2"/><path d="M60 36 L88 18" stroke="#ddd" stroke-width="5"/><circle cx="112" cy="52" r="10" fill="#ff5d73" stroke="#000" stroke-width="2"/>' + [[20, 20], [95, 66], [130, 22], [80, 50], [30, 70]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3" fill="#9ff"/>`).join('')),
    load: () => import('./evolve/game.js'),
  },
  {
    id: 'traffic', genre: 'Highway racer', accent: '#ff6b4a', name: 'Traffic Rush', orientation: 'landscape', is3d: true, scoreOrder: 'high',
    howTo: ['Your car speeds up by itself.', 'Tap left or right half to change lanes. Brake bottom-left.', 'Pass cars closely for near misses and nitro.', 'Nitro button bottom-right. One crash ends the run.'],
    icon: svg(['#ff7a59', '#2b1d3a'], '<path d="M60 0 L100 0 L150 80 L10 80Z" fill="#444"/><path d="M80 0 v80" stroke="#ff0" stroke-dasharray="6 6" stroke-width="2"/><rect x="62" y="50" width="16" height="24" rx="3" fill="#e63946"/><rect x="86" y="22" width="12" height="18" rx="2" fill="#4cc9f0"/><rect x="66" y="12" width="10" height="14" rx="2" fill="#ffd166"/>'),
    load: () => import('./traffic/game.js'),
  },
  {
    id: 'skypilot', genre: 'Flight sim', accent: '#ffd23f', name: 'Sky Pilot', orientation: 'landscape', is3d: true, scoreOrder: 'high',
    howTo: ['Left stick: pitch and roll. Right slider: throttle.', 'Lower flaps and gear before landing.', 'Fly through rings, land gently on the runway.', 'Touch down slowly, or you crash.'],
    icon: svg(['#8fd3ff', '#2b6cb0'], '<ellipse cx="80" cy="76" rx="70" ry="14" fill="#3fa34d"/><rect x="50" y="70" width="60" height="5" fill="#555"/><g transform="translate(80 34) rotate(-10)"><rect x="-24" y="-4" width="48" height="8" rx="4" fill="#fff"/><rect x="-6" y="-20" width="10" height="40" rx="3" fill="#ef4444"/><rect x="-26" y="-10" width="6" height="20" fill="#ef4444"/></g><circle cx="130" cy="30" r="12" fill="none" stroke="#ffd700" stroke-width="4"/>'),
    load: () => import('./skypilot/game.js'),
  },
  {
    id: 'citysmash', genre: 'Monster rampage', accent: '#c084fc', name: 'City Smash', orientation: 'landscape', is3d: true, scoreOrder: 'high',
    howTo: ['Joystick: up flies forward, sideways turns. Drag right side to look.', 'Dash into buildings to smash them; hold Laser to cut.', 'More chaos brings tougher defenders.', 'Your health regenerates slowly. Hit the target %.'],
    icon: svg(['#ff9f43', '#3d1f4a'], '<rect x="10" y="30" width="22" height="50" fill="#6c7a89"/><rect x="40" y="16" width="26" height="64" fill="#8395a7"/><rect x="74" y="40" width="20" height="40" fill="#576574"/><rect x="104" y="24" width="24" height="56" fill="#8395a7"/>' + [[70, 30], [64, 22], [78, 20], [72, 12]].map(([x, y]) => `<rect x="${x}" y="${y}" width="6" height="6" fill="#c8d6e5" transform="rotate(20 ${x} ${y})"/>`).join('') + '<circle cx="140" cy="16" r="9" fill="#ffd32a"/><path d="M134 22 L96 50" stroke="#ff3f34" stroke-width="4"/>'),
    load: () => import('./citysmash/game.js'),
  },
  {
    id: 'pitch', genre: 'Football', accent: '#4ade80', name: 'Pitch Clash', orientation: 'landscape', is3d: true, scoreOrder: 'high',
    howTo: ['Joystick runs. Sprint, Pass, Shoot, Tackle buttons.', 'Hold Shoot for power; swipe while releasing to curve.', 'You switch to the teammate nearest the ball.', 'Two halves of 2 minutes. Most goals wins.'],
    icon: svg(['#4ade80', '#14532d'], '<rect x="4" y="4" width="152" height="72" fill="none" stroke="#fff" stroke-width="2"/><path d="M80 4v72" stroke="#fff" stroke-width="2"/><circle cx="80" cy="40" r="12" fill="none" stroke="#fff" stroke-width="2"/><rect x="4" y="26" width="10" height="28" fill="none" stroke="#fff" stroke-width="2"/><circle cx="104" cy="44" r="5" fill="#fff" stroke="#000"/><circle cx="60" cy="34" r="6" fill="#3b82f6"/><circle cx="118" cy="28" r="6" fill="#ef4444"/>'),
    load: () => import('./pitch/game.js'),
  },
  {
    id: 'strike', genre: 'Arena shooter', accent: '#f43f5e', name: 'Arena Strike', orientation: 'landscape', is3d: true, scoreOrder: 'high',
    howTo: ['Left stick moves, drag right side to look.', 'Fire, Aim, Reload, Jump, and switch weapon.', 'Bots only see you in line of sight: use cover.', 'Team mode: first to 30. Free-for-all: first to 20.'],
    icon: svg(['#94a3b8', '#1e293b'], '<rect x="0" y="50" width="160" height="30" fill="#475569"/><rect x="20" y="26" width="30" height="30" fill="#64748b"/><rect x="110" y="20" width="34" height="36" fill="#64748b"/><circle cx="80" cy="36" r="10" fill="none" stroke="#f43f5e" stroke-width="2"/><path d="M80 20v8M80 44v8M64 36h8M88 36h8" stroke="#f43f5e" stroke-width="2"/><path d="M96 80 L110 56 L132 56 L140 80Z" fill="#111827"/>'),
    load: () => import('./strike/game.js'),
  },
];
