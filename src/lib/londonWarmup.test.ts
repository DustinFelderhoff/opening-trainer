import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearLondonWarmupForTests,
  scheduleLondonWarmup,
  warmLondonCache,
} from "./londonWarmup";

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

afterEach(() => {
  clearLondonWarmupForTests();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("warmLondonCache", () => {
  it("fetches every warm-up URL once and is idempotent on repeat calls", async () => {
    const fetchMock = vi.fn(async (_url: string) => new Response("ok"));
    const env = {
      fetch: fetchMock as unknown as typeof fetch,
      navigator: { onLine: true },
      baseUrl: BASE,
    };
    const first = warmLondonCache(URLS, env);
    const second = warmLondonCache(URLS, env);
    await expect(first).resolves.toBeUndefined();
    await expect(second).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(URLS.length);
    const called = fetchMock.mock.calls.map(([url]) => url);
    expect(called).toEqual(URLS.map((url) => new URL(url, BASE).href));
  });

  it("skips when offline and does not block a later online call", async () => {
    const fetchMock = vi.fn(async () => new Response("ok"));
    const offline = {
      fetch: fetchMock as unknown as typeof fetch,
      navigator: { onLine: false },
      baseUrl: BASE,
    };
    await expect(warmLondonCache(URLS, offline)).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();

    const online = { ...offline, navigator: { onLine: true } };
    await expect(warmLondonCache(URLS, online)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(URLS.length);
  });

  it("skips when the connection requests data saver", async () => {
    const fetchMock = vi.fn(async () => new Response("ok"));
    await expect(
      warmLondonCache(URLS, {
        fetch: fetchMock as unknown as typeof fetch,
        navigator: { onLine: true, connection: { saveData: true } },
        baseUrl: BASE,
      }),
    ).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("swallows rejected and synchronous fetch failures", async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url.endsWith("tree")) throw new Error("sync failure");
      return Promise.reject(new Error("offline failure"));
    });
    const env = {
      fetch: fetchMock as unknown as typeof fetch,
      navigator: { onLine: true },
      baseUrl: BASE,
    };
    await expect(warmLondonCache(URLS, env)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(URLS.length);
    // A settled failed attempt stays idempotent (no retry loop).
    await expect(warmLondonCache(URLS, env)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(URLS.length);
  });

  it("stores every warmed response in opening-trainer-london-v2", async () => {
    const puts: string[] = [];
    const open = vi.fn(async (_name: string) => ({
      put: vi.fn(async (url: string, _response: Response) => {
        puts.push(url);
      }),
    }));
    vi.stubGlobal("caches", { open });
    const fetchMock = vi.fn(async (_url: string) => new Response("ok"));
    const env = {
      fetch: fetchMock as unknown as typeof fetch,
      navigator: { onLine: true },
      baseUrl: BASE,
    };
    await expect(warmLondonCache(URLS, env)).resolves.toBeUndefined();
    expect(open).toHaveBeenCalledWith("opening-trainer-london-v2");
    expect(puts).toEqual(URLS.map((url) => new URL(url, BASE).href));
  });
});

describe("scheduleLondonWarmup", () => {
  it("starts warming immediately without waiting for service worker activation", () => {
    const addEventListener = vi.fn();
    vi.stubGlobal("navigator", {
      onLine: true,
      serviceWorker: {
        controller: null,
        ready: new Promise(() => {}),
        addEventListener,
      },
    });
    vi.stubGlobal("document", { baseURI: BASE });
    vi.stubGlobal("requestIdleCallback", vi.fn());
    const fetchMock = vi.fn(async (_url: string) => new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);

    scheduleLondonWarmup();
    expect(addEventListener).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalled();
  });

  it("never throws when navigator is unavailable", () => {
    vi.stubGlobal("navigator", undefined);
    expect(() => scheduleLondonWarmup()).not.toThrow();
  });
});
