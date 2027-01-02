// Settings, first-time setup, and the step-by-step guides for connecting things.

import { S, place, saveSettings, exportAll, importBackup, eventCount, todayStr } from './store.js';
import * as db from './db.js';
import { toMin, fmtTime } from './core/parse.js';
import { taskAlerts, dailyAlerts } from './core/alerts.js';
import { PROVIDERS, listModels } from './core/llm.js';
import { esc, toast, openSheet, closeSheet, sheetKind, copyText, dayLabel, isPhoneApp, isIPhone, pl, isWindows } from './ui.js';
import { connect, disconnect, syncNow, checkSaving, status, onStatus, DATA_REPO } from './sync.js';
import { canPush, turnOn, turnOff, sendTest } from './push.js';
import { sendReminders, remindersVia, saveFile } from './send.js';
import { loadAi, context, bringIn } from './coach.js';
import { themeSheet, currentName } from './theme.js';
import { APPS } from './core/links.js';
import { MODEL } from './handoff.js';
import { archive } from './flows.js';

const ago = (ms) => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'just now' : m < 60 ? pl(m, 'minute') + ' ago' : m < 1440 ? pl(Math.round(m / 60), 'hour') + ' ago' : pl(Math.round(m / 1440), 'day') + ' ago'; };

export async function settings() {
  const [gh, alerts, sc, ai] = await Promise.all([db.kvGet('github'), db.kvGet('alerts'), remindersVia(), db.kvGet('ai')]);
  const s = S.settings;
  const item = (k, l, d, v) => `<button class="set" data-o="${k}"><span>${l}<small>${esc(d)}</small></span><i>${esc(v || '')} ›</i></button>`;
  const b = openSheet('Settings', `
    ${item('theme', 'Theme', 'Light, Dark, Midnight, or your own colors', currentName())}
    ${item('day', 'Your day and alert hours', `Day ${fmtTime(s.start)} to ${fmtTime(s.end)}. Alerts ${fmtTime(s.alertFrom)} to ${fmtTime(s.alertTo)}.`)}
    ${item('github', 'Private backup and sync', gh ? `${gh.owner}/${gh.repo}. ${status.waiting ? pl(status.waiting, 'change') + ' waiting.' : status.at ? 'Saved ' + ago(status.at) + '.' : ''}` : 'Not connected. Your tasks are only on this phone.', gh ? 'On' : 'Off')}
    ${item('alerts', 'Alerts when Proa is closed', alerts?.on ? 'Can arrive hours late. For deadlines, also use Alerts with no internet.' : 'Deadlines, urgent things, must-dos and anything with a time.', alerts?.on ? 'On' : 'Off')}
    ${item('reminders', 'Alerts with no internet', sc ? 'Through Apple Reminders. Tap to update them.' : 'Your iPhone keeps the alerts itself, so they ring on time.', sc ? 'On' : 'Off')}
    ${item('upcoming', 'What will be sent next', 'See every alert before it happens')}
    ${item('ai', 'AI coach', ai?.key ? `${PROVIDERS[ai.provider]?.name}. Your own key.` : 'Uses your Claude plan. No key to buy.', 'On')}
    ${item('apps', 'Connect other apps', 'Google, Mindloft, YouTube, shopping, maps, calls and more')}
    ${item('history', 'History', 'Everything finished or let go. Nothing is ever deleted.')}
    ${item('backup', 'Backup and restore', `${pl(eventCount(), 'entry', 'entries')} in your history. Also brings in your tasks from the first Proa.`)}
    <p class="hint" style="margin-top:16px">Proa 2.1. Works offline. No tracking and no ads.</p>`, 'settings');
  const go = { theme: () => themeSheet(settings), day: daySheet, github: githubSheet, alerts: alertsSheet, reminders: remindersSheet, upcoming, ai: aiSheet, apps, history: archive, backup };
  b.onclick = (e) => { const k = e.target.closest('[data-o]')?.dataset.o; if (k) go[k](); };
}
const back = (b) => { const x = b.querySelector('#s-back'); if (x) x.onclick = settings; };
const BACK = '<button class="ghost" id="s-back">Back to settings</button>';

