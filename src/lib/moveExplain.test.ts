import { describe, expect, it } from "vitest";
import { explainMove } from "./moveExplain";

// London System line a48-london-system-with-be2-2 (CC0 lichess-org/chess-openings).
const LONDON_BE2 = [
  "d4",
  "Nf6",
  "Nf3",
  "g6",
  "Bf4",
  "Bg7",
  "e3",
  "d6",
  "Be2",
  "O-O",
];

// Caro-Kann Defense: Apocalypse Attack line (CC0 lichess-org/chess-openings).
const CARO_APOCALYPSE = ["e4", "c6", "Nf3", "d5", "exd5", "cxd5", "Ne5"];

describe("explainMove", () => {
  it("describes London System pawn and bishop development facts", () => {
    expect(explainMove(LONDON_BE2, 0)).toBe(
      "Moves the pawn from d2 to d4 in the centre. It controls e5.",
    );
    expect(explainMove(LONDON_BE2, 2)).toBe(
      "Develops the knight from g1 to f3. It controls e5.",
    );
    expect(explainMove(LONDON_BE2, 4)).toBe(
      "Develops the bishop from c1 to f4. It controls e5 and attacks the pawn on c7.",
    );
  });

  it("describes London castling and quiet development", () => {
    expect(explainMove(LONDON_BE2, 6)).toBe("Moves the pawn from e2 to e3.");
    expect(explainMove(LONDON_BE2, 9)).toBe(
      "Castles kingside, moving the king from e8 to g8.",
    );
  });

  it("describes both sides castling in the Caro-Kann Breyer line", () => {
    const breyer = [
      "e4",
      "c6",
      "d3",
      "d5",
      "Nd2",
      "g6",
      "Ngf3",
      "Bg7",
      "g3",
      "e5",
      "Bg2",
      "Ne7",
      "O-O",
      "O-O",
      "b4",
    ];
    expect(explainMove(breyer, 12)).toBe(
      "Castles kingside, moving the king from e1 to g1.",
    );
    expect(explainMove(breyer, 13)).toBe(
      "Castles kingside, moving the king from e8 to g8.",
    );
  });

  it("describes Caro-Kann centre pawns, captures, attacked pieces and attacks", () => {
    expect(explainMove(CARO_APOCALYPSE, 0)).toBe(
      "Moves the pawn from e2 to e4 in the centre. It controls d5.",
    );
    expect(explainMove(CARO_APOCALYPSE, 1)).toBe(
      "Moves the pawn from c7 to c6. It controls d5.",
    );
    expect(explainMove(CARO_APOCALYPSE, 3)).toBe(
      "Moves the pawn from d7 to d5 in the centre. It attacks the pawn on e4.",
    );
    expect(explainMove(CARO_APOCALYPSE, 4)).toBe(
      "Captures the pawn on d5 with the pawn from e4. It moves the attacked pawn from e4. It attacks the pawn on c6.",
    );
    expect(explainMove(CARO_APOCALYPSE, 5)).toBe(
      "Captures the pawn on d5 with the pawn from c6. It moves the attacked pawn from c6. It controls e4.",
    );
    expect(explainMove(CARO_APOCALYPSE, 6)).toBe(
      "Moves the knight from f3 to e5. It attacks the pawn on f7.",
    );
  });

  it("returns null for invalid or unreplayable moves", () => {
    expect(explainMove(LONDON_BE2, -1)).toBeNull();
    expect(explainMove(LONDON_BE2, 99)).toBeNull();
    expect(explainMove(["d4", "not-a-move"], 1)).toBeNull();
  });
});
