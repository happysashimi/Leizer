// Electron main process: starts the Python media bridge, looks up lyrics,
// keeps per-song timing, and drives a transparent, click-through overlay window.
const { app, BrowserWindow, Tray, screen, globalShortcut, desktopCapturer, shell, dialog, ipcMain } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { findLyrics, findTranslation, splitTitle, setLocalDir, searchLyrics, lyricsById, setPicks, pickFor, forget } = require('./lyrics');
const { detectSource } = require('./source');
const { palette, schemeFor, MODES } = require('./renderer/color');
const { FONTS } = require('./renderer/fonts');
const { romanizeSong } = require('./romanize');
const translator = require('./translate');
const mac = require('./mac');

// ---------- settings (colour mode) ----------
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'settings.json');
let settings = { colorMode: 'legacy', textScale: 1, font: 'serif', script: 'original', style: 'leizer', translate: '', transShow: 'below',
  look: null, presets: [], // your own colours (a gradient), and the ones you saved
  screen: 'primary', position: 'anywhere', bounds: null }; // where lyrics go: which screen, which part, inside which box
function loadSettings() {
  try { settings = { ...settings, ...JSON.parse(fs.readFileSync(SETTINGS_FILE(), 'utf8')) }; } catch {}
  if (!MODES.some((m) => m.id === settings.colorMode) && !(settings.colorMode === 'custom' && cleanLook(settings.look))) settings.colorMode = 'legacy';
  settings.textScale = clampScale(settings.textScale);
  if (!FONTS.some((x) => x.id === settings.font)) settings.font = 'serif';
  if (!['original', 'roman'].includes(settings.script)) settings.script = 'original';
  if (!['leizer', 'subs'].includes(settings.style)) settings.style = 'leizer';
  if (!['below', 'only', 'turns'].includes(settings.transShow)) settings.transShow = 'below';
  if (typeof settings.translate !== 'string') settings.translate = '';
  settings.look = cleanLook(settings.look);
  settings.presets = Array.isArray(settings.presets)
    ? settings.presets.map((p) => p && cleanLook(p.look) && { name: String(p.name || 'Mine').slice(0, 24), look: cleanLook(p.look) }).filter(Boolean).slice(-12) : [];

  if (typeof settings.screen !== 'string') settings.screen = 'primary';
  const b = settings.bounds;
  if (b && !['x', 'y', 'w', 'h'].every((k) => Number.isFinite(b[k]) && b[k] >= 0 && b[k] <= 1)) settings.bounds = null;
  if (!['anywhere', 'centre', 'upper', 'lower', 'area'].includes(settings.position) || (settings.position === 'area' && !settings.bounds)) settings.position = 'anywhere';
}
// Settings to a file and back: your look, colours, presets, position and sync fixes, to move to another
// computer or keep safe. The panel's spot isn't included: it belongs to this screen.
let dialogOpen = false; // a file window is up: losing focus to it mustn't close the menus
async function exportSettings(from) {
  dialogOpen = true;
  const r = await dialog.showSaveDialog(from, { title: 'Save Leizer settings', defaultPath: path.join(app.getPath('documents'), 'leizer-settings.json'), filters: [{ name: 'Leizer settings', extensions: ['json'] }] }).finally(() => { dialogOpen = false; });
  if (r.canceled || !r.filePath) return;
  const { panelSpot, askedScreen, ...rest } = settings;
  try {
    fs.writeFileSync(r.filePath, JSON.stringify({ leizer: 1, settings: rest, sync: syncStore }, null, 1));
    toast('Settings saved');
  } catch { toast("Couldn't save there"); }
}
async function importSettings(from) {
  dialogOpen = true;
  const r = await dialog.showOpenDialog(from, { title: 'Load Leizer settings', properties: ['openFile'], filters: [{ name: 'Leizer settings', extensions: ['json'] }] }).finally(() => { dialogOpen = false; });
  if (r.canceled || !r.filePaths[0]) return;
  let data;
  try { data = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')); } catch { data = null; }
  if (!data || data.leizer !== 1 || typeof data.settings !== 'object') return toast("That isn't a Leizer settings file");
  const { panelSpot, ...incoming } = data.settings;
  const known = Object.fromEntries(Object.entries(incoming).filter(([k]) => k in settings && k !== 'panelSpot'));
  settings = { ...settings, ...known };
  fs.writeFileSync(SETTINGS_FILE(), JSON.stringify(settings, null, 1));
  loadSettings(); // the same checks as at start-up: anything odd falls back to its default
  saveSettings();
  if (data.sync && typeof data.sync === 'object') { syncStore = { ...syncStore, ...data.sync }; saveSync(); }
  sync = (currentKey && syncStore[currentKey]) || sync;
  layoutOverlays();
  for (const w of [win, ...extras]) if (w && !w.isDestroyed()) initOverlay(w);
  if (lyrics) showLyrics(currentKey);
  updateTray();
  pushPanel();
  toast('Settings loaded');
}
function saveSettings() {
  try { fs.writeFileSync(SETTINGS_FILE(), JSON.stringify(settings, null, 1)); } catch {}
}
const clampScale = (v) => (Number.isFinite(+v) ? Math.min(2, Math.max(0.5, +v)) : 1);
function setTextScale(v, save) {
  settings.textScale = clampScale(v);
  send('textscale', settings.textScale);
  if (save) { saveSettings(); updateTray(); }
}
function setColorMode(id, announce = true) {
  settings.colorMode = id;
  saveSettings();
  send('colormode', id);
  if (announce) toast(`Colours: ${(MODES.find((m) => m.id === id) || { label: 'your own' }).label}`);
  updateTray();
}
// Your own colours: a gradient across each line. { type: 'linear' | 'radial', angle, stops: [{ c: '#rrggbb', p: 0-100 }] }
const GRADIENTS = [ // ready-made looks
  ['Leizer', ['#df9235', '#fff1d6']],
  ['Redline', ['#dc0000', ['#560000', 50], '#000000']],
  ['Unity', ['#fddfac', '#3a2306']],
  ['Tidal wave', ['#06b7f7', ['#b7b607', 60], '#cbae00']],
  ['Sol', ['#ff37a0', ['#ff2e33', 9], ['#ff379b', 19], '#424242']],
].map(([name, cs]) => ({ // a colour on its own is spread evenly; [colour, position] sits where it says
  name,
  look: { type: 'linear', angle: 90, stops: cs.map((c, i) => (Array.isArray(c) ? { c: c[0], p: c[1] } : { c, p: Math.round((100 * i) / (cs.length - 1)) })) },
}));
function cleanLook(l) {
  if (!l || typeof l !== 'object' || !Array.isArray(l.stops)) return null;
  const stops = l.stops.filter((x) => x && /^#[0-9a-f]{6}$/i.test(x.c) && Number.isFinite(+x.p))
    .slice(0, 6).map((x) => ({ c: x.c.toLowerCase(), p: Math.min(100, Math.max(0, Math.round(+x.p))) })).sort((a, b) => a.p - b.p);
  if (stops.length < 1) return null;
  return { type: l.type === 'radial' ? 'radial' : 'linear', angle: Math.round(((+l.angle || 0) % 360 + 360) % 360), stops };
}
let lookSaveTimer = null;
function setLook(l, announce) {
  const look = cleanLook(l);
  if (!look) return;
  settings.look = look;
  send('look', look);
  if (settings.colorMode !== 'custom') setColorMode('custom', announce);
  else { pushPanel(); }
  clearTimeout(lookSaveTimer); // dragging a stop sends many changes: save once it settles
  lookSaveTimer = setTimeout(saveSettings, 400);
}
// saved under the name you typed (or "Mine 3" if you didn't); the same name again updates that one
function savePreset(name) {
  if (!settings.look) return;
  name = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 24) || `Mine ${settings.presets.length + 1}`;
  const i = settings.presets.findIndex((p) => p.name.toLowerCase() === name.toLowerCase());
  if (i >= 0) settings.presets = settings.presets.map((p, k) => (k === i ? { name, look: settings.look } : p));
  else settings.presets = [...settings.presets, { name, look: settings.look }].slice(-12);
  saveSettings();
  toast(i >= 0 ? `Updated ${name}` : `Saved ${name}`);
  pushPanel();
}
function deletePreset(i) {
  settings.presets = settings.presets.filter((_, k) => k !== i);
  saveSettings();
  pushPanel();
}
function setFont(id) {
  settings.font = id;
  saveSettings();
  send('font', id);
  toast(`Font: ${FONTS.find((x) => x.id === id).name}`);
  updateTray();
}
// How lyrics appear: Leizer's own way (scattered, tilted, typed in) or plain subtitles along the bottom.
function setStyle(v) {
  settings.style = v;
  saveSettings();
  send('style', v);
  toast(v === 'subs' ? 'Lyrics style: subtitles' : 'Lyrics style: Leizer');
  updateTray();
}
// Translation: '' (off) or a language code, and how it's shown: under each line, instead of it, or taking turns.
function setTranslate(lang, show) {
  if (lang !== undefined) settings.translate = lang;
  if (show !== undefined) settings.transShow = show;
  saveSettings();
  const name = (translator.LANGS.find((l) => l[0] === settings.translate) || [])[1];
  toast(name ? `Translating into ${name}` : 'Translation off');
  updateTray();
  if (previewing) previewSong();
  if (lyrics) showLyrics(currentKey);
}
// Lyrics in other scripts: as written, or in Latin letters. Takes effect on the song that's playing now.
function setScript(v) {
  settings.script = v;
  saveSettings();
  toast(v === 'roman' ? 'Lyrics in Latin letters (romaji, pinyin…)' : 'Lyrics as written');
  updateTray();
  if (lyrics) showLyrics(currentKey);
}
function cycleColorMode() {
  const i = MODES.findIndex((m) => m.id === settings.colorMode);
  setColorMode(MODES[(i + 1) % MODES.length].id);
}

let win, tray, bridge;
let visible = true;
let media = null;        // latest state from the bridge
let lyrics = null;       // { lines, source } for the current song
let currentKey = null;

// ---------- per-song timing ----------
// lyricTime = scale * songTime + shift
// "anchors" are taps: { song, lyric } pairs. 1 tap fixes the shift, 2+ also fix the speed.
const SYNC_FILE = () => path.join(app.getPath('userData'), 'sync.json');
let syncStore = {};
let sync = { scale: 1, shift: 0, anchors: [] };

// lyrics picked from the record's search, per song
const PICKS_FILE = () => path.join(app.getPath('userData'), 'picks.json');
let picks = {};
function loadPicks() {
  try { picks = JSON.parse(fs.readFileSync(PICKS_FILE(), 'utf8')) || {}; } catch { picks = {}; }
  setPicks(picks);
}
function savePicks() {
  try { fs.writeFileSync(PICKS_FILE(), JSON.stringify(picks, null, 1)); } catch {}
}

function loadSyncStore() {
  try { syncStore = JSON.parse(fs.readFileSync(SYNC_FILE(), 'utf8')); } catch { syncStore = {}; }
}
function saveSync() {
  if (!currentKey) return;
  syncStore[currentKey] = sync;
  fs.writeFileSync(SYNC_FILE(), JSON.stringify(syncStore, null, 1));
  send('sync', { scale: sync.scale, shift: sync.shift });
  updateTray();
}

function fit(anchors) {
  if (anchors.length === 1) return { scale: 1, shift: anchors[0].lyric - anchors[0].song };
  // least-squares line through the taps
  const n = anchors.length;
  const mx = anchors.reduce((a, p) => a + p.song, 0) / n;
  const my = anchors.reduce((a, p) => a + p.lyric, 0) / n;
  let num = 0, den = 0;
  for (const p of anchors) { num += (p.song - mx) * (p.lyric - my); den += (p.song - mx) ** 2; }
  let scale = den > 1 ? num / den : 1;
  scale = Math.min(1.3, Math.max(0.75, scale)); // covers are never wildly faster/slower
  return { scale, shift: my - scale * mx };
}

function songNow() {
  if (!media) return 0;
  let pos = media.position;
  if (media.playing && media.updatedAt) pos += (Date.now() - media.updatedAt) / 1000;
  return pos;
}

// You press the key when you HEAR a line start. We work out which line that was.
function tap() {
  if (!lyrics || !media) return toast('Nothing to sync yet');
  const song = songNow() - 0.25; // human reaction time
  // only real sung lines (not empty gaps or "♪" markers)
  const lines = (shownLines || lyrics.lines).filter((l) => l.text && !/^[\s♪♫♬♩🎵🎶.…*~\-–—]+$/u.test(l.text));
  if (!lines.length) return toast('These lyrics have no lines to sync to');
  let line;
  if (!sync.anchors.length && song < 90) {
    // first tap near the start of a song: assume it's the first sung line
    line = lines[0];
  } else {
    const guess = sync.scale * song + sync.shift;
    line = lines.reduce((best, l) => (Math.abs(l.time - guess) < Math.abs(best.time - guess) ? l : best));
  }
  sync.anchors = sync.anchors.filter((a) => a.lyric !== line.time).concat({ song, lyric: line.time });
  Object.assign(sync, fit(sync.anchors));
  saveSync();
  const n = sync.anchors.length;
  toast(`Synced to “${line.text}”` + (n === 1 ? '  ·  tap again later in the song to fix speed too' : `  ·  ${n} taps`));
}

function nudge(d) {
  sync.shift = Math.round((sync.shift - d) * 100) / 100; // lyrics EARLIER = jump ahead in the lyrics
  saveSync();
  toast(d < 0 ? 'Lyrics earlier ◀' : 'Lyrics later ▶');
}

function resetSync() {
  sync = { scale: 1, shift: 0, anchors: [] };
  saveSync();
  toast('Timing reset for this song');
}

// ---------- what's behind the overlay ----------
// A tiny (160x90) brightness map of the screen, so each lyric box can pick light or dark ink.
// A hidden window keeps one small, slow stream of the screen open and hands over a frame each second:
// a fresh screenshot every second (desktopCapturer.getSources) took 0.6-1 s of work each time and made
// the lyrics and the panel stutter.
let sampling = false;
let screenLook = { pal: null, avg: null }; // last sample's main colours and average, for the panel
let sampler = null; // { win, displayId }
let frameWait = null; // resolves with the frame the sampler sends back
let samplerFails = 0;
ipcMain.on('sampler-frame', (e, f) => {
  if (sampler && e.sender === sampler.win.webContents && frameWait) { frameWait(f); frameWait = null; }
});
async function startSampler(displayId) {
  if (sampler) { sampler.win.destroy(); sampler = null; }
  // one screenshot, only to find the stream's source for this screen
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
  const src = sources.find((x) => x.display_id === displayId) || sources[0];
  if (!src) return null;
  const w = new BrowserWindow({
    show: false, skipTaskbar: true, focusable: false,
    webPreferences: { preload: path.join(__dirname, 'sampler-preload.js'), backgroundThrottling: false },
  });
  sampler = { win: w, displayId };
  await w.loadFile(path.join(__dirname, 'renderer', 'sampler.html'), { query: { source: src.id } });
  return sampler;
}
let grabbing = null; // one request at a time: callers that overlap share it
function grabFrame() {
  return (grabbing ||= grabOnce().finally(() => { grabbing = null; }));
}
async function grabOnce() {
  const id = String(targetDisplay().id);
  if (!sampler || sampler.win.isDestroyed() || sampler.displayId !== id) await startSampler(id); // first time, or the main screen changed
  if (!sampler) return null;
  const f = await new Promise((resolve) => {
    frameWait = resolve;
    sampler.win.webContents.send('grab');
    setTimeout(() => { if (frameWait === resolve) { frameWait = null; resolve(null); } }, 3000);
  });
  if (!f || f.error) {
    if (++samplerFails >= 3) { sampler?.win.destroy(); sampler = null; samplerFails = 0; } // start over next time
    return null;
  }
  samplerFails = 0;
  return f;
}
async function sampleScreen() {
  if (sampling || !visible || !lyrics) return;
  if (!mac.canSeeScreen(settings, saveSettings)) return;
  sampling = true;
  try {
    const f = await grabFrame();
    if (!f) return;
    const { w, h } = f;
    const px = f.rgba; // RGBA
    const lum = new Uint8Array(w * h);
    const rgb = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
      lum[i] = 0.0722 * b + 0.7152 * g + 0.2126 * r;
      rgb[i * 3] = r; rgb[i * 3 + 1] = g; rgb[i * 3 + 2] = b;
    }
    const pal = palette(rgb, 3);
    send('backdrop', { w, h, lum, rgb, palette: pal });
    let r = 0, g = 0, bl = 0;
    for (let i = 0; i < rgb.length; i += 3) { r += rgb[i]; g += rgb[i + 1]; bl += rgb[i + 2]; }
    screenLook = { pal, avg: { r: r / (w * h), g: g / (w * h), b: bl / (w * h) } };
    if (labelColor() !== panelLabel) pushPanel(); // the record's centre follows the colours
  } catch (e) {
    console.error('screen sample failed', e.message);
  } finally {
    sampling = false;
  }
}

