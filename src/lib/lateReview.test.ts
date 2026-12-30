import { describe, expect, it } from "vitest";
import { buildReviewQueue, commitGrade, dueLineIds, emptyProgress } from "./progress";
import { grade, INITIAL_EASE } from "./srs";
import type { ProgressData, Repertoire, ReviewEntry } from "./types";

const TODAY = "2026-12-30";
/** 34 days late: a test of overdue handling, not of on-time reviews. */
const OLD_DUE = "2026-11-26";
const LINE = "italian:x-1";
const REP: Repertoire = { source: "test", generated: "", openings: [] };

function card(overrides: Partial<ProgressData["cards"][string]> = {}) {
  return {
    lineId: LINE,
    ease: INITIAL_EASE,
    intervalDays: 20,
    reps: 4,
    due: OLD_DUE,
    lapses: 0,
    ...overrides,
  };
}

function lateProgress(): ProgressData {
  return { ...emptyProgress(), cards: { [LINE]: card() } };
}

function review(passed: boolean): ReviewEntry {
  return {
    id: "review-1",
    lineId: LINE,
    date: TODAY,
    passed,
    mode: "session",
    timestamp: `${TODAY}T12:00:00.000Z`,
  };
}

describe("late reviews", () => {
  it("grows one ease step and never re-queues or re-grades a clean pass the same day", () => {
    const first = commitGrade(lateProgress(), LINE, true, TODAY);
    expect(first.card.intervalDays).toBeGreaterThanOrEqual(45);
    expect(first.card.intervalDays).toBeLessThanOrEqual(55);
    expect(first.card.due > TODAY).toBe(true);
    expect(buildReviewQueue(REP, first.progress, TODAY)).toEqual([]);

    // An accidental extra same-day pass must not multiply the interval again.
    const repeat = commitGrade(first.progress, LINE, true, TODAY);
    expect(repeat.card.intervalDays).toBe(first.card.intervalDays);
    expect(repeat.review.mode).toBe("practice");
    expect(repeat.progress.reviews.filter((entry) => entry.mode === "session")).toHaveLength(
      first.progress.reviews.length,
    );
    expect(buildReviewQueue(REP, repeat.progress, TODAY)).toEqual([]);
  });

  it("does not re-queue a position with a clean pass today, but keeps a miss for retry", () => {
    const passedToday = { ...lateProgress(), reviews: [review(true)] };
    expect(dueLineIds(REP, passedToday, TODAY)).toEqual([]);
    expect(buildReviewQueue(REP, passedToday, TODAY)).toEqual([]);

    const missedToday = { ...lateProgress(), reviews: [review(false)] };
    expect(buildReviewQueue(REP, missedToday, TODAY)).toEqual([LINE]);
  });

  it("caps an overdue pass at one normal growth step even with an imported inflated ease", () => {
    expect(grade(card({ ease: 6 }), true, TODAY).intervalDays).toBe(50);
    expect(grade(card(), true, TODAY).intervalDays).toBe(50);
  });
});
