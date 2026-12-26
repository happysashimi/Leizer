// The tray panel: the LEIZER cover. Each letter is a setting; hover shows its name, click uses it.
// Colours, Text and Sync open their own screen over the cover; the record opens the lyrics search.
// Every screen has a back button. Esc goes back one screen, then closes the panel.
const $ = (id) => document.getElementById(id);
const act = window.bridge.act;
let state = null, hover = null, screen = null; // screen: the open screen's name, null = the cover
let moved = false; // letters light only once the mouse really moves over them, not when the panel opens under it

// letter boxes on the 520x292 cover (from the title art: 7.png scaled by 0.2752, placed at 27,31)
const TOP = 31, BOTTOM = 193;
const LETTERS = [
  { key: 'lockin', x0: 29, x1: 95, name: (s) => (s.locked ? 'Stop locking in' : 'Lock in') },
  { key: 'colours', x0: 111, x1: 179, name: () => 'Colours', screen: true },
  { key: 'text', x0: 195, x1: 226, name: () => 'Text', screen: true },
  { key: 'sync', x0: 242, x1: 314, name: () => 'Sync', screen: true },
  { key: 'toggle', x0: 331, x1: 399, name: (s) => (s.visible ? 'Hide lyrics' : 'Show lyrics') },
  { key: 'quit', x0: 417, x1: 496, name: () => 'Quit' },
];
const DISC = { x0: 140, x1: 380, name: () => 'Search lyrics' };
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
  L.hit.addEventListener('click', () => (L.screen ? go(L.key) : act(L.key)));
  $('hits').appendChild(L.hit);
}
hoverable($('discHit'), DISC);
$('discHit').addEventListener('click', () => go('search'));
function hoverable(el, what) {
  el.addEventListener('mouseenter', () => { if (moved) { hover = what; paint(); } });
  el.addEventListener('mousemove', () => { if (!moved || hover !== what) { moved = true; hover = what; paint(); } });
  el.addEventListener('mouseleave', () => { if (hover === what) hover = null; paint(); });
}

// ---------- menus ----------
// Each menu is a card that pops up above the cover like a small window of its own; a menu inside it
// (Text > Font) cascades on top. ✕ or Esc closes the top card; clicking the cover closes them all.
const SCREENS = {};
for (const el of document.querySelectorAll('.screen')) {
  const name = el.dataset.screen;
  const back = el.dataset.back || null;
  const card = document.createElement('div');
  card.className = 'card';
  const header = document.createElement('header');
  header.innerHTML = '<h2></h2><button class="x" title="Close (Esc)">✕</button>';
  header.querySelector('h2').textContent = el.dataset.name;
  header.querySelector('.x').addEventListener('click', () => go(back));
  card.append(header, ...el.childNodes);
  el.append(card);
  if (back) el.classList.add('l2');
  SCREENS[name] = { el, back };
}

const H = 292, H_MENU = 480, H_SEARCH = 600; // window heights: just the cover, a menu above it, the search
function go(name) {
  screen = name || null;
  hover = null;
  const chain = new Set();
  for (let n = screen; n; n = SCREENS[n].back) chain.add(n); // this card and the ones under it
  for (const [n, s] of Object.entries(SCREENS)) s.el.classList.toggle('on', chain.has(n));
  document.body.classList.toggle('menu-open', !!screen);
  act('height', !screen ? H : screen === 'search' ? H_SEARCH : H_MENU);
  if (screen === 'search') openSearch();
  paint();
}
$('scrim').addEventListener('click', () => go(null));

// the empty space around the cards lets the mouse through to the desktop (a click there closes the panel)
let through = false;
document.addEventListener('mousemove', (e) => {
  const solid = !!e.target.closest('#panel, .screen.on');
  if (solid === !through) return;
  through = !solid;
  act('passthrough', through);
});

// lit letters: the one under the mouse and the ones that are switched on
function paint() {
  if (!state) return;
  for (const L of LETTERS) {
    const lit = L === hover || (L.key === 'lockin' && state.locked) || (L.key === 'toggle' && !state.visible);
    L.glow.classList.toggle('on', lit);
  }
  document.body.classList.toggle('disc-hover', hover === DISC);
  const tag = $('tag');
  tag.classList.toggle('on', !!hover && !screen);
  if (hover) {
    tag.textContent = hover.name(state);
    const mid = (hover.x0 + hover.x1) / 2;
    tag.style.left = `${Math.max(4, Math.min(516 - tag.offsetWidth, mid - tag.offsetWidth / 2))}px`;
  }
}

