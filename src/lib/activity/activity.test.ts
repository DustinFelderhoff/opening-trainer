import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { clearProgress } from "../storage";
import {
  applyAttempt,
  clampDay,
  daysBefore,
  emptyStats,
  isKnownKind,
  isWeak,
  makeEvent,
  POSITION_ATTEMPT,
  PUZZLE_ATTEMPT,
  rankWeak,
  type ActivityEvent,
  type PositionAttemptData,
} from "./model";
import {
  flushActivity,
  onActivityFlushed,
  recordPositionAttempt,
  recordPuzzleAttempt,
  resetRecorderForTests,
} from "./recorder";
import { listMilestones } from "./milestones";
import {
  countEvents,
  loadAllStats,
  loadDayRollups,
  loadWeakSpots,
  MAX_EVENTS,
  pruneEvents,
  recordEvents,
} from "./store";

const KEY = "pirc:x-1a2b3c4d";

function attempt(
  day: string,
  data: PositionAttemptData,
  subject: string = KEY,
  ts = Date.parse(`${day}T12:00:00Z`),
): ActivityEvent {
  const event = makeEvent(POSITION_ATTEMPT, subject, data as unknown as Record<string, unknown>, day, ts);
  if (!event) throw new Error("invalid test event");
  return event;
}

const pass: PositionAttemptData = { outcome: "pass", mode: "session" };
const miss = (wrong: string): PositionAttemptData => ({ outcome: "miss", wrong, mode: "session" });
const hint: PositionAttemptData = { outcome: "hint", mode: "practice" };

describe("activity model", () => {
  it("only accepts registered kinds with valid data", () => {
    expect(isKnownKind(POSITION_ATTEMPT)).toBe(true);
    expect(isKnownKind("nope")).toBe(false);
    expect(makeEvent("nope", KEY, {}, "2026-12-29")).toBeNull();
    expect(makeEvent(POSITION_ATTEMPT, KEY, { outcome: "win", mode: "session" }, "2026-12-29")).toBeNull();
    expect(makeEvent(POSITION_ATTEMPT, KEY, pass as never, "2026-12-29")).not.toBeNull();
  });

  it("ids sort by day and are unique per event", () => {
    const a = attempt("2026-12-01", pass);
    const b = attempt("2026-12-02", pass);
    expect(a.id < b.id).toBe(true);
    expect(attempt("2026-12-01", pass, KEY, 1).id).not.toBe(attempt("2026-12-01", pass, KEY, 2).id);
  });

  it("clamps future days and subtracts calendar days across month ends", () => {
    expect(clampDay("2027-02-01", "2026-12-29")).toBe("2026-12-29");
    expect(clampDay("2026-12-01", "2026-12-29")).toBe("2026-12-01");
    expect(daysBefore("2027-01-02", 5)).toBe("2026-12-28");
  });

  it("a position is weak after a miss until three clean passes in a row", () => {
    let stats = emptyStats(KEY, "2026-12-20");
    stats = applyAttempt(stats, attempt("2026-12-20", pass));
    expect(isWeak(stats)).toBe(false);
    stats = applyAttempt(stats, attempt("2026-12-21", miss("h3")));
    expect(isWeak(stats)).toBe(true);
    stats = applyAttempt(stats, attempt("2026-12-22", pass));
    stats = applyAttempt(stats, attempt("2026-12-23", pass));
    expect(isWeak(stats)).toBe(true);
    stats = applyAttempt(stats, attempt("2026-12-24", pass));
    expect(isWeak(stats)).toBe(false);
    expect(stats).toMatchObject({ attempts: 5, passes: 4, misses: 1, lastMissDay: "2026-12-21" });
  });

  it("a miss in the middle restarts the clean count; a hint counts as not clean", () => {
    let stats = emptyStats(KEY, "2026-12-20");
    stats = applyAttempt(stats, attempt("2026-12-20", miss("a3")));
    stats = applyAttempt(stats, attempt("2026-12-21", pass));
    stats = applyAttempt(stats, attempt("2026-12-22", pass));
    stats = applyAttempt(stats, attempt("2026-12-23", hint));
    expect(stats.cleanSince).toBe(0);
    expect(stats.hints).toBe(1);
    expect(isWeak(stats)).toBe(true);
  });

  it("keeps only the three most-played wrong moves", () => {
    let stats = emptyStats(KEY, "2026-12-20");
    for (const san of ["a3", "a3", "a3", "h3", "h3", "b3", "c3"]) {
      stats = applyAttempt(stats, attempt("2026-12-20", miss(san)));
    }
    expect(stats.wrong).toEqual([
      { san: "a3", n: 3 },
      { san: "h3", n: 2 },
      { san: "b3", n: 1 },
    ]);
  });

  it("only paying session passes advance cleanSince (no same-day retry, no practice)", () => {
    let stats = emptyStats(KEY, "2026-12-20");
    stats = applyAttempt(stats, attempt("2026-12-20", miss("a3")));
    // Same-day retry pass is a replay: does not count as a clean pass.
    stats = applyAttempt(stats, attempt("2026-12-20", pass));
    expect(stats.cleanSince).toBe(0);
    // Practice passes never advance it.
    stats = applyAttempt(stats, attempt("2026-12-21", { outcome: "pass", mode: "practice" }));
    expect(stats.cleanSince).toBe(0);
    // One paying session pass per local day counts.
    stats = applyAttempt(stats, attempt("2026-12-21", pass));
    stats = applyAttempt(stats, attempt("2026-12-21", pass));
    expect(stats.cleanSince).toBe(1);
    stats = applyAttempt(stats, attempt("2026-12-22", pass));
    stats = applyAttempt(stats, attempt("2026-12-23", pass));
    expect(stats.cleanSince).toBe(3);
    expect(isWeak(stats)).toBe(false);
  });

  it("ranks the most recently missed first, then by misses", () => {
    const old = applyAttempt(emptyStats("a", "2026-12-01"), attempt("2026-12-01", miss("x"), "a"));
    const recent = applyAttempt(emptyStats("b", "2026-12-20"), attempt("2026-12-20", miss("x"), "b"));
    const sameDayMore = applyAttempt(
      applyAttempt(emptyStats("c", "2026-12-20"), attempt("2026-12-20", miss("x"), "c")),
      attempt("2026-12-20", miss("y"), "c"),
    );
    expect(rankWeak([old, recent, sameDayMore]).map((s) => s.key)).toEqual(["c", "b", "a"]);
  });
});

