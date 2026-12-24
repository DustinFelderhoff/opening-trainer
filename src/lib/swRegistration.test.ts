import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installPendingUpdate, registerServiceWorker } from "./swRegistration";

const meta = vi.hoisted(() => ({ writes: [] as Array<{ key: string; value: unknown }> }));
vi.mock("./storage", () => ({
  setMetaValue: vi.fn(async (key: string, value: unknown) => {
    meta.writes.push({ key, value });
  }),
}));

function worker(state = "installing") {
  const listeners = new Map<string, Array<() => void>>();
  return {
    state,
    postMessage: vi.fn(),
    addEventListener(type: string, listener: () => void) {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    },
    emit(type: string) {
      for (const listener of listeners.get(type) ?? []) listener();
    },
    count(type: string) {
      return (listeners.get(type) ?? []).length;
    },
  };
}

function registration(update = vi.fn(async () => undefined)) {
  const listeners = new Map<string, Array<() => void>>();
  return {
    installing: worker("installing") as ReturnType<typeof worker> | null,
    waiting: null as ReturnType<typeof worker> | null,
    active: null as ReturnType<typeof worker> | null,
    update,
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

type GetRegistrationOption =
  | { value: unknown }
  | { throws: Error }
  | { rejects: Error }
  | { deferred: true }
  | "pending";

function harness(
  options: {
    controller?: unknown;
    registerError?: Error;
    getRegistration?: GetRegistrationOption;
  } = {},
) {
  const events: string[] = [];
  const target = () => {
    const listeners = new Map<string, Array<() => void>>();
    return {
      addEventListener: (type: string, listener: () => void) => {
        const list = listeners.get(type) ?? [];
        list.push(listener);
        listeners.set(type, list);
      },
      emit(type: string) {
        for (const listener of [...(listeners.get(type) ?? [])]) listener();
      },
    };
  };
  const winTarget = target();
  const docTarget = target();
  const swTarget = target();
  const reload = vi.fn();
  const win = {
    ...winTarget,
    __openingTrainerUpdate: undefined as boolean | undefined,
    location: { reload },
    dispatchEvent: (event: Event) => {
      events.push(event.type);
      return true;
    },
  };
  const doc = {
    ...docTarget,
    visibilityState: "visible",
  };
  const reg = registration();
  const register = vi.fn(async () => {
    if (options.registerError) throw options.registerError;
    return reg;
  });
  const gr = options.getRegistration;
  let getRegistration: ReturnType<typeof vi.fn> | undefined;
  let resolveGetRegistration: ((value: unknown) => void) | undefined;
  if (gr === "pending") {
    getRegistration = vi.fn(() => new Promise(() => undefined));
  } else if (gr && "deferred" in gr) {
    const deferred = new Promise((resolve) => {
      resolveGetRegistration = resolve;
    });
    getRegistration = vi.fn(() => deferred);
  } else if (gr && "throws" in gr) {
    const error = gr.throws;
    getRegistration = vi.fn(() => {
      throw error;
    });
  } else if (gr && "rejects" in gr) {
    const error = gr.rejects;
    getRegistration = vi.fn(async () => {
      throw error;
    });
  } else if (gr && "value" in gr) {
    const value = gr.value;
    getRegistration = vi.fn(async () => value);
  }
  const sw = {
    controller: options.controller ?? null,
    register,
    ...(getRegistration ? { getRegistration } : {}),
    addEventListener: swTarget.addEventListener,
  };
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("navigator", { serviceWorker: sw });
  return {
    events,
    reg,
    register,
    getRegistration,
    resolveGetRegistration: (value: unknown) => resolveGetRegistration!(value),
    win,
    doc,
    reload,
    winTarget,
    swTarget,
    emitControllerChange: () => swTarget.emit("controllerchange"),
  };
}

async function flush() {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
}

beforeEach(() => {
  meta.writes.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("manual service-worker registration", () => {
  it("does nothing and never throws when serviceWorker is unavailable", () => {
    vi.stubGlobal("window", { location: { reload: vi.fn() } });
    vi.stubGlobal("navigator", {});
    expect(registerServiceWorker()).toBeNull();
  });

  it("registers ./sw.js with updateViaCache none, checks on launch, writes timestamp, and never prompts on first install", async () => {
    const h = harness({ controller: null });
    const controller = registerServiceWorker();
    expect(controller).not.toBeNull();
    expect(h.register).toHaveBeenCalledWith("./sw.js", {
      scope: "./",
      updateViaCache: "none",
    });
    await flush();
    expect(h.reg.update).toHaveBeenCalledTimes(1);
    expect(meta.writes).toEqual([
      { key: "updateLastCheckedAt", value: expect.any(Number) },
    ]);

    h.reg.emit("updatefound");
    h.reg.installing!.state = "installed";
    h.reg.installing!.emit("statechange");
    h.emitControllerChange();
    await flush();
    expect(h.win.__openingTrainerUpdate).toBeUndefined();
    expect(h.events).toEqual([]);
    expect(h.reload).not.toHaveBeenCalled();
    expect(h.reg.installing!.postMessage).not.toHaveBeenCalled();
  });

  it("never banners on first install when register resolves with an active worker before controllerchange", async () => {
    const h = harness({ controller: null });
    h.reg.active = worker("activated");
    h.reg.installing = null;
    registerServiceWorker();
    await flush();
    // Initial control acquisition for this brand-new install is not an update.
    h.emitControllerChange();
    expect(h.win.__openingTrainerUpdate).toBeUndefined();
    expect(h.events).toEqual([]);
    // A later update in the same long-lived document still reports.
    const updateWorker = worker("installing");
    h.reg.installing = updateWorker;
    h.reg.emit("updatefound");
    updateWorker.state = "installed";
    updateWorker.emit("statechange");
    expect(h.win.__openingTrainerUpdate).toBe(true);
    expect(h.events).toEqual(["opening-trainer:update-available"]);
  });

  it("snapshots an active registration before register and banners an update while never claimed", async () => {
    const existingActive = worker("activated");
    const existing = registration();
    existing.active = existingActive;
    existing.installing = null;
    const h = harness({
      controller: null,
      getRegistration: { value: existing },
    });
    expect(h.getRegistration).toBeDefined();
    h.reg.active = existingActive;
    h.reg.installing = null;
    const updateWorker = worker("installing");
    h.reg.update = vi.fn(async () => {
      // The post-register checkForUpdate() discovers the waiting update.
      h.reg.installing = updateWorker;
      h.reg.emit("updatefound");
      updateWorker.state = "installed";
      updateWorker.emit("statechange");
    });
    registerServiceWorker();
    expect(h.getRegistration!.mock.invocationCallOrder[0]).toBeLessThan(
      h.register.mock.invocationCallOrder[0],
    );
    await flush();
    // Page is uncontrolled and never gets a controllerchange: only the snapshot
    // can tell this is an update rather than a first install.
    expect(h.win.__openingTrainerUpdate).toBe(true);
    expect(h.events).toEqual(["opening-trainer:update-available"]);
  });

  it("banners when a late live snapshot resolves after updatefound on an uncontrolled returning visit", async () => {
    const h = harness({ controller: null, getRegistration: { deferred: true } });
    h.reg.active = worker("activated");
    h.reg.installing = null;
    registerServiceWorker();
    await flush();
    expect(h.win.__openingTrainerUpdate).toBeUndefined();

    const updateWorker = worker("installed");
    h.reg.installing = updateWorker;
    h.reg.emit("updatefound");
    updateWorker.emit("statechange");
    expect(h.win.__openingTrainerUpdate).toBeUndefined();

    h.resolveGetRegistration(h.reg);
    await flush();
    expect(h.win.__openingTrainerUpdate).toBe(true);
    expect(h.events).toEqual(["opening-trainer:update-available"]);
  });

  it("banners when a late snapshot resolves while an update is already waiting", async () => {
    const h = harness({ controller: null, getRegistration: { deferred: true } });
    h.reg.active = worker("activated");
    h.reg.installing = null;
    registerServiceWorker();
    await flush();

    const updateWorker = worker("installed");
    h.reg.installing = updateWorker;
    h.reg.emit("updatefound");
    h.reg.waiting = updateWorker;
    h.reg.installing = null;
    expect(h.win.__openingTrainerUpdate).toBeUndefined();

    h.resolveGetRegistration(h.reg);
    await flush();
    expect(h.win.__openingTrainerUpdate).toBe(true);
    expect(h.events).toEqual(["opening-trainer:update-available"]);
  });

  it("ignores a late live snapshot that exposes this document's own first-install worker", async () => {
    const h = harness({ controller: null, getRegistration: { deferred: true } });
    registerServiceWorker();
    await flush();
    const own = h.reg.installing!;
    own.state = "installed";
    h.reg.active = own;

    h.resolveGetRegistration(h.reg);
    await flush();
    expect(h.win.__openingTrainerUpdate).toBeUndefined();
    expect(h.events).toEqual([]);
    h.emitControllerChange();
    expect(h.win.__openingTrainerUpdate).toBeUndefined();
    expect(h.events).toEqual([]);
  });

  it("stays silent when register resolves with an active worker and the snapshot settles later", async () => {
    const h = harness({ controller: null, getRegistration: { deferred: true } });
    h.reg.active = worker("activated");
    h.reg.installing = null;
    registerServiceWorker();
    await flush();
    h.resolveGetRegistration(h.reg);
    await flush();
    h.emitControllerChange();
    expect(h.win.__openingTrainerUpdate).toBeUndefined();
    expect(h.events).toEqual([]);
  });

  it("stays silent when register resolves before installing is set and the late snapshot lands in the own installed window", async () => {
    const h = harness({ controller: null, getRegistration: { deferred: true } });
    h.reg.active = null;
    h.reg.installing = null;
    registerServiceWorker();
    await flush();
    // The initial worker is announced via updatefound, after register() resolved.
    const own = worker("installing");
    h.reg.installing = own;
    h.reg.emit("updatefound");
    own.state = "installed";
    h.reg.active = own;
    h.resolveGetRegistration(h.reg);
    await flush();
    own.emit("statechange");
    expect(h.win.__openingTrainerUpdate).toBeUndefined();
    expect(h.events).toEqual([]);

    h.emitControllerChange();
    expect(h.win.__openingTrainerUpdate).toBeUndefined();
    const later = worker("installed");
    h.reg.installing = later;
    h.reg.emit("updatefound");
    expect(h.win.__openingTrainerUpdate).toBe(true);
    expect(h.events).toEqual(["opening-trainer:update-available"]);
  });

  it("banners once with one statechange listener when the snapshot flips while the update is still installing", async () => {
    const h = harness({ controller: null, getRegistration: { deferred: true } });
    h.reg.active = worker("activated");
    h.reg.installing = null;
    registerServiceWorker();
    await flush();

    const updateWorker = worker("installing");
    h.reg.installing = updateWorker;
    h.reg.emit("updatefound");
    h.resolveGetRegistration(h.reg);
    await flush();
    expect(updateWorker.count("statechange")).toBe(1);
    expect(h.win.__openingTrainerUpdate).toBeUndefined();

    updateWorker.state = "installed";
    updateWorker.emit("statechange");
    updateWorker.emit("statechange");
    expect(updateWorker.count("statechange")).toBe(1);
    expect(h.win.__openingTrainerUpdate).toBe(true);
    expect(h.events).toEqual(["opening-trainer:update-available"]);
  });

  it("registers and checks for updates even if getRegistration never settles", async () => {
    const h = harness({ controller: null, getRegistration: "pending" });
    registerServiceWorker();
    expect(h.register).toHaveBeenCalledTimes(1);
    expect(h.getRegistration!.mock.invocationCallOrder[0]).toBeLessThan(
      h.register.mock.invocationCallOrder[0],
    );
    await flush();
    expect(h.reg.update).toHaveBeenCalledTimes(1);
    expect(meta.writes).toHaveLength(1);
    expect(h.win.__openingTrainerUpdate).toBeUndefined();
  });

  const getRegistrationFailures: Array<[string, GetRegistrationOption]> = [
    ["throws synchronously", { throws: new Error("blocked") }],
    ["rejects", { rejects: new Error("blocked") }],
    ["resolves null", { value: null }],
    ["resolves undefined", { value: undefined }],
  ];
  it.each(getRegistrationFailures)(
    "still registers and stays silent on first install when getRegistration %s",
    async (_label, getRegistration) => {
      const h = harness({ controller: null, getRegistration });
      h.reg.active = worker("activated");
      h.reg.installing = null;
      registerServiceWorker();
      expect(h.getRegistration!.mock.invocationCallOrder[0]).toBeLessThan(
        h.register.mock.invocationCallOrder[0],
      );
      await flush();
      expect(h.reg.update).toHaveBeenCalledTimes(1);
      expect(meta.writes).toHaveLength(1);
      // First install claim from this registration's own worker is not an update.
      h.emitControllerChange();
      expect(h.win.__openingTrainerUpdate).toBeUndefined();
      expect(h.events).toEqual([]);
    },
  );

  it("reports an update later in the same first-install document (long-lived page)", async () => {
    const h = harness({ controller: null });
    registerServiceWorker();
    await flush();
    // First install claims this document: still no banner.
    h.emitControllerChange();
    expect(h.win.__openingTrainerUpdate).toBeUndefined();
    expect(h.events).toEqual([]);

    const updateWorker = worker("installing");
    h.reg.installing = updateWorker;
    h.reg.emit("updatefound");
    updateWorker.state = "installed";
    updateWorker.emit("statechange");
    expect(h.win.__openingTrainerUpdate).toBe(true);
    expect(h.events).toEqual(["opening-trainer:update-available"]);
  });

  it("reports an update when the registration has an active worker but controller was initially null", async () => {
    const h = harness({ controller: null });
    h.reg.active = worker("activated");
    registerServiceWorker();
    await flush();
    const updateWorker = worker("installing");
    h.reg.installing = updateWorker;
    h.reg.emit("updatefound");
    updateWorker.state = "installed";
    updateWorker.emit("statechange");
    expect(h.win.__openingTrainerUpdate).toBe(true);
    expect(h.events).toEqual(["opening-trainer:update-available"]);
  });

  it("prompts on a waiting update found, skips waiting on accept, and reloads once on controllerchange", async () => {
    const h = harness({ controller: {} });
    const controller = registerServiceWorker();
    await flush();
    const newWorker = h.reg.installing!;
    h.reg.emit("updatefound");
    newWorker.state = "installed";
    h.reg.waiting = newWorker;
    newWorker.emit("statechange");
    expect(h.win.__openingTrainerUpdate).toBe(true);
    expect(h.events).toEqual(["opening-trainer:update-available"]);
    expect(h.reload).not.toHaveBeenCalled();
    controller!.acceptUpdate();
    expect(newWorker.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
    expect(h.reload).not.toHaveBeenCalled();
    h.emitControllerChange();
    h.emitControllerChange();
    expect(h.reload).toHaveBeenCalledTimes(1);
  });

  it("installPendingUpdate posts SKIP_WAITING for a waiting worker and reloads once via controllerchange", async () => {
    const h = harness({ controller: {} });
    registerServiceWorker();
    await flush();
    const newWorker = worker("installed");
    h.reg.waiting = newWorker;
    installPendingUpdate();
    expect(newWorker.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
    expect(h.reload).not.toHaveBeenCalled();
    h.emitControllerChange();
    h.emitControllerChange();
    expect(h.reload).toHaveBeenCalledTimes(1);
  });

  it("installPendingUpdate reloads immediately when no worker is waiting", async () => {
    const h = harness({ controller: {} });
    registerServiceWorker();
    await flush();
    installPendingUpdate();
    installPendingUpdate();
    expect(h.reload).toHaveBeenCalledTimes(1);
  });

  it("installPendingUpdate falls back to reload when no controller was registered", () => {
    const reload = vi.fn();
    vi.stubGlobal("window", { location: { reload } });
    vi.stubGlobal("navigator", {});
    registerServiceWorker();
    installPendingUpdate();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("prompts when a controlled page's controller changes and reloads once when accepted", async () => {
    const h = harness({ controller: {} });
    const controller = registerServiceWorker();
    await flush();
    h.emitControllerChange();
    expect(h.win.__openingTrainerUpdate).toBe(true);
    expect(h.events).toEqual(["opening-trainer:update-available"]);
    expect(h.reload).not.toHaveBeenCalled();
    controller!.acceptUpdate();
    expect(h.reload).toHaveBeenCalledTimes(1);
    controller!.acceptUpdate();
    h.emitControllerChange();
    expect(h.reload).toHaveBeenCalledTimes(1);
  });

  it("throttles automatic checks and writes updateLastCheckedAt after success or rejection", async () => {
    vi.useFakeTimers();
    const h = harness({ controller: {} });
    registerServiceWorker();
    await flush();
    expect(h.reg.update).toHaveBeenCalledTimes(1);
    expect(meta.writes).toHaveLength(1);

    h.doc.visibilityState = "visible";
    h.doc.emit("visibilitychange");
    h.winTarget.emit("focus");
    h.winTarget.emit("pageshow");
    await flush();
    expect(h.reg.update).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(5001);
    h.doc.visibilityState = "visible";
    h.doc.emit("visibilitychange");
    await flush();
    expect(h.reg.update).toHaveBeenCalledTimes(2);
    expect(meta.writes).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(5001);
    h.reg.update.mockRejectedValueOnce(new Error("offline"));
    h.winTarget.emit("focus");
    await flush();
    expect(h.reg.update).toHaveBeenCalledTimes(3);
    expect(meta.writes).toHaveLength(3);
    expect(meta.writes.every((entry) => entry.key === "updateLastCheckedAt")).toBe(true);

    await vi.advanceTimersByTimeAsync(5001);
    h.winTarget.emit("pageshow");
    await flush();
    expect(h.reg.update).toHaveBeenCalledTimes(4);
    expect(meta.writes).toHaveLength(4);
    expect(h.reload).not.toHaveBeenCalled();
  });

  it("never throws when registration or update rejects and stays silent", async () => {
    const h = harness({ controller: {} });
    h.reg.update.mockRejectedValue(new Error("offline"));
    registerServiceWorker();
    await flush();
    expect(meta.writes).toHaveLength(1);
    expect(h.win.__openingTrainerUpdate).toBeUndefined();

    const failing = harness({ registerError: new Error("denied") });
    const failed = registerServiceWorker();
    expect(failed).not.toBeNull();
    await flush();
    expect(failing.reg.update).not.toHaveBeenCalled();
    expect(failing.win.__openingTrainerUpdate).toBeUndefined();
    failed!.acceptUpdate();
    expect(failing.reload).toHaveBeenCalledTimes(1);
  });
});
