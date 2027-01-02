// Themes: the built-in ones, and your own from JSON. No screen code here, so it can be tested.
//
// A theme is only colors (hex values), never CSS, so a pasted theme can't change how Proa works.
// The format matches Mindloft's, so one theme can be used in both. Proa fills in what is missing.

export const BUILT_IN = [
  { id: 'auto', name: 'Match my device', hint: 'Light in the day, dark at night, if your device does that' },
  { id: 'light', name: 'Light' },
  { id: 'dark', name: 'Dark' },
  { id: 'midnight', name: 'Midnight', hint: 'Dark blue everywhere' },
];
const PALETTES = {
  light: { mode: 'light', colors: { bg: '#ffffff', surface: '#eef6f3', border: '#dce8e5', text: '#0f2429', text2: '#4a6268', accent: '#c4461c', accentText: '#ffffff', link: '#127a78', highlight: '#fff3e6', header: '#0b5563', selected: '#0b5563' } },
  dark: { mode: 'dark', colors: { bg: '#0b1a1e', surface: '#13282d', border: '#213c42', text: '#e6f1ef', text2: '#a3babe', accent: '#ff7a52', accentText: '#1a0b05', link: '#4cc7c1', highlight: '#2a2017', header: '#0e3a43', selected: '#1d6f77' } },
  midnight: { mode: 'dark', colors: { bg: '#0a1738', surface: '#162552', border: '#2f437f', text: '#eaf0ff', text2: '#b3c2e8', accent: '#ff7a52', accentText: '#1a0b05', link: '#86b6ff', highlight: '#22346b', header: '#12266a', selected: '#2f52ad' } },
};
export const palette = (id) => PALETTES[id];

