/**
 * London warm-up: after first load, quietly fetch the lazy London chunks and
 * content once and write validated responses into the shared London runtime cache.
 */
import { LEGACY_LONDON_CACHE_NAMES, LONDON_CACHE_NAME } from "./londonCache";

/** Replaced at build time with hashed London chunk URLs from the preload map. */
const LONDON_CHUNK_URLS: string[] = ["@@LONDON_CHUNK_URLS@@"];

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

/** Fetches every URL once; skipped offline/data-saver and never rejects. */
export function warmLondonCache(
  urls: readonly string[] = [
    ...LONDON_CHUNK_URLS,
    "content/london/tree",
    "content/london/patterns",
  ],
  env: LondonWarmupEnv = {},
): Promise<void> {
  if (warmPromise) return warmPromise;
  const g = globalThis;
  const nav: WarmupNavigator | undefined = env.navigator ?? g.navigator;
  const load = env.fetch ?? g.fetch;
  const base = env.baseUrl ?? g.document?.baseURI;
  if (!nav?.onLine || nav.connection?.saveData || !load || !base) {
    return Promise.resolve();
  }
  // Warmed entries bypass Workbox's expiration index; prune stale hashed
  // chunks against the current warm list so the cache stays bounded.
  warmPromise = (async () => {
    let cache: Cache | null = null;
    try {
      LEGACY_LONDON_CACHE_NAMES.map((name) =>
        caches.delete(name).catch(() => {}),
      );
      cache = await caches.open(LONDON_CACHE_NAME);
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
          (content
            ? /json|octet|plain/i
            : /script/i
          ).test(contentType);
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
    if (results.some((result) => result.status === "rejected")) {
      warmPromise = null;
    }
  })();
  return warmPromise;
}

/** Warms after the window load event, or immediately if already complete. */
export function scheduleLondonWarmup(): void {
  const run = () => {
    void warmLondonCache();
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
}
