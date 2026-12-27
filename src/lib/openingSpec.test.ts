import { describe, expect, it } from "vitest";
import { sideCopy } from "../copy/branchDrill";
import {
  LONDON_SPEC,
  colorName,
  learnerToMove,
  opponentPlayed,
  opponentSide,
  type OpeningSpec,
} from "./openingSpec";

const BLACK_SPEC: OpeningSpec = {
  id: "test-black",
  title: "Sample",
  side: "black",
  cardPrefix: "sample",
  contentFolder: "sample",
  choiceBadge: "Sample choice",
};

describe("openingSpec", () => {
  it("London is a White opening with its existing card prefix", () => {
    expect(LONDON_SPEC.side).toBe("white");
    expect(LONDON_SPEC.cardPrefix).toBe("london");
    expect(opponentPlayed(LONDON_SPEC, "d5")).toBe("Black played d5");
    expect(learnerToMove(LONDON_SPEC)).toBe("White to move");
  });

  it("a Black opening swaps every colour word", () => {
    expect(opponentSide("black")).toBe("white");
    expect(colorName("black")).toBe("Black");
    expect(opponentPlayed(BLACK_SPEC, "e4")).toBe("White played e4");
    expect(learnerToMove(BLACK_SPEC)).toBe("Black to move");
  });

  it("drill text follows the side and stays short", () => {
    const white = sideCopy(LONDON_SPEC);
    const black = sideCopy(BLACK_SPEC);
    expect(white.slipHeading).toBe("Black slipped");
    expect(black.slipHeading).toBe("White slipped");
    expect(black.offBookMove).toContain("for Black");
    expect(black.scenarioName(["e4", "Nf3"])).toBe("White e4, Nf3");
    expect(black.boardLabel("e4")).toBe("Chessboard: White played e4");
    for (const text of [black.yourMove, black.replying, black.slipHeading, black.offBookMove]) {
      expect(text.length).toBeLessThanOrEqual(110);
    }
  });
});
