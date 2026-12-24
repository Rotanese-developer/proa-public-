import test from 'node:test';
import assert from 'node:assert/strict';
process.env.TZ = 'Pacific/Guam';
const A = await import('../../app/js/core/alerts.js');
const st = (tasks, o = {}) => ({ tasks: tasks.map((t, i) => ({ id: 't' + i, title: 'Task ' + i, kind: 'task', created: 1, ...t })), days: { '2026-12-22': { wrapped: true, wins: [], blockers: [] } }, settings: {}, weekly: [], history: new Map(), ...o });
const at = (d, h, m = 0) => new Date(2026, 11, d, h, m);
const clock = (ms) => { const d = new Date(ms); return `${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const plan = (t, from = at(22, 0), to = at(27, 0)) => A.taskAlerts(st([t]), +from, +to).map((a) => [a.slot, clock(a.at)]);

test('which tasks alert', () => {
  assert.equal(A.alertOn({ kind: 'task', date: '2026-12-22' }), false);
  for (const t of [{ time: '09:00' }, { deadline: true }, { urgent: true }, { kind: 'event' }, { alert: 'on' }, { must: 'd', date: 'd' }]) assert.equal(A.alertOn(t), true);
  assert.equal(A.alertOn({ time: '09:00', alert: 'off' }), false);
});
test('a deadline warns the evening before and 2 hours before', () => {
  assert.deepEqual(plan({ date: '2026-12-24', time: '17:00', deadline: true }), [['eve', '23 18:00'], ['due', '24 15:00']]);
  assert.deepEqual(plan({ date: '2026-12-24', deadline: true }), [['eve', '23 18:00'], ['due', '24 09:00']]);
});
test('timed tasks 10 minutes before, events 30', () => {
  assert.deepEqual(plan({ date: '2026-12-23', time: '14:00' }), [['time', '23 13:50']]);
  assert.deepEqual(plan({ date: '2026-12-23', time: '14:00', kind: 'event' }), [['event', '23 13:30']]);
});
test('quiet hours: nothing before 6 AM or after 9 PM, and never too late to be useful', () => {
  assert.deepEqual(plan({ date: '2026-12-24', time: '05:30', kind: 'event' }), [['event', '23 20:30']], 'early event warns the evening before');
  assert.deepEqual(plan({ date: '2026-12-24', time: '06:20', kind: 'event' }), [['event', '24 06:00']]);
  assert.deepEqual(plan({ date: '2026-12-23', time: '23:30', deadline: true }), [['eve', '22 18:00'], ['due', '23 20:30']], 'late deadline warns before quiet hours');
  for (let h = 0; h < 24; h++) for (const kind of ['task', 'event']) for (const deadline of [true, false])
    for (const [, c] of plan({ date: '2026-12-24', time: String(h).padStart(2, '0') + ':15', kind, deadline })) { const t = c.split(' ')[1]; assert.ok(t >= '06:00' && t <= '21:00', `${h}h ${kind} -> ${c}`); }
});
test('an evening-before alert says tomorrow', () => {
  const [a] = A.taskAlerts(st([{ date: '2026-12-24', time: '05:30', kind: 'event', title: 'Flight' }]), +at(23, 0), +at(25, 0));
  assert.equal(a.title, 'Flight at tomorrow 5:30 AM');
});
test('repeating chores alert on every day they fall', () => {
  assert.deepEqual(plan({ date: '2026-12-22', time: '18:00', repeat: 'daily' }, at(22, 0), at(24, 23)), [['time', '22 17:50'], ['time', '23 17:50'], ['time', '24 17:50']]);
});
test('sent once, a little early rather than late, and still sent after a missed run', () => {
  const s = st([{ date: '2026-12-22', time: '14:00', title: 'Call' }]);
  const only = (now, sent) => A.dueAlerts(s, now, sent).filter((a) => a.id);
  assert.equal(only(at(22, 13, 37)).length, 0);
  assert.equal(only(at(22, 13, 40)).length, 1);
  assert.equal(only(at(22, 14, 50)).length, 1, 'two missed runs');
  assert.equal(only(at(22, 13, 50), { 'time:t0:2026-12-22:14:00': 1 }).length, 0);
  assert.equal(only(at(22, 21, 30)).length, 0, 'nothing in quiet hours');
});
test('at most 3 daily check-ins, each naming something real', () => {
  const s = st([{ date: '2026-12-23', title: 'Essay', must: '2026-12-23', firstStep: 'Open the doc' }, { date: '2026-12-23', title: 'Lamp' }], { days: {} });
  const d = A.dailyAlerts(s, at(23, 7));
  assert.deepEqual(d.map((a) => a.slot), ['digest', 'midday', 'wrap']);
  assert.match(d[0].body, /Essay · Lamp/); assert.match(d[1].title, /Essay/); assert.equal(d[1].body, 'Start with: Open the doc');
});
test('midday asks about a stuck task first; Sunday has the check-up instead', () => {
  const s = st([{ title: 'Essay', moved: 2 }, { title: 'X', moved: 4 }], { days: {} });
  assert.match(A.dailyAlerts(s, at(23, 7)).find((a) => a.slot === 'midday').title, /Keep it or let it go\? X/);
  assert.deepEqual(A.dailyAlerts(s, at(27, 7)).map((a) => a.slot), ['digest', 'weekly']);
  assert.equal(A.dailyAlerts(st([], { days: {} }), at(23, 7)).filter((a) => a.slot !== 'wrap').length, 0, 'an empty day sends no list');
});
test('more than 3 at once become one', () => {
  const l = [1, 2, 3, 4].map((i) => ({ key: 'k' + i, title: 'T' + i }));
  assert.equal(A.bundle(l).length, 1); assert.deepEqual(A.bundle(l)[0].keys, ['k1', 'k2', 'k3', 'k4']); assert.equal(A.bundle(l.slice(0, 3)).length, 3);
});
