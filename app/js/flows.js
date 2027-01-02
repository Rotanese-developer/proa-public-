// The longer screens: editing a task, planning, wrap-up, the Sunday review and history.

import { clashText } from './timeline.js';
import { isOver } from './core/day.js';
import { S, getT, saveTask, patch, saveDay, saveWeekly, bringBack, clone, batch, todayStr } from './store.js';
import { ymd, parseYmd, addDays, parseQuick, fmtTime, fmtDur } from './core/parse.js';
import { weekKey, stage, pushed, isWish, nextReview } from './core/rules.js';
import { RESULTS, REASONS, checkItems, lastHabits, challenge, timesBefore, feedback } from './core/checkup.js';
import { WRAP_BLOCKS, blockerLabel } from './core/blockers.js';
import { alertOn } from './core/alerts.js';
import { esc, pl, toast, openSheet, closeSheet, flow, list, meta, dayLabel, tomStr, nowMin, KINDS, REPEATS } from './ui.js';
import { open, byTime, wins, pace, load, newTask, setDate, release, complete, checkIn } from './actions.js';
import { askWhy } from './why.js';
import { startFocus } from './focus.js';
import { openSend } from './send.js';
import { askAbout, canAsk } from './coach.js';

const FIRST_STEPS = ['Open the file or page I need', 'Get out everything I need', 'Write one rough sentence', 'Read just one page'];

// ---- edit --------------------------------------------------------------------------

