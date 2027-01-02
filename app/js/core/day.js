// What a day looks like: what falls on it, what clashes, where the gaps are, and holidays.
// No screen code here. The phone and the background assistant both use it.

import { ymd, parseYmd, addDays, nextDate, monthDay, toMin } from './parse.js';

const open = (t) => !t.done && !t.gone;
export const lengthOf = (t) => t.est || (t.kind === 'event' ? 60 : 30);

/** The next date of a repeating thing after `d`. A monthly one on the 31st comes back to the 31st after February. */
export const after = (t, d) => nextDate({ ...t, date: d, dom: monthDay(t) }, parseYmd(d));
/** Does a repeating task or event fall on this day? */
export function fallsOn(t, day) {
  if (!t.date || !day || t.date > day) return false;
  if (t.date === day) return true;
  if (!t.repeat) return false;
  for (let d = t.date, i = 0; i < 800 && d <= day; i++) { if (d === day) return true; d = after(t, d); }
  return false;
}
/** When something ends, in milliseconds. Something at 11 PM for 3 hours ends the next day. */
const endOf = (t, day) => +parseYmd(day) + (t.time ? toMin(t.time) + lengthOf(t) : 1440) * 60000;
/** An event that has already ended. Events are never "overdue": they are simply over. */
export const isOver = (t, now) => t.kind === 'event' && !!t.date && endOf(t, t.date) <= +now;

/** A repeating event whose day has passed, seen on its next day. Nothing is saved, so it is safe to use offline. */
export function current(t, now) {
  const today = ymd(now);
  if (t.kind !== 'event' || !t.repeat || !t.date || t.date >= today || !isOver(t, now)) return t;
  let d = t.date;
  for (let i = 0; i < 800 && d < today; i++) d = after(t, d);
  return { ...t, date: d, dom: monthDay(t) };
}

/**
 * Events from earlier days that have ended. A repeating one moves to its next day; a single one is
 * filed in the history. Returns the changes to make, so nothing happens in secret.
 */
export function pastEvents(tasks, now) {
  const today = ymd(now), out = [];
  for (const t of tasks) {
    if (!open(t) || t.kind !== 'event' || !t.date || t.date >= today || !isOver(t, now)) continue;
    if (t.repeat) { const n = current(t, now); out.push({ id: t.id, set: { date: n.date, ack: null, ...(t.repeat === 'monthly' ? { dom: n.dom } : {}) }, action: 'repeated' }); }
    else out.push({ id: t.id, set: { done: true, doneAt: endOf(t, t.date) }, action: 'ended' });
  }
  return out;
}

/**
 * Everything with a time on a day, in order. A deadline's time is when it is due, not time you spend,
 * so it takes no space. Something that started late the evening before also takes up the early hours.
 */
export function timed(tasks, day) {
  const list = tasks.filter((t) => open(t) && t.time), before = ymd(addDays(parseYmd(day), -1));
  const on = list.filter((t) => fallsOn(t, day)).map((t) => { const a = toMin(t.time); return { t, a, b: t.deadline ? a : Math.min(1440, a + lengthOf(t)) }; });
  const spill = list.filter((t) => !t.deadline && toMin(t.time) + lengthOf(t) > 1440 && fallsOn(t, before)).map((t) => ({ t, a: 0, b: Math.min(1440, toMin(t.time) + lengthOf(t) - 1440), early: true }));
  return [...spill, ...on].sort((x, y) => x.a - y.a || x.b - y.b);
}

/** Pairs that overlap on a day: [first, second, the minute they start to overlap, do they start together]. */
export function clashes(tasks, day, fromMin = 0) {
  const list = timed(tasks, day).filter((x) => x.b > x.a && x.b > fromMin), out = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length && list[j].a < list[i].b; j++) out.push([list[i].t, list[j].t, list[j].a, list[i].a === list[j].a]);
  return out;
}

/** The day as blocks and gaps, for the timeline. Things that overlap share one block. */
export function blocks(tasks, day, { start, end, now = -1, minGap = 20 }) {
  const out = [];
  let at = Math.max(start, now);
  for (const x of timed(tasks, day)) {
    const last = out.at(-1);
    if (last?.items && x.a < last.b) { last.items.push(x); last.b = Math.max(last.b, x.b); at = Math.max(at, last.b); continue; }
    if (x.a - at >= minGap) out.push({ gap: true, a: at, b: x.a });
    out.push({ items: [x], a: x.a, b: x.b });
    at = Math.max(at, x.b);
  }
  if (end - at >= minGap) out.push({ gap: true, a: at, b: end });
  return out;
}

/** Reads the holiday list from your private repository. Anything odd in it is left out. */
export function readHolidays(text) {
  try {
    const j = JSON.parse(text);
    return (Array.isArray(j.holidays) ? j.holidays : []).filter((h) => h && /^\d{4}-\d{2}-\d{2}$/.test(h.date) && typeof h.name === 'string')
      .map((h) => ({ date: h.date, name: h.name.slice(0, 80), who: (Array.isArray(h.who) ? h.who : []).filter((w) => typeof w === 'string').map((w) => w.slice(0, 20)).join(' and '), real: /^\d{4}-\d{2}-\d{2}$/.test(h.for_date) ? h.for_date : '' })).sort((a, b) => a.date.localeCompare(b.date));
  } catch { return []; }
}
/** Guam and Saipan share one clock, so moving between those names is not a change. */
export function sameClock(a, b, now = Date.now()) {
  if (a === b) return true;
  try { const f = (tz, ms) => new Date(ms).toLocaleString('en-US', { timeZone: tz }); return [0, 91, 182, 273].every((d) => f(a, now + d * 86400000) === f(b, now + d * 86400000)); } catch { return false; }
}
