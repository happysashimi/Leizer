// The tray panel: the LEIZER cover. Each letter is a setting; hover shows its name, click uses it.
// Drag the bare cover (anywhere that isn't a letter or the record) to move the panel.
// Colours, Text and Sync open a menu in a window of its own, and so does the record (the lyrics search).
// Esc closes the panel.
const $ = (id) => document.getElementById(id);
const act = window.bridge.act;
let state = null, hover = null;
let moved = false; // letters light only once the mouse really moves over them, not when the panel opens under it

// letter boxes on the 520x292 cover (from the title art: 7.png scaled by 0.2752, placed at 27,31)
const TOP = 31, BOTTOM = 193;
const LETTER_H = 172; // the drawn strip: all of the letters, short of AUDIO VISUALISER
// x0..x1: the letter's ink, for hovering. cell: the strip of the cover it's drawn in; the strips meet
// halfway across the gaps, so a letter's soft edge is never cut off.
const LETTERS = [
  { key: 'lockin', x0: 29, x1: 95, cell: [27, 103], name: (s) => (s.locked ? 'Stop locking in' : 'Lock in') },
  { key: 'colours', x0: 111, x1: 179, cell: [103, 187], name: () => 'Colours', menu: true },
  { key: 'text', x0: 195, x1: 226, cell: [187, 234], name: () => 'Text', menu: true },
  { key: 'sync', x0: 242, x1: 314, cell: [234, 322], name: () => 'Sync', menu: true },
  { key: 'toggle', x0: 331, x1: 399, cell: [322, 408], name: (s) => (s.visible ? 'Hide lyrics' : 'Show lyrics') },
  { key: 'quit', x0: 417, x1: 496, cell: [408, 497], name: () => 'Quit' },
];
const DISC = { key: 'search', x0: 140, x1: 380, name: () => 'Search lyrics' };
for (const L of LETTERS) {
  // the letter itself, one shape in one colour (white, or lit): the white letters aren't in the cover art,
  // so there's no second edge underneath to peek out
  L.glow = document.createElement('div');
  L.glow.className = 'glow';
  const [c0, c1] = L.cell;
  Object.assign(L.glow.style, { left: `${c0}px`, top: `${TOP}px`, width: `${c1 - c0}px`, height: `${LETTER_H}px` });
  L.glow.style.webkitMaskPosition = `${27 - c0}px 0px`;
  $('glows').appendChild(L.glow);
}

// What's under the mouse, to the pixel: the record (a circle, drawn in front), a letter's own shape, or
// the bare cover, which drags the panel. Boxes around the letters used to cover most of the panel.
const DISC_C = { x: 260, y: 290, r: 186 }; // the record's centre and reach, a little past its edge
const shape = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
let shapeReady = false;
const maskImg = new Image();
maskImg.onload = () => {
  shape.canvas.width = 469; shape.canvas.height = Math.round(469 * maskImg.height / maskImg.width);
  shape.drawImage(maskImg, 0, 0, shape.canvas.width, shape.canvas.height);
  shapeReady = true;
};
maskImg.src = 'glow-mask.png';
function inLetter(x, y) { // any letter ink within 3px, so thin strokes are easy to hit
  if (!shapeReady) return true;
  const px = Math.round(x - 27), py = Math.round(y - 31);
  const d = shape.getImageData(px - 3, py - 3, 7, 7).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 60) return true;
  return false;
}
function targetAt(x, y) {
  if (Math.hypot(x - DISC_C.x, y - DISC_C.y) <= DISC_C.r) return DISC;
  if (y < TOP || y > BOTTOM) return null;
  const L = LETTERS.find((l) => x >= l.x0 - 4 && x <= l.x1 + 4);
  return L && inLetter(x, y) ? L : null;
}

const cover = $('panel');
let first = null; // where the mouse was when the panel opened: letters wait until it really moves
let drag = null;
cover.addEventListener('pointermove', (e) => {
  if (drag) { if (e.screenX !== drag.sx || e.screenY !== drag.sy) { drag.moved = true; act('dragmove'); } return; }
  if (!moved) {
    if (!first) first = { x: e.clientX, y: e.clientY };
    else if (Math.hypot(e.clientX - first.x, e.clientY - first.y) > 2) moved = true;
  }
  const t = moved ? targetAt(e.clientX, e.clientY) : null;
  cover.style.cursor = targetAt(e.clientX, e.clientY) ? 'pointer' : '';
  if (t !== hover) { hover = t; paint(); }
});
cover.addEventListener('pointerleave', () => { if (!drag && hover) { hover = null; paint(); } });
cover.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  const t = targetAt(e.clientX, e.clientY);
  if (t) { press = t; return; }
  drag = { sx: e.screenX, sy: e.screenY, moved: false }; // the bare cover: drag the panel
  cover.setPointerCapture(e.pointerId);
  cover.classList.add('dragging');
  if (hover) { hover = null; paint(); }
  act('dragstart');
});
let press = null;
cover.addEventListener('pointerup', (e) => {
  if (drag) {
    cover.releasePointerCapture(e.pointerId);
    cover.classList.remove('dragging');
    act('dragend', drag.moved);
    drag = null;
    return;
  }
  const t = targetAt(e.clientX, e.clientY);
  if (t && t === press) {
    if (t === DISC) act('open', 'search');
    else if (t.menu) act('open', t.key);
    else act(t.key);
  }
  press = null;
});

// fully lit: switched on (locked in, lyrics showing) or its menu is open. Half lit: just the mouse on it.
function paint() {
  if (!state) return;
  for (const L of LETTERS) {
    const on = L.key === state.menu || (L.key === 'lockin' && state.locked) || (L.key === 'toggle' && state.visible);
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
  if (s.opened) { hover = null; moved = false; first = null; }
  const b = document.body.classList;
  b.toggle('playing', s.playing);
  b.toggle('legacy', s.label === 'legacy');
  b.toggle('gay', s.label === 'gay');
  if (s.label !== 'legacy' && s.label !== 'gay') document.body.style.setProperty('--fill', s.label);
  else document.body.style.removeProperty('--fill');
  paint();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') act('close'); });
