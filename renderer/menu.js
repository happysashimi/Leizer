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
const LABELS = { size: 'Text size', colours: 'Colours', font: 'Font', lang: 'Romanisation', style: 'Lyrics style', lyrics: 'Language', editor: 'Your colours', lockin: 'Lock in', screen: 'Screen', place: 'Position', app: 'Settings', sync: 'Sync', search: 'Search' };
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
document.querySelectorAll('[data-position]').forEach((b) => b.addEventListener('click', () => act('position', b.dataset.position)));
document.querySelectorAll('[data-trshow]').forEach((b) => b.addEventListener('click', () => act('transshow', b.dataset.trshow)));

// a sliding switch: options in a row, the chosen one marked by a white block that slides (or is dragged)
// between them. Used where there are only a few choices of one thing.
function makeSeg(el) {
  const opts = [...el.querySelectorAll('button')];
  const thumb = document.createElement('i');
  thumb.className = 'thumb';
  el.prepend(thumb);
  for (const b of opts) { const slot = document.createElement('u'); slot.className = 'slot'; el.prepend(slot); b.seat = slot; b.addEventListener('mouseenter', () => slot.classList.add('hi')); b.addEventListener('mouseleave', () => slot.classList.remove('hi')); }
  let dragX = null, moved = false;
  const place = (b, x) => {
    for (const o of opts) { o.seat.style.left = `${o.offsetLeft}px`; o.seat.style.width = `${o.offsetWidth}px`; }
    if (!b) return;
    thumb.style.width = `${b.offsetWidth}px`;
    thumb.style.left = `${x ?? b.offsetLeft}px`;
  };
  const nearest = (x) => opts.reduce((best, o) => (Math.abs(o.offsetLeft + o.offsetWidth / 2 - x) < Math.abs(best.offsetLeft + best.offsetWidth / 2 - x) ? o : best));
  el.addEventListener('pointerdown', (e) => {
    if (el.classList.contains('off')) return;
    dragX = e.clientX; moved = false;
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (dragX === null) return;
    if (Math.abs(e.clientX - dragX) > 4) moved = true;
    if (!moved) return;
    el.classList.add('dragging');
    const r = el.getBoundingClientRect(), w = thumb.offsetWidth;
    const x = Math.min(Math.max(e.clientX - r.left - w / 2, 0), r.width - w);
    place(opts.find((o) => o.classList.contains('on')) || opts[0], x);
    const n = nearest(x + w / 2);
    for (const o of opts) o.classList.toggle('lit', o === n);
  });
  const end = (e) => {
    if (dragX === null) return;
    dragX = null;
    el.classList.remove('dragging');
    for (const o of opts) o.classList.remove('lit');
    const r = el.getBoundingClientRect();
    const b = moved ? nearest(parseFloat(thumb.style.left) + thumb.offsetWidth / 2) : opts.find((o) => { const q = o.getBoundingClientRect(); return e.clientX >= q.left && e.clientX <= q.right; }) || nearest(e.clientX - r.left);
    for (const o of opts) o.classList.toggle('on', o === b);
    place(b);
    b.click();
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  opts.forEach((b) => b.addEventListener('pointerdown', (e) => e.preventDefault()));
  el.update = () => {
    if (dragX !== null || !el.offsetWidth) return; // not laid out yet: the observer below tries again once it is
    const first = !el.classList.contains('ready');
    if (first) el.classList.add('dragging'); // the first placement jumps straight there, no slide in from the left
    place(opts.find((o) => o.classList.contains('on')));
    el.classList.add('ready');
    if (first) requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('dragging')));
  };
  new ResizeObserver(() => el.update()).observe(el); // measured again whenever its size settles (fonts, slants, showing)
  return el;
}
const segs = [...document.querySelectorAll('.seg')].map(makeSeg);
addEventListener('resize', () => segs.forEach((g) => g.update()));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') act('closemenu'); });

// drag the window by its title strip; flick it and it glides (main.js does the moving)
{
  const head = document.querySelector('header');
  let held = null;
  head.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button')) return; // the ✕ is still a button
    held = { sx: e.screenX, sy: e.screenY, moved: false };
    head.setPointerCapture(e.pointerId);
    head.classList.add('held');
    act('dragstart');
  });
  head.addEventListener('pointermove', (e) => {
    if (!held || (e.screenX === held.sx && e.screenY === held.sy)) return;
    held.moved = true;
    act('dragmove');
  });
  const up = () => {
    if (!held) return;
    head.classList.remove('held');
    act('dragend', held.moved);
    held = null;
  };
  head.addEventListener('pointerup', up);
  head.addEventListener('pointercancel', up);
}

