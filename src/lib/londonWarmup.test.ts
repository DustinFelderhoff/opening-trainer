import { afterEach, describe, expect, it, vi } from "vitest";
import { EXPLAIN_CACHE_NAME } from "./explainCache";
import { LONDON_CACHE_NAME } from "./londonCache";
import {
  clearLondonWarmupForTests,
  scheduleLondonWarmup,
  warmEngineCodeCache,
  warmExplainCache,
  warmLondonCache,
} from "./londonWarmup";

const ENGINE_URLS = [
  "assets/engine-x1.mjs",
  "assets/gateRunner-x2.mjs",
];

const EXPLAIN_URLS = [
  "assets/BoardThreat-x1.mjs",
  "assets/PuzzleIdea-x2.mjs",
  "assets/explainFeatures-x3.mjs",
  "assets/explainPrefs-x4.mjs",
];

const URLS = [
  "assets/LondonOpeningsEntry-abc.mjs",
  "assets/LondonTrainerScreen-def.mjs",
  "assets/londonAliases-ghi.mjs",
  "assets/londonSync-jkl.mjs",
  "assets/londonTree-mno.mjs",
  "content/london/tree",
  "content/london/patterns",
];
const BASE = "https://example.test/app/";
const HREFS = URLS.map((url) => new URL(url, BASE).href);

function assetResponse(
  url: string,
  options: { contentType?: string; status?: number; type?: string; body?: string } = {},
) {
  const contentType =
    options.contentType ??
    (url.endsWith(".mjs")
      ? "application/javascript"
      : "application/octet-stream");
  const response = new Response(
    options.body ?? (url.endsWith(".mjs") ? "export default 1;" : "{}"),
    {
      status: options.status ?? 200,
      headers: { "content-type": contentType },
    },
  );
  Object.defineProperty(response, "type", { value: options.type ?? "basic" });
  return response;
}

function fakeCache() {
  const entries = new Map<string, Response>();
  const url = (request: string | { url: string }) =>
    typeof request === "string" ? request : request.url;
  const cache = {
    entries,
    keys: vi.fn(async () => [...entries.keys()].map((key) => ({ url: key }))),
    match: vi.fn(async (request: string | { url: string }) =>
      entries.get(url(request)),
    ),
    put: vi.fn(async (request: string | { url: string }, response: Response) => {
      entries.set(url(request), response);
    }),
    delete: vi.fn(async (request: string | { url: string }) =>
      entries.delete(url(request)),
    ),
  };
  return cache;
}

function stubCaches(
  cache: ReturnType<typeof fakeCache>,
  expectedName: string = LONDON_CACHE_NAME,
) {
  const open = vi.fn(async (name: string) => {
    expect(name).toBe(expectedName);
    return cache;
  });
  const del = vi.fn(async (_name: string) => true);
  vi.stubGlobal("caches", { open, delete: del });
  return { open, delete: del };
}

function withEnv(navigator: { onLine?: boolean; connection?: { saveData?: boolean } }) {
  return { navigator, baseUrl: BASE };
}

