/**
 * London warm-up: after first load, quietly fetch the lazy London chunks and
 * content once and write validated responses into the shared London runtime cache.
 * Lazy explanation feature `.mjs` chunks are warmed into a separate runtime cache
 * so precached screens can import them offline (London cache stays 7 entries).
 */
import { EXPLAIN_CACHE_NAME } from "./explainCache";
import { LEGACY_LONDON_CACHE_NAMES, LONDON_CACHE_NAME } from "./londonCache";
import { OPENING_SPECS, contentBase } from "./openingSpec";

/** Replaced at build time with hashed London chunk URLs from the preload map. */
const LONDON_CHUNK_URLS: string[] = ["@@LONDON_CHUNK_URLS@@"];
/** Replaced at build time with hashed lazy explanation chunk URLs. */
const EXPLAIN_CHUNK_URLS: string[] = ["@@EXPLAIN_CHUNK_URLS@@"];
/** Replaced at build time with hashed lazy engine/gate chunk URLs. */
const ENGINE_CHUNK_URLS: string[] = ["@@ENGINE_CHUNK_URLS@@"];

interface WarmupNavigator {
  onLine?: boolean;
  connection?: { saveData?: boolean };
}

export interface LondonWarmupEnv {
  fetch?: typeof fetch;
  navigator?: WarmupNavigator;
  baseUrl?: string;
}

interface ReadyWarmEnv {
  load: typeof fetch;
  base: string;
}

let warmPromise: Promise<void> | null = null;
let explainWarmPromise: Promise<void> | null = null;
let engineWarmPromise: Promise<void> | null = null;

function readyEnv(env: LondonWarmupEnv): ReadyWarmEnv | null {
  const g = globalThis;
  const nav: WarmupNavigator | undefined = env.navigator ?? g.navigator;
  const load = env.fetch ?? g.fetch;
  const base = env.baseUrl ?? g.document?.baseURI;
  if (!nav?.onLine || nav.connection?.saveData || !load || !base) {
    return null;
  }
  return { load, base };
}

async function runWarm(
  cacheName: string,
  urls: readonly string[],
  env: ReadyWarmEnv,
  legacyNames: readonly string[] = [],
): Promise<boolean> {
  const { load, base } = env;
  let cache: Cache | null = null;
  try {
    legacyNames.map((name) => caches.delete(name).catch(() => {}));
    cache = await caches.open(cacheName);
    for (const key of await cache.keys()) {
      if (!urls.some((url) => key.url.endsWith(url))) {
        await cache.delete(key);
      }
    }
  } catch {
    // Cache Storage is optional; fetches still warm the HTTP cache.
  }
  const results = await Promise.allSettled(
    urls.map(async (url) => {
      if (url[0] === "@") return;
      const href = new URL(url, base).href;
      const response = await load(href);
      const contentType = response.headers.get("content-type") ?? "";
      const content = !url.endsWith(".mjs");
      const body = await response.clone().text();
      let allowed =
        response.ok &&
        response.type === "basic" &&
        (content ? /json|octet|plain/i : /script/i).test(contentType);
      if (allowed && content) {
        try {
          JSON.parse(body);
        } catch {
          allowed = false;
        }
      }
      if (allowed) {
        if (cache) await cache.put(href, response);
        return;
      }
      await response.text().catch(() => {});
      if (cache && response.ok && /^\s*</.test(body)) {
        await cache.delete(href);
      }
      throw Error("warm " + href);
    }),
  );
  return !results.some((result) => result.status === "rejected");
}

/** Fetches every URL once; skipped offline/data-saver and never rejects. */
export function warmLondonCache(
  urls: readonly string[] = [
    ...LONDON_CHUNK_URLS,
    ...OPENING_SPECS.flatMap((spec) => [
      `${contentBase(spec)}tree`,
      `${contentBase(spec)}patterns`,
    ]),
  ],
  env: LondonWarmupEnv = {},
): Promise<void> {
  if (warmPromise) return warmPromise;
  const ready = readyEnv(env);
  if (!ready) return Promise.resolve();
  // Warmed entries bypass Workbox's expiration index; prune stale hashed
  // chunks against the current warm list so the cache stays bounded.
  warmPromise = runWarm(LONDON_CACHE_NAME, urls, ready, LEGACY_LONDON_CACHE_NAMES).then(
    (ok) => {
      if (!ok) warmPromise = null;
    },
  );
  return warmPromise;
}

/** Warms the lazy explanation `.mjs` chunks into their own runtime cache. */
export function warmExplainCache(
  urls: readonly string[] = EXPLAIN_CHUNK_URLS,
  env: LondonWarmupEnv = {},
): Promise<void> {
  if (explainWarmPromise) return explainWarmPromise;
  if (!urls.some((url) => url[0] !== "@")) return Promise.resolve();
  const ready = readyEnv(env);
  if (!ready) return Promise.resolve();
  explainWarmPromise = runWarm(EXPLAIN_CACHE_NAME, urls, ready).then((ok) => {
    if (!ok) explainWarmPromise = null;
  });
  return explainWarmPromise;
}

/** Warms the lazy engine/gate `.mjs` chunks into the engine runtime cache. */
export function warmEngineCodeCache(
  urls: readonly string[] = ENGINE_CHUNK_URLS,
  env: LondonWarmupEnv = {},
): Promise<void> {
  if (engineWarmPromise) return engineWarmPromise;
  if (!urls.some((url) => url[0] !== "@")) return Promise.resolve();
  const ready = readyEnv(env);
  if (!ready) return Promise.resolve();
  engineWarmPromise = runWarm(
    "opening-trainer-engine-code-v1",
    urls,
    ready,
  ).then((ok) => {
    if (!ok) engineWarmPromise = null;
  });
  return engineWarmPromise;
}

/** Warms after the window load event, or immediately if already complete. */
export function scheduleLondonWarmup(): void {
  const run = () => {
    void warmLondonCache();
    void warmExplainCache();
    void warmEngineCodeCache();
  };
  const once = { once: true };
  window.addEventListener("online", run, once);
  const start = () => {
    try {
      requestIdleCallback(run, { timeout: 1500 });
    } catch {
      setTimeout(run, 800);
    }
  };
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, once);
}

export function clearLondonWarmupForTests(): void {
  warmPromise = null;
  explainWarmPromise = null;
  engineWarmPromise = null;
}
