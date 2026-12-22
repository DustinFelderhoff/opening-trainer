import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { explainMove } from "./moveExplain";

function opponentCapturesOn(moves: string[], square: string): string[] {
  const before = new Chess();
  for (const move of moves) before.move(move);
  const parts = before.fen().split(" ");
  parts[1] = "b";
  parts[3] = "-";
  const probe = new Chess(parts.join(" "));
  return probe
    .moves({ verbose: true })
    .filter((move) => move.to === square && move.captured)
    .map((move) => `${move.from}-${move.to}`);
}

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
      "Captures the pawn on d5 with the pawn from e4. It attacks the pawn on c6.",
    );
    expect(explainMove(CARO_APOCALYPSE, 5)).toBe(
      "Captures the pawn on d5 with the pawn from c6. It controls e4.",
    );
    expect(explainMove(CARO_APOCALYPSE, 6)).toBe(
      "Moves the knight from f3 to e5. It attacks the pawn on f7.",
    );
  });

  it("states a real legal-capture threat before a quiet move", () => {
    expect(explainMove(["e4", "d5", "e5"], 2)).toBe(
      "Moves the pawn from e4 to e5 in the centre. The pawn on e4 was attacked before this move.",
    );
  });

  it("describes check, checkmate, promotion, en passant and answering check", () => {
    const check = ["e4", "e5", "Nf3", "d6", "Bb5+"];
    expect(explainMove(check, 4)).toContain("It gives check.");

    const mate = ["e4", "e5", "Bc4", "Nc6", "Qh5", "Nf6", "Qxf7#"];
    expect(explainMove(mate, 6)).toContain("It gives checkmate.");

    const answer = [...check, "Bd7"];
    expect(explainMove(answer, 5)).toContain(
      "It answers the check on the king at e8.",
    );

    const promotion = [
      "e4",
      "d5",
      "exd5",
      "c6",
      "dxc6",
      "Nf6",
      "cxb7",
      "Nc6",
      "bxa8=Q",
    ];
    expect(explainMove(promotion, 8)).toContain(
      "Captures the rook on a8 with the pawn from b7.",
    );
    expect(explainMove(promotion, 8)).toContain(
      "Promotes the pawn on a8 to a queen.",
    );

    const enPassant = ["e4", "a6", "e5", "d5", "exd6"];
    expect(explainMove(enPassant, 4)).toContain(
      "Captures the pawn on d5 with the pawn from e5.",
    );
  });

  it("omits the attacked sentence when the only attacker is pinned", () => {
    const base = [
      "e4",
      "e5",
      "Nf3",
      "d6",
      "Bb5+",
      "Nc6",
      "a4",
      "Nf6",
      "a5",
    ];
    const pinnedBeforeMove = [...base, "Be7"];
    const beforePinned = new Chess();
    for (const move of pinnedBeforeMove) beforePinned.move(move);
    // The knight on c6 pseudo-attacks a5 but is pinned to the king on e8.
    expect(beforePinned.attackers("a5", "b")).toEqual(["c6"]);
    expect(opponentCapturesOn(pinnedBeforeMove, "a5")).toEqual([]);

    const pinned = [...pinnedBeforeMove, "a6"];
    const pinnedText = explainMove(pinned, pinned.length - 1);
    expect(pinnedText).toContain("Moves the pawn from a5 to a6.");
    expect(pinnedText).not.toContain("attacked");

    // Interposing on d7 breaks the pin, so the same knight can legally capture a5.
    const unpinnedBeforeMove = [...base, "Bd7"];
    expect(opponentCapturesOn(unpinnedBeforeMove, "a5")).toEqual(["c6-a5"]);
    const unpinned = [...unpinnedBeforeMove, "a6"];
    expect(explainMove(unpinned, unpinned.length - 1)).toContain(
      "The pawn on a5 was attacked before this move.",
    );
  });

  it("returns null for invalid or unreplayable moves", () => {
    expect(explainMove(LONDON_BE2, -1)).toBeNull();
    expect(explainMove(LONDON_BE2, 99)).toBeNull();
    expect(explainMove(["d4", "not-a-move"], 1)).toBeNull();
  });
});
