import { describe, expect, it } from "vitest";
import {
  applyPositionAttempt,
  awardDailyGoal,
  awardMilestone,
  cloneRewards,
  emptyRewards,
  levelForXp,
  levelProgress,
  markMilestonesClaimed,
  milestoneXp,
  positionBaseXp,
  readRewards,
  sessionPositionsToday,
  syncXp,
  tierForLevel,
  xpForLevel,
} from "./rewards";
import type { RewardsData } from "./types";

// Rules and acceptance criteria: work/xp/practicexp-economy-20261229.md (AC-1..AC-6).
// Constants mirror tools/xp/config-practicexp.mjs; reference logic
// tools/xp/lib/practicexp.mjs and simulator tools/xp/simulate-practicexp.mjs.

const attempt = (
  rewards: RewardsData,
  overrides: Partial<Parameters<typeof applyPositionAttempt>[1]> = {},
) =>
  applyPositionAttempt(rewards, {
    subject: "london:d5",
    day: "2026-12-29",
    mode: "session",
    outcome: "pass",
    intervalAfterDays: 1,
    firstEverPass: true,
    streakDays: 0,
    ...overrides,
  });

describe("AC-1 curve and chess-piece tiers", () => {
  it("uses step(L)=round(120*L^1.3) cumulatively", () => {
    expect(xpForLevel(0)).toBe(0);
    expect(xpForLevel(1)).toBe(120);
    expect(xpForLevel(5)).toBe(2_616);
    expect(xpForLevel(10)).toBe(11_627);
    expect(xpForLevel(15)).toBe(28_503);
    expect(xpForLevel(20)).toBe(54_238);
    expect(xpForLevel(21)).toBe(60_520);
  });

  it("inverts levelForXp for levels 0..50", () => {
    for (let level = 0; level <= 50; level += 1) {
      const threshold = xpForLevel(level);
      expect(levelForXp(threshold)).toBe(level);
      if (level > 0) {
        expect(levelForXp(threshold - 1)).toBe(level - 1);
      }
    }
    expect(levelForXp(-50)).toBe(0);
    expect(levelForXp(Number.NaN)).toBe(0);
    const progress = levelProgress(2_616);
    expect(progress.level).toBe(5);
    expect(progress.fraction).toBe(0);
    expect(progress.span).toBe(xpForLevel(6) - xpForLevel(5));
  });

  it("maps levels to Pawn..King tier bands", () => {
    const bands: Array<[number[], string]> = [
      [[0, 1, 4], "Pawn"],
      [[5, 7, 9], "Knight"],
      [[10, 12, 14], "Bishop"],
      [[15, 17, 19], "Rook"],
      [[20, 22, 24], "Queen"],
      [[25, 40, 999], "King"],
    ];
    for (const [levels, name] of bands) {
      for (const level of levels) {
        expect(tierForLevel(level).name).toBe(name);
      }
    }
    expect(levelForXp(53_600)).toBe(19);
    expect(tierForLevel(levelForXp(53_600)).name).toBe("Rook");
  });
});

