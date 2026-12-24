import test from 'node:test';
import assert from 'node:assert/strict';
process.env.TZ = 'Pacific/Guam';
const R = await import('../../app/js/core/rules.js');
const B = await import('../../app/js/core/blockers.js');
const st = (o = {}) => ({ tasks: [], days: {}, settings: {}, weekly: [], history: new Map(), ...o });
const T = (o) => ({ id: 'x', title: 'Essay', kind: 'task', created: +new Date(2026, 11, 1), ...o });

test('what counts as postponing', () => {
  assert.equal(R.pushed(T({ moved: 1 })), 1);
  assert.equal(R.pushed(T({ snoozes: 1, short: 1 })), 0, 'one 10-minute snooze is not avoiding it');
  assert.equal(R.pushed(T({ snoozes: 3, short: 3 })), 1);
  assert.equal(R.pushed(T({ snoozes: 2, short: 1, moved: 1 })), 2);
});
test('2 postponements ask why, 4 ask whether to keep it', () => {
  assert.equal(R.stage(T({ moved: 1 })), null);
  assert.equal(R.stage(T({ moved: 2 })), 'ask');
  assert.equal(R.stage(T({ moved: 3, answer: { blocker: 'big', text: 'a' } })), null, 'already answered');
  assert.equal(R.stage(T({ moved: 4, answer: { blocker: 'big', text: 'a' } })), 'decide');
  assert.equal(R.stage(T({ moved: 4, base: 4 })), null, 'counting starts again after a decision');
  assert.equal(R.stage(T({ moved: 6, base: 4 })), 'ask');
  assert.equal(R.stage(T({ moved: 9, done: true })), null);
  assert.equal(R.stage(T({ moved: 9, kind: 'event' })), null);
});
test('purchases and videos: 14 days, then every 32', () => {
  const b = T({ kind: 'buy' });
  assert.equal(R.nextReview(b), '2026-12-15');
  assert.equal(R.reviewDue(b, new Date(2026, 11, 14, 23)), false);
  assert.equal(R.reviewDue(b, new Date(2026, 11, 15, 6)), true);
  assert.equal(R.nextReview({ ...b, reviewedAt: +new Date(2026, 11, 15, 10) }), '2027-01-16');
  assert.equal(R.nextReview(T({ kind: 'task' })), null);
  assert.equal(R.nextReview({ ...b, date: '2026-12-24' }), null, 'a set day beats the review');
});
test('wrap-up every 2 days', () => {
  const now = new Date(2026, 11, 22, 20);
  assert.equal(R.wrapDue({}, now), true);
  assert.equal(R.wrapDue({ '2026-12-22': { wrapped: true } }, now), false);
  assert.equal(R.wrapDue({ '2026-12-21': { wrapped: true } }, now), false);
  assert.equal(R.wrapDue({ '2026-12-20': { wrapped: true } }, now), true);
});
test('the Sunday check-up opens at noon and waits two days', () => {
  const sun = (h) => new Date(2026, 11, 20, h);
  assert.equal(R.weeklyDue([], sun(9)), false);
  assert.equal(R.weeklyDue([], sun(18)), true);
  assert.equal(R.weeklyDue([], new Date(2026, 11, 22, 10)), true);
  assert.equal(R.weeklyDue([], new Date(2026, 11, 23, 10)), false);
  assert.equal(R.weeklyDue([{ id: '2026-12-20', done: true }], sun(19)), false);
  assert.equal(R.weeklyDue([], sun(18), undefined, [{ created: +sun(9) }]), false, 'not on your first day');
});
test('home sections', () => {
  const now = new Date(2026, 11, 22, 18);
  const s = R.sections(st({ tasks: [
    T({ id: 'a', date: '2026-12-22', time: '19:00' }), T({ id: 'b', date: '2026-12-22', must: '2026-12-22' }), T({ id: 'c', date: '2026-12-20' }),
    T({ id: 'd', moved: 4 }), T({ id: 'e', moved: 4, quiet: true }), T({ id: 'f', date: '2026-12-22', done: true }), T({ id: 'g', kind: 'buy' }), T({ id: 'h', date: '2026-12-19', gone: { at: 1 } }),
    T({ id: 'i', date: '2026-12-25', moved: 2 }), T({ id: 'j', date: '2026-12-22', moved: 2 }),
  ] }), now);
  assert.deepEqual(s.due.map((t) => t.id), ['b', 'a', 'j']);
  assert.deepEqual(s.stuck.map((t) => t.id), ['d', 'i', 'c']);
  assert.deepEqual(s.review.map((r) => r.type), ['weekly', 'wish']);
});
test('every blocker question names the task, and a repeat asks something new', () => {
  const t = T({ title: 'Tax form', firstStep: 'Open the PDF', moved: 2 });
  for (const b of B.BLOCKERS) {
    const q1 = B.question(t, b.k, []);
    const q2 = B.question(t, b.k, [{ a: 'answered', note: { blocker: b.k, answer: 'before' } }]);
    assert.match(q1.text, /Tax form/); assert.match(q2.text, /Tax form/); assert.notEqual(q1.text, q2.text); assert.equal(q2.last, 'before'); assert.ok(q1.ph && q1.does);
    assert.ok(B.TIPS[b.k], 'tip for ' + b.k);
  }
});
test('blocker choices are ordered by facts about the task', () => {
  const eve = ['2026-12-18', '2026-12-19', '2026-12-20'].map((date) => ({ set: { date, time: '20:00' } }));
  assert.equal(B.suggestOrder(T({ firstStep: 'x', est: 20 }), eve)[0].k, 'energy');
  assert.equal(B.suggestOrder(T({ est: 20, time: '09:00' }))[0].k, 'unclear');
  assert.equal(B.suggestOrder(T({ est: 120, firstStep: 'x', time: '09:00' }))[0].k, 'big');
  assert.match(B.patternLine(T({ moved: 2 }), eve), /twice: Fri 8 PM → Sat 8 PM → Sun 8 PM/);
});
