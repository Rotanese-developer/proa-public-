// The coach on your Claude plan: Proa copies the question, you paste it into Claude and bring the answer back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { phone, until, closeAll } from '../helpers/browser.mjs';

test.afterEach(closeAll);
const start = async (opt) => {
  const p = await phone(opt);
  await p.context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await p.context.route('https://claude.ai/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>Claude</title>' }));
  return p;
};
const clip = (p) => p.page.evaluate(() => navigator.clipboard.readText());
const setClip = (p, t) => p.page.evaluate((x) => navigator.clipboard.writeText(x), t);
const log = (p) => p.page.locator('#co-log').innerText();
const type = async (p, q) => { await p.page.click('.tabs [data-go=coach]'); await p.page.fill('#coin', q); await p.page.click('#cof .btn'); await p.page.waitForSelector('#h-go'); };
/** Taps the button that copies and opens Claude, and returns the address that opened. */
const openClaude = async (p) => { const [tab] = await Promise.all([p.context.waitForEvent('page'), p.page.click('#h-go')]); const u = tab.url(); await tab.waitForLoadState(); const url = tab.url() || u; await tab.close(); await p.page.bringToFront(); return url; };

test('typing a question opens the hand-over, copies the real tasks and opens Claude, with no key anywhere', async () => {
  const p = await start(); await p.add('Essay due fri 5pm 90m'); await p.wait();
  await type(p, 'How do I plan my essay?');
  const url = await openClaude(p); assert.equal(url, 'https://claude.ai/new');
  const text = await clip(p);
  assert.match(text, /How do I plan my essay\?/); assert.match(text, /"title": "Essay"/); assert.match(text, /```proa/); assert.match(text, /bad-day version/);
  assert.ok(text.length < 30000, 'short enough to paste: ' + text.length);
  assert.deepEqual(p.errors, []);
});

test('the answer comes back: shown, kept in the history, and nothing changes until Apply', async () => {
  const p = await start(); await p.add('Essay today'); const id = await p.state('S.tasks[0].id');
  await type(p, 'When should I start?'); await openClaude(p);
  await setClip(p, 'Start at two, title first.\n\n```proa\n[{"do":"update","id":"' + id + '","time":"14:00","first_step":"Write the title"},{"do":"delete","id":"' + id + '"}]\n```');
  await p.page.click('#h-p'); await p.page.waitForSelector('text=Apply this change');
  assert.match(await log(p), /Start at two, title first/); assert.doesNotMatch(await log(p), /```|"do"/);
  assert.equal(await p.state('S.tasks[0].time ?? null'), null, 'nothing changed yet');
  await p.page.click('text=Apply this change'); await p.wait();
  assert.deepEqual(await p.state('[S.tasks[0].time, S.tasks[0].firstStep, S.tasks.length]'), ['14:00', 'Write the title', 1]);
  assert.deepEqual(await p.state('S.chat.slice(-2).map((c) => c.r)'), ['u', 'a']);
});

test('the change block is understood however it was copied', async () => {
  const p = await start(); await p.add('Essay today'); const id = await p.state('S.tasks[0].id'), block = `[{"do":"steps","id":"${id}","steps":["Open the doc","Write one line"]}]`;
  const read = (t) => p.page.evaluate(async (x) => { const r = (await import(new URL('js/coach.js', document.baseURI).href)).readReply(x); return [r.words, r.changes.length]; }, t);
  for (const t of ['Do this.\n```proa\n' + block + '\n```', 'Do this.\n```json\n' + block + '\n```', 'Do this.\n```\n' + block + '\n```', 'Do this.\n\nproa\n' + block, 'Do this.\n' + block, 'Do this.\n' + block.replaceAll('"', '”')]) assert.deepEqual(await read(t), ['Do this.', 1], t);
  assert.deepEqual(await read('Just [words] here, no block.'), ['Just [words] here, no block.', 0]);
  assert.deepEqual(await read('```js\nlet a = [1];\n```'), ['```js\nlet a = [1];\n```', 0], 'other code is left alone');
});

