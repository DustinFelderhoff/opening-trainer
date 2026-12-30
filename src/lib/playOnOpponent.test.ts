import { describe, expect, it, vi } from "vitest";
import {
  HUMAN_MIN_PLY,
  humanAllowedAtFen,
  maiaPlyCount,
  playOnMove,
  type PlayOnDeps,
} from "./playOnOpponent";
import { PLAY_ON_REPLY_TIMEOUT_MS, PLAY_ON_RETRY_TIMEOUT_MS } from "./playOnPrefs";

const OPENING_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const MIDGAME_FEN =
  "r1b2rk1/2q1bppp/p2p1n2/np2p3/3PP3/5N1P/PPBN1PP1/R1BQR1K1 w - - 0 13";

function setup(overrides: Partial<PlayOnDeps> = {}) {
  const engineCalls: Array<{ fen: string; elo: number; movetimeMs: number }> = [];
  const maiaCalls: Array<{ fen: string; elo: number }> = [];
  const deps: PlayOnDeps = {
    engineMove: async (fen, options) => {
      engineCalls.push({ fen, elo: options.elo, movetimeMs: options.movetimeMs });
      return "e7e5";
    },
    loadMaia: async () => ({
      maiaPlayMove: async (fen, elo) => {
        maiaCalls.push({ fen, elo });
        return "e2e4";
      },
    }),
    humanSupported: () => true,
    readHumanReady: async () => true,
    ...overrides,
  };
  return { deps, engineCalls, maiaCalls };
}

