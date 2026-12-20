import { describe, expect, it } from "vitest";
import {
  activeStreak,
  daysBetween,
  emptyStreak,
  emptyStreakMeta,
  readStreakMeta,
  recordKeptDay,
  recordRestDayIfEmpty,
  streakStatus,
  updateStreak,
  weekKey,
} from "./streak";
import type { Streak, StreakMeta } from "./types";

describe("legacy updateStreak and date helpers", () => {
  it("starts empty and becomes 1 on the first completed review", () => {
    const first = updateStreak(emptyStreak(), "2026-12-19");
    expect(first).toEqual({ current: 1, longest: 1, lastReviewDate: "2026-12-19" });
  });

  it("counts several reviews on the same day only once", () => {
    const first = updateStreak(emptyStreak(), "2026-12-19");
    expect(updateStreak(first, "2026-12-19")).toEqual(first);
  });

  it("increments on consecutive days and resets after a missed day", () => {
    let streak = emptyStreak();
    for (const date of ["2026-12-17", "2026-12-18", "2026-12-19"]) {
      streak = updateStreak(streak, date);
    }
    expect(streak).toEqual({ current: 3, longest: 3, lastReviewDate: "2026-12-19" });
    const missed: Streak = { current: 4, longest: 6, lastReviewDate: "2026-12-15" };
    expect(updateStreak(missed, "2026-12-18")).toEqual({
      current: 1,
      longest: 6,
      lastReviewDate: "2026-12-18",
    });
  });

  it("ignores out-of-order dates and computes gaps across calendar boundaries", () => {
    const streak: Streak = { current: 3, longest: 3, lastReviewDate: "2026-12-19" };
    expect(updateStreak(streak, "2026-12-18")).toEqual(streak);
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
    expect(daysBetween("2026-12-19", "2026-12-19")).toBe(0);
    expect(daysBetween("2026-12-20", "2026-12-19")).toBe(-1);
    expect(daysBetween("2028-02-28", "2028-03-01")).toBe(2);
  });

  it("computes ISO week keys at year boundaries", () => {
    expect(weekKey("2026-12-14")).toBe("2026-W51");
    expect(weekKey("2026-12-20")).toBe("2026-W51");
    expect(weekKey("2026-12-21")).toBe("2026-W52");
    expect(weekKey("2026-12-28")).toBe("2026-W53");
    expect(weekKey("2026-12-31")).toBe("2026-W53");
    expect(weekKey("2027-01-01")).toBe("2026-W53");
    expect(weekKey("2027-01-04")).toBe("2027-W01");
  });
});

