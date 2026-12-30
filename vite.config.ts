import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { build as esbuildBuild } from "esbuild";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import {
  expandRepertoire,
  type CompactRepertoire,
} from "./src/data/compact.js";
import { LONDON_CACHE_NAME } from "./src/lib/londonCache.js";
import { EXPLAIN_CACHE_NAME } from "./src/lib/explainCache.js";

const APP_ROOT = fileURLToPath(new URL(".", import.meta.url));
const CONTENT_ROOT = resolve(APP_ROOT, "content");
const SW_UPDATE_SOURCE = readFileSync(resolve(APP_ROOT, "public", "sw-update.js"));
const SW_UPDATE_ASSET = `sw-update-${createHash("sha256")
  .update(SW_UPDATE_SOURCE)
  .digest("hex")
  .slice(0, 8)}.mjs`;
// Served as .mjs (verified text/javascript on the deploy host, 2026-12-24); this
// assertion keeps the Workbox importScripts asset a JavaScript file. importScripts
// hard-fails on non-JS MIME types.
if (!/\.m?js$/.test(SW_UPDATE_ASSET)) {
  throw new Error("The Workbox importScripts asset must be a JavaScript file");
}
const APP_PACKAGE_VERSION =
  (
    JSON.parse(
      readFileSync(resolve(APP_ROOT, "package.json"), "utf8"),
    ) as { version?: string }
  ).version ?? "0.0.0";
// Displayed scheme is v0.N (N counts deploys); package.json keeps semver for tooling.
const APP_VERSION_MATCH = /^(\d+)\.(\d+)/.exec(APP_PACKAGE_VERSION);
const APP_VERSION = APP_VERSION_MATCH
  ? `${APP_VERSION_MATCH[1]}.${APP_VERSION_MATCH[2]}`
  : APP_PACKAGE_VERSION;