// one angle for every slant: each block leans by a quarter of its own height (tabs, buttons, boxes alike)
const SLANTED = 'button:not(.x), header h2, #idle span, .sample, #searchForm input, #gname, select';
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
  if (s.langs) wheelShow(s.langs, s.translate || '');
  document.querySelectorAll('[data-trshow]').forEach((b) => b.classList.toggle('on', b.dataset.trshow === s.transShow));
  $('trShow').classList.toggle('off', !s.translate);
}
size.addEventListener('input', () => { showSize(); act('textscale', size.value / 100); });
size.addEventListener('change', () => act('textscale-save', size.value / 100));

// ---------- the language wheel ----------
// Languages round a wheel like spokes; the one in the white box (at 3 o'clock, where it reads straight
// across) is the one in use. Drag to spin it (it keeps turning a little, then settles on one), click a
// language to bring it to the box, or scroll.
const SHORT = { 'Bahasa Indonesia': 'Indonesia' };
let wheelItems = null, rot = 0, spin = null, wheelCode = null;
const STEP = () => 360 / wheelItems.length;
const norm360 = (a) => ((a % 360) + 360) % 360;
const atIndex = () => ((Math.round(-rot / STEP()) % wheelItems.length) + wheelItems.length) % wheelItems.length;
function wheelDraw() {
  const st = STEP(), sel = atIndex();
  $('wheelBg').style.transform = `rotate(${rot}deg)`;
  $('wheelSpokes').querySelectorAll('.spoke').forEach((el, i) => {
    const a = norm360(i * st + rot);
    const flip = a > 90 && a < 270; // the left half would read upside down: turn those round
    el.style.transform = `rotate(${a}deg)${flip ? ' rotate(180deg)' : ''}`;
    el.classList.toggle('flip', flip);
    el.classList.toggle('in', i === sel);
  });
}
function wheelBuild(langs) {
  wheelItems = [['', 'Off'], ...langs.map(([c, n]) => [c, SHORT[n] || n])];
  $('wheel').style.setProperty('--step', `${360 / wheelItems.length}deg`);
  $('wheelSpokes').replaceChildren(...wheelItems.map(([code, name], i) => {
    const el = document.createElement('div');
    el.className = 'spoke';
    el.innerHTML = '<span></span>';
    el.firstChild.textContent = name;
    el.dataset.i = i;
    return el;
  }));
}
function wheelTo(i, animate) { // turn so item i sits in the box, the short way round
  const target = -i * STEP();
  let d = norm360(target - rot); if (d > 180) d -= 360;
  if (!animate) { rot += d; return wheelDraw(); }
  const from = rot, t0 = performance.now(), dur = 380;
  cancelAnimationFrame(spin);
  const step = (t) => {
    const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    rot = from + d * e;
    wheelDraw();
    if (k < 1) spin = requestAnimationFrame(step); else { spin = null; wheelPick(); }
  };
  spin = requestAnimationFrame(step);
}
function wheelPick() {
  const code = wheelItems[atIndex()][0];
  if (code !== wheelCode) { wheelCode = code; act('translate', code); }
}
let wheelHeld = false;
function wheelShow(langs, code) {
  if (!wheelItems) { wheelBuild(langs); wheelCode = code; wheelTo(Math.max(0, wheelItems.findIndex((x) => x[0] === code)), false); return; }
  if (wheelHeld || spin) return; // you're turning it: don't fight
  if (code !== wheelCode) { wheelCode = code; wheelTo(Math.max(0, wheelItems.findIndex((x) => x[0] === code)), true); }
}
if (NAME === 'lyrics') {
  const w = $('wheel');
  const angleAt = (e) => { const r = w.getBoundingClientRect(); return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * 180 / Math.PI; };
  let last = 0, lastT = 0, vel = 0, moved = 0, downOn = null;
  w.addEventListener('pointerdown', (e) => {
    if (!wheelItems) return;
    cancelAnimationFrame(spin); spin = null;
    wheelHeld = true; moved = 0; vel = 0;
    last = angleAt(e); lastT = performance.now();
    downOn = e.target.closest('.spoke');
    w.setPointerCapture(e.pointerId);
    w.classList.add('held');
  });
  w.addEventListener('pointermove', (e) => {
    if (!wheelHeld) return;
    const a = angleAt(e), now = performance.now();
    let d = a - last; if (d > 180) d -= 360; if (d < -180) d += 360;
    rot += d; moved += Math.abs(d);
    vel = 0.7 * vel + 0.3 * (d / Math.max(1, now - lastT)); // degrees a millisecond, smoothed
    last = a; lastT = now;
    wheelDraw();
  });
  const release = () => {
    if (!wheelHeld) return;
    wheelHeld = false;
    w.classList.remove('held');
    if (moved < 3) { if (downOn) wheelTo(+downOn.dataset.i, true); return; } // a click: bring that one round
    if (performance.now() - lastT > 80) vel = 0; // held still before letting go: no fling
    let t0 = performance.now();
    const coast = (t) => { // keeps turning, slowing down, then settles on the nearest
      const dt = t - t0; t0 = t;
      rot += vel * dt; vel *= Math.pow(0.994, dt);
      wheelDraw();
      if (Math.abs(vel) > 0.03) spin = requestAnimationFrame(coast);
      else { spin = null; wheelTo(atIndex(), true); }
    };
    spin = requestAnimationFrame(coast);
  };
  w.addEventListener('pointerup', release);
  w.addEventListener('pointercancel', release);
  w.addEventListener('wheel', (e) => { e.preventDefault(); if (wheelItems && !wheelHeld) wheelTo((atIndex() + (e.deltaY > 0 ? 1 : -1) + wheelItems.length) % wheelItems.length, true); }, { passive: false });
}

