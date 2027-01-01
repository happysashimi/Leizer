// Finds timestamped lyrics for a song.
// Order: your own files in ./lyrics -> cache -> LRCLIB -> NetEase Music
// (NetEase has a big catalog of Japanese / Vocaloid / Chinese songs with synced lyrics).
const fs = require('fs');
const path = require('path');
const { romanisedKind, romajiToKana, romanizeSong, soundsAlike } = require('./romanize');

let LOCAL_DIR = path.join(__dirname, 'lyrics'); // your own .lrc files; the app points this at its data folder
const setLocalDir = (dir) => { LOCAL_DIR = dir; };
const UA = 'leizer/1.0';
const cache = new Map();

// ---------- title cleanup (YouTube titles are messy) ----------

const JUNK = /[\(\[【][^\)\]】]*(official|music video|mv|m\/v|lyric|lyrics|audio|visualizer|hd|4k|hq|remaster(ed)?|video|full ver|歌詞|中字|オリジナル|original)[^\)\]】]*[\)\]】]/gi;
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

function clean(s) {
  return (s || '').normalize('NFC')
    .replace(JUNK, '')
    .replace(/【[^】]*】/g, ' ') // 【初音ミク】 etc. are tags, not the title
    .replace(/\s*[\(\[](feat|ft)\.?[^\)\]]*[\)\]]/gi, '')
    .replace(/\s+(feat|ft)\.?\s.*$/i, '')
    .replace(/\s*[|｜].*$/, '') // "Song | Channel stuff"
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanArtist(s) {
  return clean(s)
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/VEVO$/i, '')
    .replace(/\s*(official)$/i, '')
    .trim();
}

// Returns a few {title, artist} guesses, best first.
function guesses({ title, artist }) {
  const t = clean(title);
  const a = cleanArtist(artist);
  const out = [{ title: t, artist: a }];
  // split "Artist - Song", "Song / Singer", and spaceless "柊マグネタイト-リアライズ/初音ミク"
  const sep = CJK.test(t) ? /\s*[-–—\/／]\s*/ : /\s+[-–—\/]\s+/;
  const parts = t.split(sep).map((p) => p.trim()).filter(Boolean);
  if (parts.length > 1) {
    for (let i = 0; i < parts.length; i++) {
      const others = parts.filter((_, j) => j !== i);
      out.push({ title: parts[i], artist: others[0] });
      if (a) out.push({ title: parts[i], artist: a });
    }
  }
  // first artist only ("A, B & C" -> "A")
  const firstArtist = a.split(/\s*(?:,|&|、|×|\bx\b)\s*/i)[0];
  if (firstArtist && firstArtist !== a) out.push({ title: t, artist: firstArtist });
  // German: try the other spelling too ("Für Elise" <-> "Fuer Elise", "Straße" <-> "Strasse")
  const toAscii = (x) => x.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss');
  const toUmlaut = (x) => x.replace(/ae/g, 'ä').replace(/oe/g, 'ö').replace(/ue/g, 'ü').replace(/Ae/g, 'Ä').replace(/Oe/g, 'Ö').replace(/Ue/g, 'Ü');
  for (const g of [...out]) {
    if (/[äöüÄÖÜß]/.test(g.title + g.artist)) out.push({ title: toAscii(g.title), artist: toAscii(g.artist) });
    else if (/(ae|oe|ue)/i.test(g.title)) out.push({ title: toUmlaut(g.title), artist: g.artist });
  }
  const seen = new Set();
  return out.filter((g) => g.title && !seen.has(g.title + '|' + g.artist) && seen.add(g.title + '|' + g.artist));
}

// ---------- LRC parsing ----------

// credit lines some sources put at the top: "作词 : someone", "Composer: ..."
const CREDIT = /^\s*(作词|作曲|编曲|作詞|編曲|词|曲|制作人|混音|母带|和声|吉他|贝斯|鼓|录音|lyrics?|composer|arranger|producer|mix(ed|ing)?)\s*(by)?\s*[:：]/i;

