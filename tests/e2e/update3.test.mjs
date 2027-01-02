// Themes, links to other apps, the day timeline, search, holidays, and events that end by themselves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { phone, until, closeAll } from '../helpers/browser.mjs';
import { FakeGitHub } from '../helpers/fake-github.mjs';

test.afterEach(closeAll);
const shot = async (p, n, full = true) => { if (process.env.SHOTS) await p.page.screenshot({ path: `${process.env.SHOTS}/${n}.png`, fullPage: full }); };
const css = (p, v) => p.page.evaluate((k) => getComputedStyle(document.documentElement).getPropertyValue(k).trim(), v);
const bg = (p) => p.page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const openTheme = async (p) => { await p.page.click('#b-set'); await p.page.click('[data-o=theme]'); };
const up = async (p, time) => { await p.page.click('.tabs [data-go=up]'); if (time) await p.page.click('[data-m=time]'); };
/** No sideways scrolling, and every button is big enough to tap. */
const fits = async (p, what) => assert.deepEqual(await p.page.evaluate(() => { const bad = []; const d = document.documentElement; if (d.scrollWidth > d.clientWidth) bad.push('page scrolls sideways'); const box = document.querySelector('.sbox'); if (box && box.scrollWidth > box.clientWidth + 1) bad.push('sheet scrolls sideways'); for (const b of document.querySelectorAll('button,a.big,a.btn')) { const r = b.getBoundingClientRect(); if (r.width && r.height < 43.5 && !b.matches('.sm')) bad.push(`small: ${b.textContent.trim().slice(0, 30)} ${Math.round(r.height)}`); } return bad; }), [], what);

test('Midnight turns everything dark blue, stays after closing, and never flashes white', async () => {
  const p = await phone(); await p.add('Essay today 3pm');
  await openTheme(p); await fits(p, 'theme sheet'); await p.page.click('[data-t=midnight]'); await shot(p, 'theme-sheet', false);
  assert.equal(await bg(p), 'rgb(10, 23, 56)'); assert.equal(await p.page.getAttribute('[data-t=midnight]', 'aria-checked'), 'true');
  assert.equal(await p.page.locator('meta[name=theme-color]').first().getAttribute('content'), '#12266a');
  await p.page.click('#s-back'); assert.match(await p.page.locator('[data-o=theme]').innerText(), /Midnight/); await p.page.click('#sh-x'); await shot(p, 'midnight-today');
  // The plain script in <head> must already have it before the app itself runs.
  await p.context.route('**/js/main.js', (r) => r.abort()); await p.page.reload(); assert.equal(await bg(p), 'rgb(10, 23, 56)', 'on before the app starts');
  await p.context.unroute('**/js/main.js'); await p.page.reload(); await p.loaded(); assert.equal(await bg(p), 'rgb(10, 23, 56)');
  await openTheme(p); await p.page.click('[data-t=light]'); assert.equal(await bg(p), 'rgb(255, 255, 255)'); await p.page.click('[data-t=auto]'); assert.equal(await p.page.evaluate(() => document.documentElement.dataset.theme || ''), '');
  assert.deepEqual(p.errors.filter((e) => !/main\.js/.test(e)), []);
});