describe("activity store", () => {
  beforeEach(async () => {
    resetRecorderForTests();
    await clearProgress();
  });

  it("writes the event, the counters and the day rollup together", async () => {
    await recordEvents(
      [attempt("2026-12-29", miss("a3")), attempt("2026-12-29", pass), attempt("2026-12-29", pass, "pirc:x-other")],
      "2026-12-29",
    );
    expect(await countEvents()).toBe(3);
    const stats = await loadAllStats();
    expect(stats.find((s) => s.key === KEY)).toMatchObject({ attempts: 2, misses: 1, passes: 1 });
    const [day] = await loadDayRollups();
    expect(day).toMatchObject({ day: "2026-12-29", attempts: 3, passes: 2, misses: 1, newPositions: 2 });
  });

  it("counts a position as new only the first time ever", async () => {
    await recordEvents([attempt("2026-12-28", pass)], "2026-12-28");
    await recordEvents([attempt("2026-12-29", pass)], "2026-12-29");
    const rolls = (await loadDayRollups()).sort((a, b) => a.day.localeCompare(b.day));
    expect(rolls.map((r) => r.newPositions)).toEqual([1, 0]);
  });

  it("prunes raw events past 30 days but keeps counters and rollups", async () => {
    await recordEvents([attempt("2026-11-01", miss("a3"))], "2026-11-01");
    await recordEvents([attempt("2026-12-20", pass)], "2026-12-20");
    const removed = await pruneEvents("2026-12-29");
    expect(removed).toBe(1);
    expect(await countEvents()).toBe(1);
    expect((await loadWeakSpots()).map((s) => s.key)).toEqual([KEY]);
    expect((await loadDayRollups()).length).toBe(2);
    expect(await pruneEvents("2026-12-29")).toBe(0);
  });

  it("keeps an event exactly 30 days old", async () => {
    await recordEvents([attempt("2026-11-29", pass)], "2026-11-29");
    expect(await pruneEvents("2026-12-29")).toBe(0);
    expect(await pruneEvents("2026-12-30")).toBe(1);
  });

  it("clamps events dated in the future to today", async () => {
    await recordEvents([attempt("2027-06-01", pass)], "2026-12-29");
    const [day] = await loadDayRollups();
    expect(day.day).toBe("2026-12-29");
  });

  it("the recorder buffers, flushes and never throws", async () => {
    recordPositionAttempt(KEY, miss("h3"));
    recordPositionAttempt(KEY, pass);
    await flushActivity();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await flushActivity();
    const stats = await loadAllStats();
    expect(stats[0]).toMatchObject({ key: KEY });
    expect(stats[0].attempts).toBe(2);
    expect(() => recordPositionAttempt(KEY, { outcome: "bogus" } as never)).not.toThrow();
  });

  it("records weak-cleared:<key> once after 3 clean paying session passes", async () => {
    await recordEvents([attempt("2026-12-20", miss("a3"))], "2026-12-20");
    // Same-day retry does not count.
    await recordEvents([attempt("2026-12-20", pass)], "2026-12-20");
    await recordEvents([attempt("2026-12-21", pass)], "2026-12-21");
    await recordEvents([attempt("2026-12-22", pass)], "2026-12-22");
    expect(await listMilestones()).toEqual([]);
    await recordEvents([attempt("2026-12-23", pass)], "2026-12-23");
    const rows = await listMilestones();
    expect(rows.map((r) => r.id)).toEqual([`weak-cleared:${KEY}`]);
    expect(rows[0].opening).toBe("pirc");
    // Later clears never duplicate the fixed id.
    await recordEvents([attempt("2026-12-24", miss("b3"))], "2026-12-24");
    await recordEvents([attempt("2026-12-25", pass)], "2026-12-25");
    await recordEvents([attempt("2026-12-26", pass)], "2026-12-26");
    await recordEvents([attempt("2026-12-27", pass)], "2026-12-27");
    expect((await listMilestones()).map((r) => r.id)).toEqual([`weak-cleared:${KEY}`]);
  });

  it("notifies listeners after an activity flush", async () => {
    let calls = 0;
    const off = onActivityFlushed(() => {
      calls += 1;
    });
    recordPositionAttempt(KEY, pass);
    await flushActivity();
    off();
    expect(calls).toBe(1);
    recordPositionAttempt(KEY, pass);
    await flushActivity();
    expect(calls).toBe(1);
  });

  it("stays inside the size budget over a simulated year", async () => {
    // 365 days x 40 attempts across 300 positions; prune at each day's launch.
    let day = "2026-01-01";
    for (let d = 0; d < 365; d += 1) {
      const events: ActivityEvent[] = [];
      for (let n = 0; n < 40; n += 1) {
        const outcome = n % 7 === 0 ? miss("a3") : pass;
        events.push(attempt(day, outcome, `london:x-${(d * 40 + n) % 300}`, Date.parse(`${day}T10:00:00Z`) + n));
      }
      await recordEvents(events, day);
      await pruneEvents(day);
      day = daysBefore(day, -1);
    }
    expect(await countEvents()).toBeLessThanOrEqual(MAX_EVENTS);
    expect(await countEvents()).toBeLessThanOrEqual(31 * 40);
    expect((await loadAllStats()).length).toBe(300);
    expect((await loadDayRollups()).length).toBe(365);
  });
});

