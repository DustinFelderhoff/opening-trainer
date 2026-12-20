import { describe, expect, it, vi } from "vitest";
import {
  clampCp,
  emptyGateCache,
  GATE_ACCEPT_TOLERANCE_CP,
  GATE_CACHE_VERSION,
  GATE_CLAMP_CP,
  GATE_DEPTH,
  GATE_DISTRACTOR_GAP_CP,
  GATE_LABEL,
  gateCheckpoint,
  gateHash,
  gateResultReusable,
  solverScoreFromEngine,
  terminalSolverScore,
  visibleCheckpointIds,
  type CheckpointGateCache,
  type CheckpointRecord,
} from "./checkpointGate";
import { runCheckpointGate } from "./gateRunner";
import { Chess } from "chess.js";

const CHECKPOINT: CheckpointRecord = {
  id: "cp-test",
  lineId: "l1",
  lineName: "Test line",
  eco: "D02",
  color: "white",
  ply: 2,
  movesPrefix: ["d4"],
  fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
  prompt: "Which move?",
  options: ["c4", "d4", "e4", "a3"],
  answer: "e4",
  explanation: "e4 is best.",
};

function fakeEvaluate(scoreFor: Record<string, { type: "cp" | "mate"; value: number }>) {
  return async (fen: string) => {
    if (fen.includes("4P3")) return scoreFor.e4;
    if (fen.includes("3P4")) return scoreFor.d4;
    if (fen.includes("2P5")) return scoreFor.c4;
    if (fen.includes("P7")) return scoreFor.a3;
    return { type: "cp" as const, value: 0 };
  };
}

