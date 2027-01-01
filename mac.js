// Everything that only matters on a Mac. On Windows each of these does nothing.
// Now playing comes from mediaremote-adapter (BSD 3-Clause, github.com/ungive/mediaremote-adapter): macOS only
// lets its own programs read it, so the adapter runs inside the Mac's built-in perl and prints JSON lines.
const { app, desktopCapturer, nativeImage, systemPreferences } = require('electron');
const path = require('path');
const { macState } = require('./mac-state');

const isMac = process.platform === 'darwin';

// extra options for every window: square corners, and allowed to cover the menu bar
const WINDOW = isMac ? { roundedCorners: false, enableLargerThanScreen: true } : {};

// keep a window above the others; on a Mac also on every desktop and over full-screen apps
function float(w, level) {
  w.setAlwaysOnTop(true, level);
  if (isMac) w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
}

function bridgeCommand() {
  const dir = app.isPackaged ? path.join(process.resourcesPath, 'bridge') : path.join(__dirname, 'bridge', 'mac');
  return ['/usr/bin/perl', [path.join(dir, 'mediaremote-adapter.pl'), path.join(dir, 'MediaRemoteAdapter.framework'),
    'stream', '--no-diff', '--no-artwork', '--micros', '--debounce=100']];
}

// Seeing what's behind the lyrics needs the Screen Recording permission. Ask once; until it's given the
// lyrics simply don't adapt their colours to the screen.
let asked = false;
function canSeeScreen(settings, save) {
  if (!isMac || systemPreferences.getMediaAccessStatus('screen') === 'granted') return true;
  if (!asked && !settings.askedScreen) {
    settings.askedScreen = true;
    save();
    desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }).catch(() => {}); // this makes macOS ask
  }
  asked = true;
  return false;
}

// menu bar icons are 16 points; the 32 px picture is its sharp (Retina) version
function trayIcon(file) {
  const img = nativeImage.createFromPath(file);
  if (!isMac) return img;
  const out = nativeImage.createEmpty();
  out.addRepresentation({ scaleFactor: 1, width: 16, height: 16, buffer: img.resize({ width: 16, height: 16, quality: 'best' }).toPNG() });
  out.addRepresentation({ scaleFactor: 2, width: 32, height: 32, buffer: img.toPNG() });
  return out;
}

module.exports = { isMac, WINDOW, float, bridgeCommand, macState, canSeeScreen, trayIcon };
