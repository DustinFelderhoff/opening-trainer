// Loaded before Workbox's generated service worker (via workbox.importScripts).
// A newly activated update refreshes any open pages that are still running the
// previous build, so fixes reach installed PWAs immediately instead of waiting
// for the user to fully close and relaunch the app.
let hadPrecacheOnInstall = false;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => {
        hadPrecacheOnInstall = names.some((name) => name.includes("-precache-"));
      })
      .catch(() => {
        hadPrecacheOnInstall = false;
      }),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      await self.clients.claim();
      if (!hadPrecacheOnInstall) {
        return;
      }
      const clients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const client of clients) {
        if (typeof client.navigate === "function") {
          // Do not await: the navigation request cannot be handled until this
          // activation finishes, so awaiting it here would deadlock.
          void client.navigate(client.url).catch(() => undefined);
        }
      }
    })(),
  );
});