afterEach(() => {
  clearLondonWarmupForTests();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("warmLondonCache", () => {
  it("fetches every warm-up URL once and is idempotent on repeat calls", async () => {
    const fetchMock = vi.fn(async (url: string) => assetResponse(url));
    const env = {
      ...withEnv({ onLine: true }),
      fetch: fetchMock as unknown as typeof fetch,
    };
    const first = warmLondonCache(URLS, env);
    const second = warmLondonCache(URLS, env);
    await expect(first).resolves.toBeUndefined();
    await expect(second).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(URLS.length);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(HREFS);
  });

  it("skips when offline and does not block a later online call", async () => {
    const fetchMock = vi.fn(async (url: string) => assetResponse(url));
    const offline = {
      ...withEnv({ onLine: false }),
      fetch: fetchMock as unknown as typeof fetch,
    };
    await expect(warmLondonCache(URLS, offline)).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();

    const online = { ...offline, navigator: { onLine: true } };
    await expect(warmLondonCache(URLS, online)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(URLS.length);
  });

  it("skips data-saver before opening the cache or fetching", async () => {
    const cache = fakeCache();
    const storage = stubCaches(cache);
    const fetchMock = vi.fn(async (url: string) => assetResponse(url));
    await expect(
      warmLondonCache(URLS, {
        ...withEnv({ onLine: true, connection: { saveData: true } }),
        fetch: fetchMock as unknown as typeof fetch,
      }),
    ).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(storage.open).not.toHaveBeenCalled();
  });

  it("swallows rejected and synchronous fetch failures", async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url.endsWith("tree")) throw new Error("sync failure");
      return Promise.reject(new Error("offline failure"));
    });
    const env = {
      ...withEnv({ onLine: true }),
      fetch: fetchMock as unknown as typeof fetch,
    };
    await expect(warmLondonCache(URLS, env)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(URLS.length);
  });

  it("accepts octet-stream content as JSON, stores it and purges legacy caches", async () => {
    const cache = fakeCache();
    const storage = stubCaches(cache);
    const fetchMock = vi.fn(async (url: string) => assetResponse(url));
    await expect(
      warmLondonCache(URLS, {
        ...withEnv({ onLine: true }),
        fetch: fetchMock as unknown as typeof fetch,
      }),
    ).resolves.toBeUndefined();
    expect(storage.open).toHaveBeenCalledWith(LONDON_CACHE_NAME);
    expect(storage.delete.mock.calls.map(([name]) => name)).toEqual([
      "opening-trainer-london-v1",
      "opening-trainer-london-chunks-v1",
    ]);
    expect([...cache.entries.keys()].sort()).toEqual([...HREFS].sort());
    const treeHref = HREFS.find((href) => href.endsWith("/tree"))!;
    const storedTree = cache.entries.get(treeHref)!;
    expect(storedTree.headers.get("content-type")).toBe("application/octet-stream");
    expect(JSON.parse(await storedTree.text())).toEqual({});
  });

  it("rejects non-ok, SPA HTML, opaque and placeholder responses and purges poisoned keys", async () => {
    const cache = fakeCache();
    stubCaches(cache);
    cache.entries.set(HREFS[0], assetResponse(HREFS[0], { contentType: "text/html" }));
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("londonSync")) {
        return assetResponse(url, { status: 404, body: "missing" });
      }
      if (url.includes("londonTree") || url.endsWith("/tree")) {
        return assetResponse(url, { contentType: "text/html", body: "<html>" });
      }
      if (url.includes("LondonTrainerScreen")) {
        return assetResponse(url, { type: "opaque" });
      }
      return assetResponse(url);
    });
    await expect(
      warmLondonCache([...URLS, "@@LONDON_CHUNK_URLS@@"], {
        ...withEnv({ onLine: true }),
        fetch: fetchMock as unknown as typeof fetch,
      }),
    ).resolves.toBeUndefined();
    for (const href of HREFS) {
      const name = href.slice(BASE.length);
      const shouldCache =
        name.includes("LondonOpeningsEntry") ||
        name.includes("londonAliases") ||
        name.includes("content/london/patterns");
      expect(cache.entries.has(href), href).toBe(shouldCache);
    }
    expect(fetchMock).toHaveBeenCalledTimes(URLS.length);
    expect(
      fetchMock.mock.calls.some(([url]) => url.includes("@@")),
    ).toBe(false);
  });

  it("does not cache a 404 or opaque response even when the content type matches", async () => {
    const cache = fakeCache();
    stubCaches(cache);
    const fetchMock = vi.fn(async (url: string) =>
      url.includes("Tree")
        ? assetResponse(url, { status: 500, contentType: "application/javascript" })
        : assetResponse(url, { type: "opaque" }),
    );
    await warmLondonCache(URLS, {
      ...withEnv({ onLine: true }),
      fetch: fetchMock as unknown as typeof fetch,
    });
    expect(cache.entries.size).toBe(0);
  });

  it("rejects HTML-200 for chunks and content and purges poisoned entries", async () => {
    const cache = fakeCache();
    stubCaches(cache);
    const chunkHref = HREFS[0];
    const contentHref = HREFS.find((href) => href.endsWith("/tree"))!;
    cache.entries.set(chunkHref, assetResponse(chunkHref));
    cache.entries.set(contentHref, assetResponse(contentHref));
    const fetchMock = vi.fn(async (url: string) => {
      if (url === chunkHref || url === contentHref) {
        return assetResponse(url, {
          contentType: "text/html",
          body: "<!doctype html><html><body>shell</body></html>",
        });
      }
      return assetResponse(url);
    });
    await warmLondonCache(URLS, {
      ...withEnv({ onLine: true }),
      fetch: fetchMock as unknown as typeof fetch,
    });
    expect(cache.entries.has(chunkHref)).toBe(false);
    expect(cache.entries.has(contentHref)).toBe(false);
    expect(cache.entries.size).toBe(URLS.length - 2);
  });

  it("keeps valid existing entries when a fresh response is non-ok or non-HTML wrong type", async () => {
    const cache = fakeCache();
    stubCaches(cache);
    const chunkHref = HREFS[0];
    const contentHref = HREFS.find((href) => href.endsWith("/tree"))!;
    const existingChunk = assetResponse(chunkHref);
    const existingContent = assetResponse(contentHref);
    cache.entries.set(chunkHref, existingChunk);
    cache.entries.set(contentHref, existingContent);
    const fetchMock = vi.fn(async (url: string) => {
      if (url === chunkHref) {
        return assetResponse(url, {
          contentType: "text/plain",
          body: "not javascript",
        });
      }
      if (url === contentHref) {
        return assetResponse(url, { status: 404, body: "missing" });
      }
      return assetResponse(url);
    });
    await warmLondonCache(URLS, {
      ...withEnv({ onLine: true }),
      fetch: fetchMock as unknown as typeof fetch,
    });
    expect(cache.entries.get(chunkHref)).toBe(existingChunk);
    expect(cache.entries.get(contentHref)).toBe(existingContent);
  });

  it("prunes cached London chunk keys that are not in the current warm list", async () => {
    const cache = fakeCache();
    stubCaches(cache);
    const staleHref = new URL("assets/LondonTrainerScreen-old.mjs", BASE).href;
    cache.entries.set(staleHref, assetResponse(staleHref));
    const fetchMock = vi.fn(async (url: string) => assetResponse(url));
    await warmLondonCache(URLS, {
      ...withEnv({ onLine: true }),
      fetch: fetchMock as unknown as typeof fetch,
    });
    expect(cache.entries.has(staleHref)).toBe(false);
    expect(cache.entries.size).toBe(URLS.length);
  });

  it("still fetches everything and resolves when caches.open rejects", async () => {
    const open = vi.fn(async () => {
      throw new Error("cache unavailable");
    });
    const del = vi.fn(async () => true);
    vi.stubGlobal("caches", { open, delete: del });
    const fetchMock = vi.fn(async (url: string) => assetResponse(url));
    await expect(
      warmLondonCache(URLS, {
        ...withEnv({ onLine: true }),
        fetch: fetchMock as unknown as typeof fetch,
      }),
    ).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(URLS.length);
  });

  it("does not memoise a partial failure and retries the failed URL", async () => {
    const cache = fakeCache();
    stubCaches(cache);
    let failedOnce = false;
    const failingHref = HREFS.find((href) => href.includes("londonSync"))!;
    const fetchMock = vi.fn(async (url: string) => {
      if (url === failingHref && !failedOnce) {
        failedOnce = true;
        throw new Error("flaky network");
      }
      return assetResponse(url);
    });
    const env = {
      ...withEnv({ onLine: true }),
      fetch: fetchMock as unknown as typeof fetch,
    };
    await warmLondonCache(URLS, env);
    expect(cache.entries.has(failingHref)).toBe(false);
    expect(cache.entries.size).toBe(URLS.length - 1);
    await expect(warmLondonCache(URLS, env)).resolves.toBeUndefined();
    expect(cache.entries.size).toBe(URLS.length);
    expect(fetchMock).toHaveBeenCalledTimes(URLS.length * 2);
  });

  it("lets other URLs store when one cache.put rejects and retries on a later call", async () => {
    const cache = fakeCache();
    stubCaches(cache);
    const target = HREFS.find((href) => href.includes("LondonTrainerScreen"))!;
    const originalPut = cache.put.getMockImplementation()!;
    let rejectedOnce = false;
    cache.put.mockImplementation(async (request, response) => {
      const href = typeof request === "string" ? request : request.url;
      if (href === target && !rejectedOnce) {
        rejectedOnce = true;
        throw new Error("quota");
      }
      return originalPut(request, response);
    });
    const fetchMock = vi.fn(async (url: string) => assetResponse(url));
    const env = {
      ...withEnv({ onLine: true }),
      fetch: fetchMock as unknown as typeof fetch,
    };
    await warmLondonCache(URLS, env);
    expect(cache.entries.has(target)).toBe(false);
    expect(cache.entries.size).toBe(URLS.length - 1);
    await warmLondonCache(URLS, env);
    expect(cache.entries.has(target)).toBe(true);
    expect(cache.entries.size).toBe(URLS.length);
  });
});

