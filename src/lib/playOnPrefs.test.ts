import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getMetaValue: vi.fn(),
  setMetaValue: vi.fn(),
}));

vi.mock("./storage", () => ({
  getMetaValue: mocks.getMetaValue,
  setMetaValue: mocks.setMetaValue,
}));

import {
  EVAL_MOVE_MS,
  PLAY_ON_DEFAULT_DIFFICULTY,
  PLAY_ON_DIFFICULTY_KEY,
  PLAY_ON_ELO,
  PLAY_ON_MOVE_MS,
  PLAY_ON_PREFS_EVENT,
  isPlayOnDifficulty,
  readPlayOnDifficulty,
  writePlayOnDifficulty,
} from "./playOnPrefs";

describe("playOnPrefs", () => {
  beforeEach(() => {
    mocks.getMetaValue.mockReset();
    mocks.setMetaValue.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("exposes the planned defaults, meta key, event and engine constants", () => {
    expect(PLAY_ON_DEFAULT_DIFFICULTY).toBe("easy");
    expect(PLAY_ON_DIFFICULTY_KEY).toBe("playOnDifficulty");
    expect(PLAY_ON_PREFS_EVENT).toBe("play-on-prefs-changed");
    expect(PLAY_ON_ELO).toEqual({ easy: 1500, hard: 1900 });
    expect(PLAY_ON_MOVE_MS).toBe(500);
    expect(EVAL_MOVE_MS).toBe(300);
    expect(isPlayOnDifficulty("easy")).toBe(true);
    expect(isPlayOnDifficulty("hard")).toBe(true);
    expect(isPlayOnDifficulty("medium")).toBe(false);
    expect(isPlayOnDifficulty(1500)).toBe(false);
  });

  it("reads saved easy/hard and defaults to easy for missing, invalid or failed reads", async () => {
    mocks.getMetaValue.mockResolvedValueOnce("hard");
    await expect(readPlayOnDifficulty()).resolves.toBe("hard");
    expect(mocks.getMetaValue).toHaveBeenCalledWith("playOnDifficulty");

    mocks.getMetaValue.mockResolvedValueOnce("easy");
    await expect(readPlayOnDifficulty()).resolves.toBe("easy");

    for (const invalid of [undefined, null, "", "Easy", 1500, {}, []]) {
      mocks.getMetaValue.mockResolvedValueOnce(invalid);
      await expect(readPlayOnDifficulty()).resolves.toBe("easy");
    }

    mocks.getMetaValue.mockRejectedValueOnce(new Error("blocked"));
    await expect(readPlayOnDifficulty()).resolves.toBe("easy");
  });

  it("writes only through setMetaValue and notifies this tab", async () => {
    const events: Array<{ type: string; detail: unknown }> = [];
    vi.stubGlobal("window", {
      dispatchEvent: (event: Event) => {
        events.push({
          type: event.type,
          detail: (event as CustomEvent).detail,
        });
        return true;
      },
    });
    mocks.setMetaValue.mockResolvedValueOnce(undefined);

    await writePlayOnDifficulty("hard");

    expect(mocks.setMetaValue).toHaveBeenCalledTimes(1);
    expect(mocks.setMetaValue).toHaveBeenCalledWith("playOnDifficulty", "hard");
    expect(events).toEqual([
      {
        type: PLAY_ON_PREFS_EVENT,
        detail: { difficulty: "hard" },
      },
    ]);
  });

  it("rejects when the write fails without dispatching a change event", async () => {
    const dispatchEvent = vi.fn();
    vi.stubGlobal("window", { dispatchEvent });
    mocks.setMetaValue.mockRejectedValueOnce(new Error("quota"));

    await expect(writePlayOnDifficulty("easy")).rejects.toThrow("quota");
    expect(dispatchEvent).not.toHaveBeenCalled();
  });

  it("does not touch progress data helpers", async () => {
    expect("saveProgress" in mocks).toBe(false);
    expect("recordPuzzleAttempt" in mocks).toBe(false);
    mocks.setMetaValue.mockResolvedValueOnce(undefined);
    await writePlayOnDifficulty("easy");
    expect(mocks.setMetaValue).toHaveBeenCalledWith("playOnDifficulty", "easy");
  });
});