export function editSheet(id) {
  const old = getT(id);
  if (!old) return;
  const t = clone(old);
  const b = openSheet(KINDS[t.kind] || 'Task', `
  <div class="field"><label for="e-title">What</label><input id="e-title"></div>
  <div class="field"><div class="seg" id="e-kind" role="group" aria-label="Type">${Object.entries(KINDS).map(([k, l]) => `<button data-kind="${k}">${l}</button>`).join('')}</div></div>
  <div class="field two"><div><label class="lbl" for="e-date">Day</label><input id="e-date" type="date"></div><div><label class="lbl" for="e-time">Time</label><input id="e-time" type="time"></div></div>
  <p class="hint" id="e-when"></p>
  <div class="field"><div class="seg" id="e-flags"><button data-flag="must">Must-do</button><button data-flag="deadline">Deadline</button><button data-flag="urgent">Urgent</button><button data-flag="flex">Flexible</button></div></div>
  <div class="field work"><label for="e-first">First tiny step</label><input id="e-first" placeholder="Something you can do in 2 to 5 minutes"><div class="chips" style="margin-top:8px">${FIRST_STEPS.map((x) => `<button class="chip" data-first="${esc(x)}">${esc(x)}</button>`).join('')}</div></div>
  <div class="field work"><label for="e-cue">When, or right after what?</label><input id="e-cue" placeholder="After dinner / When I sit at my desk"><div class="preview" id="e-plan"></div></div>
  <div class="field"><span class="lbl" id="e-estl"></span><div class="chips" id="e-est">${[10, 15, 25, 30, 45, 60, 90, 120].map((n) => `<button class="chip" data-min="${n}">${fmtDur(n)}</button>`).join('')}</div><p class="hint" id="e-pace"></p></div>
  <div class="field work"><span class="lbl">Steps</span><ul class="steps" id="e-steps"></ul><div class="cap" style="margin-top:8px"><input id="e-new" aria-label="Add a step" placeholder="Add a step"><button class="ghost" id="e-add" type="button">Add</button></div></div>
  <div class="field two"><div><label class="lbl" for="e-rep">Repeats</label><select id="e-rep"><option value="">Never</option>${Object.entries(REPEATS).map(([k, l]) => `<option value="${k}">${l.charAt(0).toUpperCase() + l.slice(1)}</option>`).join('')}</select></div>
  <div><label class="lbl" for="e-alert">Alert when Proa is closed</label><select id="e-alert"><option value="auto">Automatic</option><option value="on">Always</option><option value="off">Never</option></select></div></div>
  <p class="hint" id="e-ahint"></p>
  <div class="field"><label for="e-url">Link</label><input id="e-url" type="url" inputmode="url" placeholder="https://"></div>
  <div class="field"><label for="e-notes">Notes</label><textarea id="e-notes"></textarea></div>
  <div class="foot"><button class="btn" id="e-save">Save</button><button class="ghost" id="e-focus">Focus on it</button></div>
  <div class="foot"><button class="ghost" id="e-stuck">I'm stuck on this</button><button class="ghost" id="e-ask">Ask the coach</button></div>
  <div class="foot"><button class="ghost" id="e-send">Send to another app</button><button class="ghost" id="e-hist">History</button></div>
  <div class="foot"><button class="ghost danger" id="e-go">Let it go</button></div>`, 'edit');
  const f = (s) => b.querySelector(s);
  const fields = { title: '#e-title', date: '#e-date', time: '#e-time', firstStep: '#e-first', cue: '#e-cue', url: '#e-url', notes: '#e-notes', repeat: '#e-rep', alert: '#e-alert' };
  for (const [k, q] of Object.entries(fields)) f(q).value = t[k] || (k === 'alert' ? 'auto' : '');
  const p = pace();
  f('#e-pace').textContent = p ? `Your tasks usually take ${p.r.toFixed(1)}× your guess (from ${p.n} timed tasks).` : 'Time a few tasks with Focus and Proa will learn how long things really take you.';

  const draw = () => {
    const date = f('#e-date').value || null, work = t.kind !== 'event';
    b.querySelectorAll('[data-kind]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.kind === t.kind)));
    b.querySelectorAll('[data-min]').forEach((x) => x.classList.toggle('on', +x.dataset.min === t.est));
    b.querySelectorAll('[data-flag]').forEach((x) => { x.setAttribute('aria-pressed', String(x.dataset.flag === 'must' ? !!t.must && t.must === date : !!t[x.dataset.flag])); });
    b.querySelectorAll('.work').forEach((x) => x.classList.toggle('hide', !work));
    f('#e-flags').classList.toggle('hide', !work); f('#e-stuck').classList.toggle('hide', !work); f('#e-focus').classList.toggle('hide', !work);
    f('#e-estl').textContent = work ? 'How long will it take?' : 'How long does it last?';
    const wish = { ...t, date, created: t.created };
    f('#e-when').textContent = !date && isWish(wish) ? `No day set. Proa will ask “still want this?” on ${dayLabel(nextReview(wish, S.settings))}.` : '';
    const cue = f('#e-cue').value.trim(), first = f('#e-first').value.trim() || f('#e-title').value.trim();
    f('#e-plan').textContent = cue ? `${/^(when|after|before|with)/i.test(cue) ? cue.charAt(0).toUpperCase() + cue.slice(1) : 'After ' + cue}, I will ${first.charAt(0).toLowerCase() + first.slice(1)}.` : 'A clear moment to start makes follow-through much more likely.';
    f('#e-steps').innerHTML = (t.steps || []).map((s, i) => `<li class="${s.done ? 'd' : ''}"><button class="chk" data-s="${i}" aria-label="Toggle step"><span></span></button><span>${esc(s.t)}</span><button class="ghost sm" data-x="${i}">Remove</button></li>`).join('');
    const now = { ...t, date, time: f('#e-time').value || null, alert: f('#e-alert').value };
    f('#e-ahint').textContent = now.alert === 'auto' ? `Automatic means: alert for deadlines, urgent things, must-dos and anything with a time. Right now that is ${alertOn(now) ? 'yes' : 'no'}.` : '';
  };
  draw();
  b.oninput = draw;
  b.onchange = draw;
  b.addEventListener('click', (e) => {
    const x = e.target.closest('button');
    if (!x) return;
    const d = x.dataset;
    if (d.kind) t.kind = d.kind;
    else if (d.min) t.est = t.est === +d.min ? null : +d.min;
    else if (d.first) f('#e-first').value = d.first;
    else if (d.flag === 'must') { const day = f('#e-date').value || todayStr(); f('#e-date').value = day; t.must = t.must === day ? null : day; if (t.must) t.flex = false; }
    else if (d.flag) { t[d.flag] = !t[d.flag]; if (t.flex && d.flag === 'flex') { t.must = null; t.urgent = false; t.deadline = false; } else t.flex = d.flag === 'flex'; }
    else if (d.s) t.steps[+d.s].done = !t.steps[+d.s].done;
    else if (d.x) t.steps.splice(+d.x, 1);
    else return;
    draw();
  });
  const addStep = () => { const v = f('#e-new').value.trim(); if (v) { (t.steps = t.steps || []).push({ t: v, done: false }); f('#e-new').value = ''; draw(); } };
  f('#e-add').onclick = addStep;
  f('#e-new').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); addStep(); } };

  /** Save what is on the form. Moving a day that already came counts as postponing. */
  const save = () => {
    const n = clone(t);
    for (const [k, q] of Object.entries(fields)) n[k] = f(q).value.trim() || null;
    n.title = n.title || old.title;
    for (const k of ['firstStep', 'cue', 'notes']) n[k] = n[k] || '';
    if (n.url && !/^https?:\/\//i.test(n.url)) n.url = /^[\w-]+(\.[\w-]+)+/.test(n.url) ? 'https://' + n.url : null;
    const later = !!old.date && old.date <= todayStr() && old.kind !== 'event' && n.date !== old.date && (!n.date || n.date > old.date);
    if (later) n.moved = (old.moved || 0) + 1;
    if (n.date !== old.date || n.time !== old.time) n.snooze = null;
    if (n.date !== old.date && n.date) n.quiet = null;
    if (n.must && n.must !== n.date) n.must = null;
    if (n.repeat && !n.date) n.date = todayStr();
    n.seen = true;
    saveTask(n, later ? 'postponed' : 'edited');
    return later;
  };
  f('#e-save').onclick = () => { const later = save(); closeSheet(); const c = getT(id)?.time && clashText(getT(id).date).find((x) => x.ids.includes(id)); if (!(later && checkIn(id))) toast(getT(id)?.kind === 'event' && !getT(id).repeat && isOver(getT(id), new Date()) ? 'Saved. That time has passed, so the event counts as over.' : c ? `Saved. ${c.text}` : 'Saved.'); };
  f('#e-focus').onclick = () => { save(); closeSheet(); startFocus(id); };
  f('#e-stuck').onclick = () => { save(); askWhy(id); };
  f('#e-ask').onclick = () => { save(); closeSheet(); askAbout(`Help me get moving on "${getT(id).title}".`); };
  f('#e-send').onclick = () => { save(); openSend(id); };
  f('#e-hist').onclick = () => { save(); taskHistory(id); };
  f('#e-go').onclick = () => { closeSheet(); release(id); };
}