function parseLrc(text) {
  const lines = [];
  for (const raw of text.normalize('NFC').split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!stamps.length) continue;
    const words = raw.replace(/\[[^\]]*\]/g, '').trim();
    if (CREDIT.test(words)) continue;
    for (const s of stamps) {
      lines.push({ time: Number(s[1]) * 60 + Number(s[2]), text: words });
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}

// ---------- helpers ----------

function norm(s) {
  return (s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

// does a result's artist look like the artist we guessed?
function artistMatches(found, wanted) {
  const f = norm(found), w = norm(wanted);
  if (!w || !f) return false;
  return f.includes(w) || w.includes(f);
}

let failed = 0; // requests that didn't work: "found nothing" can't be trusted when this went up
async function getJson(url, headers = {}) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, ...headers } });
    if (!res.ok) { failed++; return null; }
    return await res.json();
  } catch {
    failed++;
    return null;
  }
}

function closest(items, duration) {
  if (!items.length) return null;
  if (!duration) return items[0];
  return [...items].sort((a, b) => Math.abs(a.duration - duration) - Math.abs(b.duration - duration))[0];
}

// ---------- sources ----------

function findLocal(song) {
  if (!fs.existsSync(LOCAL_DIR)) return null;
  const files = fs.readdirSync(LOCAL_DIR).filter((f) => f.toLowerCase().endsWith('.lrc'));
  const want = guesses(song).map((g) => norm(g.title));
  // match "Title.lrc" or "Artist - Title.lrc"
  for (const f of files) {
    const base = f.slice(0, -4);
    const parts = base.split(' - ');
    const fileTitle = norm(parts[parts.length - 1]);
    if (want.includes(fileTitle) || want.includes(norm(base))) {
      return parseLrc(fs.readFileSync(path.join(LOCAL_DIR, f), 'utf8'));
    }
  }
  return null;
}

// LRCLIB: free synced-lyrics database
async function lrclibSearch(g) {
  const p = new URLSearchParams({ track_name: g.title });
  if (g.artist) p.set('artist_name', g.artist);
  const results = (await getJson(`https://lrclib.net/api/search?${p}`)) || [];
  return results
    .filter((r) => r.syncedLyrics)
    .map((r) => ({ id: r.id, artist: r.artistName, duration: r.duration, lyrics: () => r.syncedLyrics }));
}
// any LRCLIB song whose title, artist or album matches the words
async function lrclibQuery(q) {
  const results = (await getJson(`https://lrclib.net/api/search?${new URLSearchParams({ q })}`)) || [];
  return results
    .filter((r) => r.syncedLyrics)
    .map((r) => ({ id: r.id, artist: r.artistName, duration: r.duration, lyrics: () => r.syncedLyrics }));
}

