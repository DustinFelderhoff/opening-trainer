import { describe, expect, it } from "vitest";
import { emptyProgress, commitGrade } from "../lib/progress";
import { newCard } from "../lib/srs";
import type { OpeningLine, ProgressData } from "../lib/types";
import {
  filterOpeningLines,
  pickGroupDrillLineId,
  pickStudyGuideRoot,
  showsStudyGuide,
  summarizeOpeningGroup,
} from "./openingsGroups";

function line(partial: Partial<OpeningLine> & { id: string }): OpeningLine {
  return {
    name: partial.name ?? "London System",
    eco: partial.eco ?? "A48",
    color: partial.color ?? "white",
    moves: partial.moves ?? ["d4", "Nf6", "Nf3", "g6", "Bf4"],
    ...partial,
  };
}

describe("summarizeOpeningGroup", () => {
  it("counts new lines on a fresh profile", () => {
    const lines = [line({ id: "a" }), line({ id: "b" })];
    expect(summarizeOpeningGroup(lines, emptyProgress())).toEqual({
      total: 2,
      mastered: 0,
      learning: 0,
      fresh: 2,
      percent: 0,
    });
  });

  it("separates learning and mastered lines and rounds the percentage", () => {
    let progress = emptyProgress();
    progress = commitGrade(progress, "a", true, "2026-12-21").progress;
    progress = commitGrade(progress, "b", false, "2026-12-21").progress;
    const summary = summarizeOpeningGroup(
      [line({ id: "a" }), line({ id: "b" }), line({ id: "c" })],
      progress,
    );
    expect(summary).toEqual({
      total: 3,
      mastered: 0,
      learning: 2,
      fresh: 1,
      percent: 0,
    });
  });

  it("handles an empty group without dividing by zero", () => {
    expect(summarizeOpeningGroup([], emptyProgress())).toEqual({
      total: 0,
      mastered: 0,
      learning: 0,
      fresh: 0,
      percent: 0,
    });
  });
});

describe("filterOpeningLines", () => {
  const lines = [
    line({ id: "a", name: "London System", eco: "A48" }),
    line({ id: "b", name: "Caro-Kann Defense: Panov Attack", eco: "B13" }),
  ];

  it("returns all lines for a blank query", () => {
    expect(filterOpeningLines(lines, "   ")).toEqual(lines);
  });

  it("matches by name case-insensitively", () => {
    expect(filterOpeningLines(lines, " london ").map((l) => l.id)).toEqual(["a"]);
  });

  it("matches by ECO code", () => {
    expect(filterOpeningLines(lines, "b13").map((l) => l.id)).toEqual(["b"]);
  });

  it("returns an empty list when nothing matches", () => {
    expect(filterOpeningLines(lines, "sicilian")).toEqual([]);
  });

  it("keeps individual London lines reachable by search but hides them behind the guide otherwise", () => {
    const london = [
      line({ id: "a45", name: "Indian Defense: Accelerated London System", eco: "A45" }),
      line({ id: "a48", name: "London System", eco: "A48" }),
    ];
    expect(filterOpeningLines(london, "london").map((l) => l.id)).toEqual([
      "a45",
      "a48",
    ]);
    expect(filterOpeningLines(london, "a48").map((l) => l.id)).toEqual(["a48"]);
    expect(showsStudyGuide("white", "")).toBe(true);
    expect(showsStudyGuide("white", "  london ")).toBe(false);
    expect(showsStudyGuide("black", "")).toBe(false);
  });
});

describe("pickStudyGuideRoot", () => {
  it("picks the shortest exact London System line as the guide root", () => {
    const lines = [
      line({ id: "a45", name: "Indian Defense: Accelerated London System", moves: ["d4", "Nf6", "Bf4"] }),
      line({ id: "a48-long", name: "London System", moves: ["d4", "Nf6", "Nf3", "g6", "Bf4", "Bg7", "e3"] }),
      line({ id: "a48", name: "London System", moves: ["d4", "Nf6", "Nf3", "g6", "Bf4"] }),
    ];
    expect(pickStudyGuideRoot(lines)?.id).toBe("a48");
    expect(pickStudyGuideRoot([])).toBeNull();
  });

  it("falls back to the shortest line when no exact name matches", () => {
    const lines = [
      line({ id: "long", name: "Other", moves: ["d4", "d5", "Nf3", "Nf6", "Bf4"] }),
      line({ id: "short", name: "Other", moves: ["d4", "d5", "Bf4"] }),
    ];
    expect(pickStudyGuideRoot(lines)?.id).toBe("short");
  });
});

describe("pickGroupDrillLineId", () => {
  const lines = [
    line({ id: "a" }),
    line({ id: "b" }),
    line({ id: "c" }),
  ];

  function withCards(cards: ProgressData["cards"]): ProgressData {
    return { ...emptyProgress(), cards };
  }

  it("returns null for an empty group and when no line has a card", () => {
    expect(pickGroupDrillLineId([], emptyProgress(), "2026-12-21")).toBeNull();
    expect(pickGroupDrillLineId(lines, emptyProgress(), "2026-12-21")).toBeNull();
  });

  it("prefers the earliest due card over new lines", () => {
    const progress = withCards({
      b: { ...newCard("b", "2026-12-19"), due: "2026-12-19" },
      c: { ...newCard("c", "2026-12-20"), due: "2026-12-20" },
    });
    expect(pickGroupDrillLineId(lines, progress, "2026-12-21")).toBe("b");
  });

  it("only considers lines with cards when nothing is due", () => {
    const progress = withCards({
      b: {
        ...newCard("b", "2026-12-01"),
        reps: 3,
        intervalDays: 30,
        due: "2026-12-31",
      },
    });
    expect(pickGroupDrillLineId(lines, progress, "2026-12-21")).toBe("b");
  });

  it("otherwise picks the first unmastered line, then the first mastered line", () => {
    const mastered = {
      ...newCard("a", "2026-12-01"),
      reps: 3,
      intervalDays: 30,
      due: "2026-12-31",
    };
    const learning = {
      ...newCard("b", "2026-12-10"),
      reps: 1,
      intervalDays: 3,
      due: "2026-12-30",
    };
    expect(
      pickGroupDrillLineId(
        lines,
        withCards({ a: mastered, b: learning, c: mastered }),
        "2026-12-21",
      ),
    ).toBe("b");
    expect(
      pickGroupDrillLineId(
        lines,
        withCards({ a: mastered, b: mastered, c: mastered }),
        "2026-12-21",
      ),
    ).toBe("a");
  });
});
