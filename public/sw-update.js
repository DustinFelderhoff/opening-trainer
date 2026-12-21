// Loaded before Workbox's generated service worker (via workbox.importScripts).
// New versions activate immediately; open pages show the in-app
// "Update to the latest version" banner and reload only when the user taps it.
self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});