test('mistakes are caught: pasting the question back, an empty clipboard, and a refused clipboard', async () => {
  const p = await start(); await p.add('Essay today'); await type(p, 'Help'); await openClaude(p);
  const says = (re) => until(async () => re.test(await p.page.locator('#h-s2').innerText()), 'the message ' + re);
  await p.page.click('#h-p'); await says(/still your question/i);
  await setClip(p, '   '); await p.page.click('#h-p'); await says(/nothing/i);
  await p.page.evaluate(() => { navigator.clipboard.readText = () => Promise.reject(new Error('no')); });
  await p.page.click('#h-p'); await says(/box/i);
  await p.page.fill('#h-t', '<img src=x onerror=alert(1)> Begin now.'); await p.page.click('#h-p');
  await until(async () => /Begin now/.test(await log(p)), 'the typed-in answer'); assert.equal(await p.page.locator('#co-log img').count(), 0, 'shown as plain text');
  assert.deepEqual(p.errors, []);
});

test('Proa closed while you were in Claude: the question waits, and the answer still fits', async () => {
  const p = await start(); await p.add('Essay today'); await type(p, 'What is my first step?'); await openClaude(p);
  await p.page.reload(); await p.loaded(); await p.wait(500); await p.page.click('.tabs [data-go=coach]');
  assert.match(await p.page.locator('#co-wait').innerText(), /What is my first step\?/);
  await setClip(p, 'Open the document.'); await p.page.click('#co-wait button'); await p.page.click('#h-p');
  await until(async () => /Open the document/.test(await log(p)), 'the answer'); assert.ok(!(await p.page.locator('#co-wait').isVisible()));
});

test('the quick buttons still answer without Claude or internet, and offer Claude as the next step', async () => {
  const p = await start(); await p.add('Essay today'); await p.context.setOffline(true); await p.page.click('.tabs [data-go=coach]');
  await p.page.click('[data-chip=now]'); await p.wait(); assert.match(await log(p), /Do “Essay” now/);
  await p.page.click('#co-log >> text=Ask Claude'); assert.match(await p.page.locator('#sheet').innerText(), /no internet/i);
});

test('Settings: the Claude plan comes first, and an old key keeps working', async () => {
  const p = await start(); await p.page.click('#b-set'); assert.match(await p.page.locator('[data-o=ai]').innerText(), /Claude plan/);
  await p.page.click('[data-o=ai]'); assert.match(await p.page.locator('#sheet').innerText(), /no key/i); assert.ok(!(await p.page.locator('#i-k').isVisible()), 'the key form is folded away');
});

test('Apple Reminders through Claude: the right list, exact times, and Proa remembers it was done', async () => {
  const p = await start(); await p.add('Pay bill due tomorrow 4pm'); await p.page.click('#b-set'); await p.page.click('[data-o=reminders]'); await p.page.click('#r-claude'); await p.page.waitForSelector('#h-go'); await openClaude(p);
  const text = await clip(p);
  assert.match(text, /list named "Proa"/); assert.match(text, /any other list/); assert.match(text, /^Due tomorrow at 4 PM: Pay bill \| 2026-12-22 18:00 \| /m);
  await p.page.click('#h-d');
  const behind = () => p.page.evaluate(async () => (await import(new URL('js/send.js', document.baseURI).href)).remindersBehind());
  await until(async () => (await behind()) === 0, 'Proa to remember'); await p.add('Call bank tomorrow 10am'); assert.ok((await behind()) > 0, 'Proa notices new alerts');
});