describe("checkpoint gate rules", () => {
  it("uses the exact shared gate constants and cache version", () => {
    expect(GATE_LABEL).toBe("stockfish-17.1-lite-single");
    expect(GATE_DEPTH).toBe(12);
    expect(GATE_ACCEPT_TOLERANCE_CP).toBe(50);
    expect(GATE_DISTRACTOR_GAP_CP).toBe(150);
    expect(GATE_CLAMP_CP).toBe(1000);
    expect(GATE_CACHE_VERSION).toBe(
      "stockfish-17.1-lite-single|d12|tol50|gap150|v1",
    );
  });

  it("converts engine scores to solver POV and clamps", () => {
    expect(clampCp(1500)).toBe(1000);
    expect(clampCp(-1500)).toBe(-1000);
    expect(solverScoreFromEngine({ type: "cp", value: -200 })).toBe(200);
    expect(solverScoreFromEngine({ type: "mate", value: 3 })).toBe(-1000);
    expect(solverScoreFromEngine({ type: "mate", value: -2 })).toBe(1000);
    const chess = new Chess("7k/6Q1/6K1/8/8/8/8/8 b - - 0 1");
    expect(chess.isCheckmate()).toBe(true);
    expect(terminalSolverScore(chess)).toBe(1000);
  });

  it("passes when answer is within tolerance of best and distractors are 150cp worse", async () => {
    const pass = await gateCheckpoint(
      CHECKPOINT,
      fakeEvaluate({
        e4: { type: "cp", value: -200 }, // solver +200
        d4: { type: "cp", value: 50 }, // solver -50
        c4: { type: "cp", value: 100 }, // solver -100
        a3: { type: "cp", value: 100 }, // solver -100
      }),
    );
    expect(pass.passed).toBe(true);
    expect(pass.best).toBe(200);
    expect(pass.answerScore).toBe(200);
    expect(pass.failures).toEqual([]);

    const failDistractor = await gateCheckpoint(
      CHECKPOINT,
      fakeEvaluate({
        e4: { type: "cp", value: -200 }, // +200
        d4: { type: "cp", value: -100 }, // +100 > 200-150
        c4: { type: "cp", value: 100 },
        a3: { type: "cp", value: 100 },
      }),
    );
    expect(failDistractor.passed).toBe(false);
    expect(failDistractor.failures.join(" ")).toMatch(/distractor d4/);

    const failBest = await gateCheckpoint(
      CHECKPOINT,
      fakeEvaluate({
        e4: { type: "cp", value: -100 }, // +100
        d4: { type: "cp", value: -200 }, // +200 best; answer 100 < 150? 200-50=150 fail
        c4: { type: "cp", value: 100 },
        a3: { type: "cp", value: 100 },
      }),
    );
    expect(failBest.passed).toBe(false);
    expect(failBest.failures.join(" ")).toMatch(/not engine-acceptable/);
  });

  it("rejects illegal FENs/options and handles engine failures", async () => {
    const badFen = await gateCheckpoint(
      { ...CHECKPOINT, fen: "not a fen" },
      async () => ({ type: "cp", value: 0 }),
    );
    expect(badFen.passed).toBe(false);
    expect(badFen.failures[0]).toMatch(/illegal FEN/);

    const badOption = await gateCheckpoint(
      { ...CHECKPOINT, options: ["c4", "d4", "e4", "Qz9"] },
      fakeEvaluate({
        e4: { type: "cp", value: -200 },
        d4: { type: "cp", value: 50 },
        c4: { type: "cp", value: 100 },
        a3: { type: "cp", value: 100 },
      }),
    );
    expect(badOption.passed).toBe(false);
    expect(badOption.failures.join(" ")).toMatch(/option not legal/);

    const engineError = await gateCheckpoint(CHECKPOINT, async () => {
      throw new Error("boom");
    });
    expect(engineError.passed).toBe(false);
    expect(engineError.failures.join(" ")).toMatch(/engine failed/);
  });

  it("hashes only gate-relevant fields and reuses only matching version/hash/passed", () => {
    const original = gateHash(CHECKPOINT);
    expect(
      gateHash({ ...CHECKPOINT, options: [...CHECKPOINT.options].reverse() }),
    ).toBe(original);
    expect(gateHash({ ...CHECKPOINT, explanation: "changed" })).toBe(original);
    expect(gateHash({ ...CHECKPOINT, answer: "d4" })).not.toBe(original);
    expect(gateHash({ ...CHECKPOINT, fen: "8/8/8/8/8/8/8/K6k w - - 0 1" })).not.toBe(
      original,
    );

    const cache: CheckpointGateCache = {
      cacheVersion: GATE_CACHE_VERSION,
      results: {
        "cp-test": {
          hash: original,
          passed: true,
          scores: { e4: 200 },
          checkedAt: "2026-12-20T00:00:00.000Z",
        },
      },
    };
    expect(gateResultReusable(CHECKPOINT, cache)).toBe(true);
    expect(visibleCheckpointIds([CHECKPOINT], cache)).toEqual(["cp-test"]);
    expect(
      gateResultReusable(CHECKPOINT, {
        ...cache,
        results: {
          "cp-test": { ...cache.results["cp-test"], passed: undefined as never },
        },
      }),
    ).toBe(false);
    expect(
      gateResultReusable(CHECKPOINT, { ...cache, cacheVersion: "old|d8|v0" }),
    ).toBe(false);
  });

  it("runs only uncached checkpoints, caches results, and respects the time budget", async () => {
    const second: CheckpointRecord = { ...CHECKPOINT, id: "cp-2" };
    const cache = emptyGateCache();
    const updates: CheckpointGateCache[] = [];
    const evaluate = vi.fn(
      fakeEvaluate({
        e4: { type: "cp", value: -200 },
        d4: { type: "cp", value: 50 },
        c4: { type: "cp", value: 100 },
        a3: { type: "cp", value: 100 },
      }),
    );
    const result = await runCheckpointGate([CHECKPOINT, second], cache, {
      evaluate,
      onUpdate: (next) => updates.push(next),
      now: () => "2026-12-20T00:00:00.000Z",
    });
    expect(result.ran).toBe(2);
    expect(result.skipped).toBe(0);
    expect(result.stoppedByBudget).toBe(false);
    expect(updates).toHaveLength(2);
    expect(result.cache.results["cp-test"]).toMatchObject({
      passed: true,
      hash: gateHash(CHECKPOINT),
      checkedAt: "2026-12-20T00:00:00.000Z",
    });
    // Second run reuses cache and never calls the engine.
    const reused = await runCheckpointGate([CHECKPOINT, second], result.cache, {
      evaluate,
    });
    expect(reused.ran).toBe(0);
    expect(reused.skipped).toBe(2);
    expect(reused.engineLoadMs).toBeNull();
    expect(evaluate).toHaveBeenCalledTimes(8);

    // Budget of 0 stops before scheduling any work and leaves cache untouched.
    const budgeted = await runCheckpointGate([CHECKPOINT], emptyGateCache(), {
      evaluate,
      budgetMs: 0,
    });
    expect(budgeted.ran).toBe(0);
    expect(budgeted.stoppedByBudget).toBe(true);
    expect(budgeted.cache.results).toEqual({});
  });
});