describe("STREAK-RULE.md §5 worked examples", () => {
  it("#1/#2 first kept day and duplicate same-day attempt", () => {
    const first = recordKeptDay(emptyStreak(), emptyStreakMeta(), "2026-12-20");
    expect(first.streak).toEqual({ current: 1, longest: 1, lastReviewDate: "2026-12-20" });
    expect(first.meta).toEqual({
      version: 1,
      graceTokens: 2,
      lastGraceWeek: "2026-W51",
      frozenDates: [],
      autoRestDates: [],
    });
    expect(streakStatus(first.streak, first.meta, "2026-12-20")).toEqual({
      days: 1,
      state: "keptToday",
      graceRemaining: 2,
    });
    const again = recordKeptDay(first.streak, first.meta, "2026-12-20");
    expect(again.streak).toEqual(first.streak);
    expect(again.meta).toEqual(first.meta);
  });

  it("#3/#4 practice-only or Learn-only keeps no day (pure starting state)", () => {
    expect(emptyStreak()).toEqual({ current: 0, longest: 0, lastReviewDate: null });
    expect(streakStatus(emptyStreak(), emptyStreakMeta(), "2026-12-20")).toEqual({
      days: 0,
      state: "none",
      graceRemaining: 2,
    });
  });

  it("#5/#6 consecutive day then grace state while today is still open", () => {
    let state = recordKeptDay(emptyStreak(), emptyStreakMeta(), "2026-12-20");
    state = recordKeptDay(state.streak, state.meta, "2026-12-21");
    expect(state.streak).toEqual({ current: 2, longest: 2, lastReviewDate: "2026-12-21" });
    expect(state.meta.graceTokens).toBe(2);
    expect(state.meta.lastGraceWeek).toBe("2026-W52");
    expect(streakStatus(state.streak, state.meta, "2026-12-23")).toEqual({
      days: 2,
      state: "grace",
      graceRemaining: 1,
    });
  });

  it("#7 gap 2 spends one token and freezes the missed date", () => {
    let state = recordKeptDay(emptyStreak(), emptyStreakMeta(), "2026-12-20");
    state = recordKeptDay(state.streak, state.meta, "2026-12-21");
    const after = recordKeptDay(state.streak, state.meta, "2026-12-23");
    expect(after.streak).toEqual({ current: 3, longest: 3, lastReviewDate: "2026-12-23" });
    expect(after.meta.graceTokens).toBe(1);
    expect(after.meta.frozenDates).toEqual(["2026-12-22"]);
    expect(streakStatus(after.streak, after.meta, "2026-12-23").state).toBe("keptToday");
  });

  it("#8 two missed days spend two tokens", () => {
    let state = recordKeptDay(emptyStreak(), emptyStreakMeta(), "2026-12-20");
    state = recordKeptDay(state.streak, state.meta, "2026-12-21");
    const after = recordKeptDay(state.streak, state.meta, "2026-12-24");
    expect(after.streak).toEqual({ current: 3, longest: 3, lastReviewDate: "2026-12-24" });
    expect(after.meta.graceTokens).toBe(0);
    expect(after.meta.frozenDates).toEqual(["2026-12-22", "2026-12-23"]);
  });

  it("#9 three missed days break the run without spending tokens", () => {
    let state = recordKeptDay(emptyStreak(), emptyStreakMeta(), "2026-12-20");
    state = recordKeptDay(state.streak, state.meta, "2026-12-21");
    const after = recordKeptDay(state.streak, state.meta, "2026-12-25");
    expect(after.streak).toEqual({ current: 1, longest: 2, lastReviewDate: "2026-12-25" });
    expect(after.meta.graceTokens).toBe(2);
    expect(after.meta.frozenDates).toEqual([]);
  });

  it("#10 existing streak bridges two missed days and grants weekly token", () => {
    const streak: Streak = { current: 4, longest: 6, lastReviewDate: "2026-12-15" };
    const after = recordKeptDay(streak, emptyStreakMeta(), "2026-12-18");
    expect(after.streak).toEqual({ current: 5, longest: 6, lastReviewDate: "2026-12-18" });
    expect(after.meta.graceTokens).toBe(1);
    expect(after.meta.lastGraceWeek).toBe("2026-W51");
    expect(after.meta.frozenDates).toEqual(["2026-12-16", "2026-12-17"]);
  });

  it("#11 display transitions grace -> broken without mutating stored state", () => {
    const streak: Streak = { current: 4, longest: 6, lastReviewDate: "2026-12-15" };
    const meta = emptyStreakMeta();
    expect(streakStatus(streak, meta, "2026-12-18")).toEqual({
      days: 4,
      state: "grace",
      graceRemaining: 0,
    });
    expect(streakStatus(streak, meta, "2026-12-19")).toEqual({
      days: 0,
      state: "broken",
      graceRemaining: 2,
    });
    expect(meta).toEqual(emptyStreakMeta());
  });

  it("#12 empty Today queue records a Rest Day; next kept day extends by one", () => {
    const streak: Streak = { current: 3, longest: 5, lastReviewDate: "2026-12-18" };
    const meta = emptyStreakMeta();
    const rest = recordRestDayIfEmpty(streak, meta, "2026-12-19", true);
    expect(rest.streak).toEqual({ current: 3, longest: 5, lastReviewDate: "2026-12-19" });
    expect(rest.meta).toEqual({ ...meta, autoRestDates: ["2026-12-19"] });
    expect(streakStatus(rest.streak, rest.meta, "2026-12-19").days).toBe(3);
    const next = recordKeptDay(rest.streak, rest.meta, "2026-12-20");
    expect(next.streak).toEqual({ current: 4, longest: 5, lastReviewDate: "2026-12-20" });
    // Non-empty queue or already processed day does nothing.
    expect(recordRestDayIfEmpty(streak, meta, "2026-12-19", false).streak).toBe(streak);
    expect(recordRestDayIfEmpty(rest.streak, rest.meta, "2026-12-19", true).streak).toBe(
      rest.streak,
    );
  });

  it("#13 old export without streakMeta defaults tokens while keeping stored data", () => {
    const streak: Streak = { current: 7, longest: 12, lastReviewDate: "2026-12-19" };
    const meta = readStreakMeta(undefined);
    expect(meta).toEqual(emptyStreakMeta());
    expect(streakStatus(streak, meta, "2026-12-20")).toEqual({
      days: 7,
      state: "alive",
      graceRemaining: 2,
    });
  });

  it("#14 future imported date stays alive and ignores out-of-order attempts", () => {
    const streak: Streak = { current: 7, longest: 12, lastReviewDate: "2026-12-22" };
    const meta = emptyStreakMeta();
    expect(streakStatus(streak, meta, "2026-12-20")).toEqual({
      days: 7,
      state: "alive",
      graceRemaining: 2,
    });
    const after = recordKeptDay(streak, meta, "2026-12-20");
    expect(after.streak).toEqual(streak);
  });

  it("#15 year boundary: gap 4 breaks; weekly grant compares W53 < W01", () => {
    const streak: Streak = { current: 2, longest: 2, lastReviewDate: "2026-12-31" };
    const after = recordKeptDay(streak, emptyStreakMeta(), "2027-01-04");
    expect(after.streak).toEqual({ current: 1, longest: 2, lastReviewDate: "2027-01-04" });
    expect(after.meta.lastGraceWeek).toBe("2027-W01");

    const base: Streak = { current: 1, longest: 1, lastReviewDate: "2027-01-01" };
    const next = recordKeptDay(base, { ...emptyStreakMeta(), lastGraceWeek: "2026-W53", graceTokens: 2 }, "2027-01-04");
    expect(next.meta.lastGraceWeek).toBe("2027-W01");
    expect(next.meta.graceTokens).toBe(1);
  });
});

describe("streak meta sanitising and caps", () => {
  it("sanitises invalid meta fields and keeps the 30 most recent dates", () => {
    const dates = Array.from({ length: 35 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
    const meta = readStreakMeta({
      version: 1,
      graceTokens: 99,
      lastGraceWeek: "bad",
      frozenDates: [...dates, "bad", "2026-12-01"],
      autoRestDates: dates,
    });
    expect(meta.graceTokens).toBe(2);
    expect(meta.lastGraceWeek).toBeNull();
    expect(meta.frozenDates).toHaveLength(30);
    expect(meta.frozenDates[0]).toBe("2026-12-02");
    expect(meta.autoRestDates).toHaveLength(30);
    expect(readStreakMeta({ version: 2 })).toEqual(emptyStreakMeta());
  });

  it("keeps activeStreak numeric legacy wrapper working", () => {
    expect(activeStreak({ current: 5, longest: 5, lastReviewDate: "2026-12-18" }, "2026-12-19")).toBe(5);
    expect(
      activeStreak(
        { current: 5, longest: 5, lastReviewDate: "2026-12-18" },
        { ...emptyStreakMeta(), graceTokens: 0 } as StreakMeta,
        "2026-12-20",
      ),
    ).toBe(0);
  });
});