describe("puzzle activity", () => {
  beforeEach(async () => {
    resetRecorderForTests();
    await clearProgress();
  });

  const puzzle = (day: string, solved: boolean, firstTry: boolean, attempts = 1) =>
    makeEvent(PUZZLE_ATTEMPT, "lx-0001", { solved, firstTry, attempts }, day)!;

  it("only accepts a finished puzzle with a positive whole attempt count", () => {
    expect(makeEvent(PUZZLE_ATTEMPT, "lx-1", { solved: true, firstTry: true, attempts: 1 }, "2026-12-29")).not.toBeNull();
    expect(makeEvent(PUZZLE_ATTEMPT, "lx-1", { solved: true, firstTry: true, attempts: 0 }, "2026-12-29")).toBeNull();
    expect(makeEvent(PUZZLE_ATTEMPT, "lx-1", { solved: true, firstTry: true, attempts: 1.5 }, "2026-12-29")).toBeNull();
    expect(makeEvent(PUZZLE_ATTEMPT, "lx-1", { solved: "yes", firstTry: true, attempts: 1 }, "2026-12-29")).toBeNull();
  });

  it("adds to the day rollup, leaves position counters alone, and ages out like any event", async () => {
    await recordEvents([puzzle("2026-12-29", true, true), puzzle("2026-12-29", true, false, 3), puzzle("2026-12-29", false, false, 2)], "2026-12-29");
    expect(await loadAllStats()).toEqual([]);
    const [day] = await loadDayRollups();
    expect(day).toMatchObject({ day: "2026-12-29", puzzles: 3, puzzlesFirstTry: 1, attempts: 0 });
    // Old rollups without puzzle fields still read as zero.
    await recordEvents([attempt("2026-12-30", { outcome: "pass", mode: "session" })], "2026-12-30");
    const days = (await loadDayRollups()).sort((a, b) => a.day.localeCompare(b.day));
    expect(days[1].puzzles ?? 0).toBe(0);
    await recordEvents([puzzle("2026-10-01", true, true)], "2026-10-01");
    expect(await pruneEvents("2026-12-30")).toBe(1);
  });

  it("the recorder takes puzzle attempts without throwing", async () => {
    recordPuzzleAttempt("lx-9", { solved: true, firstTry: true, attempts: 1 });
    expect(() => recordPuzzleAttempt("lx-9", { solved: true, firstTry: true, attempts: 0 })).not.toThrow();
    await flushActivity();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await flushActivity();
    expect((await loadDayRollups()).reduce((sum, day) => sum + (day.puzzles ?? 0), 0)).toBe(1);
  });
});