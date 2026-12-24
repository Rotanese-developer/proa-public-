import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { encrypt, vapid, message } from '../../assistant/webpush.mjs';
import { run } from '../../assistant/run.mjs';
import { makeEvent, eventPath, toLines } from '../../app/js/core/log.js';

const b64 = (b) => Buffer.from(b).toString('base64url');
/** What the phone does: unlock a message with its own private key. */
function decrypt(body, ecdh, auth) {
  const salt = body.subarray(0, 16), len = body[20], pub = body.subarray(21, 21 + len), data = body.subarray(21 + len);
  const h = (s, sa, i, n) => Buffer.from(crypto.hkdfSync('sha256', s, sa, i, n));
  const ikm = h(ecdh.computeSecret(pub), auth, Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), pub]), 32);
  const d = crypto.createDecipheriv('aes-128-gcm', h(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16), h(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  d.setAuthTag(data.subarray(-16));
  const out = Buffer.concat([d.update(data.subarray(0, -16)), d.final()]);
  assert.equal(out.at(-1), 2);
  return out.subarray(0, -1).toString();
}

test('matches the worked example in RFC 8291', () => {
  const body = encrypt('When I grow up, I want to be a watermelon',
    { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
    { privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', salt: 'DGv6ra1nlYgDCS1FRnbzlw' });
  assert.equal(b64(body), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

function phoneAndKeys() {
  const phone = crypto.createECDH('prime256v1'); phone.generateKeys();
  const auth = crypto.randomBytes(16);
  const kp = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = kp.privateKey.export({ format: 'jwk' });
  const publicKey = b64(Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]));
  return { phone, auth, kp, jwk, publicKey, sub: { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: b64(phone.getPublicKey()), auth: b64(auth) } } };
}
test('the sender signature is valid', () => {
  const k = phoneAndKeys();
  const h = vapid(k.sub.endpoint, k.jwk, k.publicKey, 'https://github.com/x/y');
  const [, a, b, sig] = h.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=/);
  assert.ok(crypto.verify('sha256', Buffer.from(a + '.' + b), { key: k.kp.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
  assert.equal(JSON.parse(Buffer.from(b, 'base64url')).aud, 'https://web.push.apple.com');
});
test('the message follows WebKit\'s declarative format', () => {
  const m = JSON.parse(message({ title: 'Hi', body: 'x', url: '#/t/1' }, 'https://a.github.io/proa/', 2));
  assert.equal(m.web_push, 8030);
  assert.deepEqual(m.notification, { title: 'Hi', body: 'x', lang: 'en-US', dir: 'ltr', silent: false, navigate: 'https://a.github.io/proa/#/t/1', app_badge: '2' });
});

function folder(tasks, { settings = {}, k, test: t } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'proa-'));
  const events = [makeEvent({ k: 'settings', t: 'settings', a: 'changed', set: { tz: 'Pacific/Guam', appUrl: 'https://a.github.io/proa/', ...settings } }, 'p'),
    ...tasks.map((x, i) => makeEvent({ k: 'task', t: 't' + i, a: 'created', set: { title: 'T' + i, kind: 'task', created: 1, ...x } }, 'p'))];
  const put = (p, c) => { fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), c); };
  put(eventPath(events[0]), toLines(events) + 'damaged line\n');
  if (k) { put('push/vapid.json', JSON.stringify({ jwk: k.jwk, publicKey: k.publicKey })); put('push/sub-p.json', JSON.stringify({ sub: k.sub })); }
  if (t) put('push/test.json', JSON.stringify({ at: t }));
  return dir;
}
const guam = (d, h, m = 0) => new Date(Date.UTC(2026, 11, d, h - 10, m));

test('a full run: the phone gets the right alert once, in local time', async () => {
  const k = phoneAndKeys(), got = [];
  const fetchImpl = async (url, o) => { got.push([url, JSON.parse(decrypt(o.body, k.phone, k.auth)), o.headers]); return new Response(null, { status: 201 }); };
  const dir = folder([{ title: 'Essay', date: '2026-12-23', time: '14:00', deadline: true, firstStep: 'Open the doc' }], { k });
  const opts = { fetchImpl, log() {} };
  await run(dir, { now: guam(23, 11, 58), ...opts });
  assert.equal(got.length, 1); assert.equal(got[0][1].notification.title, 'Due at 2 PM: Essay'); assert.equal(got[0][1].notification.body, 'Start with: Open the doc');
  assert.equal(got[0][2].urgency, 'high');
  await run(dir, { now: guam(23, 12, 7), ...opts });
  assert.equal(got.length, 1, 'not sent twice');
  await run(dir, { now: guam(23, 22, 0), ...opts });
  assert.equal(got.length, 1, 'quiet at night');
  assert.ok(JSON.parse(fs.readFileSync(path.join(dir, 'push/health.json'))).ran);
});
test('a failed send is tried again; a switched-off phone is remembered', async () => {
  const k = phoneAndKeys(); let status = 500, calls = 0;
  const opts = { fetchImpl: async () => { calls++; return new Response('x', { status }); }, log() {} };
  const dir = folder([{ date: '2026-12-23', time: '14:00' }], { k });
  let r = await run(dir, { now: guam(23, 13, 47), ...opts }); assert.equal(r.delivered, 0); assert.match(r.problem, /500/);
  status = 410; r = await run(dir, { now: guam(23, 14, 7), ...opts }); assert.match(r.problem, /turn them on again/);
  const before = calls; await run(dir, { now: guam(23, 14, 27), ...opts }); assert.equal(calls, before, 'stops trying a dead address');
});
test('the test button works, and the weekly report is ready before the Sunday check-up', async () => {
  const k = phoneAndKeys(), got = [];
  const opts = { fetchImpl: async (u, o) => { got.push(JSON.parse(decrypt(o.body, k.phone, k.auth)).notification.title); return new Response(null, { status: 201 }); }, log() {} };
  const now = guam(20, 11, 7);
  const dir = folder([{ title: 'Essay' }], { k, test: +now - 5000 });
  await run(dir, { now, ...opts });
  assert.ok(got.includes('Proa can reach you'));
  assert.match(fs.readFileSync(path.join(dir, 'reports/2026-12-20.md'), 'utf8'), /# Week ending 2026-12-20/);
});
test('no alerts set up yet: it says so and does not crash', async () => {
  const r = await run(folder([{ date: '2026-12-23', time: '14:00' }]), { now: guam(23, 13, 50), log() {} });
  assert.match(r.problem, /not switched on/);
});
