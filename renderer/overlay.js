// Renders lyric lines at random spots, typing them in letter by letter.
//  - "(backing vocals)" and repeated vocables ("ah", "ey-ya") become smaller boxes of their own
//  - repeated words/phrases ("stay, stay, stay") step across the screen, spaced by their length
//  - words that "say the title" are highlighted
//  - "♪" lines and the final line sit dead center; the song's name closes the song
//  - each box picks light or dark ink depending on what's behind it
const T = window.LyricText;
const C = window.LyricColor;
const stage = document.getElementById('stage');
const caption = document.getElementById('caption');

let media = null;                  // latest state from the media bridge
let lyrics = null;                 // { lines: [{time, text}], source, title }
let sync = { scale: 1, shift: 0 }; // per-song timing: lyricTime = scale*songTime + shift
let backdrop = null;               // { w, h, lum, rgb, palette } tiny map of the screen, its 3 main colours
let colorMode = 'legacy';          // colour theory mode, from the tray (Ctrl+Alt+C cycles)
let scheme = null;                 // { hue, bar } for the whole screen in colour-theory modes
let songRate = null;               // this song's usual seconds per (weighted) letter
let bgSet = new Set();             // background phrases found by the whole-song scan
let zone = null;                   // "lock in" box { x, y, w, h }: lines flow around it
let textScale = 1;                 // text size from the tray panel's slider (1 = normal)
const sized = (px) => Math.round(px * textScale);
let shownIndex = -1;
let lastPos = 0;
let lastLineIndex = -1;            // index of the final sung line
const MAX_ON_SCREEN = 3;
let place = { position: 'anywhere', bounds: null }; // which part of the screen lines may use
let turnTimer = null;               // translation taking turns: when it replaces the line
let subs = false;                  // subtitles style: one plain line at the bottom instead of Leizer's scattered lines
const subBox = document.getElementById('subs');

window.bridge.on('media', (s) => {
  const songChanged = !media || !s || s.title !== media.title || s.artist !== media.artist;
  media = s;
  if (songChanged) caption.style.removeProperty('--src'); // until we know the new player
  if (songChanged && s && s.title) showCaption(`♪ ${s.title}${s.artist ? ' — ' + s.artist : ''}`);
});
window.bridge.on('lyrics', (l) => {
  lyrics = l;
  bgSet = l ? T.findBackgroundPhrases(l.lines) : new Set();
  lastLineIndex = l ? l.lines.findLastIndex((x) => x.text && !T.isNote(x.text)) : -1;
  songRate = l ? singingRate(l.lines) : null;
  clearAll(); // null = still searching, or nothing found
});
window.bridge.on('sync', (v) => { sync = v; });
window.bridge.on('textscale', (v) => { textScale = v; document.documentElement.style.setProperty('--subscale', v); });
window.bridge.on('font', (id) => { // from the next line on
  const f = window.LyricFonts.FONTS.find((x) => x.id === id) || window.LyricFonts.FONTS[0];
  document.documentElement.style.setProperty('--lyric-font', f.stack);
  document.documentElement.style.setProperty('--lyric-weight', f.weight);
  for (const x of window.LyricFonts.FONTS) document.documentElement.classList.toggle(`font-${x.id}`, x === f);
});
window.bridge.on('style', (v) => {
  subs = v === 'subs';
  document.documentElement.classList.toggle('subs', subs);
  clearAll(); // the line that's playing comes back in the new style
});
window.bridge.on('look', (l) => { // your own colours: a gradient, as CSS
  if (!l) return;
  const stops = l.stops.length === 1 ? [l.stops[0], { ...l.stops[0], p: 100 }] : l.stops;
  const list = stops.map((x) => `${x.c} ${x.p}%`).join(', ');
  document.documentElement.style.setProperty('--grad', l.type === 'radial' ? `radial-gradient(circle, ${list})` : `linear-gradient(${l.angle}deg, ${list})`);
});
window.bridge.on('place', (p) => { place = p || place; });
window.bridge.on('zone', (z) => { zone = z; placeCaption(); });
window.bridge.on('toast', (t) => showCaption(t));
window.bridge.on('backdrop', (b) => { backdrop = b; updateScheme(); });
window.bridge.on('colormode', (m) => {
  colorMode = m;
  document.documentElement.classList.toggle('gay', m === 'gay'); // rainbow, all handled in CSS
  document.documentElement.classList.toggle('custom', m === 'custom'); // your own gradient
  updateScheme();
});