document.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => act(b.dataset.act)));
document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go)));
document.querySelectorAll('[data-script]').forEach((b) => b.addEventListener('click', () => act('script', b.dataset.script)));

// ---------- Text: size, font, languages ----------
const size = $('size');
const FONTS = window.LyricFonts.FONTS;
function showSize() {
  $('sizeOut').textContent = `${size.value}%`;
  $('vSize').textContent = `${size.value}%`;
  $('sizeSample').firstElementChild.style.fontSize = `${Math.round((26 * size.value) / 100)}px`;
}
function styleSample(span, f, s) {
  span.style.fontFamily = f.stack;
  span.style.fontWeight = f.weight;
  span.className = `f-${f.id}`;
  span.textContent = s.script === 'roman' ? 'Sing it back · Yoru ni kakeru' : 'Sing it back · 夜に駆ける';
}
function showText(s) {
  const f = FONTS.find((x) => x.id === s.font) || FONTS[0];
  styleSample($('sizeSample').firstElementChild, f, s);
  styleSample($('fontSample').firstElementChild, f, s);
  const v = $('vFont');
  v.textContent = f.name;
  v.style.fontFamily = f.stack;
  $('vLang').textContent = s.script === 'roman' ? 'Romanised' : 'As written';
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
size.addEventListener('input', () => { showSize(); act('textscale', size.value / 100); });
size.addEventListener('change', () => act('textscale-save', size.value / 100));

// ---------- the record: search for lyrics ----------
const q = $('q');
let searchedFor = null; // the song the search box was filled in for
function songLine(s) { return s.song ? `${s.song.title} ${s.song.artist}`.trim() : ''; }
function openSearch() {
  const s = state;
  const key = s && s.song ? songLine(s) : null;
  if (key && key !== searchedFor) { // a new song: start with its name, and search straight away
    searchedFor = key;
    q.value = key;
    runSearch();
  }
  showNow(s);
  setTimeout(() => { q.focus(); q.select(); }, 230); // once the screen has slid in
}
function showNow(s) {
  if (!s) return;
  const can = !!s.song;
  q.disabled = !can;
  $('searchBtn').disabled = !can;
  $('nowFound').textContent = !can ? 'Play a song, then search for its lyrics'
    : s.found ? `Now: ${s.found}` : 'No lyrics found for this song yet';
  $('unpick').style.display = s.picked ? '' : 'none';
  if (!can) message('Nothing is playing');
}
function message(text) {
  const p = document.createElement('p');
  p.className = 'msg';
  p.textContent = text;
  $('results').replaceChildren(p);
}
function runSearch() {
  const text = q.value.trim();
  if (!text || q.disabled) return;
  message('Searching…');
  act('search', text);
}
$('searchForm').addEventListener('submit', (e) => { e.preventDefault(); runSearch(); });
const length = (sec) => (sec ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : '');
window.bridge.on('results', ({ items, current }) => {
  if (!items) return message('Couldn’t search. Are you online?');
  if (!items.length) return message('Nothing found. Try fewer words, or the name in its own language');
  $('results').replaceChildren(...items.map((it) => {
    const b = document.createElement('button');
    b.className = 'hit-row';
    b.classList.toggle('on', it.id === current);
    const t = document.createElement('span');
    t.className = 't';
    t.textContent = `${it.title} `;
    const who = document.createElement('i');
    who.textContent = `— ${it.artist}`;
    t.appendChild(who);
    const m = document.createElement('span');
    m.className = 'm';
    m.textContent = length(it.duration);
    for (const tagText of [it.script, it.from].filter(Boolean)) {
      const tag = document.createElement('b');
      tag.textContent = tagText;
      m.appendChild(tag);
    }
    b.append(t, m);
    b.title = `${it.title} — ${it.artist}`;
    b.addEventListener('click', () => {
      document.querySelectorAll('#results .hit-row').forEach((x) => x.classList.toggle('on', x === b));
      act('pick', it.id);
    });
    return b;
  }));
});

// ---------- state from the app ----------
window.bridge.on('panel', (s) => {
  state = s;
  if (s.opened) { hover = null; moved = false; go(null); }
  const b = document.body.classList;
  b.toggle('playing', s.playing);
  b.toggle('legacy', s.label === 'legacy');
  b.toggle('gay', s.label === 'gay');
  if (s.label !== 'legacy' && s.label !== 'gay') document.body.style.setProperty('--fill', s.label);
  else document.body.style.removeProperty('--fill');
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
  $('synced').textContent = s.synced;
  if (screen === 'search') showNow(s);
  paint();
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (screen) go(SCREENS[screen].back);
  else act('close');
});
