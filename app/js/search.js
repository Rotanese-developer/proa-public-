// "Search everything": tasks (also finished ones), your answers, coach chats, check-ups and notes.

import { S } from './store.js';
import { find } from './core/search.js';
import { openSheet, esc, dayLabel } from './ui.js';
import { ymd } from './core/parse.js';

const NAMES = { task: 'Tasks', chat: 'Coach chats', checkup: 'Sunday check-ups', day: 'Notes' };
let last = '';
/** `openTask(id)` and `openChat()` decide what a tap does. */
export function searchSheet({ openTask, openChat }, text = last) {
  const b = openSheet('Search everything', `<input id="q-t" type="search" enterkeyhint="search" autocomplete="off" placeholder="A word from a task, note or chat" aria-label="Search everything" value="${esc(text)}"><div id="q-l" aria-live="polite"></div>`, 'search');
  const input = b.querySelector('#q-t'), out = b.querySelector('#q-l');
  const draw = () => {
    last = input.value;
    const hits = find(S, last);
    if (!last.trim()) { out.innerHTML = '<p class="hint" style="margin-top:12px">Finds open and finished tasks, what you said was in the way, coach chats, check-ups and notes. It works with no internet.</p>'; return; }
    if (!hits.length) { out.innerHTML = '<p class="empty">Nothing has all those words. Try fewer, or a different one.</p>'; return; }
    const when = (x) => (x.kind === 'task' ? [x.state, x.date && x.state === 'open' ? dayLabel(x.date) : x.state !== 'open' && x.at ? dayLabel(ymd(new Date(x.at))) : ''] : [x.at ? dayLabel(ymd(new Date(x.at))) : '']).filter(Boolean).join(' · ');
    out.innerHTML = Object.entries(NAMES).map(([k, l]) => {
      const list = hits.filter((x) => x.kind === k);
      return list.length ? `<h3 class="sec">${l} <small>${list.length}</small></h3><ul class="tl">${list.map((x, i) => { const inner = `<span class="rt">${esc(x.title)}</span><span class="rm">${esc(when(x))}</span>${x.part ? `<span class="step">${esc(x.part)}</span>` : ''}`; return `<li>${k === 'task' || k === 'chat' ? `<button class="rmain" style="width:100%" data-k="${k}" data-i="${i}" data-h="${esc(x.id || '')}">${inner}</button>` : `<div class="rmain">${inner}</div>`}</li>`; }).join('')}</ul>` : '';
    }).join('');
  };
  draw();
  input.oninput = draw;
  input.onkeydown = (e) => { if (e.key === 'Enter') input.blur(); };
  out.onclick = (e) => { const d = e.target.closest('[data-k]')?.dataset; if (!d) return; if (d.k === 'task') openTask(d.h); else { const c = find(S, last).filter((x) => x.kind === 'chat')[+d.i]; const s = openSheet(c.title, `<p class="hint">${esc(c.at ? dayLabel(ymd(new Date(c.at))) : '')}</p><p style="white-space:pre-wrap">${esc(c.text)}</p><div class="foot"><button class="ghost" id="q-b">Back to search</button><button class="btn" id="q-c">Open the coach</button></div>`, 'search'); s.querySelector('#q-b').onclick = () => searchSheet({ openTask, openChat }); s.querySelector('#q-c').onclick = openChat; } };
  input.focus();
}
