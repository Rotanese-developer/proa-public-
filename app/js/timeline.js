// The day as time blocks: what is set, what is at the same time, and where the gaps are.

import { S, getT, patch, letGo, todayStr } from './store.js';
import { open, newTask, byTime } from './actions.js';
import { blocks, clashes, fallsOn, isOver, lengthOf } from './core/day.js';
import { toMin, fromMin, fmtTime, fmtDur } from './core/parse.js';
import { openSheet, closeSheet, esc, toast, nowMin, dayLabel } from './ui.js';

/** Everything on a day. Repeating things are shown on their later days too. */
export const onDay = (day) => open().filter((t) => fallsOn(t, day) && !(day === todayStr() && isOver(t, new Date()))).sort(byTime);
export const clashText = (day) => clashes(S.tasks, day, day === todayStr() ? nowMin() : 0).map(([a, b, at, together]) => ({
  text: together ? `“${a.title}” and “${b.title}” are both set for ${fmtTime(fromMin(at))}.` : `“${b.title}” starts at ${fmtTime(fromMin(at))}, before “${a.title}” is over.`,
  id: a.kind === 'event' ? b.id : a.id, ids: [a.id, b.id], key: [day, ...[a, b].map((t) => t.id + '@' + t.time).sort()].join('|'),
}));

/** `loose`: how many things on this day have no time yet. They are listed under the timeline. */
export function timeline(day, loose = 0) {
  const today = day === todayStr(), now = today ? nowMin() : -1, start = toMin(S.settings.start), end = Math.max(toMin(S.settings.end), start + 60);
  const tall = (min, low, high) => Math.round(Math.max(low, Math.min(high, min * 0.75)));
  let line = today && now >= start && now < end;
  const mark = () => { line = false; return `<li class="tnow" aria-label="Now"><span>${fmtTime(fromMin(now))}</span></li>`; };
  const h = blocks(S.tasks, day, { start, end, now }).map((x) => {
    const before = line && x.a >= now ? mark() : '';
    if (x.gap) return before + `<li class="tgap"><span class="tt">${fmtTime(fromMin(x.a))}</span><button data-act="gap" data-a="${x.a}" data-b="${x.b}" data-d="${day}" style="min-height:${tall(x.b - x.a, 44, 96)}px">Free ${fmtDur(x.b - x.a)}<small>Tap to put something here</small></button></li>`;
    const many = x.items.filter((i) => !i.t.deadline).length > 1, past = today && x.b <= now;
    return before + `<li class="tblk ${many ? 'same' : ''} ${past ? 'ended' : ''}"><span class="tt">${fmtTime(fromMin(x.a))}</span><div>${many ? '<p class="tsame">At the same time</p>' : ''}${x.items.map(({ t, early }) => `<button class="tb ${t.kind === 'event' ? 'ev' : ''} ${t.must === day ? 'must' : ''}" data-act="open" data-id="${esc(t.id)}" style="min-height:${tall(t.deadline ? 0 : lengthOf(t), 48, 120)}px"><b>${esc(t.title)}</b><small>${t.deadline ? `Due ${fmtTime(t.time)}` : `${fmtTime(t.time)} to ${fmtTime(fromMin((toMin(t.time) + lengthOf(t)) % 1440))}`}${early ? ' · from the evening before' : t.date !== day ? ' · repeats' : ''}</small></button>`).join('')}</div></li>`;
  }).join('');
  return `<ol class="tline" aria-label="Timeline for ${esc(dayLabel(day))}">${h}${line ? mark() : ''}</ol>${loose ? `<h3 class="sec">No time yet <small>${loose}</small></h3><p class="hint">Tap a free gap above to give one of these a time.</p>` : ''}`;
}

/** Tapping a gap: put a task without a time there, or add something new. */
export function fillGap(day, a, b, addNew) {
  const loose = onDay(day).filter((t) => !t.time && t.date === day), at = fromMin(Math.min(1439, Math.ceil(a / 5) * 5)), room = b - toMin(at);
  const s = openSheet(`${dayLabel(day)}, from ${fmtTime(at)}`, `<p class="hint">This gap is ${fmtDur(room)} long.</p>${loose.map((t) => `<button class="big" data-p="${esc(t.id)}">${esc(t.title)}<small>${t.deadline ? 'Adds “Work on” time. The due date stays. ' : ''}About ${fmtDur(lengthOf(t))}${lengthOf(t) > room ? '. Longer than this gap' : ''}</small></button>`).join('')}<button class="big" data-p="">Add something new<small>At ${fmtTime(at)}</small></button>`, 'gap');
  s.onclick = (e) => {
    const p = e.target.closest('[data-p]')?.dataset.p;
    if (p === undefined) return;
    closeSheet();
    if (!p) { addNew(at); return; }
    const t = getT(p), before = t?.time || null;
    if (!t) return;
    // A deadline's time is when it is due. Working on it is a separate thing.
    if (t.deadline) { const w = newTask({ title: `Work on: ${t.title}`, date: day, time: at, est: t.est }); toast(`Added “${w.title}” at ${fmtTime(at)}.`, () => letGo(w.id, 'added by mistake')); return; }
    patch(p, { time: at, snooze: null }, 'planned');
    toast(`Set for ${fmtTime(at)}.`, () => patch(p, { time: before }, 'undone'));
  };
}
