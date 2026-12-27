// Romanised lyrics: Japanese -> romaji, Chinese -> pinyin, Korean -> Revised Romanisation, Cyrillic -> Latin.
// The language is decided once per song (a Japanese song can have lines that are all kanji),
// then every line, the title and the subtitle are converted. Timings never change.
const path = require('path');

const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const HAN = /\p{Script=Han}/u;
const HANGUL = /\p{Script=Hangul}/u;
const CYRILLIC = /\p{Script=Cyrillic}/u;

// which script a song is written in, from all its lines and the title
function languageOf(texts) {
  const all = texts.join('\n');
  if (KANA.test(all)) return 'ja';
  if (HANGUL.test(all)) return 'ko';
  if (HAN.test(all)) return 'zh';
  if (CYRILLIC.test(all)) return 'ru';
  return null;
}

// full-width punctuation -> plain, so the overlay still splits lines at commas and stops
function tidyPunctuation(s) {
  return s
    .replace(/[、，]/g, ', ').replace(/。/g, '. ').replace(/！/g, '! ').replace(/？/g, '? ')
    .replace(/[：]/g, ': ').replace(/[；]/g, '; ')
    .replace(/[「『“]\s*/g, ' “').replace(/\s*[」』”]/g, '” ')
    .replace(/[（]/g, ' (').replace(/[）]/g, ') ')
    .replace(/[～〜]/g, '~').replace(/・/g, ' ').replace(/\u3000/g, ' ')
    .replace(/\s+([,.!?:;)])/g, '$1').replace(/\(\s+/g, '(')
    .replace(/“\s+/g, '“').replace(/\s+”/g, '”').replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ').trim();
}
const capitalise = (s) => s.replace(/^(\W*)(\p{Ll})/u, (_, a, b) => a + b.toUpperCase());

// ---------- Japanese ----------

const ROMAJI = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o',
  か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko', が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so', ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to', だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
  は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho', ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
  や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro',
  わ: 'wa', ゐ: 'i', ゑ: 'e', を: 'o', ん: 'n', ゔ: 'vu',
  ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o', ゃ: 'ya', ゅ: 'yu', ょ: 'yo', ゎ: 'wa',
};
// two-kana sounds: きゃ kya, しゃ sha, ちゃ cha, ふぁ fa, てぃ ti ...
const DIGRAPH = {};
for (const [k, base] of Object.entries({ き: 'ky', ぎ: 'gy', に: 'ny', ひ: 'hy', び: 'by', ぴ: 'py', み: 'my', り: 'ry', し: 'sh', じ: 'j', ち: 'ch', ぢ: 'j' })) {
  DIGRAPH[k + 'ゃ'] = base + 'a'; DIGRAPH[k + 'ゅ'] = base + 'u'; DIGRAPH[k + 'ょ'] = base + 'o';
  if (base.length > 1 && !base.endsWith('y')) DIGRAPH[k + 'ぇ'] = base + 'e'; // しぇ she, ちぇ che
}
DIGRAPH['じぇ'] = 'je';
Object.assign(DIGRAPH, {
  ふぁ: 'fa', ふぃ: 'fi', ふぇ: 'fe', ふぉ: 'fo', てぃ: 'ti', でぃ: 'di', とぅ: 'tu', どぅ: 'du',
  うぃ: 'wi', うぇ: 'we', うぉ: 'wo', ゔぁ: 'va', ゔぃ: 'vi', ゔぇ: 've', ゔぉ: 'vo', つぁ: 'tsa', つぇ: 'tse', つぉ: 'tso',
});

const toHiragana = (s) => s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

function kanaToRomaji(kana) {
  const s = toHiragana(kana);
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i], two = s.slice(i, i + 2);
    if (c === 'っ') { // doubles the next consonant: きって kitte, まっちゃ matcha
      const next = DIGRAPH[s.slice(i + 1, i + 3)] || ROMAJI[s[i + 1]] || '';
      out += next.startsWith('ch') ? 't' : (next[0] && !'aeiou'.includes(next[0]) ? next[0] : '');
      continue;
    }
    if (c === 'ー') { const v = out.match(/[aeiou](?=[^aeiou]*$)/); out += v ? v[0] : ''; continue; }
    if (DIGRAPH[two]) { out += DIGRAPH[two]; i++; continue; }
    out += ROMAJI[c] !== undefined ? ROMAJI[c] : c;
  }
  return out;
}

