import { describe, expect, it } from "vitest";
import type { DecodedPuzzlePack } from "./codec";
import {
  activePuzzleFilterCount,
  plannedSetCapacity,
  PUZZLE_FOCUS_CHIPS,
  PUZZLE_FOCUS_FILTERS,
  puzzleFocusLabel,
  puzzleRowLabels,
  puzzlesNextLabel,
  todaySetTarget,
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
    expect(puzzleFocusLabel("missed_mate")).toBe("Missed mate");
    expect(puzzleFocusLabel("hanging_piece")).toBe("Hanging piece");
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

describe("puzzlesNextLabel", () => {
  it("labels multi-puzzle sets, POTD practice and single non-POTD puzzles", () => {
    expect(puzzlesNextLabel({ count: 5, isPotd: false, hasNext: true })).toBe(
      "Next puzzle",
    );
    expect(puzzlesNextLabel({ count: 5, isPotd: false, hasNext: false })).toBe(
      "Another set",
    );
    expect(puzzlesNextLabel({ count: 1, isPotd: true, hasNext: false })).toBe(
      "Practice more in this band",
    );
    expect(puzzlesNextLabel({ count: 1, isPotd: false, hasNext: false })).toBeNull();
  });
});

describe("today set targets", () => {
  it("uses the planned label when the visible filters match the plan", () => {
    expect(
      todaySetTarget({
        band: "1000-1199",
        focus: "all",
        plannedBand: "1000-1199",
        plannedFocus: "all",
      }),
    ).toEqual({
      differs: false,
      band: "1000-1199",
      focus: "all",
      buttonLabel: "Start puzzle set",
    });
  });

  it("starts from the visible filters and changes the label when they differ", () => {
    expect(
      todaySetTarget({
        band: "1000-1199",
        focus: "hanging_piece",
        plannedBand: "800-999",
        plannedFocus: "all",
      }),
    ).toEqual({
      differs: true,
      band: "1000-1199",
      focus: "hanging_piece",
      buttonLabel: "Start set from these filters",
    });
  });

  it("caps the set capacity at five and subtracts the POTD from its pool", () => {
    const pack = {
      puzzles: [],
      manifest: [
        {
          key: "k",
          base: "london",
          band: "800-999",
          count: 3,
          rawBytes: 0,
          ratings: [800, 999],
          motifs: {},
        },
      ],
    } as unknown as DecodedPuzzlePack;
    expect(
      plannedSetCapacity(pack, "800-999", "london", {
        band: "800-999",
        focus: "london",
      }),
    ).toBe(2);
    expect(
      plannedSetCapacity(
        {
          ...pack,
          manifest: [{ ...pack.manifest![0], count: 12 }],
        } as DecodedPuzzlePack,
        "800-999",
        "london",
      ),
    ).toBe(5);
    expect(
      plannedSetCapacity(pack, "800-999", "london", {
        band: "800-999",
        focus: "london",
      }),
    ).toBe(2);
    expect(
      plannedSetCapacity(pack, "800-999", "caro-kann", {
        band: "800-999",
        focus: "london",
      }),
    ).toBe(0);
  });
});
