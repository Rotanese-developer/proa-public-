// The Sunday check-up: what to ask, how to question a weak reason once, and what to say after.
// Proa and Claude keep one shared record. Whoever does the check-up writes
// checkups/DATE.json in your private repository, and the other one reads it.
// No screen code here, so every rule can be tested.

import { ymd, fmtDur, fmtTime } from './parse.js';
import { DEFAULTS, isOpen, weekKey } from './rules.js';

export const RESULTS = [{ k: 'done', l: 'Did it' }, { k: 'half', l: 'Half' }, { k: 'not_done', l: 'Not yet' }];
export const REASONS = [
  { k: 'life', l: 'Something serious came up' },
  { k: 'forgot', l: 'I forgot' },
  { k: 'compete', l: 'Other things came first' },
  { k: 'notime', l: "I didn't have time" },
  { k: 'energy', l: 'I was too tired' },
  { k: 'bored', l: "I didn't feel like it" },
  { k: 'unclear', l: "I wasn't sure what to do" },
  { k: 'need', l: 'I was waiting on something' },
];
export const reasonLabel = (k) => REASONS.find((r) => r.k === k)?.l || k;

/** One change per reason. Said once, after the questions. */
export const FIXES = {
  forgot: 'Put it where you will trip over it: tie it to something you already do every day, and give it a time so Proa can alert you.',
  compete: 'Do it before the thing that keeps winning, even for ten minutes. Or take it off the list on purpose.',
  notime: 'Shrink it to ten minutes and give those ten minutes a day and a time.',
  energy: 'Move it to a time of day when you still have energy, and do only the first part.',
  bored: 'Do five minutes next to something you like, then decide whether to go on.',
  unclear: 'Make the first step “find out what to do”: one question, to one person.',
  need: 'Turn the waiting into a task: who to ask, and which day.',
  big: 'Cut it down to the piece you could finish in ten minutes.',
  perfect: 'Make a rough version that only you will see.',
  annoyed: 'Find out whether the annoying part is really required.',
  place: 'Pick the place first, then the time.',
  matter: 'Decide whether it still belongs on your list.',
  other: 'Look at the minute right before you skip it, and change that one moment.',
};

// First time: a question about this week. Same reason again: a question about the pattern.
const ASK = {
  forgot: [(t) => `Where would you have needed to see “${t}”, and at what moment, to remember it?`,
    (t, n) => `This is ${n} weeks of “I forgot”. Is it really slipping your mind, or is it easier not to think about “${t}”?`],
  compete: [(t) => `What took the place of “${t}”? Was it more important, or just easier?`,
    (t, n) => `Other things have come first for ${n} weeks. If that is the order you want, should “${t}” stay on your list?`],
  notime: [(t, n, x) => `“${t}” needed about ${fmtDur(x.est || 30)}. Which day came closest to having that, and what did you do instead?`,
    (t, n) => `“No time” has come up ${n} weeks now. What would you stop doing to make room for “${t}”? If nothing, what does that tell you?`],
  energy: [(t, n, x) => `What time did you try “${t}”${x.time ? `? It was set for ${fmtTime(x.time)}.` : '?'} What if it came before the thing that drains you?`,
    (t, n) => `Too tired, ${n} weeks now. So that time of day doesn't work for “${t}”. When in the week do you have energy left?`],
  bored: [(t) => `Was it all seven days, or was there one when you nearly started “${t}”? What was different then?`,
    (t, n) => `This is ${n} weeks of not feeling like it. What would you lose if “${t}” didn't happen at all?`],
  unclear: [(t) => `What is the one question you need answered to start “${t}”? Who could answer it by Tuesday?`,
    (t, n) => `“${t}” has been unclear for ${n} weeks. What stopped you from asking someone?`],
  need: [(t) => `For “${t}”, when did you last ask for what you need? What exactly did you say?`,
    (t, n) => `You have been waiting for ${n} weeks. What part of “${t}” could you do without it?`],
};

/**
 * The follow-up for a reason, or null when none should be asked.
 * "Something serious came up" is accepted as it is. Nobody has to defend a hard week.
 */
export function challenge(k, item, { seen = 0 } = {}) {
  if (k === 'life' || !ASK[k]) return null;
  return ASK[k][seen > 0 ? 1 : 0](item.title, seen + 1, item);
}

const before = (weekly, key) => weekly.filter((w) => w.done && w.id < key).sort((a, b) => (a.id < b.id ? 1 : -1));
const late = (i) => (i.result === 'half' || i.result === 'not_done') && i.reason !== 'life';