// ---- planning --------------------------------------------------------------------

function decideList(items, target) {
  return items.map((x) => `<div class="dec"><p>${esc(x.title)}</p><p class="hint" style="margin:-4px 0 6px">${esc(meta(x, true).join(' · '))}</p>
    <div class="chips"><button class="chip" data-d="go" data-id="${esc(x.id)}">${esc(dayLabel(target))}</button><button class="chip" data-d="pick" data-id="${esc(x.id)}">Pick a day</button><button class="chip" data-d="later" data-id="${esc(x.id)}">Later</button><button class="chip" data-d="drop" data-id="${esc(x.id)}">Let go</button></div>
    <input type="date" class="hide" data-day="${esc(x.id)}" aria-label="Pick a day" style="margin-top:8px"></div>`).join('');
}
function bindDecide(box, target, again) {
  box.onclick = (e) => {
    const x = e.target.closest('[data-d]');
    if (!x) return;
    const id = x.dataset.id;
    if (x.dataset.d === 'go') setDate(id, target);
    if (x.dataset.d === 'later') setDate(id, null);
    if (x.dataset.d === 'drop') release(id);
    if (x.dataset.d === 'pick') {
      const inp = box.querySelector(`[data-day="${CSS.escape(id)}"]`);
      inp.classList.remove('hide'); inp.focus();
      inp.onchange = () => { if (inp.value) { setDate(id, inp.value); again(); } };
      return;
    }
    again();
  };
}
const onEnter = (el, fn) => { el.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); fn(); } }; };

