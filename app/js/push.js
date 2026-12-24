// Turning on alerts that arrive while Proa is closed.
//
// Your phone gives Proa a private delivery address. Proa saves it in your private
// repository, and the background assistant there uses it to reach you. The keys that
// prove the sender is really your Proa are made on this phone.

import * as db from './db.js';
import { deviceId } from './store.js';
import { queueFile, syncNow, status } from './sync.js';

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export const canPush = () => 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;

export async function makeKeys() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', kp.privateKey);
  return { publicKey: b64(await crypto.subtle.exportKey('raw', kp.publicKey)), jwk: { kty, crv, x, y, d }, made: new Date().toISOString() };
}

async function subscribe(publicKey) {
  const reg = await navigator.serviceWorker.ready;
  const old = await reg.pushManager.getSubscription();
  if (old) { const k = old.options?.applicationServerKey; if (k && b64(k) === publicKey) return old; await old.unsubscribe(); }
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(publicKey) });
}
async function store(sub) {
  const { endpoint, keys } = sub.toJSON();
  await db.kvSet('alerts', { on: true, endpoint, at: Date.now() });
  queueFile(`push/sub-${deviceId()}.json`, JSON.stringify({ sub: { endpoint, keys }, at: Date.now() }, null, 1) + '\n');
}

/** Must be called from a tap, or iPhone will not show its permission question. */
export async function turnOn() {
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are switched off for Proa. Turn them on in iPhone Settings → Notifications → Proa.');
  await syncNow(); // get existing keys first, so two devices share one set
  let keys = await db.kvGet('push/vapid.json');
  if (!keys) { keys = await makeKeys(); await db.kvSet('push/vapid.json', keys); queueFile('push/vapid.json', JSON.stringify(keys, null, 1) + '\n'); }
  await store(await subscribe(keys.publicKey));
  await syncNow();
}
export async function turnOff() {
  const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  if (sub) await sub.unsubscribe();
  await db.kvSet('alerts', undefined);
  queueFile(`push/sub-${deviceId()}.json`, '{}\n');
}
/** Asks the assistant to send one alert now. This tests the whole path, not just the phone. */
export async function sendTest() { queueFile('push/test.json', JSON.stringify({ at: Date.now() }) + '\n'); await syncNow(); return status.state === 'ok'; }

/** On every start: is this phone still signed up? Returns a problem to show, or ''. */
export async function checkAlerts() {
  const a = await db.kvGet('alerts');
  if (!a?.on || !canPush()) return '';
  if (Notification.permission !== 'granted') return 'iPhone has notifications switched off for Proa, so alerts can\'t arrive.';
  const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  if (!sub) return 'Alerts stopped working on this phone.';
  if (sub.endpoint !== a.endpoint) await store(sub);
  const h = await db.kvGet('push/health.json');
  if (h?.gone?.includes(sub.endpoint)) return 'Alerts stopped working on this phone.';
  if (h?.ran && Date.now() - h.ran > 30 * 3600000 && status.state === 'ok') return 'The background assistant has not run for over a day. Check the Actions tab in your private repository.';
  return '';
}