let tokenizerPromise = null;
function tokenizer() {
  if (!tokenizerPromise) {
    const kuromoji = require('kuromoji');
    const dicPath = path.join(path.dirname(require.resolve('kuromoji/package.json')), 'dict');
    tokenizerPromise = new Promise((resolve, reject) =>
      kuromoji.builder({ dicPath }).build((err, t) => (err ? reject(err) : resolve(t))));
    tokenizerPromise.catch(() => { tokenizerPromise = null; }); // try again next time
  }
  return tokenizerPromise;
}

// endings that belong to the word before them: 駆け + ます -> kakemasu, 見 + て -> mite
function attaches(t) {
  return t.pos === '助動詞' || t.pos_detail_1 === '接尾'
    || (t.pos === '助詞' && t.pos_detail_1 === '接続助詞' && /^(て|で|ば|ちゃ|じゃ)$/.test(t.surface_form))
    || (t.pos === '動詞' && t.pos_detail_1 === '非自立');
}

// words the dictionary reads wrong in songs
const SPECIAL = [[/一人/g, 'ひとり'], [/二人/g, 'ふたり'], [/愛し(?=[てたまい])/g, 'あいし'], [/今日/g, 'きょう'], [/明日/g, 'あした'], [/大人/g, 'おとな']];

function japaneseLine(tk, text) {
  for (const [re, kana] of SPECIAL) text = text.replace(re, kana);
  // each word is a run of kana (read together, so っ doubles across the parts: だっ+た -> datta) or other text
  const words = [];
  const add = (piece, glue) => {
    const last = words[words.length - 1];
    if (glue && last && !last.space && last.kana === piece.kana) last.text += piece.text;
    else words.push(piece);
  };
  let prev = null;
  for (const t of tk.tokenize(text)) {
    const s = t.surface_form;
    if (/^\s+$/.test(s)) { words.push({ space: true }); prev = null; continue; }
    // endings stick to the word before, but not to a particle: だけ + だった -> dake datta
    const glue = (attaches(t) && !(prev && prev.pos === '助詞')) || t.pos === '記号' || /^[^\p{L}\p{N}]/u.test(s);
    prev = t;
    if (t.pos === '助詞' && s === 'は') add({ kana: true, text: 'わ' }, false);
    else if (t.pos === '助詞' && s === 'へ') add({ kana: true, text: 'え' }, false);
    else if (KANA.test(s) || HAN.test(s)) {
      const reading = t.reading && t.reading !== '*' ? t.reading : (!HAN.test(s) ? s : null);
      if (reading) add({ kana: true, text: reading }, glue);
      else add({ kana: false, text: s }, glue); // a word the dictionary doesn't know stays as written
    } else add({ kana: false, text: s }, glue);
  }
  return words.filter((w) => !w.space).map((w) => (w.kana ? kanaToRomaji(w.text) : w.text)).join(' ').replace(/\s+/g, ' ');
}

// ---------- Chinese ----------

function chineseLine(text) {
  const { pinyin } = require('pinyin-pro');
  return pinyin(text, { type: 'array', toneType: 'symbol', nonZh: 'consecutive' }).join(' ');
}

// ---------- Korean ----------