// One colour scheme for the screen: the text's tint, the loading flash / title words, and the bar.
// Legacy keeps the bar on the player's colour (green Spotify, red YouTube...).
function updateScheme() {
  scheme = C.schemeFor(colorMode, backdrop && backdrop.palette, screenAverage());
  if (scheme) caption.style.setProperty('--bar', scheme.bar);
  else caption.style.removeProperty('--bar');
}
function screenAverage() {
  if (!backdrop || !backdrop.rgb) return null;
  const px = backdrop.rgb;
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < px.length; i += 3) { r += px[i]; g += px[i + 1]; b += px[i + 2]; }
  const n = px.length / 3;
  return { r: r / n, g: g / n, b: b / n };
}
// color of the bar on the "now playing" note: green Spotify, red YouTube, grey Apple, purple unknown
window.bridge.on('source', (src) => caption.style.setProperty('--src', src.color));

// ---------- timing ----------

function songPosition() {
  if (!media) return 0;
  let pos = media.position;
  if (media.playing && media.updatedAt) pos += (Date.now() - media.updatedAt) / 1000;
  if (media.duration) pos = Math.min(pos, media.duration);
  return sync.scale * pos + sync.shift;
}

function indexAt(pos) {
  const lines = lyrics.lines;
  let lo = 0, hi = lines.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= pos) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

function tick() {
  requestAnimationFrame(tick);
  if (!lyrics || !media) return;
  const pos = songPosition();
  const i = indexAt(pos);
  const jumped = Math.abs(pos - lastPos) > 2; // seek / skip / re-sync
  lastPos = pos;
  if (i === shownIndex && !jumped) return;
  if (jumped || i < shownIndex || i > shownIndex + 1) clearAll();
  shownIndex = i;
  clearTimeout(turnTimer);
  if (i < 0) return;
  const line = lyrics.lines[i];
  if (!line.text) { fadeAll(); return; } // instrumental gap
  const next = lyrics.lines[i + 1];
  const gap = next ? next.time - line.time : 4;
  // translation: under the line, instead of it, or taking turns (the original first, then halfway through, the translation)
  const tr = line.tr, how = lyrics.transShow;
  const text = tr && how === 'only' ? tr : line.text;
  const under = tr && how === 'below' ? tr : null;
  if (tr && how === 'turns' && gap > 2) {
    turnTimer = setTimeout(() => { if (shownIndex === i) (subs ? showSub(tr) : showLine(tr, gap / 2)); }, gap * 500);
  }
  if (subs) { showSub(text, under); return; }
  if (T.isNote(line.text)) showNote(line.text);
  else if (i === lastLineIndex) showFinale(text, next ? gap : null);
  else showLine(text, gap, under);
}
requestAnimationFrame(tick);

// How fast is this song sung? The time until the next line overestimates a line's length
// whenever a long instrumental or a slow chorus comes after it, so instead: learn the song's
// usual pace (seconds per letter, CJK letters weighted 2.5) from its typical lines, and
// guess how long each line is really sung for. Works for any language, since it's per song.
function singingRate(lines) {
  const r = [];
  lines.forEach((l, i) => {
    const next = lines[i + 1];
    if (!next || !l.text || T.isNote(l.text)) return;
    const gap = next.time - l.time, w = T.weight(l.text);
    if (gap > 0.3 && gap < 12 && w >= 4) r.push(gap / w);
  });
  if (r.length < 4) return null;
  r.sort((a, b) => a - b);
  return Math.max(0.03, Math.min(0.3, r[Math.floor(r.length * 0.4)])); // a bit under the median: long gaps skew it up
}
// seconds the line is actually sung for: never more than the gap, but no longer than its
// length at this song's pace (with some slack for held notes)
function sungFor(text, gap) {
  if (!songRate) return gap;
  return Math.min(gap, Math.max(1, T.weight(text) * songRate * 1.4 + 0.4));
}

// ---------- building boxes ----------

const rand = (a, b) => a + Math.random() * (b - a);

// one box of text; `hl` / `slow` = sets of character positions
function makeBox(text, cls, hl, slow) {
  const box = document.createElement('div');
  box.className = `box ${cls}`;
  const letters = [];
  let word = null; // letters are grouped per word, so wrapping only ever breaks between words
  [...text].forEach((ch, i) => {
    const s = document.createElement('span');
    s.className = 'ch' + (hl && hl.has(i) ? ' hl' : '');
    s.textContent = ch;
    s.dataset.slow = slow && slow.has(i) ? '1' : '';
    s.style.setProperty('--i', i); // rainbow mode: each letter a step further round the wheel
    if (ch === ' ') { word = null; box.appendChild(s); }
    else {
      if (!word) { word = document.createElement('span'); word.className = 'word'; box.appendChild(word); }
      word.appendChild(s);
    }
    letters.push(s);
  });
  return { box, letters };
}

