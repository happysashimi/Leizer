// The tray panel: the LEIZER cover. Each letter is a setting; hover shows its name, click uses it.
// Colours, Text and Sync open a menu in a window of its own, and so does the record (the lyrics search).
// Esc closes the panel.
const $ = (id) => document.getElementById(id);
const act = window.bridge.act;
let state = null, hover = null;
let moved = false; // letters light only once the mouse really moves over them, not when the panel opens under it

// letter boxes on the 520x292 cover (from the title art: 7.png scaled by 0.2752, placed at 27,31)
const TOP = 31, BOTTOM = 193;
const LETTERS = [
  { key: 'lockin', x0: 29, x1: 95, name: (s) => (s.locked ? 'Stop locking in' : 'Lock in') },
  { key: 'colours', x0: 111, x1: 179, name: () => 'Colours', menu: true },
  { key: 'text', x0: 195, x1: 226, name: () => 'Text', menu: true },
  { key: 'sync', x0: 242, x1: 314, name: () => 'Sync', menu: true },
  { key: 'toggle', x0: 331, x1: 399, name: (s) => (s.visible ? 'Hide lyrics' : 'Show lyrics') },
  { key: 'quit', x0: 417, x1: 496, name: () => 'Quit' },
];
const DISC = { key: 'search', x0: 140, x1: 380, name: () => 'Search lyrics' };
for (const L of LETTERS) {
  const box = (el) => Object.assign(el.style, { left: `${L.x0}px`, top: `${TOP}px`, width: `${L.x1 - L.x0}px`, height: `${BOTTOM - TOP}px` });
  L.glow = document.createElement('div');
  L.glow.className = 'glow';
  box(L.glow);
  L.glow.style.webkitMaskPosition = `${27 - L.x0}px ${31 - TOP}px`;
  $('glows').appendChild(L.glow);
  L.hit = document.createElement('div');
  L.hit.className = 'hit';
  box(L.hit);
  hoverable(L.hit, L);
  L.hit.addEventListener('click', () => (L.menu ? act('open', L.key) : act(L.key)));
  $('hits').appendChild(L.hit);
}
hoverable($('discHit'), DISC);
$('discHit').addEventListener('click', () => act('open', 'search'));
function hoverable(el, what) {
  el.addEventListener('mouseenter', () => { if (moved) { hover = what; paint(); } });
  el.addEventListener('mousemove', () => { if (!moved || hover !== what) { moved = true; hover = what; paint(); } });
  el.addEventListener('mouseleave', () => { if (hover === what) hover = null; paint(); });
}

// fully lit: switched on (locked in, lyrics hidden) or its menu is open. Half lit: just the mouse on it.
function paint() {
  if (!state) return;
  for (const L of LETTERS) {
    const on = L.key === state.menu || (L.key === 'lockin' && state.locked) || (L.key === 'toggle' && !state.visible);
    L.glow.classList.toggle('on', on);
    L.glow.classList.toggle('hover', !on && L === hover);
  }
  document.body.classList.toggle('disc-hover', hover === DISC || state.menu === 'search');
  const tag = $('tag');
  tag.classList.toggle('on', !!hover);
  if (hover) {
    tag.textContent = hover.name(state);
    const mid = (hover.x0 + hover.x1) / 2;
    tag.style.left = `${Math.max(4, Math.min(516 - tag.offsetWidth, mid - tag.offsetWidth / 2))}px`;
  }
}

window.bridge.on('panel', (s) => {
  state = s;
  if (s.opened) { hover = null; moved = false; }
  const b = document.body.classList;
  b.toggle('playing', s.playing);
  b.toggle('legacy', s.label === 'legacy');
  b.toggle('gay', s.label === 'gay');
  if (s.label !== 'legacy' && s.label !== 'gay') document.body.style.setProperty('--fill', s.label);
  else document.body.style.removeProperty('--fill');
  paint();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') act('close'); });
