import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkForAppUpdate,
  clearAppCache,
  formatLastChecked,
  readLastChecked,
  writeLastChecked,
} from "./appUpdate";

const store = vi.hoisted(() => ({
  getMetaValue: vi.fn(),
  setMetaValue: vi.fn(),
}));
vi.mock("./storage", () => ({
  getMetaValue: store.getMetaValue,
  setMetaValue: store.setMetaValue,
}));

function worker(state = "installing") {
  const listeners = new Map<string, Array<() => void>>();
  return {
    state,
    addEventListener(type: string, listener: () => void) {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    },
    emit(type: string) {
      for (const listener of listeners.get(type) ?? []) listener();
    },
  };
}

function stubServiceWorker(options: {
  onLine?: boolean;
  controller?: unknown;
  registration?: unknown;
  update?: () => Promise<unknown>;
}) {
  const update = vi.fn(options.update ?? (async () => undefined));
  const registration =
    options.registration === null
      ? null
      : {
          waiting: null as ReturnType<typeof worker> | null,
          installing: null as ReturnType<typeof worker> | null,
          ...(options.registration as object | undefined),
          update,
        };
  const getRegistration = vi.fn(async () => registration);
  vi.stubGlobal("navigator", {
    onLine: options.onLine ?? true,
    serviceWorker: {
      controller: "controller" in options ? options.controller : {},
      getRegistration,
    },
  });
  return { getRegistration, update, registration };
}