test('your own theme from JSON: try, save, change, remove, undo, and clear messages for mistakes', async () => {
  const p = await phone(); await openTheme(p); await p.page.click('#th-d > summary');
  const put = (t) => p.page.fill('#th-t', typeof t === 'string' ? t : JSON.stringify(t)), note = () => p.page.locator('#th-n').innerText();
  await put('{"name":'); await p.page.click('#th-p'); assert.match(await note(), /complete JSON/);
  await put({ name: '<img src=x onerror=alert(1)>', mode: 'dark', colors: { bg: '#001122', surface: '#112233', text: '#ffffff', accent: 'url(//x)' } }); await p.page.click('#th-k'); assert.match(await note(), /"accent" must be a color/);
  const mine = { name: '<b>Ocean</b>', mode: 'dark', colors: { bg: '#001122', surface: '#112233', text: '#ffffff', accent: '#ffd60a' } };
  await put(mine); await p.page.click('#th-p'); assert.equal(await bg(p), 'rgb(0, 17, 34)'); assert.match(await note(), /isn’t saved yet/);
  await p.page.click('#sh-x'); assert.equal(await bg(p), 'rgb(255, 255, 255)', 'closing without saving goes back');
  await openTheme(p); await p.page.click('#th-d > summary'); await put(mine); await p.page.click('#th-k'); assert.match(await note(), /Saved/); await fits(p, 'theme sheet with own theme');
  assert.equal(await p.page.locator('#th-l b').count(), 0, 'the name is shown as plain text');
  await p.page.click('#th-l [data-e]'); const t = JSON.parse(await p.page.inputValue('#th-t')); assert.equal(Object.keys(t.colors).length, 11); t.colors.bg = '#330011'; t.name = 'Wine'; await put(t); await p.page.click('#th-k'); await shot(p, 'theme-own', false);
  assert.equal(await p.state('Object.keys(S.settings).filter((k) => k.startsWith("theme:") && S.settings[k]).length'), 1, 'changing replaces it'); assert.equal(await bg(p), 'rgb(51, 0, 17)');
  await p.page.reload(); await until(async () => (await p.state('Object.keys(S.settings).filter((k) => k.startsWith("theme:") && S.settings[k]).length')) === 1, 'settings'); assert.equal(await bg(p), 'rgb(51, 0, 17)');
  await openTheme(p); await p.page.click('#th-l [data-x]'); assert.equal(await bg(p), 'rgb(255, 255, 255)'); await p.page.click('#toast button'); assert.equal(await bg(p), 'rgb(51, 0, 17)');
  assert.deepEqual(p.errors, []);
});

test('a theme made on one device arrives on the other, and each device picks its own', async () => {
  const gh = new FakeGitHub(), a = await phone({ github: gh }); await a.add('One'); await a.connect(gh); await a.page.click('[data-o=theme]'); await a.page.click('#th-d > summary');
  await a.page.fill('#th-t', JSON.stringify({ name: 'Ocean', mode: 'dark', colors: { bg: '#001122', surface: '#112233', text: '#ffffff', accent: '#ffd60a' } })); await a.page.click('#th-k'); await a.page.click('#sh-x');
  await until(async () => { await a.wait(2000); return [...gh.files.keys()].some((f) => f.startsWith('events/') && gh.read(f).includes('Ocean')); }, 'theme saved');
  const b = await phone({ github: gh, laptop: true, width: 1366, height: 768 }); await b.connect(gh); await until(async () => { await b.wait(500); return (await b.state('Object.keys(S.settings).filter((k) => k.startsWith("theme:") && S.settings[k]).length')) === 1; }, 'theme on the laptop');
  assert.equal(await bg(b), 'rgb(255, 255, 255)'); await b.page.click('[data-o=theme]'); await b.page.click('text=Ocean'); assert.equal(await bg(b), 'rgb(0, 17, 34)');
});