export function welcome() {
  const b = openSheet('Welcome to Proa', `<p>Proa helps you finish what you plan: a first tiny step for each task, alerts that name what to do, and one good question when something keeps slipping.</p>
    ${isIPhone() && !isPhoneApp() ? '<div class="banner"><p><b>First, put Proa on your Home Screen.</b> In Safari tap Share, then Add to Home Screen, then Add. Open Proa from its new icon and set it up there. Safari and the icon keep separate data.</p></div>' : ''}
    <div class="field"><label for="n-n">Your first name (optional)</label><input id="n-n" autocomplete="off"></div>
    <div class="field two"><div><label class="lbl" for="n-s">Day starts</label><input id="n-s" type="time" value="${S.settings.start}"></div><div><label class="lbl" for="n-e">Bedtime</label><input id="n-e" type="time" value="${S.settings.end}"></div></div>
    <div class="foot"><button class="btn" id="n-go">Start</button></div>
    <p class="hint" style="margin-top:14px">Had the first Proa inside Claude? Start here, then open Settings, Backup and restore.</p>`, 'welcome');
  b.querySelector('#n-go').onclick = () => {
    const start = b.querySelector('#n-s').value || '06:00', end = b.querySelector('#n-e').value || '21:30';
    if (toMin(end) < toMin(start) + 60) { toast('Bedtime should be later than the start of the day.'); return; }
    saveSettings({ name: b.querySelector('#n-n').value.trim().slice(0, 40), start, end, onboarded: true, ...place() });
    navigator.storage?.persist?.().catch(() => {});
    closeSheet(); toast('All set. Add your first task below.');
  };
}

function daySheet() {
  const s = S.settings;
  const time = (k, l) => `<div><label class="lbl" for="s-${k}">${l}</label><input type="time" id="s-${k}" value="${s[k]}"></div>`;
  const num = (k, l) => `<div><label class="lbl" for="s-${k}">${l}</label><input type="number" inputmode="numeric" min="1" max="365" id="s-${k}" value="${s[k]}"></div>`;
  const b = openSheet('Your day and alert hours', `<div class="field"><label for="s-name">First name</label><input id="s-name" value="${esc(s.name)}"></div>
    <div class="field two">${time('start', 'Day starts')}${time('end', 'Bedtime')}</div>
    <div class="field two">${time('alertFrom', 'Alerts from')}${time('alertTo', 'Alerts until')}</div><p class="hint">Outside these hours Proa stays quiet. An alert for something very early goes out the evening before.</p>
    <div class="field two">${time('digestAt', 'Morning list')}${time('middayAt', 'Midday nudge')}</div>
    <div class="field two">${time('wrapAt', 'Wrap-up')}${time('weeklyAt', 'Sunday check-up')}</div>
    <div class="field two">${num('wrapEvery', 'Wrap-up every … days')}${num('askAfter', 'Ask why after … times')}</div>
    <div class="field two">${num('decideAfter', 'Ask to keep it after … times')}${num('reviewFirst', 'First check on wishes (days)')}</div>
    <div class="field two">${num('reviewEvery', 'Then every … days')}<div></div></div>
    <div class="foot">${BACK}<button class="btn" id="s-save">Save</button></div>`, 'day');
  back(b);
  b.querySelector('#s-save').onclick = () => {
    const n = {};
    for (const i of b.querySelectorAll('input')) { const k = i.id.slice(2); n[k] = i.type === 'number' ? Math.min(365, Math.max(1, Math.round(+i.value) || s[k])) : i.type === 'time' ? i.value || s[k] : i.value.trim().slice(0, 40); }
    if (toMin(n.end) < toMin(n.start) + 60 || toMin(n.alertTo) < toMin(n.alertFrom) + 60) { toast('Each end time should be at least an hour after its start.'); return; }
    if (n.decideAfter <= n.askAfter) { toast('“Ask to keep it” should come after “Ask why”.'); return; }
    saveSettings(n); settings(); toast('Saved.');
  };
}

// ---- private GitHub backup --------------------------------------------------------------

