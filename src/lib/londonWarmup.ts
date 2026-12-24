/**
 * London warm-up: quietly fetch the lazy London chunks and content once so the
 * service worker runtime cache has them after the first online visit.
 */

/** Replaced at build time with hashed London chunk URLs from the preload map. */
const LONDON_CHUNK_URLS: string[] = ["@@LONDON_CHUNK_URLS@@"];
const LONDON_CONTENT_URLS = ["content/london/tree", "content/london/patterns"];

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
  warmPromise = Promise.allSettled(
    urls.map((url) => {
      try {
        return Promise.resolve(load(new URL(url, base).href));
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

/** Waits for the service worker to control the page, then warms when idle. */
export function scheduleLondonWarmup(): void {
  if (scheduled) return;
  scheduled = true;
  const sw = typeof navigator === "undefined" ? undefined : navigator.serviceWorker;
  if (!sw) return;
  const warm = () => {
    const run = () => {
      try {
        void warmLondonCache();
      } catch {
        // Warm-up must never affect the app.
      }
    };
    try {
      if (typeof requestIdleCallback === "function") {
        requestIdleCallback(run, { timeout: 1000 });
      } else {
        setTimeout(run, 500);
      }
    } catch {
      // Ignore idle scheduling failures.
    }
  };
  Promise.resolve(sw.ready).then(
    () => {
      if (sw.controller) warm();
      else sw.addEventListener("controllerchange", warm, { once: true });
    },
    () => undefined,
  );
}

export function clearLondonWarmupForTests(): void {
  warmPromise = null;
  scheduled = false;
}