// Builds one lyric line as a cluster of boxes, laid out relative to each other.
// raw: show the text as one box, no splitting (♪ lines, the song title)
// loose: every word is turned by itself, up to MAX_TILT. Nothing around it is turned as well,
//        so that's the whole angle you see. Set once here, so words never wobble.
const MAX_TILT = 3;
function buildCluster(text, size, { raw = false, gap = 4, loose = false, under = null } = {}) {
  const segs = raw
    ? [{ text, kind: 'main', join: 'start', hl: new Set(), slow: new Set() }]
    : T.analyzeLine(text, { bgSet, title: lyrics && lyrics.title, gap });
  const cluster = document.createElement('div');
  cluster.className = 'cluster' + (Math.random() < 0.12 ? ' accent' : '');
  cluster.style.setProperty('--size', `${size}px`);
  cluster.style.setProperty('--tilt', loose ? '0deg' : `${rand(-2.5, 2.5).toFixed(2)}deg`);
  cluster.style.visibility = 'hidden';
  stage.appendChild(cluster);

  const built = segs.map((sg) => ({ ...sg, ...makeBox(sg.text, sg.kind, sg.hl, sg.slow) }));
  built.forEach((b) => cluster.appendChild(b.box));

  const dir = Math.random() < 0.5 ? 1 : -1; // stairs go up or down
  let lineX = 0, prev = null, lastMain = null;
  let bgvAt = null;      // where the next backing box goes
  let bgvBottom = null;  // lowest edge of backing boxes placed since the last main box
  for (const b of built) {
    const w = b.box.offsetWidth, h = b.box.offsetHeight;
    let x = 0, y = 0;
    if (b.join === 'bgv') {
      // backing vocals: tucked under/over the main box they follow,
      // or, sung before the line, stacked above where the line will start
      if (!bgvAt) {
        bgvAt = lastMain
          ? { x: lastMain.x + lastMain.w * 0.4, y: lastMain.y + (dir > 0 ? lastMain.h * 0.95 : -h * 1.1) }
          : { x: 0, y: 0 };
      }
      ({ x, y } = bgvAt);
      bgvAt = { x: x + w * 0.6, y: y + (lastMain ? dir : 1) * h * 0.9 };
      bgvBottom = Math.max(bgvBottom ?? -Infinity, y + h);
    } else if (!prev) {
      // first main box; if a chant came first, start just under it
      if (bgvBottom != null) { x = size * rand(0.3, 0.9); y = bgvBottom + size * 0.05; lineX = x; }
    } else if (b.join === 'line') {
      // after a comma: a new line underneath, nudged a bit to the right (and clear of any chant)
      lineX += size * rand(0.3, 1.4);
      x = lineX;
      y = prev.y + prev.h * 0.92;
      if (bgvBottom != null) y = Math.max(y, bgvBottom + size * 0.05);
    } else if (b.join === 'stair') {
      x = prev.x + prev.w + size * 0.35;
      y = prev.y + dir * prev.h * 0.8;
    } else if (b.join === 'row') {
      // broken apart, but same height and angle so it still reads as a sentence
      x = prev.x + prev.w + size * rand(0.45, 0.8);
      y = prev.y + prev.h * rand(-0.12, 0.12);
      if (!loose) b.box.style.transform = `rotate(${rand(-1.5, 1.5).toFixed(2)}deg)`;
    } else if (b.join === 'frag') {
      // sentence fragments after a comma: like a row but further apart, each one a step lower
      x = prev.x + prev.w + size * rand(0.8, 1.3);
      y = prev.y + prev.h * rand(0.35, 0.55);
      if (bgvBottom != null) y = Math.max(y, bgvBottom + size * 0.05);
      if (!loose) b.box.style.transform = `rotate(${rand(-2, 2).toFixed(2)}deg)`;
    }
    b.box.style.left = `${x}px`;
    b.box.style.top = `${y}px`;
    const placed = { x, y, w, h };
    if (b.kind === 'main') { prev = placed; lastMain = placed; bgvAt = null; bgvBottom = null; }
  }

  // normalise so the cluster starts at 0,0
  const boxes = built.map((b) => b.box);
  const minX = Math.min(...boxes.map((b) => b.offsetLeft));
  const minY = Math.min(...boxes.map((b) => b.offsetTop));
  boxes.forEach((b) => {
    b.style.left = `${b.offsetLeft - minX}px`;
    b.style.top = `${b.offsetTop - minY}px`;
  });
  // the translation, smaller, under the whole line; it fades in rather than being typed
  if (under) {
    const t = document.createElement('div');
    t.className = 'box trbox';
    t.textContent = under;
    cluster.appendChild(t);
    t.style.left = `${size * 0.2}px`;
    t.style.top = `${Math.max(...boxes.map((b) => b.offsetTop + b.offsetHeight)) + size * 0.08}px`;
    boxes.push(t);
  }
  const w = Math.max(...boxes.map((b) => b.offsetLeft + b.offsetWidth));
  const h = Math.max(...boxes.map((b) => b.offsetTop + b.offsetHeight));
  cluster.style.width = `${w}px`;
  cluster.style.height = `${h}px`;

  if (loose) {
    for (const el of cluster.querySelectorAll('.word')) {
      el.tilt = `rotate(${rand(-MAX_TILT, MAX_TILT).toFixed(2)}deg)`;
      el.style.transform = el.tilt;
    }
  }
  return { cluster, built, boxes, letters: built.flatMap((b) => b.letters), w, h, size };
}