/** In how many earlier check-ups the same reason came up. */
export const timesBefore = (weekly, reason, key) => before(weekly, key).slice(0, 12).filter((w) => (w.items || []).some((i) => late(i) && i.reason === reason)).length;

/** What to ask about: last week's promises first, then things that were due and are still open. */
export function checkItems(state, now, max = 7) {
  const s = { ...DEFAULTS, ...state.settings }, today = ymd(now), key = weekKey(now, s);
  const byId = new Map(state.tasks.map((t) => [t.id, t]));
  const from = (t, promised) => ({ id: t.id, title: t.title, promised, result: t.done ? 'done' : null, est: t.est || null, time: t.time || null });
  const items = (before(state.weekly, key)[0]?.promises || []).map((p) => (byId.has(p.id) ? from(byId.get(p.id), true) : { id: null, title: p.title, promised: true, result: null }));
  const asked = new Set(items.map((i) => i.id));
  const open = state.tasks.filter((t) => isOpen(t) && t.kind !== 'event' && t.date && t.date < today && !asked.has(t.id))
    .sort((a, b) => (b.deadline || b.urgent ? 1 : 0) - (a.deadline || a.urgent ? 1 : 0) || (a.date < b.date ? -1 : 1));
  return [...items, ...open.map((t) => from(t, false))].slice(0, max);
}
export const lastHabits = (weekly, key) => (before(weekly, key).find((w) => w.habits?.length)?.habits || []).map((h) => ({ name: h.name, target: h.target, count: null }));

/** Up to three plain sentences: what went right, the truth, one fix. */
export function feedback(rec, weekly = []) {
  const promised = rec.items.filter((i) => i.promised), done = rec.items.filter((i) => i.result === 'done');
  const kept = promised.filter((i) => i.result === 'done'), missed = rec.items.filter(late);
  const met = rec.habits.filter((h) => h.target > 0 && h.count >= h.target), short = rec.habits.filter((h) => h.target > 0 && h.count < h.target).sort((a, b) => a.count / a.target - b.count / b.target);
  const names = (l) => l.slice(0, 2).map((x) => x.title || x.name).join(' and ');
  const out = [];
  if (promised.length) out.push(`You kept ${kept.length} of ${promised.length} ${promised.length === 1 ? 'promise' : 'promises'}${kept.length ? `: ${names(kept)}` : ''}.${met.length ? ` ${names(met)} hit the target too.` : ''}`);
  else if (done.length || met.length) out.push(`${names([...done, ...met])}: done. That counts.`);
  else out.push('This is a first look, so start from here. Showing up for the check-up is the part most people skip.');

  // The truth: the item missed most often, or else the weakest habit.
  const weeks = (i) => 1 + before(weekly, rec.id || '9').slice(0, 12).filter((w) => (w.items || []).some((x) => late(x) && ((x.id && x.id === i.id) || x.title === i.title))).length;
  const worst = missed.map((i) => ({ i, n: weeks(i) })).sort((a, b) => b.n - a.n || (b.i.promised ? 1 : 0) - (a.i.promised ? 1 : 0))[0];
  if (worst) {
    out.push(worst.n > 1 ? `“${worst.i.title}” has not happened for ${worst.n} weeks. The way it is planned now doesn't work.` : `“${worst.i.title}” ${worst.i.result === 'half' ? 'got halfway' : "didn't happen"}. The reason you gave: “${reasonLabel(worst.i.reason)}.”`);
    out.push(FIXES[worst.i.reason] || FIXES.other);
  } else if (short.length) {
    out.push(`${short[0].name}: ${short[0].count} of ${short[0].target}.`);
    out.push(short[0].count * 2 < short[0].target ? `Aim for ${short[0].count + 1} next week, not ${short[0].target}. A target you hit beats one you admire.` : 'You are close. Pick the exact day for the one you missed.');
  }
  return out;
}

// ---- the shared file -------------------------------------------------------------------

const hash = (s) => { let h = 5381; for (const c of s) h = ((h * 33) ^ c.codePointAt(0)) >>> 0; return h.toString(36); };
const text = (v, max = 200) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const isDay = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d));
const whole = (n) => Number.isInteger(n) && n >= 0 && n <= 100;
const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
export const isCheckupPath = (p) => /^checkups\/\d{4}-\d{2}-\d{2}\.json$/.test(p);
export const checkupPath = (w) => `checkups/${w.id}.json`;

