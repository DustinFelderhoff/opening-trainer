import { describe, expect, it } from "vitest";
import { emptyProgress, commitGrade } from "../lib/progress";
import type { OpeningLine } from "../lib/types";
import { filterOpeningLines, summarizeOpeningGroup } from "./openingsGroups";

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
});
