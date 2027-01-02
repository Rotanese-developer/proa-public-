// Decides which alerts exist, when they fire and what they say.
// Used in three places: the background assistant (sends them), the phone app (shows
// what is coming up) and the Apple Reminders hand-off (for alerts with no internet).

import { ymd, parseYmd, addDays, toMin, fromMin, fmtTime } from './parse.js';
import { after } from './day.js';
import { DEFAULTS, isOpen, stage, sections, wrapDue, weekKey } from './rules.js';
import { patternLine } from './blockers.js';

const MIN = 60000;
const at = (day, hhmm) => { const d = parseYmd(day); d.setHours(0, toMin(hhmm), 0, 0); return +d; };

/** Should this task alert you when Proa is closed? 'on' and 'off' are your own choice. */
export function alertOn(t) {
  if (t.alert === 'on') return true;
  if (t.alert === 'off') return false;
  return !!(t.deadline || t.urgent || t.time || t.kind === 'event' || (t.must && t.must === t.date));
}

/**
 * Keep an alert inside the allowed hours.
 * Too early or too late in the day moves to when alerts open again, unless that would be
 * after the thing itself has started. Then it goes out the evening before instead.
 */
export function intoWindow(ms, thingMs, s = DEFAULTS) {
  const d = new Date(ms), day = ymd(d), m = d.getHours() * 60 + d.getMinutes();
  const from = toMin(s.alertFrom), to = toMin(s.alertTo);
  if (m >= from && m <= to) return ms;
  const opens = at(m < from ? day : ymd(addDays(d, 1)), s.alertFrom);
  if (!thingMs || opens <= thingMs - 5 * MIN) return opens;
  return at(m < from ? ymd(addDays(d, -1)) : day, fromMin(to - 30));
}

/** Days a task falls on between two dates (repeating tasks fall on several). */
function occurrences(t, first, last) {
  const out = [];
  if (!t.date) return out;
  let d = t.date;
  for (let i = 0; i < 400 && d <= last; i++) {
    if (d >= first) out.push(d);
    if (!t.repeat) break;
    d = after(t, d);
  }
  return out;
}

const start = (t) => (t.firstStep ? `Start with: ${t.firstStep}` : t.cue ? t.cue : '');

/** Alerts that belong to one task: deadlines, timed tasks, events, urgent things. */
export function taskAlerts(state, fromMs, toMs) {
  const s = { ...DEFAULTS, ...state.settings };
  const out = [];
  const first = ymd(new Date(fromMs - 86400000)), last = ymd(addDays(new Date(toMs), 2));
  for (const t of state.tasks) {
    if (!isOpen(t) || t.quiet || !alertOn(t)) continue;
    for (const day of occurrences(t, first, last)) {
      const thing = t.time ? at(day, t.time) : null;
      const url = `#/t/${t.id}`;
      const add = (slot, ms, title, body, until) => {
        const when = intoWindow(ms, thing, s);
        out.push({ key: `${slot}:${t.id}:${day}:${t.time || ''}`, slot, id: t.id, at: when, thing, until: thing && slot !== 'time' ? Math.min(Math.max(until, when + 60 * MIN), thing + 10 * MIN) : Math.max(until, when + 60 * MIN), title, body, url, urgent: true, name: t.title, clock: t.time });
      };
      // An evening-before alert must name the day, or "8 AM" would be read as today.
      const label = (ms) => (ymd(new Date(intoWindow(ms, thing, s))) < day ? 'tomorrow ' : '') + fmtTime(t.time);
      if (t.kind === 'event') {
        if (thing) add('event', thing - 30 * MIN, `${t.title} at ${label(thing - 30 * MIN)}`, t.notes ? t.notes.slice(0, 120) : 'Starts soon.', thing + 10 * MIN);
        continue;
      }
      if (t.deadline) {
        const eve = at(ymd(addDays(parseYmd(day), -1)), '18:00');
        add('eve', eve, `Due tomorrow${t.time ? ' at ' + fmtTime(t.time) : ''}: ${t.title}`, start(t) || 'What is the first small piece you could finish tonight?', at(ymd(addDays(parseYmd(day), -1)), s.alertTo));
        if (thing) add('due', thing - 120 * MIN, `Due at ${label(thing - 120 * MIN)}: ${t.title}`, start(t) || 'Two hours left. Pick the part that matters most.', thing);
        else add('due', at(day, '09:00'), `Due today: ${t.title}`, start(t) || 'Give it a time now, before the day fills up.', at(day, s.alertTo));
      } else if (thing) {
        add('time', thing - 10 * MIN, `${label(thing - 10 * MIN)}: ${t.title}`, start(t) || 'Ready to start? Five minutes counts.', thing + 180 * MIN);
      } else {
        add('day', at(day, '09:00'), `${t.urgent ? 'Urgent today' : 'For today'}: ${t.title}`, start(t) || 'Give it a time now, before the day fills up.', at(day, s.alertTo));
      }
    }
  }
  return out.filter((a) => a.at >= fromMs && a.at <= toMs).sort((a, b) => a.at - b.at);
}

