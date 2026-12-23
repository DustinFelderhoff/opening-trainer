import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CHECKPOINTS } from "./checkpoints";
import {
  GATE_CACHE_VERSION,
  gateHash,
  type CheckpointGateCache,
} from "./checkpointGate";
import { decodePuzzlePack } from "./codec";
import { buildDailyPlan } from "./plan";
import { emptyProgress } from "./progress";
import type { ProfileData, ProgressData } from "./types";

function loadCore() {
  return decodePuzzlePack(
    new Uint8Array(
      readFileSync(
        new URL("../../content/packs/puzzles/core.lpk", import.meta.url),
      ),
    ),
  );
}

const PROFILE: ProfileData = {
  username: "demo-player",
  chesscom: {
    username: "demo-player",
    fetchedAt: "2026-12-20T00:00:00.000Z",
    rapid: 910,
    blitz: 407,
    bullet: 339,
    daily: 1099,
    tacticsHigh: 1542,
    tacticsLow: 1237,
    startingBand: "1000-1199",
    ruleVersion: 1,
  },
};

const REPERTOIRE = {
  openings: [
    { id: "l1" },
    { id: "l2" },
    { id: "o1" },
    { id: "o2" },
  ],
};

function passingCache(ids: string[]): CheckpointGateCache {
  const results: CheckpointGateCache["results"] = {};
  for (const checkpoint of CHECKPOINTS) {
    if (!ids.includes(checkpoint.id)) continue;
    results[checkpoint.id] = {
      hash: gateHash(checkpoint),
      passed: true,
      scores: {},
      checkedAt: "2026-12-20T00:00:00.000Z",
    };
  }
  return { cacheVersion: GATE_CACHE_VERSION, results };
}

