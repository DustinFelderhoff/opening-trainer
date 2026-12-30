import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppVersionSection } from "./AppVersionSection";
import { nextAppVersion } from "../copy/appVersion";

const mocks = vi.hoisted(() => ({
  getMetaValue: vi.fn(),
  setMetaValue: vi.fn(),
  installPendingUpdate: vi.fn(),
}));
vi.mock("../lib/storage", () => ({
  getMetaValue: mocks.getMetaValue,
  setMetaValue: mocks.setMetaValue,
}));
vi.mock("../lib/swRegistration", () => ({
  installPendingUpdate: mocks.installPendingUpdate,
}));

const { stateQueue, buttons } = vi.hoisted(() => ({
  stateQueue: {
    values: [] as unknown[],
    index: 0,
    setters: [] as Array<ReturnType<typeof vi.fn>>,
  },
  buttons: [] as Array<{
    label: unknown;
    onClick?: (...args: unknown[]) => unknown;
    disabled?: boolean;
    ariaBusy?: unknown;
  }>,
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      const slot = stateQueue.index++;
      const value =
        slot < stateQueue.values.length
          ? stateQueue.values[slot]
          : typeof initial === "function"
            ? (initial as () => unknown)()
            : initial;
      const setter = vi.fn();
      stateQueue.setters.push(setter);
      return [value, setter];
    },
  } as unknown as typeof actual;
});

vi.mock("./ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./ui")>();
  return {
    ...actual,
    Button: (props: ComponentProps<typeof actual.Button>) => {
      buttons.push({
        label: props.children,
        onClick: props.onClick as unknown as (...args: unknown[]) => unknown,
        disabled: props.disabled,
        ariaBusy: props["aria-busy"],
      });
      return actual.Button(props);
    },
  };
});

const reload = vi.fn();

function renderSection(options: {
  state?: string;
  lastChecked?: number | null;
  clearOpen?: boolean;
  clearBusy?: boolean;
  clearError?: boolean;
} = {}) {
  stateQueue.values = [
    options.state ?? "idle",
    options.lastChecked ?? null,
    options.clearOpen ?? false,
    options.clearBusy ?? false,
    options.clearError ?? false,
  ];
  stateQueue.index = 0;
  stateQueue.setters = [];
  buttons.length = 0;
  return renderToStaticMarkup(<AppVersionSection />);
}

const update = vi.fn(async () => undefined);

