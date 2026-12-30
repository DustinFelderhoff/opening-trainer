import { describe, expect, it } from "vitest";
import {
  applyRestDayIfNeeded,
  buildReviewQueue,
  buildTodayQueue,
  commitGrade,
  dueLineIds,
  effectiveNewLineLimit,
  emptyProgress,
  introducedTodayCount,
  learningOrder,
  lineStatus,
  markLineLearned,
  NEW_LINES_CHOICES,
  NEW_LINES_PER_DAY,
  nextLearningLineId,
  nextNewLinesBoost,
  plural,
  progressImportSummary,
  readNewLinesBoost,
  readNewLinesPerDay,
  remainingNewAllowance,
  startLearningSession,
  unintroducedLineIds,
} from "./progress";
import { emptyRewards } from "./rewards";
import { newCard } from "./srs";
import { emptyStreakMeta, streakStatus } from "./streak";
import type { OpeningLine, ProgressData, Repertoire } from "./types";

const TODAY = "2026-12-19";
const TOMORROW = "2026-12-20";

function line(id: string, color: "white" | "black" = "white"): OpeningLine {
  return {
    id,
    name: `Line ${id}`,
    eco: "D02",
    color,
    moves: color === "white" ? ["d4", "d5"] : ["e4", "c6"],
  };
}

const REPERTOIRE: Repertoire = {
  source: "test",
  generated: "2026-12-19T00:00:00.000Z",
  openings: ["l1", "l2", "l3", "l4", "l5", "l6", "l7"].map((id) => line(id)),
};

