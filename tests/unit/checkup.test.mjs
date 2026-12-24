import test from 'node:test';
import assert from 'node:assert/strict';
process.env.TZ = 'Pacific/Guam';
const C = await import('../../app/js/core/checkup.js');
const R = await import('../../app/js/core/rules.js');
const A = await import('../../app/js/core/alerts.js');
const { fold } = await import('../../app/js/core/log.js');
const now = new Date(2026, 11, 27, 12, 5); // Sunday
const T = (id, o = {}) => ({ id, title: 'Task ' + id, kind: 'task', created: +new Date(2026, 11, 1), ...o });
const st = (o = {}) => ({ tasks: [], days: {}, settings: {}, weekly: [], history: new Map(), chat: [], ...o });

test('the check-up opens Sunday at noon, not before', () => {
  const tasks = [T('a')];
  assert.equal(R.weeklyDue([], new Date(2026, 11, 27, 11, 59), undefined, tasks), false);
  assert.equal(R.weeklyDue([], new Date(2026, 11, 27, 12, 0), undefined, tasks), true);
  assert.equal(R.DEFAULTS.weeklyAt, '12:00');
});
test('Sunday alerts: Claude asks at noon, so Proa only nudges at 5 PM if it was missed', () => {
  const s = st({ tasks: [T('a', { date: '2026-12-27' })] });
  const slots = (x) => A.dailyAlerts(x, new Date(2026, 11, 27, 7)).map((a) => [a.slot, new Date(a.at).getHours()]);
  assert.deepEqual(slots(s), [['digest', 6], ['weekly', 17]]);
  assert.deepEqual(slots({ ...s, weekly: [{ id: '2026-12-27', done: true }] }), [['digest', 6], ['wrap', 20]]);
});
test('asks about promises first, then what was due and is still open', () => {
  const s = st({
    tasks: [T('p', { done: true }), T('q', { date: '2026-12-29' }), T('late', { date: '2026-12-24' }), T('dead', { date: '2026-12-26', deadline: true }), T('future', { date: '2026-12-30' }), T('ev', { kind: 'event', date: '2026-12-24' }), T('old', { gone: { at: 1 }, date: '2026-12-24' }), T('buy', { kind: 'buy' })],
    weekly: [{ id: '2026-12-13', done: true, promises: [{ title: 'Ancient' }] }, { id: '2026-12-20', done: true, promises: [{ id: 'p', title: 'Task p' }, { id: 'q', title: 'Task q' }, { id: null, title: 'Call bank' }] }],
  });
  const items = C.checkItems(s, now);
  assert.deepEqual(items.map((i) => [i.title, i.promised, i.result]), [['Task p', true, 'done'], ['Task q', true, null], ['Call bank', true, null], ['Task dead', false, null], ['Task late', false, null]]);
});
test('real reasons are accepted; vague ones get one question built from facts', () => {
  assert.equal(C.challenge('life', { title: 'Essay' }, {}), null);
  for (const r of C.REASONS) if (r.k !== 'life') {
    const a = C.challenge(r.k, { title: 'Essay' }, { seen: 0 }), b = C.challenge(r.k, { title: 'Essay' }, { seen: 2 });
    assert.match(a, /Essay/, r.k); assert.notEqual(a, b, r.k); assert.match(b, /3 (weeks|times)/, r.k); assert.ok(C.FIXES[r.k], 'fix for ' + r.k);
    assert.doesNotMatch(a + b, /excuse|lazy|always|never/i);
  }
  assert.match(C.challenge('notime', { title: 'Essay', est: 45 }, { seen: 0 }), /45 min/);
});
test('counts how often the same reason came up before', () => {
  const weekly = ['2026-12-06', '2026-12-13'].map((id) => ({ id, done: true, items: [{ title: 'Essay', result: 'not_done', reason: 'notime' }] }));
  assert.equal(C.timesBefore(weekly, 'notime', '2026-12-27'), 2); assert.equal(C.timesBefore(weekly, 'forgot', '2026-12-27'), 0);
});
test('feedback: fact, truth, one fix; no invented problem in a good week', () => {
  const bad = C.feedback({ items: [{ title: 'Lab', result: 'done', promised: true }, { title: 'Tax form', result: 'not_done', promised: true, reason: 'energy' }], habits: [{ name: 'Workout', target: 6, count: 3 }] }, [{ id: '2026-12-20', done: true, items: [{ title: 'Tax form', result: 'not_done', reason: 'energy' }] }]);
  assert.equal(bad.length, 3); assert.match(bad[0], /1 of 2 promises.*Lab/); assert.match(bad[1], /Tax form.*2 weeks/); assert.equal(bad[2], C.FIXES.energy);
  const good = C.feedback({ items: [{ title: 'Lab', result: 'done', promised: true }], habits: [{ name: 'Workout', target: 3, count: 3 }] }, []);
  assert.equal(good.length, 1); assert.match(good[0], /1 of 1 promise/);
  assert.match(C.feedback({ items: [], habits: [] }, [])[0], /first|start/i);
  const sick = C.feedback({ items: [{ title: 'Tax', result: 'not_done', reason: 'life' }], habits: [] }, []); assert.doesNotMatch(sick.join(' '), /Tax/);
});
const file = { version: 1, week_of: '2026-12-27', done_at: '2026-12-27T12:20:00+10:00', by: 'claude', items: [{ id: 'a', title: 'Task a', area: 'tasks', promised: false, result: 'done' }], habits: [{ name: 'Workout', target: 6, count: 4 }], promises: [{ id: 'b', title: 'Task b', when: '2026-12-29T09:00', first_step: 'Open it' }, { id: null, title: 'New one', when: '2026-12-30' }], feedback: 'Good.' };
test("Claude's check-up file joins the permanent history once, on every device", () => {
  const a = C.parseCheckup('checkups/2026-12-27.json', JSON.stringify(file), +now + 3600000), b = C.parseCheckup('checkups/2026-12-27.json', JSON.stringify(file), +now + 9900000);
  assert.equal(a.length, 1); assert.deepEqual(a, b);
  const f = fold([...a, ...b]); assert.equal(f.weekly.length, 1); assert.equal(f.weekly[0].by, 'claude'); assert.equal(R.weeklyDue(f.weekly, now, undefined, [T('a')]), false);
  assert.deepEqual(C.pendingChanges({ tasks: [T('a'), T('b')], weekly: f.weekly }).map((c) => [c.do, c.id, c.title, c.date ?? null, c.time ?? null]), [['done', 'a', 'Task a', null, null], ['plan', 'b', 'Task b', '2026-12-29', '09:00'], ['add', null, 'New one', '2026-12-30', null]]);
});
test('nothing is offered twice, and files Proa wrote itself are left alone', () => {
  assert.deepEqual(C.parseCheckup('checkups/2026-12-27.json', JSON.stringify({ ...file, by: 'proa' })), []);
  const [e] = C.parseCheckup('checkups/2026-12-27.json', JSON.stringify(file), +now + 1e9);
  assert.deepEqual(C.pendingChanges({ tasks: [T('a')], weekly: [{ id: '2026-12-27', ...e.set, applied: true }] }), []);
  assert.deepEqual(C.pendingChanges({ tasks: [T('a', { done: true }), T('b', { date: '2026-12-29', time: '09:00', firstStep: 'Open it' })], weekly: [{ id: '2026-12-27', ...e.set, promises: e.set.promises.slice(0, 1) }] }), []);
});
test('broken or hostile check-up files do no harm', () => {
  for (const bad of ['{oops', '[]', 'null', '{}', JSON.stringify({ week_of: '../x', by: 'claude' }), JSON.stringify({ ...file, week_of: 'soon' })]) assert.deepEqual(C.parseCheckup('checkups/x.json', bad), []);
  const [e] = C.parseCheckup('checkups/x.json', JSON.stringify({ ...file, items: 'x', habits: [{ name: 'W', target: 'many', count: 1e9 }], promises: [{ title: '<b>x</b>', when: 'now; rm', done: true }, 5, null], settings: { alertTo: '23:59' } }), +now + 1e9);
  assert.deepEqual(e.set.items, []); assert.deepEqual(e.set.habits, []); assert.deepEqual(e.set.promises, [{ id: null, title: '<b>x</b>', date: null, time: null, firstStep: '', ifThen: '' }]); assert.equal(e.set.settings, undefined);
});
test('the file Proa writes is one the skill can read', () => {
  const rec = C.toFile({ id: '2026-12-27', done: true, by: 'proa', at: +now, items: [{ id: 'a', title: 'A', promised: true, result: 'half', reason: 'big', said: 'x' }], habits: [{ name: 'W', target: 3, count: 1 }], promises: [{ id: 'b', title: 'B', date: '2026-12-29', time: '09:00', firstStep: 'Go', ifThen: '' }], feedback: ['One.', 'Two.'], note: 'n' });
  assert.deepEqual(JSON.parse(rec), { version: 1, week_of: '2026-12-27', done_at: now.toISOString(), by: 'proa', items: [{ id: 'a', title: 'A', area: 'tasks', promised: true, result: 'half', reason: 'big', said: 'x' }], habits: [{ name: 'W', target: 3, count: 1 }], promises: [{ id: 'b', title: 'B', when: '2026-12-29T09:00', first_step: 'Go' }], feedback: 'One. Two.', note: 'n' });
});
