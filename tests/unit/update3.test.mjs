import test from 'node:test'; import assert from 'node:assert/strict';
import { readTheme, variables, contrast, asJson, palette, BUILT_IN } from '../../app/js/core/themes.js';
import { APPS, appsFor, subject, phoneIn, mindloftUrl } from '../../app/js/core/links.js';
import { current, fallsOn, isOver, pastEvents, clashes, blocks, readHolidays, sameClock } from '../../app/js/core/day.js';
import { parseQuick, nextDate } from '../../app/js/core/parse.js';
import { dueAlerts } from '../../app/js/core/alerts.js';
import { find } from '../../app/js/core/search.js';
const at = (s) => new Date(s), T = (o) => ({ id: o.title, kind: 'task', steps: [], tags: [], ...o });

test('every built-in theme is easy to read', () => {
  for (const { id } of BUILT_IN.slice(1)) { const v = variables({ ...palette(id) }); for (const [a, b] of [['--ink', '--bg'], ['--ink', '--surf'], ['--soft', '--bg'], ['--soft', '--surf'], ['--on-coral', '--coral'], ['--ink', '--sand'], ['--hi', '--bg'], ['--on-pop', '--pop']]) assert.ok(contrast(v[a], v[b]) >= 4.5, `${id} ${a} on ${b}: ${contrast(v[a], v[b]).toFixed(2)}`); for (const b of ['--lag', '--sel']) assert.ok(contrast('#ffffff', v[b]) >= 4.5, id + b); assert.ok(contrast(v['--pop'], v['--lag']) >= 3, id); assert.deepEqual(readTheme(asJson({ name: id, ...palette(id) })).notes, [], id); }
});
test('your own theme: a short one is completed, a Mindloft one fits, and mistakes are explained', () => {
  const ok = readTheme('{“name”:“Mine”,“mode”:“dark”,“colors”:{“bg”:“#001”,“surface”:“#112244”,“text”:“#fff”,“accent”:“#ffd60a”}}');
  assert.equal(ok.theme.colors.bg, '#000011'); assert.deepEqual(ok.notes, []); for (const v of Object.values(variables(ok.theme))) assert.match(v, /^#[0-9a-f]{6}$/);
  const m = readTheme({ name: 'Mindloft', mode: 'dark', colors: { bg: '#000000', surface: '#0a1a3a', surface2: '#12264f', text: '#ffffff', text3: '#a9bde8', accent: '#ffd60a', link: '#8fd3ff', searchHit: '#ffd60a' } }); assert.deepEqual(m.notes, []);
  const bad = (x, re) => assert.throws(() => readTheme(x), (e) => re.test(e.message), String(re));
  bad('{"name":', /complete JSON/); bad('[]', /starts with/); bad('{"mode":"dark"}', /"name"/); bad('{"name":"x","mode":"blue"}', /"mode"/); bad({ name: 'x', mode: 'dark', colors: { bg: 'red' } }, /"bg" must be a color/); bad({ name: 'x', mode: 'dark', colors: { bg: '#000000' } }, /"surface", "text", "accent"/); bad({ name: 'x', mode: 'dark', colors: { bg: 'url(http://x)' } }, /color/);
  const low = readTheme({ name: 'x', mode: 'light', colors: { bg: '#ffffff', surface: '#eeeeee', text: '#cccccc', accent: '#ffff00', header: '#ffff99', funny: '#fff' } }); assert.match(low.notes.join(' '), /hard to read/); assert.match(low.notes.join(' '), /Not used: funny/); assert.ok(contrast(low.theme.colors.header, '#ffffff') >= 4.5);
  assert.deepEqual(readTheme({ name: 'x', mode: 'dark', colors: { ...palette('dark').colors, constructor: '#fff' } }).notes, ['Not used: constructor.']);
});
test('links carry the right details, and odd text cannot break out of them', () => {
  const ctx = { tz: 'Pacific/Guam' }, url = (id, t, c = ctx) => APPS.find((a) => a.id === id).url(T(t), c);
  const g = new URL(url('gcal', { title: 'Dentist & "x" #1', date: '2027-01-04', time: '23:30', est: 60, kind: 'event', repeat: 'weekly' })); assert.equal(g.searchParams.get('text'), 'Dentist & "x" #1'); assert.equal(g.searchParams.get('dates'), '20270104T233000/20270105T003000'); assert.equal(g.searchParams.get('ctz'), 'Pacific/Guam'); assert.equal(g.searchParams.get('recur'), 'RRULE:FREQ=WEEKLY');
  assert.equal(new URL(url('gcal', { title: 'x', date: '2027-01-31' })).searchParams.get('dates'), '20270131/20270201'); assert.equal(url('gcal', { title: 'x' }), '');
  assert.equal(new URL(url('amazon', { title: 'Buy a desk lamp & bulb' })).searchParams.get('k'), 'desk lamp & bulb'); assert.equal(new URL(url('youtube', { title: 'watch Algebra basics' })).searchParams.get('search_query'), 'Algebra basics'); assert.equal(subject({ title: 'Buy' }), 'Buy');
  assert.equal(phoneIn(T({ title: 'Call bank (670) 234-5678 at 3' })), '6702345678'); assert.equal(phoneIn(T({ title: 'Pay 2027-01-04 bill 1200' })), ''); assert.equal(phoneIn(T({ title: 'Ask', notes: 'her number is +1 670 234 5678' })), '+16702345678');
  for (const a of APPS) for (const w of [true, false]) { const u = a.url(T({ title: 'é "><script> 234-5678', notes: 'n\n\'x\'', date: '2027-01-04', time: '09:00' }), { ...ctx, windows: w, iphone: !w }); assert.doesNotMatch(u, /[<>"\s]/, a.id); assert.match(u, /^(https:\/\/|tel:|facetime:|googlegmail:|$)/, a.id); }
  const names = (t, c) => appsFor(T(t), { ...ctx, ...c }).first.map((a) => a.id); assert.deepEqual(names({ title: 'Buy lamp', kind: 'buy' }), ['amazon', 'ebay']); assert.deepEqual(names({ title: 'Get references for my history paper', kind: 'task' }), ['scholar']); assert.ok(!appsFor(T({ title: 'x' }), { ...ctx, windows: true }).all.some((a) => ['facetime', 'amaps'].includes(a.id)));
  assert.match(mindloftUrl(T({ title: 'A b' }), 'https://x.io/Mindloft/'), /^https:\/\/x\.io\/Mindloft\/#\/capture\?text=A%20b$/);
});
test('events end by themselves, and repeating ones come back', () => {
  const e = (o) => T({ kind: 'event', ...o }), now = at('2027-01-02T20:16:00');
  assert.ok(isOver(e({ title: 'quiet hour', date: '2027-01-02', time: '09:20', est: 60 }), now)); assert.ok(!isOver(e({ title: 'x', date: '2027-01-02', time: '20:00', est: 60 }), now)); assert.ok(!isOver(e({ title: 'all day', date: '2027-01-02' }), now)); assert.ok(!isOver(T({ title: 'task', date: '2027-01-01', time: '09:00' }), now));
  assert.ok(isOver(e({ title: 'late yesterday', date: '2027-01-01', time: '23:00', est: 30 }), now)); assert.ok(isOver(e({ title: 'all day yesterday', date: '2027-01-01' }), now));
  const c = pastEvents([e({ title: 'church', date: '2026-12-20', time: '09:00', repeat: 'weekly' }), e({ title: 'party', date: '2027-01-01', time: '18:00' }), e({ title: 'today', date: '2027-01-02', time: '09:00' }), T({ title: 'late task', date: '2026-12-30' })], now);
  assert.deepEqual(c.map((x) => [x.id, x.action, x.set.date || x.set.done]), [['church', 'repeated', '2027-01-03'], ['party', 'ended', true]]);
  const w = e({ title: 'w', date: '2027-01-03', repeat: 'weekly' }); assert.ok(fallsOn(w, '2027-01-17')); assert.ok(!fallsOn(w, '2027-01-16')); assert.ok(!fallsOn(w, '2026-12-27')); const d = T({ title: 'd', date: '2027-01-04', repeat: 'weekdays' }); assert.ok(fallsOn(d, '2027-01-08')); assert.ok(!fallsOn(d, '2027-01-09'));
});
test('clashes and gaps', () => {
  const day = '2027-01-02', a = T({ title: 'docs', date: day, time: '09:20', est: 60 }), b = T({ title: 'free', kind: 'event', date: day, time: '09:20', est: 60 }), c = T({ title: 'next', date: day, time: '10:20', est: 30 }), due = T({ title: 'due', date: day, time: '09:30', est: 90, deadline: true }), rep = T({ title: 'rep', date: '2027-01-01', time: '10:30', est: 30, repeat: 'daily' });
  assert.deepEqual(clashes([a, b, c, due], day).map((x) => x.slice(0, 2).map((t) => t.title)), [['docs', 'free']]); assert.equal(clashes([c, rep], day).length, 1, 'repeating things count'); assert.equal(clashes([a, b], day, 1216).length, 0, 'over is over'); assert.equal(clashes([a, { ...b, done: true }], day).length, 0);
  const l = blocks([a, b, c], day, { start: 360, end: 1290 }); assert.deepEqual(l.map((x) => [x.gap ? 'gap' : x.items.length, x.a, x.b]), [['gap', 360, 560], [2, 560, 620], [1, 620, 650], ['gap', 650, 1290]]);
  assert.deepEqual(blocks([a], day, { start: 360, end: 1290, now: 1216 }).filter((x) => x.gap).map((x) => [x.a, x.b]), [[1216, 1290]]); assert.deepEqual(blocks([], day, { start: 360, end: 1290 }).length, 1);
});
test('holidays and clocks', () => {
  const h = readHolidays('{"holidays":[{"date":"2027-06-18","name":"Juneteenth","who":["CNMI","US"],"for_date":"2027-06-19"},{"date":"bad","name":"x"},null,{"date":"2027-01-01","name":"New Year\'s Day","who":["CNMI"]}]}'); assert.deepEqual(h.map((x) => [x.date, x.who, x.real]), [['2027-01-01', 'CNMI', ''], ['2027-06-18', 'CNMI and US', '2027-06-19']]); assert.deepEqual(readHolidays('nope'), []);
  assert.ok(sameClock('Pacific/Guam', 'Pacific/Saipan')); assert.ok(!sameClock('Pacific/Guam', 'America/New_York')); assert.ok(!sameClock('America/Phoenix', 'America/Denver')); assert.ok(!sameClock('', 'Pacific/Guam'));
});
test('search looks everywhere, ignores accents, and puts the best first', () => {
  const S = { tasks: [T({ id: '1', title: 'Essay outline', notes: 'Håfa adai', created: 5 }), T({ id: '2', title: 'Groceries', notes: 'for the essay party', done: true, doneAt: 9 }), T({ id: '3', title: 'Essay', gone: { at: 1 }, created: 1 }), T({ id: '4', title: 'Call bank', created: 2 })], history: new Map([['4', [{ a: 'answered', note: { answer: 'I dread the phone queue' } }]]]), chat: [{ r: 'u', c: 'How do I start my essay?', at: 3 }, { r: 'a', c: 'Title first.\n```proa\n[{"do":"secret"}]\n```', at: 4 }], weekly: [{ id: '2026-12-27', feedback: 'Good week' }], days: { '2027-01-01': { date: '2027-01-01', park: 'idea about a lamp' } } };
  const r = (q) => find(S, q).map((x) => x.id || x.kind); assert.deepEqual(r('essay'), ['1', '3', '2', 'chat']); assert.deepEqual(r('hafa'), ['1']); assert.deepEqual(r('essay lamp'), [], 'every word must be there'); assert.deepEqual(r('QUEUE phone'), ['4']); assert.deepEqual(r('lamp'), ['day']); assert.deepEqual(r('good week'), ['checkup']); assert.deepEqual(r('secret'), []); assert.deepEqual(r('   '), []); assert.deepEqual(r('.*'), []); assert.match(find(S, 'queue')[0].part, /phone queue/);
});
test('time ranges become a start and a length', () => {
  const r = (x, day) => { const p = parseQuick(x, at('2026-12-22T09:05:00'), day); return [p.title, p.date, p.time, p.est]; };
  assert.deepEqual(r('Quiet hour today 9:20-10:20am'), ['Quiet hour', '2026-12-22', '09:20', 60]); assert.deepEqual(r('Lunch today 11-1pm'), ['Lunch', '2026-12-22', '11:00', 120]); assert.deepEqual(r('Study tomorrow from 9am to 11:30am'), ['Study', '2026-12-23', '09:00', 150]); assert.deepEqual(r('Shift fri 10pm-2am'), ['Shift', '2026-12-25', '22:00', 240]); assert.deepEqual(r('Nap today 12-1pm'), ['Nap', '2026-12-22', '12:00', 60]);
  assert.deepEqual(r('Read pages 9-12 today'), ['Read pages 9-12', '2026-12-22', null, null]); assert.deepEqual(r('Call home 8am', '2026-12-25'), ['Call home', '2026-12-25', '08:00', null]); assert.deepEqual(r('Call home 8am'), ['Call home', '2026-12-23', '08:00', null]); assert.deepEqual(r('Move 3 to 5pm today')[2], '15:00');
});
test('an alert that arrives late says what is true now, and a late midday nudge is not sent', () => {
  const state = { tasks: [T({ id: 'a', title: 'Documents', date: '2027-01-02', time: '09:20', firstStep: 'Open the folder', created: 1 }), T({ id: 'b', title: 'Loose', date: '2027-01-02', created: 1 })], days: {}, settings: {}, weekly: [], history: new Map() };
  const time = (h) => dueAlerts(state, at(`2027-01-02T${h}:00`), {}).find((a) => a.key.startsWith('time:a')), late = time('11:10'), ok = time('09:25');
  assert.equal(late.title, 'Still to do: Documents'); assert.match(late.body, /was set for 9:20 AM/); assert.doesNotMatch(ok.title, /Still/); assert.match(ok.body, /Open the folder/);
  const mid = (h) => dueAlerts(state, at(`2027-01-02T${h}:00`), {}).some((a) => /midday/.test(a.key + a.slot)); assert.ok(mid('12:40')); assert.ok(!mid('15:56'));
});

// ---- found by a separate reviewer ----
test('something that runs past midnight is not over at midnight, and can clash the next morning', () => {
  const party = T({ title: 'Party', kind: 'event', date: '2027-01-01', time: '23:00', est: 180 }), early = T({ title: 'Flight', kind: 'event', date: '2027-01-02', time: '01:00', est: 60 });
  assert.ok(!isOver(party, at('2027-01-02T00:10:00'))); assert.equal(pastEvents([party], at('2027-01-02T00:10:00')).length, 0); assert.ok(isOver(party, at('2027-01-02T02:00:00'))); assert.deepEqual(clashes([party, early], '2027-01-02').map((c) => c.slice(0, 2).map((t) => t.title)), [['Party', 'Flight']]);
});
test('a deadline in the middle does not hide a real clash in the timeline', () => {
  const d = '2027-01-02', b = blocks([T({ title: 'Class', date: d, time: '10:00', est: 120 }), T({ title: 'Form', date: d, time: '10:30', deadline: true }), T({ title: 'Call', date: d, time: '11:00', est: 30 })], d, { start: 360, end: 1290 }).filter((x) => x.items); assert.deepEqual(b.map((x) => x.items.map((i) => i.t.title)), [['Class', 'Form', 'Call']]);
});
test('"Starts soon" is never sent long after the start', () => {
  const s = { tasks: [T({ id: 'e', title: 'Lab', kind: 'event', date: '2027-01-04', time: '10:00', created: 1 })], days: {}, settings: {}, weekly: [], history: new Map() }, sent = (h) => dueAlerts(s, at(`2027-01-04T${h}:00`), {}).some((a) => a.id === 'e'); assert.ok(sent('09:35')); assert.ok(sent('10:05')); assert.ok(!sent('10:28'));
});
test('a monthly thing on the 31st comes back to the 31st after February', () => {
  let t = { date: '2027-01-31', repeat: 'monthly' }; const seen = []; for (let i = 0; i < 4; i++) { const n = current({ ...t, kind: 'event' }, new Date(+at(t.date + 'T00:00:00') + 2 * 86400000)); t = { ...t, date: n.date, dom: n.dom }; seen.push(n.date); } assert.deepEqual(seen, ['2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']);
  assert.ok(fallsOn({ date: '2027-01-31', repeat: 'monthly' }, '2027-03-31')); assert.equal(nextDate({ date: '2027-02-10', repeat: 'monthly', dom: 31 }, at('2027-02-10T09:00:00')), '2027-03-10', 'moving it to another day wins');
});
test('more ways to type a time range', () => {
  const r = (x) => { const p = parseQuick(x, at('2026-12-22T09:05:00')); return [p.title, p.date, p.time, p.est, p.deadline]; };
  assert.match(r('Read pages 13 to 5pm')[0], /^Read pages 13/); assert.deepEqual(r('Essay due 9am-10am fri'), ['Essay', '2026-12-25', '09:00', 60, true]); assert.deepEqual(r('Class today 9:20-10:20'), ['Class', '2026-12-22', '09:20', 60, false]); assert.deepEqual(r('Lab today 11:30-1:00').slice(2, 4), ['11:30', 90]); assert.deepEqual(r('Gym today 2:00-3:15').slice(2, 4), ['14:00', 75]); assert.deepEqual(r('Chapter 3-5 tomorrow'), ['Chapter 3-5', '2026-12-23', null, null, false]);
});
test('curly apostrophes and emoji can be found; long ID numbers are not offered as phone numbers', () => {
  const S = { tasks: [T({ id: '1', title: 'Mom’s cake 🎂' })], history: new Map(), chat: [], weekly: [], days: {} }; assert.equal(find(S, "mom's").length, 1); assert.equal(find(S, '🎂').length, 1); assert.equal(find(S, '🎉').length, 0);
  for (const x of ['Book 978-0-13-468599-1', 'Zoom 123 4567 8901', 'Student 20261234']) assert.equal(phoneIn(T({ title: x })), '', x); for (const x of ['Call 234-5678', 'Call +63 917 123 4567', 'Call 1-670-234-5678']) assert.notEqual(phoneIn(T({ title: x })), '', x);
});
test('a theme whose button or small highlights disappear gets a warning', () => { const n = readTheme({ name: 'x', mode: 'dark', colors: { bg: '#101010', surface: '#202020', text: '#ffffff', accent: '#111111' } }).notes.join(' '); assert.match(n, /chosen tab/); assert.match(n, /main button is almost/); });