async function githubSheet() {
  const c = await db.kvGet('github');
  const guess = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : '';
  const owner = c?.owner || guess;
  const link = `https://github.com/settings/personal-access-tokens/new?name=Proa&description=${encodeURIComponent('Lets Proa on my phone save to my private repository')}&contents=write${owner ? '&target_name=' + encodeURIComponent(owner) : ''}`;
  const b = openSheet('Private backup and sync', c ? `<div class="tot" id="g-st"></div><p class="hint" style="margin-top:10px">${esc(c.owner)}/${esc(c.repo)}, private. Changes made offline wait here and go up by themselves next time Proa is open with internet.</p>
      <ul class="guide" id="g-res" role="status" hidden></ul>
      <div class="foot"><button class="btn" id="g-now">Save now</button><button class="ghost" id="g-check">Check saving</button></div><div class="foot"><button class="ghost" id="g-new">Change the token</button><button class="ghost danger" id="g-off">Disconnect</button></div><div class="foot"><button class="ghost" id="g-end">Token ends: ${c.ends === 'never' ? 'never' : c.ends ? dayLabel(c.ends) : 'not set'}</button></div><div class="foot">${BACK}</div>` : form(), 'github');
  back(b);
  function form() {
    return `<p>Proa saves every change to a private GitHub repository that only you can open. That is also what lets your background assistant work while Proa is closed.</p>
      <ol class="guide"><li>On GitHub, have a <b>private</b> repository named <b>${DATA_REPO}</b>.</li>
      <li><a href="${esc(link)}" target="_blank" rel="noopener">Make a token</a>. Under Repository access choose <b>Only select repositories</b> and pick only <b>${DATA_REPO}</b>. Under Permissions, <b>Contents</b> should say <b>Read and write</b>. Leave everything else alone.</li><li>Copy the token and paste it here.</li></ol>
      <div class="field two"><div><label class="lbl" for="g-o">GitHub username</label><input id="g-o" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(owner)}"></div><div><label class="lbl" for="g-r">Repository</label><input id="g-r" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(c?.repo || DATA_REPO)}"></div></div>
      <div class="field"><label for="g-t">Token</label><input id="g-t" type="password" autocomplete="off" placeholder="github_pat_…"></div>
      <div class="field"><label for="g-e">The day the token ends (GitHub shows it)</label><input id="g-e" type="date"></div>
      <p class="hint">Proa warns you 10 days before, so saving never stops by surprise. You can also add it later.</p>
      <p class="hint">The token stays on this phone. It is never part of a backup and can only open that one repository.</p>
      <div class="foot">${BACK}<button class="btn" id="g-go">Connect</button></div>`;
  }
  const wire = () => {
    b.querySelector('#g-go').onclick = async (e) => {
      const cfg = { owner: b.querySelector('#g-o').value.trim(), repo: b.querySelector('#g-r').value.trim(), token: b.querySelector('#g-t').value.trim(), ends: b.querySelector('#g-e').value };
      if (!cfg.owner || !cfg.repo || !cfg.token) { toast('Fill in all three.'); return; }
      e.target.disabled = true; e.target.textContent = 'Checking…';
      try { await connect(cfg); if (status.state === 'error') throw new Error(status.text); if (sheetKind() === 'github') settings(); toast('Connected. Your tasks are backed up.'); }
      catch (err) { toast(err.message); e.target.disabled = false; e.target.textContent = 'Connect'; }
    };
  };
  if (!c) { wire(); return; }
  const show = () => { const el = b.querySelector('#g-st'); if (el) el.textContent = status.text + (status.waiting ? ` ${pl(status.waiting, 'change')} waiting.` : ''); };
  show(); onStatus(show);
  b.querySelector('#g-now').onclick = () => syncNow();
  b.querySelector('#g-check').onclick = async (e) => {
    const btn = e.target, out = b.querySelector('#g-res'), paint = (rows, end = '') => { out.innerHTML = rows.map((r) => `<li>${r.ok ? '✓' : '✗'} ${esc(r.text)}</li>`).join('') + end; };
    btn.disabled = true; btn.textContent = 'Checking…'; out.hidden = false; out.classList.remove('done'); paint([], '<li>Checking…</li>');
    const r = await checkSaving((rows) => paint(rows, '<li>Checking…</li>'));
    paint(r.rows, r.ok ? '<li><b>Saving works.</b></li>' : ''); out.classList.add('done');
    btn.disabled = false; btn.textContent = 'Check saving';
  };
  b.querySelector('#g-new').onclick = () => { b.innerHTML = form(); back(b); wire(); };
  b.querySelector('#g-end').onclick = tokenEnds;
  b.querySelector('#g-off').onclick = async () => { await disconnect(); settings(); toast('Disconnected. Your tasks are still on this phone and in the repository.'); };
}

