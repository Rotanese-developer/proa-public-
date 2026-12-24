// Proa's background assistant. GitHub runs this about every 20 minutes, even when
// Proa is closed and your phone is off. It reads your private data, works out what
// needs you now, and sends it to your phone.
//
//   node assistant/run.mjs <folder with your private data> [--dry]
//
// It never changes your tasks. It only writes:
//   push/sent.json      which alerts already went out, so none is sent twice
//   push/health.json    when it last worked, so Proa can warn you if alerts stop
//   reports/DATE.md     a short weekly report on your review day

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fold, fromLines } from '../app/js/core/log.js';
import { DEFAULTS, sections, weekKey, blockerCounts } from '../app/js/core/rules.js';
import { dueAlerts, bundle } from '../app/js/core/alerts.js';
import { blockerLabel, TIPS } from '../app/js/core/blockers.js';
import { ymd, addDays, toMin } from '../app/js/core/parse.js';
import { message, send } from './webpush.mjs';

const readJson = (f, otherwise) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return otherwise; } };

export function readState(dir) {
  const events = [];
  let bad = 0;
  const walk = (d) => {
    for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.jsonl')) { const r = fromLines(fs.readFileSync(p, 'utf8')); events.push(...r.events); bad += r.bad; }
    }
  };
  walk(path.join(dir, 'events'));
  return { ...fold(events), bad };
}

export function weeklyReport(state, now) {
  const s = { ...DEFAULTS, ...state.settings };
  const count = (from, to) => {
    let wins = 0, focus = 0;
    for (let i = from; i < to; i++) { const d = state.days[ymd(addDays(now, -i))]; if (d) { wins += d.wins.length; focus += d.focus; } }
    return { wins, focus };
  };
  const a = count(0, 7), b = count(7, 14);
  const { due, stuck } = sections(state, now);
  const blocks = blockerCounts(state, now, 7).slice(0, 3);
  const done = [];
  for (let i = 6; i >= 0; i--) for (const w of state.days[ymd(addDays(now, -i))]?.wins || []) done.push(`- ${w.day}: ${w.title}`);
  return [
    `# Week ending ${ymd(now)}`, '',
    `Finished: ${a.wins} (the week before: ${b.wins})  `, `Focus time: ${a.focus} min (the week before: ${b.focus} min)  `,
    `Still open today: ${due.length}. Waiting for a decision: ${stuck.length}.`, '',
    '## What got in the way', ...(blocks.length ? blocks.map(([k, n]) => `- ${blockerLabel(k)} (${n}×). ${TIPS[k] || ''}`) : ['- Nothing recorded this week.']), '',
    '## Waiting for a decision', ...(stuck.length ? stuck.slice(0, 10).map((t) => `- ${t.title}${t.answer ? ` (you said: “${t.answer.text}”)` : ''}`) : ['- Nothing. Clear.']), '',
    '## Finished', ...(done.length ? done : ['- Nothing checked off this week.']), '',
    `_Written by Proa's background assistant an hour before your Sunday check-up._`, '',
  ].join('\n');
}