// Put a cluster on screen at x,y, choose ink per box, and reveal it.
function reveal(c, x, y) {
  c.cluster.style.left = `${x}px`;
  c.cluster.style.top = `${y}px`;
  for (const b of c.boxes) paint(b, x + b.offsetLeft, y + b.offsetTop, b.offsetWidth, b.offsetHeight);
  gradify(c.cluster);
  c.cluster.style.visibility = '';
}
// your own colours: each letter shows its own slice of one gradient laid over the whole box, so the
// gradient runs across the line even while the letters type in one by one
function gradify(root) {
  for (const box of root.querySelectorAll('.box')) {
    box.style.setProperty('--bw', `${box.offsetWidth}px`);
    box.style.setProperty('--bh', `${box.offsetHeight}px`);
    for (const ch of box.querySelectorAll('.ch')) {
      let x = 0, y = 0;
      for (let el = ch; el && el !== box; el = el.offsetParent) { x += el.offsetLeft; y += el.offsetTop; }
      ch.style.setProperty('--lx', x);
      ch.style.setProperty('--ly', y);
    }
  }
}

// Type letters in one by one, paced to how long the line is sung for (time until the next line):
// a line that drags on types slowly across that time; a fast rap line types fast.
// Dragged-out words (from ♪…♪) go at 0.15x speed on top of that.
const SLOW = 0.15;
function typeIn(letters, gap) {
  const n = Math.max(1, letters.length);
  const fast = n / Math.max(gap, 0.1) > 20;
  const perLetter = Math.max(fast ? 22 : 38, Math.min(240, (gap * 750) / n));
  let t = 0;
  for (const s of letters) {
    setTimeout(() => s.classList.add('on'), t);
    t += s.dataset.slow ? perLetter / SLOW : perLetter;
  }
  return t;
}

// ---------- the three kinds of line ----------

function showLine(text, gap, under = null) {
  const live = [...stage.querySelectorAll('.cluster:not(.out)')];
  live.slice(0, Math.max(0, live.length - (MAX_ON_SCREEN - 1))).forEach(fadeOut);
  stage.querySelectorAll('.cluster.note').forEach(fadeOut);

  const sung = sungFor(text, gap);
  const c = buildCluster(text, sized(rand(24, 34)), { gap: sung, loose: true, under });
  const { x, y } = zone ? flowSpot(c) : findSpot(c);
  clearSpot(c, x, y);
  reveal(c, x, y);
  settle(c);
  const typing = typeIn(c.letters, sung);
  setTimeout(() => fadeOut(c.cluster), Math.max(gap * 1000, typing) + 3000);
}

// "♪": dead center, gently pulsing, until the next line
function showNote(text) {
  fadeAll();
  const c = buildCluster(text.trim(), sized(44), { raw: true });
  c.cluster.classList.add('note', 'centered');
  c.cluster.style.setProperty('--tilt', '0deg');
  reveal(c, (innerWidth - c.w) / 2, (innerHeight - c.h) / 2);
  c.letters.forEach((s, k) => setTimeout(() => s.classList.add('on'), k * 120));
}

// The final line: dead center, then it sinks away and the song's name replaces it.
function showFinale(text, gap) {
  fadeAll();
  // the song ends on its own title: that line becomes the end card, typed at the line's pace
  if (lyrics && T.isTitleLine(text, lyrics.title)) {
    const n = [...lyrics.title].length;
    const perLetter = Math.max(38, Math.min(240, ((gap || 4) * 750) / Math.max(1, n)));
    showSongTitle({ perLetter, hold: Math.min(14000, Math.max(7500, (gap || 4) * 1000 + 4000)) });
    return;
  }
  const sung = sungFor(text, gap || 4);
  const c = buildCluster(text, sized(40), { gap: sung });
  c.cluster.classList.add('centered');
  c.cluster.style.setProperty('--tilt', '0deg');
  reveal(c, (innerWidth - c.w) / 2, (innerHeight - c.h) / 2);
  const typing = typeIn(c.letters, Math.min(sung, 4));

  const hold = Math.max(typing + 1500, Math.min((gap || 6) * 1000, 9000));
  const song = lyrics;
  setTimeout(() => {
    if (lyrics !== song) return; // song changed meanwhile
    c.cluster.classList.add('sink');
    setTimeout(() => c.cluster.remove(), 1600);
    setTimeout(showSongTitle, 350);
  }, hold);
}

