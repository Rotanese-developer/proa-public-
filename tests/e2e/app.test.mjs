import test from 'node:test';
import assert from 'node:assert/strict';
import { phone, until, closeAll } from '../helpers/browser.mjs';
import { FakeGitHub } from '../helpers/fake-github.mjs';

test.afterEach(closeAll);
const noErrors = (p) => assert.deepEqual(p.errors, []);
const text = (p, q) => p.page.locator(q).innerText();

test('first start, adding tasks in plain words, and the three home sections', async () => {
  const p = await phone();
  await p.add('Essay draft due fri 5pm 90m'); await p.add('Stretch today'); await p.add('Buy desk lamp'); await p.add('Clean desk');
  const t = await text(p, '#t-lists');
  for (const h of ['Due today', 'Overdue and stalled', 'Things to review']) assert.ok(t.includes(h), h);
  assert.match(t, /Stretch/); assert.doesNotMatch(t, /desk lamp/);
  const s = await p.state('S.tasks.map(t => [t.title, t.kind, t.date ?? null, t.time ?? null, t.deadline])');
  assert.deepEqual(s[0], ['Essay draft', 'task', '2026-12-25', '17:00', true]); assert.deepEqual(s[2].slice(0, 3), ['Buy desk lamp', 'buy', null]);
  await p.page.click('[data-act=toggle] >> nth=0'); await p.wait();
  assert.match(await text(p, '#toast'), /1 win today/);
  await p.page.click('#toast button'); await p.wait();
  assert.equal(await p.state("S.days['2026-12-22'].wins.length"), 0);
  assert.equal(await p.state("S.settings.tz"), 'Pacific/Guam');
  await p.add('Lab report due today 5pm'); assert.match(await text(p, '.nowcard h3'), /Lab report/);
  noErrors(p); await p.close();
});