const KO_INITIAL = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
const KO_VOWEL = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
// each final as [what's said before a consonant or at the end, what moves on to a following vowel]
const KO_FINAL = [
  ['', ''], ['k', 'g'], ['k', 'kk'], ['k', 'ks'], ['n', 'n'], ['n', 'nj'], ['n', 'n'], ['t', 'd'], ['l', 'r'],
  ['k', 'lg'], ['m', 'lm'], ['l', 'lb'], ['l', 'ls'], ['l', 'lt'], ['p', 'lp'], ['l', 'r'], ['m', 'm'], ['p', 'b'],
  ['p', 'ps'], ['t', 's'], ['t', 'ss'], ['ng', 'ng'], ['t', 'j'], ['t', 'ch'], ['k', 'k'], ['t', 't'], ['p', 'p'], ['t', ''],
];
function koreanLine(text) {
  const chars = [...text];
  const syl = chars.map((c) => {
    const n = c.charCodeAt(0) - 0xac00;
    return n >= 0 && n < 11172 ? { i: Math.floor(n / 588), v: Math.floor((n % 588) / 28), f: n % 28 } : null;
  });
  let out = '';
  for (let k = 0; k < chars.length; k++) {
    const s = syl[k];
    if (!s) { out += chars[k]; continue; }
    const next = syl[k + 1];
    let ini = KO_INITIAL[s.i];
    if (s.i === 11) ini = ''; // ㅇ at the start is silent
    if (k > 0 && syl[k - 1] && syl[k - 1].moved !== undefined) ini = syl[k - 1].moved + ini;
    const prev = k > 0 ? syl[k - 1] : null;
    if (prev && prev.said === 'l' && (s.i === 5 || s.i === 2)) ini = 'l'; // ㄹ+ㄹ, ㄹ+ㄴ -> ll
    if (prev && prev.said === 'n' && s.i === 5) { ini = 'l'; out = out.replace(/n$/, 'l'); } // 설날 seollal, 신라 silla
    let fin;
    if (s.f && next && next.i === 11) { // the final carries over to a following vowel: 사랑이 sarang-i, 먹어 meogeo
      const [, carry] = KO_FINAL[s.f];
      if (s.f === 21) fin = 'ng';
      else if (carry.length > 1 && !['kk', 'ss', 'ch', 'ng'].includes(carry)) { fin = carry[0]; s.moved = carry.slice(1); }
      else { fin = ''; s.moved = carry; }
    } else fin = KO_FINAL[s.f][0];
    // before ㄴ or ㅁ, k/t/p turn nasal: 합니다 hamnida, 감사합니다, 국물 gungmul
    if (next && (next.i === 2 || next.i === 6)) fin = { k: 'ng', t: 'n', p: 'm' }[fin] || fin;
    s.said = fin;
    out += ini + KO_VOWEL[s.v] + fin;
  }
  return out;
}

// ---------- Cyrillic ----------

const CYR = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'yi', є: 'ye', ґ: 'g', ў: 'u', ђ: 'dj', ј: 'j',
  љ: 'lj', њ: 'nj', ћ: 'c', џ: 'dz',
};
function cyrillicLine(text) {
  return [...text].map((c) => {
    const lo = c.toLowerCase(), r = CYR[lo];
    if (r === undefined) return c;
    return c !== lo && r ? r[0].toUpperCase() + r.slice(1) : r;
  }).join('');
}

// ---------- the other way: lyrics that were typed in Latin letters ----------
// Some songs only have lyrics written out in romaji, pinyin or romanised Korean. We spot those, so Leizer
// can look for the same song in its own script, or, for Japanese, write the romaji back out in kana.

