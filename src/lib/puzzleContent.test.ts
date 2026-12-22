import { describe, expect, it } from "vitest";
import {
  activePuzzleFilterCount,
  PUZZLE_FOCUS_CHIPS,
  PUZZLE_FOCUS_FILTERS,
  puzzleFocusLabel,
  puzzleRowLabels,
} from "./puzzleContent";

describe("puzzle filters and row labels", () => {
  it("keeps Crush and My games out of the focus chips", () => {
    const ids = PUZZLE_FOCUS_CHIPS.map((chip) => chip.id);
    expect(PUZZLE_FOCUS_FILTERS).toHaveLength(14);
    expect(PUZZLE_FOCUS_CHIPS).toHaveLength(12);
    expect(ids).not.toContain("crush");
    expect(ids).not.toContain("own-game");
    expect(ids[0]).toBe("all");
    expect(ids).toContain("opening_pawn_move");
  });

  it("counts the band plus a non-All focus as active filters", () => {
    expect(activePuzzleFilterCount("all")).toBe(1);
    expect(activePuzzleFilterCount("london")).toBe(2);
    expect(activePuzzleFilterCount("missed_mate")).toBe(2);
  });

  it("formats focus labels and puzzle row text", () => {
    expect(puzzleFocusLabel("all")).toBe("All");
    expect(puzzleFocusLabel("london")).toBe("London");
    expect(puzzleFocusLabel("missed_mate")).toBe("missed mate");
    expect(
      puzzleRowLabels({
        rating: 823,
        focus: "fork",
        themes: ["opening"],
      }),
    ).toEqual({
      visible: "Solve puzzle 823, fork, opening",
      accessible: "Solve puzzle 823, fork, opening",
    });
    expect(
      puzzleRowLabels({ rating: 899, focus: "middlegame-tactics", themes: [] }),
    ).toEqual({
      visible: "Solve puzzle 899, Middlegame tactics",
      accessible: "Solve puzzle 899, Middlegame tactics",
    });
  });
});
