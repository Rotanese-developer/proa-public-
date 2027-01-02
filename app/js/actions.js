// Things you can do to a task, and the small calculations the screens share.

import { S, saveTask, patch, getT, letGo, bringBack, addWin, removeWin, newFields, uid, clone, batch, todayStr } from './store.js';
import { ymd, parseYmd, addDays, toMin, fmtDur, nextDate, monthDay } from './core/parse.js';
import { isOpen, stage, blockerCounts } from './core/rules.js';
import { fallsOn, pastEvents, current } from './core/day.js';
import { blockerLabel, TIPS } from './core/blockers.js';
import { toast, pl, dayLabel, nowMin } from './ui.js';
import { askWhy, askDecide } from './why.js';

// ---- looking things up ---------------------------------------------------------

export const open = () => { const now = new Date(); return S.tasks.filter(isOpen).map((t) => current(t, now)); };
export const byTime = (a, b) => (a.time || '99').localeCompare(b.time || '99') || (a.created || 0) - (b.created || 0);
export const wins = (d) => S.days[d]?.wins || [];

/** How long things really take you, compared with your guess (from finished, timed tasks). */
export function pace() {
  const all = Object.values(S.days).flatMap((d) => d.wins).filter((w) => w.est > 0 && w.actual > 0).sort((a, b) => a.at - b.at).slice(-20);
  if (all.length < 3) return null;
  const guess = all.reduce((n, w) => n + w.est, 0), real = all.reduce((n, w) => n + w.actual, 0);
  return { r: real / guess, n: all.length };
}
export const padding = () => { const p = pace(); return p ? Math.max(1, Math.min(p.r, 2.5)) : 1; };

/** Open time on a day against what its list needs. */
export function load(date) {
  const s = toMin(S.settings.start), e = toMin(S.settings.end), isToday = date === todayStr();
  const from = isToday ? Math.max(s, nowMin()) : s;
  const items = open().filter((t) => t.date === date || (!isToday && fallsOn(t, date)));
  let fixed = 0;
  for (const t of items) if (t.kind === 'event' && t.time) { const a = toMin(t.time); fixed += Math.max(0, Math.min(a + (t.est || 60), e) - Math.max(a, from)); }
  const free = Math.max(0, e - from - fixed);
  const need = Math.round(items.filter((t) => t.kind !== 'event' && !(isToday && t.time && toMin(t.time) + (t.est || 30) <= from)).reduce((n, t) => n + (t.est || 30) * padding(), 0));
  return { free, need, over: need - free };
}

export function dueNow() {
  const t = todayStr(), m = nowMin(), ms = Date.now();
  return open().filter((x) => {
    if (!x.date || !x.time) return false;
    if (x.kind === 'event') { const a = toMin(x.time); return x.date === t && x.ack !== t && m >= a - 10 && m <= a + 15; }
    if (x.snooze && x.snooze > ms) return false;
    return x.date < t || (x.date === t && toMin(x.time) <= m);
  }).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}
export function pickNext() {
  const t = todayStr(), m = nowMin();
  const due = dueNow().filter((x) => x.kind !== 'event');
  if (due.length) return due[0];
  const o = open().filter((x) => x.kind !== 'event' && x.date && x.date <= t);
  const must = o.filter((x) => x.must === t).sort(byTime);
  if (must.length) return must.find((x) => !x.time || toMin(x.time) <= m + 30) || must[0];
  // A deadline later today beats loose tasks: the time to work on it is before it is due.
  const deadline = o.filter((x) => x.deadline && x.date === t).sort(byTime)[0];
  if (deadline) return deadline;
  const any = o.filter((x) => x.date === t && !x.time);
  return any.find((x) => x.urgent) || any[0] || o.filter((x) => x.date < t)[0] || o.filter((x) => x.time && toMin(x.time) > m).sort(byTime)[0] || null;
}
export function topBlocker() {
  const [best] = blockerCounts(S, new Date(), 14);
  return best && best[1] >= 3 ? { k: best[0], n: best[1], l: blockerLabel(best[0]), tip: TIPS[best[0]] || TIPS.other } : null;
}

// ---- doing things -----------------------------------------------------------------

/** Are there events from earlier days still to tidy? */
export const untidy = () => pastEvents(S.tasks, new Date()).length > 0;
/**
 * Tidies events from earlier days: repeating ones move to their next day, single ones go to the history.
 * They are not counted as wins. Only call it when this device has the newest changes, or it could
 * overwrite something you moved on the other one. Until then the screens use `current()`.
 */
export function tidyEvents() {
  const list = pastEvents(S.tasks, new Date());
  if (list.length) batch(() => { for (const c of list) patch(c.id, c.set, c.action); });
  return list.length;
}