describe("buildDailyPlan", () => {
  it("is deterministic and produces the expected line/puzzle/POTD/checkpoint plan", () => {
    const core = loadCore();
    const progress: ProgressData = {
      ...emptyProgress(),
      cards: {
        l1: {
          lineId: "l1",
          ease: 2.5,
          intervalDays: 2,
          reps: 1,
          due: "2026-12-20",
          lapses: 0,
        },
        l2: {
          lineId: "l2",
          ease: 2.5,
          intervalDays: 2,
          reps: 1,
          due: "2026-12-25",
          lapses: 0,
        },
      },
      introduced: {
        l1: "2026-12-18",
        [CHECKPOINTS[2].lineId]: "2026-12-18",
      },
      streak: { current: 3, longest: 4, lastReviewDate: "2026-12-19" },
    };
    const cache = passingCache([CHECKPOINTS[0].id, CHECKPOINTS[2].id, CHECKPOINTS[3].id]);
    const input = {
      today: "2026-12-20",
      progress,
      profile: PROFILE,
      repertoire: REPERTOIRE,
      corePack: core,
      checkpoints: CHECKPOINTS,
      gateCache: cache,
      coachPack: {
        id: "pack-1",
        puzzles: [{ id: "pz-u-1" }],
        openingCards: [{ id: "od-1" }],
      },
    };
    const plan = buildDailyPlan(input);
    expect(buildDailyPlan(input)).toEqual(plan);

    expect(plan.date).toBe("2026-12-20");
    expect(plan.lineReview.due).toEqual(["l1"]);
    expect(plan.lineReview.newLines).toEqual(["o1", "o2"]);
    expect(plan.lineReview.queue).toEqual(["l1", "o1", "o2"]);
    expect(plan.puzzles.band).toBe("1000-1199");
    expect(plan.puzzles.bandSource).toBe("chesscom");
    expect(plan.puzzles.focus).toBe("all");
    expect(plan.puzzles.set).toHaveLength(5);
    expect(plan.puzzles.set).not.toContain(plan.puzzleOfTheDay.puzzleId);
    expect(new Set(plan.puzzles.set).size).toBe(5);
    expect(plan.puzzleOfTheDay.puzzleId).toBe(
      core.puzzles[
        Math.floor(Date.UTC(2026, 11, 20) / 86_400_000) % (core.dailyCount ?? 365)
      ].id,
    );
    expect(plan.checkpoints.visibleIds).toEqual([
      CHECKPOINTS[0].id,
      CHECKPOINTS[2].id,
      CHECKPOINTS[3].id,
    ]);
    // Only introduced line checkpoints are suggested; content order.
    expect(plan.checkpoints.suggestedIds).toEqual(["london-nbd2"]);
    expect(plan.personal).toEqual({
      duePuzzleIds: ["pz-u-1"],
      dueOpeningCardIds: ["od-1"],
      packId: "pack-1",
    });
    expect(plan.streak).toEqual({ active: 3, qualifyingDoneToday: false });
    expect(plan.level.level).toBe(0);
    expect(plan.level.xp).toBe(0);
    expect(plan.reasons[0]).toBe(
      "Band 1000-1199: Chess.com tactics high 1542 - 350 = 1192",
    );
    expect(plan.reasons[1]).toBe(
      "Focus all: no focus below 60% with >= 5 attempts",
    );
  });

  it("defaults puzzle band without a Chess.com snapshot and orders checkpoint suggestions", () => {
    const core = loadCore();
    const introducedLineA = CHECKPOINTS[0].lineId;
    const introducedLineB = CHECKPOINTS[1].lineId;
    const progress: ProgressData = {
      ...emptyProgress(),
      introduced: { [introducedLineA]: "2026-12-19", [introducedLineB]: "2026-12-19" },
    };
    progress.rewards = {
      ...emptyProgress().rewards!,
      checkpointLog: {
        [CHECKPOINTS[0].id]: {
          date: "2026-12-19",
          firstTry: false,
          attempts: 2,
        },
      },
    };
    const cache = passingCache(
      CHECKPOINTS.filter((cp) => cp.lineId === introducedLineA || cp.lineId === introducedLineB).map(
        (cp) => cp.id,
      ),
    );
    const plan = buildDailyPlan({
      today: "2026-12-20",
      progress,
      profile: null,
      repertoire: REPOSITORY(),
      corePack: core,
      checkpoints: CHECKPOINTS,
      gateCache: cache,
    });
    expect(plan.puzzles.band).toBe("800-999");
    expect(plan.puzzles.bandSource).toBe("default");
    expect(plan.reasons[0]).toBe("Band 800-999: default (no Chess.com snapshot)");
    // Logged-but-failed checkpoint is ordered after unlogged suggestions; max 3.
    expect(plan.checkpoints.suggestedIds.length).toBeLessThanOrEqual(3);
    expect(plan.checkpoints.suggestedIds).toEqual([
      "london-poisoned-nc3",
      "london-poisoned-e3",
    ]);
  });

  it("threads newLineLimit into planned new lines and the Today queue", () => {
    const core = loadCore();
    const repertoire7 = {
      openings: ["l1", "l2", "l3", "l4", "l5", "l6", "l7"].map((id) => ({ id })),
    };
    const ids = ["l1", "l2", "l3", "l4", "l5"];
    const progress: ProgressData = {
      ...emptyProgress(),
      cards: Object.fromEntries(
        ids.map((id) => [
          id,
          {
            lineId: id,
            ease: 2.5,
            intervalDays: 1,
            reps: 1,
            due: "2026-12-20",
            lapses: 0,
          },
        ]),
      ),
      introduced: Object.fromEntries(ids.map((id) => [id, "2026-12-19"])),
    };
    const base = {
      today: "2026-12-19",
      progress,
      profile: null,
      repertoire: repertoire7,
      corePack: core,
      checkpoints: [],
      gateCache: emptyGateCacheForTest(),
    };
    const defaultPlan = buildDailyPlan(base);
    expect(defaultPlan.lineReview.newLines).toEqual([]);
    expect(defaultPlan.lineReview.queue).toEqual([]);
    const boosted = buildDailyPlan({ ...base, newLineLimit: 10 });
    expect(boosted.lineReview.newLines).toEqual(["l6", "l7"]);
    expect(boosted.lineReview.queue).toEqual(["l6", "l7"]);
  });

  it("builds in <=5 ms on the real core pack", () => {
    const core = loadCore();
    const input = {
      today: "2026-12-20",
      progress: emptyProgress(),
      profile: PROFILE,
      repertoire: REPOSITORY(),
      corePack: core,
      checkpoints: CHECKPOINTS,
      gateCache: emptyGateCacheForTest(),
    };
    const start = performance.now();
    buildDailyPlan(input);
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(5);
  });
});

function REPOSITORY() {
  return {
    openings: [
      { id: "a" },
      { id: "b" },
    ],
  };
}

function emptyGateCacheForTest(): CheckpointGateCache {
  return { cacheVersion: GATE_CACHE_VERSION, results: {} };
}
