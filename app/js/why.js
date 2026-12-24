// What happens when you keep postponing something.
//   after 2 times: one question about what is really in the way, then one real change
//   after 4 times: should this stay active? today, later, quietly, or let it go

import { S, getT, patch, todayStr } from './store.js';
import { fmtTime, fromMin, toMin } from './core/parse.js';
import { pushed } from './core/rules.js';
import { blocker, suggestOrder, patternLine, question } from './core/blockers.js';
import { openSheet, closeSheet, esc, toast, dayLabel, tomStr, nowMin, pl } from './ui.js';
import { release, setDate } from './actions.js';
import { startFocus } from './focus.js';
import { aiReady, askAbout } from './coach.js';

const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const hist = (id) => S.history.get(id) || [];

/** Step 1: pick the closest reason. The likeliest ones for this task come first. */
export function askWhy(id) {
  const t = getT(id);
  if (!t) return;
  const order = suggestOrder(t, hist(id));
  const b = openSheet("What's in the way?", `<h3 class="fq">${esc(t.title)}</h3>
    ${pushed(t) ? `<p class="hint">${esc(patternLine(t, hist(id)))}</p>` : '<p class="hint">Pick the closest one.</p>'}
    <div class="pick" id="w-pick"></div>
    <div class="foot"><button class="ghost" id="w-skip">Not now</button></div>`, 'why');
  const draw = (all) => {
    const show = all ? order : order.slice(0, 5);
    b.querySelector('#w-pick').innerHTML = show.map((x) => `<button data-k="${x.k}">${esc(x.l)}</button>`).join('') + (all ? '' : '<button data-k="+">Something else…</button>');
  };
  draw(false);
  b.querySelector('#w-pick').onclick = (e) => {
    const k = e.target.closest('button')?.dataset.k;
    if (k === '+') draw(true);
    else if (k) askOne(id, k);
  };
  b.querySelector('#w-skip').onclick = closeSheet;
}

/** Step 2: one question about this exact task. */
function askOne(id, k) {
  const t = getT(id), q = question(t, k, hist(id));
  const b = openSheet(blocker(k).l, `<p class="ask">${esc(q.text)}</p>
    ${q.last ? `<p class="said">Last time you said: “${esc(q.last)}”</p>` : ''}
    <textarea id="w-a" rows="3" aria-label="Your answer" placeholder="${esc(q.ph)}"></textarea>
    <div class="foot"><button class="ghost" id="w-back">Back</button><button class="btn" id="w-next">Next</button></div>
    ${aiReady() ? '<div class="foot"><button class="ghost" id="w-ai">Think it through with the coach</button></div>' : ''}`, 'why');
  b.querySelector('#w-back').onclick = () => askWhy(id);
  if (b.querySelector('#w-ai')) b.querySelector('#w-ai').onclick = () => {
    closeSheet();
    askAbout(`I keep putting off "${t.title}". What's in the way: ${blocker(k).l.toLowerCase()}. ${b.querySelector('#w-a').value.trim()}\nAsk me one short question that helps me see the real barrier, then suggest one small change.`);
  };
  b.querySelector('#w-next').onclick = () => {
    const a = b.querySelector('#w-a').value.trim().slice(0, 1000);
    if (!a) { toast('A few words are enough.'); b.querySelector('#w-a').focus(); return; }
    // Saved right away, so your answer is kept even if you stop here.
    patch(id, { answer: { blocker: k, text: a, at: Date.now() } }, 'answered', { blocker: k, question: q.text, answer: a });
    if (q.does === 'decide') askDecide(id); else makeChange(id, k, a, q.does);
  };
}

