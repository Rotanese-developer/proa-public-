// Starts Proa, draws the main screens, and decides what each tap does.

import * as store from './store.js';
import { S, getT, patch, todayStr } from './store.js';
import { ymd, parseYmd, addDays, toMin, fmtTime, fmtDur, parseQuick } from './core/parse.js';
import { sections, stage, pushed, wrapDue, weeklyDue } from './core/rules.js';
import { pendingChanges } from './core/checkup.js';
import { $, $$, esc, pl, toast, dayLabel, REPEATS, KINDS, list, row, greeting, nowMin, tomStr, closeSheet, sheetOpen, sheetKind, isPhoneApp, isIPhone } from './ui.js';
import * as act from './actions.js';
import { open, byTime, wins, load, dueNow, pickNext, pace, topBlocker } from './actions.js';
import { askWhy, askDecide, reviewWish } from './why.js';
import { startFocus, setupFocus } from './focus.js';
import { editSheet, planFlow, wrapFlow, weeklyFlow, taskHistory } from './flows.js';
import { isOver, readHolidays, sameClock } from './core/day.js';
import { applyTheme } from './theme.js';
import { searchSheet } from './search.js';
import { timeline, onDay, clashText, fillGap } from './timeline.js';
import * as db from './db.js';
import { settings, welcome, tokenEnds, remindersSheet } from './settings.js';
import { renderCoach, setupCoach, loadAi, loadIdeas, currentIdeas, closeIdeas, describe, apply, applied } from './coach.js';
import { startSync, schedule, onStatus, status } from './sync.js';
import { checkAlerts } from './push.js';
import { sendReminders, remindersBehind } from './send.js';

let ready = false, view = 'today', upDay = null, showAllStuck = false, alertProblem = '', behind = null, waiting = null, tips = {}, holidays = [], upMode = 'list', fine = new Set();

// ---- the coach's one line at the top ------------------------------------------------------

function coachLine() {
  const t = todayStr(), m = nowMin(), end = toMin(S.settings.end), o = open(), d = S.days[t] || {}, now = new Date();
  const soon = o.filter((x) => x.date === t && x.time && toMin(x.time) > m && toMin(x.time) - m <= 45).sort(byTime)[0];
  if (soon) return { text: `${soon.title} ${soon.kind === 'event' ? 'starts' : 'is set for'} ${fmtTime(soon.time)}, ${fmtDur(toMin(soon.time) - m)} from now.${soon.firstStep ? ` First step: ${soon.firstStep}.` : ''}`, act: soon.kind === 'event' ? null : ['Start early', 'focus', soon.id] };
  // The check-up goes through leftovers and stuck tasks itself, so it comes before both.
  if (weeklyDue(S.weekly, now, S.settings, S.tasks)) return { text: 'Sunday check-up: did last week go the way you said? About 10 minutes, here or with Claude.', act: ['Start', 'weekly'] };
  const due = new Set(dueNow().map((x) => x.id));
  const stuck = o.filter((x) => stage(x, S.settings) && !due.has(x.id)).sort((a, b) => pushed(b) - pushed(a))[0];
  if (stuck) return stage(stuck, S.settings) === 'decide'
    ? { text: `“${stuck.title}” has been put off ${pushed(stuck)} times. Decide once: today, later, or let it go.`, act: ['Decide', 'decide', stuck.id] }
    : { text: `“${stuck.title}” keeps slipping. That usually means something specific is in the way. One question can find it.`, act: ['Find out', 'why', stuck.id] };
  const over = o.filter((x) => x.date && x.date < t && x.kind !== 'event');
  if (over.length) return { text: `${pl(over.length, 'thing')} left from earlier days. Give each one a day or let it go, so they stop piling up.`, act: ['Sort them', 'to-stuck'] };
  if (m >= end - 105 && wrapDue(S.days, now, S.settings)) return { text: "A 3-minute wrap-up closes the last two days and sets tomorrow's first step.", act: ['Wrap up', 'wrap'] };
  const L = load(t);
  if (m < end && L.over > 15) return { text: `Today's list needs about ${fmtDur(L.need)}, but you have ${fmtDur(L.free)} left. Keep the must-dos and slide the flexible ones.`, act: ['Lighten today', 'lighten'] };
  if (!d.planned && m < 13 * 60) return { text: 'No must-dos picked for today yet. Choosing up to 3 takes about 3 minutes.', act: ['Plan today', 'plan'] };
  const loose = o.filter((x) => x.date === t && !x.time && x.kind !== 'event');
  if (m >= 13 * 60 && loose.length >= 2) return { text: `${loose.length} things for today have no time yet. A set time makes starting much more likely.`, act: ['Pick a time', 'open', loose[0].id] };
  const b = topBlocker();
  if (b) return { text: `“${b.l}” got in the way ${b.n} times in the last two weeks. ${b.tip}` };
  const nx = pickNext();
  if (nx && !due.has(nx.id)) return { text: `Next up: ${nx.title}.${nx.firstStep ? ` Start with: ${nx.firstStep}.` : ' Tap it to add a first tiny step.'}`, act: ['Start', 'focus', nx.id] };
  const p = pace();
  if (p && p.r >= 1.25) return { text: `Things take you about ${p.r.toFixed(1)}× your guess, so plans here are padded for that.` };
  if (due.size) return { text: 'Handle the one below first: start it, finish it, or give it a new time.' };
  if (!o.some((x) => x.date === t && !isOver(x, now))) return { text: m < end ? 'Nothing on today yet. Add one thing you want done, with a time.' : 'Day done. Rest up.' };
  return { text: 'Everything due right now is handled.' };
}

