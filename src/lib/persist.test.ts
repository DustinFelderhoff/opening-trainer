import { afterEach, describe, expect, it, vi } from "vitest";
import { ensurePersisted, resetPersistCacheForTests } from "./persist";

afterEach(() => {
  resetPersistCacheForTests();
  vi.unstubAllGlobals();
});

describe("storage persistence request", () => {
  it("requests persist once, caches the result, and reports persisted", async () => {
    const persist = vi.fn(async () => true);
    const persisted = vi.fn(async () => true);
    vi.stubGlobal("navigator", { storage: { persist, persisted } });
    const first = await ensurePersisted();
    const second = await ensurePersisted();
    expect(first).toEqual({ supported: true, persisted: true, requested: false });
    expect(second).toEqual(first);
    expect(persist).toHaveBeenCalledTimes(0);
  });

  it("asks once when not yet persisted and does not nag on later loads", async () => {
    const persist = vi.fn(async () => false);
    const persisted = vi.fn(async () => false);
    const memory = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => memory.set(key, value),
    });
    vi.stubGlobal("navigator", { storage: { persist, persisted } });
    const first = await ensurePersisted();
    expect(first).toEqual({ supported: true, persisted: false, requested: true });
    expect(persist).toHaveBeenCalledTimes(1);
    resetPersistCacheForTests();
    const second = await ensurePersisted();
    expect(second).toEqual({ supported: true, persisted: false, requested: true });
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it("handles browsers without StorageManager", async () => {
    vi.stubGlobal("navigator", {});
    expect(await ensurePersisted()).toEqual({
      supported: false,
      persisted: false,
      requested: false,
    });
  });
});