describe("progress status and daily plan", () => {
  it("derives new / learning / mastered from the SRS card", () => {
    const progress = emptyProgress();
    expect(lineStatus(progress, "l1")).toBe("new");

    const withLearning: ProgressData = {
      ...progress,
      cards: { ...progress.cards, l1: newCard("l1", TODAY) },
    };
    expect(lineStatus(withLearning, "l1")).toBe("learning");

    const withMastered: ProgressData = {
      ...withLearning,
      cards: {
        ...withLearning.cards,
        l1: { ...newCard("l1", TODAY), intervalDays: 21, reps: 5 },
      },
    };
    expect(lineStatus(withMastered, "l1")).toBe("mastered");
    expect(lineStatus(withMastered, "l2")).toBe("new");
  });

  it("introduces at most 5 new lines per day from Today", () => {
    expect(NEW_LINES_PER_DAY).toBe(5);
    const progress = emptyProgress();
    expect(remainingNewAllowance(progress, TODAY)).toBe(5);
    expect(unintroducedLineIds(REPERTOIRE, progress)).toHaveLength(7);
    expect(buildTodayQueue(REPERTOIRE, progress, TODAY)).toEqual([
      "l1",
      "l2",
      "l3",
      "l4",
      "l5",
    ]);
  });

  it("records Learn completion as an introduction due today without a review", () => {
    const learned = markLineLearned(emptyProgress(), "l1", TODAY);
    expect(learned.cards.l1).toEqual(newCard("l1", TODAY));
    expect(learned.introduced).toEqual({ l1: TODAY });
    expect(learned.reviews).toHaveLength(0);
    expect(learned.streak.current).toBe(0);
    expect(lineStatus(learned, "l1")).toBe("learning");
    expect(introducedTodayCount(learned, TODAY)).toBe(1);
    expect(remainingNewAllowance(learned, TODAY)).toBe(4);
    // Due card comes first, then four more new lines fill the remaining allowance.
    expect(buildTodayQueue(REPERTOIRE, learned, TODAY)).toEqual([
      "l1",
      "l2",
      "l3",
      "l4",
      "l5",
    ]);
    // Idempotent: a second Learn completion does not change anything.
    expect(markLineLearned(learned, "l1", TODAY)).toBe(learned);
  });

  it("wires review XP, streak bonus and badges into commitGrade", () => {
    const lineIdsByColor = { white: ["l1"], black: [] };
    const first = commitGrade(
      emptyProgress(),
      "l1",
      true,
      TODAY,
      "session",
      undefined,
      lineIdsByColor,
    );
    // PracticeXP rules: learned 5 + accuracy 2 (work/xp/practicexp-economy-20261229.md).
    expect(first.xpGained).toBe(7);
    expect(first.progress.rewards?.xpBySource).toMatchObject({
      review: 0,
      position: 5,
      accuracy: 2,
      streak: 0,
    });
    expect(first.progress.rewards?.positionDay.l1).toBe(TODAY);
    expect(first.progress.rewards?.bestInterval.l1).toBe(1);
    expect(first.unlockedBadgeIds).toEqual(["first-recall"]);
    expect(first.progress.rewards?.badges["first-recall"]).toBe(TODAY);

    const practice = commitGrade(
      first.progress,
      "l1",
      true,
      TODAY,
      "practice",
      undefined,
      lineIdsByColor,
    );
    expect(practice.xpGained).toBe(0);
    expect(practice.progress.rewards).toBe(first.progress.rewards);

    const failed = commitGrade(
      first.progress,
      "l1",
      false,
      TODAY,
      "session",
      undefined,
      lineIdsByColor,
    );
    expect(failed.xpGained).toBe(0);
    expect(failed.progress.rewards).toBe(first.progress.rewards);

    // High-water pass with mastery payout.
    const masteredBase = emptyProgress();
    masteredBase.cards.l1 = {
      lineId: "l1",
      ease: 2.5,
      intervalDays: 10,
      reps: 3,
      due: TODAY,
      lapses: 0,
    };
    masteredBase.rewards = {
      ...emptyRewards(),
      bestInterval: { l1: 5 },
      granted: { "review:l1:2026-01-01": "2026-01-01" },
      xpBySource: { ...emptyRewards().xpBySource, review: 5 },
      xp: 5,
      stats: { ...emptyRewards().stats, passedReviews: 1 },
    };
    const mastered = commitGrade(
      masteredBase,
      "l1",
      true,
      TODAY,
      "session",
      undefined,
      lineIdsByColor,
    );
    // intervalAfter = round(10*2.5)=25: retained base 10 + accuracy 2; no legacy mastery XP.
    expect(mastered.intervalAfterDays).toBe(25);
    expect(mastered.bestInterval).toBe(25);
    expect(mastered.masteryBonus).toBe(true);
    expect(mastered.xpGained).toBe(10 + 2);
    expect(mastered.progress.rewards?.xpBySource).toMatchObject({
      review: 5,
      position: 10,
      accuracy: 2,
      mastery: 0,
    });
    expect(mastered.unlockedBadgeIds).toEqual(
      expect.arrayContaining(["first-mastery", "london-mastered"]),
    );
  });

  it("applies once-per-day XP, failure blocking and the daily goal target", () => {
    // A failed session attempt records the day and blocks a same-day pass.
    const failed = commitGrade(emptyProgress(), "a", false, TODAY, "session");
    expect(failed.xpGained).toBe(0);
    expect(failed.progress.rewards?.positionDay.a).toBe(TODAY);
    const retry = commitGrade(failed.progress, "a", true, TODAY, "session");
    expect(retry.xpGained).toBe(0);
    expect(retry.progress.rewards?.xp).toBe(0);

    let progress = retry.progress;
    for (let i = 0; i < 10; i += 1) {
      const next = commitGrade(progress, `pos-${i}`, true, TODAY, "session");
      progress = next.progress;
    }
    // Count includes the failed attempt and retry, so the goal pays once at 10.
    expect(progress.rewards?.xpBySource.dailyGoal).toBe(10);
    expect(progress.rewards?.dailyGoalDay).toBe(TODAY);
    const goalBefore = progress.rewards?.xpBySource.dailyGoal ?? 0;
    // Positions after the target still pay and never re-trigger the goal bonus.
    const extra = commitGrade(progress, "pos-extra", true, TODAY, "session");
    expect(extra.xpGained).toBe(7);
    expect(extra.progress.rewards?.xpBySource.dailyGoal).toBe(goalBefore);
  });

  it("pays first-position and solid milestones once from the card store", () => {
    const first = commitGrade(emptyProgress(), "london:root", true, TODAY, "session");
    // Learned 5 + accuracy 2 + first-position milestone 5.
    expect(first.xpGained).toBe(12);
    expect(first.progress.rewards?.xpBySource).toMatchObject({
      position: 5,
      accuracy: 2,
      milestone: 5,
    });
    expect(first.progress.rewards?.granted["milestone:first-position"]).toBe(TODAY);

    const base = emptyProgress();
    base.cards["london:root"] = {
      lineId: "london:root",
      ease: 2.5,
      intervalDays: 10,
      reps: 3,
      due: TODAY,
      lapses: 0,
    };
    base.rewards = {
      ...emptyRewards(),
      granted: { "milestone:first-position": "2026-01-01" },
    };
    const solid = commitGrade(base, "london:root", true, TODAY, "session");
    // intervalAfter = round(10*2.5) = 25 -> retained 10 + accuracy 2 + first-solid 20.
    expect(solid.xpGained).toBe(10 + 2 + 20);
    expect(solid.progress.rewards?.granted["milestone:first-solid"]).toBe(TODAY);
  });

  it("passing a new line creates a learning card due tomorrow and logs the review", () => {
    const result = commitGrade(emptyProgress(), "l1", true, TODAY, "session");
    expect(result.firstIntroduction).toBe(true);
    expect(result.card).toMatchObject({
      lineId: "l1",
      reps: 1,
      intervalDays: 1,
      due: TOMORROW,
      lapses: 0,
    });
    expect(result.review).toMatchObject({
      lineId: "l1",
      date: TODAY,
      passed: true,
      mode: "session",
    });
    expect(result.progress.introduced).toEqual({ l1: TODAY });
    expect(result.progress.streak).toEqual({
      current: 1,
      longest: 1,
      lastReviewDate: TODAY,
    });
    expect(lineStatus(result.progress, "l1")).toBe("learning");
    expect(dueLineIds(REPERTOIRE, result.progress, TODAY)).toEqual([]);
  });

  it("failing a new line in practice keeps it due today without keeping the streak", () => {
    const result = commitGrade(emptyProgress(), "l1", false, TODAY, "practice");
    expect(result.card).toMatchObject({
      ease: 2.3,
      intervalDays: 0,
      reps: 0,
      due: TODAY,
      lapses: 1,
    });
    expect(result.review.passed).toBe(false);
    expect(dueLineIds(REPERTOIRE, result.progress, TODAY)).toEqual(["l1"]);
    // Solo practice never qualifies as a kept day.
    expect(result.progress.streak.current).toBe(0);
    expect(result.progress.streakMeta).toEqual(emptyStreakMeta());
    expect(streakStatus(result.progress.streak, result.progress.streakMeta ?? emptyStreakMeta(), TODAY).state).toBe("none");
  });

  it("a failing due Today review still keeps the day; practice then Today keeps once", () => {
    const practice = commitGrade(emptyProgress(), "l1", false, TODAY, "practice");
    expect(practice.progress.streak.current).toBe(0);
    const session = commitGrade(practice.progress, "l1", false, TODAY, "session");
    expect(session.progress.streak).toEqual({
      current: 1,
      longest: 1,
      lastReviewDate: TODAY,
    });
    expect(session.progress.streakMeta?.frozenDates).toEqual([]);
  });

  it("non-due session re-drills do not keep a day", () => {
    const base = emptyProgress();
    base.cards.l1 = { ...newCard("l1", TODAY), due: TOMORROW };
    expect(applyRestDayIfNeeded(base, REPERTOIRE, TODAY)).toBe(base);
    const graded = commitGrade(base, "l1", true, TODAY, "session");
    expect(graded.progress.streak.current).toBe(0);
  });

  it("records a Rest Day when the Today queue is empty and a run exists", () => {
    const base = emptyProgress();
    base.streak = { current: 3, longest: 5, lastReviewDate: "2026-12-18" };
    for (const opening of REPERTOIRE.openings) {
      base.cards[opening.id] = { ...newCard(opening.id, TODAY), due: TOMORROW };
      base.introduced[opening.id] = "2026-12-18";
    }
    const adjusted = applyRestDayIfNeeded(base, REPERTOIRE, TODAY);
    expect(adjusted.streak).toEqual({
      current: 3,
      longest: 5,
      lastReviewDate: TODAY,
    });
    expect(adjusted.streakMeta?.autoRestDates).toEqual([TODAY]);
    expect(adjusted.streakMeta?.graceTokens).toBe(2);
    // A non-empty queue does not create a Rest Day.
    expect(applyRestDayIfNeeded(emptyProgress(), REPERTOIRE, TODAY)).toEqual(emptyProgress());
  });

  it("counts all reviews on the same day once for the streak", () => {
    let progress = emptyProgress();
    progress = commitGrade(progress, "l1", true, TODAY).progress;
    progress = commitGrade(progress, "l2", false, TODAY).progress;
    expect(progress.reviews).toHaveLength(2);
    expect(progress.streak).toEqual({ current: 1, longest: 1, lastReviewDate: TODAY });
    expect(progress.streak.current).toBe(1);
  });

  it("accepts an explicit new-line limit for allowance, queue and rest-day check", () => {
    expect(NEW_LINES_CHOICES).toEqual([5, 10, 15]);
    let progress = emptyProgress();
    for (const id of ["l1", "l2", "l3", "l4", "l5"]) {
      progress = commitGrade(progress, id, true, TODAY).progress;
    }
    expect(remainingNewAllowance(progress, TODAY)).toBe(0);
    expect(remainingNewAllowance(progress, TODAY, 10)).toBe(5);
    expect(remainingNewAllowance(progress, TODAY, 15)).toBe(10);
    expect(buildTodayQueue(REPERTOIRE, progress, TODAY, 5)).toEqual([]);
    expect(buildTodayQueue(REPERTOIRE, progress, TODAY, 10)).toEqual(["l6", "l7"]);

    // A same-day boost keeps the rest-day check from misreading the queue as empty.
    const withRun: ProgressData = {
      ...progress,
      streak: { current: 3, longest: 5, lastReviewDate: "2026-12-18" },
    };
    const restDay = applyRestDayIfNeeded(withRun, REPERTOIRE, TODAY);
    expect(restDay.streakMeta?.autoRestDates).toEqual([TODAY]);
    const boosted = applyRestDayIfNeeded(withRun, REPERTOIRE, TODAY, false, 10);
    expect(boosted).toBe(withRun);
    expect(boosted.streakMeta?.autoRestDates ?? []).toEqual([]);
  });

  it("accumulates and caps the in-place new-line boost", () => {
    const first = nextNewLinesBoost(null, TODAY, 20);
    expect(first).toEqual({ date: TODAY, extra: 5 });
    expect(nextNewLinesBoost(first, TODAY, 20)).toEqual({
      date: TODAY,
      extra: 10,
    });
    // A stale date starts a fresh boost; extra never exceeds the remaining pool.
    expect(nextNewLinesBoost({ date: TOMORROW, extra: 10 }, TODAY, 20)).toEqual({
      date: TODAY,
      extra: 5,
    });
    expect(nextNewLinesBoost({ date: TODAY, extra: 10 }, TODAY, 4)).toEqual({
      date: TODAY,
      extra: 4,
    });
    expect(nextNewLinesBoost({ date: TODAY, extra: 10 }, TODAY, 0)).toEqual({
      date: TODAY,
      extra: 0,
    });
  });

  it("round-trips Settings 10/15 through meta and resets to defaults when cleared", () => {
    const meta = new Map<string, unknown>();
    meta.set("newLinesPerDay", 10);
    expect(readNewLinesPerDay(meta.get("newLinesPerDay"))).toBe(10);
    meta.set("newLinesPerDay", 15);
    expect(readNewLinesPerDay(meta.get("newLinesPerDay"))).toBe(15);
    meta.set("newLinesBoost", { date: TODAY, extra: 5 });
    expect(readNewLinesBoost(meta.get("newLinesBoost"), TODAY)).toBe(5);
    // Reset clears both meta keys; readers fall back to the 5-line default.
    meta.delete("newLinesPerDay");
    meta.delete("newLinesBoost");
    expect(readNewLinesPerDay(meta.get("newLinesPerDay"))).toBe(5);
    expect(readNewLinesBoost(meta.get("newLinesBoost"), TODAY)).toBe(0);
  });

  it("reads the new-lines-per-day default and same-day boost safely", () => {
    expect(NEW_LINES_PER_DAY).toBe(5);
    expect(readNewLinesPerDay(5)).toBe(5);
    expect(readNewLinesPerDay(10)).toBe(10);
    expect(readNewLinesPerDay(15)).toBe(15);
    expect(readNewLinesPerDay(7)).toBe(5);
    expect(readNewLinesPerDay("10")).toBe(5);
    expect(readNewLinesPerDay(null)).toBe(5);
    expect(readNewLinesPerDay(undefined)).toBe(5);

    expect(effectiveNewLineLimit(5, 5, TODAY, TODAY)).toBe(10);
    expect(effectiveNewLineLimit(5, 10, TODAY, TODAY)).toBe(15);
    expect(effectiveNewLineLimit(5, 5, TOMORROW, TODAY)).toBe(5);
    expect(effectiveNewLineLimit(5, 5, null, TODAY)).toBe(5);

    expect(readNewLinesBoost({ date: TODAY, extra: 5 }, TODAY)).toBe(5);
    expect(readNewLinesBoost({ date: TODAY, extra: 10 }, TODAY)).toBe(10);
    expect(readNewLinesBoost({ date: TOMORROW, extra: 5 }, TODAY)).toBe(0);
    expect(readNewLinesBoost({ date: TODAY, extra: -5 }, TODAY)).toBe(0);
    expect(readNewLinesBoost({ date: TODAY, extra: 2.5 }, TODAY)).toBe(0);
    expect(readNewLinesBoost({ date: TODAY, extra: "5" }, TODAY)).toBe(0);
    expect(readNewLinesBoost({ extra: 5 }, TODAY)).toBe(0);
    expect(readNewLinesBoost(null, TODAY)).toBe(0);
    expect(readNewLinesBoost([5], TODAY)).toBe(0);
  });

  it("stops adding new lines once 5 have been introduced today, but not the next day", () => {
    let progress = emptyProgress();
    for (const id of ["l1", "l2", "l3", "l4", "l5"]) {
      progress = commitGrade(progress, id, true, TODAY).progress;
    }
    expect(remainingNewAllowance(progress, TODAY)).toBe(0);
    expect(buildTodayQueue(REPERTOIRE, progress, TODAY)).toEqual([]);

    // Next day: all five passed cards are due and two new lines remain.
    const tomorrow = commitGrade(progress, "l6", true, TOMORROW).progress;
    expect(remainingNewAllowance(tomorrow, TOMORROW)).toBe(4);
    expect(buildTodayQueue(REPERTOIRE, tomorrow, TOMORROW)).toEqual(
      expect.arrayContaining(["l1", "l2", "l3", "l4", "l5", "l7"]),
    );
    expect(buildTodayQueue(REPERTOIRE, tomorrow, TOMORROW)).toHaveLength(6);
  });

  it("orders due cards most overdue first and ignores cards for unknown lines", () => {
    const progress = emptyProgress();
    progress.cards["l1"] = { ...newCard("l1", TODAY), due: TODAY };
    progress.cards["l2"] = { ...newCard("l2", TODAY), due: "2026-12-17" };
    progress.cards["l3"] = { ...newCard("l3", TODAY), due: "2026-12-18" };
    progress.cards["ghost"] = { ...newCard("ghost", TODAY), due: "2026-12-01" };
    expect(dueLineIds(REPERTOIRE, progress, TODAY)).toEqual(["l2", "l3", "l1"]);
  });

  it("reports a card at interval 21 as mastered", () => {
    let progress = emptyProgress();
    progress = {
      ...progress,
      cards: {
        l1: { lineId: "l1", ease: 2.5, intervalDays: 21, reps: 5, due: TOMORROW, lapses: 0 },
      },
    };
    expect(lineStatus(progress, "l1")).toBe("mastered");
  });
});