// NetEase Music: lots of Japanese / Vocaloid / Chinese songs
const NETEASE_HEADERS = { 'User-Agent': 'Mozilla/5.0', Referer: 'https://music.163.com/' };
async function neteaseSearch(g, anyTitle = false) {
  const q = [g.artist, g.title].filter(Boolean).join(' ');
  const p = new URLSearchParams({ s: q, type: '1', limit: '8' });
  const data = await getJson(`https://music.163.com/api/search/get?${p}`, NETEASE_HEADERS);
  const songs = (data && data.result && data.result.songs) || [];
  return songs
    .filter((s) => anyTitle || norm(s.name).includes(norm(g.title)) || norm(g.title).includes(norm(s.name)))
    .map((s) => ({
      id: s.id,
      artist: s.artists.map((a) => a.name).join(', '),
      duration: s.duration / 1000,
      lyrics: async () => {
        const d = await getJson(`https://music.163.com/api/song/lyric?id=${s.id}&lv=1`, NETEASE_HEADERS);
        const lrc = d && d.lrc && d.lrc.lyric;
        return lrc && /\[\d+:\d+/.test(lrc) ? lrc : null;
      },
    }));
}

// try candidates (closest length first) until one has usable lyrics
async function firstWithLyrics(cands, duration) {
  const sorted = duration
    ? [...cands].sort((a, b) => Math.abs(a.duration - duration) - Math.abs(b.duration - duration))
    : cands;
  for (const c of sorted.slice(0, 4)) {
    const text = await c.lyrics();
    const lines = text && parseLrc(text);
    if (lines && lines.filter((l) => l.text).length >= 3) return lines;
  }
  return null;
}

async function findOnline(song) {
  const duration = Math.round(song.duration || 0);
  const gs = guesses(song);

  // 1. LRCLIB exact match
  for (const g of gs) {
    if (!g.artist || !duration) continue;
    const p = new URLSearchParams({ track_name: g.title, artist_name: g.artist, duration });
    const hit = await getJson(`https://lrclib.net/api/get?${p}`);
    const lines = hit && hit.syncedLyrics && parseLrc(hit.syncedLyrics);
    if (lines && lines.filter((l) => l.text).length >= 3) return { lines, source: 'lrclib' };
  }

  // 2. right title AND right artist, on LRCLIB then NetEase
  const loose = [];
  for (const [name, search] of [['lrclib', lrclibSearch], ['netease', neteaseSearch]]) {
    for (const g of gs) {
      const cands = await search(g);
      const good = g.artist ? cands.filter((c) => artistMatches(c.artist, g.artist)) : [];
      const lines = await firstWithLyrics(good, duration);
      if (lines) return { lines, source: name };
      loose.push(...cands.map((c) => ({ ...c, source: name })));
    }
  }

  // 3. last resort: right title, any artist (might be a cover; tap-sync fixes timing)
  const titleOnly = await lrclibSearch({ title: clean(song.title) });
  loose.push(...titleOnly.map((c) => ({ ...c, source: 'lrclib' })));
  const best = closest(loose, duration);
  if (best) {
    const lines = await firstWithLyrics([best], 0);
    if (lines) return { lines, source: best.source + ' (other version)' };
  }
  return null;
}

// ---------- lyrics typed in Latin letters ----------
// Some songs only come with romaji, pinyin or romanised Korean. Look for the same song written in its
// own script: it has to be about as long, and must sound the same once Leizer romanises it.

const NATIVE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}]/u;
const textOf = (lines) => lines.map((l) => l.text).filter(Boolean).join(' ');
function nativeShare(lines) {
  const sung = lines.filter((l) => l.text);
  return sung.length ? sung.filter((l) => NATIVE.test(l.text)).length / sung.length : 0;
}

async function findNative(song, latin, log = null) { // log: for tests, gets each candidate's score
  const duration = Math.round(song.duration || 0);
  const gs = guesses(song).slice(0, 3);
  const artist = cleanArtist(song.artist);
  // the same title (romanised titles are often filed with the right lyrics), and everything by the artist
  const searches = [
    ...gs.map((g) => lrclibSearch(g)),
    ...gs.map((g) => lrclibSearch({ title: g.title })),
    ...(artist ? [lrclibQuery(artist), neteaseSearch({ title: gs[0].title, artist }, true), neteaseSearch({ title: '', artist }, true)] : []),
  ];
  const seen = new Set();
  const cands = (await Promise.all(searches)).flat()
    .filter((c) => !duration || !c.duration || Math.abs(c.duration - duration) <= 6)
    .filter((c) => { const k = `${c.id}|${c.duration}`; return !seen.has(k) && seen.add(k); })
    .sort((a, b) => Math.abs((a.duration || duration) - duration) - Math.abs((b.duration || duration) - duration))
    .slice(0, 14);
  const want = textOf(latin);
  const texts = new Set();
  let best = null;
  for (const c of cands) {
    const raw = await c.lyrics();
    const lines = raw && parseLrc(raw);
    if (!lines || lines.filter((l) => l.text).length < 3 || nativeShare(lines) < 0.5) continue;
    const t = textOf(lines);
    if (texts.has(t)) continue; // the same lyrics uploaded twice
    texts.add(t);
    const roman = await romanizeSong({ lines }).catch(() => null);
    const score = roman ? soundsAlike(want, textOf(roman.lines)) : 0;
    if (log) log({ id: c.id, duration: c.duration, score: +score.toFixed(2) });
    if (!best || score > best.score) best = { lines, score };
  }
  return best && best.score >= NATIVE_MATCH ? best.lines : null;
}
const NATIVE_MATCH = 0.5;

