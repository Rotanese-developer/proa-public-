// Small building blocks for the screens: finding elements, messages, sheets and task rows.

import { S, todayStr } from './store.js';
import { ymd, parseYmd, addDays, fmtTime, fmtDur } from './core/parse.js';
import { pushed } from './core/rules.js';

export const $ = (q) => document.querySelector(q);
export const $$ = (q) => [...document.querySelectorAll(q)];
/** Makes any text safe to put on the page. Everything you or another app typed goes through this. */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const pl = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
export const tomStr = () => ymd(addDays(new Date(), 1));
export const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
export const isPhoneApp = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const isIPhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
export const isWindows = () => /Windows/.test(navigator.userAgent);

export function dayLabel(s) {
  if (!s) return 'No day';
  if (s === todayStr()) return 'Today';
  if (s === tomStr()) return 'Tomorrow';
  if (s === ymd(addDays(new Date(), -1))) return 'Yesterday';
  return parseYmd(s).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}
export const REPEATS = { daily: 'every day', weekdays: 'weekdays', weekly: 'every week', monthly: 'every month' };
export const KINDS = { task: 'Task', event: 'Event', buy: 'Buy', watch: 'Watch' };

// ---- messages and sheets -----------------------------------------------------

let toastTimer;
export function toast(msg, undo) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button>Undo</button>' : ''}`;
  el.classList.remove('hide');
  if (undo) el.querySelector('button').onclick = () => { undo(); el.classList.add('hide'); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hide'), undo ? 6000 : 3600);
}

let onClose = null;
let opener = null;
export function openSheet(title, html, kind = '', closed = null) {
  const sheet = $('#sheet');
  if (sheet.classList.contains('hide')) opener = document.activeElement;
  // A fresh body each time, so buttons from an earlier sheet can never fire again.
  const body = $('#sh-body').cloneNode(false);
  $('#sh-body').replaceWith(body);
  body.innerHTML = html;
  $('#sh-title').textContent = title;
  sheet.dataset.kind = kind;
  onClose = closed;
  sheet.classList.remove('hide');
  $('.sbox').scrollTop = 0;
  document.body.style.overflow = 'hidden';
  $('#sh-x').focus({ preventScroll: true });
  return body;
}
export const sheetOpen = () => !$('#sheet').classList.contains('hide');
export const sheetKind = () => (sheetOpen() ? $('#sheet').dataset.kind : '');
export function closeSheet() {
  if (!sheetOpen()) return;
  $('#sheet').classList.add('hide');
  $('#sheet').dataset.kind = '';
  document.body.style.overflow = '';
  const fn = onClose;
  onClose = null;
  if (fn) fn();
  document.dispatchEvent(new CustomEvent('proa:draw'));
  if (opener && opener.isConnected) opener.focus({ preventScroll: true });
}

export async function copyText(text, ok = 'Copied.') {
  try { await navigator.clipboard.writeText(text); if (ok) toast(ok); return true; }
  catch {
    const b = openSheet('Copy this', `<p class="hint">Press and hold the text, then choose Copy.</p><textarea rows="10" readonly></textarea>`, 'copy');
    b.querySelector('textarea').value = text;
    b.querySelector('textarea').select();
    return false;
  }
}

/** A question-by-question flow (planning, wrap-up, weekly review). */
export function flow(title, steps, done, kind) {
  let i = 0;
  const draw = () => {
    const s = steps[i];
    const b = openSheet(`${title} · ${i + 1} of ${steps.length}`, `<h3 class="fq">${esc(s.q)}</h3>${s.sub ? `<p class="hint">${esc(s.sub)}</p>` : ''}<div id="fl"></div>
      <div class="foot">${i ? '<button class="ghost" id="fl-b">Back</button>' : ''}<button class="btn" id="fl-n">${esc(i === steps.length - 1 ? s.last || 'Finish' : 'Next')}</button></div>`, kind);
    const box = b.querySelector('#fl');
    const again = () => s.draw(box, again);
    again();
    b.querySelector('#fl-n').onclick = () => { if (s.leave) s.leave(); if (++i < steps.length) draw(); else { closeSheet(); done(); } };
    if (b.querySelector('#fl-b')) b.querySelector('#fl-b').onclick = () => { if (s.leave) s.leave(); i--; draw(); };
  };
  draw();
}

// ---- task rows -----------------------------------------------------------------

export function meta(t, showDate) {
  const m = [];
  if (showDate && t.date) m.push(dayLabel(t.date));
  if (t.time) m.push(fmtTime(t.time));
  if (t.deadline) m.push('deadline');
  if (t.urgent) m.push('urgent');
  if (t.kind === 'buy' || t.kind === 'watch') m.push(KINDS[t.kind].toLowerCase());
  if (t.est) m.push((t.kind === 'event' ? '' : '~') + fmtDur(t.est));
  if (t.repeat) m.push(REPEATS[t.repeat]);
  if (t.steps?.length) m.push(`${t.steps.filter((s) => s.done).length}/${t.steps.length} steps`);
  if (pushed(t) >= 2) m.push(`put off ${pushed(t)}×`);
  for (const g of t.tags || []) m.push('#' + g);
  return m;
}
/** quick: [[action, label, extra class]] adds buttons under the row. */
export function row(t, { showDate, quick, noMust } = {}) {
  const m = meta(t, showDate), id = esc(t.id);
  const mark = t.kind === 'event'
    ? '<span class="evdot" aria-hidden="true"></span>'
    : `<button class="chk" data-act="toggle" data-id="${id}" aria-label="${t.done ? 'Undo' : 'Done'}: ${esc(t.title)}"><span></span></button>`;
  const buttons = quick ? `<div class="qb">${quick.map(([a, l, c]) => `<button data-act="${a}" data-id="${id}" class="${c || ''}">${esc(l)}</button>`).join('')}</div>` : '';
  return `<li class="${quick ? 'rowwrap' : ''}"><div class="row ${t.done ? 'done' : ''} ${t.must && t.must === t.date && !noMust ? 'must' : ''}">${mark}
    <button class="rmain" data-act="open" data-id="${id}"><span class="rt">${esc(t.title)}</span>${m.length ? `<span class="rm">${esc(m.join(' · '))}</span>` : ''}${t.firstStep && !t.done ? `<span class="step">Start: ${esc(t.firstStep)}</span>` : ''}</button></div>${buttons}</li>`;
}
export const list = (items, o) => `<ul class="list">${items.map((t) => row(t, typeof o === 'function' ? o(t) : o)).join('')}</ul>`;
export const greeting = () => { const h = new Date().getHours(); return (h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : 'Evening') + (S.settings.name ? ', ' + S.settings.name : ''); };