// ---------- your own colours: presets and the gradient editor ----------
const gradCss = (l, angle) => {
  const stops = l.stops.length === 1 ? [l.stops[0], { ...l.stops[0], p: 100 }] : l.stops;
  const list = stops.map((x) => `${x.c} ${x.p}%`).join(', ');
  return l.type === 'radial' ? `radial-gradient(circle, ${list})` : `linear-gradient(${angle ?? l.angle}deg, ${list})`;
};
const same = (a, b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
function swatch(name, look, on, del) {
  const b = document.createElement('button');
  b.className = 'swatch';
  b.style.setProperty('--sw', gradCss(look, 90));
  b.classList.toggle('on', on);
  const t = document.createElement('span');
  t.textContent = name;
  b.appendChild(t);
  if (del) {
    const x = document.createElement('i');
    x.textContent = '✕';
    x.title = 'Delete';
    x.addEventListener('click', (e) => { e.stopPropagation(); del(); });
    b.appendChild(x);
  }
  return b;
}
// Colours: one switch between following the screen and gradients; gradients holds the ready-made ones,
// yours, and + to make your own (which opens the editor beside it)
let tab = null;
function showTab(t) {
  tab = t;
  document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  document.querySelectorAll('[data-pane]').forEach((p) => { p.style.display = p.dataset.pane === t ? '' : 'none'; });
  $('colTabs').update();
}
if (NAME === 'colours') document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
function showPresets(s) {
  const custom = s.colorMode === 'custom';
  if (!tab) showTab(custom ? 'grad' : 'auto');
  const plus = document.createElement('button');
  plus.className = 'swatch plus';
  plus.innerHTML = '<span>+ Your own</span>';
  plus.title = 'Make your own gradient';
  plus.addEventListener('click', () => act('openeditor'));
  $('grads').replaceChildren(
    ...s.gradients.map((g, i) => {
      const b = swatch(g.name, g.look, custom && same(g.look, s.look));
      b.addEventListener('click', () => act('preset', i));
      return b;
    }),
    ...s.presets.map((g, i) => {
      const b = swatch(g.name, g.look, custom && same(g.look, s.look), () => act('delpreset', i));
      b.addEventListener('click', () => act('mine', i));
      return b;
    }),
    plus,
  );
}

// the editor: a bar of colour stops (click to add, drag to move, drag off to remove), a colour field for
// the picked stop, across or from the middle, and an angle
let look = null, picked = 0, dragging = false, sendQueued = false;
function sendLook() { // at most once a frame while dragging
  if (sendQueued) return;
  sendQueued = true;
  requestAnimationFrame(() => { sendQueued = false; act('look', look); });
}
function showEditor(s) {
  if (dragging) return;
  $('gname').placeholder = `Name it · Mine ${s.presets.length + 1}`;
  const next = s.look || (s.gradients && s.gradients[0].look);
  if (!next || same(next, look)) return;
  look = JSON.parse(JSON.stringify(next));
  picked = Math.min(picked, look.stops.length - 1);
  drawEditor();
}
function drawEditor() {
  if (!look) return;
  $('gtrack').style.background = gradCss({ ...look, type: 'linear' }, 90);
  $('gbar').querySelectorAll('.gstop').forEach((x) => x.remove());
  look.stops.forEach((st, i) => {
    const h = document.createElement('div');
    h.className = 'gstop' + (i === picked ? ' on' : '');
    h.style.left = `${st.p}%`;
    h.style.setProperty('--c', st.c);
    h.dataset.i = i;
    $('gbar').appendChild(h);
  });
  document.querySelectorAll('[data-dir]').forEach((b) => b.classList.toggle('on', look.type === 'radial' ? b.dataset.dir === 'radial' : b.dataset.dir === String(look.angle)));
}
const hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
const rgbOf = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
function colourAt(p) { // the bar's colour at p%, for a new stop
  const st = look.stops;
  if (p <= st[0].p) return st[0].c;
  if (p >= st[st.length - 1].p) return st[st.length - 1].c;
  const k = st.findIndex((x) => x.p >= p);
  const a = st[k - 1], b = st[k], t = (p - a.p) / Math.max(1, b.p - a.p);
  const A = rgbOf(a.c), B = rgbOf(b.c);
  return hex(...A.map((v, j) => v + (B[j] - v) * t));
}
function hslHex(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return hex(f(0) * 255, f(8) * 255, f(4) * 255);
}
if (NAME === 'editor') {
  const bar = $('gbar');
  const pAt = (e) => { const r = $('gtrack').getBoundingClientRect(); return Math.round(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100))); };
  bar.addEventListener('pointerdown', (e) => {
    if (!look) return;
    let i = e.target.classList.contains('gstop') ? +e.target.dataset.i : -1;
    if (i < 0) { // the bare bar: a new stop there, in the colour already there
      if (look.stops.length >= 6) return;
      const p = pAt(e);
      look.stops.push({ c: colourAt(p), p });
      look.stops.sort((a, b) => a.p - b.p);
      i = look.stops.findIndex((x) => x.p === p);
    }
    picked = i;
    dragging = true;
    bar.setPointerCapture(e.pointerId);
    const st = look.stops[i];
    const move = (ev) => {
      const off = Math.abs(ev.clientY - $('gtrack').getBoundingClientRect().top - 13) > 45 && look.stops.length > 1;
      st.p = pAt(ev);
      st.gone = off;
      look.stops.sort((a, b) => a.p - b.p);
      picked = look.stops.indexOf(st);
      drawEditor();
      bar.querySelector(`.gstop[data-i="${picked}"]`)?.classList.toggle('gone', off);
      sendLook();
    };
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      dragging = false;
      if (st.gone) { look.stops = look.stops.filter((x) => x !== st); picked = 0; }
      delete st.gone;
      drawEditor();
      act('look', look);
    };
    addEventListener('pointermove', move); // the whole window, so dragging off the bar is still followed
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    drawEditor();
    sendLook();
  });
  // the colour field: across, every hue; down, from white through the full colour to black. Greys in the last strip.
  const pick = (el, at) => (e) => {
    if (!look) return;
    const r = el.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    look.stops[picked].c = at(x, y);
    drawEditor();
    sendLook();
  };
  for (const [el, at] of [[$('field'), (x, y) => (x > 0.9 ? hslHex(0, 0, 1 - y) : hslHex((x / 0.9) * 360, 1, 1 - y))]]) {
    const f = pick(el, at);
    el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); dragging = true; f(e); });
    el.addEventListener('pointermove', (e) => { if (e.buttons & 1) f(e); });
    el.addEventListener('pointerup', () => { dragging = false; act('look', look); });
  }
  document.querySelectorAll('[data-dir]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.dir === 'radial') look.type = 'radial'; else { look.type = 'linear'; look.angle = +b.dataset.dir; }
    drawEditor();
    act('look', look);
  }));
  $('gsaveForm').addEventListener('submit', (e) => { // Save, or Enter in the name
    e.preventDefault();
    act('look', look);
    act('savepreset', $('gname').value);
    $('gname').value = '';
  });
}