// End card: the song's name, scaled to fit, with where it's from underneath a thin line.
// Short names type in; names that are still too long just rise in as a whole.
function showSongTitle({ perLetter = 55, hold = 7500 } = {}) {
  const name = (lyrics && lyrics.title) || (media && media.title);
  if (!name) return;
  const sub = (lyrics && lyrics.titleSub) || '';

  const card = document.createElement('div');
  card.className = 'endcard';
  const title = makeBox(name, 'main');
  title.box.classList.add('end-title');
  card.appendChild(title.box);
  let subBox = null;
  if (sub) {
    const rule = document.createElement('div');
    rule.className = 'end-rule';
    card.appendChild(rule);
    subBox = makeBox(sub, 'main');
    subBox.box.classList.add('end-sub');
    card.appendChild(subBox.box);
  }
  card.style.visibility = 'hidden';
  stage.appendChild(card);
  gradify(card);

  // scale the title down until it fits ~80% of the screen width
  const maxW = innerWidth * 0.8;
  let size = sized(46);
  card.style.setProperty('--size', `${size}px`);
  if (title.box.offsetWidth > maxW) {
    size = Math.max(sized(22), Math.floor((size * maxW) / title.box.offsetWidth));
    card.style.setProperty('--size', `${size}px`);
  }
  const tooLong = title.box.offsetWidth > maxW; // even at the smallest size
  if (tooLong) card.classList.add('wrap');

  const r = card.getBoundingClientRect();
  card.classList.toggle('ink-dark', isBright(r.left, r.top, r.width, r.height));
  card.style.visibility = '';

  if (tooLong) {
    // the whole thing rises in from below
    [...title.letters, ...(subBox ? subBox.letters : [])].forEach((s) => s.classList.add('static'));
    card.classList.add('rise');
  } else {
    title.letters.forEach((s, k) => setTimeout(() => s.classList.add('on'), k * perLetter));
    const after = title.letters.length * perLetter + 200;
    setTimeout(() => card.classList.add('ruled'), after);
    if (subBox) subBox.letters.forEach((s, k) => setTimeout(() => s.classList.add('on'), after + 300 + k * 30));
  }
  setTimeout(() => fadeOut(card), hold);
}

// ---------- "lock in": lines flow around the box ----------
// The box is an obstacle, not a new layout: a line keeps its size and spacing and runs up to the
// box, where a word may poke in by a few letters. A word that would go deeper moves, whole, to the
// other side, and the line carries on from there. No room left on that side? Then the rest breaks
// off and becomes a sentence of its own, at its own random spot, under the same rules.
// The ending (last line, title card) and "♪" lines ignore the box.
const MAX_INSIDE = 3; // letters of one word that may be in the box

function hitsZone(x, y, w, h) {
  return !!zone && x < zone.x + zone.w && x + w > zone.x && y < zone.y + zone.h && y + h > zone.y;
}

// a cluster's words in sung order, with where they sit in it
function wordsOf(c) {
  return c.built.flatMap((b) => [...b.box.querySelectorAll('.word')].map((el, i) => ({
    el, first: i === 0, kind: b.kind, join: b.join,
    x: b.box.offsetLeft + el.offsetLeft, y: b.box.offsetTop + el.offsetTop,
    w: el.offsetWidth, h: el.offsetHeight,
    letters: [...el.children].map((s) => s.offsetWidth),
  })));
}

// How far right a word at x,y has to move to clear the box. 0 = it's fine there.
function jumpFor(w, x, y, gap) {
  if (!hitsZone(x, y, w.w, w.h)) return 0;
  let inside = 0, at = x;
  for (const l of w.letters) { at += l; if (at > zone.x + 1) inside++; }
  if (inside <= MAX_INSIDE && inside < w.letters.length) return 0;
  return zone.x + zone.w + gap - x;
}