describe("AC-2 position awards", () => {
  it("pays base by interval tier plus accuracy, attributing sources", () => {
    expect(positionBaseXp(1, true)).toBe(5);
    expect(positionBaseXp(1, false)).toBe(4);
    expect(positionBaseXp(3, false)).toBe(4);
    expect(positionBaseXp(4, false)).toBe(6);
    expect(positionBaseXp(20, false)).toBe(6);
    expect(positionBaseXp(21, false)).toBe(10);

    const first = emptyRewards();
    const learned = attempt(first);
    expect(learned).toMatchObject({
      xp: 7,
      baseXp: 5,
      accuracyXp: 2,
      streakXp: 0,
      tier: "learned",
      paid: true,
    });
    expect(first.xpBySource).toMatchObject({ position: 5, accuracy: 2, streak: 0 });
    expect(first.xp).toBe(7);

    const learning = emptyRewards();
    expect(attempt(learning, { intervalAfterDays: 3, firstEverPass: false }).xp).toBe(6);
    const building = emptyRewards();
    expect(attempt(building, { intervalAfterDays: 4, firstEverPass: false }).xp).toBe(8);
    expect(attempt(emptyRewards(), { intervalAfterDays: 20, firstEverPass: false }).xp).toBe(8);
    const retained = emptyRewards();
    expect(attempt(retained, { intervalAfterDays: 21, firstEverPass: false }).xp).toBe(12);
    expect(retained.xpBySource).toMatchObject({ position: 10, accuracy: 2, streak: 0 });
    expect(retained.xp).toBe(12);
  });

  it("applies small streak multipliers to base+accuracy and records extra in streak", () => {
    const d6 = emptyRewards();
    expect(attempt(d6, { intervalAfterDays: 21, firstEverPass: false, streakDays: 6 }).xp).toBe(12);
    expect(d6.xpBySource.streak).toBe(0);

    const d7 = emptyRewards();
    expect(attempt(d7, { intervalAfterDays: 21, firstEverPass: false, streakDays: 7 }).xp).toBe(13);
    expect(d7.xpBySource).toMatchObject({ position: 10, accuracy: 2, streak: 1 });

    const d30 = emptyRewards();
    expect(attempt(d30, { intervalAfterDays: 21, firstEverPass: false, streakDays: 30 }).xp).toBe(13);
    expect(d30.xpBySource.streak).toBe(1);

    const d90 = emptyRewards();
    // 12 * 1.15 = 13.8 -> 14.
    expect(attempt(d90, { intervalAfterDays: 21, firstEverPass: false, streakDays: 90 }).xp).toBe(14);
    expect(d90.xpBySource.streak).toBe(2);
  });
});

describe("AC-3 anti-farming and no time input", () => {
  it("pays once per subject per local day; replay, practice and failure do not pay", () => {
    const rewards = emptyRewards();
    const first = attempt(rewards, { day: "2026-12-29" });
    expect(first.paid).toBe(true);
    const beforeReplay = { ...rewards, xpBySource: { ...rewards.xpBySource } };
    const sameDay = attempt(rewards, { day: "2026-12-29" });
    expect(sameDay).toMatchObject({ xp: 0, paid: false, blocked: "replay" });
    expect(rewards.xp).toBe(beforeReplay.xp);
    expect(rewards.xpBySource).toEqual(beforeReplay.xpBySource);

    // Next local day pays again.
    const nextDay = attempt(rewards, { day: "2026-12-30", intervalAfterDays: 3, firstEverPass: false });
    expect(nextDay.paid).toBe(true);
    expect(nextDay.xp).toBe(6);

    // A stale earlier day is rejected.
    const stale = attempt(rewards, { day: "2026-12-28" });
    expect(stale).toMatchObject({ xp: 0, paid: false, blocked: "replay" });
  });

  it("practice mode pays 0 and does not consume the session attempt", () => {
    const rewards = emptyRewards();
    const practice = attempt(rewards, { mode: "practice" });
    expect(practice).toMatchObject({ xp: 0, paid: false, blocked: "practice" });
    expect(rewards.positionDay).toEqual({});
    expect(rewards.xp).toBe(0);
    const session = attempt(rewards, { mode: "session" });
    expect(session.paid).toBe(true);
    expect(session.xp).toBe(7);
  });

  it("miss or hint pays 0 and blocks a later same-day pass; next day pays", () => {
    const rewards = emptyRewards();
    const miss = attempt(rewards, { outcome: "miss" });
    expect(miss).toMatchObject({ xp: 0, paid: false, blocked: "failure" });
    expect(rewards.xp).toBe(0);
    expect(rewards.positionDay["london:d5"]).toBe("2026-12-29");
    const retry = attempt(rewards, { outcome: "pass" });
    expect(retry).toMatchObject({ xp: 0, paid: false, blocked: "replay" });
    expect(rewards.xp).toBe(0);
    const nextDay = attempt(rewards, { day: "2026-12-30", outcome: "pass" });
    expect(nextDay.paid).toBe(true);

    const hinted = emptyRewards();
    expect(attempt(hinted, { outcome: "hint" })).toMatchObject({ xp: 0, blocked: "failure" });
    expect(attempt(hinted, { outcome: "pass" })).toMatchObject({ xp: 0, blocked: "replay" });
  });

  it("has no time/speed input at all", () => {
    const rewards = emptyRewards();
    const input = {
      subject: "s",
      day: "2026-12-29",
      mode: "session" as const,
      outcome: "pass" as const,
      intervalAfterDays: 1,
      firstEverPass: true,
    };
    // Extra time-like fields are ignored: no payout path reads time.
    expect(attempt(rewards, { ...input, elapsedMs: 100 } as never).xp).toBe(7);
    const slow = emptyRewards();
    expect(attempt(slow, { ...input, elapsedMs: 999_999 } as never).xp).toBe(7);
  });
});

