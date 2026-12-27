// "Lock in": drag a box over what you're reading. Lyrics then flow around it.
const sel = document.getElementById('sel');
// ?mode=bounds: drawing the area lyrics stay inside, rather than a box they go around
if (new URLSearchParams(location.search).get('mode') === 'bounds') {
  document.querySelector('#hint .tab').textContent = 'Keep inside';
  document.querySelector('#hint p').textContent = 'Drag the area lyrics may use';
  document.querySelector('#hint small').textContent = 'They stay inside it · Esc or right-click to cancel';
}
const MIN = 40; // smaller than this is a stray click: let them try again
let from = null;

function rectTo(e) {
  const cx = Math.max(0, Math.min(innerWidth, e.clientX)), cy = Math.max(0, Math.min(innerHeight, e.clientY));
  return { x: Math.min(from.x, cx), y: Math.min(from.y, cy), w: Math.abs(cx - from.x), h: Math.abs(cy - from.y) };
}
function draw(r) {
  sel.style.left = `${r.x}px`;
  sel.style.top = `${r.y}px`;
  sel.style.width = `${r.w}px`;
  sel.style.height = `${r.h}px`;
  document.getElementById('dims').textContent = r.w >= MIN && r.h >= MIN ? `${Math.round(r.w)} × ${Math.round(r.h)}` : 'Keep dragging';
  sel.classList.toggle('low', r.y < 44);
}

addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return window.bridge.lockIn(null); // right click cancels too
  from = { x: e.clientX, y: e.clientY };
  document.body.setPointerCapture(e.pointerId); // keep following the mouse past the screen edge
  draw(rectTo(e));
  document.body.classList.add('drawing');
});
addEventListener('pointermove', (e) => { if (from) draw(rectTo(e)); });
addEventListener('pointerup', (e) => {
  if (!from) return;
  const r = rectTo(e);
  from = null;
  document.body.classList.remove('drawing');
  if (r.w >= MIN && r.h >= MIN) window.bridge.lockIn(r);
});
addEventListener('keydown', (e) => { if (e.key === 'Escape') window.bridge.lockIn(null); });