/** GitHub doesn't let a web app see when its token ends, so Proa has to ask. */
export async function tokenEnds() {
  const c = await db.kvGet('github');
  if (!c) { githubSheet(); return; }
  const b = openSheet('When your token ends', `<p>The token is the key that lets Proa save to your private repository. GitHub gives most keys an end date. Nothing is lost when one ends, but changes wait on this device until you make a new one.</p>
    <ol class="guide"><li><a href="https://github.com/settings/personal-access-tokens" target="_blank" rel="noopener">Open your tokens on GitHub</a>.</li><li>Find the one for Proa. Under its name GitHub says when it expires.</li><li>Put that day here.</li></ol>
    <div class="field"><label for="k-d">Ends on</label><input id="k-d" type="date" value="${/^\d/.test(c.ends || '') ? esc(c.ends) : ''}"></div>
    <div class="foot"><button class="ghost" id="k-n">It has no end date</button><button class="btn" id="k-s">Save</button></div><div class="foot"><button class="ghost" id="k-new">I need a new token</button></div>`, 'token');
  const keep = async (ends, text) => { await db.kvSet('github', { ...(await db.kvGet('github')), ends }); closeSheet(); toast(text); document.dispatchEvent(new CustomEvent('proa:tips')); };
  b.querySelector('#k-s').onclick = () => { const v = b.querySelector('#k-d').value; if (!v) { toast('Pick the day first.'); return; } keep(v, `Saved. Proa warns you 10 days before ${dayLabel(v)}.`); };
  b.querySelector('#k-n').onclick = () => keep('never', 'Good. Proa won’t ask again.');
  b.querySelector('#k-new').onclick = async () => { await githubSheet(); document.querySelector('#g-new')?.click(); };
}

// ---- alerts --------------------------------------------------------------------------------

async function alertsSheet() {
  const on = (await db.kvGet('alerts'))?.on, gh = await db.kvGet('github'), h = await db.kvGet('push/health.json');
  const need = !gh ? 'Connect your private repository first. The assistant that sends alerts lives there.' : !canPush() ? (isIPhone() && !isPhoneApp() ? 'Open Proa from its Home Screen icon. iPhone only allows alerts there.' : 'This browser cannot receive alerts.') : '';
  const b = openSheet('Alerts when Proa is closed', `<p>A small assistant in your private repository checks your list about every 20 minutes during your alert hours and sends what matters, even when Proa is closed.</p>
    <ul class="guide"><li>Deadlines: the evening before, and 2 hours before</li><li>Things with a time: 10 minutes before. Events: 30 minutes before</li><li>At most three check-ins a day: morning list, one midday nudge, evening review</li></ul>
    <p class="hint">It needs internet, and GitHub sometimes runs a little late. For something you cannot miss, also use “Alerts with no internet”.</p>
    ${need ? `<div class="banner"><p>${need}</p></div>` : ''}
    ${on && h?.ran ? `<p class="hint">The assistant last reported ${ago(h.ran)}.${h.problem ? ' ' + esc(h.problem) : ''}</p>` : ''}
    <div class="foot">${on ? '<button class="btn" id="a-test">Send a test alert</button><button class="ghost" id="a-off">Turn off</button>' : `<button class="btn" id="a-on" ${need ? 'disabled style="opacity:.5"' : ''}>Turn on alerts</button>`}</div><div class="foot">${BACK}</div>`, 'alerts');
  back(b);
  const act = (id, fn) => { const x = b.querySelector(id); if (x) x.onclick = async () => { x.disabled = true; try { await fn(); } catch (e) { toast(e.message || 'That did not work. Try again.'); } x.disabled = false; }; };
  act('#a-on', async () => { await turnOn(); alertsSheet(); toast('Alerts are on. Send a test to be sure.'); });
  act('#a-off', async () => { await turnOff(); alertsSheet(); });
  act('#a-test', async () => toast((await sendTest()) ? 'Asked. Close Proa now. The alert should arrive within 2 minutes.' : 'No connection right now. Try again when you are online.'));
}

function upcoming() {
  const now = new Date();
  const items = [...dailyAlerts(S, now).filter((a) => a.at > now), ...taskAlerts(S, +now, +now + 7 * 86400000)].sort((a, b) => a.at - b.at).slice(0, 40);
  let last = '';
  const b = openSheet('What will be sent next', `<p class="hint">The next 7 days, as things stand now.</p>${items.map((a) => { const d = new Date(a.at), day = dayLabel(todayStr() && `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`); const head = day !== last ? `<h3 class="sec">${esc(day)}</h3>` : ''; last = day; return `${head}<div class="dec"><p>${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })} · ${esc(a.title)}</p><p class="hint">${esc(a.body)}</p></div>`; }).join('') || '<p class="empty">Nothing coming up. Give a task a time or a deadline and it will show here.</p>'}<div class="foot">${BACK}</div>`, 'upcoming');
  back(b);
}

