import { describe, expect, it } from "vitest";
import {
  emptyRewards,
  levelForXp,
  levelProgress,
  MAX_POTD_LOG_ENTRIES,
  MAX_PUZZLE_LOG_ENTRIES,
  readRewards,
  startingBandFromStats,
  xpForLevel,
} from "./rewards";
import type { PuzzleLogEntry } from "./types";

const SAMPLE_ENTRY: PuzzleLogEntry = {
  date: "2026-12-19",
  source: "lichess-puzzle-db",
  rating: 1050,
  band: "1000-1199",
  focus: "london",
  solved: true,
  firstTrySolved: true,
  attempts: 1,
  xpAwarded: 8,
};

describe("rewards defaults and sanitising", () => {
  it("returns safe defaults for missing or garbage values", () => {
    expect(emptyRewards()).toEqual({
      version: 1,
      xp: 0,
      xpBySource: { review: 0, mastery: 0, puzzle: 0, streak: 0, potd: 0 },
      granted: {},
      bestInterval: {},
      streakXpDate: null,
      stats: { passedReviews: 0, retainedReviews: 0, firstTrySolves: 0, hardSolves: 0 },
      puzzleLog: {},
      potdLog: {},
      checkpointLog: {},
      badges: {},
      puzzleAggregates: {},
      puzzleLedger: [],
    });
    expect(readRewards(undefined)).toEqual(emptyRewards());
    expect(readRewards([])).toEqual(emptyRewards());
    expect(readRewards("garbage")).toEqual(emptyRewards());
  });

  it("sanitises each field leniently and recomputes xp as the sum of sources", () => {
    const rewards = readRewards({
      version: 1,
      xp: 9999,
      xpBySource: { review: 10, mastery: -1, puzzle: 4.5, streak: 2, potd: "x" },
      granted: { ok: "2026-12-19", bad: "nope", alsoBad: 123 },
      bestInterval: { l1: 21, l2: 0, l3: -1, l4: 2.5, "": 8, l5: "x" },
      streakXpDate: "bad",
      stats: { passedReviews: 3, retainedReviews: -1, firstTrySolves: "x", hardSolves: 2 },
      badges: { "first-recall": "2026-12-19", nope: "2026-12-19" },
    });
    expect(rewards.xp).toBe(12);
    expect(rewards.xpBySource).toEqual({ review: 10, mastery: 0, puzzle: 0, streak: 2, potd: 0 });
    expect(rewards.granted).toEqual({ ok: "2026-12-19" });
    expect(rewards.bestInterval).toEqual({ l1: 21, l2: 0 });
    expect(rewards.streakXpDate).toBeNull();
    expect(rewards.stats).toEqual({ passedReviews: 3, retainedReviews: 0, firstTrySolves: 0, hardSolves: 2 });
    expect(rewards.badges).toEqual({ "first-recall": "2026-12-19" });
  });

  it("drops malformed puzzleLog entries but keeps valid and unknown ids", () => {
    const rewards = readRewards({
      puzzleLog: {
        good: SAMPLE_ENTRY,
        unknownId: { ...SAMPLE_ENTRY, rating: null, band: null, focus: "own-game", source: "coach-pack" },
        badSource: { ...SAMPLE_ENTRY, source: "other" },
        badAttempts: { ...SAMPLE_ENTRY, attempts: 0 },
        badXp: { ...SAMPLE_ENTRY, xpAwarded: -1 },
        badRating: { ...SAMPLE_ENTRY, rating: "x" },
      },
    });
    expect(Object.keys(rewards.puzzleLog).sort()).toEqual(["good", "unknownId"]);
    expect(rewards.puzzleLedger).toEqual(["good", "unknownId"]);
  });

  it("caps detailed puzzleLog at the latest 1000 and rolls older entries into exact aggregates", () => {
    const puzzleLog: Record<string, PuzzleLogEntry> = {};
    for (let i = 0; i < 1005; i += 1) {
      puzzleLog[`p${String(i).padStart(4, "0")}`] = {
        ...SAMPLE_ENTRY,
        date: new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10),
        solved: i % 2 === 0,
        firstTrySolved: i % 5 === 0,
        attempts: (i % 3) + 1,
        xpAwarded: i % 5 === 0 ? 8 : 0,
      };
    }
    const rewards = readRewards({ puzzleLog, xpBySource: { puzzle: 8 } });
    expect(Object.keys(rewards.puzzleLog)).toHaveLength(MAX_PUZZLE_LOG_ENTRIES);
    expect(rewards.puzzleLog.p0000).toBeUndefined();
    expect(rewards.puzzleLog.p0004).toBeUndefined();
    expect(rewards.puzzleLog.p0005).toBeDefined();
    expect(rewards.puzzleLog.p1004).toBeDefined();
    expect(rewards.puzzleLedger).toHaveLength(1005);
    const agg = rewards.puzzleAggregates["1000-1199|london"];
    expect(agg.attempted).toBe(5);
    // p0000..p0004: firstTrySolved on i%5===0 -> p0000 only.
    expect(agg.firstTrySolved).toBe(1);
    // solved on even: 0,2,4.
    expect(agg.solved).toBe(3);
    expect(agg.xpAwarded).toBe(8);
    expect(agg.attempts).toBe(1 + 2 + 3 + 1 + 2);
  });

  it("validates potdLog, prunes to latest 400 dates and drops bad checkpoints", () => {
    const potdLog: Record<string, unknown> = {};
    for (let i = 0; i < 405; i += 1) {
      const date = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
      potdLog[date] = {
        puzzleId: `li-${i}`,
        source: "lichess-puzzle-db",
        sourceId: `li-${i}`,
        band: "1000-1199",
        solved: true,
        firstTrySolved: false,
        attempts: 2,
        xpAwarded: 0,
      };
    }
    potdLog["bad-date"] = potdLog["2026-01-01"];
    const rewards = readRewards({
      potdLog,
      checkpointLog: {
        "london-poisoned-e3": { date: "2026-12-19", firstTry: true, attempts: 1 },
        unknown: { date: "2026-12-19", firstTry: true, attempts: 1 },
        bad: { date: "bad", firstTry: true, attempts: 1 },
      },
    });
    expect(Object.keys(rewards.potdLog)).toHaveLength(MAX_POTD_LOG_ENTRIES);
    expect(rewards.potdLog["2026-01-01"]).toBeUndefined();
    expect(rewards.potdLog["2026-02-09"]).toBeDefined();
    expect(Object.keys(rewards.checkpointLog)).toEqual(["london-poisoned-e3"]);
  });
});