describe("learning and review queues", () => {
  const MAIN = {
    openings: [
      {
        id: "beta",
        name: "Beta",
        color: "white" as const,
        mainLineId: "l4",
        lineIds: ["l6", "l4", "unknown", "l2"],
      },
      {
        id: "alpha",
        name: "Alpha",
        color: "black" as const,
        mainLineId: "l3",
        lineIds: ["l1", "l3"],
      },
    ],
  };

  it("buildReviewQueue returns due lines only, never fresh lines", () => {
    const progress = emptyProgress();
    progress.cards.l2 = { ...newCard("l2", TODAY), due: TODAY };
    progress.cards.l4 = { ...newCard("l4", TODAY), due: "2026-12-17" };
    progress.cards.l3 = { ...newCard("l3", TODAY), due: TOMORROW };
    expect(buildReviewQueue(REPERTOIRE, progress, TODAY)).toEqual(["l4", "l2"]);
    expect(buildReviewQueue(REPERTOIRE, progress, TODAY)).toEqual(
      dueLineIds(REPERTOIRE, progress, TODAY),
    );
    expect(buildReviewQueue(REPERTOIRE, progress, TODAY)).not.toContain("l1");
    expect(buildTodayQueue(REPERTOIRE, progress, TODAY)).toEqual([
      "l4",
      "l2",
      "l1",
      "l5",
      "l6",
      "l7",
    ]);
  });

  it("learningOrder puts mainLines families first (main line first) then the rest", () => {
    expect(learningOrder(REPERTOIRE, MAIN)).toEqual([
      "l4",
      "l6",
      "l2",
      "l3",
      "l1",
      "l5",
      "l7",
    ]);
    expect(learningOrder(REPERTOIRE, null)).toEqual([
      "l1",
      "l2",
      "l3",
      "l4",
      "l5",
      "l6",
      "l7",
    ]);
    expect(learningOrder(REPERTOIRE, { openings: [] })).toEqual([
      "l1",
      "l2",
      "l3",
      "l4",
      "l5",
      "l6",
      "l7",
    ]);
  });

  it("nextLearningLineId follows learning order with no daily cap", () => {
    const fresh = emptyProgress();
    expect(nextLearningLineId(REPERTOIRE, fresh, MAIN)).toBe("l4");
    const progress = emptyProgress();
    for (const id of ["l4", "l6", "l2", "l3", "l1", "l5", "l7"]) {
      progress.cards[id] = newCard(id, TODAY);
    }
    expect(nextLearningLineId(REPERTOIRE, progress, MAIN)).toBeNull();
    // More than a daily goal's worth introduced does not block the next line.
    const partial = emptyProgress();
    for (const id of ["l1", "l2", "l3", "l4", "l5", "l6"]) {
      partial.cards[id] = newCard(id, TODAY);
      partial.introduced[id] = TODAY;
    }
    expect(remainingNewAllowance(partial, TODAY)).toBe(0);
    expect(nextLearningLineId(REPERTOIRE, partial, MAIN)).toBe("l7");
  });

  it("startLearningSession queues one line, opens Learn first, and advances after a clean pass", () => {
    const fresh = emptyProgress();
    expect(startLearningSession(REPERTOIRE, fresh, MAIN)).toEqual({
      lineId: "l4",
      queue: ["l4"],
      openLearn: true,
    });
    const learned = markLineLearned(fresh, "l4", TODAY);
    expect(startLearningSession(REPERTOIRE, learned, MAIN)).toEqual({
      lineId: "l6",
      queue: ["l6"],
      openLearn: true,
    });
    // An introduced line without a card still opens with explain/skip per introduced flag.
    expect(
      startLearningSession(
        REPERTOIRE,
        { ...emptyProgress(), introduced: { l4: TODAY } },
        MAIN,
      ),
    ).toEqual({ lineId: "l4", queue: ["l4"], openLearn: false });
    // A clean graded pass advances the same session to the next unintroduced line.
    const passed = commitGrade(learned, "l6", true, TODAY).progress;
    expect(startLearningSession(REPERTOIRE, passed, MAIN)?.lineId).toBe("l2");
  });

  it("review sessions contain due lines only, never fresh learning lines", () => {
    const progress = emptyProgress();
    progress.cards.l2 = { ...newCard("l2", TODAY), due: TODAY };
    const review = buildReviewQueue(REPERTOIRE, progress, TODAY);
    expect(review).toEqual(["l2"]);
    expect(review).not.toContain("l1");
    expect(startLearningSession(REPERTOIRE, progress, MAIN)?.lineId).toBe("l4");
  });

  it("returns no learning session when every line is introduced", () => {
    const all = emptyProgress();
    for (const item of REPERTOIRE.openings) {
      all.cards[item.id] = newCard(item.id, TODAY);
    }
    expect(startLearningSession(REPERTOIRE, all, MAIN)).toBeNull();
  });
});