// ---- Apple Shortcuts guides ---------------------------------------------------------------------

export async function remindersSheet() {
  if (isWindows()) {
    back(openSheet('Alerts with no internet', `<p>These live in Apple Reminders, so set them up from Proa <b>on your iPhone</b>. Your tasks are the same on both once the private backup is connected.</p><div class="foot">${BACK}</div>`, 'reminders'));
    return;
  }
  const via = await remindersVia();
  const b = openSheet('Alerts with no internet', `<p>Puts your alerts for the next 14 days in Apple Reminders. Your iPhone then rings by itself, on time, with no internet and Proa closed.</p>
    <p><b>Once, before the first time:</b> in Apple’s Reminders app, tap <b>Add List</b> and name it <b>Proa</b>. Keep your own reminders in other lists, because Proa replaces everything in this one.</p>
    <div class="foot"><button class="btn" id="r-claude">${via === 'claude' ? 'Update with Claude' : 'Let Claude add them'}</button></div>
    <p class="hint">No other setup. Uses your Claude plan, and needs internet only while Claude adds them.</p>
    <p class="hint">Do this after you plan, or when Proa says some alerts changed.</p>
    <details ${via === 'shortcut' ? 'open' : ''}><summary>Or use an Apple Shortcut</summary><p class="hint">About 5 minutes to build once. After that it’s one tap and never needs internet.</p>
      <div class="foot">${via === 'shortcut' ? '<button class="btn" id="r-go">Update with the Shortcut</button>' : ''}<button class="ghost" id="r-how">Show me how to build it</button></div></details>
    <div class="foot">${BACK}</div>`, 'reminders');
  back(b);
  b.querySelector('#r-claude').onclick = () => sendReminders('claude');
  b.querySelector('#r-how').onclick = () => shortcutGuide('reminders');
  if (via === 'shortcut') b.querySelector('#r-go').onclick = () => { closeSheet(); sendReminders('shortcut'); };
}

const GUIDES = {
  reminders: { title: 'Set up offline alerts', key: 'shortcut', name: 'Proa Reminders',
    intro: 'A one-time setup of about 5 minutes in Apple’s free Shortcuts app. Button names can differ slightly between iOS versions.',
    steps: ['In <b>Reminders</b>, make a new list named <b>Proa</b>. Keep your own reminders in other lists, because Proa replaces everything in this one.', 'In <b>Shortcuts</b>, tap <b>+</b> and name it exactly <b>Proa Reminders</b>.', 'Add <b>Find Reminders</b>. Add the filter <b>List is Proa</b>, then <b>Is Completed is No</b>.', 'Add <b>Remove Reminders</b>. It should say it removes the <b>Reminders</b> found above.', 'Add <b>Split Text</b>. For the text choose <b>Shortcut Input</b>, split by <b>New Lines</b>.', 'Add <b>Repeat with Each</b>, using <b>Split Text</b>. The next steps go <b>inside</b> the repeat.', 'Add <b>Split Text</b> on <b>Repeat Item</b>. Separator: <b>Custom</b>, then type <b>|</b>', 'Add <b>Get Item from List</b>: <b>First Item</b>.', 'Add <b>Get Item from List</b>: <b>Item at Index 2</b>, from the second Split Text.', 'Add <b>Add New Reminder</b>. Text: the first item. List: <b>Proa</b>. Turn on <b>Alert</b> and set its time to the second item.', 'Tap <b>Done</b>, come back here and run it. iPhone will ask for permission the first time.'] },
  note: { title: 'Set up Apple Notes', key: 'shortcutNote', name: 'Proa Note', intro: 'About 1 minute, one time.',
    steps: ['In <b>Notes</b>, make a note titled <b>Proa</b>.', 'In <b>Shortcuts</b>, tap <b>+</b> and name it exactly <b>Proa Note</b>.', 'Add <b>Append to Note</b>. Text: <b>Shortcut Input</b>. Note: <b>Proa</b>.', 'Tap <b>Done</b> and come back here.'] },
};
export function shortcutGuide(kind) {
  const g = GUIDES[kind];
  const b = openSheet(g.title, `<p>${g.intro}</p><ol class="guide">${g.steps.map((s) => `<li>${s}</li>`).join('')}</ol><div class="foot"><button class="btn" id="q-ok">I made it</button>${BACK}</div>`, 'guide');
  back(b);
  b.querySelector('#q-ok').onclick = async () => { await db.kvSet(g.key, true); if (kind === 'reminders') { await db.kvSet('remindVia', 'shortcut'); remindersSheet(); } else { closeSheet(); toast('Ready. Use “Send to another app” on any task.'); } };
}

