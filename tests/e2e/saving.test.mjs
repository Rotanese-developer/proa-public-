// Saving to GitHub when things go wrong: weak signal, lost answers, GitHub errors, a new repository.
import test from 'node:test';
import assert from 'node:assert/strict';
import { phone, until, closeAll } from '../helpers/browser.mjs';
import { FakeGitHub } from '../helpers/fake-github.mjs';

test.afterEach(closeAll);
const status = (p) => p.page.evaluate(async () => ({ ...(await import(new URL('js/sync.js', document.baseURI).href)).status }));
const has = (gh, t) => [...gh.files.keys()].some((f) => f.startsWith('events/') && gh.read(f).includes(t));
const ready = async () => { const gh = new FakeGitHub(), p = await phone({ github: gh }); await p.add('First'); await p.connect(gh); await p.page.keyboard.press('Escape'); await until(() => gh.head && has(gh, 'First'), 'first save'); return { gh, p }; };

test('connecting to a different repository uploads the whole history, not just new changes', async () => {
  const { gh, p } = await ready(), other = new FakeGitHub();
  await p.context.unroute('https://api.github.com/**'); await other.attach(p.context);
  await p.page.click('#b-set'); await p.page.click('[data-o=github]'); await p.page.click('#g-off'); await p.wait(300); await p.page.click('#sh-x');
  await p.page.clock.runFor('26:00:00'); // the next day, so the older task sits in another file
  await p.connect(other); await p.page.keyboard.press('Escape'); await p.add('Second');
  await until(async () => { await p.wait(1500); return other.head && has(other, 'Second'); }, 'saved to the new one');
  assert.ok(has(other, 'First'), 'the older task must be in the new repository too');
  assert.ok(gh.head);
});
test('GitHub has a bad moment: Proa tries again by itself', async () => {
  const { gh, p } = await ready();
  gh.failNext = 2; await p.add('After an error');
  await until(async () => { await p.wait(5000); return has(gh, 'After an error'); }, 'the automatic retry', 40);
});
test('signal shows bars but nothing gets through: Proa tries again without being reopened', async () => {
  const { gh, p } = await ready(); let block = 3;
  await p.context.route('https://api.github.com/**', (r) => (block-- > 0 ? r.abort('connectionreset') : r.fallback()));
  await p.add('Weak signal');
  await until(async () => { await p.wait(5000); return has(gh, 'Weak signal'); }, 'the automatic retry', 40);
});
test('an answer that never comes does not block saving forever', async () => {
  const { gh, p } = await ready(); let hang = true;
  await p.context.route('https://api.github.com/**', (r) => { if (hang) { hang = false; return; } return r.fallback(); }); // the first request is never answered
  await p.add('Stuck request');
  await until(async () => { await p.wait(10000); return has(gh, 'Stuck request'); }, 'giving up on the dead request', 40);
});
test('saved on GitHub, but the answer got lost: no copy is made and nothing is missing', async () => {
  const { gh, p } = await ready(); let lose = true;
  await p.context.route('https://api.github.com/**/git/refs/heads/main', async (r) => { if (r.request().method() === 'PATCH' && lose) { lose = false; gh.handle('PATCH', new URL(r.request().url()).pathname, r.request().headers(), r.request().postData()); return r.abort('connectionreset'); } return r.fallback(); });
  await p.add('Lost answer');
  // Look for the change itself first: right after typing, the status still shows the save before it.
  await until(async () => { await p.wait(5000); return has(gh, 'Lost answer') && (await status(p)).state === 'ok' && (await status(p)).waiting === 0; }, 'settled', 40);
  const lines = [...gh.files.keys()].filter((f) => f.startsWith('events/')).flatMap((f) => gh.read(f).trim().split('\n')).map((l) => JSON.parse(l).id);
  assert.equal(new Set(lines).size, lines.length, 'no line twice'); assert.ok(has(gh, 'Lost answer'));
});
test('too many requests is treated as "wait", not as a broken setup', async () => {
  const { gh, p } = await ready(); let n = 1;
  await p.context.route('https://api.github.com/**', (r) => (n-- > 0 ? r.fulfill({ status: 429, headers: { 'access-control-allow-origin': '*' }, body: '{"message":"slow down"}' }) : r.fallback()));
  await p.add('Slow down'); await until(async () => { await p.wait(4200); return (await status(p)).state !== 'busy'; }, 'an answer');
  assert.notEqual((await status(p)).state, 'error');
  await until(async () => { await p.wait(5000); return has(gh, 'Slow down'); }, 'later save', 40);
});
test('chaos: 25 changes while a third of all requests fail. Everything arrives, once', async () => {
  const { gh, p } = await ready(); let seed = 7, chaos = true; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  await p.context.route('https://api.github.com/**', (r) => { const x = rnd(); if (!chaos || r.request().method() === 'OPTIONS' || x > 0.33) return r.fallback(); return x > 0.16 ? r.abort('connectionreset') : r.fulfill({ status: 502, headers: { 'access-control-allow-origin': '*' }, body: '{}' }); });
  for (let i = 0; i < 25; i++) { await p.add('Chaos ' + i); if (i % 4 === 0) await p.wait(4500); }
  chaos = false;
  await until(async () => { await p.wait(8000); return (await status(p)).waiting === 0 && (await status(p)).state === 'ok'; }, 'everything saved', 60);
  for (let i = 0; i < 25; i++) assert.ok(has(gh, `"Chaos ${i}"`), 'Chaos ' + i);
  assert.equal(JSON.parse(gh.read('state/open-tasks.json')).tasks.length, 26);
});
test('the iPhone drops the storage connection: the change is still kept and still reaches GitHub', async () => {
  const { gh, p } = await ready();
  await p.page.evaluate(() => { // like iOS after a pause: the open connection is dead for good, a new one works
    const real = IDBDatabase.prototype.transaction; let dead = null;
    IDBDatabase.prototype.transaction = function (...a) { dead ??= this; if (this === dead) throw new DOMException('Connection to Indexed Database server lost. Refresh the page to try again', 'UnknownError'); return real.apply(this, a); };
  });
  await p.add('After a pause');
  await until(async () => { await p.wait(5000); return has(gh, 'After a pause'); }, 'the save after reconnecting', 20);
  await p.page.reload(); await p.loaded(2); await p.wait(500);
  assert.match(await p.page.locator('body').innerText(), /After a pause/, 'still there after reopening');
});
test('storage refuses for a while: the change is kept and written later, not dropped', async () => {
  const { gh, p } = await ready();
  await p.page.evaluate(() => { const real = IDBDatabase.prototype.transaction; window.full = true; IDBDatabase.prototype.transaction = function (s, m, o) { if (window.full && m === 'readwrite') throw new DOMException('full', 'QuotaExceededError'); return real.call(this, s, m, o); }; });
  await p.add('No room'); await p.wait(3000);
  await p.page.evaluate(() => { window.full = false; }); await p.add('Room again');
  await until(async () => { await p.wait(5000); return has(gh, 'Room again') && has(gh, 'No room'); }, 'both changes', 20);
});

