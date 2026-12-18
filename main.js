// Electron main process: starts the Python media bridge, looks up lyrics,
// keeps per-song timing, and drives a transparent, click-through overlay window.
const { app, BrowserWindow, Tray, Menu, nativeImage, screen, globalShortcut, desktopCapturer, shell, dialog } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { findLyrics, findAlternative, splitTitle, setLocalDir } = require('./lyrics');
const { detectSource } = require('./source');
const { palette, MODES } = require('./renderer/color');

// ---------- settings ----------
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'settings.json');
const TERMS_VERSION = 1;
const SIZES = [['small', 'Small', 0.75], ['normal', 'Normal', 1], ['large', 'Large', 1.3], ['huge', 'Huge', 1.7]];
let settings = { colorMode: 'legacy', textSize: 'normal', clean: false, display: null, acceptedTerms: 0, dimWhenPaused: true };
function loadSettings() {
  try { settings = { ...settings, ...JSON.parse(fs.readFileSync(SETTINGS_FILE(), 'utf8')) }; } catch {}
  if (!MODES.some((m) => m.id === settings.colorMode)) settings.colorMode = 'legacy';
}
function saveSettings() {
  try { fs.writeFileSync(SETTINGS_FILE(), JSON.stringify(settings, null, 1)); } catch {}
}
// what the overlay needs to know
function sendSettings() {
  send('settings', {
    scale: (SIZES.find((x) => x[0] === settings.textSize) || SIZES[1])[2],
    clean: settings.clean,
    dimWhenPaused: settings.dimWhenPaused,
  });
}
function setSetting(key, value, note) {
  settings[key] = value;
  saveSettings();
  sendSettings();
  if (note) toast(note);
  updateTray();
}
function setColorMode(id, announce = true) {
  settings.colorMode = id;
  saveSettings();
  send('colormode', id);
  if (announce) toast(`Colours: ${MODES.find((m) => m.id === id).label}`);
  updateTray();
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
  const lines = lyrics.lines.filter((l) => l.text && !/^[\s♪♫♬♩🎵🎶.…*~\-–—]+$/u.test(l.text));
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
  sync = { scale: 1, shift: 0, anchors: [], alt: sync.alt || 0 };
  saveSync();
  toast('Timing reset for this song');
}

// ---------- what's behind the overlay ----------
// A tiny (160x90) brightness map of the screen, so each lyric box can pick light or dark ink.
let sampling = false;
async function sampleScreen() {
  if (sampling || !visible || !lyrics) return;
  sampling = true;
  try {
    const id = String(overlayDisplay().id);
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 160, height: 90 } });
    const src = sources.find((x) => x.display_id === id) || sources[0];
    if (!src) return;
    const { width: w, height: h } = src.thumbnail.getSize();
    const px = src.thumbnail.toBitmap(); // BGRA
    const lum = new Uint8Array(w * h);
    const rgb = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      const b = px[i * 4], g = px[i * 4 + 1], r = px[i * 4 + 2];
      lum[i] = 0.0722 * b + 0.7152 * g + 0.2126 * r;
      rgb[i * 3] = r; rgb[i * 3 + 1] = g; rgb[i * 3 + 2] = b;
    }
    send('backdrop', { w, h, lum, rgb, palette: palette(rgb, 3) });
  } catch (e) {
    console.error('screen sample failed', e.message);
  } finally {
    sampling = false;
  }
}

// ---------- window / IPC ----------

// the screen the overlay is on: the one picked in the tray, else the main one
function overlayDisplay() {
  return screen.getAllDisplays().find((d) => d.id === settings.display) || screen.getPrimaryDisplay();
}
function moveToDisplay(id) {
  settings.display = id;
  saveSettings();
  if (win) win.setBounds(overlayDisplay().bounds);
  updateTray();
}

