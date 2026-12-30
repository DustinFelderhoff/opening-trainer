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
  MAIA_DOWNLOAD_BYTES,
  MAIA_MODEL_BYTES,
  MAIA_MODEL_URL,
  MAIA_WASM_BYTES,
  PLAY_ON_DEFAULT_DIFFICULTY,
  PLAY_ON_DIFFICULTY_KEY,
  PLAY_ON_ELO,
  PLAY_ON_HUMAN_DOWNLOADED_KEY,
  PLAY_ON_MOVE_MS,
  PLAY_ON_PREFS_EVENT,
  effectivePlayOnDifficulty,
  humanOpponentSupported,
  isMaiaDownloaded,
  isPlayOnDifficulty,
  readPlayOnDifficulty,
  readPlayOnHumanDownloaded,
  writePlayOnDifficulty,
  writePlayOnHumanDownloaded,
} from "./playOnPrefs";

describe("playOnPrefs", () => {
  beforeEach(() => {
    mocks.getMetaValue.mockReset();
    mocks.setMetaValue.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("exposes the planned defaults, meta keys, event and engine constants", () => {
    expect(PLAY_ON_DEFAULT_DIFFICULTY).toBe("easy");
    expect(PLAY_ON_DIFFICULTY_KEY).toBe("playOnDifficulty");
    expect(PLAY_ON_HUMAN_DOWNLOADED_KEY).toBe("playOnHumanDownloaded");
    expect(PLAY_ON_PREFS_EVENT).toBe("play-on-prefs-changed");
    expect(PLAY_ON_ELO).toEqual({ easy: 1500, hard: 1900, human: 1500 });
    expect(PLAY_ON_MOVE_MS).toBe(500);
    expect(EVAL_MOVE_MS).toBe(300);
    expect(isPlayOnDifficulty("easy")).toBe(true);
    expect(isPlayOnDifficulty("hard")).toBe(true);
    expect(isPlayOnDifficulty("human")).toBe(true);
    expect(isPlayOnDifficulty("medium")).toBe(false);
    expect(isPlayOnDifficulty(1500)).toBe(false);
  });

  it("pins the opt-in download size and hosted model location", () => {
    expect(MAIA_MODEL_BYTES).toBe(27_391_018);
    expect(MAIA_WASM_BYTES).toBe(14_239_897);
    expect(MAIA_DOWNLOAD_BYTES).toBe(MAIA_MODEL_BYTES + MAIA_WASM_BYTES);
    expect(MAIA_DOWNLOAD_BYTES).toBeLessThan(42_000_000);
    expect(MAIA_MODEL_URL).toMatch(/^https:\/\/github\.com\/.+\/releases\/download\//);
    expect(MAIA_MODEL_URL.endsWith("/maia2-rapid.int8-fp16.onnx")).toBe(true);
  });

  it("reads saved easy/hard/human and defaults to easy for missing, invalid or failed reads", async () => {
    mocks.getMetaValue.mockResolvedValueOnce("hard");
    await expect(readPlayOnDifficulty()).resolves.toBe("hard");
    expect(mocks.getMetaValue).toHaveBeenCalledWith("playOnDifficulty");

    mocks.getMetaValue.mockResolvedValueOnce("easy");
    await expect(readPlayOnDifficulty()).resolves.toBe("easy");

    mocks.getMetaValue.mockResolvedValueOnce("human");
    await expect(readPlayOnDifficulty()).resolves.toBe("human");

    for (const invalid of [undefined, null, "", "Easy", 1500, {}, []]) {
      mocks.getMetaValue.mockResolvedValueOnce(invalid);
      await expect(readPlayOnDifficulty()).resolves.toBe("easy");
    }

    mocks.getMetaValue.mockRejectedValueOnce(new Error("blocked"));
    await expect(readPlayOnDifficulty()).resolves.toBe("easy");
  });

  it("reads and writes the human download flag in meta only", async () => {
    mocks.getMetaValue.mockResolvedValueOnce("1");
    await expect(readPlayOnHumanDownloaded()).resolves.toBe(true);
    expect(mocks.getMetaValue).toHaveBeenCalledWith("playOnHumanDownloaded");

    mocks.getMetaValue.mockResolvedValueOnce("");
    await expect(readPlayOnHumanDownloaded()).resolves.toBe(false);
    mocks.getMetaValue.mockRejectedValueOnce(new Error("blocked"));
    await expect(readPlayOnHumanDownloaded()).resolves.toBe(false);

    const events: Array<{ type: string; detail: unknown }> = [];
    vi.stubGlobal("window", {
      dispatchEvent: (event: Event) => {
        events.push({ type: event.type, detail: (event as CustomEvent).detail });
        return true;
      },
    });
    mocks.setMetaValue.mockResolvedValueOnce(undefined);
    mocks.getMetaValue.mockResolvedValueOnce("human");
    await writePlayOnHumanDownloaded(true);
    expect(mocks.setMetaValue).toHaveBeenCalledWith("playOnHumanDownloaded", "1");
    expect(events).toEqual([
      {
        type: PLAY_ON_PREFS_EVENT,
        detail: { difficulty: "human", humanReady: true },
      },
    ]);
  });

  it("falls back to Easy when Human-like is selected but not downloaded or unsupported", () => {
    expect(effectivePlayOnDifficulty("human", true, true)).toBe("human");
    expect(effectivePlayOnDifficulty("human", false, true)).toBe("easy");
    expect(effectivePlayOnDifficulty("human", true, false)).toBe("easy");
    expect(effectivePlayOnDifficulty("human", false, false)).toBe("easy");
    expect(effectivePlayOnDifficulty("easy", false, true)).toBe("easy");
    expect(effectivePlayOnDifficulty("hard", false, false)).toBe("hard");
  });

  it("reports human support from WebAssembly, Worker, caches and fetch", () => {
    expect(typeof humanOpponentSupported()).toBe("boolean");
    vi.stubGlobal("Worker", function FakeWorker() {});
    vi.stubGlobal("caches", { open: vi.fn() });
    expect(humanOpponentSupported()).toBe(true);
  });

  it("checks both the meta flag and the cached files for a completed download", async () => {
    const match = vi.fn();
    const open = vi.fn().mockResolvedValue({ match });
    vi.stubGlobal("caches", { open });

    mocks.getMetaValue.mockResolvedValueOnce("");
    await expect(isMaiaDownloaded()).resolves.toBe(false);
    expect(open).not.toHaveBeenCalled();

    mocks.getMetaValue.mockResolvedValueOnce("1");
    match.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: true });
    await expect(isMaiaDownloaded()).resolves.toBe(true);
    expect(open).toHaveBeenCalledWith("opening-trainer-maia-v1");

    mocks.getMetaValue.mockResolvedValueOnce("1");
    match.mockReset().mockResolvedValueOnce(null).mockResolvedValueOnce({ ok: true });
    await expect(isMaiaDownloaded()).resolves.toBe(false);

    mocks.getMetaValue.mockResolvedValueOnce("1");
    open.mockRejectedValueOnce(new Error("blocked"));
    await expect(isMaiaDownloaded()).resolves.toBe(false);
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
    mocks.getMetaValue.mockResolvedValueOnce("1");

    await writePlayOnDifficulty("hard");

    expect(mocks.setMetaValue).toHaveBeenCalledTimes(1);
    expect(mocks.setMetaValue).toHaveBeenCalledWith("playOnDifficulty", "hard");
    expect(events).toEqual([
      {
        type: PLAY_ON_PREFS_EVENT,
        detail: { difficulty: "hard", humanReady: true },
      },
    ]);
  });

  it("accepts human and rejects when the write fails without dispatching a change event", async () => {
    const dispatchEvent = vi.fn();
    vi.stubGlobal("window", { dispatchEvent });
    mocks.setMetaValue.mockResolvedValueOnce(undefined);
    mocks.getMetaValue.mockResolvedValueOnce("");
    await writePlayOnDifficulty("human");
    expect(mocks.setMetaValue).toHaveBeenCalledWith("playOnDifficulty", "human");
    expect(dispatchEvent).toHaveBeenCalledTimes(1);

    dispatchEvent.mockReset();
    mocks.setMetaValue.mockRejectedValueOnce(new Error("quota"));
    await expect(writePlayOnDifficulty("easy")).rejects.toThrow("quota");
    expect(dispatchEvent).not.toHaveBeenCalled();
  });

  it("does not touch progress data helpers", async () => {
    expect("saveProgress" in mocks).toBe(false);
    expect("recordPuzzleAttempt" in mocks).toBe(false);
    mocks.setMetaValue.mockResolvedValueOnce(undefined);
    mocks.getMetaValue.mockResolvedValueOnce("");
    await writePlayOnDifficulty("easy");
    expect(mocks.setMetaValue).toHaveBeenCalledWith("playOnDifficulty", "easy");
  });
});
