import { describe, expect, it } from "vitest";
import {
  completePotdAttempt,
  emptyRewards,
  ensurePuzzleOfDay,
  evaluateBadges,
  levelForXp,
  levelProgress,
  MAX_POTD_LOG_ENTRIES,
  MAX_PUZZLE_LOG_ENTRIES,
  pickPuzzleSet,
  plannedFocus,
  plannedPuzzleBand,
  puzzleBandStats,
  puzzleBandXp,
  readRewards,
  recordCheckpointAttempt,
  recordPuzzleAttempt,
  startingBandFromStats,
  todayReviewPass,
  xpForLevel,
} from "./rewards";
import type {
  Card,
  ProfileData,
  PuzzleLogEntry,
  ReviewEntry,
} from "./types";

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
      xpBySource: {
        review: 0,
        mastery: 0,
        puzzle: 0,
        streak: 0,
        potd: 0,
        position: 0,
        accuracy: 0,
        milestone: 0,
        dailyGoal: 0,
      },
      granted: {},
      bestInterval: {},
      positionDay: {},
      dailyGoalDay: null,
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
    expect(rewards.xpBySource).toEqual({
      review: 10,
      mastery: 0,
      puzzle: 0,
      streak: 2,
      potd: 0,
      position: 0,
      accuracy: 0,
      milestone: 0,
      dailyGoal: 0,
    });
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

