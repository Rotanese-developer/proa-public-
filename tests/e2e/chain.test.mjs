import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { phone, until, closeAll } from '../helpers/browser.mjs';
import { FakeGitHub } from '../helpers/fake-github.mjs';
import { run } from '../../assistant/run.mjs';

test.afterEach(closeAll);

test('the whole chain: what you type on the phone becomes the right alert from the assistant', async () => {
  const gh = new FakeGitHub(), p = await phone({ github: gh });
  await p.add('Essay due today 3pm 45m'); await p.add('Slippery today');
  await p.page.evaluate(async () => { const s = await import(new URL('js/store.js', document.baseURI).href); s.patch(s.S.tasks[1].id, { moved: 2 }, 'postponed'); });
  await p.connect(gh);
  // The phone makes its own alert keys; check they work with the sender.
  await p.page.evaluate(async () => { const { makeKeys } = await import(new URL('js/push.js', document.baseURI).href), { queueFile, syncNow } = await import(new URL('js/sync.js', document.baseURI).href); queueFile('push/vapid.json', JSON.stringify(await makeKeys())); queueFile('push/sub-x.json', JSON.stringify({ sub: { endpoint: 'https://web.push.apple.com/x', keys: { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' } } })); await syncNow(); });
  await until(async () => { await p.wait(500); return gh.read('push/vapid.json') && gh.read('push/sub-x.json'); }, 'keys saved');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chain-'));
  for (const f of gh.files.keys()) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), gh.read(f)); }
  let posts = 0;
  const r = await run(dir, { now: new Date('2026-12-22T12:50:00+10:00'), fetchImpl: async () => { posts++; return new Response(null, { status: 201 }); }, log() {} });
  assert.deepEqual(r.out.map((a) => a.title).sort(), ['Due at 3 PM: Essay', "What's in the way of “Slippery”?"]);
  assert.equal(posts, 2); assert.equal(r.problem, '');
  // Tapping that alert opens the question itself.
  const url = r.out.find((a) => /Slippery/.test(a.title)).url;
  await p.page.waitForTimeout(300); await p.page.goto('about:blank'); await p.page.goto(p.url + url); await until(async () => (await p.page.locator('#sh-title').innerText()) === "What's in the way?", 'the question');
  assert.deepEqual(p.errors, []);
});

test('AI coach: streams an answer, shows its suggestions, and changes nothing without a tap', async () => {
  const p = await phone(); let sent;
  await p.context.route('https://openrouter.ai/**', async (route) => {
    const r = route.request(), h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h });
    sent = JSON.parse(r.postData());
    const id = JSON.parse(sent.messages.at(-1).content.match(/App data right now:\n([\s\S]*)\n\nUser message/)[1]).tasks[0].id;
    const say = ['Start with the title.\n', '```proa\n[{"do":"update","id":"' + id + '","time":"14:00","first_step":"Write the title"},', '{"do":"update","id":"nope","time":"09:00"},{"do":"delete","id":"' + id + '"}]\n```'];
    return route.fulfill({ status: 200, headers: { ...h, 'content-type': 'text/event-stream' }, body: say.map((c) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`).join('') + 'data: [DONE]\n\n' });
  });
  await p.add('Essay today');
  await p.page.click('#b-set'); await p.page.click('[data-o=ai]'); await p.page.click('text=Answers right inside Proa instead'); await p.page.fill('#i-k', 'sk-or-secret');
  await p.page.evaluate(() => { document.querySelector('#i-m').innerHTML = '<option value="x/y:free">x</option>'; }); await p.page.click('#i-s'); await p.wait(200); await p.page.click('#sh-x');
  await p.page.click('.tabs [data-go=coach]'); await p.page.fill('#coin', 'How do I start my essay?'); await p.page.click('#cof .btn');
  await until(async () => /Start with the title/.test(await p.page.locator('#co-log').innerText()), 'an answer');
  await p.page.waitForSelector('text=Apply this change');
  assert.equal(await p.state('S.tasks[0].time ?? null'), null);
  assert.ok(!JSON.stringify(sent.messages).includes('sk-or-secret'));
  assert.match(JSON.stringify(sent), /smart-schedule skill[\s\S]*bad-day version/, 'the coach plans by the same rules as the skill');
  await p.page.click('text=Apply this change'); await p.wait();
  assert.deepEqual(await p.state('[S.tasks[0].time, S.tasks[0].firstStep, S.tasks[0].gone ?? null]'), ['14:00', 'Write the title', null]);
  const backup = await p.page.evaluate(async () => (await import(new URL('js/store.js', document.baseURI).href)).exportAll());
  assert.ok(backup.includes('How do I start my essay') && !backup.includes('sk-or-secret'), 'chats are kept, keys are not');
  await p.context.setOffline(true); await p.page.fill('#coin', 'What should I do right now?'); await p.page.click('#cof .btn'); await p.wait();
  assert.match(await p.page.locator('#co-log').innerText(), /Do “Essay” now/);
  assert.deepEqual(p.errors, []);
});

test('the reminder list for Apple Reminders is clean and matches the Shortcut format', async () => {
  const p = await phone();
  await p.add('Pay | bill due tomorrow 4pm'); await p.add('Trash every day 6pm #chore'); await p.add('No time today');
  const lines = (await p.page.evaluate(async () => (await import(new URL('js/send.js', document.baseURI).href)).reminderText())).split('\n');
  assert.ok(lines.length > 10 && lines.length <= 40);
  for (const l of lines) assert.match(l, /^[^|]+ \| \d{4}-\d\d-\d\d \d\d:\d\d \| [^|]*$/);
  assert.ok(lines.some((l) => l.startsWith('Due tomorrow at 4 PM: Pay bill | 2026-12-22 18:00')));
  const url = await p.page.evaluate(async (t) => (await import(new URL('js/send.js', document.baseURI).href)).shortcutUrl('Proa Reminders', t), lines.join('\n'));
  assert.ok(url.startsWith('shortcuts://run-shortcut?name=Proa%20Reminders&input=text&text=')); assert.ok(url.length < 8000, 'short enough: ' + url.length);
});