describe("warmExplainCache", () => {
  it("stores every explain .mjs chunk in the explain runtime cache and skips placeholders", async () => {
    const cache = fakeCache();
    const storage = stubCaches(cache, EXPLAIN_CACHE_NAME);
    const fetchMock = vi.fn(async (url: string) => assetResponse(url));
    await expect(
      warmExplainCache([...EXPLAIN_URLS, "@@EXPLAIN_CHUNK_URLS@@"], {
        ...withEnv({ onLine: true }),
        fetch: fetchMock as unknown as typeof fetch,
      }),
    ).resolves.toBeUndefined();
    expect(storage.open).toHaveBeenCalledWith(EXPLAIN_CACHE_NAME);
    expect(fetchMock).toHaveBeenCalledTimes(EXPLAIN_URLS.length);
    expect([...cache.entries.keys()].sort()).toEqual(
      EXPLAIN_URLS.map((url) => new URL(url, BASE).href).sort(),
    );
  });

  it("skips explain warm-up offline, on data-saver and for unresolved placeholders", async () => {
    const cache = fakeCache();
    const storage = stubCaches(cache, EXPLAIN_CACHE_NAME);
    const fetchMock = vi.fn(async (url: string) => assetResponse(url));
    await expect(
      warmExplainCache(EXPLAIN_URLS, {
        ...withEnv({ onLine: false }),
        fetch: fetchMock as unknown as typeof fetch,
      }),
    ).resolves.toBeUndefined();
    await expect(
      warmExplainCache(EXPLAIN_URLS, {
        ...withEnv({ onLine: true, connection: { saveData: true } }),
        fetch: fetchMock as unknown as typeof fetch,
      }),
    ).resolves.toBeUndefined();
    await expect(
      warmExplainCache(["@@EXPLAIN_CHUNK_URLS@@"], {
        ...withEnv({ onLine: true }),
        fetch: fetchMock as unknown as typeof fetch,
      }),
    ).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(storage.open).not.toHaveBeenCalled();
  });

  it("calls the stored fetch unbound instead of as an env method", async () => {
    const cache = fakeCache();
    stubCaches(cache, EXPLAIN_CACHE_NAME);
    const receivers: unknown[] = [];
    function strictFetch(this: unknown, url: string) {
      receivers.push(this);
      if (this !== undefined && this !== globalThis) {
        throw new TypeError("Illegal invocation");
      }
      return Promise.resolve(assetResponse(url));
    }
    await expect(
      warmExplainCache(EXPLAIN_URLS, {
        ...withEnv({ onLine: true }),
        fetch: strictFetch as unknown as typeof fetch,
      }),
    ).resolves.toBeUndefined();
    expect(receivers).toEqual(EXPLAIN_URLS.map(() => undefined));
    expect(cache.entries.size).toBe(EXPLAIN_URLS.length);
  });

  it("rejects non-script, non-ok and opaque responses, prunes stale keys and retries", async () => {
    const cache = fakeCache();
    stubCaches(cache, EXPLAIN_CACHE_NAME);
    const staleHref = new URL("assets/BoardThreat-old.mjs", BASE).href;
    cache.entries.set(staleHref, assetResponse(staleHref));
    let failOnce = true;
    const fetchMock = vi.fn(async (url: string) => {
      if (failOnce) {
        if (url.includes("BoardThreat")) {
          return assetResponse(url, {
            contentType: "text/html",
            body: "<!doctype html><html></html>",
          });
        }
        if (url.includes("PuzzleIdea")) {
          return assetResponse(url, { type: "opaque" });
        }
        if (url.includes("explainPrefs")) {
          return assetResponse(url, { status: 404, body: "missing" });
        }
      }
      return assetResponse(url);
    });
    const env = {
      ...withEnv({ onLine: true }),
      fetch: fetchMock as unknown as typeof fetch,
    };
    await warmExplainCache(EXPLAIN_URLS, env);
    expect(cache.entries.has(staleHref)).toBe(false);
    const hrefs = EXPLAIN_URLS.map((url) => new URL(url, BASE).href);
    expect(cache.entries.has(hrefs[0])).toBe(false);
    expect(cache.entries.has(hrefs[1])).toBe(false);
    expect(cache.entries.has(hrefs[2])).toBe(true);
    expect(cache.entries.has(hrefs[3])).toBe(false);
    failOnce = false;
    await warmExplainCache(EXPLAIN_URLS, env);
    expect([...cache.entries.keys()].sort()).toEqual([...hrefs].sort());
  });
});