test('postponing: a question after 2, a decision after 4, and every answer is kept', async () => {
  const p = await phone();
  await p.add('Tax form today 60m'); await p.wait(4000);
  const id = await p.state('S.tasks[0].id');
  const later = async () => { await p.page.evaluate(async (id) => { const a = await import(new URL('js/actions.js', document.baseURI).href), s = await import(new URL('js/store.js', document.baseURI).href), c = await import(new URL('js/core/parse.js', document.baseURI).href); const t = s.getT(id); if (t.date > s.todayStr()) s.patch(id, { date: s.todayStr() }, 'planned'); a.postpone(id, c.ymd(c.addDays(new Date(), 1))); }, id); await p.wait(700); };
  await later(); assert.equal(await p.page.locator('#sheet').isVisible(), false, 'nothing after the first');
  await later(); assert.equal(await text(p, '#sh-title'), "What's in the way?");
  assert.match(await text(p, '#sh-body'), /You've moved this twice/);
  await p.page.click('#w-pick [data-k=big]');
  assert.match(await text(p, '.ask'), /Which 10-minute piece of “Tax form”/);
  await p.page.click('#w-next'); assert.match(await text(p, '#toast'), /few words/);
  await p.page.fill('#w-a', 'just page one'); await p.page.click('#w-next');
  assert.equal(await p.page.inputValue('#w-step'), 'Just page one');
  await p.page.fill('#w-t', '15:00'); await p.page.click('#w-save'); await p.wait();
  assert.deepEqual(await p.state('(({firstStep, time, answer}) => [firstStep, time, answer.text])(S.tasks[0])'), ['Just page one', '15:00', 'just page one']);
  await later(); assert.equal(await p.page.locator('#sheet').isVisible(), false, 'third time: already answered');
  await later(); assert.equal(await text(p, '#sh-title'), 'Should this stay active?');
  assert.match(await text(p, '#sh-body'), /You said: “just page one”/);
  await p.page.click('[data-c=go]'); await p.page.click('[data-why="No longer needed"]'); await p.wait();
  assert.equal(await p.state('S.tasks[0].gone.why'), 'No longer needed');
  assert.deepEqual(await p.state('S.history.get(S.tasks[0].id).filter(e => e.a === "answered").map(e => [e.note.blocker, e.note.answer])'), [['big', 'just page one']]);
  await p.page.click('#b-set'); await p.page.click('[data-o=history]'); await p.page.click('[data-h]');
  assert.match(await text(p, '#sh-body'), /just page one/); await p.page.click('#h-back'); await p.wait();
  assert.equal(await p.state('S.tasks[0].gone'), null);
  noErrors(p); await p.close();
});

test('everything is still there after closing and reopening', async () => {
  const p = await phone();
  await p.add('Read chapter 5 tomorrow 7pm 45m #school'); await p.page.waitForTimeout(300);
  await p.page.reload(); await p.loaded(); await p.wait(500);
  assert.deepEqual(await p.state('S.tasks.map(t => [t.title, t.date, t.time, t.tags[0]])'), [['Read chapter 5', '2026-12-23', '19:00', 'school']]);
  assert.equal(await p.page.locator('#sheet').isVisible(), false, 'no welcome the second time');
  noErrors(p); await p.close();
});

test('private backup: offline changes wait, then go up; two phones end up the same', async () => {
  const gh = new FakeGitHub(), a = await phone({ github: gh }), b = await phone({ github: gh });
  await a.add('From phone A'); await a.connect(gh);
  await until(() => gh.read('state/open-tasks.json')?.includes('From phone A'), 'first save');
  await b.add('From phone B'); await b.connect(gh);
  await until(async () => (await b.state('S.tasks.length')) === 2, 'B sees both');
  await b.page.keyboard.press('Escape');

  await a.context.setOffline(true); await a.page.keyboard.press('Escape');
  await a.add('Added with no internet'); await a.wait(6000);
  assert.ok(!gh.read('state/open-tasks.json').includes('no internet'));
  await until(async () => /waiting to go up/.test(await text(a, '#t-lists')), 'offline note');
  await b.page.evaluate(async () => { const s = await import(new URL('js/store.js', document.baseURI).href); s.patch(s.S.tasks.find((t) => t.title === 'From phone A').id, { time: '15:00' }); }); await b.wait(5000);
  await until(() => gh.read('state/open-tasks.json').includes('15:00'), 'B saved');
  await a.context.setOffline(false); await a.wait(6000);
  await until(async () => { await a.wait(500); return gh.read('state/open-tasks.json').includes('no internet'); }, 'A caught up');
  assert.deepEqual(await a.state('S.tasks.map(t => t.title + "|" + (t.time || "")).sort()'), ['Added with no internet|', 'From phone A|15:00', 'From phone B|']);
  assert.ok(![...gh.files.keys()].some((f) => gh.read(f).includes('good')), 'the token is never uploaded');
  noErrors(a); noErrors(b); await a.close();
});

test('two saves at the same moment: nothing is lost', async () => {
  const gh = new FakeGitHub(), p = await phone({ github: gh });
  await p.connect(gh); await p.page.keyboard.press('Escape');
  await until(() => gh.head, 'connected');
  let n = 0; gh.beforePatch = () => { if (n++ === 0) gh.write({ 'push/sent.json': '{"x":1}' }); };
  await p.add('Race'); await p.wait(5000);
  await until(async () => { await p.wait(1500); return gh.read('state/open-tasks.json')?.includes('Race'); }, 'retried');
  assert.equal(gh.read('push/sent.json'), '{"x":1}', "the assistant's file survived");
  noErrors(p); await p.close();
});

test('a public repository or a bad token is refused with a clear reason', async () => {
  const gh = new FakeGitHub({ isPrivate: false }), p = await phone({ github: gh });
  await p.connect(gh); await until(async () => /public/.test(await text(p, '#toast')), 'public refused');
  assert.equal(await p.page.inputValue('#g-r'), 'proa-data-private-', 'the right name is already filled in');
  assert.ok(gh.calls.some((c) => c.includes('/repos/me/proa-data-private-')), 'a name ending in a hyphen works');
  gh.isPrivate = true; await p.page.fill('#g-t', 'wrong'); await p.page.click('#g-go');
  await until(async () => /did not accept the token/.test(await text(p, '#toast')), 'bad token');
  noErrors(p); await p.close();
});

test('the inbox adds tasks once, and shows hostile text as plain text', async () => {
  const gh = new FakeGitHub(); gh.write({ 'README.md': 'x', 'inbox/a.txt': 'Return library book fri 3pm\n<img src=x onerror="document.title=\'hacked\'">' });
  const p = await phone({ github: gh }); await p.connect(gh); await p.page.keyboard.press('Escape'); await p.wait(500);
  await until(async () => (await p.state('S.tasks.length')) === 2, 'inbox read');
  await p.wait(5000); await p.page.waitForTimeout(300); await p.page.reload(); await p.loaded(2); await p.wait(1500);
  assert.equal(await p.state('S.tasks.length'), 2, 'not added twice');
  assert.match(await text(p, '#t-lists'), /<img src=x/); assert.equal(await p.page.title(), 'Proa');
  noErrors(p); await p.close();
});

test("Claude's background ideas: shown, applied only on a tap", async () => {
  const gh = new FakeGitHub(), p = await phone({ github: gh });
  await p.add('Tax form today'); await p.connect(gh); await p.page.keyboard.press('Escape');
  const id = await p.state('S.tasks[0].id');
  await until(() => gh.read('state/open-tasks.json'), 'saved');
  gh.write({ 'coach/suggestions.json': JSON.stringify({ written: '2026-12-22', note: 'Evenings slip.', suggestions: [{ task: id, why: 'You start better early.', set: { first_step: 'Open the PDF', time: '10:00', title: 'HACK', done: true } }, { task: 'nope', why: 'x', set: {} }] }) });
  await p.page.evaluate(async () => (await import(new URL('js/sync.js', document.baseURI).href)).syncNow()); await p.wait(500);
  await until(async () => /Evenings slip/.test(await text(p, '#t-lists')), 'idea shown');
  assert.equal(await p.state('S.tasks[0].time ?? null'), null, 'nothing changed yet');
  await p.page.click('[data-act=idea]'); await p.wait();
  assert.deepEqual(await p.state('(({title, time, firstStep, done}) => [title, time, firstStep, done])(S.tasks[0])'), ['Tax form', '10:00', 'Open the PDF', false]);
  noErrors(p); await p.close();
});

test('a check-up with Claude and one in Proa share the same record', async () => {
  const gh = new FakeGitHub(), p = await phone({ github: gh, time: '2026-12-27T12:30:00+10:00' });
  await p.add('Tax form today'); await p.add('Lab today'); await p.connect(gh); await p.page.keyboard.press('Escape');
  await until(() => gh.read('state/open-tasks.json'), 'saved');
  const [a, b] = await p.state('S.tasks.map(t => t.id)');
  const sync = async () => { await p.page.evaluate(async () => (await import(new URL('js/sync.js', document.baseURI).href)).syncNow()); await p.wait(500); };
  gh.write({ 'checkups/2026-12-27.json': JSON.stringify({ version: 1, week_of: '2026-12-27', done_at: '2026-12-27T12:20:00+10:00', by: 'claude', items: [{ id: a, title: 'Tax form', area: 'tasks', promised: true, result: 'done' }], habits: [{ name: 'Workout', target: 6, count: 4 }], promises: [{ id: b, title: 'Lab', when: '2026-12-29T09:00', first_step: 'Open the sheet' }, { id: null, title: '<b>New</b>', when: '2026-12-30' }], feedback: 'Good.' }) });
  await sync(); await until(async () => /From your check-up with Claude/.test(await text(p, '#t-lists')), 'the card');
  assert.match(await text(p, '#t-lists'), /Check off “Tax form”[\s\S]*Plan “Lab” \(Tue, Dec 29, 9 AM, start: Open the sheet\)[\s\S]*Add “<b>New<\/b>”/);
  assert.equal(await p.state('S.tasks.length'), 2, 'nothing changed yet');
  await p.page.click('[data-act=checkup-apply]'); await p.wait();
  assert.deepEqual(await p.state('S.tasks.map(t => [t.title, t.done, t.date, t.time ?? null])'), [['Tax form', true, '2026-12-27', null], ['Lab', false, '2026-12-29', '09:00'], ['<b>New</b>', false, '2026-12-30', null]]);
  assert.doesNotMatch(await text(p, '#t-lists'), /From your check-up/);
  await p.wait(5000); await sync(); await p.page.waitForTimeout(300); await p.page.reload(); await p.loaded(3); await p.wait(500);
  assert.doesNotMatch(await text(p, '#t-lists'), /From your check-up/, 'offered only once');
  assert.match(gh.read('checkups/2026-12-27.json'), /"by":"claude"/, "Claude's file is never rewritten");
  // Now one done in Proa: it must reach the file Claude reads.
  await p.page.evaluate(async () => (await import(new URL('js/store.js', document.baseURI).href)).saveWeekly('2027-01-03', { done: true, by: 'proa', at: Date.now(), items: [], habits: [], promises: [], feedback: ['Hi.'], note: '' }));
  await until(async () => { await p.wait(1500); return gh.files.has('checkups/2027-01-03.json'); }, 'file written');
  assert.equal(JSON.parse(gh.read('checkups/2027-01-03.json')).by, 'proa');
  noErrors(p); await p.close();
});

test('opens with no internet at all', async () => {
  const p = await phone({ sw: true, time: null });
  await p.add('Works offline'); await p.page.evaluate(() => navigator.serviceWorker.ready); await p.page.waitForTimeout(800);
  await p.context.setOffline(true); await p.page.reload(); await p.loaded();
  assert.match(await text(p, '#t-lists'), /Works offline/);
  await p.add('Added offline'); assert.equal(await p.state('S.tasks.length'), 2);
  noErrors(p); await p.close();
});

test('backup: file restores everything, and the first Proa\'s backup comes in with its history', async () => {
  const old = { tasks: [{ id: 'o1', title: 'Old task', kind: 'task', date: '2026-12-20', time: null, est: 30, steps: [{ t: 'a', done: true }], tags: ['x'], snoozes: 1, moved: 1, done: false, created: 1, updated: 5, _p: 1 }], days: { '2026-12-19': { date: '2026-12-19', wins: [{ id: 'z', title: 'Won', at: 1766100000000 }], blockers: ['big'], planned: true, wrapped: true, focus: 25, park: 'p' } }, settings: { name: 'Old', start: '07:00', end: '22:00', onboarded: true }, chat: [{ r: 'u', c: 'How do I start my essay?' }, { r: 'a', c: 'Open the doc.' }] };
  const a = await phone();
  const load = (p, data) => p.page.evaluate(async (d) => (await import(new URL('js/store.js', document.baseURI).href)).importBackup(d), data);
  assert.deepEqual(await load(a, JSON.stringify(old)), { kind: 'first', added: 1 }); assert.deepEqual(await load(a, JSON.stringify(old)), { kind: 'first', added: 0 });
  assert.equal(await a.state('S.chat.length'), 2, 'old coach chats come along, once');
  await a.page.evaluate(async () => (await import(new URL('js/store.js', document.baseURI).href)).saveSettings({ askAfter: 3 }));
  await a.wait(500);
  const all = await a.page.evaluate(async () => (await import(new URL('js/store.js', document.baseURI).href)).exportAll());
  // A new phone is always set up later than the old one. What was typed there last wins; everything else comes back.
  const b = await phone({ time: '2026-12-22T10:05:00+10:00' }); await load(b, all);
  assert.deepEqual(await b.state('[S.tasks[0].title, S.days["2026-12-19"].focus, S.days["2026-12-19"].blockers, S.settings.askAfter, S.settings.name]'), ['Old task', 25, ['big'], 3, 'Sam']);
  noErrors(a); noErrors(b); await a.close();
});

test('fits narrow phones with no sideways scrolling, and buttons are big enough', async () => {
  for (const width of [360, 390]) {
    const p = await phone({ width, time: '2026-12-20T18:40:00+10:00' });
    for (const x of ['A very long task name that keeps going so it has to wrap onto the next line due today 5pm 90m', 'Buy lamp', 'Class today 7pm', 'Laundry today 6pm #chore']) await p.add(x);
    await p.wait(4000);
    const wide = () => p.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    const small = () => p.page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 43.5).map((b) => b.textContent.trim().slice(0, 30)));
    for (const tab of ['today', 'up', 'later', 'coach']) { await p.page.click(`[data-go=${tab}] >> visible=true`); await p.wait(); assert.ok((await wide()) <= 0, tab + width); assert.deepEqual(await small(), [], tab); }
    await p.page.click('[data-go=today] >> visible=true');
    for (const o of ['day', 'github', 'alerts', 'reminders', 'upcoming', 'ai', 'apps', 'history', 'backup']) { await p.page.click('#b-set'); await p.page.click(`[data-o=${o}]`); await p.wait(); assert.ok((await p.page.evaluate(() => { const b = document.querySelector('.sbox'); return b.scrollWidth - b.clientWidth; })) <= 0, o); await p.page.click('#sh-x'); }
    noErrors(p); await p.close();
  }
});