export function planFlow(target = nowMin() >= 17 * 60 ? tomStr() : todayStr()) {
  const label = dayLabel(target), pulled = new Set();
  let leave = null;
  flow(target === todayStr() ? 'Plan today' : target === tomStr() ? 'Plan tomorrow' : 'Plan ' + label, [
    { q: 'Clear the deck', sub: 'Decide each leftover so nothing sits in limbo.', draw(box, again) {
      const items = open().filter((x) => x.kind !== 'event' && x.date && x.date < target);
      box.innerHTML = items.length ? decideList(items, target) : '<p class="empty">Nothing left over. Clean slate.</p>';
      bindDecide(box, target, again);
    } },
    { q: 'What is already fixed?', sub: 'Classes, shifts, appointments. These shape the time you have.', draw(box, again) {
      const items = open().filter((x) => x.date === target && x.time).sort(byTime);
      box.innerHTML = (items.length ? list(items) : '<p class="hint">Nothing fixed yet.</p>') + '<div class="cap" style="margin-top:10px"><input id="p-ev" aria-label="Add something fixed" placeholder="e.g. Class 10am 2h"><button class="ghost" id="p-add" type="button">Add</button></div>';
      const add = () => { const v = box.querySelector('#p-ev').value.trim(); if (!v) return; const p = parseQuick(v); newTask({ ...p, date: target, kind: 'event', est: p.est || 60 }); again(); };
      box.querySelector('#p-add').onclick = add; onEnter(box.querySelector('#p-ev'), add);
    } },
    { q: 'Pick up to 3 must-dos', sub: 'If only these got done, the day would still count.', draw(box, again) {
      const can = open().filter((x) => x.kind !== 'event' && !x.quiet && (x.date === target || (!x.date && !isWish(x)))).sort((a, c) => (a.date ? 0 : 1) - (c.date ? 0 : 1) || byTime(a, c));
      const n = can.filter((x) => x.must === target).length;
      box.innerHTML = `<p class="lbl">${n} of 3 picked</p><div class="pick">${can.map((x) => `<button data-id="${esc(x.id)}" class="${x.must === target ? 'on' : ''}" aria-pressed="${x.must === target}">${esc(x.title)}${x.date ? '' : ' (from Later)'}</button>`).join('') || '<p class="hint">No tasks yet. Add one below.</p>'}</div>
        <div class="cap" style="margin-top:10px"><input id="p-new" aria-label="New must-do" placeholder="New must-do, e.g. Draft essay intro 45m"><button class="ghost" id="p-na" type="button">Add</button></div>`;
      box.querySelector('.pick').onclick = (e) => {
        const id = e.target.closest('button')?.dataset.id;
        if (!id) return;
        const t = getT(id);
        if (t.must === target) { patch(id, { must: null, ...(pulled.has(id) ? { date: null } : {}) }, 'planned'); pulled.delete(id); }
        else { if (n >= 3) { toast('3 is the limit. Unpick one first.'); return; } if (!t.date) pulled.add(id); patch(id, { date: target, must: target, flex: false }, 'planned'); }
        again();
      };
      const add = () => { const v = box.querySelector('#p-new').value.trim(); if (!v) return; if (n >= 3) { toast('3 is the limit.'); return; } newTask({ ...parseQuick(v), date: target, must: target }); again(); };
      box.querySelector('#p-na').onclick = add; onEnter(box.querySelector('#p-new'), add);
    } },
    { q: 'How long will each take?', sub: 'Be honest; most people guess too low.', draw(box, again) {
      const must = open().filter((x) => x.must === target), p = pace(), L = load(target);
      box.innerHTML = (must.map((x) => `<div class="dec"><p>${esc(x.title)}</p><div class="chips">${[15, 25, 30, 45, 60, 90, 120].map((n) => `<button class="chip ${x.est === n ? 'on' : ''}" data-id="${esc(x.id)}" data-n="${n}">${fmtDur(n)}</button>`).join('')}</div></div>`).join('') || '<p class="hint">No must-dos picked. You can still finish.</p>') +
        `<div class="tot ${L.over > 10 ? 'bad' : ''}">${esc(label)} has ${fmtDur(L.free)} of open time. Everything on it needs about ${fmtDur(L.need)}${p ? ` (padded ×${p.r.toFixed(1)} for your pace)` : ''}. ${L.over > 10 ? `That's ${fmtDur(L.over)} too much. Make a must-do smaller, or mark other tasks flexible so they can slide.` : 'That fits.'}</div>`;
      box.onclick = (e) => { const x = e.target.closest('[data-n]'); if (x) { patch(x.dataset.id, { est: +x.dataset.n }, 'planned'); again(); } };
    } },
    { q: 'Set the first move', sub: 'A time plus a cue turns “I should” into “I will”.', last: 'Set my plan', leave: () => leave?.(), draw(box) {
      leave = null;
      const [t] = open().filter((x) => x.must === target).sort(byTime);
      if (!t) { box.innerHTML = '<p class="hint">No must-dos picked. You can finish here.</p>'; return; }
      box.innerHTML = `<p class="lbl">${esc(t.title)}</p><div class="two"><div><label class="lbl" for="p-t">Start at</label><input id="p-t" type="time"></div><div><label class="lbl" for="p-c">Right after…</label><input id="p-c" placeholder="breakfast"></div></div>
        <div class="field"><label for="p-f">First tiny step</label><input id="p-f" placeholder="Open the doc and write the title"></div><div class="preview" id="p-p"></div>`;
      const T = box.querySelector('#p-t'), C = box.querySelector('#p-c'), F = box.querySelector('#p-f');
      T.value = t.time || ''; C.value = (t.cue || '').replace(/^after\s+/i, ''); F.value = t.firstStep || '';
      const show = () => { const c = C.value.trim(); box.querySelector('#p-p').textContent = `${c ? 'After ' + c : T.value ? 'At ' + fmtTime(T.value) : 'When ___'}${c && T.value ? ` (around ${fmtTime(T.value)})` : ''}, I will ${(F.value.trim() || t.title).replace(/^./, (x) => x.toLowerCase())}.`; };
      show(); box.oninput = show;
      leave = () => patch(t.id, { time: T.value || null, cue: C.value.trim() ? 'After ' + C.value.trim() : '', firstStep: F.value.trim() }, 'planned');
    } },
  ], () => { saveDay(target, { planned: true }, 'planned'); toast(`Plan set for ${label.toLowerCase()}.`); }, 'plan');
}

// ---- wrap-up (every 2 days) ----------------------------------------------------------

