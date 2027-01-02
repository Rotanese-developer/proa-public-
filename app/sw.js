// Keeps a copy of the app itself on the phone, so Proa opens with no internet.
// Your tasks are not kept here; they live in the phone's own storage (see js/db.js).
// The next two lines are written by tools/stamp-sw.mjs. Do not edit them by hand.
const VERSION = 'e9146621c660';
const FILES = ["./","./css/app.css","./icons/icon-180.png","./icons/icon-192.png","./icons/icon-512.png","./icons/icon.svg","./index.html","./js/actions.js","./js/coach.js","./js/core/alerts.js","./js/core/blockers.js","./js/core/checkup.js","./js/core/day.js","./js/core/inbox.js","./js/core/links.js","./js/core/llm.js","./js/core/log.js","./js/core/parse.js","./js/core/rules.js","./js/core/search.js","./js/core/themes.js","./js/db.js","./js/flows.js","./js/focus.js","./js/handoff.js","./js/main.js","./js/push.js","./js/search.js","./js/send.js","./js/settings.js","./js/store.js","./js/sync.js","./js/theme-boot.js","./js/theme.js","./js/timeline.js","./js/ui.js","./js/why.js","./manifest.webmanifest"];

const CACHE = 'proa-' + VERSION;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('proa-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
// A new version waits until you tap "Update", so the app never changes under your hands.
self.addEventListener('message', (e) => { if (e.data === 'update') self.skipWaiting(); });

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin) return; // GitHub and AI calls go straight out
  const root = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(root)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(event.request.mode === 'navigate' ? './index.html' : event.request, { ignoreSearch: true });
    return hit || fetch(event.request);
  })());
});

// Alerts. iPhone shows these by itself; this part covers browsers that need help.
self.addEventListener('push', (event) => {
  let n = { title: 'Proa', body: 'Something needs you.', navigate: './' };
  try { n = { ...n, ...event.data.json().notification }; } catch { /* show the plain version */ }
  event.waitUntil(self.registration.showNotification(n.title, { body: n.body, icon: 'icons/icon-192.png', data: { url: n.navigate } }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || './', self.registration.scope).href;
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (open) { await open.focus(); open.postMessage({ go: new URL(url).hash }); } else await self.clients.openWindow(url);
  })());
});