// ---------- translations people already made ----------
// NetEase keeps a Chinese translation next to many songs, and both sources sometimes have the song's
// lyrics in another language. A version counts when it's in the wanted language and its lines
// start when the song's own lines do.

const LANG_NAME = { en: 'English', ja: 'Japanese', 'zh-CN': 'Chinese', ko: 'Korean', es: 'Spanish', fr: 'French', de: 'German', pt: 'Portuguese',
  it: 'Italian', ru: 'Russian', id: 'Indonesian', th: 'Thai', vi: 'Vietnamese', tl: 'Tagalog', ar: 'Arabic', hi: 'Hindi', tr: 'Turkish' };
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const LANG_SCRIPT = {
  ja: (t) => KANA.test(t), 'zh-CN': (t) => /\p{Script=Han}/u.test(t) && !KANA.test(t), ko: (t) => /\p{Script=Hangul}/u.test(t),
  ru: (t) => /\p{Script=Cyrillic}/u.test(t), th: (t) => /\p{Script=Thai}/u.test(t), ar: (t) => /\p{Script=Arabic}/u.test(t), hi: (t) => /\p{Script=Devanagari}/u.test(t),
};
// languages in Latin letters are told apart by their commonest words
const COMMON = Object.fromEntries(Object.entries({
  en: "the you and my your is it of that in this with are for don't what we all be i'm it's",
  es: 'que de el la y en un una mi tu los no es por con para te se',
  fr: "que de le la et les un une je tu est pas dans mon pour des c'est j'ai",
  de: 'ich du und die der das ist nicht ein mich wir es zu mein dich in auf',
  pt: 'que de o a e um uma eu você não meu em do da para é se com',
  it: 'che di il la e un una non mi ti è per sei io con del ma',
  id: 'yang dan di aku kau kamu ini itu tak tidak ku untuk dengan akan ada',
  vi: 'em anh và là không một những của người cho có trong khi đã yêu',
  tl: 'ang ng sa na ako ikaw ko mo at ay hindi mga kung lang',
  tr: 've bir bu ben sen için ne değil gibi beni seni çok var yok',
}).map(([l, w]) => [l, new Set(w.split(' '))]));

