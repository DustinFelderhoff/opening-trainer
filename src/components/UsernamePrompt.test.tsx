import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChesscomGames } from "./ChesscomGames";
import { UsernamePrompt } from "./UsernamePrompt";

const { stateQueue, buttons } = vi.hoisted(() => ({
  stateQueue: {
    values: [] as unknown[],
    index: 0,
    updates: [] as [number, unknown][],
  },
  buttons: [] as { label: unknown; onClick?: () => void; disabled?: boolean }[],
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      void initial;
      if (stateQueue.index >= stateQueue.values.length) {
        throw new Error("useState queue exhausted: update UsernamePrompt state slots");
      }
      const slot = stateQueue.index++;
      return [
        stateQueue.values[slot],
        (next: unknown) => {
          const value =
            typeof next === "function"
              ? (next as (current: unknown) => unknown)(stateQueue.values[slot])
              : next;
          stateQueue.updates.push([slot, value]);
        },
      ];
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
        onClick: props.onClick as unknown as (() => void) | undefined,
        disabled: props.disabled,
      });
      return actual.Button(props);
    },
  };
});

function setState(values: unknown[]) {
  stateQueue.values = values;
  stateQueue.index = 0;
  stateQueue.updates = [];
  buttons.length = 0;
}

function renderPrompt(
  options: {
    value?: string;
    error?: string | null;
    busy?: boolean;
    onSave?: (username: string) => Promise<void>;
    onDismiss?: () => void;
  } = {},
) {
  setState([options.value ?? "", options.error ?? null, options.busy ?? false]);
  return renderToStaticMarkup(
    <UsernamePrompt
      onSave={options.onSave ?? (async () => {})}
      onDismiss={options.onDismiss ?? (() => {})}
    />,
  );
}

function renderGames(
  overrides: Partial<ComponentProps<typeof ChesscomGames>> = {},
  promptValue = "",
) {
  const username = overrides.username ?? null;
  const dismissed = overrides.usernamePromptDismissed ?? false;
  const onSaveUsername = overrides.onSaveUsername ?? (async () => {});
  const onDismissUsernamePrompt = overrides.onDismissUsernamePrompt ?? (() => {});
  setState(
    !username && !dismissed
      ? [null, promptValue, null, false]
      : [null],
  );
  return renderToStaticMarkup(
    <ChesscomGames
      coachPack={null}
      username={username}
      usernamePromptDismissed={dismissed}
      onSaveUsername={onSaveUsername}
      onDismissUsernamePrompt={onDismissUsernamePrompt}
      expanded={false}
      showAll={false}
      onExpandedChange={() => {}}
      onShowAllChange={() => {}}
      {...overrides}
    />,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("UsernamePrompt", () => {
  it("renders an inline username field, Save, Not now and seeded errors", () => {
    const out = renderPrompt({ error: "Use 3–25 letters, digits, underscores or hyphens." });
    expect(out).toContain("data-username-prompt");
    expect(out).toContain('placeholder="Chess.com username"');
    expect(out).toContain("min-h-12");
    expect(out).toContain("text-[15px]");
    expect(out).toContain("focus:border-amber");
    expect(out).toContain('role="group"');
    expect(out).toContain('aria-labelledby="username-prompt-title"');
    expect(out).toContain(">Save<");
    expect(out).toContain(">Not now<");
    expect(out).toContain('role="alert"');
    expect(out).toContain("Use 3–25 letters, digits, underscores or hyphens.");
  });

  it("rejects invalid input and saves normalized valid input without network", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const onSave = vi.fn(async () => {});
    renderPrompt({ value: " Bad Name! ", onSave });
    const saveInvalid = buttons.find((button) => button.label === "Save");
    saveInvalid?.onClick?.();
    expect(onSave).not.toHaveBeenCalled();
    expect(stateQueue.updates).toContainEqual([
      1,
      "Use 3–25 letters, digits, underscores or hyphens.",
    ]);
    expect(fetchMock).not.toHaveBeenCalled();

    renderPrompt({ value: " Test_Player ", onSave });
    const saveValid = buttons.find((button) => button.label === "Save");
    saveValid?.onClick?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith("test_player");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("dismisses with Not now without saving or calling the network", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const onSave = vi.fn(async () => {});
    const onDismiss = vi.fn();
    renderPrompt({ onSave, onDismiss });
    const notNow = buttons.find((button) => button.label === "Not now");
    expect(notNow).toBeTruthy();
    notNow?.onClick?.();
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("ChesscomGames username prompt visibility", () => {
  it("shows the ask inside the games card only when no username and not dismissed", () => {
    const shown = renderGames();
    expect(shown).toContain("data-username-prompt");
    expect(shown).toContain("Save your Chess.com username on this device?");
    expect(shown).not.toContain("Save your Chess.com username in Settings");

    const withUser = renderGames({ username: "testplayer" });
    expect(withUser).not.toContain("data-username-prompt");

    const legacyName = renderGames({ username: "ab" });
    expect(legacyName).not.toContain("data-username-prompt");
    expect(legacyName).not.toContain("Save your Chess.com username in Settings");

    const legacy26 = renderGames({ username: "a".repeat(26) });
    expect(legacy26).not.toContain("data-username-prompt");

    const dismissed = renderGames({ usernamePromptDismissed: true });
    expect(dismissed).not.toContain("data-username-prompt");
    expect(dismissed).toContain("Save your Chess.com username in Settings");
  });

  it("announces a successful prompt save with role=status", async () => {
    const onSaveUsername = vi.fn(async () => {});
    renderGames({ onSaveUsername }, " Test_Player ");
    const save = buttons.find((button) => button.label === "Save");
    expect(save).toBeTruthy();
    (save!.onClick as () => void)();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(onSaveUsername).toHaveBeenCalledWith("test_player");
    expect(stateQueue.updates).toContainEqual([
      0,
      "Chess.com username saved.",
    ]);
  });
});
