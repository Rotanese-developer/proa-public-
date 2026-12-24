// The inbox: any file placed in inbox/ of your private repository becomes tasks.
// This is Proa's one front door for other apps. An iPhone Shortcut, Claude, or anything
// that can save a file to GitHub can send you a task, without its own special connection.
//
// Two formats work:
//   plain text   one task per line, in the same words you would type in Proa
//   JSON         [{ "title": "...", "date": "2026-12-24", "time": "18:00",
//                   "first_step": "...", "link": "...", "from": "email" }]
//
// The text is treated as plain words only. Nothing in it can run or change other tasks.

import { parseQuick } from './parse.js';

const hash = (s) => { let h = 5381; for (const c of s) h = ((h * 33) ^ c.codePointAt(0)) >>> 0; return h.toString(36); };
const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Returns log events. The ids come from the file itself, so two phones never add it twice. */
export function parseInbox(path, body, tasks = [], now = Date.now()) {
  let items;
  try {
    const j = JSON.parse(body);
    items = (Array.isArray(j) ? j : [j]).filter((x) => x && typeof x === 'object' && x.title);
  } catch {
    items = String(body).split('\n').map((l) => l.replace(/^[-*]\s+/, '').trim()).filter(Boolean).slice(0, 50).map((l) => ({ line: l.slice(0, 300) }));
  }
  const have = new Set(tasks.map((t) => t.id));
  return items.slice(0, 50).flatMap((x, i) => {
    const id = 'in' + hash(path + '|' + i + '|' + (x.title || x.line));
    if (have.has(id)) return [];
    const p = x.line ? parseQuick(x.line, new Date(now)) : {
      title: text(x.title, 200),
      kind: ['task', 'event', 'buy', 'watch'].includes(x.kind) ? x.kind : undefined,
      date: /^\d{4}-\d{2}-\d{2}$/.test(x.date) ? x.date : null,
      time: /^([01]\d|2[0-3]):[0-5]\d$/.test(x.time) ? x.time : null,
      deadline: x.deadline === true, urgent: x.urgent === true,
      firstStep: text(x.first_step, 200), url: /^https?:\/\//i.test(x.link || '') ? text(x.link, 500) : null,
      notes: x.from ? 'From: ' + text(x.from, 100) : '',
    };
    if (!p.title) return [];
    const set = { kind: 'task', repeat: null, est: null, tags: [], firstStep: '', cue: '', steps: [], notes: '', alert: 'auto', snoozes: 0, moved: 0, actual: 0, done: false, ...p, src: 'inbox', created: now };
    if (!set.kind) set.kind = 'task';
    return [{ id: `${id}-inbox`, ts: now, dev: 'inbox', k: 'task', t: id, a: 'created', set, note: { from: path } }];
  });
}
