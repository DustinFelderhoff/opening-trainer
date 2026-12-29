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
  EXPLAIN_DEFAULTS,
  EXPLAIN_PREFS_EVENT,
  readExplainPref,
  writeExplainPref,
} from "./explainPrefs";

describe("explainPrefs", () => {
  beforeEach(() => {
    mocks.getMetaValue.mockReset();
    mocks.setMetaValue.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults opening lessons ON, puzzles/Crush OFF and the evaluation bar ON", () => {
    expect(EXPLAIN_DEFAULTS).toEqual({
      explainOpeningLessons: true,
      explainPuzzlesCrush: false,
      showEvalBar: true,
    });
  });

  it("returns saved booleans and defaults for missing or invalid values", async () => {
    mocks.getMetaValue.mockResolvedValueOnce(false);
    await expect(readExplainPref("explainOpeningLessons")).resolves.toBe(false);
    expect(mocks.getMetaValue).toHaveBeenCalledWith("explainOpeningLessons");

    mocks.getMetaValue.mockResolvedValueOnce(true);
    await expect(readExplainPref("explainPuzzlesCrush")).resolves.toBe(true);

    for (const invalid of [undefined, null, 1, "true", {}, []]) {
      mocks.getMetaValue.mockResolvedValueOnce(invalid);
      await expect(readExplainPref("explainPuzzlesCrush")).resolves.toBe(false);
      mocks.getMetaValue.mockResolvedValueOnce(invalid);
      await expect(readExplainPref("explainOpeningLessons")).resolves.toBe(true);
      mocks.getMetaValue.mockResolvedValueOnce(invalid);
      await expect(readExplainPref("showEvalBar")).resolves.toBe(true);
    }
  });

  it("falls back to the default when storage read rejects", async () => {
    mocks.getMetaValue.mockRejectedValueOnce(new Error("blocked"));
    await expect(readExplainPref("explainOpeningLessons")).resolves.toBe(true);
    mocks.getMetaValue.mockRejectedValueOnce(new Error("blocked"));
    await expect(readExplainPref("explainPuzzlesCrush")).resolves.toBe(false);
    mocks.getMetaValue.mockRejectedValueOnce(new Error("blocked"));
    await expect(readExplainPref("showEvalBar")).resolves.toBe(true);
  });

  it("reads a saved OFF evaluation bar and writes it through meta only", async () => {
    mocks.getMetaValue.mockResolvedValueOnce(false);
    await expect(readExplainPref("showEvalBar")).resolves.toBe(false);
    expect(mocks.getMetaValue).toHaveBeenCalledWith("showEvalBar");

    mocks.setMetaValue.mockResolvedValueOnce(undefined);
    await writeExplainPref("showEvalBar", true);
    expect(mocks.setMetaValue).toHaveBeenCalledWith("showEvalBar", true);
  });

  it("writes the boolean only through setMetaValue and notifies this tab", async () => {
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

    await writeExplainPref("explainPuzzlesCrush", true);

    expect(mocks.setMetaValue).toHaveBeenCalledTimes(1);
    expect(mocks.setMetaValue).toHaveBeenCalledWith("explainPuzzlesCrush", true);
    expect(events).toEqual([
      {
        type: EXPLAIN_PREFS_EVENT,
        detail: { key: "explainPuzzlesCrush", value: true },
      },
    ]);
  });

  it("rejects when the write fails without dispatching a change event", async () => {
    const dispatchEvent = vi.fn();
    vi.stubGlobal("window", { dispatchEvent });
    mocks.setMetaValue.mockRejectedValueOnce(new Error("quota"));

    await expect(
      writeExplainPref("explainOpeningLessons", false),
    ).rejects.toThrow("quota");
    expect(dispatchEvent).not.toHaveBeenCalled();
  });

  it("does not touch progress data helpers", async () => {
    const storage = await vi.importActual<typeof import("./storage")>("./storage");
    expect("saveProgress" in mocks).toBe(false);
    expect(typeof storage.exportJSON).toBe("function");
    mocks.setMetaValue.mockResolvedValueOnce(undefined);
    await writeExplainPref("explainOpeningLessons", false);
    expect(mocks.setMetaValue).toHaveBeenCalledWith("explainOpeningLessons", false);
  });
});