/** What each key means. Shown in Settings as the help for making your own. */
export const KEYS = {
  bg: 'Background', surface: 'Cards and quiet buttons', text: 'Main text', accent: 'The main button',
  text2: 'Quiet text', border: 'Lines', accentText: 'Text on the main button', link: 'Small highlights and icons', highlight: 'Notices', header: 'The band at the top of Today', selected: 'The chosen day',
};
export const REQUIRED = ['bg', 'surface', 'text', 'accent'];
// Mindloft uses these too. Proa has no place for them, so they are kept quiet instead of reported.
const MINDLOFT_ONLY = ['surface2', 'text3', 'searchHit', 'danger', 'tabBar'];

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const rgb = (h) => { const s = h.length === 4 ? [...h.slice(1)].map((c) => c + c).join('') : h.slice(1, 7); return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16)); };
const hex = (c) => '#' + c.map((n) => Math.round(n).toString(16).padStart(2, '0')).join('');
export const mix = (a, b, part) => hex(rgb(a).map((n, i) => n + (rgb(b)[i] - n) * part));
const light = (h) => { const [r, g, b] = rgb(h).map((n) => { const x = n / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** How easily one color reads on another: 1 is invisible, 21 is black on white. 4.5 is the usual minimum. */
export function contrast(a, b) { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); }
/** Darkens a color until white text can be read on it. */
function darkEnough(c) { let out = mix(c, c, 0); for (let i = 0; i < 20 && contrast(out, '#ffffff') < 4.6; i++) out = mix(out, '#000000', 0.12); return out; }
const onColor = (c) => (contrast(c, '#ffffff') >= contrast(c, '#101010') ? '#ffffff' : '#101010');

/** Checks a theme. Returns { theme, notes } or throws with a sentence that says what to fix. */
export function readTheme(input) {
  let o = input;
  if (typeof input === 'string') {
    // Phones like to turn " into “ and ”, which JSON does not accept.
    const text = input.replace(/```(?:json)?/g, '').replace(/[“”]/g, '"').trim();
    try { o = JSON.parse(text); } catch { throw new Error('This isn’t complete JSON. Look for a missing comma, quote or bracket.'); }
  }
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('A theme starts with { and ends with }.');
  const name = String(o.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!name) throw new Error('Give the theme a "name".');
  if (o.mode !== 'dark' && o.mode !== 'light') throw new Error('"mode" must be "light" or "dark".');
  const src = o.colors && typeof o.colors === 'object' && !Array.isArray(o.colors) ? o.colors : {}, colors = {}, unknown = [];
  for (const [k, v] of Object.entries(src)) {
    if (!Object.hasOwn(KEYS, k)) { if (!MINDLOFT_ONLY.includes(k)) unknown.push(k); continue; }
    if (typeof v !== 'string' || !HEX.test(v.trim())) throw new Error(`"${k}" must be a color like #1a2b3c.`);
    colors[k] = hex(rgb(v.trim())); // also drops see-through values, which would make text unreadable
  }
  const gone = REQUIRED.filter((k) => !colors[k]);
  if (gone.length) throw new Error(`Add ${gone.map((k) => `"${k}"`).join(', ')} under "colors".`);
  const c = { ...fill(colors, o.mode), ...colors }, notes = [], low = (a, b, what) => { const n = contrast(c[a], c[b]); if (n < 4.5) notes.push(`${what} will be hard to read (${n.toFixed(1)} to 1, and 4.5 is the usual minimum).`); };
  if (unknown.length) notes.push(`Not used: ${unknown.slice(0, 6).join(', ')}.`);
  low('text', 'bg', 'Text on the background'); low('text', 'surface', 'Text on cards'); low('text2', 'bg', 'Quiet text'); low('accentText', 'accent', 'Text on the main button'); low('text', 'highlight', 'Text on notices'); low('link', 'bg', 'The chosen tab and small highlights');
  if (contrast(c.accent, c.bg) < 1.5) notes.push('The main button is almost the same color as the background, so it will be hard to see.');
  if (contrast(c.header, '#ffffff') < 4.5) { colors.header = darkEnough(c.header); notes.push('The top band was made darker, because its text is white.'); }
  if (contrast(c.selected, '#ffffff') < 4.5) { colors.selected = darkEnough(c.selected); notes.push('The chosen-day color was made darker, because its text is white.'); }
  return { theme: { id: String(o.id || '').replace(/[^\w-]/g, '').slice(0, 24), name, mode: o.mode, colors }, notes };
}
/** Sensible colors for every key a theme leaves out. */
function fill(c, mode) {
  const link = c.link || c.accent, dark = mode === 'dark';
  return {
    text2: mix(c.text, c.bg, 0.28), border: mix(c.bg, c.text, 0.16), accentText: onColor(c.accent), link,
    highlight: mix(c.bg, c.accent, 0.12), header: darkEnough(dark ? mix(c.bg, link, 0.22) : link), selected: darkEnough(dark ? mix(c.bg, link, 0.5) : link),
  };
}

/** The CSS variables for a theme, in the names app.css uses. */
export function variables(theme) {
  const c = { ...fill(theme.colors, theme.mode), ...theme.colors };
  const pop = contrast(c.accent, c.header) >= 3 ? c.accent : '#ff8a5f';
  return {
    '--bg': c.bg, '--ink': c.text, '--soft': c.text2, '--line': c.border, '--surf': c.surface, '--lag': c.header, '--coral': c.accent, '--on-coral': c.accentText,
    '--sea': c.link, '--sand': c.highlight, '--sel': c.selected, '--hi': c.link, '--pop': pop, '--on-pop': pop === c.accent ? c.accentText : '#1a0b05', '--glow': mix(c.link, '#ffffff', 0.45),
  };
}
/** A theme as text you can change and paste back. */
export const asJson = (t) => JSON.stringify({ name: t.name, mode: t.mode, colors: Object.fromEntries(Object.keys(KEYS).map((k) => [k, { ...fill(t.colors, t.mode), ...t.colors }[k]])) }, null, 2);
