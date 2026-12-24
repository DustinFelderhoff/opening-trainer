/**
 * London warm-up: quietly fetch the lazy London chunks and content once so the
 * service worker runtime cache has them after the first online visit.
 */

/** Replaced at build time with hashed London chunk URLs from the preload map. */
const LONDON_CHUNK_URLS: string[] = ["@@LONDON_CHUNK_URLS@@"];
const LONDON_CONTENT_URLS = ["content/london/tree", "content/london/patterns"];
// Must match LONDON_CACHE_NAME in londonContent.ts (the SW runtime-cache name).
const LONDON_CACHE = "opening-trainer-london-v2";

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
      cacheReady = caches.open(LONDON_CACHE).catch(() => null);
    } catch {
      // Cache Storage is optional; the fetches still warm the HTTP cache.
    }
  }
  warmPromise = Promise.allSettled(
    urls.map((url) => {
      try {
        const href = new URL(url, base).href;
        return Promise.all([cacheReady, load(href)]).then(
          async ([cache, response]) => {
            if (cache && response.ok) {
              await cache.put(href, response.clone());
            }
          },
        );
      } catch {
        return Promise.resolve();
      }
    }),
  ).then(
    () => undefined,
    () => undefined,
  );
  return warmPromise;
}

/** Starts warming right after app render; Cache Storage handles the async work. */
export function scheduleLondonWarmup(): void {
  if (scheduled) return;
  scheduled = true;
  try {
    void warmLondonCache();
  } catch {
    // Warm-up must never affect the app.
  }
}

export function clearLondonWarmupForTests(): void {
  warmPromise = null;
  scheduled = false;
}