// ---- drawing the screens --------------------------------------------------------------------

function drawStrip() {
  const s = toMin(S.settings.start), e = Math.max(toMin(S.settings.end), s + 60), m = nowMin(), t = todayStr();
  const pct = (x) => Math.max(0, Math.min(100, ((x - s) / (e - s)) * 100)), here = pct(m);
  $('#s-past').style.width = here + '%';
  $('#s-boat').style.left = here + '%';
  $('#s-boat').style.transform = `translateX(-${here}%)`;
  $('#s-start').textContent = fmtTime(S.settings.start);
  $('#s-end').textContent = fmtTime(S.settings.end);
  $('#s-blocks').innerHTML = open().filter((x) => x.date === t && x.time).map((x) => { const a = toMin(x.time), w = Math.max(1.5, pct(a + (x.est || (x.kind === 'event' ? 60 : 30))) - pct(a)); return `<i class="blk ${x.kind === 'event' ? 'e' : x.must === t ? 'm' : ''}" style="left:${pct(a)}%;width:${w}%"></i>`; }).join('');
  const L = load(t);
  $('#t-load').innerHTML = m >= e ? 'Your day window has closed. Rest counts too.' : `Open time left: ${fmtDur(L.free)} · ${L.need ? `Today's list needs ~${fmtDur(L.need)}` : "Nothing on today's list yet"}${L.over > 10 ? ` · <b>over by ${fmtDur(L.over)}</b>` : ''}`;
}

