import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEvent, fold, diff, toLines, fromLines, eventPath, isEventPath } from '../../app/js/core/log.js';
import { parseInbox } from '../../app/js/core/inbox.js';

const ev = (p, dev = 'a', now) => makeEvent(p, dev, now);

test('the same log gives the same result in any order, and duplicates change nothing', () => {
  const list = [
    ev({ k: 'task', t: '1', a: 'created', set: { title: 'Essay', date: '2026-12-22' } }),
    ev({ k: 'task', t: '1', a: 'postponed', set: { date: '2026-12-23', moved: 1 } }),
    ev({ k: 'task', t: '1', a: 'edited', set: { firstStep: 'Open doc' } }, 'b'),
    ev({ k: 'win', t: 'w1', a: 'done', set: { id: '1', title: 'Essay', day: '2026-12-23' } }),
  ];
  const a = fold(list), b = fold([...list].reverse().concat(list));
  assert.deepEqual(a.tasks, b.tasks);
  assert.deepEqual(a.tasks[0], { id: '1', title: 'Essay', date: '2026-12-23', moved: 1, firstStep: 'Open doc' });
  assert.equal(b.days['2026-12-23'].wins.length, 1);
});
test('two devices changing different fields of one task both keep their change', () => {
  const f = fold([ev({ k: 'task', t: '1', a: 'created', set: { title: 'T' } }), ev({ k: 'task', t: '1', a: 'edited', set: { time: '09:00' } }, 'phone'), ev({ k: 'task', t: '1', a: 'edited', set: { est: 20 } }, 'laptop')]);
  assert.equal(f.tasks[0].time, '09:00'); assert.equal(f.tasks[0].est, 20);
});
test('letting go keeps the task and its history, and it can come back', () => {
  const list = [ev({ k: 'task', t: '1', a: 'created', set: { title: 'T' } }), ev({ k: 'task', t: '1', a: 'answered', set: { answer: { blocker: 'big', text: 'x' } }, note: { blocker: 'big', answer: 'x' } }), ev({ k: 'task', t: '1', a: 'letgo', set: { gone: { at: 1 } } })];
  let f = fold(list);
  assert.equal(f.tasks.length, 1); assert.equal(f.history.get('1').length, 3); assert.equal(f.history.get('1')[1].note.answer, 'x');
  f = fold([...list, ev({ k: 'task', t: '1', a: 'restored', set: { gone: null } })]);
  assert.equal(f.tasks[0].gone, null);
});
test('undoing a win removes only that win', () => {
  const f = fold([ev({ k: 'win', t: 'w1', a: 'done', set: { title: 'A', day: '2026-12-22' } }), ev({ k: 'win', t: 'w2', a: 'done', set: { title: 'B', day: '2026-12-22' } }), ev({ k: 'win', t: 'w1', a: 'undone', set: { gone: true } })]);
  assert.deepEqual(f.days['2026-12-22'].wins.map((w) => w.title), ['B']);
});
test('log files survive a round trip and skip damaged lines', () => {
  const list = [ev({ k: 'task', t: '1', a: 'created', set: { title: 'Café “quotes” \n line' } })];
  const r = fromLines(toLines(list.map((e) => ({ ...e, p: 1 }))) + '{broken\n\n{"id":"x"}\n');
  assert.deepEqual(r.events, list); assert.equal(r.bad, 2);
});
test('file names are safe and recognised', () => {
  const p = eventPath({ ts: Date.UTC(2026, 11, 22), dev: '../x y' });
  assert.equal(p, 'events/2026/12/2026-12-22.xy.jsonl'); assert.ok(isEventPath(p)); assert.ok(!isEventPath('events/../push/vapid.json'));
});
test('diff reports removed fields as null and ignores private ones', () => {
  assert.deepEqual(diff({ id: 1, a: 1, b: [1], _p: 1 }, { id: 2, b: [1], c: 3 }), { a: null, c: 3 });
});
test('times never go backwards even if the clock does', () => {
  const a = ev({ k: 'x', t: '1', a: 'a' }, 'd', Date.now() + 5000), b = ev({ k: 'x', t: '1', a: 'b' }, 'd', 1000);
  assert.ok(b.ts > a.ts);
});
test('inbox: text and JSON become tasks, once', () => {
  const now = +new Date(2026, 11, 22, 16, 30);
  const a = parseInbox('inbox/a.txt', '- Return book fri 3pm\n\nBuy ink', [], now);
  assert.deepEqual(a.map((e) => [e.set.title, e.set.kind, e.set.date]), [['Return book', 'task', '2026-12-25'], ['Buy ink', 'buy', null]]);
  assert.equal(parseInbox('inbox/a.txt', '- Return book fri 3pm\n\nBuy ink', a.map((e) => ({ id: e.t })), now).length, 0);
  assert.deepEqual(parseInbox('inbox/a.txt', 'Buy ink', [], now)[0].id, parseInbox('inbox/a.txt', 'Buy ink', [], now + 9)[0].id);
});
test('inbox: hostile or broken content is only ever text', () => {
  const [e] = parseInbox('inbox/x.json', JSON.stringify([{ title: '<img src=x onerror=alert(1)>', link: 'javascript:alert(1)', date: 'tomorrow; rm', time: '99:99', done: true, gone: { at: 1 }, kind: 'admin' }]));
  assert.equal(e.set.url, null); assert.equal(e.set.date, null); assert.equal(e.set.time, null); assert.equal(e.set.done, false); assert.equal(e.set.gone, undefined); assert.equal(e.set.kind, 'task');
  assert.equal(parseInbox('inbox/x.json', '[{"no":"title"}]').length, 0);
});
