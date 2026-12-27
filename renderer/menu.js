// A menu window from the tray panel. The page shows the one menu named in its URL (?menu=font).
// "idle" in the URL: one of the Text windows, which rests as a big label (Text size, Font...) and turns
// into its controls while the mouse is on it. ✕ or Esc closes this window.
const $ = (id) => document.getElementById(id);
const act = window.bridge.act;
const params = new URLSearchParams(location.search);
const NAME = params.get('menu');
const section = document.querySelector(`section[data-menu="${NAME}"]`);
section.classList.add('on');
$('name').textContent = section.dataset.name;
document.title = section.dataset.name;
document.body.classList.toggle('deep', params.has('deep'));

// resting: just the big label; the mouse on the window brings the controls in, leaving puts the label back
const LABELS = { size: 'Text size', colours: 'Text colour', font: 'Font', lang: 'Romanisation', style: 'Lyrics style', lyrics: 'Language', sync: 'Sync', search: 'Lyrics' };
$('idleText').textContent = LABELS[NAME] || section.dataset.name;
$('name').textContent = LABELS[NAME] || section.dataset.name;
if (params.has('idle')) {
  document.body.classList.add('idle', 'resting');
  let pressed = false, leaveTimer = null;
  const rest = () => { if (!pressed && !document.documentElement.matches(':hover')) document.body.classList.add('resting'); };
  document.documentElement.addEventListener('mouseenter', () => { clearTimeout(leaveTimer); document.body.classList.remove('resting'); });
  document.documentElement.addEventListener('mouseleave', () => { clearTimeout(leaveTimer); leaveTimer = setTimeout(rest, 350); });
  addEventListener('pointerdown', () => { pressed = true; });
  addEventListener('pointerup', () => { pressed = false; clearTimeout(leaveTimer); leaveTimer = setTimeout(rest, 350); }); // let go of the slider outside
}
let state = null;

document.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => act(b.dataset.act)));
document.querySelectorAll('[data-script]').forEach((b) => b.addEventListener('click', () => act('script', b.dataset.script)));
document.querySelectorAll('[data-style]').forEach((b) => b.addEventListener('click', () => act('style', b.dataset.style)));
document.querySelectorAll('[data-trshow]').forEach((b) => b.addEventListener('click', () => act('transshow', b.dataset.trshow)));
$('trLang').addEventListener('change', () => act('translate', $('trLang').value));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') act('closemenu'); });

// one angle for every slant: each block leans by a quarter of its own height (tabs, buttons, boxes alike)
const SLANTED = 'button:not(.x), header h2, #idle span, .sample, #searchForm input, select';
function slant() {
  for (const el of document.querySelectorAll(SLANTED)) {
    const h = el.offsetHeight;
    if (h) el.style.setProperty('--sk', `${Math.round(h * 0.25)}px`);
  }
}
addEventListener('load', slant);

// ---------- Text: size, font, languages ----------
const size = $('size');
const FONTS = window.LyricFonts.FONTS;
function showSize() {
  $('sizeOut').textContent = `${size.value}%`;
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
  document.querySelectorAll('[data-style]').forEach((b) => b.classList.toggle('on', b.dataset.style === (s.style || 'leizer')));
  // translation: the language list once, then what's chosen; how to show it only matters once it's on
  const sel = $('trLang');
  if (!sel.options.length && s.langs) {
    sel.append(new Option('Off', ''), ...s.langs.map(([code, name]) => new Option(name, code)));
  }
  sel.value = s.translate || '';
  document.querySelectorAll('[data-trshow]').forEach((b) => { b.classList.toggle('on', b.dataset.trshow === s.transShow); b.disabled = !s.translate; });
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
    : !s.found ? 'No lyrics found for this song yet'
    : `Showing lyrics from ${s.found}${s.picked ? '' : ', found automatically'}`;
  $('how').style.display = can ? '' : 'none';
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
    if (it.script) { const tag = document.createElement('b'); tag.textContent = it.script; m.appendChild(tag); }
    const using = document.createElement('b');
    using.className = 'using';
    using.textContent = '✓ Showing';
    m.appendChild(using);
    b.append(t, m);
    b.title = `${it.title} — ${it.artist} (from ${it.from})`;
    b.addEventListener('click', () => {
      document.querySelectorAll('#results .hit-row').forEach((x) => x.classList.toggle('on', x === b));
      act('pick', it.id);
    });
    return b;
  }));
  slant();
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
  slant();
});