/** Turns a check-up written by Claude into one history entry. Anything malformed is left out. */
export function parseCheckup(path, body, now = Date.now()) {
  let j;
  try { j = JSON.parse(body); } catch { return []; }
  if (!j || typeof j !== 'object' || !isDay(j.week_of) || j.by === 'proa') return [];
  const at = Date.parse(j.done_at), ts = Number.isFinite(at) && at <= now ? at : now;
  const known = new Set([...RESULTS.map((r) => r.k), 'dropped']);
  const set = {
    done: true, by: 'claude', at: ts, applied: false,
    items: list(j.items).filter((i) => text(i.title) && known.has(i.result)).slice(0, 20).map((i) => ({ id: text(i.id, 60) || null, title: text(i.title), promised: i.promised === true, result: i.result, reason: text(i.reason, 20) || null, said: text(i.said, 500) })),
    habits: list(j.habits).filter((h) => text(h.name) && whole(h.target) && whole(h.count)).slice(0, 8).map((h) => ({ name: text(h.name, 60), target: h.target, count: h.count })),
    promises: list(j.promises).filter((p) => text(p.title)).slice(0, 3).map((p) => {
      const m = /^(\d{4}-\d{2}-\d{2})(?:T(([01]\d|2[0-3]):[0-5]\d))?/.exec(text(p.when, 30));
      return { id: text(p.id, 60) || null, title: text(p.title), date: m && isDay(m[1]) ? m[1] : null, time: (m && m[2]) || null, firstStep: text(p.first_step), ifThen: text(p.if_then) };
    }),
    feedback: [text(j.feedback, 600)].filter(Boolean), note: text(j.note, 500),
  };
  return [{ id: `chk${hash(path + body)}`, ts, dev: 'checkup', k: 'weekly', t: j.week_of, a: 'reviewed', set }];
}

/** The same record as a file, so Claude and the smart-schedule skill can read it. */
export function toFile(w) {
  const some = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== ''));
  return JSON.stringify({
    version: 1, week_of: w.id, done_at: new Date(w.at).toISOString(), by: 'proa',
    items: (w.items || []).map((i) => some({ id: i.id, title: i.title, area: 'tasks', promised: !!i.promised, result: i.result, reason: i.reason, said: i.said })),
    habits: w.habits || [],
    promises: (w.promises || []).filter((p) => p.date).map((p) => some({ id: p.id, title: p.title, when: p.date + (p.time ? 'T' + p.time : ''), first_step: p.firstStep, if_then: p.ifThen })),
    feedback: (w.feedback || []).join(' '), note: w.note || '',
  }, null, 1) + '\n';
}

/** What Claude's latest check-up would change in your list. Nothing happens until you tap. */
export function pendingChanges({ tasks, weekly }) {
  const w = weekly.filter((x) => x.by === 'claude' && !x.applied).sort((a, b) => (a.id < b.id ? 1 : -1))[0];
  if (!w) return [];
  const find = (id) => tasks.find((t) => t.id === id && isOpen(t)), out = [];
  for (const i of w.items || []) {
    const t = i.id && find(i.id);
    if (t && (i.result === 'done' || i.result === 'dropped')) out.push({ do: i.result === 'done' ? 'done' : 'letgo', id: t.id, title: t.title });
  }
  for (const p of w.promises || []) {
    const t = p.id && find(p.id), plan = { date: p.date, time: p.time, firstStep: p.firstStep, cue: p.ifThen };
    if (!t) { if (!p.id) out.push({ do: 'add', id: null, title: p.title, ...plan }); } else if ((p.date && p.date !== t.date) || (p.time && p.time !== t.time) || (p.firstStep && p.firstStep !== t.firstStep)) out.push({ do: 'plan', id: t.id, title: t.title, ...plan });
  }
  return out;
}

/** The last few check-ups in short form, for the AI coach. */
export const recent = (weekly, n = 4) => weekly.filter((w) => w.done).sort((a, b) => (a.id < b.id ? 1 : -1)).slice(0, n).map((w) => ({
  week: w.id,
  not_done: (w.items || []).filter(late).map((i) => `${i.title}: ${reasonLabel(i.reason)}${i.said ? ` ("${i.said}")` : ''}`),
  promises: (w.promises || []).map((p) => `${p.title}${p.date ? ` (${p.date})` : ''}`), habits: (w.habits || []).map((h) => `${h.name} ${h.count}/${h.target}`), feedback: (w.feedback || []).join(' '),
}));
