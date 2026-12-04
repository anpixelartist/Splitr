/// <reference lib="webworker" />
// Splitr's service worker. It does what the generated one did (precache the app,
// serve it offline, update straight away, cache fonts on first use) and, when
// the UPI share feature is on, receives receipts shared from other apps.
import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { SHARE_CACHE, SHARE_ENABLED, storeShare } from './lib/shareInbox';

declare const self: ServiceWorkerGlobalScope;

// Share target first: Workbox's routes only answer GET, this is a POST
if (SHARE_ENABLED) {
  self.addEventListener('fetch', event => {
    const url = new URL(event.request.url);
    if (event.request.method !== 'POST' || url.origin !== self.location.origin || url.pathname !== '/share') return;
    event.respondWith((async () => {
      try {
        const id = crypto.randomUUID();
        await storeShare(await event.request.formData(), await caches.open(SHARE_CACHE), id, Date.now());
        return Response.redirect(`/share?id=${id}`, 303);
      } catch {
        return Response.redirect('/share?error=1', 303);
      }
    })());
  });
}

self.skipWaiting();
clientsClaim();

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// Google sign-in runs through Firebase's helper pages at /__/auth/* on this
// same site. If the service worker answers those with the app's index.html,
// the account picker returns and nothing happens.
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html'), { denylist: [/^\/__\//] }));

// Receipt reading (Tesseract.js, several MB): cached the first time a receipt
// is shared, so later shares read offline. Paths carry the pinned version.
if (SHARE_ENABLED) {
  registerRoute(
    ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/tesseract/'),
    new CacheFirst({ cacheName: 'tesseract', plugins: [new ExpirationPlugin({ maxEntries: 6 })] }),
  );
}

// Inter is only fetched by devices without SF Pro, so it isn't precached
// (iPhones would download it for nothing); cache it on first use instead
registerRoute(
  ({ request }) => request.destination === 'font',
  new CacheFirst({ cacheName: 'fonts', plugins: [new ExpirationPlugin({ maxEntries: 10 })] }),
);
