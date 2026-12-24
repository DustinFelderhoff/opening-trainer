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
});

describe("scheduleLondonWarmup", () => {
  it("waits for idle and warms when a service worker already controls the page", async () => {
    const idleCallbacks: Array<() => void> = [];
    const requestIdleCallback = vi.fn((callback: () => void) => {
      idleCallbacks.push(callback);
      return 1;
    });
    const addEventListener = vi.fn();
    vi.stubGlobal("navigator", {
      onLine: true,
      serviceWorker: {
        controller: {},
        ready: Promise.resolve({}),
        addEventListener,
      },
    });
    vi.stubGlobal("document", { baseURI: BASE });
    vi.stubGlobal("requestIdleCallback", requestIdleCallback);
    const fetchMock = vi.fn(async (_url: string) => new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);

    scheduleLondonWarmup();
    expect(requestIdleCallback).not.toHaveBeenCalled();
    await Promise.resolve();
    await Promise.resolve();
    expect(addEventListener).not.toHaveBeenCalled();
    expect(requestIdleCallback).toHaveBeenCalledTimes(1);
    expect(requestIdleCallback).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 1000,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    idleCallbacks[0]();
    expect(fetchMock).toHaveBeenCalled();
  });

  it("waits for controllerchange when the page is not controlled yet", async () => {
    let changeHandler: (() => void) | undefined;
    const addEventListener = vi.fn((type: string, handler: () => void) => {
      if (type === "controllerchange") changeHandler = handler;
    });
    const requestIdleCallback = vi.fn(() => 1);
    vi.stubGlobal("navigator", {
      onLine: true,
      serviceWorker: {
        controller: null,
        ready: Promise.resolve({}),
        addEventListener,
      },
    });
    vi.stubGlobal("document", { baseURI: BASE });
    vi.stubGlobal("requestIdleCallback", requestIdleCallback);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("ok")));

    scheduleLondonWarmup();
    await Promise.resolve();
    await Promise.resolve();
    expect(addEventListener).toHaveBeenCalledWith(
      "controllerchange",
      expect.any(Function),
      { once: true },
    );
    expect(requestIdleCallback).not.toHaveBeenCalled();
    expect(changeHandler).toBeTypeOf("function");
    changeHandler?.();
    expect(requestIdleCallback).toHaveBeenCalledTimes(1);
  });

  it("falls back to setTimeout when requestIdleCallback is unavailable", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("navigator", {
      onLine: true,
      serviceWorker: {
        controller: {},
        ready: Promise.resolve({}),
        addEventListener: vi.fn(),
      },
    });
    vi.stubGlobal("document", { baseURI: BASE });
    vi.stubGlobal("requestIdleCallback", undefined);
    const fetchMock = vi.fn(async (_url: string) => new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);

    scheduleLondonWarmup();
    await Promise.resolve();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(499);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalled();
  });
});
