import { describe, expect, it } from "vitest";
import { activeStreak, daysBetween, emptyStreak, updateStreak } from "./streak";
import type { Streak } from "./types";

function activeToday(streak: Streak, today: string): number {
  return activeStreak(streak, today);
}

describe("streak", () => {
  it("starts empty and becomes 1 on the first completed review", () => {
    const empty = emptyStreak();
    expect(activeToday(empty, "2026-12-19")).toBe(0);
    const first = updateStreak(empty, "2026-12-19");
    expect(first).toEqual({ current: 1, longest: 1, lastReviewDate: "2026-12-19" });
    expect(activeToday(first, "2026-12-19")).toBe(1);
  });

  it("counts several reviews on the same day only once", () => {
    const first = updateStreak(emptyStreak(), "2026-12-19");
    const again = updateStreak(first, "2026-12-19");
    expect(again).toEqual(first);
  });

  it("increments on consecutive calendar days and tracks the longest run", () => {
    let streak = emptyStreak();
    for (const date of ["2026-12-17", "2026-12-18", "2026-12-19"]) {
      streak = updateStreak(streak, date);
    }
    expect(streak).toEqual({ current: 3, longest: 3, lastReviewDate: "2026-12-19" });
    expect(activeToday(streak, "2026-12-19")).toBe(3);
  });

  it("continues across month and year boundaries", () => {
    let streak = updateStreak(emptyStreak(), "2026-12-30");
    streak = updateStreak(streak, "2026-12-31");
    streak = updateStreak(streak, "2027-01-01");
    expect(streak).toEqual({ current: 3, longest: 3, lastReviewDate: "2027-01-01" });
  });

  it("resets to 1 after missing a day and keeps the longest streak", () => {
    let streak: Streak = { current: 4, longest: 6, lastReviewDate: "2026-12-15" };
    // Missing 16th and 17th, reviewing again on the 18th.
    streak = updateStreak(streak, "2026-12-18");
    expect(streak).toEqual({ current: 1, longest: 6, lastReviewDate: "2026-12-18" });
  });

  it("ignores reviews dated before the last recorded review day", () => {
    const streak: Streak = { current: 3, longest: 3, lastReviewDate: "2026-12-19" };
    expect(updateStreak(streak, "2026-12-18")).toEqual(streak);
  });
});

describe("active streak for today", () => {
  const streak: Streak = { current: 5, longest: 5, lastReviewDate: "2026-12-18" };

  it("still shows yesterday's streak before today's review", () => {
    expect(activeToday(streak, "2026-12-19")).toBe(5);
  });

  it("stays alive when a review is done today", () => {
    const updated = updateStreak(streak, "2026-12-19");
    expect(updated.current).toBe(6);
    expect(activeToday(updated, "2026-12-19")).toBe(6);
  });

  it("drops to 0 once a whole day has been missed", () => {
    expect(activeToday(streak, "2026-12-20")).toBe(0);
    expect(activeToday({ current: 0, longest: 0, lastReviewDate: null }, "2026-12-20")).toBe(0);
  });

  it("keeps an imported streak whose last review date is in the future", () => {
    const imported: Streak = { current: 2, longest: 4, lastReviewDate: "2026-12-20" };
    expect(activeToday(imported, "2026-12-19")).toBe(2);
    expect(activeToday(imported, "2026-12-20")).toBe(2);
    // Still alive the day after, then breaks once a full day is missed.
    expect(activeToday(imported, "2026-12-21")).toBe(2);
    expect(activeToday(imported, "2026-12-22")).toBe(0);
  });

  it("computes signed day gaps safely across months and years", () => {
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
    expect(daysBetween("2026-12-19", "2026-12-19")).toBe(0);
    expect(daysBetween("2026-12-20", "2026-12-19")).toBe(-1);
    expect(daysBetween("2028-02-28", "2028-03-01")).toBe(2);
  });
});
