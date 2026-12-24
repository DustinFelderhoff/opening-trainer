import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearLondonWarmupForTests,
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

afterEach(() => clearLondonWarmupForTests());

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
