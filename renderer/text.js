// Pure text analysis for lyric lines (no DOM). Loaded by the overlay, and testable in Node.
(function (root) {
  const norm = (w) => (w || '').toLowerCase().replace(/[^\p{L}\p{N}'\-]/gu, '').replace(/^'+|'+$/g, '');

  // ---------- "♪" lines ----------
  function isNote(text) {
    return /^[\s♪♫♬♩🎵🎶.…*~\-–—]+$/u.test(text) && /[♪♫♬♩🎵🎶]/u.test(text);
  }

  // ---------- background vocals ----------
  // syllables like ah, ooh, ey, ya, la, na, woah, yeah, hey...
  const VOCABLE = /^(a+h*|o+h*|u+h*|e+h*|e+y+|ey+a*|y+a+h*|ye+a*h*|la+|na+|da+|du+|doo+|wo+a*h*|who+a+h*|hey+|he+|ho+|ha+|uh+|mm+|hm+|ba+|ay+|oo+)$/;

  function isVocableFragment(frag) {
    const syl = frag.toLowerCase().split(/[\s\-~]+/).map((w) => w.replace(/[^\p{L}]/gu, '')).filter(Boolean);
    return syl.length > 0 && syl.every((s) => VOCABLE.test(s));
  }

  const fragments = (text) => text.split(/\s*,\s*/).map((f) => f.trim()).filter(Boolean);
  const stripBrackets = (text) => text.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();

  // Whole-song scan: vocable phrases ("ah", "ey-ya") that come back 2+ times are background.
  function findBackgroundPhrases(lines) {
    const count = new Map();
    for (const l of lines) {
      for (const f of fragments(stripBrackets(l.text || ''))) {
        if (isVocableFragment(f)) {
          const k = f.toLowerCase().replace(/[^\p{L}\s\-]/gu, '').trim();
          count.set(k, (count.get(k) || 0) + 1);
        }
      }
    }
    return new Set([...count].filter(([, n]) => n >= 2).map(([k]) => k));
  }

  // "(ooh)" in brackets, plus background phrases from the scan, become backing boxes.
  // Each backing item remembers where it was sung: `at` = how many main words came before it,
  // so a chant before the line ("(Ah, ah) I'm here") stays before it.
  function splitBacking(text, bgSet) {
    const backing = []; // { text, at }
    let main = '';
    const wordsSoFar = () => (main.trim() ? main.trim().split(/\s+/).length : 0);
    let lastRun = null; // consecutive scanned phrases ("ah, ah") share one box
    const addMain = (s) => {
      if (!bgSet || !bgSet.size) { if (s.trim()) lastRun = null; main += s; return; }
      const toks = s.split(/(\s*,\s*)/); // fragments at even indexes, commas at odd
      for (let i = 0; i < toks.length; i += 2) {
        const f = toks[i].trim();
        const k = f.toLowerCase().replace(/[^\p{L}\s\-]/gu, '').trim();
        if (f && bgSet.has(k)) {
          const at = wordsSoFar();
          if (lastRun && lastRun.at === at) lastRun.text += ', ' + f;
          else backing.push((lastRun = { text: f, at }));
          continue; // its comma goes with it
        }
        if (f) lastRun = null;
        main += toks[i] + (toks[i + 1] || '');
      }
    };
    let last = 0;
    for (const m of text.matchAll(/\(([^)]*)\)/g)) {
      addMain(text.slice(last, m.index));
      if (m[1].trim()) backing.push({ text: m[1].trim(), at: wordsSoFar() });
      lastRun = null;
      main += ' ';
      last = m.index + m[0].length;
    }
    addMain(text.slice(last));
    main = main.replace(/\s+/g, ' ').replace(/(\s*,\s*)+/g, ', ').replace(/^[\s,]+|[\s,]+$/g, '').replace(/ ,/g, ',');
    return { main, backing };
  }

  // ---------- repeats ----------
  // Finds runs like "stay stay stay" or "tell me why tell me why". Scans left to right and,
  // at each spot, uses the SMALLEST unit that repeats, then jumps past the whole run,
  // so a phrase is never re-matched shifted by a word ("me why tell" == "me why tell").
  // Returns cuts (word index where a repeat starts) and where the first repeated unit began.
  function findRepeats(words) {
    const n = words.map(norm);
    const same = (a, b, k) => { for (let j = 0; j < k; j++) if (!n[a + j] || n[a + j] !== n[b + j]) return false; return true; };
    const cuts = new Set();
    const runs = []; // { start, unit, cuts: [] } so the line check can re-line them up later
    let firstStart = -1;
    let i = 0;
    while (i < words.length) {
      let unit = 0;
      for (let k = 1; k <= 3 && !unit; k++) if (i + 2 * k <= words.length && same(i, i + k, k)) unit = k;
      if (!unit) { i++; continue; }
      if (firstStart < 0) firstStart = i;
      const run = { start: i, unit, cuts: [] };
      runs.push(run);
      let j = i + unit;
      while (j + unit <= words.length && same(i, j, unit)) { cuts.add(j); run.cuts.push(j); j += unit; }
      // an unfinished repeat right after the run ("…tell me why, tell me…") is its own step too
      let p = 0;
      while (p < unit - 1 && j + p < words.length && n[j + p] && n[j + p] === n[i + p]) p++;
      if (p > 0) { cuts.add(j); run.cuts.push(j); j += p; }
      i = j;
    }
    return { cuts, firstStart, runs, same };
  }

  // words -> ranges [start, end). "Stay, stay, stay with me" -> [0,1] [1,2] [2,5]
  function splitRepeats(words) {
    const { cuts } = findRepeats(words);
    const ranges = [];
    let start = 0;
    for (let i = 1; i < words.length; i++) if (cuts.has(i)) { ranges.push([start, i]); start = i; }
    if (words.length) ranges.push([start, words.length]);
    return ranges;
  }

  // ---------- title highlight ----------
  function stem(w) {
    w = norm(w).replace(/'s$/, '').replace(/'/g, '');
    for (const suf of ['ing', 'ed', 'es', 's']) {
      if (w.endsWith(suf) && w.length - suf.length >= 3) return w.slice(0, -suf.length);
    }
    return w;
  }
  function wordMatch(a, b) {
    const sa = stem(a), sb = stem(b);
    if (!sa || !sb) return false;
    return sa === sb || (Math.min(sa.length, sb.length) >= 4 && (sa.startsWith(sb) || sb.startsWith(sa)));
  }

  // "Blinding Lights / Something" -> ["blinding", "lights"]
  function titleWords(title) {
    const t = (title || '').split(/\s+[\/|\-–—]\s+|\s*[\(\[]/)[0];
    return t.split(/\s+/).map(norm).filter(Boolean);
  }

  // indexes of words in the line that "say the title", allowing up to 2 filler words in between
  // e.g. title "Blinding Lights" in "I'm blinded by the lights" -> blinded, by, the, lights
  function highlightWords(words, tWords) {
    const hit = new Set();
    if (!tWords.length) return hit;
    for (let i = 0; i < words.length; i++) {
      if (hit.has(i) || !wordMatch(words[i], tWords[0])) continue;
      let pos = i, ok = true;
      for (let k = 1; k < tWords.length && ok; k++) {
        ok = false;
        for (let j = pos + 1; j <= Math.min(words.length - 1, pos + 3); j++) {
          if (wordMatch(words[j], tWords[k])) { pos = j; ok = true; break; }
        }
      }
      if (ok) for (let j = i; j <= pos; j++) hit.add(j);
    }
    return hit;
  }

  // character positions in `main` to highlight (works for spaced and CJK text)
  const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
  function highlightChars(main, title) {
    const chars = new Set();
    const words = main.split(' ');
    const hit = highlightWords(words, titleWords(title));
    let at = 0;
    words.forEach((w, i) => {
      if (hit.has(i)) {
        for (let c = 0; c < w.length; c++) chars.add(at + c);
        if (hit.has(i + 1)) chars.add(at + w.length); // the space between two hit words
      }
      at += w.length + 1;
    });
    const core = (title || '').split(/\s+[\/|\-–—]\s+|\s*[\(\[]/)[0].replace(/\s+/g, '');
    if (core && CJK.test(core)) {
      for (let i = main.indexOf(core); i >= 0; i = main.indexOf(core, i + 1)) {
        for (let c = 0; c < core.length; c++) chars.add(i + c);
      }
    }
    return chars;
  }

  // ---------- the whole line -> boxes ----------
  const NOTE = /[♪♫♬♩🎵🎶]/u;
  const PAUSE_END = /[,;、，]$/;          // split here, and drop the mark
  const STOP_END = /[!?！？…。]$/;         // split here, keep the mark

  // "signed up ♪for♪" -> text "signed up for", with "for" marked as dragged out (slow)
  function stripNotes(text) {
    const chars = [...text];
    const out = []; // { ch, slow }
    let open = false;
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (NOTE.test(ch)) {
        while (i + 1 < chars.length && NOTE.test(chars[i + 1])) i++; // ♪♪♪ counts as one
        if (open) open = false;
        else if (chars.slice(i + 1).some((c) => NOTE.test(c))) open = true;
        else {
          // a lone trailing note: the word right before it is the dragged one
          for (let j = out.length - 1; j >= 0 && out[j].ch !== ' '; j--) out[j].slow = true;
        }
        continue;
      }
      out.push({ ch, slow: open });
    }
    // tidy spaces
    const tidy = [];
    for (const c of out) {
      if (c.ch === ' ' && (!tidy.length || tidy[tidy.length - 1].ch === ' ')) continue;
      tidy.push(c);
    }
    while (tidy.length && tidy[tidy.length - 1].ch === ' ') tidy.pop();
    return { text: tidy.map((c) => c.ch).join(''), slow: tidy.map((c) => c.slow) };
  }

  // "変わっていけるのは自分自身だけ" -> "変わっていけるのは" + "自分自身だけ"
  // Cuts where hiragana runs into a kanji/katakana word (roughly where a Japanese phrase starts),
  // as close to the middle as possible.
  const MAX_CJK = 12;
  const HIRA = /\p{Script=Hiragana}/u, WORDSTART = /[\p{Script=Han}\p{Script=Katakana}]/u;
  function chopCJK(seg) {
    const chars = [...seg.text];
    if (chars.filter((c) => CJK.test(c)).length <= MAX_CJK) return [seg];
    const mid = chars.length / 2;
    let best = -1;
    for (let i = 3; i < chars.length - 2; i++) {
      if (HIRA.test(chars[i - 1]) && WORDSTART.test(chars[i]) && (best < 0 || Math.abs(i - mid) < Math.abs(best - mid))) best = i;
    }
    if (best < 0) return [seg]; // no good place: leave it whole rather than cut a word
    const pick = (set, from, to) => new Set([...set].filter((c) => c >= from && c < to).map((c) => c - from));
    const left = { ...seg, text: chars.slice(0, best).join(''), hl: pick(seg.hl, 0, best), slow: pick(seg.slow, 0, best) };
    const right = { ...seg, text: chars.slice(best).join(''), join: 'line', hl: pick(seg.hl, best, chars.length), slow: pick(seg.slow, best, chars.length) };
    return [...chopCJK(left), ...chopCJK(right)];
  }

  // Plans one lyric line as boxes:
  //   [{ text, kind: 'main'|'bgv', join: 'start'|'line'|'stair'|'row', hl: Set, slow: Set }]
  // join = how the box sits relative to the previous one:
  //   line  - after a comma: a new line underneath
  //   stair - repeat at the start ("Stay, stay, stay with me"): steps across and up/down
  //   row   - repeat mid-sentence ("Lately I've been, I've been losing sleep"):
  //           same height, broken apart, still reads as one sentence
  //   frag  - after a comma, not CJK: like a row, pulled further apart, each piece a step lower
  // weighted length: a CJK character carries about as much as 2.5 Latin letters
  const weight = (t) => [...t].reduce((n, c) => n + (CJK.test(c) ? 2.5 : 1), 0);

  // gap = seconds until the next line. Used to sense fast (rap) lines and long, dragged lines.
  function analyzeLine(text, { bgSet, title, gap = 4 } = {}) {
    let { main, backing } = splitBacking(text, bgSet);
    // CJK: treat 、。， and full-width spaces as word breaks
    main = main.replace(/　/g, ' ').replace(/([、，。！？])(?=\S)/g, '$1 ');
    const { text: clean, slow: slowMask } = stripNotes(main);
    const words = clean ? clean.split(' ') : [];
    const fast = gap < 1.2 || weight(clean) / gap > 20;
    const chop = gap >= 4 && weight(clean) > 30;
    const hl = title ? highlightChars(clean, title) : new Set();

    // where to cut, and why
    const cuts = new Map(); // word index -> join type
    const rep = findRepeats(words);
    // A repeat that could be cut in more than one place is cut where the punctuation is:
    // "Why? Tell me why, tell me why" -> "tell me why" | "tell me why", not "why tell me" | ...
    const punctAt = (c) => c > 0 && /[,;.!?、，]$/.test(words[c - 1]);
    let firstStart = -1;
    const repCuts = [];
    for (const run of rep.runs) {
      let best = run.cuts, bestStart = run.start;
      if (run.unit > 1) {
        const fullFrom = (s) => { const out = []; for (let c = s + run.unit; c + run.unit <= words.length && rep.same(s, c, run.unit); c += run.unit) out.push(c); return out; };
        let bestHits = run.cuts.filter(punctAt).length;
        for (let p = 1; p < run.unit; p++) {
          const alt = fullFrom(run.start + p);
          const hits = alt.filter(punctAt).length;
          if (alt.length && hits > bestHits) { best = alt; bestStart = run.start + p; bestHits = hits; }
        }
      }
      if (firstStart < 0) firstStart = bestStart;
      repCuts.push(...best);
    }
    const repeatJoin = firstStart > 0 ? 'row' : 'stair';
    for (const i of repCuts) cuts.set(i, repeatJoin);
    // spaces between CJK phrases work like commas
    if (!fast) {
      words.forEach((w, i) => {
        if (i > 0 && !cuts.has(i) && CJK.test(w) && CJK.test(words[i - 1])) cuts.set(i, 'line');
      });
    }
    // Lines last, once everything else is ruled out:
    // commas break lines, unless the line is sung so fast (rap) that breaking it reads badly
    // not CJK: the pieces sit side by side like a row, each a step lower ('frag')
    const commaJoin = CJK.test(clean) ? 'line' : 'frag';
    if (!fast) {
      words.forEach((w, i) => {
        if (i + 1 < words.length && !cuts.has(i + 1) && (PAUSE_END.test(w) || STOP_END.test(w))) cuts.set(i + 1, commaJoin);
      });
    }

    // build boxes, carrying highlight / slow marks over as local character positions
    const starts = [];
    words.reduce((at, w, i) => ((starts[i] = at), at + w.length + 1), 0);
    const segs = [];
    let a = 0;
    for (let i = 1; i <= words.length; i++) {
      if (i < words.length && !cuts.has(i)) continue;
      let t = words.slice(a, i).join(' ');
      if (i < words.length) t = t.replace(PAUSE_END, ''); // the split replaces the comma
      const off = starts[a];
      const localHl = new Set(), localSlow = new Set();
      for (let c = 0; c < t.length; c++) {
        if (hl.has(off + c)) localHl.add(c);
        if (slowMask[off + c]) localSlow.add(c);
      }
      segs.push({ text: t, kind: 'main', join: a === 0 ? 'start' : cuts.get(a), hl: localHl, slow: localSlow, from: a, to: i });
      a = i;
    }
    if (chop) segs.splice(0, segs.length, ...segs.flatMap(chopCJK));
    // backing boxes go where they were sung: before the line, after it, or after the box they follow
    const origWords = splitBacking(text, bgSet).main.split(' ').filter(Boolean).length || 1;
    const out = [];
    const after = new Map(); // seg index -> backing boxes that follow it (-1 = before everything)
    for (const b of backing) {
      const s = stripNotes(b.text);
      if (!s.text) continue;
      const box = { text: s.text, kind: 'bgv', join: 'bgv', hl: new Set(), slow: new Set(s.slow.flatMap((v, i) => (v ? [i] : []))) };
      // CJK spacing above can change the word count: map the position proportionally
      const atWord = b.at <= 0 ? 0 : b.at >= origWords ? words.length : Math.round((b.at / origWords) * words.length);
      let j = -1;
      segs.forEach((sg, k) => { if (sg.from < atWord) j = k; });
      if (!segs.length) j = -1;
      if (!after.has(j)) after.set(j, []);
      after.get(j).push(box);
    }
    out.push(...(after.get(-1) || []));
    segs.forEach((sg, k) => { out.push(sg); out.push(...(after.get(k) || [])); });
    return out;
  }

  // Is this line just the song's title being sung? ("Blinded by the lights" for "Blinding Lights")
  function isTitleLine(text, title) {
    if (!title) return false;
    const main = stripNotes(splitBacking(text).main).text.replace(/[\s,.!?、。！？…~\-]+$/u, '');
    if (!main) return false;
    const flat = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    if (flat(main) === flat(title)) return true;
    const hl = highlightChars(main, title);
    return [...main].every((c, i) => !/[\p{L}\p{N}]/u.test(c) || hl.has(i));
  }

  const api = { weight, isTitleLine, norm, isNote, isVocableFragment, findBackgroundPhrases, splitBacking, splitRepeats, titleWords, highlightWords, highlightChars, stripNotes, analyzeLine };
  if (typeof module !== 'undefined') module.exports = api;
  else root.LyricText = api;
})(this);
