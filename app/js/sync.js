// Keeps your private GitHub repository and this phone in step.
//
// How it behaves with no internet: every change is already saved on the phone and
// marked "waiting". The moment there is a connection (you open Proa, or the signal
// comes back while it is open) the waiting changes go up in one save.
//
// Layout of the private repository:
//   events/YYYY/MM/DATE.DEVICE.jsonl   the permanent history (only ever grows)
//   state/open-tasks.json              a readable copy of what is open right now
//   inbox/*                            anything dropped here becomes a task in Proa
//   checkups/DATE.json                 the Sunday check-ups, by Claude or by Proa
//   coach/suggestions.json             ideas from Claude; Proa shows them, you decide
//   push/*                             what the background assistant needs for alerts

import * as db from './db.js';
import { S, mergeEvents, deviceId, flush } from './store.js';
import { eventPath, isEventPath, toLines, fromLines } from './core/log.js';
import { isOpen, pushed, stage } from './core/rules.js';
import { parseInbox } from './core/inbox.js';
import { isCheckupPath, checkupPath, parseCheckup, toFile } from './core/checkup.js';

const API = 'https://api.github.com';
/** The private repository Proa suggests in its setup. You can type another name there. */
export const DATA_REPO = 'proa-data-private-';

export class SyncError extends Error { constructor(msg, kind) { super(msg); this.kind = kind; } }