// ---------- window / IPC ----------

// The screen the lyrics are on: the main screen, or the one you picked (if it's still plugged in).
// "Every screen" puts copies on all the others too (extras); lock in and colours go by this one.
function targetDisplay() {
  const all = screen.getAllDisplays();
  return all.find((d) => String(d.id) === settings.screen) || screen.getPrimaryDisplay();
}
let extras = []; // overlays on the other screens, for "every screen"
function makeOverlay(bounds) {
  const w = new BrowserWindow({
    ...mac.WINDOW,
    ...bounds,
    transparent: true, frame: false, resizable: false, movable: false, focusable: false,
    skipTaskbar: true, hasShadow: false, alwaysOnTop: true, show: visible,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  mac.float(w, 'screen-saver');
  w.setIgnoreMouseEvents(true);
  w.webContents.on('did-finish-load', () => initOverlay(w));
  w.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  return w;
}
// everything a freshly loaded overlay needs to catch up
let lastOut = null; // the lyrics as last sent
function initOverlay(w) {
  const to = (c, d) => { if (!w.isDestroyed()) w.webContents.send(c, d); };
  to('colormode', settings.colorMode); to('textscale', settings.textScale); to('font', settings.font);
  to('style', settings.style); to('look', settings.look); to('place', placeInfo());
  if (w !== win) { to('media', media); to('sync', { scale: sync.scale, shift: sync.shift }); to('lyrics', lastOut); }
}
function placeInfo() { return { position: settings.position, bounds: settings.bounds }; }
function layoutOverlays() {
  if (!win || win.isDestroyed()) return;
  const main = targetDisplay();
  const near = (a, b) => Math.abs(a - b) <= 2; // display scaling can round a pixel either way
  const have = win.getBounds(), want = main.bounds;
  if (!(near(want.x, have.x) && near(want.y, have.y) && near(want.width, have.width) && near(want.height, have.height))) {
    win.setBounds(want);
    if (lockWin) lockWin.close();  // a box half drawn on the old screen
    if (zone) setZone(null);       // a box drawn on the old screen no longer marks the same spot
  }
  for (const w of extras.splice(0)) if (!w.isDestroyed()) w.destroy();
  if (settings.screen === 'all') for (const d of screen.getAllDisplays()) if (d.id !== main.id) extras.push(makeOverlay(d.bounds));
}
function setScreen(v) {
  settings.screen = v;
  saveSettings();
  layoutOverlays();
  toast(v === 'all' ? 'Lyrics on every screen' : v === 'primary' ? 'Lyrics on the main screen' : 'Lyrics on the screen you picked');
  updateTray();
}
function setPlace(position, bounds) {
  if (position !== undefined) settings.position = position;
  if (bounds !== undefined) settings.bounds = bounds;
  saveSettings();
  send('place', placeInfo());
  updateTray();
}
function displaysInfo() {
  const prim = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({ id: String(d.id), label: `Screen ${i + 1}${d.id === prim ? ' (main)' : ''} · ${Math.floor(d.size.width * d.scaleFactor + 0.01)}×${Math.floor(d.size.height * d.scaleFactor + 0.01)}` }));
}

function createWindow() {
  const { bounds } = targetDisplay();
  win = new BrowserWindow({
    ...mac.WINDOW,
    ...bounds,
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  mac.float(win, 'screen-saver');
  if (mac.isMac) win.setBounds(bounds); // it opens below the menu bar; now it may cover it
  win.setIgnoreMouseEvents(true); // clicks go straight through
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

// ---------- lock in ----------
// You draw a box over what you're reading, and lyrics flow around it until you turn it off.
let zone = null;    // { x, y, w, h } on the primary display
let lockWin = null; // the drawing screen, while it's open

let lockMode = 'zone'; // what the drawing screen is for: a box to go around (zone), or an area to stay inside (bounds)
function lockIn(mode = 'zone') {
  if (mode === 'zone' && zone) return setZone(null);
  if (lockWin) return lockWin.focus();
  lockMode = mode;
  lockWin = new BrowserWindow({
    ...mac.WINDOW,
    ...targetDisplay().bounds, // same area as the overlay, so the coordinates match
    show: false,
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  mac.float(lockWin, 'screen-saver');
  lockWin.once('ready-to-show', () => { lockWin.show(); lockWin.focus(); });
  lockWin.on('closed', () => { lockWin = null; });
  lockWin.loadFile(path.join(__dirname, 'renderer', 'lockin.html'), { query: { mode } });
}
function setZone(rect) {
  zone = rect;
  send('zone', zone);
  toast(zone ? 'Locked in: lyrics go around your box' : 'Lock in is off');
  updateTray();
}
// The overlay covers the main screen. When screens change (a monitor plugged in or out, a new main
// screen, a new scale or resolution), resize it to the new one; otherwise it stays the old size in a corner.
let fitTimer = null;
function fitToScreen() {
  clearTimeout(fitTimer);
  fitTimer = setTimeout(() => { layoutOverlays(); pushPanel(); }, 500); // Windows sends several changes in a row; act once they settle
}
ipcMain.on('lockin', (e, rect) => {
  if (!lockWin || e.sender !== lockWin.webContents) return;
  lockWin.close();
  if (!rect) return;
  if (lockMode === 'bounds') { // kept as parts of the screen, so it survives a change of resolution
    const { width: W, height: H } = targetDisplay().bounds;
    setPlace('area', { x: rect.x / W, y: rect.y / H, w: rect.w / W, h: rect.h / H });
    toast('Lyrics stay inside your area');
  } else setZone(rect);
});

// ---------- tray panel ----------
// Left click on the tray icon opens a small panel just above it; clicking anywhere else closes it.
// Right click hides or shows the lyrics.
let panel = null, panelHidAt = 0;
const PANEL_W = 520, PANEL_H = 292; // the cover's size (panel.css)

// The record's centre shows the colour type: the original orange for Legacy, pride stripes for im gay,
// otherwise the same colour the overlay picks for this screen.
let panelLabel = null;
function labelColor() {
  if (settings.colorMode === 'legacy') return 'legacy';
  if (settings.colorMode === 'custom' && settings.look) return settings.look.stops[0].c;
  if (settings.colorMode === 'gay') return 'gay';
  const sc = schemeFor(settings.colorMode, screenLook.pal, screenLook.avg);
  return sc ? sc.bar : 'legacy';
}
// Preview: while the Text, Colours or Lock in windows are open and nothing is playing, a few made-up
// lines play on loop so you can see what you're changing. The real song comes back when they close.
const PREVIEW_CH = new Set(['media', 'lyrics', 'sync']);
const PREVIEW = [
  ['This is how your lyrics look', 'Así se ven tus letras'], ['Change anything, watch it here', 'Cambia algo y míralo aquí'],
  ['Lines land where they would', 'Las líneas caen donde caerían'], ['Close the window to stop', 'Cierra la ventana para parar'],
];
const STEP = 2.8;
let previewing = false, previewTimer = null;
function previewSong() {
  const lines = PREVIEW.map(([text, tr], i) => ({ time: 0.6 + i * STEP, text, tr: settings.translate ? tr : null }));
  send('sync', { scale: 1, shift: 0 }, true);
  send('lyrics', { source: 'preview', lines, title: 'Preview', transShow: settings.transShow }, true);
  send('media', { title: 'Preview', artist: '', playing: true, position: 0, duration: 0.6 + lines.length * STEP + 1, updatedAt: Date.now() }, true);
}
function updatePreview() {
  const want = ['text', 'colours', 'lockin'].includes(menuKey) && !media?.playing;
  if (want === previewing) return;
  previewing = want;
  clearInterval(previewTimer);
  if (want) {
    previewSong();
    previewTimer = setInterval(previewSong, (0.6 + PREVIEW.length * STEP + 1.4) * 1000); // round again
  } else {
    send('media', media);
    send('sync', { scale: sync.scale, shift: sync.shift });
    send('lyrics', lastOut);
  }
}
function pushPanel() {
  updatePreview();
  const state = panelState();
  if (panel && !panel.isDestroyed()) panel.webContents.send('panel', state);
  for (const m of menus) if (!m.win.isDestroyed()) m.win.webContents.send('panel', state);
}
function panelState() {
  panelLabel = labelColor();
  return {
    status: tray?._status || 'Waiting for music…',
    visible,
    textScale: settings.textScale,
    font: settings.font,
    script: settings.script,
    style: settings.style,
    translate: settings.translate,
    transShow: settings.transShow,
    langs: translator.LANGS,
    look: settings.look,
    presets: settings.presets,
    gradients: GRADIENTS,
    screen: settings.screen,
    displays: displaysInfo(),
    position: settings.position,
    bounds: settings.bounds,
    colorMode: settings.colorMode,
    modes: MODES,
    synced: sync.anchors.length ? `Synced (${sync.anchors.length} tap${sync.anchors.length > 1 ? 's' : ''})` : 'Not synced',
    locked: !!zone,
    playing: !!media?.playing,
    label: panelLabel,
    menu: menuKey, // its letter stays lit
    song: media && media.title ? { title: splitTitle(media.title).main, artist: media.artist || '' } : null,
    picked: !!(media && media.title && pickFor(media)),
    found: lyrics ? lyrics.source : null,
    startup: app.isPackaged && app.getLoginItemSettings().openAtLogin,
    canStartup: app.isPackaged, // only the installed app can register itself
  };
}
function createPanel() {
  panel = new BrowserWindow({
    ...mac.WINDOW,
    width: PANEL_W, height: PANEL_H,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true, // drag its grey background to move it (panel.css)
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  mac.float(panel, 'pop-up-menu');
  panel.on('blur', groupBlur);
  // the panel moves only when its cover is dragged (the 'drag*' messages below), which saves its spot once, on letting go
  panel.on('closed', () => { panel = null; });
  panel.webContents.on('did-finish-load', () => panel.webContents.send('panel', panelState()));
  panel.loadFile(path.join(__dirname, 'renderer', 'panel.html'));
}
function hidePanel() {
  stopGlide();
  closeMenus();
  if (!panel || !panel.isVisible()) return;
  panel.hide();
  panelHidAt = Date.now();
}

// ---------- menu windows ----------
// Colours, Sync and the lyrics search each open in a small window of their own above the panel.
// Text opens three at once (size over font, beside a tall romanisation window); those rest as big labels
// and show their controls while the mouse is on them. Clicking anywhere else closes them all.
const MENU_SIZE = { colours: [420, 330], editor: [400, 330], sync: [420, 232], search: [640, 392] };
// a letter that opens several windows, column by column from the left (colour has its own letter, E).
// Text: Size over Font, and beside them Romanisation (which also has the lyrics style), as tall as both.
const GROUPS = { text: [['size', 'font'], ['lyrics']], lockin: [['lockin', 'screen'], ['place']], sync: [['sync'], ['app']] };
const TILE = { size: [400, 186], font: [400, 226], lockin: [380, 176], screen: [380, 236], place: [380, 424], sync: [420, 232], app: [320, 232] }, GAP = 12; // each window fits its contents
TILE.lyrics = [680, TILE.size[1] + GAP + TILE.font[1]];
let menus = []; // [{ name, win }] for the open menu windows
let menuKey = null; // the letter (or the record) they belong to
const clamp = (v, lo, hi) => Math.round(Math.min(Math.max(v, lo), hi));
function isOurs(w) { return !!w && (w === panel || menus.some((m) => m.win === w)); }
function groupBlur() {
  // focus moving between the panel and its menus is fine; anywhere else, everything closes
  setTimeout(() => { if (!dialogOpen && !isOurs(BrowserWindow.getFocusedWindow())) hidePanel(); }, 80);
}
function closeMenus() {
  const had = menus.length || menuKey;
  for (const m of menus.splice(0)) if (!m.win.isDestroyed()) m.win.destroy();
  menuKey = null;
  if (had) pushPanel();
}
function closeMenuWindow(win) {
  const i = menus.findIndex((m) => m.win === win);
  if (i < 0) return;
  menus.splice(i, 1)[0].win.destroy();
  if (!menus.length) menuKey = null;
  pushPanel();
  (menus[menus.length - 1]?.win || panel).focus();
}
// where each window goes: a single menu sits above the panel; a group fills a grid above it, ending at
// the panel's right edge. With no room above (taskbar at the top), they go to the left of the panel.
function menuSpots(cols) {
  const p = panel.getBounds();
  const { workArea: wa } = screen.getDisplayMatching(p);
  const group = cols.flat().length > 1;
  const sizeOf = (n) => (group ? TILE[n] : MENU_SIZE[n]);
  const colW = cols.map((c) => Math.max(...c.map((n) => sizeOf(n)[0])));
  const colH = cols.map((c) => c.reduce((t, n) => t + sizeOf(n)[1], 0) + GAP * (c.length - 1));
  const totalW = colW.reduce((t, w) => t + w, 0) + GAP * (cols.length - 1), totalH = Math.max(...colH);
  let x0 = group ? p.x + p.width - totalW : p.x + 16, y0 = p.y - 10 - totalH;
  if (y0 < wa.y) { x0 = p.x - 10 - totalW; y0 = p.y; if (x0 < wa.x) x0 = p.x + p.width + 10; }
  x0 = clamp(x0, wa.x, wa.x + wa.width - totalW);
  y0 = clamp(y0, wa.y, wa.y + wa.height - totalH);
  // columns side by side, each sitting on the bottom (nearest the panel); windows on the right of their column
  const spots = [];
  let x = x0;
  cols.forEach((c, i) => {
    let y = y0 + totalH - colH[i];
    for (const name of c) {
      const [w, h] = sizeOf(name);
      spots.push({ name, w, h, x: x + colW[i] - w, y });
      y += h + GAP;
    }
    x += colW[i] + GAP;
  });
  return spots;
}
function openMenu(key) {
  const cols = GROUPS[key] || (MENU_SIZE[key] ? [[key]] : null);
  if (!cols || !panel) return;
  if (menuKey === key) { closeMenus(); return panel.focus(); } // its letter again: close
  closeMenus();
  menuKey = key;
  const group = cols.flat().length > 1;
  for (const spot of menuSpots(cols)) menus.push({ name: spot.name, win: menuWindow(spot, group) });
  if (!group) menus[0].win.webContents.once('did-finish-load', () => { if (!menus[0]?.win.isDestroyed()) menus[0].win.focus(); }); // typing goes to the search
  pushPanel();
}
function menuWindow(spot, group) {
  {
    const win = new BrowserWindow({
      ...mac.WINDOW,
      x: spot.x, y: spot.y, width: spot.w, height: spot.h,
      show: false, frame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, alwaysOnTop: true, backgroundColor: '#111111',
      webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false }, // spins and slides never pause halfway
    });
    mac.float(win, 'pop-up-menu');
    win.on('blur', groupBlur);
    win.webContents.on('did-finish-load', () => {
      if (win.isDestroyed()) return;
      win.webContents.send('panel', panelState());
      if (!win.inner) { const o = win.getBounds(), c = win.getContentBounds(); win.inner = { dx: c.x - o.x, dy: c.y - o.y, w: c.width, h: c.height }; } // before it's ever moved, so it's exact
      win.showInactive(); // the panel keeps the focus, so they all show without one stealing it from another
    });
    win.loadFile(path.join(__dirname, 'renderer', 'menu.html'), { query: group ? { menu: spot.name, idle: '1' } : { menu: spot.name } });
    return win;
  }
}

// Your own colours: the editor opens beside the Colours window (on its left, or its right if there's no room)
function openEditor() {
  const col = menus.find((m) => m.name === 'colours');
  if (!col || menus.some((m) => m.name === 'editor')) return;
  const c = col.win.getBounds(), [w, h] = MENU_SIZE.editor;
  const { workArea: wa } = screen.getDisplayMatching(c);
  let x = c.x - GAP - w;
  if (x < wa.x) x = c.x + c.width + GAP;
  menus.push({ name: 'editor', win: menuWindow({ name: 'editor', x: clamp(x, wa.x, wa.x + wa.width - w), y: c.y + c.height - h, w, h }, false) });
}

// Sit just above the tray icon (or below it, if the taskbar is at the top), kept on screen. Always the
// same spot: a panel that dodged the mouse seemed to jump around. (Letters only light once the mouse moves.)
let placedAt = null; // where placePanel last put it, so its own moves aren't taken for drags
function placePanel() {
  const h = PANEL_H; // its fixed size: on a scaled screen Windows can report a pixel more
  const saved = settings.panelSpot; // { x, bottom }: the window's height changes, its bottom edge doesn't
  if (saved) { // dragged somewhere: stay there, kept on that screen
    const { workArea: wa } = screen.getDisplayMatching({ x: saved.x, y: saved.bottom - h, width: PANEL_W, height: h });
    const x = Math.round(Math.min(Math.max(saved.x, wa.x), wa.x + wa.width - PANEL_W));
    const y = Math.round(Math.min(Math.max(saved.bottom - h, wa.y), wa.y + wa.height - h));
    placedAt = { x, y };
    return panel.setBounds({ x, y, width: PANEL_W, height: h });
  }
  const { x, y } = trayPlace(h);
  placedAt = { x, y };
  panel.setBounds({ x, y, width: PANEL_W, height: h });
}
function trayPlace(h) {
  const t = tray.getBounds();
  const { workArea: wa } = screen.getDisplayMatching(t);
  const x = clamp(t.x + t.width / 2 - PANEL_W / 2, wa.x + 4, wa.x + wa.width - PANEL_W - 4);
  const below = t.y > wa.y + wa.height / 2;
  const y = clamp(below ? wa.y + wa.height - h - 4 : wa.y + 4, wa.y, wa.y + wa.height - h);
  return { x, y };
}
// remember where it was dragged; dropped back near its spot by the tray icon, it goes back to following the icon
function panelDragged() {
  const [x, y] = panel.getPosition();
  if (placedAt && Math.abs(placedAt.x - x) <= 2 && Math.abs(placedAt.y - y) <= 2) return; // our own move (give or take scaling)
  const home = trayPlace(PANEL_H);
  if (Math.hypot(x - home.x, y - home.y) < 60) { delete settings.panelSpot; placePanel(); }
  else settings.panelSpot = { x, bottom: y + PANEL_H };
  placedAt = { x, y };
  saveSettings();
}
function togglePanel() {
  if (!panel) createPanel();
  if (panel.isVisible()) return hidePanel();
  if (Date.now() - panelHidAt < 250) return; // this click is what just closed it
  panel.webContents.send('panel', { ...panelState(), opened: true }); // start fresh: no hover, no drawer
  placePanel();
  panel.show();
  panel.focus();
}
// Dragging: the panel by its bare cover, the small windows by their title. Done by hand rather than by
// Windows, so each move can give the window's exact size (on a scaled screen, 150%, Windows grows a moved
// window by a pixel per move, which made it creep away from the mouse) and so a flick can carry on.
// Momentum: let go while the mouse is still moving fast and the window keeps going, slowing down, and bumps
// off the screen's edges. "Fast" is relative to the panel: about two of its widths a second. (Positions are
// already in scaled pixels, so this feels the same at 100% or 150%.)
const FLING_SPEED = (PANEL_W * 2) / 1000; // pixels a millisecond
const FRICTION = 0.9965;                   // speed kept per millisecond
const drags = new Map();  // window → { cursor, at, trail } while it's held
const glides = new Map(); // window → its timer while it coasts
// Put a window at x, y at its fixed size, never a size read back from Windows (it can report a pixel more).
// The small windows have a thin invisible border, so their inside is placed, at its size when they first showed.
function placeAt(w, x, y) {
  if (w === panel) return w.setBounds({ x, y, width: PANEL_W, height: PANEL_H });
  const i = w.inner;
  if (!i) return w.setPosition(x, y);
  w.setContentBounds({ x: x + i.dx, y: y + i.dy, width: i.w, height: i.h });
}
function fixedSize(w) { return w === panel ? [PANEL_W, PANEL_H] : w.getSize(); } // for keeping it on screen
function stopGlide(w) {
  if (!w) { for (const k of [...glides.keys()]) stopGlide(k); return; }
  clearInterval(glides.get(w));
  glides.delete(w);
}
function settled(w) { if (w === panel) panelDragged(); } // the panel remembers where it was left
function startGlide(w, vx, vy) {
  stopGlide(w);
  const [width, height] = fixedSize(w);
  let [x, y] = w.getPosition(), t0 = Date.now();
  glides.set(w, setInterval(() => {
    if (w.isDestroyed() || !w.isVisible()) return stopGlide(w);
    const now = Date.now(), dt = Math.min(50, now - t0); t0 = now;
    x += vx * dt; y += vy * dt;
    const k = Math.pow(FRICTION, dt); vx *= k; vy *= k;
    const { workArea: wa } = screen.getDisplayMatching({ x: Math.round(x), y: Math.round(y), width, height });
    const maxX = wa.x + wa.width - width, maxY = wa.y + wa.height - height;
    if (x < wa.x) { x = wa.x; vx = Math.abs(vx) * 0.45; }
    if (x > maxX) { x = maxX; vx = -Math.abs(vx) * 0.45; }
    if (y < wa.y) { y = wa.y; vy = Math.abs(vy) * 0.45; }
    if (y > maxY) { y = maxY; vy = -Math.abs(vy) * 0.45; }
    placeAt(w, Math.round(x), Math.round(y));
    if (Math.hypot(vx, vy) < 0.02) { stopGlide(w); settled(w); }
  }, 16));
}
function dragStart(w) {
  stopGlide(w); // grabbing it mid-glide catches it
  if (w === panel) closeMenus();
  const c = screen.getCursorScreenPoint();
  drags.set(w, { cursor: c, at: w.getPosition(), trail: [{ ...c, t: Date.now() }] });
}
function dragMove(w) {
  const d = drags.get(w);
  if (!d) return;
  const c = screen.getCursorScreenPoint(), now = Date.now();
  d.trail = [...d.trail.filter((p) => now - p.t < 100), { ...c, t: now }]; // the last moment of movement, for momentum
  placeAt(w, d.at[0] + c.x - d.cursor.x, d.at[1] + c.y - d.cursor.y);
}
function dragEnd(w, moved) {
  const d = drags.get(w);
  if (!d) return;
  drags.delete(w);
  if (!moved) return;
  // how the mouse was moving in its last 80ms of movement; paused before letting go, it doesn't count
  const now = Date.now(), end = d.trail[d.trail.length - 1];
  const tr = d.trail.filter((p) => end.t - p.t <= 80), dt = end.t - tr[0].t;
  const vx = dt ? (end.x - tr[0].x) / dt : 0, vy = dt ? (end.y - tr[0].y) / dt : 0;
  if (dt >= 16 && now - end.t < 60 && Math.hypot(vx, vy) > FLING_SPEED) startGlide(w, vx, vy);
  else settled(w);
}
ipcMain.on('panel', (e, name, arg) => {
  const fromPanel = !!panel && e.sender === panel.webContents;
  const depth = menus.findIndex((m) => !m.win.isDestroyed() && m.win.webContents === e.sender); // which menu window
  if (!fromPanel && depth < 0) return;
  switch (name) {
    case 'open': if (fromPanel) openMenu(String(arg)); break;
    case 'closemenu': if (depth >= 0) closeMenuWindow(menus[depth].win); break;
    case 'toggle': toggle(); break;
    case 'textscale': setTextScale(arg, false); break;
    case 'textscale-save': setTextScale(arg, true); toast(`Text size: ${Math.round(settings.textScale * 100)}%`); break;
    case 'colormode': if (MODES.some((m) => m.id === arg)) setColorMode(arg); else if (arg === 'custom' && settings.look) setColorMode('custom'); break;
    case 'look': setLook(arg, false); break;
    case 'preset': { const p = GRADIENTS[arg] || null; if (p) setLook(p.look, true); break; }
    case 'mine': { const p = settings.presets[arg]; if (p) setLook(p.look, true); break; }
    case 'savepreset': savePreset(arg); break;
    case 'delpreset': if (Number.isInteger(arg)) deletePreset(arg); break;
    case 'font': if (FONTS.some((x) => x.id === arg)) setFont(arg); break;
    case 'script': if (arg === 'original' || arg === 'roman') setScript(arg); break;
    case 'style': if (arg === 'leizer' || arg === 'subs') setStyle(arg); break;
    case 'translate': if (arg === '' || translator.LANGS.some((l) => l[0] === arg)) setTranslate(arg); break;
    case 'transshow': if (['below', 'only', 'turns'].includes(arg)) setTranslate(undefined, arg); break;
    case 'tap': tap(); break;
    case 'earlier': nudge(-0.5); break;
    case 'later': nudge(0.5); break;
    case 'reset': resetSync(); break;
    case 'lockin': hidePanel(); lockIn(); break;
    case 'export': exportSettings(BrowserWindow.fromWebContents(e.sender)); break;
    case 'import': importSettings(BrowserWindow.fromWebContents(e.sender)); break;
    case 'drawbounds': hidePanel(); lockIn('bounds'); break;
    case 'clearbounds': setPlace(undefined, null); toast('Lyrics can use the whole screen'); break;
    case 'screen': if (arg === 'primary' || arg === 'all' || screen.getAllDisplays().some((d) => String(d.id) === arg)) setScreen(arg); break;
    case 'position':
      if (arg === 'area') { if (settings.bounds && settings.position !== 'area') setPlace('area'); else { hidePanel(); lockIn('bounds'); } } // none yet, or picked again: draw it
      else if (['anywhere', 'centre', 'upper', 'lower'].includes(arg)) setPlace(arg);
      break;
    case 'openeditor': openEditor(); break;
    case 'folder': hidePanel(); fs.mkdirSync(LYRICS_DIR(), { recursive: true }); shell.openPath(LYRICS_DIR()); break;
    case 'startup': if (app.isPackaged) { app.setLoginItemSettings({ openAtLogin: !!arg }); updateTray(); } break;
    case 'search': searchFromPanel(arg, e.sender); break;
    case 'play': playSong(arg); break;
    case 'pick': if (/^(lrclib|netease):\d+$/.test(arg)) usePick(arg); break;
    case 'unpick': usePick(null); break;
    case 'close': hidePanel(); break;
    case 'quit': app.quit(); break;
    // dragging: the panel by its bare cover, a small window by its title
    case 'dragstart': dragStart(fromPanel ? panel : menus[depth].win); break;
    case 'dragmove': dragMove(fromPanel ? panel : menus[depth].win); break;
    case 'dragend': dragEnd(fromPanel ? panel : menus[depth].win, !!arg); break;
  }
});

// the record's search: results go back to the panel
let searchSeq = 0;
async function searchFromPanel(arg, to) {
  const { q, auto } = arg || {}; // auto: the playing song's name, filled in for you, so not a line from it
  const seq = ++searchSeq;
  const items = await searchLyrics(String(q || '').slice(0, 200), media?.duration || 0, !media?.title, !auto).catch(() => null);
  if (seq !== searchSeq || to.isDestroyed()) return; // a newer search took over, or the window closed
  to.send('results', { items, current: media && media.title ? pickFor(media) : null });
}
// Nothing playing: a song clicked in the search opens in YouTube's search. Leizer then hears it like any other song.
function playSong(arg) {
  const words = `${(arg && arg.title) || ''} ${(arg && arg.artist) || ''}`.trim().slice(0, 200).toWellFormed();
  if (words) shell.openExternal(`https://www.youtube.com/results?search_query=${encodeURIComponent(words)}`).catch(() => toast('Couldn’t open YouTube'));
}
// use the lyrics picked from the search for this song from now on (null: go back to finding them automatically)
async function usePick(id) {
  if (!media || !media.title) return toast('Play a song first');
  const key = currentKey, song = media;
  if (id) {
    const found = await lyricsById(id).catch(() => null);
    if (!found) return toast('Couldn’t load those lyrics');
    picks[key] = id;
  } else delete picks[key];
  savePicks();
  setPicks(picks);
  forget(song);
  const found = await findLyrics(song).catch(() => null);
  if (key !== currentKey) return; // the song changed meanwhile
  lyrics = found;
  romanCache = { key: null, value: null };
  shownLines = null;
  send('lyrics', null);
  updateTray(found ? `${song.title} (${found.source})` : `${song.title} (no lyrics found)`);
  if (found) showLyrics(key);
  toast(id ? 'Using the lyrics you picked' : 'Finding lyrics by itself again');
}

function send(channel, data, fromPreview) {
  if (previewing && !fromPreview && PREVIEW_CH.has(channel)) return; // the real song waits until the preview ends
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
  if (channel === 'zone' || channel === 'toast') return; // lock in and notes: the lyrics' own screen only
  for (const w of extras) if (!w.isDestroyed()) w.webContents.send(channel, data);
}
function toast(text) { send('toast', text); }

// The media bridge reads Windows' "now playing" info. The installed app ships it as a bundled
// .exe (no Python needed); from source it uses that build if present, else python.
function bridgeCommand() {
  if (mac.isMac) return mac.bridgeCommand();
  const exe = app.isPackaged
    ? path.join(process.resourcesPath, 'bridge', 'media_bridge.exe')
    : path.join(__dirname, 'bridge', 'media_bridge', 'media_bridge.exe');
  if (fs.existsSync(exe)) return [exe, []];
  return ['python', ['-u', path.join(__dirname, 'media_bridge.py')]];
}

function startBridge() {
  const [cmd, args] = bridgeCommand();
  bridge = spawn(cmd, args, {
    env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' },
    windowsHide: true,
  });
  bridge.on('error', (e) => console.error('media bridge failed to start', e.message));
  readline.createInterface({ input: bridge.stdout }).on('line', onBridgeLine);
  bridge.stderr.on('data', (d) => console.error(String(d).trim()));
  bridge.on('exit', (code) => {
    console.error(`media bridge exited (${code}), restarting in 3s`);
    if (!app.isQuitting) setTimeout(startBridge, 3000);
  });
}

async function onBridgeLine(line) {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const s = mac.isMac ? mac.macState(msg) : msg.state;
  const wasPlaying = !!media?.playing;
  media = s;
  if (!!s?.playing !== wasPlaying) pushPanel(); // the record turns only while something plays
  send('media', s);
  const key = s && s.title ? `${s.title}|${s.artist}` : null;
  if (key === currentKey) return;
  currentKey = key;
  lyrics = null;
  shownLines = null;
  lastOut = null;
  send('lyrics', null); // clear while loading
  sync = (key && syncStore[key]) || { scale: 1, shift: 0, anchors: [] };
  send('sync', { scale: sync.scale, shift: sync.shift });
  if (!key) return updateTray('Waiting for music…');
  detectSource(s).then((src) => { if (key === currentKey) send('source', src); });
  const found = await findLyrics(s).catch((e) => (console.error(e), null));
  if (key !== currentKey) return; // song changed while we were searching
  lyrics = found;
  updateTray(found ? `${s.title} (${found.source})` : `${s.title} (no lyrics found)`);
  if (found) showLyrics(key);
}

// Sends the current song's lyrics to the overlay, in Latin letters when that's switched on.
// Lyrics that only came in romaji, pinyin... are shown in their own script (lyrics.roman keeps the
// Latin ones): Romanised shows those Latin lyrics again.
let romanCache = { key: null, value: null };
let shownLines = null; // what the overlay has: taps sync to these
async function showLyrics(key) {
  if (!lyrics || key !== currentKey) return;
  const t = splitTitle(media.title);
  let out = { ...lyrics, title: t.main, titleSub: t.sub };
  if (settings.script === 'roman') {
    if (lyrics.roman) out.lines = lyrics.roman;
    if (romanCache.key !== key) {
      const r = await romanizeSong(out).catch((e) => (console.error('romanise failed', e), null));
      romanCache = { key, value: r };
    }
    if (key !== currentKey || settings.script !== 'roman') return; // song or setting changed meanwhile
    if (romanCache.value) out = { ...out, ...romanCache.value };
  }
  out.transShow = settings.transShow;
  shownLines = out.lines;
  lastOut = out;
  send('lyrics', out);
  // translation: from the lyrics in their own script, matched to the shown lines by time
  const to = settings.translate;
  if (!to) return;
  const song = media, own = lyrics.lines;
  const find = () => findTranslation(song, own, to); // one somebody already made, before asking Google
  const tr = await translator.translateSong(key, own.map((l) => l.text), to, find).catch((e) => (console.error('translate failed', e.message), null));
  if (key !== currentKey || settings.translate !== to || !tr || !tr.lines) return;
  const byTime = new Map(lyrics.lines.map((l, i) => [l.time, tr.lines[i]]));
  out = { ...out, lines: out.lines.map((l) => ({ ...l, tr: byTime.get(l.time) || null })) };
  shownLines = out.lines;
  lastOut = out;
  send('lyrics', out);
}

function updateTray(status = tray?._status || 'Waiting for music…') {
  if (!tray) return;
  tray._status = status;
  tray.setToolTip(`Leizer v1: ${status}`);
  pushPanel();
}

function toggle() {
  visible = !visible;
  for (const w of [win, ...extras]) if (!w.isDestroyed()) (visible ? w.showInactive() : w.hide());
  updateTray();
}

// Never show Electron's crash dialog: log it and show a small note instead.
process.on('uncaughtException', (e) => {
  console.error(e);
  try {
    fs.appendFileSync(path.join(app.getPath('userData'), 'errors.log'), `${new Date().toISOString()} ${e.stack || e}\n`);
  } catch {}
  toast('Something went wrong (logged), still running');
});
process.on('unhandledRejection', (e) => console.error(e));

// Only one copy at a time: starting it again just shows the overlay.
// You have to agree to the terms on first run (lyrics come from other people; the author can't vet them).
// The installed app ships them as a .txt (opens in Notepad); from source, the .md.
const TERMS_VERSION = 1;
const termsPath = () => (app.isPackaged ? path.join(process.resourcesPath, 'TERMS.txt') : path.join(__dirname, 'TERMS.md'));
function askTerms() {
  if (settings.acceptedTerms >= TERMS_VERSION) return true;
  if (mac.isMac) app.focus({ steal: true }); // no Dock icon, so the question could open behind other windows
  for (;;) {
    const r = dialog.showMessageBoxSync({
      type: 'info',
      title: 'Leizer: terms',
      message: 'Before you start',
      detail:
        'Leizer shows lyrics written by other people, fetched from LRCLIB and NetEase Cloud Music. ' +
        'The author does not write, check or control them, and some songs contain swearing, slurs, ' +
        'racism, sexism or worse.\n\n' +
        'By clicking "I agree" you accept the Terms of Use: you are responsible for what you play and show ' +
        'on your screen, and the author is not responsible for the lyrics Leizer displays.',
      buttons: ['I agree', 'Read the terms', 'Quit'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });
    if (r === 0) {
      settings.acceptedTerms = TERMS_VERSION;
      saveSettings();
      return true;
    }
    if (r === 1) { shell.openPath(termsPath()); continue; }
    return false;
  }
}

// plain grey text smoothing: Windows' coloured (ClearType) edges look smudged on Leizer's big type and slanted blocks
app.commandLine.appendSwitch('disable-lcd-text');
const firstCopy = app.requestSingleInstanceLock();
if (!firstCopy) app.quit();
app.on('second-instance', () => {
  if (!visible) toggle();
  toast(`Leizer is already running (${mac.isMac ? 'menu bar icon, top right' : 'tray icon, bottom right'})`);
});
if (!mac.isMac) app.setAppUserModelId('com.leizer.v1');

// Saved timing and settings from before the rename move over once.
function migrateOldData() {
  for (const oldName of ['Audioliser v1', 'limbus-lyrics']) { // newest first
    const old = path.join(app.getPath('appData'), oldName);
    for (const f of ['sync.json', 'settings.json']) {
      const from = path.join(old, f), to = path.join(app.getPath('userData'), f);
      try { if (fs.existsSync(from) && !fs.existsSync(to)) fs.copyFileSync(from, to); } catch {}
    }
  }
}
const LYRICS_DIR = () => path.join(app.getPath('userData'), 'lyrics');

app.whenReady().then(() => {
  if (!firstCopy) return;
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  migrateOldData();
  setLocalDir(LYRICS_DIR());
  loadSyncStore();
  loadSettings();
  loadPicks();
  translator.setCacheFile(path.join(app.getPath('userData'), 'translations.json'));
  if (!askTerms()) return app.quit();
  createWindow();
  for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(ev, fitToScreen);
  win.webContents.on('did-finish-load', () => initOverlay(win));
  layoutOverlays();
  tray = new Tray(mac.trayIcon(path.join(__dirname, 'renderer', 'icon.png')));
  tray.on('click', togglePanel);
  tray.on('right-click', toggle); // right click hides the lyrics; again brings them back
  createPanel(); // ready before the first click, so it opens instantly
  updateTray();
  globalShortcut.register('Control+Alt+L', toggle);
  globalShortcut.register('Control+Alt+S', tap);
  globalShortcut.register('Control+Alt+Left', () => nudge(-0.5));
  globalShortcut.register('Control+Alt+Right', () => nudge(0.5));
  globalShortcut.register('Control+Alt+R', resetSync);
  globalShortcut.register('Control+Alt+C', cycleColorMode);
  startBridge();
  setInterval(sampleScreen, 1000);
});

app.on('before-quit', () => {
  app.isQuitting = true;
  bridge?.kill();
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