test('plan, wrap-up, Sunday check-up, edit and focus all run from start to finish', async () => {
  const p = await phone({ time: '2026-12-20T18:40:00+10:00' });
  await p.add('Essay today 30m'); await p.add('Dishes today'); await p.wait(4000);
  await p.page.click('.rit [data-act=plan-tomorrow]'); await p.page.click('#fl [data-d=go] >> nth=0'); await p.page.click('#fl-n'); await p.page.fill('#p-ev', 'Class 10am 2h'); await p.page.click('#p-add'); await p.page.click('#fl-n');
  await p.page.click('.pick button >> nth=0'); await p.page.click('#fl-n'); await p.page.click('#fl [data-n="45"]'); await p.page.click('#fl-n'); await p.page.fill('#p-t', '09:00'); await p.page.fill('#p-f', 'Open doc'); await p.page.click('#fl-n'); await p.wait();
  assert.ok(await p.state("S.days['2026-12-21'].planned")); assert.ok(await p.state("S.tasks.some(t => t.must === '2026-12-21' && t.time === '09:00' && t.est === 45 && t.firstStep === 'Open doc')"));
  await p.page.click('.rit [data-act=wrap]'); await p.page.click('#fl-n'); await p.page.click('#fl-n'); await p.page.click('#fl [data-k=phone]'); await p.page.click('#fl-n'); await p.page.fill('#w-p', 'Call mum'); await p.page.check('#w-t'); await p.page.click('#fl-n'); await p.page.click('#w-no'); await p.wait();
  assert.deepEqual(await p.state("[S.days['2026-12-20'].wrapped, S.days['2026-12-20'].blockers, S.tasks.some(t => t.title === 'Call mum' && t.date === '2026-12-21')]"), [true, ['phone'], true]);
  await p.page.evaluate(async () => { const s = await import(new URL('js/store.js', document.baseURI).href); s.patch(s.S.tasks[0].id, { created: Date.now() - 8 * 86400000 }); }); await p.wait();
  // The Sunday check-up, from the card on Today to the feedback.
  await p.page.evaluate(async () => { const s = await import(new URL('js/store.js', document.baseURI).href), id = s.S.tasks.find((t) => t.title === 'Dishes').id; s.patch(id, { date: '2026-12-18' }); s.saveWeekly('2026-12-13', { done: true, by: 'proa', at: 1, items: [{ id, title: 'Dishes', promised: false, result: 'not_done', reason: 'notime' }], habits: [{ name: 'Workout', target: 6, count: 5 }], promises: [{ id, title: 'Dishes', date: '2026-12-16' }, { id: null, title: 'Call bank', date: '2026-12-17' }] }); }); await p.wait();
  assert.match(await text(p, '#cl-text'), /Sunday check-up/, 'first thing on the screen, even with leftovers');
  await p.page.click('#t-lists .why[data-act=weekly]');
  assert.match(await text(p, '#fl'), /Dishes\s+You promised this last time/);
  await p.page.click('[data-n="0"][data-r=not_done]'); await p.page.click('[data-n="1"][data-r=done]'); await p.page.click('#fl-n');
  await p.page.click('[data-n="0"][data-w=life]'); assert.match(await text(p, '#fl'), /Nothing to explain/); assert.equal(await p.page.locator('#fl textarea').count(), 0);
  await p.page.click('[data-n="0"][data-w=notime]'); assert.match(await text(p, '.ask'), /“No time” has come up 2 weeks now.*“Dishes”/);
  await p.page.fill('#fl textarea', 'I watched videos'); await p.page.click('#fl-n');
  await p.page.click('[data-n="0"][data-c="3"]'); await p.page.fill('#k-h', 'Read 5'); await p.page.click('#k-ha'); await p.page.click('[data-n="1"][data-c="5"]'); await p.page.fill('#k-s', 'Lab report due fri 5pm'); await p.page.click('#fl-n'); await p.page.click('#fl-n');
  await p.page.click('.dec:has-text("Dishes") [data-day="2026-12-22"]'); await p.page.fill('[data-first]', 'Fill the sink'); await p.page.click('#fl-n'); await p.page.fill('#k-n', 'Mornings'); await p.page.click('#fl-n'); await p.wait();
  const said = await text(p, '#sh-body');
  assert.match(said, /You kept 1 of 2 promises: Call bank/); assert.match(said, /“Dishes” has not happened for 2 weeks/); assert.match(said, /Shrink it to ten minutes/);
  await p.page.click('#k-ok'); await p.wait();
  const w = await p.state("S.weekly.find(w => w.id === '2026-12-20')");
  assert.deepEqual([w.done, w.by, w.note, w.items.map((i) => [i.title, i.result, i.reason, i.said]), w.habits, w.promises.map((x) => [x.title, x.date, x.firstStep])], [true, 'proa', 'Mornings', [['Dishes', 'not_done', 'notime', 'I watched videos'], ['Call bank', 'done', null, '']], [{ name: 'Workout', target: 6, count: 3 }, { name: 'Read', target: 5, count: 5 }], [['Dishes', '2026-12-22', 'Fill the sink']]]);
  assert.ok(await p.state("S.tasks.some(t => t.title === 'Lab report' && t.deadline && t.tags.includes('school'))"), 'typed but not tapped is still added');
  assert.equal(await p.page.locator('#t-lists .why[data-act=weekly]').count(), 0, 'asked once');
  await p.add('Quick thing today'); await p.page.click('.rmain:has-text("Quick thing")'); await p.page.click('[data-min="25"]'); await p.page.click('[data-flag=deadline]'); await p.page.fill('#e-new', 'one'); await p.page.click('#e-add'); await p.page.click('#e-focus'); await p.page.click('[data-len="5"]'); await p.wait(130000);
  assert.match(await text(p, '#f-time'), /02:5\d|02:4\d/); await p.page.waitForTimeout(300); await p.page.reload(); await p.loaded(); await p.wait(1000); assert.ok(await p.page.locator('#focus').isVisible(), 'timer survives closing the app');
  await p.page.click('#f-done'); await p.wait(); assert.ok((await p.state("S.tasks.find(t => t.title === 'Quick thing').actual")) >= 2);
  noErrors(p); await p.close();
});