export function wrapFlow() {
  const t = todayStr(), y = ymd(addDays(new Date(), -1));
  const picked = new Set(S.days[t]?.blockers || []);
  let leave = null;
  flow('Wrap up', [
    { q: 'What got done', draw(box) {
      const w = [...wins(y), ...wins(t)], f = (S.days[t]?.focus || 0) + (S.days[y]?.focus || 0);
      box.innerHTML = w.length ? `<p class="lbl">${pl(w.length, 'win')} since yesterday${f ? ` · ${fmtDur(f)} focused` : ''}</p><ul class="list">${w.map((x) => `<li class="row done"><span class="chk"><span></span></span><span class="rmain"><span class="rt">${esc(x.title)}</span></span></li>`).join('')}</ul>` : "<p>No check-offs since yesterday. That happens. Tomorrow's first step is where it turns around.</p>";
    } },
    { q: 'Decide what is left', sub: 'Each unfinished task gets a new day or gets let go.', draw(box, again) {
      const items = open().filter((x) => x.kind !== 'event' && x.date && x.date <= t);
      box.innerHTML = items.length ? decideList(items, tomStr()) : '<p class="empty">Nothing left open. Clean finish.</p>';
      bindDecide(box, tomStr(), again);
    } },
    { q: 'What got in the way?', sub: 'Pick any. Proa looks for patterns and adjusts its advice.', draw(box, again) {
      box.innerHTML = `<div class="chips">${WRAP_BLOCKS.map((x) => `<button class="chip ${picked.has(x.k) ? 'on' : ''}" aria-pressed="${picked.has(x.k)}" data-k="${x.k}">${esc(x.l)}</button>`).join('')}</div>`;
      box.onclick = (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (k) { picked.has(k) ? picked.delete(k) : picked.add(k); again(); } };
    } },
    { q: 'Park what is on your mind', sub: 'Writing the next step for an unfinished thing helps your mind let go of it tonight.', last: 'Finish wrap-up', leave: () => leave?.(), draw(box) {
      box.innerHTML = '<textarea id="w-p" aria-label="What is on your mind" placeholder="e.g. Essay: start with the second paragraph, the quote is in my notes"></textarea><label style="display:flex;gap:10px;align-items:center;margin-top:10px;min-height:44px"><input type="checkbox" id="w-t" style="width:22px;height:22px"> Make it a task for tomorrow</label>';
      box.querySelector('#w-p').value = S.days[t]?.park || '';
      leave = () => { const v = box.querySelector('#w-p').value.trim(); if (v !== (S.days[t]?.park || '')) saveDay(t, { park: v }); if (v && box.querySelector('#w-t').checked) { newTask({ title: v.split('\n')[0].slice(0, 120) }, tomStr()); box.querySelector('#w-t').checked = false; } };
    } },
  ], () => {
    saveDay(t, { blockers: [...picked], wrapped: true }, 'wrapped');
    const planned = S.days[tomStr()]?.planned;
    const b = openSheet('Wrapped up', `<p>${planned ? 'Tomorrow is already planned. Done for tonight.' : "Want to pick tomorrow's must-dos now, while today is fresh? About 3 minutes."}</p><div class="foot">${planned ? '' : '<button class="btn" id="w-plan">Plan tomorrow</button>'}<button class="ghost" id="w-no">Done for tonight</button></div>`, 'wrapped');
    if (!planned) b.querySelector('#w-plan').onclick = () => planFlow(tomStr());
    b.querySelector('#w-no').onclick = closeSheet;
  }, 'wrap');
}

// ---- the Sunday check-up ------------------------------------------------------------------

