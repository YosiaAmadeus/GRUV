// Served as /sw.js on GRUV's old addresses (gruv-live.netlify.app, gruv.my.id; see netlify.toml), which redirect to gruv.web.id. A browser
// that opened GRUV there before keeps an offline copy that answers the page itself, so it never sees the redirect, and that copy can't update
// to a redirected file. This file can replace it: it deletes the stored files, unregisters, and reloads the open pages, which then redirect.
self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      await Promise.all((await caches.keys()).map((key) => caches.delete(key)));
      await self.registration.unregister();
      for (const page of await self.clients.matchAll({ type: "window" })) page.navigate(page.url).catch(() => {});
    })(),
  );
});