export function newTask(p, defaultDate = null) {
  const { ...rest } = p;
  for (const k of Object.keys(rest)) if (rest[k] === undefined) delete rest[k];
  const t = { ...newFields(), ...rest, id: uid(), title: String(p.title || 'Untitled').slice(0, 300) };
  if (!t.date && t.kind !== 'buy' && t.kind !== 'watch') t.date = defaultDate;
  if (t.repeat && !t.date) t.date = todayStr();
  return saveTask(t, 'created');
}

/** Move a task to a day (or to Later with null). Counts as postponing when its day had come. */
export function setDate(id, date, keepTime = true) {
  const t = getT(id);
  if (!t || t.date === date) return t;
  const slipped = !!t.date && t.date <= todayStr() && t.kind !== 'event';
  return patch(id, { date, time: date && keepTime ? t.time : null, must: null, snooze: null, quiet: null, moved: (t.moved || 0) + (slipped ? 1 : 0) }, slipped ? 'postponed' : 'planned');
}

/** After a postponement: ask what is in the way (2 times) or whether to keep it (4 times). */
export function checkIn(id) {
  const s = stage(getT(id) || { done: true }, S.settings);
  if (s) setTimeout(() => (s === 'decide' ? askDecide(id) : askWhy(id)), 450);
  return !!s;
}
export function postpone(id, date) {
  const before = clone(getT(id));
  const t = setDate(id, date);
  const undo = () => saveTask({ ...clone(getT(id)), ...before, snooze: before.snooze || null, quiet: before.quiet || null }, 'undone');
  if (!checkIn(id)) toast(date ? `Moved to ${dayLabel(date).toLowerCase()}.` : 'Moved to Later.', undo);
  return t;
}
export function snooze(id, min) {
  const t = getT(id);
  patch(id, { snooze: Date.now() + min * 60000, snoozes: (t.snoozes || 0) + 1, short: (t.short || 0) + (min < 30 ? 1 : 0) }, 'snoozed', { min });
  if (!checkIn(id)) toast(`Snoozed ${fmtDur(min)}. It will come back.`);
}

export function complete(id) {
  const prev = clone(getT(id));
  const win = addWin(prev);
  const undo = () => batch(() => { removeWin(win); saveTask({ ...clone(getT(id)), ...prev, doneAt: null }, 'undone'); });
  if (prev.repeat) {
    const date = nextDate(prev);
    patch(id, { date, ...(prev.repeat === 'monthly' ? { dom: monthDay(prev) } : {}), snooze: null, snoozes: 0, short: 0, moved: 0, base: 0, answer: null, actual: 0, must: null, ack: null, steps: (prev.steps || []).map((s) => ({ ...s, done: false })) }, 'done');
    toast(`Done. Next one: ${dayLabel(date).toLowerCase()}.`, undo);
  } else {
    patch(id, { done: true, doneAt: Date.now() }, 'done');
    toast(`Done. ${pl(wins(todayStr()).length, 'win')} today.`, undo);
  }
}
export function toggle(id) {
  const t = getT(id);
  if (!t.done) { complete(id); return; }
  const w = Object.values(S.days).flatMap((d) => d.wins).filter((x) => x.id === id).sort((a, b) => b.at - a.at)[0];
  batch(() => { if (w) removeWin(w.win); patch(id, { done: false, doneAt: null }, 'undone'); });
}
export function release(id, why = '') {
  letGo(id, why);
  toast('Let go. It stays in your history.', () => bringBack(id));
}

/** Slide flexible tasks to tomorrow until today fits. Planning ahead, so not a postponement. */
export function lighten() {
  const date = todayStr(), L = load(date);
  if (L.over <= 0) { toast('Today already fits.'); return; }
  let need = L.over;
  const movable = open().filter((t) => t.date === date && t.kind !== 'event' && t.must !== date && !t.time && !t.deadline && !t.urgent).sort((a, b) => (b.flex ? 1 : 0) - (a.flex ? 1 : 0) || (b.est || 30) - (a.est || 30));
  const moved = [];
  for (const t of movable) { if (need <= 0) break; moved.push(t.id); need -= (t.est || 30) * padding(); }
  if (!moved.length) { toast('Only must-dos, deadlines and timed items are left. Make one smaller, or move it yourself.'); return; }
  const target = ymd(addDays(parseYmd(date), 1));
  batch(() => moved.forEach((id) => patch(id, { date: target }, 'planned', { why: 'today was too full' })));
  toast(`Moved ${pl(moved.length, 'task')} to tomorrow.`, () => batch(() => moved.forEach((id) => patch(id, { date }, 'undone'))));
}
