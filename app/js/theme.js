// The theme setting. Which theme is on is remembered on this device, so your phone and laptop
// can look different. Themes you make are saved with your settings, so both devices have them.

import { S, saveSettings } from './store.js';
import { BUILT_IN, KEYS, REQUIRED, palette, readTheme, variables, asJson } from './core/themes.js';
import { openSheet, sheetKind, esc, toast, copyText } from './ui.js';

// One setting for each theme, so themes made on two devices at the same time are both kept.
const KEY = 'theme:';
/** Your themes. A damaged one is left out, so it can never stop Proa from opening. */
const mine = () => Object.entries(S.settings).filter(([k, v]) => k.startsWith(KEY) && v).map(([k, v]) => { try { return { ...readTheme(v).theme, id: k.slice(KEY.length) }; } catch { return null; } }).filter(Boolean);
const store = (id, theme) => saveSettings({ [KEY + id]: theme });
const saved = () => { try { return JSON.parse(localStorage.getItem('proa-theme') || 'null') || { id: 'auto' }; } catch { return { id: 'auto' }; } };
export const currentId = () => saved().pick || saved().id || 'auto';
const byId = (id) => (palette(id) ? { ...palette(id), id, name: BUILT_IN.find((t) => t.id === id).name } : mine().find((t) => 'my-' + t.id === id) || null);
export const currentName = () => (byId(currentId()) || BUILT_IN[0]).name;

/** Puts a theme on the page. `keep` also remembers it for next time. */
function put(id, theme, keep) {
  const root = document.documentElement, auto = id === 'auto' || !theme, vars = auto ? {} : variables(theme);
  root.removeAttribute('style');
  if (auto) delete root.dataset.theme; else { root.dataset.theme = 'set'; root.style.colorScheme = theme.mode; for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v); }
  for (const m of document.querySelectorAll('meta[name=theme-color]')) { m.dataset.own ||= m.content; m.content = auto ? m.dataset.own : vars['--lag']; }
  if (keep) try { localStorage.setItem('proa-theme', JSON.stringify(auto ? { id: '', pick: 'auto' } : { id: 'set', pick: id, mode: theme.mode, vars })); } catch { toast('This device did not remember the theme. It will reset when Proa closes.'); }
}
const back = () => put(currentId(), byId(currentId()), false);
/** At start, and when themes arrive from your other device. */
export const applyTheme = () => { const id = currentId(); put(id, byId(id) || (saved().vars ? null : undefined), false); if (!byId(id) && id !== 'auto') keepOld(); };
// Your own theme may not have arrived from the backup yet. Keep the colors remembered on this device.
function keepOld() { const t = saved(), root = document.documentElement; if (!t.vars) return; root.dataset.theme = 'set'; root.style.colorScheme = t.mode; for (const [k, v] of Object.entries(t.vars)) root.style.setProperty(k, v); }