/** Step 3: turn the answer into one real change to the task. */
function makeChange(id, k, answer, does) {
  const t = getT(id);
  const short = cap(answer.split('\n')[0].slice(0, 140));
  const day = t.date && t.date >= todayStr() ? t.date : todayStr();
  const morning = fromMin(Math.min(toMin(S.settings.start) + 90, 11 * 60));
  const step = does === 'step' ? short : t.firstStep || '';
  const cue = k === 'place' ? "When I'm " + answer.replace(/^when i'?m\s+/i, '').split('\n')[0].slice(0, 100) : k === 'bored' ? 'With: ' + answer.split('\n')[0].slice(0, 100) : t.cue || '';
  const when = does === 'time' ? { d: k === 'energy' && nowMin() > 11 * 60 && day === todayStr() ? tomStr() : day, t: k === 'energy' ? morning : t.time || '' } : { d: day, t: t.time || '' };
  const b = openSheet('Make it easier to start', `<p class="said">You said: “${esc(answer)}”</p>
    <div class="field"><label for="w-step">First step</label><input id="w-step" placeholder="Something you can do in 5 minutes"></div>
    <div class="field"><label for="w-cue">Right after or together with</label><input id="w-cue" placeholder="After lunch, at my desk"></div>
    <div class="field two"><div><label class="lbl" for="w-d">Day</label><input id="w-d" type="date"></div><div><label class="lbl" for="w-t">Time</label><input id="w-t" type="time"></div></div>
    <p class="hint">${does === 'time' ? (k === 'energy' ? 'I suggested a morning slot. Change it if another time fits you better.' : 'Give it its own turn.') : 'I used your answer. Shorten it until it feels almost too easy.'}</p>
    <div class="foot"><button class="btn" id="w-go">Start 5 minutes now</button><button class="ghost" id="w-save">Save the plan</button></div>`, 'why');
  const f = (s) => b.querySelector(s);
  f('#w-step').value = step; f('#w-cue').value = cue; f('#w-d').value = when.d; f('#w-t').value = when.t;
  const save = () => patch(id, { firstStep: f('#w-step').value.trim(), cue: f('#w-cue').value.trim(), date: f('#w-d').value || null, time: f('#w-t').value || null, snooze: null, quiet: null }, 'planned', { after: 'answer' });
  f('#w-save').onclick = () => { const n = save(); closeSheet(); toast(`Set for ${dayLabel(n.date).toLowerCase()}${n.time ? ' at ' + fmtTime(n.time) : ''}.`); };
  f('#w-go').onclick = () => { save(); closeSheet(); startFocus(id, 5); };
}

/** After 4 postponements: should this stay active? */
export function askDecide(id) {
  const t = getT(id);
  if (!t) return;
  const n = pushed(t);
  const b = openSheet('Should this stay active?', `<h3 class="fq">${esc(t.title)}</h3>
    <p class="hint">${n ? `Put off ${pl(n, 'time')}. ` : ''}All four answers are fine. Carrying it around undecided is the tiring part.</p>
    ${t.answer ? `<p class="said">You said: “${esc(t.answer.text)}”</p>` : ''}
    <button class="big" data-c="today" aria-expanded="false">Do it today<small>Pick a time, or start 5 minutes right now</small></button><div id="d-today"></div>
    <button class="big" data-c="later" aria-expanded="false">Do it later, on a real day<small>You choose the day, so it stops floating</small></button><div id="d-later"></div>
    <button class="big" data-c="quiet" aria-expanded="false">Keep it, but stop reminding me<small>It comes back in the Sunday check-up</small></button>
    <button class="big" data-c="go" aria-expanded="false">Let it go<small>Its history is kept, and you can bring it back</small></button><div id="d-go"></div>`, 'decide');
  // Counting starts again from here, because a decision was made.
  const decided = (set, choice, why) => patch(id, { base: n, answer: null, snooze: null, ...set }, 'decided', { choice, ...(why ? { why } : {}) });
  b.onclick = (e) => {
    const x = e.target.closest('button');
    if (!x) return;
    const box = (c) => b.querySelector('#d-' + c);
    if (x.dataset.c) {
      b.querySelectorAll('.big').forEach((y) => y.setAttribute('aria-expanded', String(y === x)));
      for (const c of ['today', 'later', 'go']) box(c).innerHTML = '';
    }
    if (x.dataset.c === 'today') box('today').innerHTML = `<div class="field two"><input id="d-t" type="time" aria-label="Time" value="${t.time && toMin(t.time) > nowMin() ? t.time : ''}"><button class="ghost" data-do="today">Set it</button></div><div class="foot"><button class="btn" data-do="now">Start 5 minutes now</button></div>`;
    if (x.dataset.c === 'later') box('later').innerHTML = `<div class="field two"><input id="d-d" type="date" aria-label="Day" min="${tomStr()}"><input id="d-lt" type="time" aria-label="Time"></div><div class="foot"><button class="btn" data-do="later">Set it</button></div>`;
    if (x.dataset.c === 'quiet') { decided({ quiet: true, date: null, time: null, must: null }, 'quiet'); closeSheet(); toast('Quiet until the Sunday check-up.'); }
    if (x.dataset.c === 'go') box('go').innerHTML = `<p class="hint" style="margin-top:10px">What changed? (optional)</p><div class="chips" style="margin-top:8px">${['No longer needed', 'Someone else has it', 'Not worth the time', 'I changed my mind'].map((w) => `<button class="chip" data-why="${w}">${w}</button>`).join('')}</div><div class="foot"><button class="btn" data-why="">Let it go</button></div>`;
    if (x.dataset.why !== undefined) { closeSheet(); release(id, x.dataset.why); }
    if (x.dataset.do === 'now') { decided({ date: todayStr(), quiet: null }, 'today'); closeSheet(); startFocus(id, 5); }
    if (x.dataset.do === 'today') { decided({ date: todayStr(), time: b.querySelector('#d-t').value || null, quiet: null }, 'today'); closeSheet(); toast('On for today.'); }
    if (x.dataset.do === 'later') {
      const d = b.querySelector('#d-d').value;
      if (!d) { toast('Pick a day.'); return; }
      decided({ date: d, time: b.querySelector('#d-lt').value || null, must: null, quiet: null }, 'later'); closeSheet(); toast(`Set for ${dayLabel(d).toLowerCase()}.`);
    }
  };
}

/** "Still want this?" for purchases and videos: 14 days after saving, then every 32. */
export function reviewWish(id) {
  const t = getT(id);
  if (!t) return;
  const buy = t.kind === 'buy', days = Math.max(1, Math.round((Date.now() - t.created) / 86400000));
  const b = openSheet('Still want this?', `<h3 class="fq">${esc(t.title)}</h3>
    <p class="hint">Saved ${pl(days, 'day')} ago${t.reviewedAt ? ', and you kept it last time' : ''}.</p>
    ${t.url ? `<p><a href="${esc(t.url)}" target="_blank" rel="noopener noreferrer">Open the link</a></p>` : ''}
    <p class="ask">${buy ? 'What would this fix or replace in your life right now? If nothing comes to mind, that is an answer too.' : 'What were you hoping to get from this? Do you still need it?'}</p>
    <div class="field two"><input id="v-d" type="date" aria-label="Day" value="${tomStr()}"><button class="btn" id="v-set">${buy ? 'Buy it on this day' : 'Watch it on this day'}</button></div>
    <div class="foot"><button class="ghost" id="v-keep">Not yet. Ask in ${S.settings.reviewEvery} days</button></div>
    <div class="foot"><button class="ghost" id="v-done">${buy ? 'Already bought it' : 'Already watched it'}</button><button class="ghost" id="v-go">Let it go</button></div>`, 'wish');
  const f = (s) => b.querySelector(s);
  f('#v-set').onclick = () => { const d = f('#v-d').value; if (!d) { toast('Pick a day.'); return; } patch(id, { reviewedAt: Date.now(), seen: true }, 'reviewed', { choice: 'planned' }); setDate(id, d); closeSheet(); toast(`Set for ${dayLabel(d).toLowerCase()}.`); };
  f('#v-keep').onclick = () => { patch(id, { reviewedAt: Date.now(), seen: true }, 'reviewed', { choice: 'kept' }); closeSheet(); toast(`I'll ask again in ${S.settings.reviewEvery} days.`); };
  f('#v-done').onclick = () => { patch(id, { done: true, doneAt: Date.now() }, 'done'); closeSheet(); };
  f('#v-go').onclick = () => { closeSheet(); release(id); };
}
