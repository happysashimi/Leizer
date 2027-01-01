// Works out which app/site is playing, for the colored bar on the "now playing" note.
// Desktop apps are known from Windows' app id. For browsers, the app id is just "MSEdge" etc.,
// so we look for the browser tab whose name contains the song title ("… - YouTube").
// This only reads tab names on this computer; nothing is sent anywhere.
const { execFile } = require('child_process');

const COLORS = {
  spotify: '#1ed760',
  youtube: '#ff2a2a',
  apple: '#a7a7ae',
  soundcloud: '#ff5500',
  amazon: '#25d1da',
  tidal: '#e9e9e9',
  deezer: '#ef5466',
  bandcamp: '#1da0c3',
  mediaplayer: '#2b88d8',
  vlc: '#ff8800',
  unknown: '#9b5cff',
};

const BROWSER = /msedge|edgemac|chrome|firefox|brave|opera|vivaldi|com\.apple\.safari|thebrowser/i;

function fromName(s) {
  if (/youtube/i.test(s)) return 'youtube';
  if (/spotify/i.test(s)) return 'spotify';
  if (/apple[ .]?music|itunes|appleinc/i.test(s)) return 'apple';
  if (/soundcloud/i.test(s)) return 'soundcloud';
  if (/amazon/i.test(s)) return 'amazon';
  if (/tidal/i.test(s)) return 'tidal';
  if (/deezer/i.test(s)) return 'deezer';
  if (/bandcamp/i.test(s)) return 'bandcamp';
  if (/zunemusic|media\.?player|wmplayer/i.test(s)) return 'mediaplayer';
  if (/vlc/i.test(s)) return 'vlc';
  return null;
}

// The song title goes in through an environment variable, never pasted into the script.
const TAB_SCRIPT = `
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$want = $env:LL_SONG.ToLower()
$A = [System.Windows.Automation.AutomationElement]
$root = $A::RootElement
$tabCond = New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty, [System.Windows.Automation.ControlType]::TabItem)
foreach ($cls in 'Chrome_WidgetWin_1', 'MozillaWindowClass') {
  $cond = New-Object System.Windows.Automation.PropertyCondition($A::ClassNameProperty, $cls)
  foreach ($w in $root.FindAll([System.Windows.Automation.TreeScope]::Children, $cond)) {
    foreach ($t in $w.FindAll([System.Windows.Automation.TreeScope]::Descendants, $tabCond)) {
      $n = $t.Current.Name
      if ($n -and $n.ToLower().Contains($want)) { $n; exit }
    }
  }
}`;

function findTab(title) {
  if (process.platform !== 'win32') return Promise.resolve(''); // a Mac would ask permission for each browser: not worth it for a bar's colour
  return new Promise((resolve) => {
    const want = title.slice(0, 40);
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', TAB_SCRIPT],
      { env: { ...process.env, LL_SONG: want }, windowsHide: true, timeout: 4000 },
      (err, out) => resolve(err ? '' : String(out).trim())
    );
  });
}

async function detectSource(state) {
  const app = (state && state.app) || '';
  let key = null;
  if (BROWSER.test(app)) {
    const tab = state.title ? await findTab(state.title) : '';
    key = fromName(tab);
    // Spotify's web player names its tab "Song • Artist"
    if (!key && / • /.test(tab)) key = 'spotify';
  } else {
    key = fromName(app);
  }
  key = key || 'unknown';
  return { key, color: COLORS[key] };
}

module.exports = { detectSource };