describe("playOnOpponent", () => {
  it("counts plies from the FEN and keeps the opening on Stockfish", () => {
    expect(maiaPlyCount(OPENING_FEN)).toBe(0);
    expect(maiaPlyCount("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1")).toBe(1);
    expect(maiaPlyCount("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 4 6")).toBe(10);
    expect(maiaPlyCount(MIDGAME_FEN)).toBe(24);
    expect(humanAllowedAtFen(OPENING_FEN)).toBe(false);
    expect(humanAllowedAtFen(MIDGAME_FEN)).toBe(true);
    expect(HUMAN_MIN_PLY).toBe(10);
  });

  it("uses Stockfish at the saved Elo for Easy and Hard", async () => {
    const easy = setup();
    await expect(playOnMove(MIDGAME_FEN, { difficulty: "easy" }, easy.deps)).resolves.toBe("e7e5");
    expect(easy.engineCalls).toEqual([{ fen: MIDGAME_FEN, elo: 1500, movetimeMs: 500 }]);
    expect(easy.maiaCalls).toEqual([]);

    const hard = setup();
    await expect(playOnMove(MIDGAME_FEN, { difficulty: "hard" }, hard.deps)).resolves.toBe("e7e5");
    expect(hard.engineCalls).toEqual([{ fen: MIDGAME_FEN, elo: 1900, movetimeMs: 500 }]);
    expect(hard.maiaCalls).toEqual([]);
  });

  it("falls back to Easy when Human-like is selected but the download is missing", async () => {
    const { deps, engineCalls, maiaCalls } = setup({ readHumanReady: async () => false });
    await expect(playOnMove(MIDGAME_FEN, { difficulty: "human" }, deps)).resolves.toBe("e7e5");
    expect(engineCalls).toEqual([{ fen: MIDGAME_FEN, elo: 1500, movetimeMs: 500 }]);
    expect(maiaCalls).toEqual([]);
  });

  it("falls back to Easy when the browser cannot run the human-like opponent", async () => {
    const { deps, engineCalls, maiaCalls } = setup({ humanSupported: () => false });
    await expect(
      playOnMove(MIDGAME_FEN, { difficulty: "human", humanReady: true }, deps),
    ).resolves.toBe("e7e5");
    expect(engineCalls).toEqual([{ fen: MIDGAME_FEN, elo: 1500, movetimeMs: 500 }]);
    expect(maiaCalls).toEqual([]);
  });

  it("uses Stockfish for the first 10 plies even when Human-like is ready", async () => {
    const { deps, engineCalls, maiaCalls } = setup();
    await expect(
      playOnMove(OPENING_FEN, { difficulty: "human", humanReady: true }, deps),
    ).resolves.toBe("e7e5");
    expect(engineCalls).toEqual([{ fen: OPENING_FEN, elo: 1500, movetimeMs: 500 }]);
    expect(maiaCalls).toEqual([]);
  });

  it("uses Maia at 1500 once ready and past the opening plies", async () => {
    const { deps, engineCalls, maiaCalls } = setup();
    await expect(
      playOnMove(MIDGAME_FEN, { difficulty: "human", humanReady: true }, deps),
    ).resolves.toBe("e2e4");
    expect(maiaCalls).toEqual([{ fen: MIDGAME_FEN, elo: 1500 }]);
    expect(engineCalls).toEqual([]);
  });

  it("falls back to Easy when Maia fails, returns nothing or times out", async () => {
    const failing = setup({
      loadMaia: async () => ({
        maiaPlayMove: async () => {
          throw new Error("worker crashed");
        },
      }),
    });
    await expect(
      playOnMove(MIDGAME_FEN, { difficulty: "human", humanReady: true }, failing.deps),
    ).resolves.toBe("e7e5");
    expect(failing.engineCalls).toEqual([{ fen: MIDGAME_FEN, elo: 1500, movetimeMs: 500 }]);

    const empty = setup({
      loadMaia: async () => ({ maiaPlayMove: async () => "" }),
    });
    await expect(
      playOnMove(MIDGAME_FEN, { difficulty: "human", humanReady: true }, empty.deps),
    ).resolves.toBe("e7e5");

    const loaderFails = setup({
      loadMaia: async () => {
        throw new Error("chunk missing");
      },
    });
    await expect(
      playOnMove(MIDGAME_FEN, { difficulty: "human", humanReady: true }, loaderFails.deps),
    ).resolves.toBe("e7e5");
    expect(loaderFails.engineCalls).toHaveLength(1);
  });

  it("rethrows an abort from the caller instead of falling back", async () => {
    const controller = new AbortController();
    const { deps, engineCalls } = setup({
      loadMaia: async () => ({
        maiaPlayMove: async () => {
          controller.abort();
          const error = new Error("aborted");
          error.name = "AbortError";
          throw error;
        },
      }),
    });
    await expect(
      playOnMove(
        MIDGAME_FEN,
        { difficulty: "human", humanReady: true, signal: controller.signal },
        deps,
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(engineCalls).toEqual([]);
  });

  it("falls back to a fresh Easy request when a stuck engine call never resolves", async () => {
    vi.useFakeTimers();
    try {
      const calls: number[] = [];
      const { deps } = setup({
        engineMove: async (_fen, options) => {
          calls.push(options.elo);
          if (calls.length === 1) return new Promise<string>(() => {});
          return "e7e5";
        },
      });
      const promise = playOnMove(MIDGAME_FEN, { difficulty: "easy" }, deps);
      await vi.advanceTimersByTimeAsync(PLAY_ON_REPLY_TIMEOUT_MS + PLAY_ON_RETRY_TIMEOUT_MS);
      expect(await Promise.race([promise, Promise.resolve("pending")])).toBe("e7e5");
      expect(calls).toEqual([1500, 1500]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("plays Easy with Human-like selected, no model and a stuck download-flag read", async () => {
    vi.useFakeTimers();
    try {
      const calls: number[] = [];
      const { deps, maiaCalls } = setup({
        readHumanReady: async () => new Promise<boolean>(() => {}),
        engineMove: async (_fen, options) => {
          calls.push(options.elo);
          return "e7e5";
        },
      });
      const promise = playOnMove(MIDGAME_FEN, { difficulty: "human" }, deps);
      await vi.advanceTimersByTimeAsync(PLAY_ON_REPLY_TIMEOUT_MS + PLAY_ON_RETRY_TIMEOUT_MS);
      expect(await Promise.race([promise, Promise.resolve("pending")])).toBe("e7e5");
      expect(calls).toEqual([1500]);
      expect(maiaCalls).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("aborts a stuck reply promptly instead of waiting for the deadline", async () => {
    vi.useFakeTimers();
    try {
      const controller = new AbortController();
      const { deps } = setup({
        engineMove: async () => new Promise<string>(() => {}),
      });
      const promise = playOnMove(MIDGAME_FEN, { difficulty: "easy", signal: controller.signal }, deps);
      controller.abort();
      await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads the saved strength and download flag when options omit them", async () => {
    const { deps, engineCalls } = setup({
      readDifficulty: async () => "hard",
    });
    await playOnMove(MIDGAME_FEN, {}, deps);
    expect(engineCalls).toEqual([{ fen: MIDGAME_FEN, elo: 1900, movetimeMs: 500 }]);

    const readHumanReady = vi.fn().mockResolvedValue(false);
    const human = setup({ readDifficulty: async () => "human", readHumanReady });
    await playOnMove(MIDGAME_FEN, {}, human.deps);
    expect(readHumanReady).toHaveBeenCalledTimes(1);
    expect(human.engineCalls).toEqual([{ fen: MIDGAME_FEN, elo: 1500, movetimeMs: 500 }]);
  });
});