async function apps() {
  const c = await db.kvGet('github');
  const api = `https://api.github.com/repos/${c?.owner || 'YOUR-USERNAME'}/${c?.repo || DATA_REPO}/contents/inbox/`;
  const b = openSheet('Connect other apps', `<h3 class="sec">Out of Proa</h3><p class="hint">Open any task and tap “Send to another app”. The ones that fit the task come first. Proa can open Mindloft, Claude, email, Apple’s own apps, ${APPS.map((a) => a.name).join(', ')}. No sign-in and nothing to set up.</p>
    <h3 class="sec">Into Proa</h3><p class="hint">Claude reads your Google account with its own connection and makes a list. You see every item before it is added.</p>
    <button class="big" data-in="calendar">From Google Calendar<small>Your next 14 days, as events</small></button>
    <button class="big" data-in="gmail">From Gmail<small>Things in your email that need you to do something</small></button>
    <h3 class="sec">Other ways in</h3><p>Everything comes in through one door: the <b>inbox</b> folder in your private repository. Anything saved there becomes a task.</p>
    <details><summary>From the share sheet (email, YouTube, Amazon, Safari)</summary><p class="hint">Needs internet when you share. Make this Shortcut once:</p>
      <ol class="guide"><li>Name it <b>Send to Proa</b>. In its details turn on <b>Show in Share Sheet</b>.</li><li>Add <b>Text</b> and put <b>Shortcut Input</b> in it.</li><li>Add <b>Base64 Encode</b>. Set line breaks to <b>None</b>.</li><li>Add <b>Format Date</b> with <b>Current Date</b>, custom format <span class="code">yyyyMMddHHmmss</span></li>
      <li>Add <b>Get Contents of URL</b> with this address, then the formatted date, then .txt<span class="code">${esc(api)}</span></li><li>Method <b>PUT</b>. Header <b>Authorization</b> with the value <b>Bearer</b>, a space, then a token. Make a second token for this, the same way as for Proa.</li><li>Request body <b>JSON</b>: <b>message</b> = Send to Proa, <b>content</b> = the Base64 text.</li></ol></details>
    <details><summary>From Claude</summary><p>In a Claude chat that has your private repository connected, say: “Add a task to my Proa inbox: …”. Claude can also turn emails into tasks if you connect Gmail there. Use this when you are online.</p></details>
    <details><summary>With no internet</summary><p>Copy text in any app, then tap the button below. It becomes a task right here.</p></details>
    <div class="foot"><button class="btn" id="c-paste">Add from the clipboard</button>${BACK}</div>`, 'apps');
  back(b);
  b.onclick = (e) => { const k = e.target.closest('[data-in]')?.dataset.in; if (k) bringIn(k); };
  b.querySelector('#c-paste').onclick = async () => {
    let t = '';
    try { t = (await navigator.clipboard.readText()).trim(); } catch { toast('iPhone did not allow reading the clipboard. Paste into the Add box instead.'); return; }
    if (!t) { toast('The clipboard is empty.'); return; }
    closeSheet(); document.dispatchEvent(new CustomEvent('proa:capture', { detail: t }));
  };
}

// ---- AI ----------------------------------------------------------------------------------------

