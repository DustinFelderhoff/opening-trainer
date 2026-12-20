import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

// base: "./" keeps every asset, the manifest and the service worker relative so the
// built dist/ folder works from any static host or sub-folder without rebuilding.
export default defineConfig({
  base: "./",
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: "auto",
      // globPatterns below already precaches favicon, icons and board assets.
      // Listing them again via includeAssets creates duplicate precache URLs
      // with conflicting revisions, which makes Workbox reject the install
      // and leaves Cache Storage empty (offline reload fails).
      manifest: {
        name: "Opening Trainer",
        short_name: "Openings",
        description:
          "Offline-first chess opening trainer for your own London System and Caro-Kann repertoire.",
        lang: "en",
        theme_color: "#1f3a2e",
        background_color: "#f5f1e6",
        display: "standalone",
        start_url: "./",
        scope: "./",
        icons: [
          {
            src: "icons/icon-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "icons/icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "icons/icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,ico,json,webmanifest}"],
        globIgnores: ["sw-update.js"],
        importScripts: ["./sw-update.js"],
        navigateFallback: "index.html",
        cleanupOutdatedCaches: true,
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
});