describe("import summary pluralisation", () => {
  it("uses singular and plural nouns", () => {
    expect(plural(1, "card", "cards")).toBe("1 card");
    expect(plural(3, "card", "cards")).toBe("3 cards");
  });

  it("summarises imported progress with correct plurals", () => {
    const one = emptyProgress();
    one.cards = { l1: newCard("l1", TODAY) };
    one.reviews = [{ lineId: "l1", date: TODAY, passed: true } as never];
    one.streak = { current: 1, longest: 1, lastReviewDate: TODAY };
    expect(progressImportSummary(one)).toBe(
      "Progress imported: 1 card, 1 review, 1-day streak.",
    );
    one.cards = { l1: newCard("l1", TODAY), l2: newCard("l2", TODAY) };
    one.reviews = [
      { lineId: "l1", date: TODAY, passed: true } as never,
      { lineId: "l2", date: TODAY, passed: false } as never,
    ];
    expect(progressImportSummary(one)).toBe(
      "Progress imported: 2 cards, 2 reviews, 1-day streak.",
    );
  });
});

describe("London queue integration", () => {
  it("uses tree-derived legacy ids instead of the old group label", () => {
    const rep: Repertoire = {
      source: "test",
      generated: "2026-12-19T00:00:00.000Z",
      l: ["custom-london-id"],
      openings: [
        {
          id: "a48-london-system",
          name: "London System",
          eco: "A48",
          color: "white",
          group: "London System",
          moves: ["d4", "Nf6"],
        },
        {
          id: "custom-london-id",
          name: "Custom line",
          eco: "B01",
          color: "white",
          group: "Caro-Kann Defense",
          moves: ["e4", "c6"],
        },
      ],
    };
    const progress = emptyProgress();
    progress.cards["a48-london-system"] = {
      ...newCard("a48-london-system", TODAY),
      due: TODAY,
    };
    progress.cards["custom-london-id"] = {
      ...newCard("custom-london-id", TODAY),
      due: TODAY,
    };
    expect(dueLineIds(rep, progress, TODAY)).toEqual(["a48-london-system"]);
    expect(unintroducedLineIds(rep, progress)).toEqual([]);
    expect(learningOrder(rep, null)).toEqual(["a48-london-system"]);
  });

  it("hides legacy London lines while including london:* node cards", () => {
    const rep: Repertoire = {
      source: "test",
      generated: "2026-12-19T00:00:00.000Z",
      openings: [
        {
          id: "legacy-london",
          name: "London System",
          eco: "A48",
          color: "white",
          group: "London System",
          moves: ["d4", "Nf6"],
        },
        line("italian", "white"),
      ],
    };
    const progress = emptyProgress();
    progress.cards["london:root"] = {
      ...newCard("london:root", TODAY),
      due: TODAY,
    };
    progress.cards["london:d5"] = {
      ...newCard("london:d5", TODAY),
      due: "2026-12-25",
    };
    progress.cards["legacy-london"] = {
      ...newCard("legacy-london", TODAY),
      due: TODAY,
    };
    expect(dueLineIds(rep, progress, TODAY)).toEqual(["london:root"]);
    expect(buildReviewQueue(rep, progress, TODAY)).toEqual(["london:root"]);
    expect(unintroducedLineIds(rep, progress)).toEqual(["italian"]);
    expect(learningOrder(rep, null)).toEqual(["italian"]);
    expect(buildTodayQueue(rep, progress, TODAY)).toEqual([
      "london:root",
      "italian",
    ]);
  });
});