const names = (list, n = 3) => list.slice(0, n).map((t) => t.title).join(' · ') + (list.length > n ? ` · +${list.length - n} more` : '');

/** The few daily check-ins: morning list, one midday nudge, and an evening review. */
export function dailyAlerts(state, now) {
  const s = { ...DEFAULTS, ...state.settings };
  const day = ymd(now), out = [];
  const add = (slot, time, title, body, url, until) => out.push({ key: `${slot}:${day}`, slot, at: intoWindow(at(day, time), null, s), until, title, body, url });
  const { due, stuck, review } = sections(state, now);
  const todo = due.filter((t) => t.kind !== 'event');

  if (due.length || stuck.length) {
    const bits = [];
    if (due.length) bits.push(names(due));
    if (stuck.length) bits.push(`${stuck.length} waiting for a decision`);
    add('digest', s.digestAt, due.length ? `Today: ${due.length} ${due.length === 1 ? 'thing' : 'things'}` : 'Nothing set for today yet', bits.join('. '), '#/today', at(day, '11:00'));
  }

  // Midday: one thing only, the most useful one.
  const slipping = [...stuck, ...todo].filter((t) => stage(t, s));
  const stuckOne = slipping.find((t) => stage(t, s) === 'decide') || slipping[0];
  const next = todo.find((t) => t.must === day) || todo.find((t) => !t.time);
  const checkupDay = now.getDay() === s.weeklyDay;
  if (checkupDay) {
    // Claude's check-up is at noon on this day, so a midday nudge would only be noise.
  } else if (stuckOne) {
    const decide = stage(stuckOne, s) === 'decide';
    add('midday', s.middayAt, decide ? `Keep it or let it go? ${stuckOne.title}` : `What's in the way of “${stuckOne.title}”?`,
      decide ? 'Today, later, or drop it. Any answer is a good answer.' : patternLine(stuckOne, state.history.get(stuckOne.id)), `#/t/${stuckOne.id}/why`, at(day, '14:30'));
  } else if (next) {
    add('midday', s.middayAt, `Next: ${next.title}`, start(next) || 'Pick a first step that takes 5 minutes.', `#/t/${next.id}`, at(day, '14:30'));
  }

  // Claude asks at noon. This is only the safety net, five hours later, if that was missed.
  const weekly = checkupDay && !state.weekly.some((w) => w.id === weekKey(now, s) && w.done);
  if (weekly) add('weekly', fromMin(Math.min(toMin(s.weeklyAt) + 300, toMin(s.alertTo) - 30)), 'Your Sunday check-up is still open', 'Ten minutes, here or with Claude. Did last week go the way you said?', '#/weekly', at(day, s.alertTo));
  else if (wrapDue(state.days, now, s)) {
    const wish = review.filter((r) => r.type === 'wish').length;
    add('wrap', s.wrapAt, 'Close the last two days', `Decide what is left and set tomorrow's first step.${wish ? ` ${wish} saved ${wish === 1 ? 'item is' : 'items are'} ready for a “still want this?” check.` : ''}`, '#/wrap', at(day, s.alertTo));
  }
  return out;
}

/**
 * What the assistant should send right now.
 * It runs about every 20 minutes and can start late, so it looks a little ahead
 * (a bit early beats too late) and still sends anything recent that was missed.
 */
export function dueAlerts(state, now, sent = {}, aheadMin = 12) {
  const t = +now;
  const m = now.getHours() * 60 + now.getMinutes();
  const s = { ...DEFAULTS, ...state.settings };
  if (m < toMin(s.alertFrom) - 1 || m > toMin(s.alertTo)) return [];
  const all = [...taskAlerts(state, t - 4 * 3600000, t + aheadMin * MIN), ...dailyAlerts(state, now)];
  const ready = all.filter((a) => a.at <= t + aheadMin * MIN && a.until > t && !sent[a.key]);
  // If one task has two alerts ready (for example after a missed run), only the later one is useful.
  return ready.filter((a, i) => !(a.id && ready.some((b, j) => j !== i && b.id === a.id && (b.at > a.at || (b.at === a.at && j > i)))))
    // GitHub often starts the assistant late. "9:20 AM: Essay" arriving at 11:10 would look like a mistake, so say what is true now.
    .map((a) => (a.slot === 'time' && t - a.thing > 20 * MIN ? { ...a, title: `Still to do: ${a.name}`, body: `It was set for ${fmtTime(a.clock)}. Start it, or give it a new time.` } : a));
}

/** Many alerts at once become one, so your phone does not buzz six times. */
export function bundle(list) {
  if (list.length <= 3) return list.map((a) => ({ ...a, keys: [a.key] }));
  return [{ keys: list.map((a) => a.key), title: `${list.length} things need you`, body: list.slice(0, 4).map((a) => a.title).join(' · '), url: '#/today', urgent: list.some((a) => a.urgent) }];
}

/** The list handed to Apple Reminders. Those alarms live on the phone and need no internet. */
export function reminderList(state, now, days = 14, max = 40) {
  return taskAlerts(state, +now, +addDays(now, days)).slice(0, max);
}
