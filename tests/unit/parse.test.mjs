import test from 'node:test';
import assert from 'node:assert/strict';
process.env.TZ = 'Pacific/Guam';
const { parseQuick, nextDate } = await import('../../app/js/core/parse.js');
const now = new Date(2026, 11, 22, 16, 30); // Tuesday 22 Dec 2026, 4:30 PM

const cases = [
  ['Read chapter 5 tomorrow 7pm 45m #school', { title: 'Read chapter 5', date: '2026-12-23', time: '19:00', est: 45, tags: ['school'] }],
  ['Essay due fri 5pm 90m', { title: 'Essay', date: '2026-12-25', time: '17:00', est: 90, deadline: true }],
  ['Submit lab by 11:30pm', { title: 'Submit lab', date: '2026-12-22', time: '23:30', deadline: true }],
  ['Pay bill urgent today', { title: 'Pay bill', date: '2026-12-22', urgent: true, deadline: false }],
  ['Read important docs', { title: 'Read important docs', urgent: false, date: null }],
  ['buy desk lamp', { title: 'buy desk lamp', kind: 'buy' }],
  ['watch linux intro https://youtu.be/x', { title: 'watch linux intro', kind: 'watch', url: 'https://youtu.be/x' }],
  ['Trash out every sun 6pm #chore', { title: 'Trash out', repeat: 'weekly', date: '2026-12-27', time: '18:00' }],
  ['Look at 5 options', { title: 'Look at 5 options', time: null }],
  ['Class 10am', { title: 'Class', kind: 'event', date: '2026-12-23', time: '10:00' }],
  ['Wow! nice', { title: 'Wow! nice', urgent: false }],
  ['Call home in 30 min', { title: 'Call home', time: '17:00', date: '2026-12-22' }],
];
for (const [text, want] of cases) test(`"${text}"`, () => {
  const got = parseQuick(text, now);
  for (const [k, v] of Object.entries(want)) assert.deepEqual(got[k], v, k);
});
test('repeating tasks always move to a future day', () => {
  assert.equal(nextDate({ date: '2026-12-01', repeat: 'daily' }, now), '2026-12-23');
  assert.equal(nextDate({ date: '2026-12-25', repeat: 'weekdays' }, now), '2026-12-28');
  assert.equal(nextDate({ date: '2026-01-31', repeat: 'monthly' }, new Date(2026, 1, 1)), '2026-02-28');
});
