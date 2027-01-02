// Proa's rules: what counts as postponing, when to ask, and when things come up for review.
// No screen or network code here, so every rule can be tested.

import { ymd, parseYmd, addDays, toMin } from './parse.js';
import { isOver, current } from './day.js';

/** Default settings. Everything here can be changed in Settings. */
export const DEFAULTS = {
  name: '',
  start: '06:00', end: '21:30',            // your day, used for "open time left"
  alertFrom: '06:00', alertTo: '21:00',    // alerts are only sent between these times
  digestAt: '06:30', middayAt: '12:30', wrapAt: '20:00', weeklyAt: '12:00',
  wrapEvery: 2,                            // wrap-up reminder every 2 days
  weeklyDay: 0,                            // 0 = Sunday
  reviewFirst: 14, reviewEvery: 32,        // purchases and videos
  askAfter: 2, decideAfter: 4,             // postponements
  snooze: 10, onboarded: false, tz: '', appUrl: '',
};

export const isOpen = (t) => !t.done && !t.gone;
const DAY = 86400000;

// ---- postponing ------------------------------------------------------------

/**
 * How many times a task was really put off.
 * Moving it to another day counts as 1. A snooze of 30 minutes or more counts as 1.
 * Short snoozes count 1 for every 3, so one 10-minute snooze is not treated as avoiding it.
 */
export function pushed(t) {
  const short = Math.min(t.short || 0, t.snoozes || 0);
  return (t.moved || 0) + ((t.snoozes || 0) - short) + Math.floor(short / 3);
}

/** Postponements since the last decision ("keep it", "do it today" …). */
export const pushedSince = (t) => Math.max(0, pushed(t) - (t.base || 0));

/** null, 'ask' (find the blocker) or 'decide' (should this stay active?). */
export function stage(t, s = DEFAULTS) {
  if (!isOpen(t) || t.kind === 'event') return null;
  const n = pushedSince(t);
  if (n >= s.decideAfter) return 'decide';
  if (n >= s.askAfter && !t.answer) return 'ask';
  return null;
}

// ---- reviews ---------------------------------------------------------------

export const isWish = (t) => t.kind === 'buy' || t.kind === 'watch';

/** The day a saved purchase or video should come back for a "still want this?" check. */
export function nextReview(t, s = DEFAULTS) {
  if (!isWish(t) || !isOpen(t) || t.date) return null;
  if (!t.reviewedAt) return ymd(new Date((t.created || 0) + s.reviewFirst * DAY));
  return ymd(new Date(t.reviewedAt + s.reviewEvery * DAY));
}
export const reviewDue = (t, now, s = DEFAULTS) => { const d = nextReview(t, s); return !!d && d <= ymd(now); };

/** Is a wrap-up due today? True when the last one was `wrapEvery` or more days ago. */
export function wrapDue(days, now, s = DEFAULTS) {
  for (let i = 0; i < s.wrapEvery; i++) if (days[ymd(addDays(now, -i))]?.wrapped) return false;
  return true;
}

/** The date of this week's review day (today, or the most recent one). */
export function weekKey(now, s = DEFAULTS) {
  return ymd(addDays(now, -((now.getDay() - s.weeklyDay + 7) % 7)));
}
/** Sunday check-up: opens at noon and waits up to 2 days. */
export function weeklyDue(weekly, now, s = DEFAULTS, tasks = null) {
  // Nothing to look back on yet: wait until Proa has been used for a few days.
  if (tasks && !tasks.some((t) => now - (t.created || 0) > 3 * DAY)) return false;
  const key = weekKey(now, s);
  if (weekly.some((w) => w.id === key && w.done)) return false;
  const opens = parseYmd(key);
  opens.setMinutes(toMin(s.weeklyAt));
  return now >= opens && now - parseYmd(key) < 3 * DAY;
}

// ---- the three home sections -------------------------------------------------

const byTime = (a, b) => (a.time || '99').localeCompare(b.time || '99') || (a.created || 0) - (b.created || 0);

export function sections(state, now) {
  const s = { ...DEFAULTS, ...state.settings };
  const today = ymd(now);
  const open = state.tasks.filter(isOpen).map((t) => current(t, now));
  const rank = (t) => (t.must === today ? 0 : t.urgent ? 1 : t.deadline ? 2 : 3);

  const due = open.filter((t) => t.date === today && !isOver(t, now)).sort((a, b) => rank(a) - rank(b) || byTime(a, b));

  const overdue = open.filter((t) => t.kind !== 'event' && t.date && t.date < today);
  const stalled = open.filter((t) => t.kind !== 'event' && !(t.date && t.date <= today) && !t.quiet && stage(t, s));
  const weight = (t) => (stage(t, s) === 'decide' ? 4 : 0) + (t.deadline || t.urgent ? 2 : 0) + (stage(t, s) === 'ask' ? 1 : 0);
  const stuck = [...overdue, ...stalled].sort((a, b) => weight(b) - weight(a) || (a.date || '9').localeCompare(b.date || '9'));

  const review = [];
  if (weeklyDue(state.weekly, now, s, state.tasks)) review.push({ type: 'weekly' });
  else if (wrapDue(state.days, now, s) && now.getHours() * 60 + now.getMinutes() >= toMin(s.wrapAt) - 180) review.push({ type: 'wrap' });
  for (const t of open) if (t.src === 'inbox' && !t.seen) review.push({ type: 'inbox', id: t.id });
  for (const t of open) if (reviewDue(t, now, s) && !(t.src === 'inbox' && !t.seen)) review.push({ type: 'wish', id: t.id });
  return { due, stuck, review };
}

/** Which blockers came up most in the last `n` days: from answers and from wrap-ups. */
export function blockerCounts(state, now, n = 14) {
  const since = +now - n * DAY;
  const c = {};
  for (const list of state.history.values())
    for (const e of list) if (e.a === 'answered' && e.ts >= since && e.note?.blocker) c[e.note.blocker] = (c[e.note.blocker] || 0) + 1;
  for (let i = 0; i < n; i++) for (const k of state.days[ymd(addDays(now, -i))]?.blockers || []) c[k] = (c[k] || 0) + 1;
  return Object.entries(c).sort((a, b) => b[1] - a[1]);
}

/** Every date and time a task has been set for, oldest first. Used to spot patterns. */
export function slots(events = []) {
  const out = [];
  let date = null, time = null;
  for (const e of events) {
    if (!e.set) continue;
    const had = date + '|' + time;
    if ('date' in e.set) date = e.set.date;
    if ('time' in e.set) time = e.set.time;
    if (date && date + '|' + time !== had) out.push({ date, time });
  }
  return out;
}