function inLanguage(texts, to) {
  const lines = texts.filter((t) => /\p{L}/u.test(t || ''));
  if (!lines.length) return false;
  if (LANG_SCRIPT[to]) return lines.filter(LANG_SCRIPT[to]).length / lines.length >= 0.6;
  const words = lines.join(' ').toLowerCase().replace(/’/g, "'").split(/[^\p{L}']+/u).filter(Boolean);
  const share = (l) => words.filter((w) => COMMON[l].has(w)).length / words.length;
  return share(to) >= 0.12 && Object.keys(COMMON).every((l) => l === to || share(l) < share(to));
}

// Lays a translated version over the song by time, allowing for a version that runs a little early or late.
// Returns a translation (or null) per line, or null when it doesn't fit.
function layOver(lines, version, to) {
  const right = LANG_SCRIPT[to] || ((t) => !NATIVE.test(t));
  const theirs = version.filter((l) => /\p{L}/u.test(l.text) && right(l.text));
  const sung = lines.filter((l) => /\p{L}/u.test(l.text));
  if (sung.length < 5 || theirs.length < 5) return null;
  let best = null;
  for (let step = 0; step <= 60; step++) {
    const shift = (step % 2 ? 1 : -1) * Math.ceil(step / 2) * 0.1; // no shift first, then up to 3 s either way
    const used = new Map(); // their line -> the song's line
    const out = lines.map((l, at) => {
      if (!/\p{L}/u.test(l.text)) return null;
      let k = -1, gap = 0.5;
      theirs.forEach((v, i) => { const d = Math.abs(v.time + shift - l.time); if (d < gap && !used.has(i)) { gap = d; k = i; } });
      if (k < 0) return null;
      used.set(k, at);
      return theirs[k].text;
    });
    if (!best || used.size > best.n) best = { n: used.size, out, used, shift };
  }
  if (best.n / sung.length < 0.75 || best.n / theirs.length < 0.6) return null; // another song, or cut up differently
  const got = best.out.filter(Boolean);
  const same = lines.filter((l, i) => best.out[i] && norm(best.out[i]) === norm(l.text)).length;
  if (same / got.length >= 0.5 || !inLanguage(got, to)) return null;
  // a line they cut in two: the second half goes with the first, unless the song has a line of its own there
  let at = -1;
  theirs.forEach((v, i) => {
    if (best.used.has(i)) { at = best.used.get(i); return; }
    const next = at < 0 ? null : lines.find((l, j) => j > at && l.time > lines[at].time);
    if (at >= 0 && (next ? v.time + best.shift < next.time - 0.5 : v.time + best.shift < lines[at].time + 10)) best.out[at] += ` ${v.text}`;
  });
  return { lines: best.out, fit: best.n / sung.length };
}

// Returns { lines: [translation or null per line], source }, or null when nobody has one.
// Throws when nothing turned up but a request failed: worth looking again another time.
async function findTranslation(song, lines, to) {
  // nothing to translate (a song that's half Korean, half English still has something)
  if (inLanguage(lines.map((l) => l.text), to) && (LANG_SCRIPT[to] || nativeShare(lines) < 0.2)) return null;
  const duration = Math.round(song.duration || 0);
  const gs = guesses(song).slice(0, 3);
  const artist = cleanArtist(song.artist);
  const before = failed;
  const near = (c) => !duration || !c.duration || Math.abs(c.duration - duration) <= 4;
  const best = (found) => found.filter(Boolean).sort((a, b) => b.fit - a.fit)[0] || null;

  const fromNetease = async () => {
    const seen = new Set();
    const cands = (await Promise.all(gs.map((g) => neteaseSearch(g, true)))).flat()
      .filter((c) => near(c) && !seen.has(c.id) && seen.add(c.id)).slice(0, 6);
    const found = await Promise.all(cands.map(async (c) => {
      const d = await getJson(`https://music.163.com/api/song/lyric?id=${c.id}&lv=1&tv=1`, NETEASE_HEADERS);
      const texts = [d && d.tlyric && d.tlyric.lyric, d && d.lrc && d.lrc.lyric].filter(Boolean);
      return best(texts.map((t) => layOver(lines, parseLrc(t), to)));
    }));
    const hit = best(found);
    return hit && { ...hit, source: 'NetEase' };
  };
  const fromLrclib = async () => {
    const cands = (await Promise.all([
      ...gs.map((g) => lrclibSearch(g)),
      ...gs.map((g) => lrclibQuery(`${g.title} ${LANG_NAME[to] || ''}`)),
      ...(artist ? [lrclibQuery(artist)] : []),
    ])).flat().filter(near);
    const hit = best([...new Set(cands.map((c) => c.lyrics()))].map((t) => layOver(lines, parseLrc(t), to)));
    return hit && { ...hit, source: 'LRCLIB' };
  };
  const hit = best(await Promise.all([fromNetease(), fromLrclib()]));
  if (!hit && failed > before) throw new Error('a search failed');
  return hit;
}

// ---------- searching by hand (the record in the tray panel) ----------
// Lyrics picked from a search are remembered per song, and win over everything else.

let picks = {}; // "title|artist" -> "lrclib:123" or "netease:456"
const setPicks = (p) => { picks = p || {}; };
const pickFor = (song) => picks[`${song.title}|${song.artist}`] || null;

function scriptOf(text) {
  if (!text) return null;
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return 'Japanese';
  if (/\p{Script=Hangul}/u.test(text)) return 'Korean';
  if (/\p{Script=Han}/u.test(text)) return 'Chinese';
  if (/\p{Script=Cyrillic}/u.test(text)) return 'Cyrillic';
  return romanisedKind(parseLrc(text)) ? 'Romanised' : 'Latin';
}

// Searching by a line you remember. NetEase looks inside the lyrics (LRCLIB only knows titles and artists);
// the song's own lyrics then have to really have the line, give or take a misheard word.
const SHORT = { re: ' are', m: ' am', ll: ' will', ve: ' have' }; // "you are" finds "you're", and so does "youre"
const tokens = (t) => (t || '').normalize('NFKC').toLowerCase()
  .replace(/(?<=\p{L})['’](re|m|ll|ve)\b/gu, (_, x) => SHORT[x]).replace(/\b(you|they)re\b/g, '$1 are').replace(/\bim\b/g, 'i am').replace(/\b(i|you|they)ve\b/g, '$1 have').replace(/['’]/g, '')
  .match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{L}\p{M}\p{N}]+/gu) || [];