export async function run(dir, { now = new Date(), dry = false, fetchImpl, log = console.log } = {}) {
  const f = (p) => path.join(dir, p);
  const state = readState(dir);
  const s = { ...DEFAULTS, ...state.settings };
  // Work in your time zone, not the server's.
  if (s.tz) { try { new Intl.DateTimeFormat('en', { timeZone: s.tz }); process.env.TZ = s.tz; } catch { log('Unknown time zone in settings, using the server time.'); } }
  now = new Date(+now);

  const sent = readJson(f('push/sent.json'), {});
  const health = readJson(f('push/health.json'), {});
  const keys = readJson(f('push/vapid.json'), null);
  const subs = fs.existsSync(f('push')) ? fs.readdirSync(f('push')).filter((n) => /^sub-[\w-]+\.json$/.test(n)).map((n) => ({ name: n, ...readJson(f('push/' + n), {}) })).filter((x) => x.sub?.endpoint) : [];

  const list = dueAlerts(state, now, sent);
  const test = readJson(f('push/test.json'), null);
  if (test?.at && !sent['test:' + test.at] && now - test.at < 3600000) list.push({ key: 'test:' + test.at, title: 'Proa can reach you', body: 'Alerts work even when Proa is closed.', url: '#/today', urgent: true });

  const out = bundle(list);
  const appUrl = s.appUrl || 'https://github.com/';
  // `health.gone` lists phones that switched alerts off; a phone that signs up again gets a new endpoint.
  const gone = new Set((health.gone || []).filter((e) => subs.some((x) => x.sub.endpoint === e)));
  const live = subs.filter((x) => !gone.has(x.sub.endpoint));
  let delivered = 0, problem = '';
  log(`${ymd(now)} ${now.toTimeString().slice(0, 5)} · ${state.tasks.length} tasks · ${out.length} to send · ${live.length} phone(s)`);

  const { stuck, due } = sections(state, now);
  for (const a of out) {
    if (dry) { log(`  would send: ${a.title} | ${a.body}`); continue; }
    if (!keys || !live.length) { problem = 'Alerts are not switched on in Proa yet.'; break; }
    let ok = false;
    for (const x of live) {
      try {
        const r = await send(x.sub, message(a, appUrl, due.length + stuck.length), { jwk: keys.jwk, publicKey: keys.publicKey, contact: 'https://github.com/' + (process.env.GITHUB_REPOSITORY || 'proa'), urgent: a.urgent, fetchImpl });
        if (r.ok) ok = true;
        else if (r.gone) { gone.add(x.sub.endpoint); problem = 'Your phone switched alerts off. Open Proa and turn them on again.'; }
        else problem = `Apple's push service answered ${r.status}. ${r.reason}`.trim();
      } catch (e) { problem = 'Could not reach the push service: ' + e.message; }
    }
    // Only mark as sent when at least one phone took it, so a failed alert is tried again.
    if (ok) { delivered++; for (const k of a.keys) sent[k] = +now; }
  }
  // Titles stay out of the run log. It is private, but there is no reason to copy your tasks into it.
  if (!dry) log(`  delivered ${delivered} of ${out.length}${problem ? ' · ' + problem : ''}`);
  if (dry) return { out, delivered };

  let changed = delivered > 0;
  for (const [k, t] of Object.entries(sent)) if (+now - t > 45 * 86400000) { delete sent[k]; changed = true; }

  // Save health once a day, or whenever something changed, so the history stays short.
  const stamp = { ...health, ran: +now, problem, gone: [...gone] };
  if (delivered) stamp.delivered = +now;
  const news = changed || problem !== (health.problem || '') || gone.size !== (health.gone || []).length || ymd(new Date(health.ran || 0)) !== ymd(now);
  fs.mkdirSync(f('push'), { recursive: true });
  if (changed) fs.writeFileSync(f('push/sent.json'), JSON.stringify(sent, null, 1) + '\n');
  if (news) fs.writeFileSync(f('push/health.json'), JSON.stringify(stamp, null, 1) + '\n');

  if (now.getDay() === s.weeklyDay && now.getHours() * 60 + now.getMinutes() >= toMin(s.weeklyAt) - 60 && state.tasks.length) {
    const file = f(`reports/${weekKey(now, s)}.md`);
    if (!fs.existsSync(file)) { fs.mkdirSync(f('reports'), { recursive: true }); fs.writeFileSync(file, weeklyReport(state, now)); }
  }
  return { out, delivered, problem };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const dir = process.argv[2];
  if (!dir || !fs.existsSync(dir)) { console.error('Usage: node assistant/run.mjs <private data folder> [--dry]'); process.exit(1); }
  await run(dir, { dry: process.argv.includes('--dry') });
}