export function themeSheet(done) {
  const all = () => [...BUILT_IN.map((t) => ({ ...t, theme: byId(t.id) })), ...mine().map((t) => ({ id: 'my-' + t.id, name: t.name, hint: 'Yours', theme: t, own: true }))];
  const dots = (t) => (t ? [t.colors.bg, t.colors.surface, t.colors.accent, t.colors.text] : ['#ffffff', '#0b1a1e', '#c4461c', '#4cc7c1']).map((c) => `<i style="background:${c}"></i>`).join('');
  const b = openSheet('Theme', `<div class="themes" id="th-l" role="radiogroup" aria-label="Theme"></div>
    <details id="th-d"><summary>Make your own with JSON</summary>
      <p class="hint">Start from the theme you have on, change the colors, then tap Try it. You need at least ${REQUIRED.map((k) => `<b>${k}</b>`).join(', ')}. Mindloft themes work here too.</p>
      <div class="foot"><button class="ghost" id="th-s">Start from this one</button><button class="ghost" id="th-c">Copy it</button></div>
      <div class="field"><label for="th-t">Theme JSON</label><textarea id="th-t" class="mono" rows="9" spellcheck="false" autocapitalize="off" autocorrect="off" autocomplete="off"></textarea></div>
      <p class="hint" id="th-n" role="status"></p>
      <div class="foot"><button class="ghost" id="th-p">Try it</button><button class="btn" id="th-k">Save theme</button></div>
      <details><summary>What each color is for</summary><ul class="guide">${Object.entries(KEYS).map(([k, l]) => `<li><b>${k}</b>: ${l}${REQUIRED.includes(k) ? ' (needed)' : ''}</li>`).join('')}</ul></details></details>
    <div class="foot"><button class="ghost" id="s-back">Back to settings</button></div>`, 'theme', back);
  const $ = (q) => b.querySelector(q), say = (x) => { $('#th-n').textContent = x; };
  const draw = () => { $('#th-l').innerHTML = all().map((t) => `<div class="thr"><button class="th" role="radio" aria-checked="${t.id === currentId()}" data-t="${esc(t.id)}"><span class="dots" aria-hidden="true">${dots(t.theme)}</span><span>${esc(t.name)}${t.hint ? `<small>${esc(t.hint)}</small>` : ''}</span></button>${t.own ? `<button class="ghost sm" data-e="${esc(t.id)}" aria-label="Change ${esc(t.name)}">Change</button><button class="ghost sm danger" data-x="${esc(t.id)}" aria-label="Remove ${esc(t.name)}">Remove</button>` : ''}</div>`).join(''); };
  draw();
  let editing = ''; // the id of the theme being changed, so saving replaces it
  $('#th-l').onclick = (e) => {
    const d = e.target.closest('button')?.dataset;
    if (!d) return;
    if (d.t) { put(d.t, byId(d.t), true); draw(); $(`[data-t="${CSS.escape(d.t)}"]`).focus(); }
    if (d.e) { const t = byId(d.e); editing = t.id; put(d.e, t, true); draw(); $('#th-d').open = true; $('#th-t').value = asJson(t); say(''); $('#th-t').scrollIntoView({ block: 'center' }); }
    if (d.x) {
      const t = byId(d.x), on = currentId() === d.x;
      store(t.id, null);
      if (on) put('auto', null, true);
      draw();
      toast(`Removed “${t.name}”.`, () => { store(t.id, t); if (on) put(d.x, t, true); if (sheetKind() === 'theme') draw(); });
    }
  };
  const now = () => byId(currentId()) || { ...palette(matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'), name: 'Mine' };
  $('#th-s').onclick = () => { editing = ''; const t = now(); $('#th-t').value = asJson({ ...t, name: palette(currentId()) || currentId() === 'auto' ? 'My theme' : t.name + ' 2' }); say('Change any color, then tap Try it.'); };
  $('#th-c').onclick = () => copyText($('#th-t').value.trim() || asJson(now()), 'Theme copied.');
  const read = () => { try { const r = readTheme($('#th-t').value); return r; } catch (e) { say(e.message); return null; } };
  $('#th-p').onclick = () => { const r = read(); if (!r) return; put('try', r.theme, false); say(['This is how it looks. It isn’t saved yet.', ...r.notes].join(' ')); };
  $('#th-k').onclick = () => {
    const r = read();
    if (!r) return;
    const list = mine(), old = list.find((x) => x.id === editing);
    if (!old && list.length >= 20) { say('That is the most Proa keeps (20). Remove one first.'); return; }
    // A new theme never replaces another one. If the name is taken it gets a number.
    const taken = (x) => list.some((o) => o !== old && o.name.toLowerCase() === x.toLowerCase()), base = r.theme.name.slice(0, 36);
    let name = r.theme.name;
    for (let i = 2; taken(name); i++) name = `${base} ${i}`;
    const t = { ...r.theme, name, id: old?.id || Math.random().toString(36).slice(2, 9) };
    store(t.id, t);
    editing = t.id;
    put('my-' + t.id, t, true);
    draw();
    if (name !== r.theme.name) $('#th-t').value = asJson(t);
    say([`Saved as “${name}”.`, ...r.notes].join(' '));
  };
  $('#s-back').onclick = () => { back(); done(); };
}