beforeEach(() => {
  store.getMetaValue.mockReset().mockResolvedValue(undefined);
  store.setMetaValue.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("checkForAppUpdate", () => {
  it("maps unavailable serviceWorker to offline and records the check", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    await expect(checkForAppUpdate()).resolves.toBe("offline");
    expect(store.setMetaValue).toHaveBeenCalledTimes(1);
  });

  it("returns offline immediately when navigator.onLine is false and records the attempt", async () => {
    const h = stubServiceWorker({ onLine: false });
    await expect(checkForAppUpdate()).resolves.toBe("offline");
    expect(h.getRegistration).not.toHaveBeenCalled();
    expect(store.setMetaValue).toHaveBeenCalledWith(
      "updateLastCheckedAt",
      expect.any(Number),
    );
  });

  it("maps missing registration to offline and records the check", async () => {
    stubServiceWorker({ registration: null });
    await expect(checkForAppUpdate()).resolves.toBe("offline");
    expect(store.setMetaValue).toHaveBeenCalledTimes(1);
  });

  it("returns ready for a waiting worker and records the check", async () => {
    const h = stubServiceWorker({});
    (h.registration as { waiting: unknown }).waiting = worker("installed");
    await expect(checkForAppUpdate()).resolves.toBe("ready");
    expect(store.setMetaValue).toHaveBeenCalledWith(
      "updateLastCheckedAt",
      expect.any(Number),
    );
  });

  it("returns current when update resolves with no waiting or installing worker", async () => {
    const h = stubServiceWorker({});
    await expect(checkForAppUpdate()).resolves.toBe("current");
    expect(h.update).toHaveBeenCalledTimes(1);
    expect(store.setMetaValue).toHaveBeenCalledTimes(1);
  });

  it("returns offline when registration.update rejects and still records the attempt", async () => {
    stubServiceWorker({ update: async () => Promise.reject(new Error("offline")) });
    await expect(checkForAppUpdate()).resolves.toBe("offline");
    expect(store.setMetaValue).toHaveBeenCalledTimes(1);
  });

  it("waits for an installing worker to become installed and returns ready with a controller", async () => {
    const installing = worker("installing");
    const h = stubServiceWorker({
      controller: {},
      registration: { installing },
    });
    const promise = checkForAppUpdate();
    await Promise.resolve();
    await Promise.resolve();
    installing.state = "installed";
    installing.emit("statechange");
    await expect(promise).resolves.toBe("ready");
    expect((h.registration as { update: unknown }).update).toBeDefined();
    expect(store.setMetaValue).toHaveBeenCalledTimes(1);
  });

  it("returns ready when autoUpdate activates the installing worker before an installed event", async () => {
    const installing = worker("installing");
    stubServiceWorker({
      controller: {},
      registration: { installing },
    });
    const promise = checkForAppUpdate();
    await Promise.resolve();
    await Promise.resolve();
    installing.state = "activated";
    installing.emit("statechange");
    await expect(promise).resolves.toBe("ready");
    expect(store.setMetaValue).toHaveBeenCalledTimes(1);
  });

  it("returns current when an installing worker installs or activates without a controller", async () => {
    const installed = worker("installed");
    stubServiceWorker({ controller: null, registration: { installing: installed } });
    await expect(checkForAppUpdate()).resolves.toBe("current");

    const activated = worker("activated");
    stubServiceWorker({ controller: null, registration: { installing: activated } });
    await expect(checkForAppUpdate()).resolves.toBe("current");
  });
});

describe("last-checked metadata and formatting", () => {
  it("reads valid numeric metadata and rejects invalid or failed reads", async () => {
    const ms = Date.UTC(2026, 11, 24, 12, 0, 0);
    store.getMetaValue.mockResolvedValueOnce(ms);
    await expect(readLastChecked()).resolves.toBe(ms);
    store.getMetaValue.mockResolvedValueOnce("bad");
    await expect(readLastChecked()).resolves.toBeNull();
    store.getMetaValue.mockResolvedValueOnce(-1);
    await expect(readLastChecked()).resolves.toBeNull();
    store.getMetaValue.mockRejectedValueOnce(new Error("idb"));
    await expect(readLastChecked()).resolves.toBeNull();
    expect(store.getMetaValue).toHaveBeenCalledWith("updateLastCheckedAt");
  });

  it("writes best-effort metadata and swallows failures", async () => {
    await writeLastChecked(12345);
    expect(store.setMetaValue).toHaveBeenCalledWith("updateLastCheckedAt", 12345);
    store.setMetaValue.mockRejectedValueOnce(new Error("idb"));
    await expect(writeLastChecked(999)).resolves.toBeUndefined();
  });

  it("formats local timestamps and never-checked sentinels", () => {
    const ms = Date.UTC(2026, 11, 24, 12, 0, 0);
    expect(formatLastChecked(ms)).toBe(new Date(ms).toLocaleString());
    expect(formatLastChecked(null)).toBe("Never checked");
    expect(formatLastChecked(0)).toBe("Never checked");
    expect(formatLastChecked(-5)).toBe("Never checked");
    expect(formatLastChecked(Number.NaN)).toBe("Never checked");
  });
});

describe("clearAppCache", () => {
  it("unregisters all workers and deletes all Cache Storage keys without touching progress stores", async () => {
    const unregister = [vi.fn(async () => true), vi.fn(async () => true)];
    vi.stubGlobal("navigator", {
      serviceWorker: {
        getRegistrations: vi.fn(async () => [
          { unregister: unregister[0] },
          { unregister: unregister[1] },
        ]),
      },
    });
    const del = vi.fn(async (_key: string) => true);
    vi.stubGlobal("caches", {
      keys: vi.fn(async () => ["openings-a", "openings-b"]),
      delete: del,
    });
    const deleteDatabase = vi.fn();
    vi.stubGlobal("indexedDB", { deleteDatabase });
    const clear = vi.fn();
    vi.stubGlobal("localStorage", { clear });

    await expect(clearAppCache()).resolves.toBe(true);
    expect(unregister[0]).toHaveBeenCalledTimes(1);
    expect(unregister[1]).toHaveBeenCalledTimes(1);
    expect(del).toHaveBeenCalledWith("openings-a");
    expect(del).toHaveBeenCalledWith("openings-b");
    expect(deleteDatabase).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
  });

  it("returns false without throwing when unregister or cache deletion rejects", async () => {
    vi.stubGlobal("navigator", {
      serviceWorker: {
        getRegistrations: vi.fn(async () => [
          { unregister: vi.fn(async () => Promise.reject(new Error("sw"))) },
        ]),
      },
    });
    vi.stubGlobal("caches", { keys: vi.fn(async () => []), delete: vi.fn() });
    await expect(clearAppCache()).resolves.toBe(false);

    vi.stubGlobal("navigator", {
      serviceWorker: { getRegistrations: vi.fn(async () => []) },
    });
    vi.stubGlobal("caches", {
      keys: vi.fn(async () => ["x"]),
      delete: vi.fn(async () => Promise.reject(new Error("quota"))),
    });
    await expect(clearAppCache()).resolves.toBe(false);
  });
});