describe("AC-4 daily goal", () => {
  it("pays +10 once per local day at 10 finished session positions and never caps", () => {
    const rewards = emptyRewards();
    expect(awardDailyGoal(rewards, { day: "2026-12-29", positionsDone: 9 })).toBe(0);
    expect(awardDailyGoal(rewards, { day: "2026-12-29", positionsDone: 10 })).toBe(10);
    expect(rewards.xpBySource.dailyGoal).toBe(10);
    expect(rewards.dailyGoalDay).toBe("2026-12-29");
    expect(resetAndAward(rewards)).toBe(0);
    // Positions after the target still pay base XP.
    const paid = attempt(rewards, { subject: "pos-11", day: "2026-12-29" });
    expect(paid.paid).toBe(true);
    // Next local day pays again.
    expect(awardDailyGoal(rewards, { day: "2026-12-30", positionsDone: 10 })).toBe(10);
    expect(rewards.xpBySource.dailyGoal).toBe(20);
  });

  it("counts pass or fail session positions only", () => {
    const reviews = [
      { date: "2026-12-29", mode: "session" as const },
      { date: "2026-12-29", mode: "session" as const, kind: "opening-card" as const },
      { date: "2026-12-29", mode: "practice" as const },
      { date: "2026-12-28", mode: "session" as const },
    ];
    expect(sessionPositionsToday(reviews as never, "2026-12-29")).toBe(1);
  });
});

function resetAndAward(rewards: RewardsData): number {
  return awardDailyGoal(rewards, { day: "2026-12-29", positionsDone: 99 });
}

describe("AC-5 milestones", () => {
  it("pays each known prefix its exact bonus once and ignores unknown ids", () => {
    const expected: Array<[string, number]> = [
      ["first-position", 5],
      ["first-solid", 20],
      ["family-learned:london:d5", 25],
      ["family-solid:london:d5", 50],
      ["solid-10:london", 25],
      ["solid-25:london", 60],
      ["solid-50:london", 120],
      ["weak-cleared:london:d5", 5],
    ];
    for (const [id, xp] of expected) {
      expect(milestoneXp(id)).toBe(xp);
      const rewards = emptyRewards();
      expect(awardMilestone(rewards, { milestoneId: id, day: "2026-12-29" })).toBe(xp);
      expect(rewards.xpBySource.milestone).toBe(xp);
      expect(rewards.granted[`milestone:${id}`]).toBe("2026-12-29");
      // Idempotent through granted["milestone:<id>"].
      expect(awardMilestone(rewards, { milestoneId: id, day: "2026-12-30" })).toBe(0);
      expect(rewards.xpBySource.milestone).toBe(xp);
    }
    expect(milestoneXp("solid-7:london")).toBe(0);
    expect(milestoneXp("something-else")).toBe(0);
    const rewards = emptyRewards();
    expect(awardMilestone(rewards, { milestoneId: "solid-7:london", day: "2026-12-29" })).toBe(0);
    expect(rewards.granted).toEqual({});
  });

  it("markMilestonesClaimed marks without paying XP", () => {
    const rewards = emptyRewards();
    const marked = markMilestonesClaimed(
      rewards,
      ["first-position", "solid-10:london", "family-learned:london:d5"],
      "2026-12-29",
    );
    expect(marked).toBe(3);
    expect(rewards.xp).toBe(0);
    expect(rewards.xpBySource.milestone).toBe(0);
    expect(rewards.granted["milestone:first-position"]).toBe("2026-12-29");
    expect(
      awardMilestone(rewards, { milestoneId: "first-position", day: "2026-12-30" }),
    ).toBe(0);
  });
});