describe("puzzle, POTD, checkpoints and badges", () => {
  const TODAY = "2026-12-20";
  const ctx = { today: TODAY, activeStreak: 3, todayReviewPass: true };
  const attempt = (overrides: Partial<Parameters<typeof recordPuzzleAttempt>[1]> = {}) => ({
    puzzleId: "li-abc",
    source: "lichess-puzzle-db" as const,
    rating: 1050,
    band: "1000-1199" as const,
    focus: "london" as const,
    date: TODAY,
    solved: true,
    firstTrySolved: true,
    attempts: 1,
    ...overrides,
  });

  it("maps puzzle XP by source/band and logs first-try solves, failures and retries", () => {
    expect(puzzleBandXp("lichess-puzzle-db", 850, "800-999")).toBe(6);
    expect(puzzleBandXp("lichess-open-masters", 1100, "1000-1199")).toBe(8);
    expect(puzzleBandXp("lichess-puzzle-db", 1250, "1200-1399")).toBe(10);
    expect(puzzleBandXp("lichess-puzzle-db", 1450, "1400-1599")).toBe(12);
    expect(puzzleBandXp("lichess-puzzle-db", 1700, "1600-1800")).toBe(14);
    expect(puzzleBandXp("coach-pack", null, null)).toBe(8);

    const first = recordPuzzleAttempt(emptyRewards(), attempt(), ctx);
    expect(first.xpBySource.puzzle).toBe(8);
    expect(first.xpBySource.streak).toBe(6); // 2 * min(3, 8)
    expect(first.stats.firstTrySolves).toBe(1);
    expect(first.stats.hardSolves).toBe(0);
    expect(first.granted["puzzle:li-abc"]).toBe(TODAY);
    expect(first.puzzleLedger).toEqual(["li-abc"]);
    expect(first.puzzleLog["li-abc"]).toMatchObject({
      solved: true,
      firstTrySolved: true,
      xpAwarded: 8,
    });

    // Re-solving pays nothing and returns the same reference.
    expect(recordPuzzleAttempt(first, attempt(), ctx)).toBe(first);

    // First-ever failure is logged immediately with no XP/granted.
    const failed = recordPuzzleAttempt(
      emptyRewards(),
      attempt({ puzzleId: "li-fail", solved: false, firstTrySolved: false, attempts: 3 }),
      ctx,
    );
    expect(failed.puzzleLog["li-fail"]).toMatchObject({
      solved: false,
      firstTrySolved: false,
      attempts: 3,
      xpAwarded: 0,
    });
    expect(failed.puzzleLedger).toEqual(["li-fail"]);
    expect(failed.granted["puzzle:li-fail"]).toBeUndefined();
    expect(failed.xp).toBe(0);
    expect(failed.xpBySource.streak).toBe(0);

    // Later solve only sets solved and increments attempts; still no XP.
    const retried = recordPuzzleAttempt(
      failed,
      attempt({ puzzleId: "li-fail", solved: true, firstTrySolved: true, attempts: 1 }),
      ctx,
    );
    expect(retried.puzzleLog["li-fail"].solved).toBe(true);
    expect(retried.puzzleLog["li-fail"].firstTrySolved).toBe(false);
    expect(retried.puzzleLog["li-fail"].attempts).toBe(4);
    expect(retried.xp).toBe(0);
    expect(retried.granted["puzzle:li-fail"]).toBeUndefined();

    const hard = recordPuzzleAttempt(
      emptyRewards(),
      attempt({ puzzleId: "li-hard", rating: 1700, band: "1600-1800", source: "lichess-open-masters" }),
      { ...ctx, todayReviewPass: false },
    );
    expect(hard.xpBySource.puzzle).toBe(14);
    expect(hard.stats.hardSolves).toBe(1);
    const own = recordPuzzleAttempt(
      emptyRewards(),
      attempt({ puzzleId: "pz-me-1", source: "coach-pack", rating: null, band: null, focus: "own-game" }),
      { ...ctx, todayReviewPass: false },
    );
    expect(own.xpBySource.puzzle).toBe(8);
  });

  it("caps puzzleLog at 1000 and keeps rolled-out ids in puzzleLedger", () => {
    let rewards = emptyRewards();
    for (let i = 0; i < 1002; i += 1) {
      const date = new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10);
      rewards = recordPuzzleAttempt(
        rewards,
        attempt({
          puzzleId: `li-${i}`,
          date,
          solved: true,
          firstTrySolved: false,
          attempts: 1,
        }),
        { today: date, activeStreak: 0, todayReviewPass: false },
      );
    }
    expect(Object.keys(rewards.puzzleLog)).toHaveLength(MAX_PUZZLE_LOG_ENTRIES);
    expect(rewards.puzzleLog["li-0"]).toBeUndefined();
    expect(rewards.puzzleLedger).toHaveLength(1002);
    expect(rewards.puzzleAggregates["1000-1199|london"].attempted).toBe(2);
    // Rolled-out ids still cannot earn XP later.
    const same = recordPuzzleAttempt(
      rewards,
      attempt({ puzzleId: "li-0" }),
      ctx,
    );
    expect(same).toBe(rewards);
  });

  it("completes POTD attempts with immediate failure, +5 once/day and retry handling", () => {
    const potdInput = (overrides: Partial<Parameters<typeof completePotdAttempt>[1]> = {}) => ({
      puzzleId: "li-potd",
      source: "lichess-puzzle-db" as const,
      sourceId: "li-potd",
      band: "1000-1199" as const,
      rating: 1050,
      focus: "london" as const,
      date: TODAY,
      solved: true,
      firstTrySolved: true,
      attempts: 1,
      ...overrides,
    });
    const first = completePotdAttempt(emptyRewards(), potdInput(), ctx);
    expect(first.xpGained).toBe(8 + 5 + 6); // band + POTD + streak(active 3)
    expect(first.rewards.xpBySource).toMatchObject({ puzzle: 8, potd: 5, streak: 6 });
    expect(first.rewards.granted[`potd:${TODAY}`]).toBe(TODAY);
    expect(first.rewards.potdLog[TODAY]).toMatchObject({
      puzzleId: "li-potd",
      solved: true,
      firstTrySolved: true,
      attempts: 1,
      xpAwarded: 13,
    });

    // Ensured POTD entry (attempts 0) failing logs failed immediately, no XP.
    const ensured = ensurePuzzleOfDay(
      emptyRewards(),
      null,
      { dailyCount: 1, puzzles: [{ id: "li-x", band: "1000-1199" }] },
      TODAY,
    );
    const failed = completePotdAttempt(
      ensured.rewards,
      potdInput({ puzzleId: "li-x", sourceId: "li-x", solved: false, firstTrySolved: false, attempts: 1 }),
      ctx,
    );
    expect(failed.xpGained).toBe(0);
    expect(failed.rewards.potdLog[TODAY]).toMatchObject({
      solved: false,
      firstTrySolved: false,
      attempts: 1,
      xpAwarded: 0,
    });
    expect(failed.rewards.granted[`potd:${TODAY}`]).toBeUndefined();
    const retried = completePotdAttempt(
      failed.rewards,
      potdInput({ puzzleId: "li-x", sourceId: "li-x", solved: true, firstTrySolved: false, attempts: 1 }),
      ctx,
    );
    expect(retried.xpGained).toBe(0);
    expect(retried.rewards.potdLog[TODAY].solved).toBe(true);
    expect(retried.rewards.potdLog[TODAY].firstTrySolved).toBe(false);
    expect(retried.rewards.potdLog[TODAY].attempts).toBe(2);

    // POTD +5 is independent of a previously solved puzzle id.
    const prior = emptyRewards();
    prior.puzzleLedger = ["li-old"];
    const potdOnly = completePotdAttempt(
      prior,
      potdInput({ puzzleId: "li-old", sourceId: "li-old" }),
      { ...ctx, activeStreak: 0 },
    );
    expect(potdOnly.xpGained).toBe(5);
    expect(potdOnly.rewards.potdLog[TODAY].xpAwarded).toBe(5);
  });

  it("records checkpoint attempts without XP and evaluates all badges in order", () => {
    let rewards = recordCheckpointAttempt(emptyRewards(), {
      checkpointId: "london-poisoned-e3",
      date: TODAY,
      correct: false,
    });
    rewards = recordCheckpointAttempt(
      rewards,
      { checkpointId: "london-poisoned-e3", date: TODAY, correct: true },
    );
    expect(rewards.checkpointLog["london-poisoned-e3"]).toEqual({
      date: TODAY,
      firstTry: false,
      attempts: 2,
    });
    expect(rewards.xp).toBe(0);

    const masteredCard = (lineId: string): Card => ({
      lineId,
      ease: 2.5,
      intervalDays: 21,
      reps: 5,
      due: "2027-01-10",
      lapses: 0,
    });
    const statsRewards = {
      ...emptyRewards(),
      stats: { passedReviews: 1, retainedReviews: 10, firstTrySolves: 100, hardSolves: 10 },
      granted: { "mastery:a": TODAY },
    };
    const cards = { a: masteredCard("a"), b: masteredCard("b") };
    const badges = evaluateBadges(statsRewards, {
      cards,
      streak: { current: 30, longest: 30, lastReviewDate: TODAY },
      lineIdsByColor: { white: ["a"], black: ["b"] },
      today: TODAY,
    });
    expect(Object.keys(badges.badges).sort()).toEqual(
      [
        "caro-mastered",
        "first-mastery",
        "first-recall",
        "london-mastered",
        "puzzle-100",
        "puzzle-25",
        "puzzle-first",
        "puzzle-hard-10",
        "repertoire-mastered",
        "retained-10",
        "streak-30",
        "streak-7",
      ].sort(),
    );
    for (const date of Object.values(badges.badges)) expect(date).toBe(TODAY);
    expect(badges.xp).toBe(0);
    expect(evaluateBadges(badges, {
      cards,
      streak: { current: 30, longest: 30, lastReviewDate: TODAY },
      lineIdsByColor: { white: ["a"], black: ["b"] },
      today: "2026-12-21",
    })).toBe(badges);
  });

  it("detects a passing Today review only for the earliest same-line review today", () => {
    const review = (overrides: Partial<ReviewEntry>): ReviewEntry => ({
      id: "r",
      lineId: "l1",
      date: TODAY,
      passed: true,
      mode: "session",
      timestamp: `${TODAY}T09:00:00.000Z`,
      ...overrides,
    });
    expect(todayReviewPass([review({})], TODAY)).toBe(true);
    expect(todayReviewPass([review({ passed: false, timestamp: `${TODAY}T08:00:00.000Z` }), review({})], TODAY)).toBe(false);
    expect(todayReviewPass([review({ mode: "practice", timestamp: `${TODAY}T08:00:00.000Z` }), review({})], TODAY)).toBe(false);
    expect(todayReviewPass([review({ date: "2026-12-19" })], TODAY)).toBe(false);
    expect(todayReviewPass([review({ lineId: "l1", passed: false }), review({ id: "r2", lineId: "l2" })], TODAY)).toBe(true);
  });

  it("plans puzzle band/focus from aggregates + retained log and picks a sorted set", () => {
    const profile: ProfileData = {
      username: "testplayer",
      chesscom: {
        username: "testplayer",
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
    const rewards = emptyRewards();
    rewards.puzzleLog["p1"] = { ...SAMPLE_ENTRY, band: "1000-1199", focus: "london", firstTrySolved: true };
    rewards.puzzleAggregates["1000-1199|middlegame-tactics"] = {
      attempted: 9,
      firstTrySolved: 7,
      solved: 7,
      xpAwarded: 56,
      attempts: 9,
    };
    rewards.puzzleAggregates["1200-1399|london"] = {
      attempted: 10,
      firstTrySolved: 5,
      solved: 5,
      xpAwarded: 50,
      attempts: 10,
    };
    expect(plannedPuzzleBand(profile, rewards)).toBe("1200-1399");
    expect(plannedFocus({ ...emptyRewards(), ...{
      puzzleAggregates: { "1000-1199|london": { attempted: 5, firstTrySolved: 2, solved: 2, xpAwarded: 0, attempts: 5 } },
    } })).toBe("london");
    expect(plannedFocus(emptyRewards())).toBe("all");

    const puzzles = [
      { id: "a", band: "1000-1199", focus: "london", rating: 1100 },
      { id: "b", band: "1000-1199", focus: "caro-kann", rating: 1000 },
      { id: "c", band: "1000-1199", focus: "london", rating: 1050 },
      { id: "d", band: "1200-1399", focus: "london", rating: 1250 },
    ] as const;
    const picked = pickPuzzleSet([...puzzles], rewards, "1000-1199", "london", 2);
    expect(picked.map((p) => p.id)).toEqual(["c", "a"]);
    expect(pickPuzzleSet([...puzzles], rewards, "1000-1199", "all", 5).map((p) => p.id)).toEqual([
      "b",
      "c",
      "a",
    ]);
  });

  it("ensures a deterministic puzzle of the day and prunes to 400 dates", () => {
    const core = {
      dailyCount: 2,
      dailyIndexes: [0, 1],
      puzzles: [
        { id: "li-a", band: "800-999" as const, focus: "london" as const },
        { id: "lx-b", band: "1000-1199" as const, focus: "middlegame-tactics" as const },
      ],
    };
    const day1 = ensurePuzzleOfDay(emptyRewards(), null, core, "2026-12-20");
    const day2 = ensurePuzzleOfDay(emptyRewards(), null, core, "2026-12-21");
    expect(day1.entry.puzzleId).not.toBe(day2.entry.puzzleId);
    expect(ensurePuzzleOfDay(day1.rewards, null, core, "2026-12-20").entry).toBe(day1.entry);
    expect(ensurePuzzleOfDay(day1.rewards, null, core, "2026-12-20").rewards).toBe(day1.rewards);
    expect(new Set([day1.entry.puzzleId, day2.entry.puzzleId])).toEqual(
      new Set(["li-a", "lx-b"]),
    );
    expect(day2.entry.source).toBe(
      day2.entry.puzzleId.startsWith("lx-")
        ? "lichess-open-masters"
        : "lichess-puzzle-db",
    );

    // Prune when >400 dates exist.
    const rewards = emptyRewards();
    for (let i = 0; i < 405; i += 1) {
      const date = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
      rewards.potdLog[date] = {
        ...day1.entry,
        puzzleId: `li-${i}`,
        sourceId: `li-${i}`,
      };
    }
    const ensured = ensurePuzzleOfDay(rewards, null, core, "2027-02-10");
    expect(Object.keys(ensured.rewards.potdLog)).toHaveLength(MAX_POTD_LOG_ENTRIES);
  });
});

describe("levels and starting band", () => {
  it("follows the PracticeXP curve (work/xp/practicexp-economy-20261229.md)", () => {
    expect(xpForLevel(0)).toBe(0);
    expect(xpForLevel(1)).toBe(120);
    expect(xpForLevel(5)).toBe(2_616);
    expect(xpForLevel(10)).toBe(11_627);
    expect(xpForLevel(15)).toBe(28_503);
    expect(xpForLevel(20)).toBe(54_238);
    expect(levelForXp(120)).toBe(1);
    expect(levelForXp(11_627)).toBe(10);
    let previous = -1;
    for (let xp = 0; xp <= 60_000; xp += 500) {
      const level = levelForXp(xp);
      expect(level).toBeGreaterThanOrEqual(previous);
      previous = level;
    }
    const progress = levelProgress(2_616);
    expect(progress.level).toBe(5);
    expect(progress.into).toBe(0);
    expect(progress.span).toBe(xpForLevel(6) - xpForLevel(5));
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

describe("puzzleBandStats POTD exclusion", () => {
  it("excludes POTD log entries from set counters when asked", () => {
    const rewards = {
      ...emptyRewards(),
      puzzleLog: {
        "p1": {
          date: "2026-12-19",
          source: "lichess-puzzle-db" as const,
          rating: 900,
          band: "800-999" as const,
          focus: "london" as const,
          solved: true,
          firstTrySolved: true,
          attempts: 1,
          xpAwarded: 6,
        },
        "potd-1": {
          date: "2026-12-19",
          source: "lichess-puzzle-db" as const,
          rating: 900,
          band: "800-999" as const,
          focus: "london" as const,
          solved: true,
          firstTrySolved: true,
          attempts: 1,
          xpAwarded: 6,
        },
      },
      potdLog: {
        "2026-12-19": {
          puzzleId: "potd-1",
          source: "lichess-puzzle-db" as const,
          sourceId: "potd-1",
          band: "800-999" as const,
          solved: true,
          firstTrySolved: true,
          attempts: 1,
          xpAwarded: 6,
        },
      },
    };
    expect(puzzleBandStats(rewards, "800-999")).toEqual({
      attempted: 2,
      firstTrySolved: 2,
    });
    expect(
      puzzleBandStats(rewards, "800-999", {
        excludePotdId: "potd-1",
        potdDate: "2026-12-19",
      }),
    ).toEqual({ attempted: 1, firstTrySolved: 1 });
    expect(
      puzzleBandStats(rewards, "1000-1199", {
        excludePotdId: "potd-1",
        potdDate: "2026-12-19",
      }),
    ).toEqual({ attempted: 0, firstTrySolved: 0 });
  });

  it("only excludes today's POTD id, not puzzles that were POTD on earlier days", () => {
    const rewards = {
      ...emptyRewards(),
      puzzleLog: {
        "old-potd": {
          date: "2026-12-18",
          source: "lichess-puzzle-db" as const,
          rating: 900,
          band: "800-999" as const,
          focus: "london" as const,
          solved: true,
          firstTrySolved: true,
          attempts: 1,
          xpAwarded: 6,
        },
        "today-potd": {
          date: "2026-12-19",
          source: "lichess-puzzle-db" as const,
          rating: 900,
          band: "800-999" as const,
          focus: "london" as const,
          solved: true,
          firstTrySolved: true,
          attempts: 1,
          xpAwarded: 6,
        },
      },
      potdLog: {
        "2026-12-18": {
          puzzleId: "old-potd",
          source: "lichess-puzzle-db" as const,
          sourceId: "old-potd",
          band: "800-999" as const,
          solved: true,
          firstTrySolved: true,
          attempts: 1,
          xpAwarded: 6,
        },
        "2026-12-19": {
          puzzleId: "today-potd",
          source: "lichess-puzzle-db" as const,
          sourceId: "today-potd",
          band: "800-999" as const,
          solved: true,
          firstTrySolved: true,
          attempts: 1,
          xpAwarded: 6,
        },
      },
    };
    expect(
      puzzleBandStats(rewards, "800-999", {
        excludePotdId: "today-potd",
        potdDate: "2026-12-19",
      }),
    ).toEqual({ attempted: 1, firstTrySolved: 1 });
  });

  it("uses today's dated POTD entry when a puzzle id repeats on an earlier date", () => {
    const rewards = {
      ...emptyRewards(),
      puzzleAggregates: {
        "800-999|london": {
          attempted: 1,
          firstTrySolved: 0,
          solved: 0,
          xpAwarded: 0,
          attempts: 1,
        },
      },
      potdLog: {
        "2026-12-18": {
          puzzleId: "same-id",
          source: "lichess-puzzle-db" as const,
          sourceId: "same-id",
          band: "1000-1199" as const,
          solved: true,
          firstTrySolved: true,
          attempts: 1,
          xpAwarded: 8,
        },
        "2026-12-19": {
          puzzleId: "same-id",
          source: "lichess-puzzle-db" as const,
          sourceId: "same-id",
          band: "800-999" as const,
          solved: false,
          firstTrySolved: false,
          attempts: 1,
          xpAwarded: 0,
        },
      },
    };
    expect(
      puzzleBandStats(rewards, "800-999", {
        excludePotdId: "same-id",
        potdDate: "2026-12-19",
      }),
    ).toEqual({ attempted: 0, firstTrySolved: 0 });
  });

  it("clamps at zero when the band aggregate does not include today's POTD attempt", () => {
    const rewards = {
      ...emptyRewards(),
      puzzleAggregates: {
        "1000-1199|london": {
          attempted: 2,
          firstTrySolved: 1,
          solved: 1,
          xpAwarded: 6,
          attempts: 2,
        },
      },
      potdLog: {
        "2026-12-19": {
          puzzleId: "today-potd",
          source: "lichess-puzzle-db" as const,
          sourceId: "today-potd",
          band: "800-999" as const,
          solved: true,
          firstTrySolved: true,
          attempts: 1,
          xpAwarded: 6,
        },
      },
    };
    expect(
      puzzleBandStats(rewards, "800-999", {
        excludePotdId: "today-potd",
        potdDate: "2026-12-19",
      }),
    ).toEqual({ attempted: 0, firstTrySolved: 0 });
    expect(
      puzzleBandStats(rewards, "1000-1199", {
        excludePotdId: "today-potd",
        potdDate: "2026-12-19",
      }),
    ).toEqual({ attempted: 2, firstTrySolved: 1 });
  });

  it("excludes today's POTD after its log entry has compacted into puzzleAggregates", () => {
    const rewards = {
      ...emptyRewards(),
      puzzleAggregates: {
        "800-999|london": {
          attempted: 1,
          firstTrySolved: 1,
          solved: 1,
          xpAwarded: 6,
          attempts: 1,
        },
      },
      potdLog: {
        "2026-12-19": {
          puzzleId: "today-potd",
          source: "lichess-puzzle-db" as const,
          sourceId: "today-potd",
          band: "800-999" as const,
          solved: true,
          firstTrySolved: true,
          attempts: 1,
          xpAwarded: 6,
        },
      },
    };
    expect(puzzleBandStats(rewards, "800-999")).toEqual({
      attempted: 1,
      firstTrySolved: 1,
    });
    expect(
      puzzleBandStats(rewards, "800-999", {
        excludePotdId: "today-potd",
        potdDate: "2026-12-19",
      }),
    ).toEqual({ attempted: 0, firstTrySolved: 0 });
    expect(
      puzzleBandStats(rewards, "800-999", {
        excludePotdId: "other",
        potdDate: "2026-12-19",
      }),
    ).toEqual({ attempted: 1, firstTrySolved: 1 });
  });
});