describe("levels and starting band", () => {
  it("follows the exact piecewise XP curve and boundaries", () => {
    expect(xpForLevel(0)).toBe(0);
    expect(xpForLevel(1)).toBe(320);
    expect(xpForLevel(10)).toBe(17_600);
    expect(xpForLevel(11)).toBe(19_600);
    expect(xpForLevel(20)).toBe(37_600);
    for (const [xp, level] of [
      [0, 0],
      [319, 0],
      [320, 1],
      [959, 1],
      [960, 2],
      [4_799, 4],
      [4_800, 5],
      [17_599, 9],
      [17_600, 10],
      [19_599, 10],
      [19_600, 11],
      [27_599, 14],
      [27_600, 15],
      [37_600, 20],
    ] as const) {
      expect(levelForXp(xp)).toBe(level);
    }
    let previous = -1;
    for (let xp = 0; xp <= 40_000; xp += 500) {
      const level = levelForXp(xp);
      expect(level).toBeGreaterThanOrEqual(previous);
      previous = level;
    }
    const progress = levelProgress(17_600);
    expect(progress.level).toBe(10);
    expect(progress.into).toBe(0);
    expect(progress.span).toBe(2_000);
    expect(progress.fraction).toBe(0);
  });

  it("maps Chess.com stats to the documented starting band", () => {
    expect(
      startingBandFromStats({
        rapid: 910,
        blitz: 407,
        bullet: 339,
        daily: 1099,
        tacticsHigh: 1542,
        tacticsLow: 1237,
      }),
    ).toBe("1000-1199");
    expect(
      startingBandFromStats({
        rapid: 910,
        daily: 300,
        tacticsHigh: null,
        tacticsLow: null,
      }),
    ).toBe("1000-1199");
    expect(
      startingBandFromStats({
        rapid: null,
        daily: null,
        tacticsHigh: null,
        tacticsLow: null,
      }),
    ).toBe("800-999");
    expect(
      startingBandFromStats({
        rapid: null,
        daily: null,
        tacticsHigh: 2000,
        tacticsLow: null,
      }),
    ).toBe("1600-1800");
  });
});
