/**
 * London warm-up: after first load, quietly fetch the lazy London chunks and
 * content once and write validated responses into the shared London runtime cache.
 */
import { LEGACY_LONDON_CACHE_NAMES, LONDON_CACHE_NAME } from "./londonCache";

/** Replaced at build time with hashed London chunk URLs from the preload map. */
const LONDON_CHUNK_URLS: string[] = ["@@LONDON_CHUNK_URLS@@"];
const LONDON_CONTENT_URLS = ["content/london/tree", "content/london/patterns"];
const TYPE_RE = /json|javascript|ecmascript/i;

interface WarmupNavigator {
  onLine?: boolean;
  connection?: { saveData?: boolean };
}

export interface LondonWarmupEnv {
  fetch?: typeof fetch;
  navigator?: WarmupNavigator;
  baseUrl?: string;
}

let warmPromise: Promise<void> | null = null;
let scheduled = false;

function looksCacheable(response: Response): boolean {
  return (
    response.ok &&
    response.type === "basic" &&
    TYPE_RE.test(response.headers.get("content-type") ?? "")
  );
}

/** Fetches every URL once; skipped offline/data-saver and never rejects. */
export function warmLondonCache(
  urls: readonly string[] = [...LONDON_CHUNK_URLS, ...LONDON_CONTENT_URLS],
  env: LondonWarmupEnv = {},
): Promise<void> {
  if (warmPromise) return warmPromise;
  const nav: WarmupNavigator | undefined =
    env.navigator ??
    (typeof navigator === "undefined" ? undefined : navigator);
  if (!nav || nav.onLine === false || nav.connection?.saveData) {
    return Promise.resolve();
  }
  const load = env.fetch ?? (typeof fetch === "function" ? fetch : undefined);
  const base =
    env.baseUrl ??
    (typeof document === "undefined" ? undefined : document.baseURI);
  if (!load || !base || urls.length === 0) return Promise.resolve();
  let cacheReady: Promise<Cache | null> = Promise.resolve(null);
  if (typeof caches !== "undefined") {
    try {
      for (const name of LEGACY_LONDON_CACHE_NAMES) {
        void caches.delete(name).catch(() => false);
      }
      cacheReady = caches
        .open(LONDON_CACHE_NAME)
        .then(async (cache) => {
          // Warmed entries bypass Workbox's expiry index; drop non-asset
          // responses (e.g. a poisoned .mjs key containing the SPA shell).
          for (const key of await cache.keys()) {
            const hit = await cache.match(key);
            if (!TYPE_RE.test(hit?.headers.get("content-type") ?? "")) {
              await cache.delete(key);
            }
          }
          return cache;
        })
        .catch(() => null);
    } catch {
      // Cache Storage is optional; fetches still warm the HTTP cache.
    }
  }
  warmPromise = Promise.allSettled(
    urls.map((url) => {
      try {
        if (url.includes("@@")) return Promise.resolve();
        const href = new URL(url, base).href;
        return Promise.all([cacheReady, load(href)]).then(
          async ([cache, response]) => {
            if (!cache) return;
            if (!looksCacheable(response)) {
              await cache.delete(href);
              throw 0;
            }
            await cache.put(href, response);
          },
        );
      } catch {
        return Promise.reject();
      }
    }),
  ).then(
    (results) => {
      if (results.some((result) => result.status === "rejected")) {
        warmPromise = null;
      }
    },
    () => {
      warmPromise = null;
    },
  );
  return warmPromise;
}

/** Warms after the window load event, or immediately if already complete. */
export function scheduleLondonWarmup(): void {
  if (scheduled) return;
  scheduled = true;
  const run = () => {
    try {
      void warmLondonCache();
    } catch {
      // Warm-up must never affect the app.
    }
  };
  const start = () => {
    try {
      if (typeof requestIdleCallback === "function") {
        requestIdleCallback(run, { timeout: 1500 });
      } else {
        setTimeout(run, 800);
      }
    } catch {
      run();
    }
  };
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
}

export function clearLondonWarmupForTests(): void {
  warmPromise = null;
  scheduled = false;
}
