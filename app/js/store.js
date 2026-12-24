// Proa's memory while it is open. Screens read from S and change things only through
// the functions below, so every change also lands in the permanent history log.

import * as db from './db.js';
import { makeEvent, diff, fold, byOrder } from './core/log.js';
import { DEFAULTS } from './core/rules.js';
import { ymd } from './core/parse.js';

export const S = { tasks: [], days: {}, settings: { ...DEFAULTS }, chat: [], weekly: [], history: new Map() };
export const clone = (o) => JSON.parse(JSON.stringify(o));
export const todayStr = () => ymd(new Date());

let events = [];
let known = new Set();
let dev = 'local';
const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
let quiet = 0;
const emit = (source) => { if (!quiet) for (const fn of listeners) fn(source); };
/** Do several changes, then redraw once. */
export function batch(fn) { quiet++; try { return fn(); } finally { quiet--; emit('local'); } }

export let storageError = '';
// Changes stay in this list until the phone confirms they are written, so a refused save is tried again, not lost.
const unsaved = new Map();
let retry = null;
function save(list) {
  for (const e of list) unsaved.set(e.id, e);
  return flush();
}
export async function flush() {
  const list = [...unsaved.values()];
  if (!list.length) return true;
  clearTimeout(retry);
  try {
    await db.putEvents(list);
    for (const e of list) unsaved.delete(e.id);
    if (storageError && !unsaved.size) { storageError = ''; emit('local'); }
    return true;
  } catch (e) {
    console.error(e);
    const first = !storageError;
    storageError = 'This phone could not save the last change yet. Keep Proa open. It keeps trying. If this stays, free up some space.';
    if (first) emit('error');
    clearTimeout(retry); retry = setTimeout(flush, 5000);
    return false;
  }
}

function refold() {
  const f = fold(events);
  Object.assign(S, { tasks: f.tasks, days: f.days, chat: f.chat, weekly: f.weekly, history: f.history });
  S.settings = { ...DEFAULTS, ...f.settings };
}

/** Add one line to the log and update what is on screen. */
function add(partial) {
  const e = makeEvent(partial, dev);
  events.push(e);
  known.add(e.id);
  save([{ ...e, p: 1 }]);
  return e;
}

export async function init() {
  dev = await db.kvGet('dev');
  if (!dev) { dev = Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => (b % 36).toString(36)).join(''); await db.kvSet('dev', dev); }
  const rows = await db.allEvents();
  events = rows.map(({ p, ...e }) => e).sort(byOrder);
  known = new Set(events.map((e) => e.id));
  refold();
}
export const deviceId = () => dev;

// ---- tasks -----------------------------------------------------------------

export const getT = (id) => S.tasks.find((t) => t.id === id);
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/** Save a changed copy of a task. `action` is the word shown in its history. */
export function saveTask(next, action, note) {
  const prev = getT(next.id);
  const set = diff(prev || {}, next);
  if (prev && !Object.keys(set).length && !note) return next;
  const e = add({ k: 'task', t: next.id, a: action || (prev ? 'edited' : 'created'), set, note });
  const t = { ...(prev || {}), ...set, id: next.id };
  if (prev) S.tasks[S.tasks.indexOf(prev)] = t; else S.tasks.push(t);
  if (!S.history.has(next.id)) S.history.set(next.id, []);
  S.history.get(next.id).push(e);
  emit('local');
  return t;
}
export const patch = (id, set, action, note) => { const t = getT(id); return t ? saveTask({ ...clone(t), ...set }, action, note) : null; };
/** Nothing is deleted. A task you let go keeps its history and can come back. */
export const letGo = (id, why = '') => patch(id, { gone: { at: Date.now(), why }, must: null }, 'letgo', why ? { why } : null);
export const bringBack = (id) => patch(id, { gone: null, done: false, doneAt: null }, 'restored');

// ---- days, wins, focus, reviews, chat, settings -------------------------------

export const emptyDay = (d) => ({ date: d, wins: [], blockers: [], planned: false, wrapped: false, focus: 0, park: '' });
export const day = (d) => S.days[d] || (S.days[d] = emptyDay(d));
export function saveDay(d, set, action = 'edited') { Object.assign(day(d), set); add({ k: 'day', t: d, a: action, set }); emit('local'); }