describe("AC-6 data shape, migration and invariants", () => {
  it("migrates a legacy save without changing XP", () => {
    const legacy = readRewards({
      version: 1,
      xp: 32_776,
      xpBySource: { review: 20_000, mastery: 5_000, puzzle: 6_000, streak: 1_500, potd: 276 },
      granted: { "mastery:london:d5": "2026-12-01", "milestone:first-position": "2026-12-02" },
      bestInterval: { "london:d5": 21 },
      badges: { "first-recall": "2026-12-01" },
    });
    expect(legacy.xp).toBe(32_776);
    expect(legacy.xpBySource).toEqual({
      review: 20_000,
      mastery: 5_000,
      puzzle: 6_000,
      streak: 1_500,
      potd: 276,
      position: 0,
      accuracy: 0,
      milestone: 0,
      dailyGoal: 0,
    });
    expect(legacy.positionDay).toEqual({});
    expect(legacy.dailyGoalDay).toBeNull();
    expect(legacy.granted["milestone:first-position"]).toBe("2026-12-02");
    expect(legacy.badges).toEqual({ "first-recall": "2026-12-01" });
    expect(levelForXp(legacy.xp)).toBe(15);
    expect(tierForLevel(levelForXp(legacy.xp)).name).toBe("Rook");
  });

  it("sanitises positionDay/dailyGoalDay and round-trips new fields", () => {
    const rewards = readRewards({
      xpBySource: { position: 12, accuracy: 4, milestone: 5, dailyGoal: 10 },
      positionDay: {
        "london:d5": "2026-12-29",
        bad: "not-a-date",
        "": "2026-12-29",
        stale: 4,
      },
      dailyGoalDay: "bad",
    });
    expect(rewards.positionDay).toEqual({ "london:d5": "2026-12-29" });
    expect(rewards.dailyGoalDay).toBeNull();
    expect(rewards.xp).toBe(31);
    const copy = cloneRewards(rewards);
    copy.positionDay["london:d5"] = "2026-12-30";
    expect(rewards.positionDay["london:d5"]).toBe("2026-12-29");
    copy.dailyGoalDay = "2026-12-29";
    expect(rewards.dailyGoalDay).toBeNull();
    const reread = readRewards(copy);
    expect(reread.xp).toBe(31);
    expect(reread.positionDay["london:d5"]).toBe("2026-12-30");
    expect(reread.dailyGoalDay).toBe("2026-12-29");
  });

  it("keeps xp equal to the sum of all nine sources and never decreases", () => {
    let seed = 20261229;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    let rewards = readRewards({
      xpBySource: { review: 100, mastery: 50, puzzle: 20, streak: 10, potd: 5 },
    });
    const subjects = ["london:a", "london:b", "caro:c", "pirc:d"];
    const days = ["2026-12-28", "2026-12-29", "2026-12-30"];
    for (let i = 0; i < 400; i += 1) {
      const before = rewards.xp;
      const subject = subjects[Math.floor(rand() * subjects.length)];
      const day = days[Math.floor(rand() * days.length)];
      const mode = rand() < 0.75 ? "session" : "practice";
      const outcome = rand() < 0.6 ? "pass" : rand() < 0.5 ? "miss" : "hint";
      const interval = [1, 3, 4, 20, 21, 40][Math.floor(rand() * 6)];
      attempt(rewards, {
        subject,
        day,
        mode,
        outcome,
        intervalAfterDays: interval,
        firstEverPass: rand() < 0.3,
        streakDays: Math.floor(rand() * 100),
      });
      if (rand() < 0.4) {
        awardDailyGoal(rewards, { day, positionsDone: 10 + Math.floor(rand() * 5) });
      }
      if (rand() < 0.2) {
        const ids = [
          "first-position",
          "solid-10:london",
          "family-solid:london:d5",
          `weak-cleared:${subject}`,
        ];
        awardMilestone(rewards, { milestoneId: ids[Math.floor(rand() * ids.length)], day });
      }
      syncXp(rewards);
      const sum = Object.values(rewards.xpBySource).reduce((a, b) => a + b, 0);
      expect(rewards.xp).toBe(sum);
      expect(rewards.xp).toBeGreaterThanOrEqual(before);
    }
  });
});
