// Colour theory for the lyric ink. Pure functions: used by the overlay, and by main.js for the palette.
(function (root) {
  // ---------- conversions ----------
  function rgbToHsl({ r, g, b }) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min) return { h: 0, s: 0, l };
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: h * 60, s, l };
  }
  function hslToRgb({ h, s, l }) {
    h = (((h % 360) + 360) % 360) / 360;
    if (!s) { const v = Math.round(l * 255); return { r: v, g: v, b: v }; }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = (t) => {
      t = (t + 1) % 1;
      const v = t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
      return Math.round(v * 255);
    };
    return { r: f(h + 1 / 3), g: f(h), b: f(h - 1 / 3) };
  }
  const css = ({ r, g, b }) => `rgb(${r}, ${g}, ${b})`;

  // WCAG relative luminance and contrast ratio
  function relLum({ r, g, b }) {
    const c = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
  }
  function contrast(a, b) {
    const la = relLum(a), lb = relLum(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  // ---------- the screen's main colours ----------
  // rgb: Uint8Array of r,g,b triples. Buckets colours (4 bits per channel), then takes the
  // biggest buckets that are clearly different from each other. -> [{ r, g, b, share }]
  function palette(rgb, count = 3) {
    const n = rgb.length / 3;
    const cnt = new Uint32Array(4096), sr = new Float64Array(4096), sg = new Float64Array(4096), sb = new Float64Array(4096);
    for (let i = 0; i < n; i++) {
      const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2];
      const k = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      cnt[k]++; sr[k] += r; sg[k] += g; sb[k] += b;
    }
    const bins = [];
    for (let k = 0; k < 4096; k++) if (cnt[k]) bins.push({ r: sr[k] / cnt[k], g: sg[k] / cnt[k], b: sb[k] / cnt[k], n: cnt[k] });
    bins.sort((a, b) => b.n - a.n);
    const dist = (a, b) => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
    const picks = [];
    for (const bin of bins) {
      const near = picks.find((p) => dist(p, bin) < 48);
      if (near) { // fold similar shades into the colour we already have
        const t = near.n + bin.n;
        near.r = (near.r * near.n + bin.r * bin.n) / t; near.g = (near.g * near.n + bin.g * bin.n) / t; near.b = (near.b * near.n + bin.b * bin.n) / t;
        near.n = t;
      } else if (picks.length < count * 3) picks.push({ ...bin });
    }
    picks.sort((a, b) => b.n - a.n);
    return picks.slice(0, count).map((p) => ({ r: Math.round(p.r), g: Math.round(p.g), b: Math.round(p.b), share: p.n / n }));
  }

  // the "theme" hue: the most common colour that actually has some colour in it
  function themeHue(pal) {
    for (const p of pal || []) {
      const h = rgbToHsl(p);
      if (h.s > 0.18 && h.l > 0.12 && h.l < 0.9) return h.h;
    }
    return null; // a grey / black / white screen
  }

  // Keep the hue, move lightness until the text reads well on bg (contrast ratio 4.5, like WCAG AA).
  function readable(h, s, bg) {
    const darkBg = relLum(bg) < 0.2;
    let best = null;
    for (let step = 0; step <= 20; step++) {
      const l = darkBg ? 0.6 + step * 0.019 : 0.42 - step * 0.019;
      const c = hslToRgb({ h, s, l });
      const k = contrast(c, bg);
      if (!best || k > best.k) best = { c, k };
      if (k >= 4.5) return { c, dark: !darkBg };
    }
    return { c: best.c, dark: !darkBg };
  }

  const MODES = [
    { id: 'legacy', label: 'Legacy (light or dark)' },
    { id: 'opposites', label: 'Opposites (against the whole screen)' },
    { id: 'complementary', label: 'Complementary (to the screen’s theme)' },
    { id: 'analogous', label: 'Analogous (blends with the theme)' },
    { id: 'triadic', label: 'Triadic (bold)' },
    { id: 'palette', label: 'Screen palette (borrow its colours)' },
    { id: 'gay', label: 'im gay' },
  ];
  const LIMBUS_RED = 5;

  // One colour scheme for the whole screen, so it never gets busy. Only the accent's hue changes
  // between modes. -> null for modes that don't use one (legacy, im gay)
  //   pal: the screen's 3 main colours   avg: the screen's average colour
  function schemeFor(mode, pal, avg) {
    const theme = themeHue(pal);
    const base = theme ?? LIMBUS_RED;
    let h;
    switch (mode) {
      case 'opposites': {
        const a = avg && rgbToHsl(avg);
        h = (a && a.s > 0.08 ? a.h : base) + 180;
        break;
      }
      case 'complementary': h = base + 180; break;
      case 'analogous': h = base + 30; break;
      case 'triadic': h = base + 120; break;
      case 'palette': {
        // the screen's second colour (the first is the theme itself)
        const other = (pal || []).slice(1).map(rgbToHsl).find((c) => c.s > 0.15);
        h = other ? other.h : base + 180;
        break;
      }
      default: return null;
    }
    h = ((h % 360) + 360) % 360;
    return { hue: h, bar: css(hslToRgb({ h, s: 0.8, l: 0.58 })) };
  }

  // Colours for one box under a scheme: text is only lightly tinted (s 0.22),
  // the accent (loading flash + title words) is the strong one. Both kept readable on bg.
  function inkFor(scheme, bg) {
    if (!scheme || !bg) return null;
    const ink = readable(scheme.hue, 0.22, bg);
    const accent = readable(scheme.hue, 0.85, bg);
    return { ink: css(ink.c), accent: css(accent.c), dark: ink.dark };
  }

  const api = { rgbToHsl, hslToRgb, relLum, contrast, palette, themeHue, readable, schemeFor, inkFor, MODES };
  if (typeof module !== 'undefined') module.exports = api;
  else root.LyricColor = api;
})(this);
