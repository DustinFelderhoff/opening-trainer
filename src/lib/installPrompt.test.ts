import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The module keeps state, so each test loads a fresh copy against a fake window.
async function load() {
  vi.resetModules();
  return import("./installPrompt");
}

function fakeInstallEvent() {
  const event = new Event("beforeinstallprompt", { cancelable: true });
  return Object.assign(event, {
    prompt: vi.fn(async () => {}),
    userChoice: Promise.resolve({ outcome: "accepted" as const }),
  });
}

describe("install prompt capture", () => {
  let fake: EventTarget;

  beforeEach(() => {
    fake = new EventTarget();
    vi.stubGlobal("window", fake);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("holds the early browser event until the UI asks for it", async () => {
    const mod = await load();
    mod.startInstallPromptCapture();
    expect(mod.getDeferredInstallPrompt()).toBeNull();
    const event = fakeInstallEvent();
    fake.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(mod.getDeferredInstallPrompt()).toBe(event);
  });

  it("starts listening only once", async () => {
    const mod = await load();
    const add = vi.spyOn(fake, "addEventListener");
    mod.startInstallPromptCapture();
    mod.startInstallPromptCapture();
    expect(add).toHaveBeenCalledTimes(2); // beforeinstallprompt + appinstalled, once each
  });

  it("tells listeners when the event arrives and when it is used up", async () => {
    const mod = await load();
    mod.startInstallPromptCapture();
    const seen = vi.fn();
    const stop = mod.subscribeInstallPrompt(seen);
    fake.dispatchEvent(fakeInstallEvent());
    expect(seen).toHaveBeenCalledTimes(1);
    mod.clearDeferredInstallPrompt();
    expect(mod.getDeferredInstallPrompt()).toBeNull();
    expect(seen).toHaveBeenCalledTimes(2);
    stop();
    fake.dispatchEvent(fakeInstallEvent());
    expect(seen).toHaveBeenCalledTimes(2);
  });

  it("remembers an install that happened this session", async () => {
    const mod = await load();
    mod.startInstallPromptCapture();
    fake.dispatchEvent(fakeInstallEvent());
    expect(mod.wasInstalledThisSession()).toBe(false);
    fake.dispatchEvent(new Event("appinstalled"));
    expect(mod.wasInstalledThisSession()).toBe(true);
    expect(mod.getDeferredInstallPrompt()).toBeNull();
  });

  it("does nothing without a window", async () => {
    vi.unstubAllGlobals();
    const mod = await load();
    expect(() => mod.startInstallPromptCapture()).not.toThrow();
  });
});