/** Did it happen, what really stopped it, habits, what is stuck, and three promises. */
export function weeklyFlow() {
  const now = new Date(), key = weekKey(now, S.settings);
  const saved = S.weekly.find((x) => x.id === key);
  const rec = { id: key, items: checkItems(S, now), habits: lastHabits(S.weekly, key), note: saved?.note || '' };
  const missed = () => rec.items.filter((i) => i.result === 'half' || i.result === 'not_done');
  const sum = (a, z) => { let w = 0, f = 0; for (let i = a; i < z; i++) { const d = S.days[ymd(addDays(now, -i))]; if (d) { w += d.wins.length; f += d.focus; } } return { w, f }; };
  let leave = null;
  flow('Sunday check-up', [
    { q: 'Did it happen?', sub: 'Be straight with yourself. “Kind of” is half.', draw(box, again) {
      const a = sum(0, 7), b = sum(7, 14);
      box.innerHTML = `<div class="tot">${pl(a.w, 'thing')} finished this week (${b.w} the week before) · ${fmtDur(a.f)} of focus time</div>` + (rec.items.map((i, n) => `<div class="dec"><p>${esc(i.title)}</p>${i.promised ? '<p class="hint">You promised this last time</p>' : ''}<div class="chips">${RESULTS.map((r) => `<button class="chip ${i.result === r.k ? 'on' : ''}" aria-pressed="${i.result === r.k}" data-n="${n}" data-r="${r.k}">${r.l}</button>`).join('')}</div></div>`).join('') || '<p class="empty">Nothing was left open. Clean week.</p>');
      box.onclick = (e) => { const x = e.target.closest('[data-r]'); if (x) { rec.items[+x.dataset.n].result = x.dataset.r; again(); } };
    } },
    { q: 'What stopped the rest?', sub: 'Pick the closest reason. A vague one gets one question back.', leave: () => leave?.(), draw(box, again) {
      const list = missed().slice(0, 3);
      // Two follow-up questions at most. More than that feels like a trial.
      let asked = 0;
      box.innerHTML = list.map((i) => {
        const n = rec.items.indexOf(i), q = i.reason && asked < 2 ? challenge(i.reason, i, { seen: timesBefore(S.weekly, i.reason, key) }) : null;
        if (q) { asked++; i.question = q; } else i.question = null;
        return `<div class="dec"><p>${esc(i.title)}</p><div class="chips">${REASONS.map((r) => `<button class="chip ${i.reason === r.k ? 'on' : ''}" aria-pressed="${i.reason === r.k}" data-n="${n}" data-w="${r.k}">${esc(r.l)}</button>`).join('')}</div>${q ? `<p class="ask">${esc(q)}</p><textarea rows="2" data-a="${n}" aria-label="Your answer">${esc(i.said || '')}</textarea>` : i.reason === 'life' ? '<p class="hint" style="margin-top:8px">That is a real reason. Nothing to explain.</p>' : ''}</div>`;
      }).join('') || '<p class="empty">Nothing to explain. Nice.</p>';
      leave = () => box.querySelectorAll('[data-a]').forEach((x) => { rec.items[+x.dataset.a].said = x.value.trim().slice(0, 500); });
      box.onclick = (e) => { const x = e.target.closest('[data-w]'); if (x) { leave(); rec.items[+x.dataset.n].reason = x.dataset.w; again(); } };
    } },
    { q: 'Habits and school', sub: 'How many times this week? Up to 4 habits.', leave: () => leave?.(), draw(box, again) {
      box.innerHTML = rec.habits.map((h, n) => `<div class="dec"><p>${esc(h.name)}</p><div class="chips">${Array.from({ length: Math.min(h.target, 7) + 1 }, (_, c) => `<button class="chip ${h.count === c ? 'on' : ''}" aria-pressed="${h.count === c}" data-n="${n}" data-c="${c}">${c}</button>`).join('')}<button class="chip" data-x="${n}">Remove</button></div><p class="hint">Target: ${h.target} a week</p></div>`).join('') +
        (rec.habits.length < 4 ? '<div class="field"><label for="k-h">Add a habit and how many times a week</label><div class="cap"><input id="k-h" placeholder="Workout 6"><button class="ghost" id="k-ha" type="button">Add</button></div></div>' : '') +
        '<div class="field"><label for="k-s">Anything for school due soon that is not in Proa yet?</label><div class="cap"><input id="k-s" placeholder="Lab report due fri 5pm"><button class="ghost" id="k-sa" type="button">Add</button></div></div>';
      const habit = () => { const m = box.querySelector('#k-h').value.trim().match(/^(.+?)\s+(\d{1,2})\s*[x×]?$/i); if (!m || +m[2] < 1 || +m[2] > 7) { toast('Write it like: Workout 6'); return; } rec.habits.push({ name: m[1].slice(0, 60), target: +m[2], count: null }); again(); };
      const school = () => { const v = box.querySelector('#k-s').value.trim(); if (!v) return false; const p = parseQuick(v); if (!p.title) return false; const t = newTask({ ...p, tags: [...new Set([...p.tags, 'school'])] }); toast(`Added${t.date ? ': ' + dayLabel(t.date).toLowerCase() : ''}.`); return true; };
      if (box.querySelector('#k-ha')) { box.querySelector('#k-ha').onclick = habit; onEnter(box.querySelector('#k-h'), habit); }
      box.querySelector('#k-sa').onclick = () => { if (school()) again(); }; onEnter(box.querySelector('#k-s'), () => { if (school()) again(); });
      leave = school; // something typed but not added yet is still kept
      box.onclick = (e) => { const x = e.target.closest('button'); if (x?.dataset.c) { rec.habits[+x.dataset.n].count = +x.dataset.c; again(); } else if (x?.dataset.x) { rec.habits.splice(+x.dataset.x, 1); again(); } };
    } },
    { q: 'Clear what is stuck', sub: 'Things put off again and again, and things you asked to keep quiet.', draw(box) {
      const items = open().filter((t) => t.kind !== 'event' && (stage(t, S.settings) || t.quiet)).slice(0, 12);
      box.innerHTML = items.length ? items.map((t) => `<div class="dec"><p>${esc(t.title)}</p>${t.answer ? `<p class="hint">You said: “${esc(t.answer.text)}”</p>` : ''}<div class="chips"><button class="chip" data-w="week" data-id="${esc(t.id)}">Do it this week</button><button class="chip" data-w="quiet" data-id="${esc(t.id)}">Keep quiet</button><button class="chip" data-w="go" data-id="${esc(t.id)}">Let go</button></div></div>`).join('') : '<p class="empty">Nothing is stuck. Nice and clear.</p>';
      box.onclick = (e) => {
        const x = e.target.closest('[data-w]');
        if (!x) return;
        const t = getT(x.dataset.id), base = pushed(t);
        if (x.dataset.w === 'week') patch(t.id, { date: tomStr(), quiet: null, base, answer: null }, 'decided', { choice: 'this week' });
        if (x.dataset.w === 'quiet') patch(t.id, { quiet: true, date: null, time: null, base, answer: null }, 'decided', { choice: 'quiet' });
        if (x.dataset.w === 'go') release(t.id);
        x.closest('.dec').remove();
        if (!box.querySelector('.dec')) box.innerHTML = '<p class="empty">All decided.</p>';
      };
    } },
    { q: 'Three promises for this week', sub: 'Tap a day for each. Next Sunday these are the first thing you get asked about.', leave: () => leave?.(), draw(box, again) {
      const finished = new Set(rec.items.filter((i) => i.result === 'done').map((i) => i.id));
      const items = open().filter((t) => t.kind !== 'event' && !t.quiet && !isWish(t) && !finished.has(t.id)).sort((a, b) => (b.week === key ? 1 : 0) - (a.week === key ? 1 : 0) || (b.deadline ? 1 : 0) - (a.deadline ? 1 : 0) || (a.date || '9').localeCompare(b.date || '9')).slice(0, 10);
      const days = Array.from({ length: 7 }, (_, i) => ymd(addDays(now, i + 1)));
      const n = items.filter((t) => t.week === key).length;
      box.innerHTML = `<p class="lbl">${n} of 3 chosen</p>` + (items.map((t) => `<div class="dec"><p>${t.week === key ? '★ ' : ''}${esc(t.title)}</p><div class="chips">${days.map((d) => `<button class="chip ${t.week === key && t.date === d ? 'on' : ''}" data-day="${d}" data-id="${esc(t.id)}">${parseYmd(d).toLocaleDateString(undefined, { weekday: 'short' })}</button>`).join('')}</div>${t.week === key ? `<input data-first="${esc(t.id)}" value="${esc(t.firstStep || '')}" aria-label="First step" placeholder="First step, under 5 minutes" style="margin-top:8px">` : ''}</div>`).join('') || '<p class="hint">No open tasks. Add some from the Today tab.</p>');
      leave = () => box.querySelectorAll('[data-first]').forEach((x) => { const v = x.value.trim().slice(0, 200); if (v !== (getT(x.dataset.first).firstStep || '')) patch(x.dataset.first, { firstStep: v }, 'planned'); });
      box.onclick = (e) => {
        const x = e.target.closest('[data-day]');
        if (!x) return;
        leave();
        const t = getT(x.dataset.id), on = t.week === key && t.date === x.dataset.day;
        if (!on && t.week !== key && n >= 3) { toast('3 is the limit. Tap a chosen day again to unpick it.'); return; }
        patch(t.id, on ? { week: null } : { week: key, date: x.dataset.day }, 'planned'); again();
      };
    } },
    { q: 'One line to remember', sub: 'Think of one moment this week when starting was easy. What made it easy?', last: 'Finish check-up', leave: () => leave?.(), draw(box) {
      box.innerHTML = '<textarea id="k-n" aria-label="What made it easy" placeholder="e.g. I started right after breakfast, before opening my phone"></textarea>';
      box.querySelector('#k-n').value = rec.note;
      leave = () => { rec.note = box.querySelector('#k-n').value.trim().slice(0, 500); };
    } },
  ], () => finishCheckup(rec, key), 'weekly');
}