/** A very small GitHub client. `cfg` is { owner, repo, token }. */
export function github(cfg, fetchImpl = (...a) => fetch(...a)) {
  const base = `/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`;
  async function req(method, path, body) {
    let res, data = null;
    const payload = body ? JSON.stringify(body) : undefined;
    // A request that froze while the phone was asleep may never be answered. Without a limit it
    // would block every later save, so stop waiting after 30 seconds (longer for a big upload).
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 30000 + (payload ? payload.length / 20 : 0));
    try {
      res = await fetchImpl(API + base + path, {
        method, cache: 'no-store', signal: stop.signal,
        headers: { authorization: `Bearer ${cfg.token}`, accept: 'application/vnd.github+json', ...(body ? { 'content-type': 'application/json' } : {}) },
        body: payload,
      });
      const text = await res.text(); // inside the "try", because the signal can also drop halfway through the answer
      try { data = text ? JSON.parse(text) : null; } catch { if (res.ok) throw new Error('unreadable answer'); }
    } catch { throw new SyncError('Could not reach GitHub. Your changes are safe on this phone. Proa will try again by itself.', 'network'); }
    finally { clearTimeout(timer); }
    if (res.ok) return data;
    const msg = data?.message || '';
    if (res.status === 401) throw new SyncError('GitHub did not accept the token. It may have expired. Make a new one and paste it in Settings.', 'auth');
    if (res.status === 429 || (res.status === 403 && /rate limit/i.test(msg))) throw new SyncError('GitHub asked Proa to slow down. Your changes are safe on this phone. Proa will try again by itself.', 'slow');
    if (res.status === 403) throw new SyncError('The token is not allowed to write here. It needs “Contents: Read and write” for this repository.', 'auth');
    if (res.status === 404) throw new SyncError('Repository not found. Check the names, and that the token includes this repository.', 'notfound');
    if (res.status === 409 && /empty/i.test(msg)) throw new SyncError('empty', 'empty');
    // The last few mean that GitHub had not finished storing the piece sent a moment earlier.
    if (res.status === 409 || (res.status === 422 && /fast.?forward|reference|lock ref|BadObjectState|does not exist/i.test(msg))) throw new SyncError('Another save happened at the same moment. Proa will try again by itself.', 'race');
    if (res.status >= 500) throw new SyncError('GitHub is having a problem right now. Your changes are safe on this phone. Proa will try again by itself.', 'busy');
    throw new SyncError(`GitHub answered with an error (${res.status}). Your changes are safe on this phone.`, 'http');
  }
  return {
    info: () => req('GET', ''),
    head: () => req('GET', '/git/ref/heads/main').then((r) => r.object.sha, (e) => { if (e.kind === 'empty' || e.kind === 'notfound') return null; throw e; }),
    files: async (sha) => {
      const c = await req('GET', `/git/commits/${sha}`);
      const t = await req('GET', `/git/trees/${c.tree.sha}?recursive=1`);
      return { tree: c.tree.sha, files: new Map(t.tree.filter((x) => x.type === 'blob').map((x) => [x.path, x.sha])) };
    },
    text: async (sha) => {
      const b = await req('GET', `/git/blobs/${sha}`);
      return new TextDecoder().decode(Uint8Array.from(atob(b.content.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
    },
    first: () => req('PUT', '/contents/README.md', { message: 'Start Proa data', content: btoa('# Proa data\n\nPrivate. Written by the Proa app.\n') }),
    commit: async (head, tree, entries, message) => {
      const t = await req('POST', '/git/trees', { base_tree: tree, tree: entries.map(([path, content]) => ({ path, mode: '100644', type: 'blob', content })) });
      const c = await req('POST', '/git/commits', { message, tree: t.sha, parents: [head] });
      await req('PATCH', '/git/refs/heads/main', { sha: c.sha, force: false });
      return c.sha;
    },
  };
}

/** The same fingerprint GitHub gives a file, so Proa can tell what it already has. */
export async function blobSha(text) {
  const body = new TextEncoder().encode(text);
  const head = new TextEncoder().encode(`blob ${body.length}\0`);
  const all = new Uint8Array(head.length + body.length);
  all.set(head); all.set(body, head.length);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1', all)), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** A short, readable copy of what is open. Claude and other helpers can read this. */
export function openTasksFile() {
  const list = S.tasks.filter(isOpen).map((t) => ({
    id: t.id, title: t.title, kind: t.kind, date: t.date, time: t.time, minutes: t.est, repeat: t.repeat, deadline: !!t.deadline, urgent: !!t.urgent,
    first_step: t.firstStep || null, cue: t.cue || null, postponed: pushed(t), needs: stage(t, S.settings), blocker: t.answer ? { type: t.answer.blocker, said: t.answer.text } : null, link: t.url || null,
  })).sort((a, b) => ((a.date || '9') + (a.time || '')).localeCompare((b.date || '9') + (b.time || '')));
  return JSON.stringify({ timezone: S.settings.tz, tasks: list }, null, 1) + '\n';
}

// ---- one sync ----------------------------------------------------------------

export const status = { state: 'off', text: '', at: 0, waiting: 0 };
const watchers = new Set();
export const onStatus = (fn) => watchers.add(fn);
const say = (s) => { Object.assign(status, s); for (const fn of watchers) fn(status); };

const extra = new Map(); // other files to upload next time (alert subscription, test request)
export function queueFile(path, content) { extra.set(path, content); db.kvSet('extra', [...extra]).catch(() => {}); schedule(300); }

/** One full pass: read what is new, then send what is waiting. Exported for tests. */
export async function syncOnce(gh) {
  await flush(); // anything the phone's storage refused earlier
  const st = (await db.kvGet('sync')) || { head: null, known: {} };
  let head = await gh.head();
  if (!head) { await gh.first(); head = await gh.head(); }
  if (!head) throw new SyncError('The repository is still being set up. Try again in a moment.', 'race');

  let tree = null, files = null;
  const load = async () => { if (!files) ({ tree, files } = await gh.files(head)); };

  // `v` makes a device that updated Proa look once at files the older version skipped.
  if (head !== st.head || st.v !== 2) {
    await load();
    const incoming = [];
    // History files first, ten at a time, so a new phone catches up quickly.
    const logs = [...files].filter(([path, sha]) => isEventPath(path) && st.known[path] !== sha);
    for (let i = 0; i < logs.length; i += 10) {
      const texts = await Promise.all(logs.slice(i, i + 10).map(([, sha]) => gh.text(sha)));
      for (const t of texts) incoming.push(...fromLines(t).events);
    }
    for (const [path, sha] of files) {
      if (st.known[path] === sha) continue;
      if (isEventPath(path)) { /* read above */ }
      else if (/^inbox\/[^/]+$/.test(path) && !/readme|\.gitkeep/i.test(path)) incoming.push(...parseInbox(path, await gh.text(sha), S.tasks));
      else if (isCheckupPath(path)) incoming.push(...parseCheckup(path, await gh.text(sha)));
      else if (path === 'coach/suggestions.json') await db.kvSet('coach', await gh.text(sha));
      else if (path === 'coach/holidays.json') await db.kvSet('holidays', await gh.text(sha));
      else if (path === 'push/vapid.json' || path === 'push/health.json') await db.kvSet(path, JSON.parse(await gh.text(sha)));
      else continue;
      st.known[path] = sha;
    }
    // Entries made from an inbox or check-up file are new to the history, so they are sent up too.
    const made = (e) => e.dev === 'inbox' || e.dev === 'checkup';
    await mergeEvents(incoming.filter((e) => !made(e)));
    await mergeEvents(incoming.filter(made), { pending: true });
  }

  const rows = await db.allEvents();
  const waiting = rows.filter((e) => e.p);
  // History this phone has but the repository does not (a new or emptied repository) goes up too.
  const missing = files ? rows.filter((e) => !files.has(eventPath(e))) : [];
  const entries = [];
  if (waiting.length || missing.length || extra.size) {
    const paths = new Set([...waiting, ...missing].map(eventPath));
    for (const path of paths) entries.push([path, toLines(rows.filter((e) => eventPath(e) === path))]);
    if (paths.size) entries.push(['state/open-tasks.json', openTasksFile()]);
    // A check-up done in Proa is also saved as a file, so Claude knows about it next Sunday.
    for (const id of new Set(waiting.filter((e) => e.k === 'weekly').map((e) => e.t))) { const w = S.weekly.find((x) => x.id === id); if (w?.done && w.by === 'proa') entries.push([checkupPath(w), toFile(w)]); }
    for (const [path, content] of extra) entries.push([path, content]);
    await load();
    // Leave out files GitHub already has word for word, for example when a save worked but its answer got lost.
    const shas = new Map();
    for (const [path, content] of entries) shas.set(path, await blobSha(content));
    const send = entries.filter(([path]) => files.get(path) !== shas.get(path));
    if (send.length) head = await gh.commit(head, tree, send, `Proa: ${waiting.length} ${waiting.length === 1 ? 'change' : 'changes'} from ${deviceId()}`);
    for (const [path, sha] of shas) st.known[path] = sha;
    await db.putEvents(waiting.map(({ p, ...e }) => e));
    for (const [path, content] of entries) if (extra.get(path) === content) extra.delete(path);
    await db.kvSet('extra', [...extra]);
  }
  st.head = head; st.v = 2;
  await db.kvSet('sync', st);
  return { sent: waiting.length };
}

let running = null, again = false, timer = null, tries = 0, lastKind = '';
/** These need you to change something, so trying again by itself would not help. */
const NEEDS_YOU = ['auth', 'notfound', 'public'];
const NEXT_TRY = [5000, 15000, 45000, 120000, 300000];
export function schedule(ms = 4000) { clearTimeout(timer); timer = setTimeout(() => syncNow(), ms); }

export async function syncNow() {
  if (running) { again = true; return running; }
  running = (async () => {
    const cfg = await db.kvGet('github');
    if (!cfg) { say({ state: 'off', text: 'Not connected. Everything is saved on this phone only.' }); return; }
    if (!navigator.onLine) { await count(); say({ state: 'waiting', text: 'Offline. Changes are saved here and will go up when you are back online.' }); return; }
    say({ state: 'busy', text: 'Saving…' });
    for (let i = 0; ; i++) {
      try {
        await syncOnce(github(cfg));
        tries = 0; lastKind = '';
        await count();
        say({ state: 'ok', text: 'Backed up to your private repository.', at: Date.now() });
        return;
      } catch (e) {
        if (e.kind === 'race' && i < 4) { await new Promise((r) => setTimeout(r, 300 + Math.random() * 700 * (i + 1))); continue; }
        lastKind = e.kind || 'other';
        const passing = ['network', 'slow', 'busy', 'race'].includes(e.kind);
        await count().catch(() => {}); // the storage itself may be what failed
        say({ state: passing ? 'waiting' : 'error', text: e instanceof SyncError ? e.message : 'Something went wrong while saving to GitHub. Your changes are safe on this phone.' });
        if (!(e instanceof SyncError)) console.error(e);
        // Most problems pass on their own: try again after 5 seconds, then wait longer each time (5 minutes at most).
        if (!NEEDS_YOU.includes(e.kind)) schedule(Math.max(e.kind === 'slow' ? 60000 : 0, NEXT_TRY[Math.min(tries++, NEXT_TRY.length - 1)]));
        return;
      }
    }
  })();
  try { await running; } catch (e) { console.error(e); schedule(15000); } finally { running = null; if (again) { again = false; schedule(500); } }
}
async function count() { status.waiting = (await db.allEvents()).filter((e) => e.p).length; }

export async function startSync() {
  for (const [p, c] of (await db.kvGet('extra')) || []) extra.set(p, c);
  addEventListener('online', () => schedule(500));
  addEventListener('offline', () => syncNow());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { tries = 0; schedule(300); } else if (timer) syncNow(); });
  syncNow();
}

/** Check a repository before connecting, and refuse one that is public. */
export async function connect(cfg) {
  const info = await github(cfg).info();
  if (!info.private) throw new SyncError('That repository is public, so anyone could read your tasks. Make it private first.', 'public');
  if (info.permissions && info.permissions.push === false) throw new SyncError('The token can read but not write. Give it “Contents: Read and write”.', 'auth');
  while (running) await running.catch(() => {}); // let a save to the old place finish first
  await db.kvSet('sync', undefined);
  // Offer the whole history to this repository. Whatever it already has is left out before sending.
  await db.putEvents((await db.allEvents()).map((e) => ({ ...e, p: 1 })));
  await db.kvSet('github', cfg);
  await syncNow();
  return info;
}

/**
 * Prove that saving works on this phone, with this token: write a small file to the repository,
 * read it back, and compare the whole history. Returns { ok, rows: [{ ok, text }] }.
 */
export async function checkSaving(show = () => {}) {
  const rows = [], add = (ok, text) => { rows.push({ ok, text }); show(rows); return ok; };
  try {
    const cfg = await db.kvGet('github'), stamp = new Date().toISOString();
    await db.kvSet('save-check', stamp);
    if (!add(await flush() && (await db.kvGet('save-check')) === stamp, 'This phone stores what you type.')) return { ok: false, rows };
    if (!navigator.onLine) { add(false, 'No internet right now, so GitHub could not be checked. Your changes are safe on this phone.'); return { ok: false, rows }; }
    const gh = github(cfg), info = await gh.info();
    if (!add(!!info.private, info.private ? 'GitHub answers, and the repository is private.' : 'The repository is public. Make it private, so nobody else can read your tasks.')) return { ok: false, rows };

    const path = 'state/save-check.json', content = JSON.stringify({ checked: stamp, device: deviceId() }) + '\n';
    queueFile(path, content);
    for (let i = 0; i < 3 && extra.get(path) === content; i++) { await syncNow(); if (NEEDS_YOU.includes(lastKind)) break; }
    if (extra.get(path) === content) { add(false, status.text); return { ok: false, rows }; }
    const { files } = await gh.files(await gh.head());
    const back = files.has(path) ? await gh.text(files.get(path)) : '';
    if (!add(back === content, back === content ? 'A test file went to GitHub and came back exactly the same.' : 'The test file did not come back the same.')) return { ok: false, rows };

    // Every line of the history on this phone must also be in the repository.
    const byPath = new Map();
    for (const e of await db.allEvents()) { const k = eventPath(e); byPath.set(k, [...(byPath.get(k) || []), e]); }
    const lost = []; let total = 0;
    for (const [k, list] of byPath) {
      total += list.length;
      if (files.get(k) === await blobSha(toLines(list))) continue;
      const there = new Set(files.has(k) ? fromLines(await gh.text(files.get(k))).events.map((e) => e.id) : []);
      lost.push(...list.filter((e) => !there.has(e.id) && !e.p)); // p: changed a moment ago and already on its way
    }
    if (!lost.length) add(true, `All ${total} entries of your history are on GitHub.`);
    else {
      await db.putEvents(lost.map((e) => ({ ...e, p: 1 })));
      await syncNow();
      add(false, `${lost.length} of ${total} entries were missing on GitHub. ${status.state === 'ok' ? 'Proa has sent them again. Run the check once more to be sure.' : 'Proa will send them again.'}`);
    }
  } catch (e) {
    add(false, e instanceof SyncError ? e.message : 'The check stopped: ' + (e?.message || e));
  }
  return { ok: rows.every((r) => r.ok), rows };
}

export const disconnect = async () => { await db.kvSet('github', undefined); await db.kvSet('sync', undefined); await syncNow(); };