const pairs = (ts) => ts.slice(1).map((t, i) => `${ts[i]} ${t}`);
const LINE_MATCH = 0.6; // share of the typed word pairs a line (or up to three in a row) must have
function lineWith(lines, want) {
  const sung = lines.filter((l) => l.text);
  let best = null;
  for (let i = 0; i < sung.length; i++) {
    for (let n = 1; n <= 3 && i + n <= sung.length; n++) {
      const text = sung.slice(i, i + n).map((l) => l.text).join(' ');
      const has = new Set(pairs(tokens(text)));
      const score = want.filter((p) => has.has(p)).length / want.length;
      if (score > (best ? best.score : 0) || (best && score === best.score && text.length < best.text.length)) best = { score, text };
    }
  }
  return best && best.score >= LINE_MATCH ? best : null;
}
async function searchByLine(q) {
  const ts = tokens(q);
  if (ts.length < (CJK.test(q) ? 4 : 3)) return []; // a word or two is in every other song
  // NetEase wants it spelled as in the lyrics: "you are" also goes out as "you're"
  const short = q.replace(/\b(you|we|they) are\b/gi, "$1're").replace(/\bi am\b/gi, "I'm").replace(/\b(i|you|we|they) have\b/gi, "$1've").replace(/\b(i|you|we|they|he|she|it) will\b/gi, "$1'll");
  const found = await Promise.all([...new Set([q, short])].map((s) => getJson(`https://music.163.com/api/search/get?${new URLSearchParams({ s, type: '1006', limit: '20' })}`, NETEASE_HEADERS)));
  const lists = found.map((d) => (d && d.result && d.result.songs) || []);
  const all = lists[0].flatMap((s, i) => [s, lists[1] && lists[1][i]]).concat(lists[1] ? lists[1].slice(lists[0].length) : []).filter(Boolean); // taking turns
  const seen = new Set();
  const songs = all.filter((s) => { const k = songKey(s.name, s.artists.map((a) => a.name).join(', ')); return !seen.has(k) && seen.add(k); }).slice(0, 10);
  const want = pairs(ts);
  const hits = await Promise.all(songs.map(async (s) => {
    const found = await lyricsById(`netease:${s.id}`).catch(() => null);
    const line = found && lineWith(found.lines, want);
    return line && { id: `netease:${s.id}`, title: s.name, artist: s.artists.map((a) => a.name).join(', '), duration: Math.round(s.duration / 1000), script: null, from: 'NetEase', line: line.text, score: line.score };
  }));
  return hits.filter(Boolean).sort((a, b) => Math.round(b.score * 5) - Math.round(a.score * 5)); // else NetEase's own order
}
const songKey = (title, artist) => `${norm(title)}|${norm(artist)}`;