function createWindow() {
  const { bounds } = overlayDisplay();
  win = new BrowserWindow({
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
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true); // clicks go straight through
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

function send(channel, data) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
}
function toast(text) { send('toast', text); }

// The media bridge reads Windows' "now playing" info. The installed app ships it as a bundled
// .exe (no Python needed); from source it uses that build if present, else python.
function bridgeCommand() {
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
  const s = msg.state;
  media = s;
  send('media', s);
  const key = s && s.title ? `${s.title}|${s.artist}` : null;
  if (key === currentKey) return;
  currentKey = key;
  lyrics = null;
  send('lyrics', null); // clear while loading
  sync = (key && syncStore[key]) || { scale: 1, shift: 0, anchors: [] };
  send('sync', { scale: sync.scale, shift: sync.shift });
  if (!key) return updateTray('Waiting for music…');
  detectSource(s).then((src) => { if (key === currentKey) send('source', src); });
  let found = await findLyrics(s).catch((e) => (console.error(e), null));
  if (key !== currentKey) return;
  firstMatch = found;
  if (found && sync.alt) { // you picked another match for this song before
    found = (await findAlternative(s, sync.alt, found.lines).catch(() => null)) || found;
  }
  if (key !== currentKey) return; // song changed while we were searching
  useLyrics(found);
}
let firstMatch = null; // the usual pick, before any "try another match"

function useLyrics(found) {
  lyrics = found;
  const t = splitTitle(media.title);
  send('lyrics', found && { ...found, title: t.main, titleSub: t.sub });
  updateTray(found ? `${media.title} (${found.source})` : `${media.title} (no lyrics found)`);
}

// Wrong lyrics? Step through the other matches; after the last one, back to the first.
let searchingAlt = false;
async function nextMatch() {
  if (!media || !media.title || searchingAlt) return;
  searchingAlt = true;
  const key = currentKey;
  toast('Looking for other lyrics…');
  try {
    const n = (sync.alt || 0) + 1;
    const alt = await findAlternative(media, n, firstMatch && firstMatch.lines).catch(() => null);
    if (key !== currentKey) return;
    if (alt) {
      sync = { ...sync, alt: n, anchors: [], scale: 1, shift: 0 }; // new lyrics: old taps don't apply
      useLyrics(alt);
      toast(`Lyrics: ${alt.source}${alt.artist ? ' by ' + alt.artist : ''}`);
    } else {
      sync = { ...sync, alt: 0, anchors: [], scale: 1, shift: 0 };
      useLyrics(firstMatch);
      toast(n === 1 ? 'No other lyrics found' : 'Back to the first match');
    }
    saveSync();
  } finally {
    searchingAlt = false;
  }
}

function updateTray(status = tray?._status || 'Waiting for music…') {
  if (!tray) return;
  tray._status = status;
  tray.setToolTip(`Leizer v1: ${status}`);
  const synced = sync.anchors.length ? `Synced (${sync.anchors.length} tap${sync.anchors.length > 1 ? 's' : ''})` : 'Not synced';
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: status, enabled: false },
      ...(hotkeysTaken.length ? [{ label: `Hotkeys not working (another program has them): ${hotkeysTaken.join(', ')}`, enabled: false }] : []),
      { type: 'separator' },
      { label: visible ? 'Hide overlay\tCtrl+Alt+L' : 'Show overlay\tCtrl+Alt+L', click: toggle },
      { type: 'separator' },
      { label: `Timing: ${synced}`, enabled: false },
      { label: 'Sync: tap when you hear a line start\tCtrl+Alt+S', click: tap },
      { label: 'Lyrics earlier\tCtrl+Alt+←', click: () => nudge(-0.5) },
      { label: 'Lyrics later\tCtrl+Alt+→', click: () => nudge(0.5) },
      { label: 'Reset timing for this song\tCtrl+Alt+R', click: resetSync },
      { label: 'Wrong lyrics? Try another match\tCtrl+Alt+N', click: nextMatch },
      { type: 'separator' },
      {
        label: 'Text size',
        submenu: SIZES.map(([id, label]) => ({ label, type: 'radio', checked: settings.textSize === id, click: () => setSetting('textSize', id) })),
      },
      ...(screen.getAllDisplays().length > 1
        ? [{
            label: 'Show on screen',
            submenu: screen.getAllDisplays().map((d, i) => ({
              label: `Screen ${i + 1} (${d.size.width}×${d.size.height})${d.id === screen.getPrimaryDisplay().id ? ', main' : ''}`,
              type: 'radio',
              checked: d.id === overlayDisplay().id,
              click: () => moveToDisplay(d.id),
            })),
          }]
        : []),
      {
        label: 'Clean mode (censor swearing and slurs)\tCtrl+Alt+X',
        type: 'checkbox',
        checked: settings.clean,
        click: toggleClean,
      },
      {
        label: 'Dim lyrics while paused',
        type: 'checkbox',
        checked: settings.dimWhenPaused,
        click: (item) => setSetting('dimWhenPaused', item.checked),
      },
      {
        label: 'Colours (Ctrl+Alt+C cycles)',
        submenu: MODES.map((m) => ({ label: m.label, type: 'radio', checked: settings.colorMode === m.id, click: () => setColorMode(m.id) })),
      },
      { type: 'separator' },
      { label: 'Open my lyrics folder (.lrc files)', click: () => { fs.mkdirSync(LYRICS_DIR(), { recursive: true }); shell.openPath(LYRICS_DIR()); } },
      {
        label: 'Start with Windows',
        type: 'checkbox',
        enabled: app.isPackaged, // only the installed app can register itself
        checked: app.isPackaged && app.getLoginItemSettings().openAtLogin,
        click: (item) => { app.setLoginItemSettings({ openAtLogin: item.checked }); updateTray(); },
      },
      { label: 'Terms and disclaimer', click: () => shell.openPath(termsPath()) },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ])
  );
}

