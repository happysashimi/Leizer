// The tray panel: the LEIZER cover. Each letter is a setting; hover shows its name, click uses it.
// Colours, text size and sync open a drawer where the record was. Esc closes the drawer, then the panel.
const $ = (id) => document.getElementById(id);
const act = window.bridge.act;
let state = null, view = null, hover = null;
let moved = false; // letters light only once the mouse really moves over them, not when the panel opens under it

// letter boxes on the 520x292 cover (from the title art: 7.png scaled by 0.2752, placed at 27,31)
const TOP = 31, BOTTOM = 193;
const LETTERS = [
  { key: 'lockin', x0: 29, x1: 95, name: (s) => (s.locked ? 'Stop locking in' : 'Lock in') },
  { key: 'colours', x0: 111, x1: 179, name: () => 'Colours', view: true },
  { key: 'size', x0: 195, x1: 226, name: () => 'Text', view: true },
  { key: 'sync', x0: 242, x1: 314, name: () => 'Sync', view: true },
  { key: 'toggle', x0: 331, x1: 399, name: (s) => (s.visible ? 'Hide lyrics' : 'Show lyrics') },
  { key: 'quit', x0: 417, x1: 496, name: () => 'Quit' },
];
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
  L.hit.addEventListener('mouseenter', () => { if (moved) { hover = L; paint(); } });
  L.hit.addEventListener('mousemove', () => { if (!moved || hover !== L) { moved = true; hover = L; paint(); } });
  L.hit.addEventListener('mouseleave', () => { if (hover === L) hover = null; paint(); });
  L.hit.addEventListener('click', () => use(L));
  $('hits').appendChild(L.hit);
}

function use(L) {
  if (L.view) return openView(view === L.key ? null : L.key);
  openView(null);
  act(L.key);
}
// the Text drawer holds more than the others, so the panel grows taller while it's open
const H = 292, H_TALL = 372;
function openView(key) {
  view = key;
  document.body.classList.toggle('open', !!key);
  document.body.classList.toggle('tall', key === 'size');
  act('height', key === 'size' ? H_TALL : H);
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('on', v.dataset.view === key));
  paint();
}

// lit letters: the one under the mouse, the open drawer's, and the ones that are switched on
function paint() {
  if (!state) return;
  for (const L of LETTERS) {
    const lit = L === hover || L.key === view || (L.key === 'lockin' && state.locked) || (L.key === 'toggle' && !state.visible);
    L.glow.classList.toggle('on', lit);
  }
  const tag = $('tag');
  tag.classList.toggle('on', !!hover && !view); // a drawer sits where the tag would
  if (hover) {
    tag.textContent = hover.name(state);
    const mid = (hover.x0 + hover.x1) / 2;
    tag.style.left = `${Math.max(4, Math.min(516 - tag.offsetWidth, mid - tag.offsetWidth / 2))}px`;
  }
}

document.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => act(b.dataset.act)));

// Text: the sample follows the slider as you drag, and shows the font and how other languages look.
// Lyrics use them from their next line.
const size = $('size');
const FONTS = window.LyricFonts.FONTS;
function showSize() {
  $('sizeOut').textContent = `${size.value}%`;
  $('sample').firstElementChild.style.fontSize = `${Math.round((26 * size.value) / 100)}px`;
}
function showText(s) {
  const f = FONTS.find((x) => x.id === s.font) || FONTS[0];
  const span = $('sample').firstElementChild;
  span.style.fontFamily = f.stack;
  span.style.fontWeight = f.weight;
  span.className = `f-${f.id}`;
  span.textContent = s.script === 'roman' ? 'Sing it back · Yoru ni kakeru' : 'Sing it back · 夜に駆ける';
  $('fonts').replaceChildren(...FONTS.map((x) => {
    const b = document.createElement('button');
    b.textContent = x.name;
    b.style.fontFamily = x.stack; // each button in its own font
    b.style.fontWeight = x.weight;
    b.classList.add(`f-${x.id}`);
    b.classList.toggle('on', x.id === s.font);
    b.addEventListener('click', () => act('font', x.id));
    return b;
  }));
  document.querySelectorAll('[data-script]').forEach((b) => b.classList.toggle('on', b.dataset.script === s.script));
}
document.querySelectorAll('[data-script]').forEach((b) => b.addEventListener('click', () => act('script', b.dataset.script)));
size.addEventListener('input', () => { showSize(); act('textscale', size.value / 100); });
size.addEventListener('change', () => act('textscale-save', size.value / 100));

window.bridge.on('panel', (s) => {
  state = s;
  if (s.opened) { hover = null; moved = false; openView(null); }
  const b = document.body.classList;
  b.toggle('playing', s.playing);
  b.toggle('legacy', s.label === 'legacy');
  b.toggle('gay', s.label === 'gay');
  if (s.label !== 'legacy' && s.label !== 'gay') $('panel').style.setProperty('--fill', s.label);
  else $('panel').style.removeProperty('--fill');
  if (document.activeElement !== size) { size.value = Math.round(s.textScale * 100); showSize(); }
  showText(s);
  $('modes').replaceChildren(...s.modes.map((m) => {
    const btn = document.createElement('button');
    btn.textContent = m.id === 'palette' ? 'Palette' : m.label.split(' (')[0];
    btn.title = m.label;
    btn.classList.toggle('on', m.id === s.colorMode);
    btn.addEventListener('click', () => act('colormode', m.id));
    return btn;
  }));
  $('synced').textContent = s.synced + ' · press Sync when you hear a line start';
  paint();
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (view) openView(null);
  else act('close');
});