// ---------- the record: search for songs and their lyrics ----------
// Works with nothing playing too: clicking a result then opens it on YouTube. While a song is on, clicking a
// result uses its lyrics for that song.
const q = $('q');
let searchedFor = null; // the song the search box was filled in for
let hadSong = null, asked = false, last = null; // last: the results on show
function songLine(s) { return s.song ? `${s.song.title} ${s.song.artist}`.trim() : ''; }
function showSearch(s) {
  const can = !!s.song;
  $('nowFound').textContent = !can ? 'Find a song by its name or a line you remember. Click it to open YouTube'
    : !s.found ? 'No lyrics found for this song yet'
    : `Showing lyrics from ${s.found}${s.picked ? '' : ', found automatically'}`;
  $('how').textContent = 'Wrong lyrics? Click the right version below';
  $('how').style.display = can ? '' : 'none';
  $('unpick').style.display = s.picked ? '' : 'none';
  if (can !== hadSong) { hadSong = can; if (last) showResults(); } // clicking a result now means something else
  if (!can) { if (!asked) { asked = true; q.focus(); } return; }
  const key = songLine(s);
  if (key !== searchedFor && q.value.trim() && q.value !== searchedFor) { searchedFor = key; return; } // you're looking for something else: leave it alone
  if (key !== searchedFor) { // a new song: start with its name, and search straight away
    searchedFor = key;
    q.value = key;
    runSearch(true);
    q.focus();
    q.select();
  }
}
function message(text) {
  last = null;
  const p = document.createElement('p');
  p.className = 'msg';
  p.textContent = text;
  $('results').replaceChildren(p);
}
function runSearch(auto = false) {
  const text = q.value.trim();
  if (!text) return;
  message('Searching…');
  act('search', { q: text, auto });
}
$('searchForm').addEventListener('submit', (e) => { e.preventDefault(); runSearch(); });
const length = (sec) => (sec ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : '');
window.bridge.on('results', (r) => {
  const { items } = r;
  if (!items) return message('Couldn’t search. Are you online?');
  if (!items.length) return message('Nothing found. Try the song’s name, or a longer piece of a line');
  last = r;
  showResults();
  $('results').scrollTop = 0;
});
function showResults() {
  const { items, current } = last, can = !!(state && state.song);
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
    if (it.line) { const l = document.createElement('small'); l.textContent = `“${it.line}”`; t.appendChild(l); b.classList.add('lined'); } // the words you typed, as sung
    const m = document.createElement('span');
    m.className = 'm';
    m.textContent = length(it.duration);
    if (it.script) { const tag = document.createElement('b'); tag.textContent = it.script; m.appendChild(tag); }
    const using = document.createElement('b');
    using.className = 'using';
    using.textContent = '✓ Showing';
    m.appendChild(using);
    b.append(t, m);
    b.title = `${it.title} — ${it.artist} (${can ? `use these lyrics, from ${it.from}` : 'play on YouTube'})`;
    b.addEventListener('click', () => {
      if (!can) return act('play', { title: it.title, artist: it.artist });
      last.current = it.id;
      document.querySelectorAll('#results .hit-row').forEach((x) => x.classList.toggle('on', x === b));
      act('pick', it.id);
    });
    return b;
  }));
  slant();
}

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
  if (NAME === 'colours') showPresets(s);
  if (NAME === 'lockin') {
    $('lockBtn').firstElementChild.textContent = s.locked ? 'Stop locking in' : 'Draw a box';
    $('lockNote').textContent = s.locked ? 'Lyrics are going around your box' : "Lyrics go around what you're reading";
  }
  if (NAME === 'screen') {
    const opts = [['primary', 'Main screen'], ['all', 'Every screen'], ...(s.displays.length > 1 ? s.displays.map((d) => [d.id, d.label]) : [])];
    $('screens').replaceChildren(...opts.map(([id, label]) => {
      const b = document.createElement('button');
      b.className = 'opt';
      b.textContent = label;
      b.classList.toggle('on', s.screen === id);
      b.addEventListener('click', () => act('screen', id));
      return b;
    }));
    $('oneScreen').style.display = s.displays.length > 1 ? 'none' : '';
  }
  if (NAME === 'place') {
    document.querySelectorAll('[data-position]').forEach((b) => b.classList.toggle('on', b.dataset.position === s.position));
    const b = s.bounds; // your own area, drawn to scale in its little screen
    $('areaBox').style.display = b ? '' : 'none';
    if (b) Object.assign($('areaBox').style, { left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` });
    $('areaPlus').style.display = b ? 'none' : '';
    $('areaLbl').textContent = s.position === 'area' ? 'Redraw' : b ? 'Your own' : 'Draw your own';
  }
  if (NAME === 'editor') showEditor(s);
  $('synced').textContent = s.synced;
  if (NAME === 'search') showSearch(s);
  slant();
  segs.forEach((g) => g.update());
});