// Where the words land if their first one starts at X,Y. Stops at the first word there's no room
// for: fewer rects than words means the rest has to go somewhere else.
// rest: these words already broke off from the start of their line.
function flow(words, X, Y, gap, rest) {
  const right = innerWidth * 0.99, first = words[0];
  const out = [];
  let dx = 0, prevKind = null, mainDx = 0;
  for (const w of words) {
    const nx = X + w.x - first.x, y = Y + w.y - first.y;
    if (w.first && out.length) {
      const bgv = w.kind === 'bgv', afterBgv = prevKind === 'bgv';
      if (bgv && !afterBgv) mainDx = dx;
      if (!bgv && afterBgv) dx = mainDx; // backing vocals don't push the line along
      if (bgv) dx = Math.max(dx, X - nx); // their line may have broken off past where they'd sit
      if (w.join === 'line') {
        if (rest) break; // a new line underneath a broken-off piece: a piece of its own
        dx = 0;          // otherwise it starts from the left again
      }
    }
    prevKind = w.kind;
    dx += jumpFor(w, nx + dx, y, gap);
    if (out.length && nx + dx + w.w > right) break;
    out.push({ x: nx + dx, y, w: w.w, h: w.h });
  }
  return out;
}

// the strips left, right, above and below the box: where a line can start
function startAreas() {
  const L = innerWidth * 0.02, T0 = innerHeight * 0.03, R = innerWidth * 0.98, B = innerHeight * 0.94;
  const area = (x0, y0, x1, y1) => ({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  const zr = zone.x + zone.w + 10, zb = zone.y + zone.h + 4;
  return [
    area(L, T0, Math.min(R, zone.x), B), area(Math.max(L, zr), T0, R, B),
    area(L, T0, R, Math.min(B, zone.y - 4)), area(L, Math.max(T0, zb), R, B),
  ];
}

// Finds a spot for a line around the box, and for every piece of it that has to break off.
function flowSpot(c) {
  const words = wordsOf(c), rects = [];
  const taken = [...stage.querySelectorAll('.cluster, .endcard')].filter((o) => o !== c.cluster).flatMap(rectsOf);
  c.pieces = 0;
  while (rects.length < words.length) {
    const piece = pieceSpot(words.slice(rects.length), c.size * 0.35, taken, c.pieces++)
      .map((r) => ({ left: r.x, top: r.y, right: r.x + r.w, bottom: r.y + r.h }));
    rects.push(...piece);
    taken.push(...piece);
  }
  c.words = words;
  c.cluster.rects = rects;
  return { x: rects[0].left - words[0].x, y: rects[0].top - words[0].y };
}

// n words fit: where to break? At the last comma (or other break in the line) if there is one,
// else right there, but never leaving a single word for the next piece.
function breakAt(words, n) {
  if (n >= words.length) return n;
  for (let k = n; k >= 2; k--) {
    const next = words[k];
    if (next.kind !== 'bgv' && (next.first || /[,;.!?、，。！？]$/.test(words[k - 1].el.textContent))) return k;
  }
  const mainLeft = words.slice(n).filter((w) => w.kind !== 'bgv').length;
  return mainLeft === 1 && n >= 3 ? n - 1 : n;
}

// Random spot for one piece, at any height like always, so lines regularly meet the box and cross
// it. Takes the first spot that's on screen and clear of other text; otherwise the closest to that.
function pieceSpot(words, gap, taken, nth) {
  const W = innerWidth, H = innerHeight, first = words[0];
  const width = Math.max(...words.map((w) => w.x + w.w)) - first.x;
  const areas = startAreas().filter((a) => a.w >= first.w && a.h >= first.h);
  if (!areas.length) {
    // no room to start anywhere (the box covers everything, or one huge word): still show it, along
    // the bottom edge on the side with the most room
    const leftSide = zone.x >= W - (zone.x + zone.w);
    const x = leftSide ? W * 0.02 : Math.max(W * 0.02, W * 0.98 - width);
    const drop = Math.max(...words.map((w) => w.y + w.h)) - first.y; // how far it reaches below its first word
    const y = H * 0.94 - drop - nth * first.h * 1.3;
    const all = words.map((w) => ({ x: x + w.x - first.x, y: y + w.y - first.y, w: w.w, h: w.h }));
    const n = all.findIndex((r) => r.x + r.w > W * 0.99);
    return n < 0 ? all : all.slice(0, Math.max(1, n));
  }
  const top = Math.min(...areas.map((a) => a.y)), low = Math.max(...areas.map((a) => a.y + a.h)) - first.h;
  let best = null, bestBad = Infinity;
  for (let t = 0; t < 200; t++) {
    const Y = rand(top, low);
    const here = areas.filter((s) => Y >= s.y && Y + first.h <= s.y + s.h);
    if (!here.length) continue;
    // beside the box, mostly start on the left, so the line has a box to cross
    const a = here.length > 1 && Math.random() < 0.25 ? here[here.length - 1] : here[0];
    const X = rand(a.x, Math.max(a.x, Math.min(a.x + a.w - first.w, W * 0.98 - width)));
    const rects = flow(words, X, Y, gap, nth > 0);
    rects.length = breakAt(words, rects.length);
    const left = words.length - rects.length;
    let bad = 0;
    if (left && nth) bad += 3000;                             // one break per line, if it can be helped
    if (left && (left < 2 || rects.length < 2)) bad += 3000;  // and no single words left on their own
    for (const r of rects) {
      const offX = Math.max(0, -r.x) + Math.max(0, r.x + r.w - W);
      const offY = Math.max(0, H * 0.02 - r.y) + Math.max(0, r.y + r.h - H * 0.95);
      bad += (offX * r.h + offY * r.w) * 20;
      for (const o of taken) {
        const ox = Math.max(0, Math.min(r.x + r.w, o.right + 30) - Math.max(r.x, o.left - 30));
        const oy = Math.max(0, Math.min(r.y + r.h, o.bottom + 20) - Math.max(r.y, o.top - 20));
        bad += ox * oy;
      }
    }
    if (bad < bestBad) { best = rects; bestBad = bad; }
    if (bad === 0) break;
  }
  return best || flow(words, areas[0].x, areas[0].y, gap, nth > 0);
}

// what a line really covers: its words if it flows around the box, else the whole cluster
const rectsOf = (o) => o.rects || [o.getBoundingClientRect()];

// Move the words of a flowing line to where flowSpot put them.
function settle(c) {
  if (!c.words) return;
  const X = parseFloat(c.cluster.style.left), Y = parseFloat(c.cluster.style.top);
  c.boxes.forEach((b) => b.classList.remove('ink-dark')); // ink is per word here
  c.words.forEach((w, i) => {
    const r = c.cluster.rects[i];
    w.el.style.transform = `translate(${r.left - X - w.x}px, ${r.top - Y - w.y}px) ${w.el.tilt || ''}`;
    w.el.classList.add('own');
    paint(w.el, r.left, r.top, w.w, w.h);
  });
}

// ---------- placement & background ----------

// random spot that doesn't overlap what's on screen; wide lines may run off the right edge
// the part of the screen lines may land in: all of it, the centre, the upper or lower third,
// and inside your drawn area if there is one
function lineArea() {
  const W = innerWidth, H = innerHeight;
  let a = { x0: W * 0.05, x1: W * 0.95, y0: H * 0.07, y1: H * 0.88 };
  if (place.position === 'centre') a = { x0: W * 0.15, x1: W * 0.85, y0: H * 0.3, y1: H * 0.72 };
  if (place.position === 'upper') a = { ...a, y0: H * 0.05, y1: H * 0.38 };
  if (place.position === 'lower') a = { ...a, y0: H * 0.6, y1: H * 0.92 };
  const b = place.bounds;
  if (b) {
    const box = { x0: b.x * W, x1: (b.x + b.w) * W, y0: b.y * H, y1: (b.y + b.h) * H };
    const both = { x0: Math.max(a.x0, box.x0), x1: Math.min(a.x1, box.x1), y0: Math.max(a.y0, box.y0), y1: Math.min(a.y1, box.y1) };
    a = both.x1 - both.x0 > 80 && both.y1 - both.y0 > 40 ? both : box; // the two don't overlap: your area wins
  }
  return a;
}
function findSpot(c) {
  const W = innerWidth, H = innerHeight;
  const A = lineArea();
  // fading clusters count too: they're still visible for a moment
  const others = [...stage.querySelectorAll('.cluster, .endcard')]
    .filter((o) => o !== c.cluster)
    .map((o) => o.getBoundingClientRect());
  let best = null, bestOverlap = Infinity;
  for (let t = 0; t < 150; t++) {
    const x = rand(A.x0, Math.max(A.x0, Math.min(A.x1, W) - c.w));
    const y = rand(A.y0, Math.max(A.y0, Math.min(A.y1, H) - c.h));
    let overlap = 0;
    for (const r of others) {
      const ox = Math.max(0, Math.min(x + c.w, r.right + 30) - Math.max(x, r.left - 30));
      const oy = Math.max(0, Math.min(y + c.h, r.bottom + 20) - Math.max(y, r.top - 20));
      overlap += ox * oy;
    }
    if (overlap < bestOverlap) { best = { x, y }; bestOverlap = overlap; }
    if (overlap === 0) break;
  }
  return best;
}

// If no free spot was found, older lines in the way leave right away instead of overlapping.
function clearSpot(c, x, y) {
  for (const o of stage.querySelectorAll('.cluster')) {
    if (o === c.cluster) continue;
    const mine = c.cluster.rects || [{ left: x, top: y, right: x + c.w, bottom: y + c.h }];
    const hit = rectsOf(o).some((r) => mine.some((m) =>
      m.left < r.right + 10 && m.right > r.left - 10 && m.top < r.bottom + 6 && m.bottom > r.top - 6));
    if (!hit) continue;
    if (o.classList.contains('out')) { o.remove(); continue; } // already going: go now
    o.style.transition = 'opacity 250ms ease, filter 250ms ease, transform 250ms ease';
    fadeOut(o);
  }
}

// Ink for one box: legacy and "im gay" = light or dark by brightness (rainbow is done in CSS);
// colour-theory modes tint the text and accent from the screen's scheme, kept readable here.
function paint(box, x, y, w, h) {
  const ink = scheme && C.inkFor(scheme, bgColor(x, y, w, h));
  if (!ink) {
    box.style.removeProperty('--ink');
    box.style.removeProperty('--accent');
    box.classList.toggle('ink-dark', isBright(x, y, w, h));
    return;
  }
  box.style.setProperty('--ink', ink.ink);
  box.style.setProperty('--accent', ink.accent);
  box.classList.toggle('ink-dark', ink.dark); // dark ink gets a light halo
}

// average colour of the screen behind a rectangle
function bgColor(x, y, w, h) {
  if (!backdrop || !backdrop.rgb) return null;
  const sx = backdrop.w / innerWidth, sy = backdrop.h / innerHeight;
  const x0 = Math.max(0, Math.floor(x * sx)), x1 = Math.min(backdrop.w - 1, Math.ceil((x + w) * sx));
  const y0 = Math.max(0, Math.floor(y * sy)), y1 = Math.min(backdrop.h - 1, Math.ceil((y + h) * sy));
  let r = 0, g = 0, b = 0, n = 0;
  for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
    const i = (py * backdrop.w + px) * 3;
    r += backdrop.rgb[i]; g += backdrop.rgb[i + 1]; b += backdrop.rgb[i + 2]; n++;
  }
  return n ? { r: r / n, g: g / n, b: b / n } : null;
}

// Is the screen behind this rectangle bright? (median brightness, so our own text barely counts)
function isBright(x, y, w, h) {
  if (!backdrop) return false;
  const sx = backdrop.w / innerWidth, sy = backdrop.h / innerHeight;
  const x0 = Math.max(0, Math.floor(x * sx)), x1 = Math.min(backdrop.w - 1, Math.ceil((x + w) * sx));
  const y0 = Math.max(0, Math.floor(y * sy)), y1 = Math.min(backdrop.h - 1, Math.ceil((y + h) * sy));
  const vals = [];
  for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) vals.push(backdrop.lum[py * backdrop.w + px]);
  if (!vals.length) return false;
  vals.sort((a, b) => a - b);
  return vals[vals.length >> 1] > 150;
}

