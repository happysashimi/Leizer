// Lyric fonts, all ones that come with Windows, then the closest one on a Mac. Each falls back to a system font for Japanese,
// Chinese and Korean, so lyrics in those scripts still show in a matching style.
// Shared by the main process (the setting), the overlay and the tray panel.
(function (root) {
  const CJK_SERIF = '"Yu Mincho", "SimSun", "Batang", "Hiragino Mincho ProN", "Songti SC", "AppleMyungjo", "Noto Serif JP", serif';
  const CJK_SANS = '"Yu Gothic UI", "Microsoft YaHei UI", "Malgun Gothic", "Hiragino Sans", "PingFang SC", "Apple SD Gothic Neo", sans-serif';
  const FONTS = [
    { id: 'serif', name: 'Serif', stack: `"Sitka Display", "Palatino Linotype", "Palatino", ${CJK_SERIF}`, weight: 600 },
    { id: 'sans', name: 'Sans', stack: `"Segoe UI Variable Display", "Segoe UI", "Helvetica Neue", ${CJK_SANS}`, weight: 600 },
    { id: 'mono', name: 'Mono', stack: `"Cascadia Mono", "Consolas", "Menlo", "MS Gothic", "SimHei", monospace`, weight: 400 },
    { id: 'hand', name: 'Hand', stack: `"Ink Free", "Segoe Print", "Bradley Hand", "Noteworthy", ${CJK_SANS}`, weight: 400 },
    { id: 'poster', name: 'Poster', stack: `"Impact", "Bahnschrift", "Yu Gothic UI", "Microsoft YaHei UI", "Malgun Gothic", sans-serif`, weight: 400 },
    // Anton ships with the app (renderer/fonts). Weight 700 so Japanese, Chinese and Korean fall back to bold.
    { id: 'brutal', name: 'Brutal', stack: `"Leizer Anton", "Impact", ${CJK_SANS}`, weight: 700 },
  ];
  const api = { FONTS };
  if (typeof module !== 'undefined') module.exports = api;
  else root.LyricFonts = api;
})(typeof window !== 'undefined' ? window : globalThis);
