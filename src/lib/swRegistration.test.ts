import { afterEach, describe, expect, it, vi } from "vitest";
import { registerServiceWorker } from "./swRegistration";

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
  };
}

function registration(update = vi.fn(async () => undefined)) {
  const listeners = new Map<string, Array<() => void>>();
  return {
    installing: worker("installing"),
    waiting: null as ReturnType<typeof worker> | null,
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

function harness(options: { controller?: unknown; registerError?: Error } = {}) {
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
  const sw = {
    controller: options.controller ?? null,
    register,
    addEventListener: swTarget.addEventListener,
  };
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("navigator", { serviceWorker: sw });
  return {
    events,
    reg,
    register,
    win,
    doc,
    reload,
    winTarget,
    swTarget,
    emitControllerChange: () => swTarget.emit("controllerchange"),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("manual service-worker registration", () => {
  it("does nothing and never throws when serviceWorker is unavailable", () => {
    vi.stubGlobal("navigator", {});
    expect(registerServiceWorker()).toBeNull();
  });

  it("registers ./sw.js at the same scope immediately and never prompts on first install", async () => {
    const h = harness({ controller: null });
    const controller = registerServiceWorker();
    expect(controller).not.toBeNull();
    expect(h.register).toHaveBeenCalledWith("./sw.js", { scope: "./" });
    await Promise.resolve();
    await Promise.resolve();
    h.reg.emit("updatefound");
    h.reg.installing.state = "installed";
    h.reg.installing.emit("statechange");
    h.emitControllerChange();
    expect(h.win.__openingTrainerUpdate).toBeUndefined();
    expect(h.events).toEqual([]);
    expect(h.reload).not.toHaveBeenCalled();
    expect(h.reg.installing.postMessage).not.toHaveBeenCalled();
  });

  it("prompts on a waiting update found, skips waiting on accept, and reloads once on controllerchange", async () => {
    const h = harness({ controller: {} });
    const controller = registerServiceWorker();
    await Promise.resolve();
    await Promise.resolve();
    const newWorker = h.reg.installing;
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

  it("prompts when a controlled page's controller changes and reloads once when accepted", async () => {
    const h = harness({ controller: {} });
    const controller = registerServiceWorker();
    await Promise.resolve();
    await Promise.resolve();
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

  it("checks for updates on visible tab and focus, and never throws on rejected update or registration", async () => {
    const h = harness({ controller: {} });
    h.reg.update.mockRejectedValueOnce(new Error("offline"));
    registerServiceWorker();
    await Promise.resolve();
    await Promise.resolve();
    h.doc.visibilityState = "hidden";
    h.doc.emit("visibilitychange");
    expect(h.reg.update).not.toHaveBeenCalled();
    h.doc.visibilityState = "visible";
    h.doc.emit("visibilitychange");
    await Promise.resolve();
    await Promise.resolve();
    expect(h.reg.update).toHaveBeenCalledTimes(1);
    h.winTarget.emit("focus");
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(h.reg.update).toHaveBeenCalledTimes(2);

    const failing = harness({ controller: {}, registerError: new Error("denied") });
    const failed = registerServiceWorker();
    expect(failed).not.toBeNull();
    await Promise.resolve();
    await Promise.resolve();
    failing.winTarget.emit("focus");
    await Promise.resolve();
    expect(failing.reg.update).not.toHaveBeenCalled();
    expect(failing.win.__openingTrainerUpdate).toBeUndefined();
    failed!.acceptUpdate();
    expect(failing.reload).toHaveBeenCalledTimes(1);
  });
});