/** Save the check-up, update the tasks it was about, and say what it showed. */
function finishCheckup(rec, key) {
  const items = rec.items.filter((i) => i.result).map((i) => ({ id: i.id, title: i.title, promised: i.promised, result: i.result, reason: i.result === 'done' ? null : i.reason || 'other', said: i.said || '', question: i.question || null }));
  const out = { id: key, items, habits: rec.habits.filter((h) => h.count !== null) };
  const say = feedback(out, S.weekly);
  batch(() => {
    for (const i of items) {
      const t = i.id && getT(i.id);
      if (!t || t.done || t.gone) continue;
      if (i.result === 'done') complete(i.id);
      else if (i.said && i.reason !== 'life') patch(i.id, { answer: { blocker: i.reason, text: i.said, at: Date.now() } }, 'answered', { blocker: i.reason, question: i.question, answer: i.said });
    }
    const promises = open().filter((t) => t.week === key).slice(0, 3).map((t) => ({ id: t.id, title: t.title, date: t.date, time: t.time || null, firstStep: t.firstStep || '', ifThen: t.cue || '' }));
    saveWeekly(key, { done: true, by: 'proa', at: Date.now(), items: items.map(({ question, ...i }) => i), habits: out.habits, promises, feedback: say, note: rec.note });
  });
  const b = openSheet('Your week, straight', `${say.map((x, i) => `<p class="${i ? '' : 'ask'}">${esc(x)}</p>`).join('')}<div class="foot"><button class="btn" id="k-ok">Got it</button></div>${canAsk() ? '<div class="foot"><button class="ghost" id="k-ai">Talk it through with the coach</button></div>' : ''}`, 'checked');
  b.querySelector('#k-ok').onclick = closeSheet;
  if (b.querySelector('#k-ai')) b.querySelector('#k-ai').onclick = () => { closeSheet(); askAbout('I just finished my Sunday check-up. Look at it in the app data. Ask me one question about the thing that keeps not happening, then help me fix it.'); };
}

