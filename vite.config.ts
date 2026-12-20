import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

const APP_ROOT = fileURLToPath(new URL(".", import.meta.url));
const CONTENT_ROOT = resolve(APP_ROOT, "content");

function walkFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

/**
 * Serves/submits the generated puzzle packs and checkpoints as static content:
 * core.lpk is precached, chunks stay lazy under content/packs/puzzles/.
 */
function contentAssetsPlugin(): Plugin {
  return {
    name: "opening-trainer-content-assets",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url ?? "";
        const pathname = rawUrl.split("?")[0];
        if (!pathname.startsWith("/content/")) return next();
        const file = resolve(
          CONTENT_ROOT,
          decodeURIComponent(pathname.slice("/content/".length)),
        );
        if (!file.startsWith(CONTENT_ROOT)) return next();
        const rel = relative(CONTENT_ROOT, file).replace(/\\/g, "/");
        const allowed =
          rel === "plans/checkpoints.json" ||
          rel.startsWith("packs/puzzles/") && rel.endsWith(".lpk");
        if (!allowed || !existsSync(file) || !statSync(file).isFile()) return next();
        res.setHeader(
          "Content-Type",
          file.endsWith(".json") ? "application/json; charset=utf-8" : "application/octet-stream",
        );
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        res.end(readFileSync(file));
      });
    },
    generateBundle() {
      for (const file of walkFiles(join(CONTENT_ROOT, "packs", "puzzles"))) {
        if (!file.endsWith(".lpk")) continue;
        const rel = relative(CONTENT_ROOT, file).replace(/\\/g, "/");
        this.emitFile({
          type: "asset",
          fileName: `content/${rel}`,
          source: readFileSync(file),
        });
      }
      const checkpoints = join(CONTENT_ROOT, "plans", "checkpoints.json");
      if (existsSync(checkpoints)) {
        this.emitFile({
          type: "asset",
          fileName: "content/plans/checkpoints.json",
          source: readFileSync(checkpoints),
        });
      }
    },
  };
}

// base: "./" keeps every asset, the manifest and the service worker relative so the
// built dist/ folder works from any static host or sub-folder without rebuilding.
export default defineConfig({
  base: "./",
  plugins: [
    react(),
    tailwindcss(),
    contentAssetsPlugin(),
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
        globPatterns: [
          "**/*.{js,css,html,svg,png,ico,json,webmanifest}",
          "content/packs/puzzles/core.lpk",
        ],
        globIgnores: ["sw-update.js"],
        importScripts: ["./sw-update.js"],
        navigateFallback: "index.html",
        cleanupOutdatedCaches: true,
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: /\/content\/packs\/puzzles\/.*\.lpk$/,
            handler: "CacheFirst",
            options: {
              cacheName: "opening-trainer-packs-v1",
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxEntries: 50 },
            },
          },
        ],
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
});