test('on a Windows laptop: works by keyboard, fits at 100%, 125% and 150%, and says what needs the iPhone', async () => {
  for (const [width, height] of [[1366, 768], [1093, 614], [911, 512]]) {
    const p = await start({ width, height, laptop: true }); await p.add('Essay today');
    await p.page.click('.tabs [data-go=coach]'); await p.page.focus('#coin'); await p.page.keyboard.type('Help me'); await p.page.keyboard.press('Enter'); await p.page.waitForSelector('#h-go');
    assert.match(await p.page.locator('#sheet').innerText(), /Ctrl \+ V/);
    assert.equal(await p.page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, width + ' wide');
    await p.page.keyboard.press('Escape'); assert.ok(!(await p.page.locator('#sheet').isVisible()), 'Esc closes it');
    await p.page.click('.tabs [data-go=today]'); await p.page.click('#b-set'); await p.page.click('[data-o=reminders]'); assert.match(await p.page.locator('#sheet').innerText(), /on your iPhone/); assert.equal(await p.page.locator('#r-claude').count(), 0);
    assert.deepEqual(p.errors, []); await closeAll();
  }
});

test('a due date is never overwritten by a plan: working earlier becomes its own task', async () => {
  const p = await start({ time: '2026-12-30T17:20:00+10:00' }); await p.add('Send form due mon 4pm 45m'); await p.add('Gym tomorrow 6am'); const [form, gym] = await p.state("['Send form', 'Gym'].map((x) => S.tasks.find((t) => t.title === x).id)");
  const run = (list, go) => p.page.evaluate(async ([t, go]) => { const c = await import(new URL('js/coach.js', document.baseURI).href), r = c.readReply(t); if (go) c.apply(r.changes); return r.changes.map(c.describe); }, ['x\n```proa\n' + JSON.stringify(list) + '\n```', go]);
  const early = [{ do: 'update', id: form, date: '2026-12-31', time: '09:00', minutes: 70, first_step: 'Open the form' }];
  assert.match((await run(early, true))[0], /^Add “Work on: Send form” \(Tomorrow, 9 AM/);
  const due = () => p.state(`(() => { const t = S.tasks.find((x) => x.id === '${form}'); return [t.date, t.time, t.deadline]; })()`);
  assert.deepEqual(await due(), ['2027-01-04', '16:00', true], 'still due Monday at 4');
  await run([{ do: 'update', id: form, date: '2027-01-02', time: '10:00' }], true);
  assert.deepEqual(await p.state("S.tasks.filter((t) => t.title.startsWith('Work on')).map((t) => [t.date, t.time, t.est])"), [['2027-01-02', '10:00', 70]], 'a new plan moves the same work task');
  assert.deepEqual(await due(), ['2027-01-04', '16:00', true]);
  assert.match((await run([{ do: 'update', id: form, time: '11:00' }]))[0], /Work on/, 'earlier the same day counts too');
  assert.match((await run([{ do: 'update', id: form, date: '2027-01-06' }]))[0], /due Wed, Jan 6/, 'a later date is shown as a new due date');
  assert.match((await run([{ do: 'update', id: gym, date: '2027-01-01' }]))[0], /^“Gym” → Fri/, 'ordinary tasks still move');
});

const answer = async (p, text) => { await setClip(p, text); await p.page.click('#h-p'); };
const block = (list) => '```proa\n' + JSON.stringify(list) + '\n```';
test('the Apply button survives switching tabs and closing Proa, and goes away once used', async () => {
  const p = await start(); await p.add('Essay today'); const id = await p.state('S.tasks[0].id');
  await type(p, 'When?'); await answer(p, 'At two.\n' + block([{ do: 'update', id, time: '14:00' }])); await p.page.waitForSelector('text=Apply this change');
  await p.page.click('.tabs [data-go=today]'); await p.page.click('.tabs [data-go=coach]'); await p.page.waitForSelector('text=Apply this change'); assert.match(await log(p), /“Essay” → 2 PM/);
  await p.page.reload(); await p.loaded(); await p.wait(500); await p.page.click('.tabs [data-go=coach]'); await p.page.click('text=Apply this change'); await p.wait(); assert.equal(await p.state('S.tasks[0].time'), '14:00');
  await p.page.click('.tabs [data-go=today]'); await p.page.click('.tabs [data-go=coach]'); assert.equal(await p.page.locator('text=Apply this change').count(), 0);
});
test('suggestions Proa cannot use are never dropped in silence', async () => {
  const p = await start(); await p.add('Essay today'); const id = await p.state('S.tasks[0].id');
  await type(p, 'One'); await answer(p, 'Move it.\n```proa\n[{"do":"update","id":"x",\n```'); await until(async () => /could not read/.test(await log(p)), 'a note about the broken block');
  await type(p, 'Two'); await answer(p, 'Move both.\n' + block([{ do: 'update', id, time: '14:00' }, { do: 'update', id: 'gone1', time: '09:00' }])); await until(async () => /1 suggestion was left out/.test(await log(p)), 'a note about the unknown task'); await p.page.waitForSelector('text=Apply this change');
  await type(p, 'Three'); await answer(p, 'Odd time.\n' + block([{ do: 'update', id, time: '99:00' }])); await until(async () => /Odd time/.test(await log(p)), 'the answer'); assert.equal(await p.page.locator('#co-log .msg').last().locator('text=Apply').count(), 0, 'no button for a change that changes nothing');
});
test('a task finished meanwhile: Apply says so instead of claiming it worked', async () => {
  const p = await start(); await p.add('Essay today'); const id = await p.state('S.tasks[0].id'); await type(p, 'When?'); await answer(p, 'Two.\n' + block([{ do: 'update', id, time: '14:00' }])); await p.page.waitForSelector('text=Apply this change');
  await p.page.evaluate(async (x) => (await import(new URL('js/actions.js', document.baseURI).href)).complete(x), id); await p.wait(); await p.page.click('text=Apply this change'); await p.wait(100); assert.match(await p.page.locator('#toast').innerText(), /nothing (was )?changed/i);
});
test('text that is clearly not the answer is refused: a link, or the answer from before', async () => {
  const p = await start(); await p.add('Essay today'); const says = (re) => until(async () => re.test(await p.page.locator('#h-s2').innerText()), 'the message ' + re);
  await type(p, 'One'); await answer(p, 'https://example.com/page'); await says(/doesn’t look like/); await answer(p, 'Begin with the title.\n' + block([{ do: 'add', title: 'Write title' }])); await until(async () => /Begin with the title/.test(await log(p)), 'the answer');
  await type(p, 'Two'); await answer(p, 'Begin with the title.\n' + block([{ do: 'add', title: 'Write title' }])); await says(/before/); await answer(p, 'word '.repeat(12000)); await says(/too long/);
});
test('coming back for the answer opens at the paste step', async () => {
  const p = await start({ height: 660 }); await p.add('Essay today'); await type(p, 'When?'); await p.page.click('#sh-x'); await p.page.click('#co-wait .btn'); await p.wait(300);
  const box = await p.page.locator('#h-p').boundingBox(); assert.ok(box.y > 0 && box.y + box.height <= 660, 'visible without scrolling: ' + JSON.stringify(box));
});
test('after a long answer the Apply button is in view, not behind the bottom bar', async () => {
  for (const opt of [{ width: 390, height: 844 }, { width: 390, height: 660 }, { width: 1366, height: 768, laptop: true }]) {
    const p = await start(opt); await p.add('Essay today'); const id = await p.state('S.tasks[0].id'); await type(p, 'When?'); await answer(p, 'A line of advice.\n'.repeat(40) + block([{ do: 'update', id, time: '14:00' }])); await p.page.waitForSelector('text=Apply this change'); await p.wait(200);
    const [btn, dock] = [await p.page.locator('text=Apply this change').boundingBox(), await p.page.locator('#dock').boundingBox()]; assert.ok(btn.y + btn.height <= dock.y, `${opt.width}x${opt.height}: button ends at ${btn.y + btn.height}, bar starts at ${dock.y}`); await closeAll();
  }
});