// LRCLIB and NetEase together, the ones closest to the song's length first
// sure: looking for a song to play, not for a version of its lyrics. Each song once, and only with lyrics:
// NetEase lists songs whether or not it has their lyrics, so look, and keep only the ones that do
// byLine: the words may also be a line from the song
async function searchLyrics(query, duration = 0, sure = false, byLine = false) {
  const q = (query || '').trim();
  if (!q) return [];
  const [heard, lr, ne] = await Promise.all([
    byLine ? searchByLine(q) : [],
    getJson(`https://lrclib.net/api/search?${new URLSearchParams({ q })}`),
    getJson(`https://music.163.com/api/search/get?${new URLSearchParams({ s: q, type: '1', limit: '10' })}`, NETEASE_HEADERS),
  ]);
  const items = [
    ...(lr || []).filter((r) => r.syncedLyrics).map((r) => ({
      id: `lrclib:${r.id}`, title: r.trackName, artist: r.artistName, duration: Math.round(r.duration || 0), script: scriptOf(r.syncedLyrics), from: 'LRCLIB',
    })),
    ...(((ne && ne.result && ne.result.songs) || []).map((s) => ({
      id: `netease:${s.id}`, title: s.name, artist: s.artists.map((a) => a.name).join(', '), duration: Math.round(s.duration / 1000), script: null, from: 'NetEase',
    }))),
  ];
  // the same lyrics are often uploaded many times: keep one per title, artist and length
  const seen = new Set();
  const unique = items.filter((i) => { const k = `${norm(i.title)}|${norm(i.artist)}${sure ? '' : `|${i.duration}|${i.script}`}`; return !seen.has(k) && seen.add(k); });
  // the ones whose title and artist match the search first, then the ones closest to the song's length
  const wordsOf = (t) => (t || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const words = wordsOf(query);
  const match = (i) => { const t = new Set(wordsOf(`${i.title} ${i.artist}`)); return Math.round(4 * words.filter((w) => t.has(w)).length / (words.length || 1)); };
  unique.sort((a, b) => match(b) - match(a) || (duration ? Math.abs(a.duration - duration) - Math.abs(b.duration - duration) : 0));
  const top = unique.slice(0, 30);
  if (!sure) return blend(heard, top, match, q);
  const has = await Promise.all(top.map((i) => i.from !== 'NetEase' || lyricsById(i.id).then(Boolean, () => false)));
  return blend(heard, top.filter((_, n) => has[n]), match, q);
}
// Songs with the typed line come first. Three or four words could just as well be a title, so there the
// songs called exactly that take turns with them.
function blend(heard, titled, match, q) {
  if (!heard.length) return titled;
  const known = new Set(heard.map((h) => songKey(h.title, h.artist)));
  const rest = titled.filter((i) => !known.has(songKey(i.title, i.artist)));
  // "blinding lights the weeknd": a title and its artist, not a line
  const typed = tokens(q), has = (words, t) => tokens(t).length > 0 && tokens(t).every((w) => words.includes(w));
  if (titled.some((i) => match(i) === 4 && has(typed, i.title) && has(typed, i.artist))) return titled;
  const exact = typed.length < 5 ? rest.filter((i) => match(i) === 4) : [];
  const out = [];
  for (let i = 0; i < Math.max(heard.length, exact.length); i++) out.push(...[exact[i], heard[i]].filter(Boolean));
  return [...out, ...rest.filter((i) => !exact.includes(i))].slice(0, 30);
}

async function lyricsById(id) {
  const [where, num] = String(id).split(':');
  if (!/^\d+$/.test(num || '')) return null;
  let text = null;
  if (where === 'lrclib') {
    const r = await getJson(`https://lrclib.net/api/get/${num}`);
    text = r && r.syncedLyrics;
  } else if (where === 'netease') {
    const d = await getJson(`https://music.163.com/api/song/lyric?id=${num}&lv=1`, NETEASE_HEADERS);
    text = d && d.lrc && d.lrc.lyric;
  }
  const lines = text && /\[\d+:\d+/.test(text) ? parseLrc(text) : null;
  return lines && lines.some((l) => l.text) ? { lines, source: `${where === 'lrclib' ? 'LRCLIB' : 'NetEase'}, picked by you` } : null;
}

const forget = (song) => cache.delete(`${song.title}|${song.artist}`);

async function findLyrics(song) {
  const key = `${song.title}|${song.artist}`;
  if (cache.has(key)) return cache.get(key);
  const picked = pickFor(song) && (await lyricsById(pickFor(song)));
  if (picked) { cache.set(key, picked); return picked; }
  const local = findLocal(song);
  const usable = (ls) => ls && ls.some((l) => l.text);
  let result = usable(local) ? { lines: local, source: 'local' } : await findOnline(song);
  // lyrics in romaji, pinyin...: show them in their own script ("Romanised" in the panel shows these again)
  const kind = result && romanisedKind(result.lines);
  if (kind) {
    const native = await findNative(song, result.lines).catch((e) => (console.error('native lyrics', e), null));
    if (native) result = { lines: native, source: `${result.source}, in its own script`, roman: result.lines };
    else if (kind === 'ja') result = { lines: romajiToKana(result.lines), source: `${result.source}, romaji in kana`, roman: result.lines };
  }
  if (result) cache.set(key, result); // don't cache misses: could have been a network hiccup
  return result;
}

// For the end card: split a raw title into the song name and where it's from / who's on it.
// "I Really Want to Stay at Your House / Cyberpunk Edgerunners | Cover"
//   -> { main: "I Really Want to Stay at Your House", sub: "Cyberpunk Edgerunners" }
// "Ghost Train w/ Hatsune Miku" -> { main: "Ghost Train", sub: "w/ Hatsune Miku" }
function splitTitle(raw) {
  let t = (raw || '').normalize('NFC')
    .replace(JUNK, '')
    .replace(/【[^】]*】/g, ' ')
    .replace(/\s*[|｜].*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  const subs = [];
  // credits in brackets: (feat. X), (w/ X), (from X)
  t = t.replace(/\s*[\(\[]\s*((?:feat\.?|ft\.?|w\/|with|from)\s*[^\)\]]+)[\)\]]/gi, (_, c) => (subs.push(c.trim()), ' ')).trim();
  // trailing credits: "Song feat. X", "Song w/ X"
  t = t.replace(/\s+((?:feat\.?|ft\.?|w\/)\s*.+)$/i, (_, c) => (subs.push(c.trim()), '')).trim();
  // "Song / Origin", spaceless "Artist-Song/Singer" for CJK titles
  const cjk = CJK.test(t);
  const slash = cjk ? /\s*[\/／]\s*/ : /\s+[\/／]\s+/;
  let parts = t.split(slash).map((p) => p.trim()).filter(Boolean);
  let main = parts.shift() || t;
  subs.unshift(...parts);
  // "Artist - Song": the song is after the dash
  const dash = main.match(cjk ? /^(.+?)\s*[-–—]\s*(.+)$/ : /^(.+?)\s+[-–—]\s+(.+)$/);
  if (dash) { main = dash[2].trim(); subs.unshift(dash[1].trim()); }
  return { main, sub: subs.join('  ·  ') };
}

module.exports = { setLocalDir, findLyrics, searchLyrics, lyricsById, setPicks, pickFor, forget, findNative, findTranslation, inLanguage, layOver, NATIVE_MATCH, guesses, clean, parseLrc, splitTitle };