const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); // ō -> o, ǎ -> a
const latinWords = (lines) => lines.flatMap((l) => plain(l.text || '').replace(/[’']/g, '').match(/[a-z]+/g) || []);

// a whole word made of the sounds each language allows
const JA_WORD = /^(?:(?:ky|gy|sh|ch|ny|hy|by|py|my|ry|ts|f|[kgsztdnhbpmrjwyv](?!(?<=[tsz])i|(?<=[tdh])u|(?<=w)[iue]|(?<=y)[ie]))?[aeiou]|n(?![aeiouy])|([kgsztdhbpmfjc])(?=\1)|t(?=ch))+$/; // Hepburn: shi, chi, tsu, fu, never si, ti, tu, hu
const ZH_WORD = /^(?:(?:zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?(?:iang|iong|uang|ang|eng|ing|ong|ian|iao|uai|uan|ai|ei|ao|ou|an|en|er|in|un|ia|ie|iu|ua|uo|ui|ue|a|o|e|i|u|v)[1-5]?)+$/;
const KO_WORD = /^(?:(?:kk|tt|pp|ss|jj|ch|[gkndtrlmbpsjh])?(?:yae|yeo|wae|ae|ya|eo|ye|wa|oe|yo|wo|we|wi|yu|eu|ui|a|e|o|u|i)(?:ng|[kntlmp](?![aeiouwy]))?)+$/;
// words that give English away (and that none of the three languages above would write)
const ENGLISH = new Set('the and my your it is that in of on for with all be we what this love dont cant im its just can know baby never like are was when but if they she will feel heart tonight want need wanna gonna am were been there their our yang dan tak aku kau kamu ini ada apa akan saja juga bila bisa sudah hanya lagi jangan cinta hati untuk dengan'.split(' ')); // and Indonesian / Malay, which looks a lot like romaji

// laughs and singalong sounds (hahaha, nanana, ohoh): they spell fine in romaji but aren't Japanese, so they
// never count as evidence and stay as written
const FILLER = /^(ha|he|hi|ho|fu|hu|na|ya|yo|wo|la|da|oh|ah|uh|oo|aa|mm)\1+$/;

// which language a line's words could all be written in: 'ja', 'zh', 'ko' or null (English, Spanish...).
// Short lines ("no no no", "oh") say nothing either way.
function lineKind(text) {
  const all = plain(text || '').replace(/[’']/g, '').match(/[a-z]+/g) || [];
  const words = all.filter((w) => !FILLER.test(w)); // the laughs make up the line's length, but aren't evidence
  if (all.length < 3 || new Set(words).size < 2) return null; // short, or "ha ha ha": one sound over and over
  if (words.some((w) => ENGLISH.has(w))) return null;
  const share = (re) => words.filter((w) => re.test(w)).length / words.length;
  const ja = share(JA_WORD), zh = share(ZH_WORD), ko = share(KO_WORD);
  if (ja === 1) return 'ja'; // checked first: Japanese is the commonest by far, and all three overlap
  if (zh === 1) return 'zh';
  if (ko === 1) return 'ko';
  return null;
}

// 'ja' | 'romanised' (some other language) | null (not romanised).
// Songs mix in English lines, so it's enough that a good part of the lines are romanised.
function romanisedKind(lines) {
  const sung = lines.filter((l) => l.text && l.text.trim());
  const native = sung.filter((l) => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}]/u.test(l.text));
  if (native.length > sung.length * 0.05) return null; // already in its own script
  const kinds = sung.map((l) => lineKind(l.text));
  const count = (k) => kinds.filter((x) => x === k).length;
  const any = kinds.filter(Boolean).length;
  const long = sung.filter((l) => (plain(l.text).match(/[a-z]+/g) || []).length >= 3).length; // lines that can count
  if (any < 5 || any < long * 0.3) return null;
  return count('ja') >= any * 0.7 ? 'ja' : 'romanised';
}

// romaji -> hiragana, word by word; words that aren't romaji (English bits) stay as they are
const KANA_OF = {};
for (const [k, r] of Object.entries(ROMAJI)) if (!/[ぁぃぅぇぉゃゅょゎゐゑ]/.test(k) && !KANA_OF[r]) KANA_OF[r] = k;
for (const [k, r] of Object.entries(DIGRAPH)) if (!KANA_OF[r]) KANA_OF[r] = k;
Object.assign(KANA_OF, { o: 'お', wo: 'を', si: 'し', ti: 'ち', tu: 'つ', hu: 'ふ', zi: 'じ', di: 'ぢ', du: 'づ', jya: 'じゃ', jyu: 'じゅ', jyo: 'じょ', ye: 'いぇ' });
const KANA_KEYS = Object.keys(KANA_OF).sort((a, b) => b.length - a.length);
const PARTICLE = { wa: 'は', wo: 'を', o: 'を', e: 'へ' };

function wordToKana(word) {
  const w = word.normalize('NFD').replace(/([aeiou])\u0304/g, (_, v) => v + ({ a: 'a', i: 'i', u: 'u', e: 'i', o: 'u' })[v]) // ō -> ou
    .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/n['’]/g, 'N'); // kon'ya: that n stands alone
  if (!JA_WORD.test(w.replace(/N/g, 'n'))) return null;
  let out = '';
  for (let i = 0; i < w.length;) {
    // ん: before a consonant or at the end, and mid-word before y (konya: こんや, which lyrics mean far more than こにゃ)
    if (w[i] === 'N' || (w[i] === 'n' && (!/[aeiouy]/.test(w[i + 1] || '') || (w[i + 1] === 'y' && /[aeiou]/.test(w[i - 1] || ''))))) { out += 'ん'; i += 1; continue; }
    if (w[i] === w[i + 1] && !/[aeioun]/.test(w[i]) || (w[i] === 't' && w[i + 1] === 'c')) { out += 'っ'; i += 1; continue; }
    const k = KANA_KEYS.find((key) => w.startsWith(key, i));
    if (!k) return null;
    out += KANA_OF[k]; i += k.length;
  }
  return out;
}

function romajiLineToKana(text) {
  // keep the punctuation; Japanese words run together, English words keep their spaces
  const parts = text.split(/([A-Za-zÀ-ɏ\u0300-\u036f’']+)/);
  let out = '', lastJa = false;
  for (const p of parts) {
    if (!/[A-Za-z]/.test(p)) { out += lastJa ? p.replace(/^ +| +$/g, '').replace(/,\s*/g, '、') : p; if (p.trim()) lastJa = false; continue; }
    const kana = FILLER.test(p.toLowerCase()) ? null : PARTICLE[p.toLowerCase()] || wordToKana(p);
    if (kana) { out = out.replace(/ +$/, (sp) => (lastJa || !out ? '' : sp)); out += kana; lastJa = true; }
    else { if (lastJa) out += ' '; out += p; lastJa = false; }
  }
  return out.replace(/\s+/g, ' ').trim();
}
// only the romaji lines: English ones stay as they are
const romajiToKana = (lines) => lines.map((l) => (lineKind(l.text) === 'ja' ? { ...l, text: romajiLineToKana(l.text) } : l));

// how much two Latin texts sound alike, 0..1 (letter triples, ignoring spaces and long-vowel spellings)
function soundsAlike(a, b) {
  const grams = (t) => {
    const s = plain(t).replace(/[^a-z]/g, '').replace(/ou/g, 'o').replace(/uu/g, 'u').replace(/oo/g, 'o').replace(/ii/g, 'i');
    const m = new Map();
    for (let i = 0; i + 3 <= s.length; i++) m.set(s.slice(i, i + 3), (m.get(s.slice(i, i + 3)) || 0) + 1);
    return m;
  };
  const A = grams(a), B = grams(b);
  let both = 0, total = 0;
  for (const [g, n] of A) { both += Math.min(n, B.get(g) || 0); total += n; }
  for (const n of B.values()) total += n;
  return total ? (2 * both) / total : 0;
}

// ---------- the song ----------

async function converter(lang) {
  if (lang === 'ja') { const tk = await tokenizer(); return (t) => japaneseLine(tk, t); }
  if (lang === 'zh') return chineseLine;
  if (lang === 'ko') return koreanLine;
  if (lang === 'ru') return cyrillicLine;
  return null;
}

// { lines, title, titleSub } -> the same, romanised; null when there's nothing to romanise
async function romanizeSong({ lines, title = '', titleSub = '' }) {
  const lang = languageOf([title, ...lines.map((l) => l.text)]);
  const conv = lang && (await converter(lang));
  if (!conv) return null;
  const one = (t) => {
    if (!t || !(KANA.test(t) || HAN.test(t) || HANGUL.test(t) || CYRILLIC.test(t))) return t;
    const r = tidyPunctuation(conv(t));
    return lang === 'ru' ? r : capitalise(r);
  };
  return { lang, lines: lines.map((l) => ({ ...l, text: one(l.text) })), title: one(title), titleSub: one(titleSub) };
}

module.exports = { romanizeSong, romanisedKind, lineKind, romajiToKana, romajiLineToKana, soundsAlike, languageOf, kanaToRomaji, koreanLine, cyrillicLine, chineseLine, tokenizer, japaneseLine };