function toggleClean() {
  setSetting('clean', !settings.clean, settings.clean ? 'Clean mode off' : 'Clean mode on: swearing and slurs are censored');
}

// Hotkeys. Another program can own a combo first (Intel graphics uses Ctrl+Alt+arrows to rotate
// the screen), and then it silently doesn't work: so say which ones failed. The tray menu still works.
const HOTKEYS = [
  ['Control+Alt+L', () => toggle()],
  ['Control+Alt+S', () => tap()],
  ['Control+Alt+Left', () => nudge(-0.5)],
  ['Control+Alt+Right', () => nudge(0.5)],
  ['Control+Alt+R', () => resetSync()],
  ['Control+Alt+C', () => cycleColorMode()],
  ['Control+Alt+N', () => nextMatch()],
  ['Control+Alt+X', () => toggleClean()],
];
let hotkeysTaken = [];
function registerHotkeys() {
  hotkeysTaken = HOTKEYS.filter(([keys, fn]) => !globalShortcut.register(keys, fn)).map(([keys]) => keys.replace('Control', 'Ctrl').replace('Left', '←').replace('Right', '→'));
  if (hotkeysTaken.length) {
    console.error('hotkeys taken by another program:', hotkeysTaken.join(', '));
    setTimeout(() => toast(`Taken by another program: ${hotkeysTaken.join(', ')} (use the tray menu)`), 2500);
    updateTray();
  }
}

// the installed app ships the terms as a .txt (opens in Notepad); from source, the .md
const termsPath = () => (app.isPackaged ? path.join(process.resourcesPath, 'TERMS.txt') : path.join(__dirname, 'TERMS.md'));

// First run: you have to agree to the terms (lyrics come from other sites; we can't vet them).
function askTerms() {
  if (settings.acceptedTerms >= TERMS_VERSION) return true;
  for (;;) {
    const r = dialog.showMessageBoxSync({
      type: 'info',
      title: 'Leizer v1: terms',
      message: 'Before you start',
      detail:
        'Leizer shows lyrics written by other people, fetched from LRCLIB and NetEase Cloud Music. ' +
        'The author does not write, check or control them, and some songs contain swearing, slurs, ' +
        'racism, sexism or worse.\n\n' +
        'By clicking "I agree" you accept the Terms: you use Leizer at your own risk, you are responsible ' +
        'for what you play and show on your screen, and you will not hold the author responsible for ' +
        'any lyrics it displays. (Clean mode in the tray menu censors swearing and slurs.)',
      buttons: ['I agree', 'Read the full terms', 'Quit'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });
    if (r === 0) { settings.acceptedTerms = TERMS_VERSION; saveSettings(); return true; }
    if (r === 1) { shell.openPath(termsPath()); continue; }
    return false;
  }
}

function toggle() {
  visible = !visible;
  visible ? win.showInactive() : win.hide();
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
const firstCopy = app.requestSingleInstanceLock();
if (!firstCopy) app.quit();
app.on('second-instance', () => {
  if (!visible) toggle();
  toast('Leizer is already running (tray icon, bottom right)');
});
app.setAppUserModelId('com.leizer.v1');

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
  if (!askTerms()) return app.quit();
  createWindow();
  win.webContents.on('did-finish-load', () => { send('colormode', settings.colorMode); sendSettings(); });
  // a screen unplugged or added: stay on a screen that exists
  screen.on('display-removed', () => { win.setBounds(overlayDisplay().bounds); updateTray(); });
  screen.on('display-added', () => updateTray());
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'renderer', 'icon.png')));
  tray.on('click', toggle);
  updateTray();
  registerHotkeys();
  startBridge();
  setInterval(sampleScreen, 1000);
});

app.on('before-quit', () => {
  app.isQuitting = true;
  bridge?.kill();
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
