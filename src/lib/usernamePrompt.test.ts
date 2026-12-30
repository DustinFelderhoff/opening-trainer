import { beforeEach, describe, expect, it, vi } from "vitest";

const { getMetaValueMock, setMetaValueMock } = vi.hoisted(() => ({
  getMetaValueMock: vi.fn(),
  setMetaValueMock: vi.fn(),
}));

vi.mock("./storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./storage")>();
  return {
    ...actual,
    getMetaValue: getMetaValueMock,
    setMetaValue: setMetaValueMock,
  };
});

import { emptyProgress } from "./progress";
import { exportJSON } from "./progressExport";
import {
  USERNAME_PROMPT_KEY,
  dismissUsernamePrompt,
  loadUsernamePromptDismissed,
  shouldShowUsernamePrompt,
} from "./usernamePrompt";

describe("username prompt persistence", () => {
  beforeEach(() => {
    getMetaValueMock.mockReset();
    setMetaValueMock.mockReset();
  });

  it("persists Not now in device meta and clears it on reset", async () => {
    const meta = new Map<string, unknown>();
    getMetaValueMock.mockImplementation(async (key: string) => meta.get(key));
    setMetaValueMock.mockImplementation(async (key: string, value: unknown) => {
      meta.set(key, value);
    });
    expect(await loadUsernamePromptDismissed()).toBe(false);
    expect(shouldShowUsernamePrompt(null, false)).toBe(true);

    await dismissUsernamePrompt();
    expect(setMetaValueMock).toHaveBeenCalledWith(USERNAME_PROMPT_KEY, true);
    expect(await loadUsernamePromptDismissed()).toBe(true);
    expect(shouldShowUsernamePrompt(null, true)).toBe(false);

    // clearProgress clears the meta store (same as reset): the prompt asks again.
    meta.clear();
    const afterReset = await loadUsernamePromptDismissed();
    expect(afterReset).toBe(false);
    expect(shouldShowUsernamePrompt(null, afterReset)).toBe(true);
  });

  it("only shows when no username is saved and never exports the dismissal", () => {
    expect(shouldShowUsernamePrompt(null, false)).toBe(true);
    expect(shouldShowUsernamePrompt("", false)).toBe(true);
    expect(shouldShowUsernamePrompt("testplayer", false)).toBe(false);
    expect(shouldShowUsernamePrompt("ab", false)).toBe(false);
    expect(shouldShowUsernamePrompt("a".repeat(30), false)).toBe(false);
    expect(shouldShowUsernamePrompt("testplayer", true)).toBe(false);
    expect(shouldShowUsernamePrompt(null, true)).toBe(false);
    expect(exportJSON(emptyProgress())).not.toContain(USERNAME_PROMPT_KEY);
  });

  it("treats only a stored true as dismissed and swallows read failures", async () => {
    getMetaValueMock.mockResolvedValue("true");
    expect(await loadUsernamePromptDismissed()).toBe(false);
    getMetaValueMock.mockRejectedValue(new Error("offline"));
    expect(await loadUsernamePromptDismissed()).toBe(false);
  });
});
