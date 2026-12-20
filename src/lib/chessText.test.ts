import { describe, expect, it } from "vitest";
import { describeFen, sideToMoveName } from "./chessText";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

describe("chess text descriptions", () => {
  it("reads the side to move from a FEN", () => {
    expect(sideToMoveName(START_FEN)).toBe("White");
    expect(sideToMoveName("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1")).toBe(
      "Black",
    );
    expect(sideToMoveName("bad")).toBe("White");
  });

  it("describes side to move and piece locations", () => {
    const description = describeFen(START_FEN);
    expect(description).toContain("White to move.");
    expect(description).toContain("king on e1");
    expect(description).toContain("king on e8");
    expect(description).toContain("pawn on d2");
  });
});
