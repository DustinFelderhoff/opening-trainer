import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { progressCopy } from "../../copy/progressInsights";
import { clearProgress } from "../storage";
import type { Card } from "../types";
import { earnedMilestoneIds, syncMilestones } from "./milestones";

const card = (lineId: string, intervalDays: number, reps = 1): Card => ({
  lineId,
  ease: 2.5,
  intervalDays,
  reps,
  due: "2026-12-30",
  lapses: 0,
});

const solidCards = (opening: string, count: number): Record<string, Card> =>
  Object.fromEntries(Array.from({ length: count }, (_, n) => [`${opening}:x-${n}`, card(`${opening}:x-${n}`, 30)]));

describe("milestones", () => {
  beforeEach(async () => {
    await clearProgress();
  });

  it("earns nothing from an empty profile", () => {
    expect(earnedMilestoneIds({})).toEqual([]);
  });

  it("first position, first solid, and per-opening solid steps", () => {
    expect(earnedMilestoneIds({ "pirc:x-1": card("pirc:x-1", 1) }).map((m) => m.id)).toEqual(["first-position"]);
    const ids = earnedMilestoneIds(solidCards("pirc", 26)).map((m) => m.id);
    expect(ids).toEqual(["first-position", "first-solid", "solid-10:pirc", "solid-25:pirc"]);
  });

  it("ignores cards that belong to no opening", () => {
    expect(earnedMilestoneIds({ "side:abc": card("side:abc", 40) })).toEqual([]);
  });

  it("records each milestone once and keeps its first day", async () => {
    const cards = solidCards("london", 10);
    const first = await syncMilestones(cards, "2026-12-29");
    expect(first.map((m) => m.id).sort()).toEqual(["first-position", "first-solid", "solid-10:london"]);
    const again = await syncMilestones({ ...cards, ...solidCards("pirc", 10) }, "2026-12-31");
    const london = again.find((m) => m.id === "solid-10:london");
    expect(london?.day).toBe("2026-12-29");
    expect(again.find((m) => m.id === "solid-10:pirc")?.day).toBe("2026-12-31");
    expect(again.filter((m) => m.id === "first-position")).toHaveLength(1);
  });
});

describe("progress copy", () => {
  it("keeps every line short and plain", () => {
    const lines = [
      progressCopy.weakHeading,
      progressCopy.weakHint,
      progressCopy.practise,
      progressCopy.milestonesHeading,
      progressCopy.weakRow("King's Indian", "Nf3"),
      progressCopy.weakRow("King's Indian", null),
      progressCopy.milestoneTitle({ id: "solid-25:kings-indian", day: "2026-12-29", opening: "kings-indian" }),
      progressCopy.milestoneTitle({ id: "first-solid", day: "2026-12-29", opening: null }),
    ];
    for (const line of lines) {
      expect(line.length).toBeLessThanOrEqual(110);
      expect(line).not.toMatch(/engine|stockfish|\bcp\b|\beval|\bdepth\b|\[CONFIRM/i);
    }
    expect(lines[6]).toBe("25 solid positions in King's Indian");
  });
});