test('the send list puts fitting apps first, every link opens with the details, and odd text is safe', async () => {
  const p = await phone(); await p.add('Buy desk lamp "x" <b>& shade'); await p.page.click('.tabs [data-go=later]'); await p.page.click('.rmain'); await p.page.click('#e-send'); await fits(p, 'send sheet'); await shot(p, 'send-buy', false);
  const first = await p.page.locator('#sh-body > a[data-app]').evaluateAll((l) => l.map((x) => x.dataset.app)); assert.deepEqual(first, ['amazon', 'ebay']);
  assert.match(new URL(await p.page.locator('[data-app=amazon]').first().getAttribute('href')).searchParams.get('k'), /^desk lamp "x" <b>& shade/);
  await p.page.click('details > summary'); await shot(p, 'send-all'); await fits(p, 'all apps');
  for (const a of await p.page.locator('a.big').all()) { const h = await a.getAttribute('href'); assert.match(h, /^(https:|tel:|facetime:|googlegmail:)/); if (h.startsWith('https:')) { assert.equal(await a.getAttribute('target'), '_blank'); assert.match(await a.getAttribute('rel'), /noopener/); } }
  assert.match(await p.page.locator('.big.off').first().innerText(), /Google Calendar\s+Give it a day first/);
  await p.context.route(/Mindloft|amazon/, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>x</title>' })); await p.context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const [tab] = await Promise.all([p.context.waitForEvent('page'), p.page.click('[data-s=mind]')]); await tab.waitForLoadState(); assert.match(tab.url(), /^https:\/\/rotanese-developer\.github\.io\/Mindloft\/#\/capture\?text=Buy%20desk|%20desk/); await tab.close();
  assert.match(await p.page.evaluate(() => navigator.clipboard.readText()), /desk lamp/); assert.deepEqual(p.errors, []);
});
test('on the laptop there are no iPhone-only apps, and a number in a task can be called', async () => {
  const p = await phone({ laptop: true, width: 1366, height: 768 }); await p.add('Call the bank 670-234-5678 today 10am'); await p.page.click('.rmain[data-act=open]'); await p.page.click('#e-send');
  const ids = await p.page.locator('a[data-app], [data-s]').evaluateAll((l) => l.map((x) => x.dataset.app || x.dataset.s)); for (const x of ['amaps', 'facetime', 'sms', 'note', 'rem']) assert.ok(!ids.includes(x), x);
  assert.equal(await p.page.locator('[data-app=phone]').first().getAttribute('href'), 'tel:6702345678'); assert.match(await p.page.locator('[data-app=gmail]').first().getAttribute('href'), /^https:\/\/mail\.google\.com/); await shot(p, 'laptop-send', false);
});

test('Google Calendar through Claude: copied request, answer shown, events added once', async () => {
  const p = await phone(); await p.context.grantPermissions(['clipboard-read', 'clipboard-write']); await p.add('Dentist dec 24 10am 30m');
  await p.page.click('#b-set'); await p.page.click('[data-o=apps]'); await fits(p, 'connect sheet'); await shot(p, 'apps', false); await p.page.click('[data-in=calendar]'); await p.page.waitForSelector('#h-go');
  const text = await p.page.locator('.code').first().textContent(); assert.match(text, /Only read/); assert.match(text, /"kind":"event"/); assert.match(text, /Dentist/); assert.match(text, /today through 14 days/);
  const answer = 'I found three.\n\n```proa\n[{"do":"add","kind":"event","title":"Lab meeting","date":"2026-12-23","time":"13:00","minutes":60},{"do":"add","kind":"event","title":"dentist","date":"2026-12-24","time":"10:00"},{"do":"add","kind":"event","title":"Family dinner","date":"2026-12-25"}]\n```';
  await p.page.fill('#h-t', answer); await p.page.click('#h-p'); await p.page.waitForSelector('text=Apply 2 changes'); assert.ok(await p.page.isVisible('#v-coach')); await shot(p, 'calendar-answer', false);
  assert.match(await p.page.locator('#co-log').innerText(), /1 suggestion was left out: already on your list/); assert.equal(await p.state('S.tasks.length'), 1, 'nothing before Apply');
  await p.page.click('text=Apply 2 changes'); await p.wait(); assert.deepEqual(await p.state('S.tasks.filter((t) => t.kind === "event").map((t) => [t.title, t.date, t.time ?? null])'), [['Dentist', '2026-12-24', '10:00'], ['Lab meeting', '2026-12-23', '13:00'], ['Family dinner', '2026-12-25', null]].map((x) => x));
  await p.page.click('#b-set', { timeout: 1000 }).catch(() => {}); assert.deepEqual(p.errors, []);
});
test('a half-finished Gmail request survives closing Proa', async () => {
  const p = await phone(); await p.page.click('#b-set'); await p.page.click('[data-o=apps]'); await p.page.click('[data-in=gmail]'); await p.page.waitForSelector('#h-go'); await p.wait(); await p.page.reload(); await p.wait(); await p.page.click('.tabs [data-go=coach]');
  await p.page.click('#co-wait .btn'); assert.match(await p.page.locator('.code').first().textContent(), /last 14 days for things I still have to do/); assert.equal(await p.page.locator('#sh-title').innerText(), 'From Gmail');
});

test('two things at 9:20: said when added, shown today and in the timeline, gone once moved', async () => {
  const p = await phone({ time: '2026-12-22T08:30:00+10:00' }); await p.add('Documents today 9:20am 60m'); await p.add('Meeting today 9:20am-10:20am');
  assert.match(await p.page.locator('#toast').innerText(), /both set for 9:20/); assert.match(await p.page.locator('#t-lists .banner').innerText(), /“Documents” and “Meeting” are both set for 9:20/); await shot(p, 'clash-today');
  await up(p, true); assert.match(await p.page.locator('.same').innerText(), /At the same time/); await fits(p, 'timeline'); await shot(p, 'timeline');
  await p.page.click('.tabs [data-go=today]'); await p.page.click('#t-lists .banner .ghost'); await p.page.fill('#e-time', '11:00'); await p.page.click('#e-save'); await p.wait(500); assert.equal(await p.page.locator('#t-lists .banner').count(), 0); assert.deepEqual(p.errors, []);
});
test('a finished part of the day stays in its own row of the timeline', async () => {
  const p = await phone({ time: '2026-12-22T20:30:00+10:00', dark: true }); await p.add('Meeting today 9:20am-10:20am'); await p.add('Late class today 9pm-10:30pm'); await up(p, true); await shot(p, 'timeline-evening');
  const r = await p.page.locator('.tblk').evaluateAll((l) => l.map((x) => { const a = x.getBoundingClientRect(), b = x.parentElement.getBoundingClientRect(); return a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1 && a.height < 140; })); assert.deepEqual(r, [true, true]); await fits(p, 'evening timeline');
});
test('the timeline: tap a gap to place a task or add something new at that time', async () => {
  const p = await phone(); await p.add('Laundry today'); await p.add('Class today 1pm 60m'); await up(p, true); await p.page.click('.tgap button'); await shot(p, 'gap', false);
  await p.page.click('.big >> text=Laundry'); assert.equal(await p.state('S.tasks[0].time'), '09:05'); await p.page.click('#toast button'); assert.equal(await p.state('S.tasks[0].time ?? null'), null);
  await p.page.click('.tgap button'); await p.page.click('text=Add something new'); await p.page.type('#capin', 'Call home'); await p.page.click('#capf .btn'); assert.deepEqual(await p.state('[S.tasks.at(-1).title, S.tasks.at(-1).time, S.tasks.at(-1).date]'), ['Call home', '09:05', '2026-12-22']);
  await p.page.click('[data-d="2026-12-25"]'); await p.add('Swim 9am-10:30am'); assert.deepEqual(await p.state('[S.tasks.at(-1).date, S.tasks.at(-1).time, S.tasks.at(-1).est]'), ['2026-12-25', '09:00', 90], 'the day you are looking at'); await p.page.click('[data-d="2026-12-22"]');
  await p.page.reload(); await p.loaded(4); await p.wait(); await up(p); assert.ok(await p.page.isVisible('.tline'), 'the choice is remembered'); assert.deepEqual(p.errors, []);
});

test('an event that is over leaves "Due today"; yesterday\'s goes to the history without counting as a win', async () => {
  const p = await phone(); await p.add('Meeting today 9:20am-10:20am'); await p.add('Essay today 9:30am');
  const due = () => p.page.locator('#t-lists > .list').first().innerText(); assert.match(await due(), /Meeting/); await p.page.clock.runFor('02:00:00'); assert.doesNotMatch(await due(), /Meeting/); assert.match(await p.page.locator('#t-lists').innerText(), /Over today \(1\)/); assert.match(await due(), /Essay/);
  await p.page.clock.setSystemTime(new Date('2026-12-23T08:00:00+10:00')); await p.wait(25000); assert.deepEqual(await p.state('[S.tasks[0].done, Object.values(S.days).flatMap((d) => d.wins).length, S.history.get(S.tasks[0].id).at(-1).a]'), [true, 0, 'ended']);
  await p.page.click('#b-set'); await p.page.click('[data-o=history]'); assert.match(await p.page.locator('#a-l').innerText(), /over yesterday/); assert.deepEqual(p.errors, []);
});
test('"church every Sunday" is still there the next week, and shows on later days', async () => {
  const p = await phone({ time: '2026-12-27T08:00:00+10:00' }); await p.add('Church every sun 9am 60m'); assert.equal(await p.state('S.tasks[0].date'), '2026-12-27');
  await p.page.clock.setSystemTime(new Date('2026-12-28T08:00:00+10:00')); await p.wait(25000); assert.equal(await p.state('S.tasks[0].date'), '2027-01-03'); await up(p); await p.page.click('[data-d="2027-01-03"]'); assert.match(await p.page.locator('#up-body').innerText(), /Church/);
  await p.page.click('.tabs [data-go=today]'); await p.add('Stretch daily 7am 10m'); await up(p); await p.page.click('[data-d="2027-01-01"]'); assert.match(await p.page.locator('#up-body').innerText(), /Repeats on this day[\s\S]*Stretch/); assert.equal(await p.page.locator('#up-body .chk').count(), 0, 'a later repeat has no check box'); await shot(p, 'repeats');
  assert.deepEqual(p.errors, []);
});

test('a laptop that slept does not file an event you moved on your phone', async () => {
  const gh = new FakeGitHub(), a = await phone({ github: gh }); await a.add('Dentist today 10am'); await a.add('Church every tue 11am'); await a.connect(gh); await a.page.keyboard.press('Escape'); await a.wait(1000);
  const b = await phone({ github: gh, laptop: true, width: 1366, height: 768 }); await b.connect(gh); await b.page.keyboard.press('Escape'); await until(async () => { await b.wait(500); return (await b.state('S.tasks.length')) === 2; }, 'laptop has them'); await b.context.setOffline(false);
  for (const t of ['Dentist', 'church', 'Church']) await a.page.evaluate(async (title) => { const { S, patch } = await import(new URL('js/store.js', document.baseURI).href), t = S.tasks.find((x) => x.title === title); if (t) patch(t.id, { date: '2026-12-26' }, 'edited'); }, t);
  await until(async () => { await a.wait(2000); return [...gh.files.keys()].some((f) => f.startsWith('events/') && gh.read(f).includes('2026-12-26')); }, 'moved on the phone');
  await b.page.clock.setSystemTime(new Date('2026-12-24T08:00:00+10:00')); await until(async () => { await b.wait(21000); return (await b.state('S.tasks.every((t) => t.date === "2026-12-26")')); }, 'the laptop to learn about it');
  assert.deepEqual(await b.state('S.tasks.map((t) => [t.done, S.history.get(t.id).some((e) => ["ended", "repeated"].includes(e.a))])'), [[false, false], [false, false]]); assert.deepEqual(b.errors, []);
});
test('offline on Sunday: the repeating event is still on Today', async () => {
  const gh = new FakeGitHub(), p = await phone({ github: gh, time: '2026-12-27T08:00:00+10:00' }); await p.add('Church every sun 9am'); await p.connect(gh); await p.page.keyboard.press('Escape'); await p.wait(1000); await p.context.setOffline(true); await p.wait(500);
  await p.page.clock.setSystemTime(new Date('2027-01-03T07:00:00+10:00')); await p.wait(45000); assert.match(await p.page.locator('#t-lists').innerText(), /church/i);
});
test('holidays come from your repository, also when nothing else there changed', async () => {
  const gh = new FakeGitHub(), p = await phone({ github: gh, time: '2026-12-28T09:05:00+10:00' }); await p.add('Pay fee fri'); await p.connect(gh); await p.page.keyboard.press('Escape');
  gh.write({ 'coach/holidays.json': JSON.stringify({ holidays: [{ date: '2027-01-01', name: "New Year's Day", who: ['CNMI', 'US'], for_date: '2027-01-01' }, { date: '2027-01-11', name: 'Commonwealth <b>Day</b>', who: ['CNMI'] }] }) }, 'holidays');
  await until(async () => { await p.page.evaluate(async () => (await import(new URL('js/sync.js', document.baseURI).href)).syncNow()); return p.page.evaluate(async () => (await import(new URL('js/db.js', document.baseURI).href)).kvGet('holidays')); }, 'holidays to arrive'); await p.wait(500);
  await up(p); await p.page.click('[data-d="2027-01-01"]'); const t = await p.page.locator('#up-body').innerText(); assert.match(t, /New Year's Day\. CNMI and US holiday/); assert.match(t, /Holidays coming up[\s\S]*Commonwealth <b>Day<\/b>/); assert.equal(await p.page.locator('.hd:not(.no)').count(), 1); await shot(p, 'holiday');
  // A device that synced with the older version has everything else already. It still has to pick the holidays up.
  await p.page.evaluate(async () => { const db = await import(new URL('js/db.js', document.baseURI).href), s = await db.kvGet('sync'); delete s.v; delete s.known['coach/holidays.json']; await db.kvSet('sync', s); await db.kvSet('holidays', undefined); await (await import(new URL('js/sync.js', document.baseURI).href)).syncNow(); });
  assert.match(await p.page.evaluate(async () => (await import(new URL('js/db.js', document.baseURI).href)).kvGet('holidays')), /New Year/); assert.deepEqual(p.errors, []);
});

test('search finds tasks, finished things and chats, and opens them', async () => {
  const p = await phone(); await p.add('Essay outline fri'); await p.add('Groceries today'); await p.page.click('.chk'); await p.page.click('.tabs [data-go=coach]'); await p.page.click('[data-chip=now]'); await p.page.click('.tabs [data-go=today]');
  await p.page.click('#b-find'); await p.page.fill('#q-t', 'groc'); assert.match(await p.page.locator('#q-l').innerText(), /Groceries[\s\S]*finished/); await fits(p, 'search'); await p.page.fill('#q-t', 'right now'); assert.match(await p.page.locator('#q-l').innerText(), /Coach chats/i); await shot(p, 'search', false);
  await p.page.click('[data-k=chat]'); assert.match(await p.page.locator('#sh-body').innerText(), /What should I do right now/); await p.page.click('#q-b'); assert.equal(await p.page.inputValue('#q-t'), 'right now'); await p.page.click('[data-k=chat]'); await p.page.click('#q-c'); assert.ok(await p.page.isVisible('#v-coach')); await p.page.click('.tabs [data-go=today]'); await p.page.click('#b-find'); await p.page.fill('#q-t', 'zzz'); assert.match(await p.page.locator('#q-l').innerText(), /Nothing has all those words/); await p.page.fill('#q-t', 'outline'); await p.page.click('[data-k=task]'); assert.equal(await p.page.inputValue('#e-title'), 'Essay outline'); assert.deepEqual(p.errors, []);
});
test('a very long word or link never makes the page wider than the phone', async () => {
  const p = await phone(); await p.add('https://example.com/' + 'verylongaddress'.repeat(12) + ' today 9:10am'); await p.add('Longword'.repeat(20) + ' today 9:10am'); await p.wait(400000);
  for (const t of ['today', 'up', 'later', 'coach']) { await p.page.click(`.tabs [data-go=${t}]`); await fits(p, t); } await p.page.click('.tabs [data-go=up]'); await p.page.click('[data-m=time]'); await fits(p, 'timeline');
  await p.page.click('.tb'); await fits(p, 'edit'); await p.page.click('#e-send'); await fits(p, 'send'); await p.page.click('#sh-x'); await p.page.click('.tabs [data-go=today]'); await p.page.click('#b-find'); await p.page.fill('#q-t', 'longword'); await fits(p, 'search');
});
test('laptop keys: "/" and Ctrl+K open the search, but "/" can still be typed in a task', async () => {
  const p = await phone({ laptop: true, width: 1366, height: 768 }); await p.page.keyboard.press('/'); assert.equal(await p.page.locator('#sh-title').innerText(), 'Search everything'); assert.equal(await p.page.evaluate(() => document.activeElement.id), 'q-t'); await p.page.keyboard.press('Escape'); assert.ok(!(await p.page.isVisible('#sheet')));
  await p.page.focus('#capin'); await p.page.keyboard.type('Read 1/2'); assert.equal(await p.page.inputValue('#capin'), 'Read 1/2'); await p.page.keyboard.press('Control+k'); assert.ok(await p.page.isVisible('#q-t'));
});

test('the token end date: asked once, warns before it ends, and "Not now" is respected', async () => {
  const gh = new FakeGitHub(), p = await phone({ github: gh }); await p.add('One'); await p.connect(gh); await p.page.keyboard.press('Escape'); await p.wait(4000);
  const banner = () => p.page.locator('#banner').innerText(); await until(async () => { await p.wait(500); return /token end/.test(await banner()); }, 'the question'); await shot(p, 'token-ask', false); await p.page.click('#banner [data-act=token]'); await fits(p, 'token sheet'); await p.page.fill('#k-d', '2026-12-28'); await p.page.click('#k-s'); await until(async () => { await p.wait(200); return /ends in 6 days/.test(await banner()); }, 'the warning');
  await p.page.click('#banner .ghost'); await p.page.click('#k-n'); await until(async () => { await p.wait(200); return !/token/.test(await banner()); }, 'no more questions'); assert.equal(await p.page.evaluate(async () => (await (await import(new URL('js/db.js', document.baseURI).href)).kvGet('github')).token), gh.token, 'the token itself is untouched');
  assert.ok(![...gh.files.keys()].some((f) => gh.read(f).includes(gh.token)), 'the token never goes to the repository'); assert.deepEqual(p.errors, []);
});
test('Guam and Saipan are the same clock, so nothing is saved again', async () => {
  const p = await phone(); await p.page.evaluate(async () => (await import(new URL('js/store.js', document.baseURI).href)).saveSettings({ tz: 'Pacific/Saipan' })); await p.wait(1000); await new Promise((r) => setTimeout(r, 300)); const n = await p.state('(await import(new URL("js/store.js", document.baseURI).href)).eventCount()'); await p.page.reload(); await until(() => p.state('S.settings.onboarded'), 'settings'); await p.wait(2000);
  assert.equal(await p.page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone), 'Pacific/Guam'); assert.equal(await p.state('S.settings.tz'), 'Pacific/Saipan'); assert.equal(await p.state('(await import(new URL("js/store.js", document.baseURI).href)).eventCount()'), n);
});

// ---- found by a separate reviewer ----
const OCEAN = { name: 'Mine', mode: 'dark', colors: { bg: '#001122', surface: '#112233', text: '#ffffff', accent: '#ffd60a' } };
const made = (p) => p.state('Object.entries(S.settings).filter(([k, v]) => k.startsWith("theme:") && v).map(([, v]) => v.name).sort()');
test('themes made on two devices at the same time are both kept', async () => {
  const gh = new FakeGitHub(), a = await phone({ github: gh }), b = await phone({ github: gh, laptop: true, width: 1366, height: 768 }); for (const [p, name] of [[a, 'Phone'], [b, 'Laptop']]) { await openTheme(p); await p.page.click('#th-d > summary'); await p.page.fill('#th-t', JSON.stringify({ ...OCEAN, name })); await p.page.click('#th-k'); await p.page.click('#sh-x'); }
  await a.connect(gh); await b.connect(gh); for (const p of [a, b]) await until(async () => { await p.wait(1000); await p.page.evaluate(async () => (await import(new URL('js/sync.js', document.baseURI).href)).syncNow()); return (await made(p)).length === 2; }, 'both themes'); assert.deepEqual(await made(a), ['Laptop', 'Phone']); assert.deepEqual(await made(b), ['Laptop', 'Phone']);
});
test('a second theme with the same name gets a number, and "Back to settings" drops one you only tried', async () => {
  const p = await phone(); await openTheme(p); await p.page.click('#th-d > summary'); for (let i = 0; i < 2; i++) { await p.page.click('[data-t=midnight]'); await p.page.click('#th-s'); await p.page.click('#th-k'); } assert.deepEqual(await made(p), ['My theme', 'My theme 2']);
  await p.page.click('[data-t=light]'); await p.page.fill('#th-t', JSON.stringify(OCEAN)); await p.page.click('#th-p'); assert.equal(await bg(p), 'rgb(0, 17, 34)'); await p.page.click('#s-back'); assert.equal(await bg(p), 'rgb(255, 255, 255)');
});
test('a damaged theme never stops Proa from opening', async () => {
  const p = await phone(); await p.add('Essay'); await p.page.evaluate(async () => { const st = await import(new URL('js/store.js', document.baseURI).href); st.saveSettings({ 'theme:a': { name: 'x' }, 'theme:b': 'junk', themes: 5 }); localStorage.setItem('proa-theme', '{"id":"set","pick":"my-a","vars":{"--bg":"url(x)"}}'); }); await p.wait(500); await new Promise((r) => setTimeout(r, 300)); await p.page.reload(); await p.loaded(); await openTheme(p); assert.equal(await p.page.locator('#th-l .th').count(), 4); await p.page.evaluate(() => localStorage.setItem('proa-theme', 'not json')); await p.page.reload(); await p.loaded(); assert.deepEqual(p.errors, []);
});
test('a daily event is still on every later day after today\'s is over', async () => {
  const p = await phone({ time: '2026-12-22T12:30:00+10:00' }); await p.add('Class every day 11am-12pm'); await p.page.evaluate(async () => { const { S, patch } = await import(new URL('js/store.js', document.baseURI).href); patch(S.tasks[0].id, { date: '2026-12-22', kind: 'event' }, 'edited'); }); await up(p); await p.page.click('[data-d="2026-12-23"]'); assert.match(await p.page.locator('#up-body').innerText(), /Repeats on this day[\s\S]*Class/); await p.page.click('[data-m=time]'); assert.match(await p.page.locator('.tline').innerText(), /Class/);
});
test('putting a deadline in a gap adds work time and leaves the due date alone', async () => {
  const p = await phone(); await p.add('Essay due today'); await up(p, true); await p.page.click('.tgap button'); await p.page.click('.big >> text=Essay'); assert.deepEqual(await p.state('S.tasks.map((t) => [t.title, t.time ?? null, t.deadline])'), [['Essay', null, true], ['Work on: Essay', '09:05', false]]);
});
test('a daily thing without a time is listed on a later day in the timeline too', async () => { const p = await phone(); await p.add('Vitamins daily'); await up(p, true); await p.page.click('[data-d="2026-12-24"]'); const t = await p.page.locator('#up-body').innerText(); assert.match(t, /Repeats on this day[\s\S]*Vitamins/); assert.doesNotMatch(t, /No time yet/); });
test('before Apply you see everything that will be added, also notes and links, and impossible dates are refused', async () => {
  const p = await phone(); await p.page.click('#b-set'); await p.page.click('[data-o=apps]'); await p.page.click('[data-in=gmail]'); await p.page.fill('#h-t', 'Two.\n```proa\n[{"do":"add","title":"Reply to Ana","notes":"From Ana","url":"https://example.com/login"},{"do":"add","title":"Pay","date":"2027-02-30","url":"javascript:alert(1)","kind":"evil","repeat":"constructor"}]\n```'); await p.page.click('#h-p'); const log = p.page.locator('#co-log'); await p.page.waitForSelector('text=Apply 2 changes'); assert.match(await log.innerText(), /note: From Ana, link: https:\/\/example\.com\/login/); await p.page.click('text=Apply 2 changes'); await p.wait();
  assert.deepEqual(await p.state('S.tasks.map((t) => [t.title, t.kind, t.date ?? null, t.url ?? null, t.repeat ?? null])'), [['Reply to Ana', 'task', null, 'https://example.com/login', null], ['Pay', 'task', null, null, null]]);
});
test('an event brought back after its day goes to Later instead of disappearing again', async () => {
  const p = await phone(); await p.add('Meeting today 9:20am-10:20am'); await p.page.evaluate(async () => { const { S, letGo } = await import(new URL('js/store.js', document.baseURI).href); letGo(S.tasks[0].id); }); await p.page.clock.setSystemTime(new Date('2026-12-24T08:00:00+10:00')); await p.wait(25000); await p.page.click('#b-set'); await p.page.click('[data-o=history]'); await p.page.click('#a-l button'); await p.page.click('#h-back'); await p.wait(45000); await p.page.click('.tabs [data-go=later]'); assert.match(await p.page.locator('#later-body').innerText(), /Meeting/);
});
test('the keyboard stays inside the Send sheet, and "That\'s fine" hides a clash for good', async () => {
  const p = await phone({ laptop: true, width: 1366, height: 768 }); await p.add('Documents today 11am 60m'); await p.add('Meeting today 11am-12pm'); await p.page.click('.rmain[data-act=open]'); await p.page.click('#e-send'); for (let i = 0; i < 30; i++) { await p.page.keyboard.press('Tab'); assert.ok(await p.page.evaluate(() => document.querySelector('#sheet').contains(document.activeElement)), 'tab ' + i); } await p.page.keyboard.press('Escape');
  await p.page.click('#t-lists [data-act=clash-ok]'); assert.equal(await p.page.locator('#t-lists .banner').count(), 0); await until(() => p.page.evaluate(async () => (await (await import(new URL('js/db.js', document.baseURI).href)).kvGet('clashOk'))?.length), 'the choice to be saved'); await p.page.reload(); await p.loaded(2); await p.wait(); assert.equal(await p.page.locator('#t-lists .banner').count(), 0);
});
