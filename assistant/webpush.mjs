// Sends one alert to your iPhone through Apple's push service.
//
// The message is locked on this side so that only your phone can read it, not Apple
// and not anyone in between. The steps follow the public standards: RFC 8291 (locking
// the message) and RFC 8292 (proving who is sending). The test suite checks this file
// against the worked example printed in RFC 8291.

import crypto from 'node:crypto';

const b64 = (b) => Buffer.from(b).toString('base64url');
const un = (s) => Buffer.from(s, 'base64url');
const hkdf = (secret, salt, info, len) => Buffer.from(crypto.hkdfSync('sha256', secret, salt, info, len));

/** Lock `text` for one phone. `fixed` is only used by the tests. */
export function encrypt(text, keys, fixed = {}) {
  const phone = un(keys.p256dh);
  const mine = crypto.createECDH('prime256v1');
  if (fixed.privateKey) mine.setPrivateKey(un(fixed.privateKey)); else mine.generateKeys();
  const pub = mine.getPublicKey();
  const salt = fixed.salt ? un(fixed.salt) : crypto.randomBytes(16);

  const shared = mine.computeSecret(phone);
  const ikm = hkdf(shared, un(keys.auth), Buffer.concat([Buffer.from('WebPush: info\0'), phone, pub]), 32);
  const key = hkdf(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);

  const c = crypto.createCipheriv('aes-128-gcm', key, nonce);
  const body = Buffer.concat([c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([pub.length]), pub, body]);
}

/** The signed note that tells Apple this message really comes from your Proa. */
export function vapid(endpoint, jwk, publicKey, contact, now = Date.now()) {
  const part = (o) => b64(JSON.stringify(o));
  const head = part({ typ: 'JWT', alg: 'ES256' }) + '.' + part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: contact });
  const sig = crypto.sign('sha256', Buffer.from(head), { key: crypto.createPrivateKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${b64(sig)}, k=${publicKey}`;
}

/** The message format from WebKit's Declarative Web Push (iOS 18.4 and later). */
export function message({ title, body, url }, appUrl, badge) {
  const n = { title: String(title).slice(0, 120), body: String(body || '').slice(0, 300), lang: 'en-US', dir: 'ltr', silent: false, navigate: new URL(url || '', appUrl).href };
  if (badge !== undefined) n.app_badge = String(badge);
  return JSON.stringify({ web_push: 8030, notification: n });
}

/** Returns { ok } or { gone: true } when the phone has turned alerts off. */
export async function send(sub, text, { jwk, publicKey, contact, urgent, ttl = 3 * 3600, fetchImpl = fetch }) {
  const res = await fetchImpl(sub.endpoint, {
    method: 'POST',
    headers: {
      authorization: vapid(sub.endpoint, jwk, publicKey, contact),
      'content-encoding': 'aes128gcm', 'content-type': 'application/json',
      ttl: String(ttl), urgency: urgent ? 'high' : 'normal',
    },
    body: encrypt(text, sub.keys),
  });
  if (res.ok) return { ok: true, status: res.status };
  return { ok: false, status: res.status, gone: res.status === 404 || res.status === 410, reason: (await res.text().catch(() => '')).slice(0, 200) };
}