// ---- the "Check saving" button ----
const check = async (p) => {
  await p.page.click('#b-set'); await p.page.click('[data-o=github]'); await p.page.click('#g-check');
  await until(async () => { await p.wait(300); return p.page.locator('#g-res.done').count(); }, 'the result of the check', 80);
  return p.page.locator('#g-res').innerText();
};
test('Check saving: proves a real save by reading it back and counting the whole history', async () => {
  const { gh, p } = await ready(); await p.add('Håfa adai 🌺 “quotes”'); await p.wait(300);
  const text = await check(p);
  assert.match(text, /Saving works/); assert.match(text, /came back exactly the same/); assert.match(text, /All \d+ entries/); assert.doesNotMatch(text, /✗/);
  assert.ok(gh.read('state/save-check.json')); assert.ok(has(gh, 'Håfa adai 🌺'));
  assert.equal(JSON.parse(gh.read('state/open-tasks.json')).tasks.length, 2, 'the check adds no task');
});
test('Check saving: an expired token and a read-only token are named as the cause', async () => {
  const { gh, p } = await ready(); gh.token = 'renewed';
  assert.match(await check(p), /✗[\s\S]*token[\s\S]*expired/i); await p.page.click('#sh-x');
  gh.token = 'good'; const real = gh.handle.bind(gh); gh.handle = (m, ...a) => (m === 'GET' ? real(m, ...a) : { status: 403, body: { message: 'Resource not accessible by personal access token' } });
  const text = await check(p); assert.match(text, /✗[\s\S]*Read and write/); assert.doesNotMatch(text, /Saving works/);
});
test('Check saving: notices history that is missing on GitHub, and puts it back', async () => {
  const { gh, p } = await ready(); const f = [...gh.files.keys()].find((x) => x.startsWith('events/'));
  gh.write({ [f]: gh.read(f).trim().split('\n').slice(0, 1).join('\n') + '\n' }); // someone cut the file short on GitHub
  const text = await check(p);
  assert.match(text, /1 of \d+ entries were missing[\s\S]*sent them again/); assert.ok(has(gh, 'First'), 'the missing line is back');
  await p.page.click('#sh-x'); assert.match(await check(p), /Saving works/);
});
test('Check saving with no internet: says so, and does not call it broken', async () => {
  const { p } = await ready(); await p.context.setOffline(true);
  assert.match(await check(p), /internet[\s\S]*safe on this phone/i);
});