function drawNudge() {
  const d = dueNow(), el = $('#nudge'), bar = $('#nbar');
  $('#tb-n').textContent = d.length;
  $('#tb-n').classList.toggle('hide', !d.length);
  if (navigator.setAppBadge) (d.length ? navigator.setAppBadge(d.length) : navigator.clearAppBadge()).catch(() => {});
  bar.classList.toggle('hide', !d.length || view === 'today');
  if (d.length) $('#nbar-t').textContent = d.length === 1 ? `“${d[0].title}” needs you` : `${d.length} things need you now`;
  el.classList.toggle('hide', !d.length);
  if (!d.length) return;
  const t = d[0], ev = t.kind === 'event', id = esc(t.id), s = stage(t, S.settings);
  el.innerHTML = `<p class="nk">${ev ? 'Coming up' : 'Needs you now'}${d.length > 1 ? ' · 1 of ' + d.length : ''}</p><h3>${esc(t.title)}</h3>
    <p class="nm">${ev ? 'Starts ' + fmtTime(t.time) : 'Set for ' + fmtTime(t.time) + (t.date < todayStr() ? ` (${dayLabel(t.date)})` : '')}</p>${t.firstStep ? `<p class="nstep">First step: ${esc(t.firstStep)}</p>` : ''}
    <div class="nb">${ev ? `<button class="btn" data-act="ack" data-id="${id}">Got it</button>` : `<button class="btn" data-act="focus" data-id="${id}">Start now</button><button class="ghost" data-act="toggle" data-id="${id}">It's done</button>`}</div>
    ${ev ? '' : `<div class="nb2"><span>Not now:</span><button class="ghost sm" data-act="snooze" data-min="10" data-id="${id}">10 min</button><button class="ghost sm" data-act="snooze" data-min="60" data-id="${id}">1 hour</button><button class="ghost sm" data-act="tomorrow" data-id="${id}">Tomorrow</button><button class="ghost sm" data-act="${s === 'decide' ? 'decide' : 'why'}" data-id="${id}">${s === 'decide' ? 'Keep it?' : "What's in the way?"}</button></div>`}`;
}

/** At most one notice, the most important one. */
function drawBanner() {
  const say = (text, a, l, no) => `<div class="banner ${no ? 'two' : ''}"><p>${text}</p><button class="ghost" data-act="${a}">${l}</button>${no ? `<button class="ghost" data-act="${no}">Not now</button>` : ''}</div>`;
  let h = '';
  if (waiting) h = say('A new version of Proa is ready.', 'update', 'Update');
  else if (store.storageError) h = say(esc(store.storageError), 'settings', 'Settings');
  else if (isIPhone() && !isPhoneApp()) h = say('<b>Put Proa on your Home Screen:</b> tap Share, then Add to Home Screen. Alerts only work from there.', 'settings', 'Settings');
  else if (status.state === 'error') h = say(esc(status.text), 'settings', 'Fix');
  else if (alertProblem) h = say(esc(alertProblem), 'settings', 'Fix');
  else if (status.state === 'off' && S.tasks.length >= 3) h = say('Your tasks are only on this phone. Connect your private backup so nothing can be lost.', 'settings', 'Set up');
  else if (tips.ends) h = say(esc(tips.ends), 'token', 'Fix');
  else if (behind) h = say(`${pl(behind, 'alert')} changed since Apple Reminders was last updated.`, 'reminders', 'Update');
  else if (tips.askEnds) h = say('When does your GitHub token end? Tell Proa, and it will warn you before saving stops.', 'token', 'Answer', 'tip-ends');
  else if (tips.offline) h = say('Alerts from GitHub can arrive hours late. Your iPhone can keep them itself, so they ring on time with no internet.', 'offline-alerts', 'Set up', 'tip-offline');
  $('#banner').innerHTML = h;
}

const stuckButtons = (t) => {
  const s = stage(t, S.settings);
  if (s === 'decide') return [['decide', 'Keep it or let it go?', 'why'], ['today', 'Today']];
  if (s === 'ask') return [['why', "What's in the way?", 'why'], ['today', 'Today'], ['tomorrow', 'Tomorrow']];
  return [['today', 'Today'], ['tomorrow', 'Tomorrow'], ['later', 'Later'], ['letgo', 'Let go']];
};
const changeText = (c) => {
  if (c.do === 'done') return `Check off “${c.title}”`;
  if (c.do === 'letgo') return `Let go of “${c.title}”`;
  const bits = [c.date && dayLabel(c.date), c.time && fmtTime(c.time), c.firstStep && `start: ${c.firstStep}`].filter(Boolean).join(', ');
  return `${c.do === 'add' ? 'Add' : 'Plan'} “${c.title}”${bits ? ` (${bits})` : ''}`;
};
/** Marks the check-up as dealt with, so it is offered only once. */
const closeCheckup = () => { for (const w of S.weekly.filter((x) => x.by === 'claude' && !x.applied)) store.saveWeekly(w.id, { applied: true }); };
function applyCheckup() {
  const changes = pendingChanges(S);
  store.batch(() => {
    for (const c of changes) {
      if (c.do === 'done') { act.complete(c.id); continue; }
      if (c.do === 'letgo') { store.letGo(c.id, 'decided in the check-up'); continue; }
      const plan = Object.fromEntries(Object.entries({ date: c.date, time: c.time, firstStep: c.firstStep, cue: c.cue }).filter(([, v]) => v));
      if (c.do === 'add') act.newTask({ title: c.title, ...plan }); else patch(c.id, { ...plan, snooze: null, quiet: null }, 'planned', { from: 'check-up' });
    }
    closeCheckup();
  });
  toast('Your list is up to date.');
}
function reviewRow(r) {
  const card = (title, text, a, l, id = '') => `<li class="rowwrap"><div class="row"><span class="evdot" aria-hidden="true"></span><button class="rmain" data-act="${a}" data-id="${esc(id)}"><span class="rt">${title}</span><span class="rm">${text}</span></button></div><div class="qb"><button class="why" data-act="${a}" data-id="${esc(id)}">${l}</button></div></li>`;
  if (r.type === 'weekly') return card('Sunday check-up', 'Did it happen, what stopped the rest, three promises. About 10 minutes, here or with Claude.', 'weekly', 'Start');
  if (r.type === 'wrap') return card('Wrap up the last two days', "Decide what is left and set tomorrow's first step. About 3 minutes.", 'wrap', 'Wrap up');
  const t = getT(r.id);
  if (r.type === 'wish') return card(esc(t.title), `Saved ${pl(Math.max(1, Math.round((Date.now() - t.created) / 86400000)), 'day')} ago. Still want ${t.kind === 'buy' ? 'to buy' : 'to watch'} this?`, 'wish', 'Decide', t.id);
  return row(t, { showDate: true, quick: [['keep', 'Keep'], ['open', 'Edit'], ['letgo', 'Let go']] });
}

function drawToday() {
  const t = todayStr(), m = nowMin(), d = S.days[t] || {}, late = m >= 17 * 60;
  $('#t-date').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  $('#t-hello').textContent = greeting();
  drawStrip();
  const c = coachLine();
  $('#cl-text').textContent = c.text;
  $('#cl-act').innerHTML = c.act ? `<button class="btn" data-act="${c.act[1]}" data-id="${esc(c.act[2] || '')}">${esc(c.act[0])}</button>` : '';
  drawNudge();
  drawBanner();
  $('#rit').innerHTML = `${late ? '' : `<button class="ghost" data-act="plan">${d.planned ? "Adjust today's plan" : 'Plan today'}</button>`}<button class="ghost" data-act="wrap">${d.wrapped ? 'Wrap-up done' : 'Wrap up'}</button>${late ? '<button class="ghost" data-act="plan-tomorrow">Plan tomorrow</button>' : ''}`;

  const { due, stuck, review } = sections(S, new Date()), nudged = dueNow()[0]?.id;
  let h = '';
  const nx = pickNext();
  if (nx && nx.id !== nudged && !dueNow().some((x) => x.id === nx.id)) h += `<div class="nowcard"><p class="hint">Right now, the best next move</p><h3>${esc(nx.title)}</h3>${nx.firstStep ? `<p>Start with: <b>${esc(nx.firstStep)}</b></p>` : '<p class="hint">No first step yet. A tiny first step makes starting much easier.</p>'}<div class="nb"><button class="btn" data-act="focus" data-id="${esc(nx.id)}">Start</button>${nx.firstStep ? '' : `<button class="ghost" data-act="open" data-id="${esc(nx.id)}">Add a first step</button>`}</div></div>`;

  h += holidayLine(t) + clashCards(t);
  h += `<h2 class="sec">Due today <small>${due.length || ''}</small></h2>`;
  h += due.length ? list(due, (x) => (stage(x, S.settings) ? { quick: [stuckButtons(x)[0]] } : {})) : `<div class="empty"><p>Nothing due today. Type a task below in plain words. Try one:</p><div class="chips" style="justify-content:center">${['Essay draft due fri 5pm 90m', 'Laundry sat morning #chore', 'Call home every sun 4pm', 'Buy desk lamp'].map((x) => `<button class="chip" data-act="example" data-x="${esc(x)}">${esc(x)}</button>`).join('')}</div></div>`;

  h += `<h2 class="sec" id="h-stuck">Overdue and stalled <small>${stuck.length || ''}</small></h2>`;
  h += stuck.length ? `<ul class="list">${(showAllStuck ? stuck : stuck.slice(0, 5)).map((x) => row(x, { showDate: true, quick: stuckButtons(x) })).join('')}</ul>${stuck.length > 5 && !showAllStuck ? `<button class="ghost" data-act="all-stuck" style="margin-top:8px">Show all ${stuck.length}</button>` : ''}` : '<p class="hint">Nothing is overdue or stuck.</p>';

  const ideas = currentIdeas(), changes = pendingChanges(S), n = review.length + (ideas ? 1 : 0) + (changes.length ? 1 : 0);
  h += `<h2 class="sec">Things to review <small>${n || ''}</small></h2>`;
  if (changes.length) h += `<div class="nowcard" style="margin-top:4px"><p class="hint">From your check-up with Claude</p>${changes.map((c) => `<p class="said">${esc(changeText(c))}</p>`).join('')}<div class="nb"><button class="btn" data-act="checkup-apply">Update my list</button><button class="ghost" data-act="checkup-skip">Leave it as it is</button></div></div>`;
  if (ideas) h += `<div class="nowcard" style="margin-top:4px"><p class="hint">From your background coach${ideas.written ? ', ' + esc(ideas.written) : ''}</p>${ideas.note ? `<p>${esc(ideas.note)}</p>` : ''}${ideas.list.map((s, i) => `<p class="said"><b>${esc(describe(s.change))}</b><br>${esc(s.why)}<br><button class="btn sm" data-act="idea" data-i="${i}" style="margin-top:8px">Apply</button></p>`).join('')}<div class="nb"><button class="ghost" data-act="ideas-done">Done with these</button></div></div>`;
  h += review.length ? `<ul class="list">${review.slice(0, 8).map(reviewRow).join('')}</ul>` : ideas || changes.length ? '' : '<p class="hint">Nothing to review right now.</p>';

  const past = open().filter((x) => x.date === t && isOver(x, new Date())).sort(byTime);
  if (past.length) h += `<details><summary>Over today (${past.length})</summary>${list(past)}</details>`;
  const w = wins(t);
  if (w.length) h += `<details><summary>Wins today (${w.length})</summary><ul class="list">${w.map((x) => `<li class="row done"><span class="chk"><span></span></span><span class="rmain"><span class="rt">${esc(x.title)}</span></span></li>`).join('')}</ul></details>`;
  const net = status.state === 'waiting' ? (navigator.onLine ? `Not on GitHub yet: ${pl(status.waiting, 'change')}. Safe here, and Proa keeps trying.` : `Offline is fine. ${pl(status.waiting, 'change')} saved here, waiting to go up.`) : status.state === 'ok' ? 'Backed up.' : status.state === 'busy' ? 'Saving…' : '';
  h += `<p class="note">${net}</p>`;
  $('#t-lists').innerHTML = h;
}

const holidayOn = (d) => holidays.find((h) => h.date === d);
const holidayLine = (d) => { const h = holidayOn(d); return h ? `<p class="hol"><b>${esc(h.name)}.</b> ${esc(h.who || 'Public')} holiday${h.real && h.real !== h.date ? ` (day off for ${esc(dayLabel(h.real))})` : ''}. Offices and banks are likely closed. The college keeps its own calendar, so check.</p>` : ''; };
const clashCards = (d) => clashText(d).filter((c) => !fine.has(c.key)).slice(0, 2).map((c) => `<div class="banner two"><p>${esc(c.text)}</p><button class="ghost" data-act="open" data-id="${esc(c.id)}">Move one</button><button class="ghost" data-act="clash-ok" data-k="${esc(c.key)}">That’s fine</button></div>`).join('');

function drawUp() {
  const now = new Date();
  $('#week').innerHTML = Array.from({ length: 7 }, (_, i) => {
    const d = ymd(addDays(now, i)), L = load(d), n = onDay(d).length, p = L.free ? Math.min(100, (L.need / L.free) * 100) : 100, h = holidayOn(d);
    return `<button class="wd ${d === upDay ? 'sel' : ''}" data-act="day" data-d="${d}" aria-pressed="${d === upDay}" aria-label="${esc(dayLabel(d))}, ${pl(n, 'item')}${h ? ', ' + esc(h.name) : ''}"><small>${i ? parseYmd(d).toLocaleDateString(undefined, { weekday: 'short' }) : 'Today'}</small><b>${parseYmd(d).getDate()}</b><span class="hd ${h ? '' : 'no'}"></span><span class="bar"><i class="${L.over > 10 ? 'over' : ''}" style="width:${n ? Math.max(8, p) : 0}%"></i></span><small>${n || ''}</small></button>`;
  }).join('');
  const all = onDay(upDay), items = all.filter((x) => x.date === upDay), again = all.filter((x) => x.date !== upDay), L = load(upDay), end = ymd(addDays(now, 6));
  const far = open().filter((x) => x.date && x.date > end).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))), off = holidays.filter((h) => h.date > end && h.date <= ymd(addDays(now, 120))).slice(0, 4);
  // A repeat is only a preview of a later day. Checking it off there would finish today's, so it has no check box.
  const shown = again.filter((x) => upMode !== 'time' || !x.time); // the timeline already has the ones with a time
  const repeats = shown.length ? `<h3 class="sec">Repeats on this day</h3><ul class="list">${shown.map((x) => `<li class="row"><span class="evdot" aria-hidden="true"></span><button class="rmain" data-act="open" data-id="${esc(x.id)}"><span class="rt">${esc(x.title)}</span><span class="rm">${[x.time && fmtTime(x.time), REPEATS[x.repeat]].filter(Boolean).join(' · ')}</span></button></li>`).join('')}</ul>` : '';
  const body = upMode === 'time' ? timeline(upDay, items.filter((x) => !x.time).length) + list(items.filter((x) => !x.time)) + repeats : (items.length ? list(items) : again.length ? '' : '<p class="empty">Nothing here yet.</p>') + repeats;
  $('#up-body').innerHTML = `<div class="dayhead"><h2>${esc(dayLabel(upDay))}</h2><button class="ghost sm" data-act="plan-day" data-d="${upDay}">${S.days[upDay]?.planned ? 'Re-plan' : 'Plan this day'}</button></div><p class="hint">Open time ${fmtDur(L.free)} · needs ~${fmtDur(L.need)}${L.over > 10 ? ` · over by ${fmtDur(L.over)}` : ''}</p>
    <div class="chips modes" role="group" aria-label="How to show the day">${[['list', 'List'], ['time', 'Timeline']].map(([k, l]) => `<button class="chip ${upMode === k ? 'on' : ''}" aria-pressed="${upMode === k}" data-act="up-mode" data-m="${k}">${l}</button>`).join('')}</div>
    ${holidayLine(upDay)}${clashCards(upDay)}${body}${far.length ? '<h2 class="sec">Further out</h2>' + list(far, { showDate: true }) : ''}${off.length ? `<h2 class="sec">Holidays coming up</h2><ul class="list">${off.map((h) => `<li class="row"><span class="evdot" aria-hidden="true"></span><div class="rmain"><span class="rt">${esc(h.name)}</span><span class="rm">${esc([dayLabel(h.date), h.who].filter(Boolean).join(' · '))}</span></div></li>`).join('')}</ul>` : ''}`;
}

function drawLater() {
  const l = open().filter((x) => !x.date).sort((a, b) => (b.created || 0) - (a.created || 0));
  const group = (title, items, quick) => (items.length ? `<h2 class="sec">${title} <small>${items.length}</small></h2>${list(items, { quick })}` : '');
  const days = [['today', 'Today'], ['tomorrow', 'Tomorrow'], ['pick', 'Pick a day'], ['letgo', 'Let go']], wish = [['wish', 'Decide'], ['pick', 'Pick a day'], ['letgo', 'Let go']];
  $('#later-body').innerHTML = (group('Tasks', l.filter((x) => x.kind === 'task' && !x.quiet), days) + group('To buy', l.filter((x) => x.kind === 'buy'), wish) + group('To watch', l.filter((x) => x.kind === 'watch'), wish) + group('Kept quiet until Sunday', l.filter((x) => x.quiet), days) + group('Events without a day', l.filter((x) => x.kind === 'event'), days)) || '<p class="empty">Nothing waiting without a day. Clean slate.</p>';
}

function draw() {
  if (view === 'today') drawToday();
  else { drawNudge(); if (view === 'up') drawUp(); if (view === 'later') drawLater(); }
}
function go(v) {
  view = v;
  $$('.view').forEach((x) => x.classList.toggle('hide', x.id !== 'v-' + v));
  $$('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.go === v)));
  $('#capf').classList.toggle('hide', v === 'coach');
  $('#cof').classList.toggle('hide', v !== 'coach');
  $('#pv').innerHTML = '';
  if (v === 'up' && (!upDay || upDay < todayStr())) upDay = todayStr();
  if (v === 'coach') renderCoach();
  draw();
  if (v !== 'coach') scrollTo(0, 0);
}

// ---- adding a task ------------------------------------------------------------------------------

/** Looking at Friday and typing "9am" means Friday. */
const parse = (v) => parseQuick(v, new Date(), view === 'up' && upDay > todayStr() ? upDay : null);
const defaultDay = () => (view === 'later' ? null : view === 'up' ? upDay : todayStr());
function preview() {
  const v = $('#capin').value.trim();
  if (!v) { $('#pv').innerHTML = ''; return; }
  const p = parse(v), wish = p.kind === 'buy' || p.kind === 'watch';
  const c = [p.kind && KINDS[p.kind], p.date ? dayLabel(p.date) : wish ? 'No day' : dayLabel(defaultDay()), p.time && fmtTime(p.time), p.deadline && 'Deadline', p.urgent && 'Urgent', p.est && '~' + fmtDur(p.est), p.repeat && REPEATS[p.repeat], ...p.tags.map((t) => '#' + t)].filter(Boolean);
  $('#pv').innerHTML = c.map((x) => `<span>${esc(x)}</span>`).join('');
}
function capture(text) {
  if (!ready) { toast('One moment, opening your list…'); return; }
  const p = parse(text);
  if (!p.title) { toast('Add a few words for the task.'); return; }
  const t = act.newTask(p, defaultDay());
  $('#capin').value = ''; $('#pv').innerHTML = '';
  const where = t.date ? dayLabel(t.date) + (t.time ? ' at ' + fmtTime(t.time) : '') : 'Later';
  const clash = t.time && clashText(t.date).find((c) => c.ids.includes(t.id));
  toast(clash ? `Added. ${clash.text}` : `Added: ${where}${t.firstStep || t.kind !== 'task' ? '.' : '. Tap it to add a first step.'}`, () => store.letGo(t.id, 'added by mistake'));
}

// ---- taps ------------------------------------------------------------------------------------------

const ACTIONS = {
  toggle: (id) => act.toggle(id), open: (id) => (getT(id).done || getT(id).gone ? taskHistory(id) : editSheet(id)), focus: (id) => startFocus(id),
  why: (id) => askWhy(id), decide: (id) => askDecide(id), wish: (id) => reviewWish(id),
  snooze: (id, b) => act.snooze(id, +b.dataset.min), today: (id) => act.postpone(id, todayStr()), tomorrow: (id) => act.postpone(id, tomStr()), later: (id) => act.postpone(id, null), letgo: (id) => act.release(id),
  ack: (id) => patch(id, { ack: todayStr() }, 'seen'), keep: (id) => { patch(id, { seen: true }, 'kept'); toast('Kept.'); },
  pick: (id, b) => {
    const li = b.closest('li');
    let i = li.querySelector('input[type=date]');
    if (!i) { i = Object.assign(document.createElement('input'), { type: 'date', min: todayStr() }); i.setAttribute('aria-label', 'Pick a day'); i.style.cssText = 'margin:0 0 10px 48px;width:calc(100% - 48px)'; li.appendChild(i); i.onchange = () => { if (i.value) act.postpone(id, i.value); }; }
    i.focus(); try { i.showPicker?.(); } catch { /* the field is there to tap */ }
  },
  plan: () => planFlow(todayStr()), 'plan-tomorrow': () => planFlow(tomStr()), 'plan-day': (_, b) => planFlow(b.dataset.d), wrap: wrapFlow, weekly: weeklyFlow, lighten: () => act.lighten(),
  'to-stuck': () => $('#h-stuck')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 'all-stuck': () => { showAllStuck = true; draw(); }, day: (_, b) => { upDay = b.dataset.d; draw(); },
  example: (_, b) => { $('#capin').value = b.dataset.x; preview(); $('#capin').focus(); },
  'up-mode': (_, b) => { upMode = b.dataset.m; db.kvSet('upMode', upMode); draw(); $(`[data-m=${upMode}]`)?.focus(); },
  'clash-ok': (_, b) => { fine.add(b.dataset.k); db.kvSet('clashOk', [...fine].slice(-100)); draw(); },
  gap: (_, b) => fillGap(b.dataset.d, +b.dataset.a, +b.dataset.b, (at) => { $('#capin').value = `${b.dataset.d === todayStr() ? ' today' : ''} ${fmtTime(at).toLowerCase().replace(' ', '')}`; preview(); $('#capin').focus(); $('#capin').setSelectionRange(0, 0); }),
  token: tokenEnds, 'offline-alerts': remindersSheet, 'tip-ends': () => noTip('askEnds'), 'tip-offline': () => noTip('offline'),
  settings, reminders: () => sendReminders(),
  idea: (_, b) => { const s = currentIdeas().list[+b.dataset.i]; const n = apply([s.change]); currentIdeas().list.splice(+b.dataset.i, 1); if (!currentIdeas().list.length) closeIdeas(); draw(); toast(applied(n)); }, 'ideas-done': closeIdeas, 'checkup-apply': applyCheckup, 'checkup-skip': closeCheckup,
  update: () => waiting?.postMessage('update'),
};
document.addEventListener('click', (e) => {
  const tab = e.target.closest('[data-go]');
  if (tab) { go(tab.dataset.go); return; }
  const b = e.target.closest('[data-act]');
  if (!b || b.closest('#fl')) return;
  const id = b.dataset.id;
  if (id && !getT(id)) return;
  ACTIONS[b.dataset.act]?.(id, b);
});
/** "Not now" hides a tip for 30 days. */
const noTip = (k) => { tips[k] = null; db.kvSet('tip:' + k, Date.now()); drawBanner(); };
const search = () => searchSheet({ openTask: (id) => ACTIONS.open(id), openChat: () => { closeSheet(); go('coach'); } });
$('#b-set').onclick = settings;
$('#b-find').onclick = search;
$('#sh-x').onclick = closeSheet;
$('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet' && sheetKind() !== 'welcome') closeSheet(); });
addEventListener('keydown', (e) => {
  // On the laptop: "/" or Ctrl+K opens the search, unless you are typing.
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
  if (!sheetOpen() && ready && !document.querySelector('.focus:not(.hide)') && ((e.key === '/' && !typing) || (e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey)))) { e.preventDefault(); search(); return; }
  if (!sheetOpen()) return;
  if (e.key === 'Escape') closeSheet();
  if (e.key === 'Tab') { // keep the keyboard inside the open sheet
    const f = [...$('#sheet').querySelectorAll('button,input,select,textarea,a[href],summary')].filter((x) => (x.checkVisibility ? x.checkVisibility() : x.offsetParent) && !x.disabled);
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f.at(-1).focus(); } else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
  }
});
$('#capin').addEventListener('input', preview);
$('#capf').addEventListener('submit', (e) => { e.preventDefault(); const v = $('#capin').value.trim(); if (v) capture(v); });
document.addEventListener('proa:reminders', () => { behind = 0; draw(); });
document.addEventListener('proa:draw', draw);
document.addEventListener('proa:tips', slowChecks);
document.addEventListener('proa:go', (e) => go(e.detail));
document.addEventListener('proa:capture', (e) => { const lines = e.detail.split('\n').map((x) => x.trim()).filter(Boolean); go('today'); $('#capin').value = lines.join(' ').slice(0, 300); preview(); $('#capin').focus(); });

/** Alerts open Proa at the right place: #/t/ID, #/t/ID/why, #/wrap, #/weekly, #/today */
function route(hash) {
  const [, a, id, more] = (hash || '').split('/');
  if (!a) return;
  history.replaceState(null, '', location.pathname);
  if (sheetOpen()) closeSheet();
  go('today');
  if (a === 'wrap') wrapFlow();
  if (a === 'weekly') weeklyFlow();
  if (a === 't' && getT(id)) { const t = getT(id); if (t.done || t.gone) taskHistory(id); else if (more === 'why') (stage(t, S.settings) === 'decide' ? askDecide : askWhy)(id); else editSheet(id); }
}

// ---- start -----------------------------------------------------------------------------------------

async function slowChecks() {
  try {
    alertProblem = await checkAlerts(); behind = await remindersBehind();
    const gh = await db.kvGet('github'), asked = async (k) => Date.now() - ((await db.kvGet('tip:' + k)) || 0) < 30 * 86400000, left = gh?.ends > '0' && gh.ends !== 'never' ? Math.round((parseYmd(gh.ends) - parseYmd(todayStr())) / 86400000) : null;
    tips = {
      ends: left === null || left > 10 ? '' : left < 0 ? `Your GitHub token ended ${dayLabel(gh.ends)}. Make a new one so saving works again.` : `Your GitHub token ends ${left ? 'in ' + pl(left, 'day') : 'today'}. After that, saving stops until you make a new one.`,
      askEnds: !!gh && !gh.ends && !(await asked('askEnds')),
      offline: isIPhone() && behind === null && !!(await db.kvGet('alerts'))?.on && !(await asked('offline')),
    };
  } catch (e) { console.warn(e); }
  if (view === 'today' && !sheetOpen()) drawBanner();
}
const loadHolidays = async () => { holidays = readHolidays((await db.kvGet('holidays')) || ''); };
function offlineCopy() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    if (!reg) return;
    const ready = () => { if (reg.waiting && navigator.serviceWorker.controller) { waiting = reg.waiting; draw(); } };
    ready();
    reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', ready));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && navigator.onLine) reg.update().catch(() => {}); });
  }, (e) => console.warn('No offline copy', e));
  let reloading = false;
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !reloading) { reloading = true; location.reload(); } });
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.go) route(e.data.go); });
}

async function start() {
  try { await store.init(); }
  catch (e) { console.error(e); $('#cl-text').textContent = 'Proa could not open its storage on this device. Turn off Private Browsing, or close other Proa windows, then try again.'; return; }
  await Promise.all([loadAi(), loadIdeas(), loadHolidays()]);
  fine = new Set((await db.kvGet('clashOk')) || []);
  upMode = (await db.kvGet('upMode')) === 'time' ? 'time' : 'list';
  applyTheme();
  ready = true;
  setupFocus(); setupCoach();
  // Keep the time zone and address current, so alerts are right if you travel or move Proa.
  // Guam and Saipan share one clock. iPhones switch between the two names, and that is not a change.
  const p = store.place();
  if (S.settings.onboarded && (!sameClock(S.settings.tz, p.tz) || (S.settings.appUrl !== p.appUrl && location.protocol === 'https:'))) store.saveSettings(p);
  store.onChange(async (from) => {
    if (from === 'sync') { await Promise.all([loadIdeas(), loadHolidays()]); if (sheetKind() !== 'theme') applyTheme(); }
    if (!sheetOpen() || from === 'local') draw();
    if (from === 'local') { schedule(); clearTimeout(slowChecks.t); slowChecks.t = setTimeout(slowChecks, 3000); }
  });
  // Events are only tidied once this device has the newest changes, in case you moved one on the other device.
  // A laptop that slept for hours still says "backed up", so the last save must also be recent.
  const tidy = () => {
    if (status.state === 'off' || (status.state === 'ok' && Date.now() - status.at < 60000)) act.tidyEvents();
    else if (status.state === 'ok' && act.untidy()) schedule(300);
  };
  let was = '';
  onStatus(async (s) => { if (s.state === was) return; was = s.state; tidy(); if (s.state === 'ok') { await Promise.all([loadIdeas(), loadHolidays()]); slowChecks(); } if (view === 'today' && !sheetOpen()) draw(); });
  go('today');
  if (!S.settings.onboarded) welcome();
  route(location.hash);
  addEventListener('hashchange', () => route(location.hash));
  offlineCopy();
  await startSync();
  slowChecks();
  // Keep times fresh, but never redraw while you are typing or have a sheet open.
  const tick = () => { if (!sheetOpen() && document.visibilityState === 'visible') { tidy(); draw(); } };
  setInterval(tick, 20000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { tick(); slowChecks(); } });
}
start();
