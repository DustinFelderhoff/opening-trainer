import { describe, expect, it } from "vitest";
import {
  addDays,
  fuzzDays,
  grade,
  INITIAL_EASE,
  isDue,
  isMastered,
  MASTERED_INTERVAL_DAYS,
  MIN_EASE,
  newCard,
  todayISO,
} from "./srs";
import type { Card } from "./types";

const TODAY = "2026-12-19";

describe("srs date helpers", () => {
  it("formats the local calendar day with zero padding", () => {
    expect(todayISO(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(todayISO(new Date(2026, 11, 19, 0, 1))).toBe("2026-12-19");
  });

  it("adds days across month, year and leap-year boundaries", () => {
    expect(addDays("2026-12-19", 1)).toBe("2026-12-20");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2028-02-29", 1)).toBe("2028-03-01");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
  });
});

describe("srs cards", () => {
  it("creates a new card due today with default ease", () => {
    expect(newCard("line-1", TODAY)).toEqual({
      lineId: "line-1",
      ease: INITIAL_EASE,
      intervalDays: 0,
      reps: 0,
      due: TODAY,
      lapses: 0,
    });
  });

  it("grows the interval 1, 3, then interval × ease on passes", () => {
    const fresh = newCard("line-1", TODAY);

    const first = grade(fresh, true, TODAY);
    expect(first).toMatchObject({
      intervalDays: 1,
      reps: 1,
      ease: INITIAL_EASE,
      due: "2026-12-20",
      lapses: 0,
    });

    const second = grade(first, true, first.due);
    expect(second).toMatchObject({
      intervalDays: 3,
      reps: 2,
      ease: INITIAL_EASE,
      due: "2026-12-23",
    });

    // 3 × 2.5 = 7.5, rounded to 8 days.
    const third = grade(second, true, second.due);
    expect(third).toMatchObject({
      intervalDays: 8,
      reps: 3,
      ease: INITIAL_EASE,
      due: "2026-12-31",
    });

    // 8 × 2.5 = 20 days.
    const fourth = grade(third, true, third.due);
    expect(fourth.intervalDays).toBe(20);
    expect(fourth.reps).toBe(4);
    // 20 days, spread by the deterministic +/-2 day fuzz.
    expect(fourth.due).toBe(addDays(third.due, 20 + fuzzDays("line-1", 4, 20)));
    expect(Math.abs(fuzzDays("line-1", 4, 20))).toBeLessThanOrEqual(2);

    // 20 × 2.5 = 50 days.
    const fifth = grade(fourth, true, fourth.due);
    expect(fifth.intervalDays).toBe(50);
    expect(fifth.reps).toBe(5);
    expect(isMastered(fifth)).toBe(true);
  });

  it("uses the card's ease for later passes", () => {
    const card: Card = {
      lineId: "line-1",
      ease: 1.8,
      intervalDays: 10,
      reps: 4,
      due: TODAY,
      lapses: 1,
    };
    const graded = grade(card, true, TODAY);
    expect(graded.intervalDays).toBe(18);
    expect(graded.ease).toBe(1.85);
    expect(graded.due).toBe(addDays(TODAY, 18 + fuzzDays("line-1", 5, 18)));
  });

  it("earns ease back on passes but never above the starting ease", () => {
    let card: Card = { lineId: "line-1", ease: 1.3, intervalDays: 1, reps: 1, due: TODAY, lapses: 4 };
    const eases: number[] = [];
    for (let step = 0; step < 4; step += 1) {
      card = grade(card, true, card.due);
      eases.push(card.ease);
    }
    expect(eases).toEqual([1.35, 1.4, 1.45, 1.5]);
    const high = grade({ ...card, ease: INITIAL_EASE }, true, TODAY);
    expect(high.ease).toBe(INITIAL_EASE);
  });

  it("fuzzes only long intervals, within 10%, the same way every time", () => {
    expect(fuzzDays("a", 3, 13)).toBe(0);
    const seen = new Set<number>();
    for (let reps = 3; reps < 60; reps += 1) {
      const shift = fuzzDays(`card-${reps}`, reps, 50);
      expect(Math.abs(shift)).toBeLessThanOrEqual(5);
      expect(fuzzDays(`card-${reps}`, reps, 50)).toBe(shift);
      seen.add(shift);
    }
    expect(seen.size).toBeGreaterThan(3);
  });

  it("treats a mistake as a lapse: interval 0, due today, reps reset, ease drops", () => {
    const mastered: Card = {
      lineId: "line-1",
      ease: 2.5,
      intervalDays: 50,
      reps: 5,
      due: TODAY,
      lapses: 0,
    };
    const lapsed = grade(mastered, false, TODAY);
    expect(lapsed).toEqual({
      lineId: "line-1",
      ease: 2.3,
      intervalDays: 0,
      reps: 0,
      due: TODAY,
      lapses: 1,
    });
    expect(isDue(lapsed, TODAY)).toBe(true);
    expect(isMastered(lapsed)).toBe(false);
  });

  it("never lowers ease below the 1.3 floor", () => {
    let card = newCard("line-1", TODAY);
    const eases: number[] = [];
    for (let index = 0; index < 9; index += 1) {
      card = grade(card, false, TODAY);
      eases.push(card.ease);
    }
    expect(eases).toEqual([2.3, 2.1, 1.9, 1.7, 1.5, 1.3, 1.3, 1.3, 1.3]);
    expect(card.ease).toBe(MIN_EASE);
    expect(card.lapses).toBe(9);
  });

  it("restarts the pass ladder at 1 day after a lapse", () => {
    const lapsed = grade(
      { lineId: "line-1", ease: 2.5, intervalDays: 8, reps: 3, due: TODAY, lapses: 0 },
      false,
      TODAY,
    );
    const recovered = grade(lapsed, true, "2026-12-21");
    expect(recovered.intervalDays).toBe(1);
    expect(recovered.reps).toBe(1);
    expect(recovered.due).toBe("2026-12-22");
    expect(recovered.ease).toBe(2.35);
  });

  it("marks mastery at interval >= 21 days", () => {
    expect(MASTERED_INTERVAL_DAYS).toBe(21);
    const at20 = { ...newCard("a", TODAY), intervalDays: 20 };
    const at21 = { ...newCard("a", TODAY), intervalDays: 21 };
    expect(isMastered(at20)).toBe(false);
    expect(isMastered(at21)).toBe(true);
  });

  it("does not mutate the input card", () => {
    const card = Object.freeze(newCard("line-1", TODAY));
    const snapshot = { ...card };
    grade(card, true, TODAY);
    grade(card, false, TODAY);
    expect(card).toEqual(snapshot);
  });
});