/** Short git commit of the build, or "dev" when git is unavailable. */
function readCommitId(): string {
  try {
    const sha = execSync("git rev-parse --short HEAD", {
      cwd: APP_ROOT,
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
    return /^[0-9a-f]{4,40}$/i.test(sha) ? sha : "dev";
  } catch {
    return "dev";
  }
}
const APP_COMMIT = readCommitId();
const APP_BUILT = new Date().toISOString().slice(0, 10);
const APP_BUILD = `Version ${APP_VERSION} · build ${APP_COMMIT} · built ${APP_BUILT}`;
const LONDON_CHUNK_NAME_RE = /london/i;
const LONDON_CHUNK_URL_RE = /\/assets\/[^/]*london[^/]*\.mjs$/i;
// Explanation feature chunks (threat overlay, idea line, lazy prefs/loader) are
// lazy-only and never precached: emit .mjs so Workbox globPatterns and the size
// check (which match .js) leave them out of the offline shell. They are runtime
// cached and warmed separately so precached screens can import them offline.
const EXPLAIN_CHUNK_NAME_RE = /^(boardthreat|puzzleidea|explain|threats|punish|evalbar)/i;
const EXPLAIN_CHUNK_URL_RE =
  /\/assets\/(?:BoardThreat|PuzzleIdea|explainFeatures|explainPrefs|threats|punish|EvalBar)-[^/]*\.mjs$/i;
// Lazy checkpoint gate and its engine client are runtime-cached .mjs chunks:
// emit .mjs so Workbox globPatterns and the size check leave them out of precache.
// coachRun (Chess.com game analysis) only runs online and is warmed with the engine.
const GATE_CHUNK_NAME_RE = /^(?:gateRunner|engine|engineSession|coachRun)$/;
const ENGINE_CODE_CHUNK_URL_RE =
  /\/assets\/(?:engine|engineSession|gateRunner|coachRun)-[^/]*\.mjs$/;
// Opt-in human-like opponent: lazy .mjs client + runtime-cached assets under
// assets/maia/ (never precached; only fetched after the user taps Download).
const MAIA_CHUNK_NAME_RE = /^(?:maiaSession|playOnOpponent)$/;
const MAIA_CHUNK_URL_RE = /\/assets\/(?:maiaSession|playOnOpponent)-[^/]*\.mjs$/;
const MAIA_WORKER_FILE = "assets/maia/worker.mjs";
const MAIA_WASM_FILE = "assets/maia/ort-wasm-simd-threaded.wasm";
const LONDON_WARMUP_MARKER = "@@LONDON_CHUNK_URLS@@";
const EXPLAIN_WARMUP_MARKER = "@@EXPLAIN_CHUNK_URLS@@";
const ENGINE_WARMUP_MARKER = "@@ENGINE_CHUNK_URLS@@";

/** Injects the built London and explanation chunk URLs into the warm-up lists. */
function londonWarmupPlugin(): Plugin {
  let isServe = false;
  return {
    name: "opening-trainer-london-warmup",
    configResolved(config) {
      isServe = config.command === "serve";
    },
    transform(code, id) {
      if (
        isServe &&
        id.replace(/\\/g, "/").split("?")[0].endsWith("/src/lib/londonWarmup.ts")
      ) {
        return {
          code: code
            .replace(`["${LONDON_WARMUP_MARKER}"]`, "[]")
            .replace(`["${EXPLAIN_WARMUP_MARKER}"]`, "[]")
            .replace(`["${ENGINE_WARMUP_MARKER}"]`, "[]"),
          map: null,
        };
      }
      return null;
    },
    generateBundle(_options, bundle) {
      const chunks = Object.entries(bundle).filter(
        ([, item]) => item.type === "chunk",
      );
      const mjsChunksNamed = (pattern: RegExp) =>
        chunks
          .filter(
            ([, item]) =>
              item.type === "chunk" &&
              pattern.test(item.name ?? ""),
          )
          .map(([fileName]) => fileName)
          .filter((fileName) => fileName.endsWith(".mjs"));
      const londonChunks = mjsChunksNamed(LONDON_CHUNK_NAME_RE);
      const list = londonChunks
        .filter((fileName) => LONDON_CHUNK_URL_RE.test(`/${fileName}`))
        .sort();
      if (londonChunks.length > 0 && list.length !== londonChunks.length) {
        this.error(
          "Not every emitted London .mjs chunk matched the runtime cache and warm-up URL pattern",
        );
      }
      const explainChunks = mjsChunksNamed(EXPLAIN_CHUNK_NAME_RE);
      const explainList = explainChunks
        .filter((fileName) => EXPLAIN_CHUNK_URL_RE.test(`/${fileName}`))
        .sort();
      if (explainChunks.length > 0 && explainList.length !== explainChunks.length) {
        this.error(
          "Not every emitted explanation .mjs chunk matched the runtime cache and warm-up URL pattern",
        );
      }
      const engineChunks = mjsChunksNamed(GATE_CHUNK_NAME_RE);
      const engineList = engineChunks
        .filter((fileName) => ENGINE_CODE_CHUNK_URL_RE.test(`/${fileName}`))
        .sort();
      if (engineChunks.length > 0 && engineList.length !== engineChunks.length) {
        this.error(
          "Not every emitted engine/gate .mjs chunk matched the runtime cache and warm-up URL pattern",
        );
      }
      const injectList = (marker: string, urls: readonly string[]): boolean => {
        const encoded = JSON.stringify(urls).slice(1, -1);
        let injected = false;
        for (const item of Object.values(bundle)) {
          if (item.type !== "chunk") continue;
          const at = item.code.indexOf(marker);
          if (at < 0) continue;
          const quote = item.code[at - 1];
          if (
            (quote === '"' || quote === "'" || quote === "`") &&
            item.code[at + marker.length] === quote
          ) {
            item.code =
              item.code.slice(0, at - 1) +
              encoded +
              item.code.slice(at + marker.length + 1);
            injected = true;
          }
        }
        return injected;
      };
      const londonInjected = injectList(LONDON_WARMUP_MARKER, list);
      if (londonChunks.length > 0 && (list.length === 0 || !londonInjected)) {
        this.error(
          "The London warm-up URL list is empty or was not injected into the bundle",
        );
      }
      const explainInjected = injectList(EXPLAIN_WARMUP_MARKER, explainList);
      if (
        explainChunks.length > 0 &&
        (explainList.length === 0 || !explainInjected)
      ) {
        this.error(
          "The explanation warm-up URL list is empty or was not injected into the bundle",
        );
      }
      const engineInjected = injectList(ENGINE_WARMUP_MARKER, engineList);
      if (
        engineChunks.length > 0 &&
        (engineList.length === 0 || !engineInjected)
      ) {
        this.error(
          "The engine warm-up URL list is empty or was not injected into the bundle",
        );
      }
    },
  };
}
const ENGINE_JS_FILE = "stockfish-17.1-lite-single-03e3232.js";
const ENGINE_WASM_FILE = "stockfish-17.1-lite-single-03e3232.wasm";
const ENGINE_SOURCE_CANDIDATES = [
  resolve(APP_ROOT, "node_modules", "stockfish", "src"),
  resolve(CONTENT_ROOT, "node_modules", "stockfish", "src"),
];

/** Finds the installed stockfish package directory used to emit the on-device engine. */
function findEngineSourceDir(): string | null {
  for (const dir of ENGINE_SOURCE_CANDIDATES) {
    if (
      existsSync(join(dir, ENGINE_JS_FILE)) &&
      existsSync(join(dir, ENGINE_WASM_FILE))
    ) {
      return dir;
    }
  }
  return null;
}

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

/** Strips engine evidence from main-lines at build time; runtime normalizes the rest. */
function compactLessonMainLines(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null) return raw;
  const record = raw as Record<string, unknown>;
  if (Array.isArray(record.openings)) return record;
  if (!Array.isArray(record.lines)) return raw;
  const rep = JSON.parse(
    readFileSync(join(APP_ROOT, "src", "data", "repertoire.json"), "utf8"),
  ) as CompactRepertoire;
  const order = expandRepertoire(rep).openings.map((line) => line.id);
  const openings: number[] = [];
  const seen = new Set<string>();
  const seenIndex = new Set<number>();
  for (const item of record.lines) {
    if (typeof item !== "object" || item === null) continue;
    const line = item as Record<string, unknown>;
    const opening = line.opening;
    const lineId = line.lineId;
    const color = line.color === "black" ? "black" : line.color === "white" ? "white" : null;
    if (typeof opening !== "string" || typeof lineId !== "string" || !color) continue;
    const id = opening.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    const index = order.indexOf(lineId);
    if (!id || index < 0 || seen.has(id) || seenIndex.has(index)) continue;
    seen.add(id);
    seenIndex.add(index);
    // T4: name/colour/lineIds are derived from the repertoire entry at runtime.
    openings.push(index);
  }
  return { schema: record.schema ?? 1, openings };
}

/** Emits the documented `{ lines: { [lineId]: { moves, why } } }` lesson shape. */
function normalizeExplanations(raw: unknown): {
  schema: 1;
  lines: Record<string, { moves: string[]; why: string[] }>;
} {
  const lines: Record<string, { moves: string[]; why: string[] }> = {};
  if (typeof raw !== "object" || raw === null) return { schema: 1, lines };
  const record = raw as Record<string, unknown>;
  const source =
    typeof record.lines === "object" && record.lines !== null
      ? record.lines
      : typeof record.explanations === "object" && record.explanations !== null
        ? record.explanations
        : null;
  if (!source) return { schema: 1, lines };
  for (const [lineId, value] of Object.entries(source as Record<string, unknown>)) {
    if (!lineId || typeof value !== "object" || value === null) continue;
    const item = value as Record<string, unknown>;
    const moves = item.moves;
    const why = Array.isArray(item.why) ? item.why : item.reasons;
    if (
      !Array.isArray(moves) ||
      moves.length === 0 ||
      !moves.every((move) => typeof move === "string" && move.length > 0) ||
      !Array.isArray(why)
    ) {
      continue;
    }
    lines[lineId] = {
      moves: moves as string[],
      why: why.map((text) => (typeof text === "string" ? text : "")),
    };
  }
  return { schema: 1, lines };
}

function readNormalizedExplanations(file: string): string {
  return JSON.stringify(normalizeExplanations(JSON.parse(readFileSync(file, "utf8"))));
}

function readCompactJson(file: string): string {
  return JSON.stringify(JSON.parse(readFileSync(file, "utf8")));
}

function lessonMainLinesPlugin(): Plugin {
  return {
    name: "opening-trainer-lesson-main-lines",
    enforce: "pre",
    load(id) {
      const clean = id.split("?")[0].replace(/\\/g, "/");
      if (!clean.endsWith("/content/lessons/main-lines.json")) return null;
      const raw = JSON.parse(readFileSync(clean, "utf8")) as unknown;
      return JSON.stringify(compactLessonMainLines(raw));
    },
  };
}

/**
 * Serves/submits the generated puzzle packs, checkpoints and lesson explanations
 * as static content: core.lpk is precached, chunks and explanations stay lazy.
 */
function contentAssetsPlugin(): Plugin {
  let maiaWorkerBuild: Promise<string> | null = null;
  const maiaWorkerSource = (): Promise<string> => {
    if (!maiaWorkerBuild) {
      const build = esbuildBuild({
        entryPoints: [resolve(APP_ROOT, "src", "workers", "maiaWorker.ts")],
        bundle: true,
        write: false,
        format: "esm",
        platform: "browser",
        target: ["es2020"],
        minify: true,
        logLevel: "silent",
      }).then((result) => {
        const file = result.outputFiles?.[0];
        if (!file) throw new Error("Maia worker bundle produced no output");
        return file.text;
      });
      maiaWorkerBuild = build;
      build.catch(() => {
        if (maiaWorkerBuild === build) maiaWorkerBuild = null;
      });
    }
    return maiaWorkerBuild;
  };
  const maiaWasmFile = resolve(
    APP_ROOT,
    "node_modules",
    "onnxruntime-web",
    "dist",
    "ort-wasm-simd-threaded.wasm",
  );
  const contentMiddleware = (
    req: IncomingMessage,
    res: ServerResponse,
    next: (err?: unknown) => void,
  ) => {
    const rawUrl = req.url ?? "";
    const pathname = rawUrl.split("?")[0];
    if (pathname === `/${MAIA_WASM_FILE}`) {
      if (!existsSync(maiaWasmFile)) return next();
      res.setHeader("Content-Type", "application/wasm");
      res.end(readFileSync(maiaWasmFile));
      return;
    }
    if (pathname === `/${MAIA_WORKER_FILE}`) {
      void maiaWorkerSource().then(
        (source) => {
          res.setHeader("Content-Type", "text/javascript; charset=utf-8");
          res.end(source);
        },
        () => next(),
      );
      return;
    }
    if (pathname === "/assets/engine/engine.js") {
      const sourceDir = findEngineSourceDir();
      const file = sourceDir ? join(sourceDir, ENGINE_JS_FILE) : "";
      if (!sourceDir || !existsSync(file)) return next();
      res.setHeader("Content-Type", "text/javascript; charset=utf-8");
      res.end(readFileSync(file));
      return;
    }
    if (pathname === "/assets/engine/engine.bin") {
      const sourceDir = findEngineSourceDir();
      const file = sourceDir ? join(sourceDir, ENGINE_WASM_FILE) : "";
      if (!sourceDir || !existsSync(file)) return next();
      res.setHeader("Content-Type", "application/octet-stream");
      res.end(readFileSync(file));
      return;
    }
    if (!pathname.startsWith("/content/")) return next();
    const file = resolve(
      CONTENT_ROOT,
      decodeURIComponent(pathname.slice("/content/".length)),
    );
    if (!file.startsWith(CONTENT_ROOT)) return next();
    const rel = relative(CONTENT_ROOT, file).replace(/\\/g, "/");
    const londonBase =
      rel.startsWith("london/") || rel.startsWith("openings/") ? rel.replace(/\.json$/, "") : null;
    const londonAllowed =
      londonBase !== null && /^(london|openings\/[a-z0-9-]+)\/(tree|patterns|mistakes)$/.test(londonBase);
    const sourceFile = londonAllowed
      ? resolve(CONTENT_ROOT, `${londonBase}.json`)
      : file;
    const allowed =
      rel === "plans/checkpoints.json" ||
      rel === "lessons/explanations.json" ||
      rel === "lessons/explanations" ||
      londonAllowed ||
      (rel.startsWith("packs/puzzles/") && rel.endsWith(".lpk"));
    if (!allowed || !existsSync(sourceFile) || !statSync(sourceFile).isFile()) return next();
    res.setHeader(
      "Content-Type",
      sourceFile.endsWith(".json") ? "application/json; charset=utf-8" : "application/octet-stream",
    );
    res.setHeader(
      "Cache-Control",
      rel.startsWith("lessons/") || rel.startsWith("london/") || rel.startsWith("openings/")
        ? "no-cache"
        : "public, max-age=31536000, immutable",
    );
    if (rel === "lessons/explanations.json") {
      res.end(readNormalizedExplanations(sourceFile));
      return;
    }
    res.end(
      rel === "plans/checkpoints.json" ? readCompactJson(sourceFile) : readFileSync(sourceFile),
    );
  };
  return {
    name: "opening-trainer-content-assets",
    configureServer(server) {
      server.middlewares.use(contentMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(contentMiddleware);
    },
    async generateBundle(_options, bundle) {
      for (const [fileName, output] of Object.entries(bundle)) {
        if (
          output.type !== "chunk" ||
          !fileName.endsWith(".mjs") ||
          !LONDON_CHUNK_NAME_RE.test(output.name ?? "")
        ) {
          continue;
        }
        if (!LONDON_CHUNK_URL_RE.test(`/${fileName}`)) {
          this.error(
            `London lazy chunk ${fileName} is not matched by the runtime cache rule`,
          );
        }
        for (const [otherName, other] of Object.entries(bundle)) {
          if (
            other.type === "chunk" &&
            !otherName.endsWith(".mjs") &&
            other.imports.includes(fileName)
          ) {
            this.error(
              `London lazy chunk ${fileName} is statically imported by ${otherName}; it would drop out of the offline precache`,
            );
          }
        }
      }
      for (const [fileName, output] of Object.entries(bundle)) {
        if (
          output.type !== "chunk" ||
          !fileName.endsWith(".mjs") ||
          !EXPLAIN_CHUNK_NAME_RE.test(output.name ?? "")
        ) {
          continue;
        }
        if (!EXPLAIN_CHUNK_URL_RE.test(`/${fileName}`)) {
          this.error(
            `Explanation lazy chunk ${fileName} is not matched by the runtime cache rule`,
          );
        }
      }
      // The lazy engine client is statically imported by coachRun.js, which is
      // precached but only executed on the Analyse action; the engine/gateRunner
      // `.mjs` chunks are runtime-cached instead of precached.
      for (const [fileName, output] of Object.entries(bundle)) {
        if (
          output.type !== "chunk" ||
          !fileName.endsWith(".mjs") ||
          !GATE_CHUNK_NAME_RE.test(output.name ?? "")
        ) {
          continue;
        }
        if (!ENGINE_CODE_CHUNK_URL_RE.test(`/${fileName}`)) {
          this.error(
            `Lazy engine chunk ${fileName} is not matched by the runtime cache rule`,
          );
        }
      }
      for (const [fileName, output] of Object.entries(bundle)) {
        if (
          output.type !== "chunk" ||
          !fileName.endsWith(".mjs") ||
          !MAIA_CHUNK_NAME_RE.test(output.name ?? "")
        ) {
          continue;
        }
        if (!MAIA_CHUNK_URL_RE.test(`/${fileName}`)) {
          this.error(
            `Maia lazy chunk ${fileName} is not matched by the runtime cache rule`,
          );
        }
        for (const [otherName, other] of Object.entries(bundle)) {
          if (
            other.type === "chunk" &&
            !otherName.endsWith(".mjs") &&
            other.imports.includes(fileName)
          ) {
            this.error(
              `Maia lazy chunk ${fileName} is statically imported by ${otherName}; it would enter the offline precache`,
            );
          }
        }
      }
      for (const file of walkFiles(join(CONTENT_ROOT, "packs", "puzzles"))) {
        if (!file.endsWith(".lpk")) continue;
        const rel = relative(CONTENT_ROOT, file).replace(/\\/g, "/");
        this.emitFile({
          type: "asset",
          fileName: `content/${rel}`,
          source: readFileSync(file),
        });
      }
      // content/plans/checkpoints.json is bundled into the entry via the static
      // import in src/lib/checkpoints.ts; no dist copy is emitted or fetched.
      // Lesson explanations are a runtime-cached static asset (never precached).
      // Extensionless on purpose so the Workbox precache glob and the size estimate
      // do not treat it as part of the offline shell; dev/preview serves the
      // canonical .json URL from content/lessons/explanations.json.
      const explanations = join(CONTENT_ROOT, "lessons", "explanations.json");
      if (existsSync(explanations)) {
        this.emitFile({
          type: "asset",
          fileName: "content/lessons/explanations",
          source: readNormalizedExplanations(explanations),
        });
      }
      this.emitFile({
        type: "asset",
        fileName: SW_UPDATE_ASSET,
        source: SW_UPDATE_SOURCE,
      });
      // London tree/patterns are runtime-cached static assets (never precached),
      // emitted extensionless like explanations so the Workbox glob excludes them.
      // Generated openings (content/openings/<id>/) are served the same way, one folder each.
      const openingsDir = join(CONTENT_ROOT, "openings");
      const folders = [
        ...(existsSync(openingsDir)
          ? readdirSync(openingsDir)
              .filter((id) => /^[a-z0-9-]+$/.test(id) && existsSync(join(openingsDir, id, "tree.json")))
              .map((id) => `openings/${id}`)
          : []),
      ];
      for (const folder of folders) {
        for (const name of ["tree", "patterns", "mistakes"]) {
          const source = join(CONTENT_ROOT, folder, `${name}.json`);
          if (!existsSync(source)) continue;
          this.emitFile({
            type: "asset",
            fileName: `content/${folder}/${name}`,
            source: readFileSync(source),
          });
        }
      }
      // Stockfish lite-single is emitted as lazy runtime assets (never precached):
      // neutral file names keep it outside the engine-in-dist size category,
      // and the engine client caches both files for offline after first use.
      const engineSourceDir = findEngineSourceDir();
      if (!engineSourceDir) {
        this.error(
          "Stockfish engine assets are missing. Install dependencies with `npm install` in app/ (the `stockfish` package is a devDependency) and build again.",
        );
        return;
      }
      const engineJs = join(engineSourceDir, ENGINE_JS_FILE);
      const engineWasm = join(engineSourceDir, ENGINE_WASM_FILE);
      this.emitFile({
        type: "asset",
        fileName: "assets/engine/engine.js",
        source: readFileSync(engineJs),
      });
      this.emitFile({
        type: "asset",
        fileName: "assets/engine/engine.bin",
        source: readFileSync(engineWasm),
      });
      // Opt-in human-like opponent: lazy worker + single-thread ORT wasm under
      // assets/maia/ (globIgnores keeps them out of the precache; maiaSession
      // caches them in Cache Storage only after the user taps Download).
      let workerBundle: string;
      try {
        workerBundle = await maiaWorkerSource();
      } catch (error) {
        this.error(
          `Maia worker bundle failed: ${error instanceof Error ? error.message : String(error)}`,
        );
        return;
      }
      if (!existsSync(maiaWasmFile)) {
        this.error(
          "onnxruntime-web wasm is missing. Install dependencies with `npm install` in app/ and build again.",
        );
        return;
      }
      this.emitFile({
        type: "asset",
        fileName: MAIA_WORKER_FILE,
        source: workerBundle,
      });
      this.emitFile({
        type: "asset",
        fileName: MAIA_WASM_FILE,
        source: readFileSync(maiaWasmFile),
      });
    },
  };
}

// base: "./" keeps every asset, the manifest and the service worker relative so the
// built dist/ folder works from any static host or sub-folder without rebuilding.
export default defineConfig({
  base: "./",
  define: {
    __APP_BUILD__: JSON.stringify(APP_BUILD),
    __APP_VERSION__: JSON.stringify(APP_VERSION),
    __APP_COMMIT__: JSON.stringify(APP_COMMIT),
    __APP_BUILT__: JSON.stringify(APP_BUILT),
  },
  build: {
    rollupOptions: {
      output: {
        // London lazy screens and the lazy checkpoint gate/engine client are
        // runtime-cached, never precached (plan §6): the .mjs extension keeps them
        // out of the Workbox globPatterns precache list.
        chunkFileNames: (chunkInfo: { name: string }) =>
          LONDON_CHUNK_NAME_RE.test(chunkInfo.name) ||
          EXPLAIN_CHUNK_NAME_RE.test(chunkInfo.name) ||
          GATE_CHUNK_NAME_RE.test(chunkInfo.name) ||
          MAIA_CHUNK_NAME_RE.test(chunkInfo.name)
            ? "assets/[name]-[hash].mjs"
            : "assets/[name]-[hash].js",
      },
    },
  },
  plugins: [
    lessonMainLinesPlugin(),
    react(),
    tailwindcss(),
    contentAssetsPlugin(),
    londonWarmupPlugin(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: null,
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
        globIgnores: ["sw-update*", "assets/engine/**", "assets/maia/**"],
        importScripts: [`./${SW_UPDATE_ASSET}`],
        navigateFallback: "index.html",
        cleanupOutdatedCaches: true,
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: /\/content\/packs\/puzzles\/.*\.lpk$/,
            handler: "CacheFirst",
            options: {
              cacheName: "opening-trainer-packs-v2",
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxEntries: 50 },
            },
          },
          {
            urlPattern: /\/content\/lessons\/explanations(?:\.json)?$/,
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "opening-trainer-lessons-v1",
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxEntries: 2 },
            },
          },
          {
            urlPattern:
              /\/assets\/[^/]*london[^/]*\.mjs$|\/content\/(?:london|openings\/[a-z0-9-]+)\/(?:tree|patterns|mistakes)(?:\.json)?$/i,
            handler: "CacheFirst",
            options: {
              cacheName: LONDON_CACHE_NAME,
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxEntries: 60 },
            },
          },
          {
            urlPattern: EXPLAIN_CHUNK_URL_RE,
            handler: "CacheFirst",
            options: {
              cacheName: EXPLAIN_CACHE_NAME,
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxEntries: 8 },
            },
          },
          {
            urlPattern: ENGINE_CODE_CHUNK_URL_RE,
            handler: "CacheFirst",
            options: {
              cacheName: "opening-trainer-engine-code-v1",
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxEntries: 4 },
            },
          },
          {
            urlPattern: MAIA_CHUNK_URL_RE,
            handler: "CacheFirst",
            options: {
              cacheName: "opening-trainer-maia-code-v1",
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxEntries: 4 },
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
