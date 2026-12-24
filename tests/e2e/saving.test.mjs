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
  await until(async () => { await p.wait(5000); return (await status(p)).state === 'ok' && (await status(p)).waiting === 0; }, 'settled', 40);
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
