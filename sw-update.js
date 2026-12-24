// Loaded before Workbox's generated service worker (via workbox.importScripts).
// New versions activate immediately; open pages show the in-app
// "Update to the latest version" banner and reload only when the user taps it.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      try {
        await caches.delete("opening-trainer-london-v1");
      } catch {
        // Best-effort: the v1 London bucket may not exist.
      }
      try {
        await caches.delete("opening-trainer-packs-v1");
      } catch {
        // Best-effort: the v1 puzzle-pack bucket may not exist.
      }
      await self.clients.claim();
    })(),
  );
});