describe("warmEngineCodeCache", () => {
  it("warms engine and gateRunner .mjs chunks into the engine runtime cache", async () => {
    const cache = fakeCache();
    const storage = stubCaches(cache, "opening-trainer-engine-code-v1");
    const fetchMock = vi.fn(async (url: string) => assetResponse(url));
    await expect(
      warmEngineCodeCache([...ENGINE_URLS, "@@ENGINE_CHUNK_URLS@@"], {
        ...withEnv({ onLine: true }),
        fetch: fetchMock as unknown as typeof fetch,
      }),
    ).resolves.toBeUndefined();
    expect(storage.open).toHaveBeenCalledWith(
      "opening-trainer-engine-code-v1",
    );
    expect(fetchMock).toHaveBeenCalledTimes(ENGINE_URLS.length);
    expect([...cache.entries.keys()].sort()).toEqual(
      ENGINE_URLS.map((url) => new URL(url, BASE).href).sort(),
    );
  });

  it("skips offline, on data-saver, for placeholders and rejects non-script responses", async () => {
    const cache = fakeCache();
    const storage = stubCaches(cache, "opening-trainer-engine-code-v1");
    const fetchMock = vi.fn(async (url: string) => assetResponse(url));
    await warmEngineCodeCache(ENGINE_URLS, {
      ...withEnv({ onLine: false }),
      fetch: fetchMock as unknown as typeof fetch,
    });
    await warmEngineCodeCache(ENGINE_URLS, {
      ...withEnv({ onLine: true, connection: { saveData: true } }),
      fetch: fetchMock as unknown as typeof fetch,
    });
    await warmEngineCodeCache(["@@ENGINE_CHUNK_URLS@@"], {
      ...withEnv({ onLine: true }),
      fetch: fetchMock as unknown as typeof fetch,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(storage.open).not.toHaveBeenCalled();

    const badFetch = vi.fn(async (url: string) =>
      assetResponse(url, { contentType: "text/html", body: "<html>" }),
    );
    await warmEngineCodeCache(ENGINE_URLS, {
      ...withEnv({ onLine: true }),
      fetch: badFetch as unknown as typeof fetch,
    });
    expect(cache.entries.size).toBe(0);
  });
});

describe("scheduleLondonWarmup", () => {
  function stubPage(readyState: string) {
    const listeners: Record<string, Array<() => void>> = {};
    const window = {
      addEventListener: vi.fn(
        (type: string, handler: () => void, options?: { once?: boolean }) => {
          void options;
          (listeners[type] ??= []).push(handler);
        },
      ),
    };
    vi.stubGlobal("window", window);
    vi.stubGlobal("document", { readyState, baseURI: BASE });
    return { window, listeners };
  }

  it("waits for load and then requestIdleCallback with a 1500ms cap", () => {
    const { window, listeners } = stubPage("interactive");
    const idleCallbacks: Array<() => void> = [];
    const requestIdleCallback = vi.fn((callback: () => void) => {
      idleCallbacks.push(callback);
      return 1;
    });
    vi.stubGlobal("requestIdleCallback", requestIdleCallback);
    vi.stubGlobal("navigator", { onLine: true });
    const fetchMock = vi.fn(async (url: string) => assetResponse(url));
    vi.stubGlobal("fetch", fetchMock);

    scheduleLondonWarmup();
    expect(window.addEventListener).toHaveBeenCalledWith(
      "online",
      expect.any(Function),
      { once: true },
    );
    expect(window.addEventListener).toHaveBeenCalledWith(
      "load",
      expect.any(Function),
      { once: true },
    );
    expect(requestIdleCallback).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    listeners.load[0]();
    expect(requestIdleCallback).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 1500,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    idleCallbacks[0]();
    expect(fetchMock).toHaveBeenCalled();
  });

  it("schedules immediately when document.readyState is already complete", () => {
    const { window, listeners } = stubPage("complete");
    const idleCallbacks: Array<() => void> = [];
    const requestIdleCallback = vi.fn((callback: () => void) => {
      idleCallbacks.push(callback);
      return 1;
    });
    vi.stubGlobal("requestIdleCallback", requestIdleCallback);
    vi.stubGlobal("navigator", { onLine: true });
    const fetchMock = vi.fn(async (url: string) => assetResponse(url));
    vi.stubGlobal("fetch", fetchMock);
    scheduleLondonWarmup();
    expect(window.addEventListener).not.toHaveBeenCalledWith(
      "load",
      expect.any(Function),
      expect.anything(),
    );
    expect(listeners.load).toBeUndefined();
    expect(requestIdleCallback).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 1500,
    });
    idleCallbacks[0]();
    expect(fetchMock).toHaveBeenCalled();
  });

  it("falls back to setTimeout when requestIdleCallback is unavailable", async () => {
    vi.useFakeTimers();
    const { listeners } = stubPage("complete");
    vi.stubGlobal("requestIdleCallback", undefined);
    vi.stubGlobal("navigator", { onLine: true });
    const fetchMock = vi.fn(async (url: string) => assetResponse(url));
    vi.stubGlobal("fetch", fetchMock);

    scheduleLondonWarmup();
    expect(listeners.online).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(799);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalled();
  });

  it("retries once on the online event after a partial failure", async () => {
    const { listeners } = stubPage("complete");
    const idleCallbacks: Array<() => void> = [];
    vi.stubGlobal("requestIdleCallback", (callback: () => void) => {
      idleCallbacks.push(callback);
      return 1;
    });
    vi.stubGlobal("navigator", { onLine: true });
    const cache = fakeCache();
    stubCaches(cache);
    let failOnce = true;
    const fetchMock = vi.fn(async (url: string) => {
      if (failOnce) {
        failOnce = false;
        throw new Error("flaky");
      }
      return assetResponse(url);
    });
    vi.stubGlobal("fetch", fetchMock);

    scheduleLondonWarmup();
    expect(listeners.online).toHaveLength(1);
    idleCallbacks[0]();
    await new Promise((resolve) => setTimeout(resolve, 5));
    const firstCalls = fetchMock.mock.calls.length;
    expect(firstCalls).toBeGreaterThan(0);
    expect(cache.entries.size).toBe(firstCalls - 1);

    listeners.online[0]();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(fetchMock.mock.calls.length).toBe(firstCalls * 2);
    expect(cache.entries.size).toBe(firstCalls);
  });

  it("never throws when navigator is unavailable", () => {
    stubPage("complete");
    const requestIdleCallback = vi.fn(() => 1);
    vi.stubGlobal("requestIdleCallback", requestIdleCallback);
    vi.stubGlobal("navigator", undefined);
    expect(() => scheduleLondonWarmup()).not.toThrow();
  });
});