export function addWin(t, at = Date.now()) {
  const win = uid(), d = ymd(new Date(at));
  const set = { id: t.id, title: t.title, at, day: d, est: t.est || null, actual: t.actual || null };
  add({ k: 'win', t: win, a: 'done', set });
  day(d).wins.push({ ...set, win });
  return win;
}
export function removeWin(win) {
  add({ k: 'win', t: win, a: 'undone', set: { gone: true } });
  for (const d of Object.values(S.days)) d.wins = d.wins.filter((w) => w.win !== win);
}
export function addFocus(task, min) {
  const d = todayStr();
  add({ k: 'focus', t: uid(), a: 'focus', set: { day: d, min, task } });
  day(d).focus += min;
  emit('local');
}
export function saveWeekly(key, set) {
  add({ k: 'weekly', t: key, a: 'reviewed', set });
  const w = S.weekly.find((x) => x.id === key);
  if (w) Object.assign(w, set); else S.weekly.push({ id: key, ...set });
  emit('local');
}
export function addChat(r, c) { const set = { r, c, at: Date.now() }; add({ k: 'chat', t: uid(), a: 'said', set }); S.chat.push(set); }
export function saveSettings(set) { Object.assign(S.settings, set); add({ k: 'settings', t: 'settings', a: 'changed', set }); emit('local'); }

/** Your time zone and Proa's address. The background assistant needs both. */
export const place = () => ({ tz: Intl.DateTimeFormat().resolvedOptions().timeZone, appUrl: location.origin + location.pathname.replace(/index\.html$/, '') });

// ---- backup and sync ---------------------------------------------------------

export const exportAll = () => JSON.stringify({ app: 'proa', version: 2, exported: new Date().toISOString(), events: events.map((e) => e) });
export const eventCount = () => events.length;

/** Add events from another device or a backup. Ones already here are ignored. */
export async function mergeEvents(list, { pending = false } = {}) {
  const fresh = list.filter((e) => e && e.id && !known.has(e.id));
  if (!fresh.length) return 0;
  const rows = fresh.map(({ p, ...e }) => e);
  await db.putEvents(rows.map((e) => (pending ? { ...e, p: 1 } : e)));
  for (const e of rows) { known.add(e.id); events.push(e); }
  refold();
  emit('sync');
  return rows.length;
}

/** Restore a backup: the new kind (full history) or one copied from the first Proa. */
export async function importBackup(text) {
  const j = JSON.parse(text);
  if (Array.isArray(j.events)) return { kind: 'full', added: await mergeEvents(j.events, { pending: true }) };
  if (!Array.isArray(j.tasks)) throw new Error('not a Proa backup');
  let added = 0;
  batch(() => {
    for (const t of j.tasks) {
      if (!t || !t.id || !t.title || getT(t.id)) continue;
      const { _p, updated, ...rest } = t;
      saveTask({ ...newFields(), ...rest }, 'created', { from: 'first Proa' });
      added++;
    }
    for (const [d, v] of Object.entries(j.days || {})) {
      if (!v || S.days[d]?.wins.length || S.days[d]?.planned || S.days[d]?.wrapped) continue;
      saveDay(d, { blockers: v.blockers || [], planned: !!v.planned, wrapped: !!v.wrapped, park: v.park || '' });
      for (const w of v.wins || []) addWin({ id: w.id, title: w.title }, w.at || Date.parse(d + 'T12:00'));
      if (v.focus) { add({ k: 'focus', t: uid(), a: 'focus', set: { day: d, min: v.focus } }); day(d).focus += v.focus; }
    }
    const said = new Set(S.chat.map((m) => m.r + m.c));
    for (const m of j.chat || []) if (m && m.c && !said.has(m.r + m.c)) addChat(m.r, m.c);
    const { pace, onboarded, ...st } = j.settings || {};
    if (st.start) saveSettings({ name: st.name || S.settings.name, start: st.start, end: st.end || S.settings.end, onboarded: true });
  });
  return { kind: 'first', added };
}

export const newFields = () => ({ kind: 'task', date: null, time: null, est: null, repeat: null, tags: [], firstStep: '', cue: '', steps: [], notes: '', url: null, must: null, flex: false, deadline: false, urgent: false, alert: 'auto', snoozes: 0, moved: 0, actual: 0, done: false, created: Date.now() });