async function aiSheet() {
  const a = (await db.kvGet('ai')) || { provider: 'openrouter', key: '', model: '' };
  const b = openSheet('AI coach', `<p><b>Your Claude plan, with no key.</b> Type a question in the Coach tab. Proa copies it with your task list and opens Claude. You paste it there, then bring the answer back, and Proa offers the changes for you to accept.</p>
    <p class="hint">In Claude, choose ${MODEL} as the model. High effort gives more careful answers, but it uses up your limits faster than Medium.</p>
    <p class="hint">Claude also leaves up to 3 ideas on your home screen each morning, once your private backup is connected.</p>
    <details ${a.key ? 'open' : ''}><summary>Answers right inside Proa instead</summary>
    <p class="hint">This way needs a key. Anthropic doesn’t let other apps use a Claude plan directly, and its keys are billed per use. OpenRouter has some free models.</p>
    <div class="field"><label for="i-p">Service</label><select id="i-p">${Object.values(PROVIDERS).map((p) => `<option value="${p.id}" ${p.id === a.provider ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select><p class="hint" id="i-h"></p></div>
    <div class="field"><label for="i-k">Key</label><input id="i-k" type="password" autocomplete="off" value="${esc(a.key)}"></div>
    <div class="field"><label for="i-m">Model</label><select id="i-m"></select><button class="ghost sm" id="i-l" style="margin-top:8px">Load the list of models</button></div>
    <details><summary>See exactly what gets sent</summary><p class="hint">Sent only when you press Send in the coach. Your key stays on this device.</p><span class="code" style="max-height:260px;overflow:auto">${esc(context('example question'))}</span></details>
    <div class="foot"><button class="btn" id="i-s">Save</button>${a.key ? '<button class="ghost danger" id="i-x">Turn off</button>' : ''}</div></details><div class="foot">${BACK}</div>`, 'ai');
  back(b);
  const P = b.querySelector('#i-p'), M = b.querySelector('#i-m'), K = b.querySelector('#i-k');
  const fill = (list, pick) => { M.innerHTML = list.map((m) => `<option value="${esc(m.id)}">${esc(m.label)}${m.free ? ' (free)' : ''}</option>`).join('') || '<option value="">Load the list first</option>'; if (pick) M.value = pick; };
  const change = () => { const p = PROVIDERS[P.value]; b.querySelector('#i-h').textContent = p.keyHelp; const list = [...p.models]; if (a.model && a.provider === P.value && !list.some((m) => m.id === a.model)) list.unshift({ id: a.model, label: a.model }); fill(list, a.provider === P.value ? a.model : p.defaultModel); };
  change(); P.onchange = change;
  b.querySelector('#i-l').onclick = async () => { try { fill(await listModels(P.value, K.value.trim()), M.value); toast('List loaded.'); } catch (e) { toast(e.message); } };
  b.querySelector('#i-s').onclick = async () => { if (!K.value.trim() || !M.value) { toast('Add a key and choose a model.'); return; } await db.kvSet('ai', { provider: P.value, key: K.value.trim(), model: M.value }); await loadAi(); settings(); toast('The AI coach is on.'); };
  if (b.querySelector('#i-x')) b.querySelector('#i-x').onclick = async () => { await db.kvSet('ai', undefined); await loadAi(); settings(); };
}

// ---- backup --------------------------------------------------------------------------------------

function backup() {
  const b = openSheet('Backup and restore', `<p>A backup holds every task, its full history, your answers and your coach chats. It never includes your GitHub token or AI key.</p>
    <div class="foot"><button class="btn" id="b-f">Save a backup file</button><button class="ghost" id="b-c">Copy it</button></div>
    <h3 class="sec">Restore, or bring in the first Proa</h3><p class="hint">In the first Proa, tap the gear, then Copy a backup. Paste it here. Nothing you already have is replaced.</p>
    <textarea id="b-t" aria-label="Paste a backup" placeholder="Paste a backup here"></textarea><div class="field"><label for="b-i">Or choose a backup file</label><input id="b-i" type="file" accept=".json,application/json,text/plain"></div>
    <div class="foot"><button class="btn" id="b-r">Restore</button>${BACK}</div>`, 'backup');
  back(b);
  b.querySelector('#b-f').onclick = () => saveFile(`proa-backup-${todayStr()}.json`, exportAll(), 'application/json');
  b.querySelector('#b-c').onclick = () => copyText(exportAll(), 'Backup copied.');
  b.querySelector('#b-r').onclick = async () => {
    const file = b.querySelector('#b-i').files[0], text = file ? await file.text() : b.querySelector('#b-t').value;
    try { const r = await importBackup(text); closeSheet(); toast(r.kind === 'full' ? `Restored ${pl(r.added, 'entry', 'entries')}.` : `Brought in ${pl(r.added, 'task')}.`); }
    catch { toast('That does not look like a Proa backup.'); }
  };
}
