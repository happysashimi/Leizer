// Translates a song's lyrics, line by line. A translation somebody already made comes first; Google Translate's
// free web endpoint (no key) does the lines that are left, or the whole song when there isn't one.
// Results are kept per song and language in translations.json, so each song is only translated once.
const fs = require('fs');

const LANGS = [
  ['en', 'English'], ['ja', '日本語'], ['zh-CN', '中文'], ['ko', '한국어'], ['es', 'Español'], ['fr', 'Français'],
  ['de', 'Deutsch'], ['pt', 'Português'], ['it', 'Italiano'], ['ru', 'Русский'], ['id', 'Bahasa Indonesia'],
  ['th', 'ไทย'], ['vi', 'Tiếng Việt'], ['tl', 'Filipino'], ['ar', 'العربية'], ['hi', 'हिन्दी'], ['tr', 'Türkçe'],
];

let file = null;
let cache = {};
function setCacheFile(f) {
  file = f;
  try { cache = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { cache = {}; }
}
function save() {
  if (!file) return;
  try { fs.writeFileSync(file, JSON.stringify(cache)); } catch {}
}

// one request: the lines joined by newlines come back joined by newlines
async function request(text, to) {
  const url = `https://translate.googleapis.com/translate_a/single?${new URLSearchParams({ client: 'gtx', sl: 'auto', tl: to, dt: 't' })}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: new URLSearchParams({ q: text }),
  });
  if (!res.ok) throw new Error(`translate ${res.status}`);
  const data = await res.json();
  return { text: (data[0] || []).map((seg) => seg[0] || '').join(''), from: data[2] || null };
}

// texts: the song's lines. Returns { lines: [translation or null per line], from } or null.
// null also when the song is already in that language (nothing to show).
// find: looks for a ready-made translation, gives { lines, source } or null.
const FIND_TIME = 8000; // longer than this and Google does it; the next play looks again
async function translateSong(key, texts, to, find = null) {
  const id = `${key}|${to}`;
  const old = cache[id];
  // songs Google translated before Leizer looked for ready-made ones get looked up once
  if (old && (!find || old.via || !old.lines)) return old;
  let made = null, via = 'Google';
  if (find) {
    let timer;
    const late = new Promise((r) => { timer = setTimeout(() => r('late'), FIND_TIME); });
    made = await Promise.race([find().catch((e) => (console.error('finding a translation failed', e.message), 'late')), late]);
    clearTimeout(timer);
    if (made === 'late') { made = null; via = undefined; }
  }
  if (!made && old) { old.via = via; save(); return old; }
  const out = texts.map((_, i) => (made && made.lines[i]) || null);
  const want = texts.map((t, i) => ({ t: (t || '').trim(), i })).filter((x) => x.t && /\p{L}/u.test(x.t) && !out[x.i]);
  if (made) {
    // the few lines it doesn't have; without Google it's still worth showing
    const rest = want.length ? await google(want, to).catch(() => null) : null;
    if (rest) for (const [i, t] of rest.lines) out[i] = t;
    const result = { lines: out, from: null, via: made.source };
    if (rest || !want.length) { cache[id] = result; save(); }
    return result;
  }
  if (!want.length) return null;
  const { lines, from } = await google(want, to);
  for (const [i, t] of lines) out[i] = t;
  const base = (l) => String(l || '').split('-')[0].toLowerCase();
  const result = base(from) === base(to) ? { lines: null, from, via } : { lines: out, from, via };
  cache[id] = result;
  save();
  return result;
}

// want: [{ t: text, i: line number }]. Returns { lines: [[line number, translation]], from }.
async function google(want, to) {
  const out = [];
  let from = null;
  // in chunks, so no request is too long
  for (let a = 0; a < want.length;) {
    let b = a, len = 0;
    while (b < want.length && (b === a || len + want[b].t.length < 3000)) len += want[b++].t.length + 1;
    const part = want.slice(a, b);
    const r = await request(part.map((x) => x.t.replace(/\n/g, ' ')).join('\n'), to);
    from = from || r.from;
    const got = r.text.split('\n');
    if (got.length === part.length) part.forEach((x, k) => { out.push([x.i, got[k].trim()]); });
    else for (const x of part) out.push([x.i, (await request(x.t, to)).text.trim()]); // lines merged: one by one
    a = b;
  }
  return { lines: out, from };
}

// your own fix for a line's translation
function correct(key, to, index, text) {
  const id = `${key}|${to}`;
  if (!cache[id] || !cache[id].lines) return;
  cache[id].lines[index] = text;
  save();
}

module.exports = { LANGS, setCacheFile, translateSong, correct };
