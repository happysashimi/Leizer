// A menu window from the tray panel. The page shows the one menu named in its URL (?menu=font);
// "deep" in the URL means it was opened from another menu, so it's drawn in paper instead of ink.
// Opening a menu from here (Text > Font) spawns another window; ✕ or Esc closes this one.
const $ = (id) => document.getElementById(id);
const act = window.bridge.act;
const params = new URLSearchParams(location.search);
const NAME = params.get('menu');
const section = document.querySelector(`section[data-menu="${NAME}"]`);
section.classList.add('on');
$('name').textContent = section.dataset.name;
document.title = section.dataset.name;
document.body.classList.toggle('deep', params.has('deep'));
let state = null;

document.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => act(b.dataset.act)));
document.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => act('open', b.dataset.open)));
document.querySelectorAll('[data-script]').forEach((b) => b.addEventListener('click', () => act('script', b.dataset.script)));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') act('closemenu'); });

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
  $('sizeSample').firstElementChild.textContent = s.script === 'roman' ? 'Yoru ni kakeru' : 'Sing it back · 夜に駆ける';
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
function showSearch(s) {
  const can = !!s.song;
  q.disabled = !can;
  $('searchBtn').disabled = !can;
  $('nowFound').textContent = !can ? 'Play a song, then search for its lyrics'
    : s.found ? `Now: ${s.found}` : 'No lyrics found for this song yet';
  $('unpick').style.display = s.picked ? '' : 'none';
  if (!can) { searchedFor = null; return message('Nothing is playing'); }
  const key = songLine(s);
  if (key !== searchedFor) { // a new song: start with its name, and search straight away
    searchedFor = key;
    q.value = key;
    runSearch();
    q.focus();
    q.select();
  }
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
  document.body.classList.toggle('gay', s.label === 'gay');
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
  if (NAME === 'search') showSearch(s);
});