beforeEach(() => {
  mocks.getMetaValue.mockReset().mockResolvedValue(undefined);
  mocks.setMetaValue.mockReset().mockResolvedValue(undefined);
  mocks.installPendingUpdate.mockReset();
  reload.mockReset();
  update.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal("window", { location: { reload } });
  vi.stubGlobal("navigator", {
    onLine: true,
    serviceWorker: {
      controller: {},
      getRegistration: vi.fn(async () => ({
        waiting: null,
        installing: null,
        update,
      })),
      getRegistrations: vi.fn(async () => []),
    },
  });
  vi.stubGlobal("caches", {
    keys: vi.fn(async () => []),
    delete: vi.fn(async () => true),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("AppVersionSection", () => {
  it("renders the version card, build identity, controls and one polite live region", () => {
    const out = renderSection();
    expect(out).toContain(
      '<h2 class="font-display text-xl font-semibold text-ink">App version</h2>',
    );
    expect(__APP_VERSION__).toMatch(/^0\.\d+$/);
    expect(out).toMatch(
      new RegExp(`Version ${__APP_VERSION__.replace(".", "\\.")} · build (?:[0-9a-f]+|dev) · built \\d{4}-\\d{2}-\\d{2}`),
    );
    expect(out).toContain("Check for updates");
    expect(out).toContain("Never checked");
    expect(out).toContain("Clear app cache and reload");
    expect(out).not.toContain("<h1");
    expect(out.match(/role="status"/g)).toHaveLength(1);
    expect(out).toContain('aria-live="polite"');
    expect(out).toContain('aria-atomic="true"');
    expect(out).toContain('class="sr-only"');
    expect(out).toContain("min-h-12");
    expect(out).not.toContain("text-xs");
    expect(out).not.toContain("text-[15px]");
    expect(out).not.toContain("role=\"dialog\"");
  });

  it("shows all required check states with exact visible and announced copy", () => {
    const currentCopy = `You&#x27;re on v${__APP_VERSION__} (latest)`;
    const readyCopy = `v${nextAppVersion(__APP_VERSION__)} is ready. Restart to use it`;
    const cases: Array<[string, string | null, boolean, string, string]> = [
      ["checking", null, true, "Checking…", "Checking…"],
      ["current", currentCopy, false, "Check for updates", currentCopy],
      ["ready", readyCopy, false, "Check for updates", readyCopy],
      ["offline", "Couldn&#x27;t check (offline)", false, "Check for updates", "Couldn&#x27;t check (offline)"],
    ];
    for (const [state, copy, disabled, label, announced] of cases) {
      const out = renderSection({ state });
      if (copy) expect(out, state).toContain(copy);
      if (state === "checking") {
        expect(out, state).not.toContain("Checking for updates…");
      }
      expect(out, state).toContain(
        `class="sr-only" role="status" aria-live="polite" aria-atomic="true">${announced}</p>`,
      );
      const check = buttons.find(
        (b) => b.label !== "Clear app cache and reload",
      );
      expect(check, state).toBeTruthy();
      expect(Boolean(check!.disabled), state).toBe(disabled);
      expect(check!.label, state).toBe(label);
      expect(check!.ariaBusy, state).toBe(state === "checking" ? "true" : undefined);
    }
  });

  it("renders Last checked in local time and Never checked when absent", () => {
    const ms = Date.UTC(2026, 11, 24, 12, 34, 0);
    const out = renderSection({ lastChecked: ms });
    expect(out).toContain(`Last checked ${new Date(ms).toLocaleString()}`);
    expect(renderSection({ lastChecked: null })).toContain("Never checked");
  });

  it("runs a manual check, updates state and last-checked, and installs from ready", async () => {
    mocks.getMetaValue.mockResolvedValue(12345);
    renderSection({ state: "idle" });
    const check = buttons.find((b) => b.label === "Check for updates")!;
    await (check.onClick as () => Promise<void>)();
    expect(update).toHaveBeenCalledTimes(1);
    expect(mocks.setMetaValue).toHaveBeenCalledWith("updateLastCheckedAt", expect.any(Number));
    expect(stateQueue.setters[0]).toHaveBeenCalledWith("checking");
    expect(stateQueue.setters[0]).toHaveBeenCalledWith("current");
    expect(mocks.getMetaValue).toHaveBeenCalledWith("updateLastCheckedAt");
    expect(stateQueue.setters[1]).toHaveBeenCalledWith(12345);

    renderSection({ state: "ready" });
    const ready = buttons.find((b) => b.label === "Check for updates")!;
    await Promise.resolve(ready.onClick!());
    expect(mocks.installPendingUpdate).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("renders the confirmed cache-clear dialog with progress-safe copy and danger action", () => {
    const out = renderSection({ clearOpen: true });
    expect(out).toContain('role="dialog"');
    expect(out).toContain('aria-modal="true"');
    expect(out).toContain("Clear app cache and reload?");
    expect(out).toContain(
      "This removes the app&#x27;s downloaded files and reloads it. Your progress, saved username and settings are kept — nothing in your progress is deleted.",
    );
    expect(out).toContain(">Cancel</button>");
    expect(out).toContain(">Clear cache and reload</button>");
    expect(out).toContain("bg-brick text-white");
  });

  it("cancel does not clear; confirm clears then reloads; failure shows Alert and does not reload", async () => {
    renderSection({ clearOpen: true });
    buttons.find((b) => b.label === "Cancel")!.onClick!();
    expect(stateQueue.setters[2]).toHaveBeenCalledWith(false);
    expect(reload).not.toHaveBeenCalled();

    renderSection({ clearOpen: true });
    const confirm = buttons.find((b) => b.label === "Clear cache and reload")!;
    await (confirm.onClick as () => Promise<void>)();
    expect(reload).toHaveBeenCalledTimes(1);

    reload.mockReset();
    vi.stubGlobal("navigator", {
      onLine: true,
      serviceWorker: {
        getRegistrations: vi.fn(async () => {
          throw new Error("sw");
        }),
      },
    });
    renderSection({ clearOpen: true });
    const failing = buttons.find((b) => b.label === "Clear cache and reload")!;
    await (failing.onClick as () => Promise<void>)();
    expect(reload).not.toHaveBeenCalled();
    expect(stateQueue.setters[2]).toHaveBeenCalledWith(false);
    expect(stateQueue.setters[3]).toHaveBeenCalledWith(false);
    expect(stateQueue.setters[4]).toHaveBeenCalledWith(true);

    const errorOut = renderSection({ clearError: true });
    expect(errorOut).toContain('role="alert"');
    expect(errorOut).toContain(
      "Couldn&#x27;t clear the app cache. Your progress was not touched. Try again.",
    );
  });
});