function fadeOut(el) {
  if (el.classList.contains('out')) return;
  el.classList.add('out');
  setTimeout(() => el.remove(), 1000);
}
function fadeAll() { stage.querySelectorAll('.cluster, .endcard').forEach(fadeOut); hideSub(); }

// Subtitles: the current line, plain, centred along the bottom. Swaps with a quick fade.
let subTimer;
function showSub(text, under = null) {
  clearTimeout(subTimer);
  const set = () => {
    subBox.querySelector('.a b').textContent = text;
    subBox.querySelector('.b b').textContent = under || '';
    subBox.classList.toggle('two', !!under);
  };
  if (!subBox.classList.contains('on')) { set(); subBox.classList.add('on'); return; }
  subBox.classList.add('swap');
  subTimer = setTimeout(() => { set(); subBox.classList.remove('swap'); }, 120);
}
function hideSub() { clearTimeout(subTimer); subBox.classList.remove('on', 'swap'); }
function clearAll() { shownIndex = -1; clearTimeout(turnTimer); fadeAll(); }

// The note sits bottom-left; if the "lock in" box is there, in the first free corner.
function placeCaption() {
  for (const k of ['left', 'top', 'bottom']) caption.style[k] = '';
  if (!zone) return;
  const w = caption.offsetWidth, h = caption.offsetHeight;
  const right = innerWidth - 28 - w, low = innerHeight - 70 - h;
  const spot = [[28, low], [28, 28], [right, low], [right, 28]].find(([x, y]) => !hitsZone(x, y, w, h));
  if (!spot) return;
  caption.style.left = `${spot[0]}px`;
  caption.style.top = `${spot[1]}px`;
  caption.style.bottom = 'auto';
}

let captionTimer;
function showCaption(text) {
  caption.textContent = text;
  placeCaption();
  caption.classList.add('show');
  clearTimeout(captionTimer);
  captionTimer = setTimeout(() => caption.classList.remove('show'), 4000);
}
