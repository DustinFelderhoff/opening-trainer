import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./index.css", import.meta.url), "utf8");
const viteConfig = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8");

describe("update banner layout tokens", () => {
  it("uses --update-banner-h for StickyNext and scrolling content clearance", () => {
    expect(css).toMatch(/--update-banner-h:\s*3rem/);
    const sticky = css.match(/\.has-update-banner \.sticky-next\s*\{[^}]*\}/)?.[0] ?? "";
    expect(sticky).toContain("var(--update-banner-h)");
    expect(sticky).not.toContain("+ 3rem");
    const main = css.match(/\.has-update-banner main\s*\{[^}]*\}/)?.[0] ?? "";
    expect(main).toContain("padding-bottom");
    expect(main).toContain("var(--update-banner-h)");
  });
});

describe("service worker build contract", () => {
  it("ignores the hashed importScripts asset in the precache glob and asserts it is JS", () => {
    expect(viteConfig).toMatch(/globIgnores:\s*\["sw-update\*"/);
    expect(viteConfig).toContain("importScripts asset must be a JavaScript file");
  });

  it("runtime-caches and warms lazy explanation .mjs chunks without precaching them", () => {
    const explainCache = readFileSync(
      new URL("./lib/explainCache.ts", import.meta.url),
      "utf8",
    );
    const warmup = readFileSync(
      new URL("./lib/londonWarmup.ts", import.meta.url),
      "utf8",
    );
    expect(explainCache).toContain('"opening-trainer-explain-v1"');
    expect(viteConfig).toContain(
      "/\\/assets\\/(?:BoardThreat|PuzzleIdea|explainFeatures|explainPrefs|threats|punish|EvalBar)-[^/]*\\.mjs$/i",
    );
    expect(viteConfig).toContain("cacheName: EXPLAIN_CACHE_NAME");
    expect(viteConfig).toContain("@@EXPLAIN_CHUNK_URLS@@");
    expect(viteConfig).toMatch(/globPatterns:\s*\[\s*"\*\*\/\*\.\{js,css/);
    expect(warmup).toContain("@@EXPLAIN_CHUNK_URLS@@");
    expect(warmup).toContain("EXPLAIN_CACHE_NAME");
    expect(warmup).toContain("warmExplainCache()");
  });

  it("lazy-loads the checkpoint gate and runtime-caches engine/gateRunner .mjs", () => {
    const app = readFileSync(new URL("./App.tsx", import.meta.url), "utf8");
    const warmup = readFileSync(
      new URL("./lib/londonWarmup.ts", import.meta.url),
      "utf8",
    );
    expect(app).toContain('import("./lib/gateRunner")');
    expect(app).not.toMatch(
      /import\s*\{[^}]*runCheckpointGate[^}]*\}\s*from\s*["']\.\/lib\/gateRunner["']/,
    );
    expect(viteConfig).toContain(
      "/\\/assets\\/(?:engine|engineSession|gateRunner|coachRun)-[^/]*\\.mjs$/",
    );
    expect(viteConfig).toContain('cacheName: "opening-trainer-engine-code-v1"');
    expect(viteConfig).toContain("GATE_CHUNK_NAME_RE");
    expect(viteConfig).toContain("@@ENGINE_CHUNK_URLS@@");
    expect(warmup).toContain("@@ENGINE_CHUNK_URLS@@");
    expect(warmup).toContain('"opening-trainer-engine-code-v1"');
    expect(warmup).toContain("warmEngineCodeCache()");
  });

  it("keeps the opt-in human-like assets out of the precache and runtime-caches its lazy chunk", () => {
    expect(viteConfig).toContain(
      'globIgnores: ["sw-update*", "assets/engine/**", "assets/maia/**"]',
    );
    expect(viteConfig).toContain("assets/maia/worker.mjs");
    expect(viteConfig).toContain("ort-wasm-simd-threaded.wasm");
    expect(viteConfig).toContain('cacheName: "opening-trainer-maia-code-v1"');
    expect(viteConfig).toContain("MAIA_CHUNK_NAME_RE");
    const settings = readFileSync(
      new URL("./components/PlayOnSettings.tsx", import.meta.url),
      "utf8",
    );
    expect(settings).not.toMatch(/from\s+["'][^"']*maiaSession["']/);
    expect(settings).toContain('import("../lib/maiaSession")');
    const prefs = readFileSync(
      new URL("./lib/playOnPrefs.ts", import.meta.url),
      "utf8",
    );
    expect(prefs).toContain('"opening-trainer-maia-v1"');
    expect(prefs).not.toContain("assets/engine/");
  });
});
