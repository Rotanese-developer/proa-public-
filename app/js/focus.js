// The Focus timer. Starting is the hard part, so 5 minutes is always an option.
// The end time is saved, so the timer is still right if you leave Proa and come back.

import { getT, patch, addFocus, clone } from './store.js';
import { pad, fmtDur } from './core/parse.js';
import { $, esc, toast } from './ui.js';
import { complete } from './actions.js';

const F = { id: null, len: 0, end: 0, left: 0, running: false, since: 0, worked: 0 };
const ARC = 326.7; // length of the ring
let timer = null, wake = null;
const keep = () => { try { F.id && F.len ? localStorage.setItem('proa.focus', JSON.stringify(F)) : localStorage.removeItem('proa.focus'); } catch { /* fine without it */ } };

export function startFocus(id, minutes) {
  const t = getT(id);
  if (!t) return;
  Object.assign(F, { id, len: 0, end: 0, left: 0, running: false, worked: 0 });
  show(t);
  $('#f-pick').classList.remove('hide'); $('#f-run').classList.add('hide'); $('#f-more').classList.add('hide');
  $('#f-msg').textContent = 'Pick a length. Starting is the hard part; 5 minutes counts.';
  $('#f-time').textContent = pad(t.est && t.est <= 90 ? t.est : 25) + ':00';
  $('#f-arc').style.strokeDashoffset = 0;
  if (minutes) go(minutes);
}
function show(t) {
  $('#f-title').textContent = t.title;
  $('#f-step').classList.toggle('hide', !t.firstStep);
  $('#f-step').textContent = 'Start here: ' + (t.firstStep || '');
  steps();
  $('#focus').classList.remove('hide');
}
function steps() {
  $('#f-steps').innerHTML = (getT(F.id)?.steps || []).map((s, i) => `<li class="${s.done ? 'd' : ''}"><button class="chk" data-i="${i}" aria-label="Toggle step"><span></span></button><span class="tx">${esc(s.t)}</span></li>`).join('');
}
function stayAwake() { try { navigator.wakeLock?.request('screen').then((w) => { wake = w; }, () => {}); } catch { /* not supported */ } }
function go(min) {
  Object.assign(F, { len: min, left: min * 60000, end: Date.now() + min * 60000, running: true, since: Date.now() });
  $('#f-pick').classList.add('hide'); $('#f-run').classList.remove('hide'); $('#f-pause').classList.remove('hide'); $('#f-more').classList.add('hide');
  $('#f-pause').textContent = 'Pause';
  $('#f-msg').textContent = min === 5 ? 'Just 5 minutes. You can stop after.' : 'One thing only.';
  stayAwake(); keep(); run();
}
function run() { clearInterval(timer); timer = setInterval(tick, 500); tick(); }
function tick() {
  if (!F.running) return;
  const left = Math.max(0, F.end - Date.now()), s = Math.ceil(left / 1000);
  $('#f-time').textContent = pad(Math.floor(s / 60)) + ':' + pad(s % 60);
  $('#f-arc').style.strokeDashoffset = String(ARC * (1 - left / (F.len * 60000)));
  if (left > 0) return;
  F.worked += F.end - F.since; F.running = false; F.left = 0; keep();
  clearInterval(timer);
  $('#f-msg').textContent = 'Time. Keep going, take a break, or mark it done.';
  $('#f-more').classList.remove('hide'); $('#f-pause').classList.add('hide');
}
function finish() {
  if (F.running) { F.worked += Math.min(Date.now(), F.end) - F.since; F.running = false; }
  clearInterval(timer);
  wake?.release?.().catch(() => {}); wake = null;
  const min = Math.round(F.worked / 60000), id = F.id;
  Object.assign(F, { worked: 0, len: 0 }); keep();
  if (min >= 1 && getT(id)) { patch(id, { actual: (getT(id).actual || 0) + min }, 'focused', { min }); addFocus(id, min); }
  $('#focus').classList.add('hide');
  document.dispatchEvent(new CustomEvent('proa:draw'));
  return min;
}

export function setupFocus() {
  $('#f-pick').onclick = (e) => { const b = e.target.closest('[data-len]'); if (b) go(+b.dataset.len); };
  $('#f-pause').onclick = () => {
    if (F.running) { F.worked += Date.now() - F.since; F.left = F.end - Date.now(); F.running = false; $('#f-pause').textContent = 'Resume'; $('#f-msg').textContent = 'Paused.'; keep(); }
    else if (F.left > 0) { Object.assign(F, { end: Date.now() + F.left, since: Date.now(), running: true }); $('#f-pause').textContent = 'Pause'; $('#f-msg').textContent = 'Back at it.'; keep(); run(); }
  };
  $('#f-more').onclick = () => go(10);
  $('#f-stop').onclick = () => { const m = finish(); toast(m ? `Logged ${fmtDur(m)}. Progress counts.` : 'Stopped.'); };
  $('#f-x').onclick = () => { const m = finish(); if (m) toast(`Logged ${fmtDur(m)}.`); };
  $('#f-done').onclick = () => { const id = F.id; finish(); if (getT(id)) complete(id); };
  $('#f-steps').onclick = (e) => {
    const b = e.target.closest('[data-i]');
    if (!b) return;
    const s = clone(getT(F.id).steps); s[+b.dataset.i].done = !s[+b.dataset.i].done;
    patch(F.id, { steps: s }, 'edited'); steps();
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && F.running) { stayAwake(); tick(); } });
  // Pick up a timer that was running when Proa was closed.
  try {
    const old = JSON.parse(localStorage.getItem('proa.focus') || 'null');
    if (old && getT(old.id) && Date.now() - old.end < 6 * 3600000) {
      Object.assign(F, old); show(getT(F.id));
      $('#f-pick').classList.add('hide'); $('#f-run').classList.remove('hide');
      if (F.running) { stayAwake(); run(); } else if (F.left > 0) { $('#f-pause').textContent = 'Resume'; $('#f-msg').textContent = 'Paused.'; $('#f-time').textContent = pad(Math.floor(F.left / 60000)) + ':' + pad(Math.floor(F.left / 1000) % 60); }
      else { $('#f-time').textContent = '00:00'; $('#f-pause').classList.add('hide'); $('#f-more').classList.remove('hide'); $('#f-msg').textContent = 'Time. Keep going, take a break, or mark it done.'; }
    } else localStorage.removeItem('proa.focus');
  } catch { /* start fresh */ }
}
