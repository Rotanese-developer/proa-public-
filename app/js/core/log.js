// The permanent history log.
//
// Think of it as a bank statement: Proa never edits or erases old lines, it only
// adds new ones. What you see on screen is worked out by reading every line from
// the top. That is why a task, its history and your "what's blocking me" answers
// can't be lost by tapping the wrong button.
//
// One line (an "event"):
//   { id, ts, dev, k, t, a, set, note }
//     id   unique id            ts   time in milliseconds     dev  which device wrote it
//     k    kind of record       t    id of the thing it is about
//     a    what happened (created, postponed, done, letgo, answered …)
//     set  the fields that changed, with their new values
//     note extra facts kept for the history only
//
// This file has no screen or network code, so the phone app and the background
// assistant both use it, and it can be tested on its own.

let lastTs = 0;
let seq = 0;

/** Make one event. Times always move forward, so the order on one device is certain. */
export function makeEvent({ k, t, a, set, note }, dev, now = Date.now()) {
  lastTs = Math.max(now, lastTs + 1);
  seq = (seq + 1) % 1296;
  const id = `${lastTs.toString(36)}-${dev}-${seq.toString(36)}`;
  const e = { id, ts: lastTs, dev, k, t, a };
  if (set && Object.keys(set).length) e.set = set;
  if (note && Object.keys(note).length) e.note = note;
  return e;
}

/** The fields of `next` that differ from `prev`. A field that went away becomes null. */
export function diff(prev = {}, next = {}) {
  const set = {};
  for (const key of new Set([...Object.keys(prev), ...Object.keys(next)])) {
    if (key === 'id' || key[0] === '_') continue;
    const before = prev[key] === undefined ? null : prev[key];
    const after = next[key] === undefined ? null : next[key];
    if (JSON.stringify(before) !== JSON.stringify(after)) set[key] = after;
  }
  return set;
}

export const byOrder = (x, y) => x.ts - y.ts || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0);

const isEvent = (e) => !!e && typeof e.id === 'string' && Number.isFinite(e.ts) && typeof e.k === 'string' && typeof e.t === 'string';

/** Read the whole log and work out how everything stands now. */
export function fold(events) {
  const seen = new Set();
  const list = events.filter((e) => isEvent(e) && !seen.has(e.id) && seen.add(e.id)).sort(byOrder);
  const box = { task: new Map(), day: new Map(), win: new Map(), focus: new Map(), chat: new Map(), weekly: new Map() };
  const settings = {};
  const history = new Map();

  for (const e of list) {
    if (e.k === 'settings') { Object.assign(settings, e.set); continue; }
    const m = box[e.k];
    if (!m) continue; // a kind from a newer version of Proa: kept in the log, not shown
    const cur = m.get(e.t) || { id: e.t };
    m.set(e.t, Object.assign(cur, e.set));
    if (e.k === 'task') {
      if (!history.has(e.t)) history.set(e.t, []);
      history.get(e.t).push(e);
    }
  }

  const days = {};
  const day = (d) => days[d] || (days[d] = { date: d, wins: [], blockers: [], planned: false, wrapped: false, focus: 0, park: '' });
  for (const [d, v] of box.day) Object.assign(day(d), v, { date: d });
  for (const [id, w] of box.win) if (!w.gone && w.day) day(w.day).wins.push({ ...w, win: id });
  for (const f of box.focus.values()) if (f.day) day(f.day).focus += f.min || 0;

  return {
    tasks: [...box.task.values()].filter((t) => t.title),
    days,
    settings,
    chat: [...box.chat.values()].filter((c) => c.c),
    weekly: [...box.weekly.values()],
    history,
  };
}

// ---- log files -------------------------------------------------------------
// Each device writes its own file per day, so two devices never fight over one file.

export const eventPath = (e) => {
  const d = new Date(e.ts).toISOString().slice(0, 10);
  return `events/${d.slice(0, 4)}/${d.slice(5, 7)}/${d}.${String(e.dev).replace(/[^\w-]/g, '')}.jsonl`;
};
export const isEventPath = (p) => /^events\/\d{4}\/\d{2}\/[\w.-]+\.jsonl$/.test(p);

export const toLines = (events) =>
  [...events].sort(byOrder).map(({ p, ...e }) => JSON.stringify(e)).join('\n') + '\n';

/** Read a log file. A damaged line is skipped and counted, never fatal. */
export function fromLines(text) {
  const events = [];
  let bad = 0;
  for (const line of String(text).split('\n')) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line);
      if (isEvent(e)) events.push(e);
      else bad++;
    } catch { bad++; }
  }
  return { events, bad };
}