// ---- history ---------------------------------------------------------------------------

const WORDS = { created: 'Added', edited: 'Changed', planned: 'Planned', postponed: 'Put off', snoozed: 'Snoozed', answered: 'You looked at what was in the way', decided: 'Decided', done: 'Finished', undone: 'Undone', letgo: 'Let go', restored: 'Brought back', focused: 'Focused', reviewed: 'Reviewed', repeated: 'Moved to its next day', ended: 'Event is over' };
export function taskHistory(id) {
  const t = getT(id), h = [...(S.history.get(id) || [])].reverse();
  const line = (e) => {
    const n = e.note || {}, bits = [];
    if (e.a === 'answered') bits.push(`${blockerLabel(n.blocker)}: “${n.answer || ''}”`);
    else if (e.set && 'date' in e.set && e.a !== 'created') bits.push(e.set.date ? `to ${dayLabel(e.set.date)}${e.set.time ? ' ' + fmtTime(e.set.time) : ''}` : 'no day');
    if (n.choice) bits.push(n.choice); if (n.why) bits.push(n.why); if (n.min) bits.push(fmtDur(n.min)); if (n.from) bits.push('from ' + n.from);
    return `<li><b>${WORDS[e.a] || e.a}</b>${bits.length ? esc(bits.join(' · ')) + '<br>' : ''}<small>${new Date(e.ts).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small></li>`;
  };
  const b = openSheet('History', `<h3 class="fq">${esc(t.title)}</h3><ul class="tl">${h.map(line).join('')}</ul><div class="foot">${t.gone ? '<button class="btn" id="h-back">Bring it back</button>' : '<button class="ghost" id="h-open">Open the task</button>'}</div>`, 'history');
  if (t.gone) b.querySelector('#h-back').onclick = () => { bringBack(id); closeSheet(); const ev = getT(id).kind === 'event' && getT(id).date < todayStr(); if (ev) patch(id, { date: null }, 'planned'); toast(ev ? 'Brought back. It is under Later, because its day has passed.' : 'Brought back.'); };
  else b.querySelector('#h-open').onclick = () => (t.done ? closeSheet() : editSheet(id));
}
/** Everything finished or let go. Nothing in Proa is ever deleted. */
export function archive() {
  const b = openSheet('History', '<input id="a-q" type="search" placeholder="Search tasks" aria-label="Search tasks"><div id="a-l"></div>', 'archive');
  const draw = () => {
    const q = b.querySelector('#a-q').value.trim().toLowerCase();
    const items = S.tasks.filter((t) => (q ? (t.title + ' ' + (t.notes || '') + ' ' + (t.tags || []).join(' ')).toLowerCase().includes(q) : t.done || t.gone)).sort((x, y) => (y.doneAt || y.gone?.at || y.created || 0) - (x.doneAt || x.gone?.at || x.created || 0)).slice(0, 100);
    b.querySelector('#a-l').innerHTML = items.length ? `<ul class="tl">${items.map((t) => `<li><button class="rmain" data-h="${esc(t.id)}" style="width:100%"><span class="rt">${esc(t.title)}</span><span class="rm">${t.gone ? 'let go' : t.done ? (t.kind === 'event' ? 'over ' : 'finished ') + dayLabel(ymd(new Date(t.doneAt || t.created))).toLowerCase() : 'open'}</span></button></li>`).join('')}</ul>` : '<p class="empty">Nothing found.</p>';
  };
  draw();
  b.querySelector('#a-q').oninput = draw;
  b.querySelector('#a-l').onclick = (e) => { const id = e.target.closest('[data-h]')?.dataset.h; if (id) taskHistory(id); };
}
