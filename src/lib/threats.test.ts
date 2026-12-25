import { describe, expect, it } from "vitest";
import {
  computeThreatModel,
  type ThreatModel,
  type ThreatMove,
} from "./threats";

/**
 * Builds a valid FEN from piece tokens such as "Ke1" (White king), "ke8"
 * (Black king), "nb8" (Black knight), "Pe4" (White pawn).
 */
function fen(side: "w" | "b", pieces: string[]): string {
  const grid = new Map<string, string>();
  for (const token of pieces) {
    grid.set(token.slice(1), token[0]);
  }
  const ranks: string[] = [];
  for (let rank = 8; rank >= 1; rank -= 1) {
    let row = "";
    let empty = 0;
    for (const file of "abcdefgh") {
      const piece = grid.get(`${file}${rank}`);
      if (piece) {
        if (empty > 0) {
          row += String(empty);
          empty = 0;
        }
        row += piece;
      } else {
        empty += 1;
      }
    }
    if (empty > 0) row += String(empty);
    ranks.push(row);
  }
  return `${ranks.join("/")} ${side} - - 0 1`;
}

function requireModel(
  position: string,
  lastMove: ThreatMove | null | undefined,
): ThreatModel {
  const model = computeThreatModel({ fen: position, lastMove });
  expect(model).not.toBeNull();
  if (!model) throw new Error("expected a threat model");
  expect(model.caption.length).toBeLessThanOrEqual(80);
  expect(model.caption).not.toMatch(/engine/i);
  expect(model.lastMove.from).toMatch(/^[a-h][1-8]$/);
  expect(model.lastMove.to).toMatch(/^[a-h][1-8]$/);
  return model;
}

// White bishop on f4 attacks the Black knight on b8, which has no defender.
const EXAMPLE_PIECES = ["Ke1", "Bf4", "ke8", "nb8"];
const EXAMPLE_FEN = fen("b", EXAMPLE_PIECES);
const EXAMPLE_MOVE: ThreatMove = { from: "c1", to: "f4", san: "Bf4" };

describe("computeThreatModel input validation", () => {
  it("returns null when lastMove is missing or null", () => {
    expect(computeThreatModel({ fen: EXAMPLE_FEN })).toBeNull();
    expect(computeThreatModel({ fen: EXAMPLE_FEN, lastMove: null })).toBeNull();
  });

  it("returns null for a malformed FEN", () => {
    expect(
      computeThreatModel({
        fen: "not a fen",
        lastMove: { from: "c1", to: "f4" },
      }),
    ).toBeNull();
    expect(
      computeThreatModel({
        fen: "8/8/8/8/8/8/8/8 w - - 0 1",
        lastMove: { from: "c1", to: "f4" },
      }),
    ).toBeNull();
  });

  it("returns null when there is no piece on lastMove.to", () => {
    // a1 is empty in the example position.
    expect(
      computeThreatModel({
        fen: EXAMPLE_FEN,
        lastMove: { from: "c1", to: "a1" },
      }),
    ).toBeNull();
  });

  it("returns null for evasive or malformed last moves", () => {
    const bad: Array<unknown> = [
      { from: "i9", to: "f4" },
      { from: "c1", to: "z2" },
      { from: "f4", to: "f4" },
      { from: "", to: "f4" },
      { from: "C1", to: "F4" },
      { from: 5, to: null },
      {},
      "Bf4",
    ];
    for (const lastMove of bad) {
      expect(
        computeThreatModel({
          fen: EXAMPLE_FEN,
          lastMove: lastMove as ThreatMove,
        }),
      ).toBeNull();
    }
  });

  it("never throws on malformed input objects", () => {
    expect(computeThreatModel(undefined as never)).toBeNull();
    expect(
      computeThreatModel({
        fen: undefined as unknown as string,
        lastMove: EXAMPLE_MOVE,
      }),
    ).toBeNull();
  });
});

describe("computeThreatModel example fixture", () => {
  it("reports the attacked, undefended knight with the exact caption", () => {
    const model = requireModel(EXAMPLE_FEN, EXAMPLE_MOVE);
    expect(model.moverColor).toBe("white");
    expect(model.lastMove).toEqual({ from: "c1", to: "f4" });
    expect(model.attacker).toEqual({ square: "f4", label: "Bf4" });
    expect(model.arrows).toContainEqual({ from: "f4", to: "b8" });
    expect(model.targets).toEqual([
      { square: "b8", piece: "n", pieceName: "Knight", defended: false },
    ]);
    // The target does not defend itself: no other Black piece guards b8.
    expect(model.unprotected).toEqual([
      { square: "b8", pieceName: "Knight", type: "n" },
    ]);
    expect(model.check).toBe(false);
    expect(model.caption).toBe(
      "Bf4 now attacks b8. Knight on b8 is unprotected.",
    );
  });

  it("falls back to piece letter + square when SAN is missing", () => {
    const bishop = requireModel(EXAMPLE_FEN, { from: "c1", to: "f4" });
    expect(bishop.attacker.label).toBe("Bf4");

    const knightFen = fen("b", ["Ke1", "Nf6", "ke8", "nd5"]);
    const knight = requireModel(knightFen, { from: "e4", to: "f6" });
    expect(knight.attacker.label).toBe("Nf6");
  });

  it("strips trailing + and # from SAN and ignores unusable SAN", () => {
    const mateSan = requireModel(EXAMPLE_FEN, {
      from: "c1",
      to: "f4",
      san: "Bf4#",
    });
    expect(mateSan.attacker.label).toBe("Bf4");

    const emptySan = requireModel(EXAMPLE_FEN, {
      from: "c1",
      to: "f4",
      san: "",
    });
    expect(emptySan.attacker.label).toBe("Bf4");

    const engineSan = requireModel(EXAMPLE_FEN, {
      from: "c1",
      to: "f4",
      san: "Engine",
    });
    expect(engineSan.attacker.label).toBe("Bf4");
    expect(engineSan.caption).not.toMatch(/engine/i);

    for (const badSan of [
      "Bf4 now attacks b8",
      "Bf4!",
      "<b>Bf4</b>",
      "Pe4",
      "   ",
      "Bf4x",
      "Qb8-e5",
    ]) {
      const model = requireModel(EXAMPLE_FEN, {
        from: "c1",
        to: "f4",
        san: badSan,
      });
      expect(model.attacker.label, badSan).toBe("Bf4");
      expect(model.caption, badSan).not.toMatch(/engine/i);
    }
  });

  it("accepts SAN-shaped pawn moves, captures and castling labels", () => {
    const pawnFen = fen("b", ["Ke1", "Pd5", "ke8"]);
    expect(
      requireModel(pawnFen, { from: "e4", to: "d5", san: "exd5" }).attacker
        .label,
    ).toBe("exd5");
    expect(
      requireModel(pawnFen, { from: "e4", to: "d5", san: "d5=Q" }).attacker
        .label,
    ).toBe("d5=Q");
    const castleFen = fen("b", ["Kg1", "Rf1", "ke8"]);
    expect(
      requireModel(castleFen, { from: "e1", to: "g1", san: "O-O" }).attacker
        .label,
    ).toBe("O-O");
  });

  it("falls back to the square for a pawn and piece letter plus square otherwise", () => {
    const pawnFen = fen("b", ["Ke1", "Pd5", "ke8"]);
    const pawn = requireModel(pawnFen, { from: "e4", to: "d5" });
    expect(pawn.attacker.label).toBe("d5");
    expect(pawn.caption).toBe("d5 attacks no piece.");

    const invalidPawnSan = requireModel(pawnFen, {
      from: "e4",
      to: "d5",
      san: "Pe4",
    });
    expect(invalidPawnSan.attacker.label).toBe("d5");
  });
});

describe("computeThreatModel defended pieces", () => {
  const defenderCases: Array<{ name: string; pieces: string[] }> = [
    { name: "pawn", pieces: ["Ke1", "Rd2", "ka8", "nd5", "pc6"] },
    { name: "knight", pieces: ["Ke1", "Rd2", "ka8", "nd5", "nf6"] },
    { name: "rook", pieces: ["Ke1", "Rd2", "ka8", "nd5", "rd8"] },
    { name: "queen", pieces: ["Ke1", "Rd2", "ka8", "nd5", "qd8"] },
    { name: "king", pieces: ["Ke1", "Rd2", "kd6", "nd5"] },
  ];

  it.each(defenderCases)(
    "marks a target defended by a $name as defended",
    ({ pieces }) => {
      const model = requireModel(fen("b", pieces), {
        from: "d1",
        to: "d2",
        san: "Rd2",
      });
      expect(model.targets).toEqual([
        { square: "d5", piece: "n", pieceName: "Knight", defended: true },
      ]);
      expect(model.unprotected).toEqual([]);
      expect(model.arrows).toEqual([{ from: "d2", to: "d5" }]);
      expect(model.check).toBe(false);
      expect(model.caption).toBe(
        "Rd2 now attacks d5. Knight on d5 is defended.",
      );
    },
  );

  it("reports a defended target only (example caption form)", () => {
    // Black rook b7 defends the knight on b8.
    const model = requireModel(
      fen("b", ["Ke1", "Bf4", "ke8", "nb8", "rb7"]),
      EXAMPLE_MOVE,
    );
    expect(model.targets).toEqual([
      { square: "b8", piece: "n", pieceName: "Knight", defended: true },
    ]);
    expect(model.unprotected).toEqual([]);
    expect(model.caption).toBe("Bf4 now attacks b8. Knight on b8 is defended.");
  });

  it("counts a pinned defender as a defender (pins are out of scope)", () => {
    // Black bishop e7 defends the knight on c5 but is pinned to the king on
    // e8 by the White rook on e1. Pseudo-legal geometry still counts it.
    const model = requireModel(
      fen("b", ["Kh1", "Bf2", "Re1", "ke8", "be7", "nc5"]),
      { from: "g1", to: "f2", san: "Bf2" },
    );
    expect(model.targets).toEqual([
      { square: "c5", piece: "n", pieceName: "Knight", defended: true },
    ]);
    expect(model.unprotected).toEqual([]);
    expect(model.caption).toBe("Bf2 now attacks c5. Knight on c5 is defended.");
    expect(model.check).toBe(false);
  });

  it("counts a same-colour slider behind the target along an open ray", () => {
    // White rook a1 attacks the Black rook a5; Black rook a8 behind it
    // defends a5 along the open a-file.
    const model = requireModel(
      fen("b", ["Ke1", "Ra1", "ke8", "ra5", "ra8"]),
      { from: "b1", to: "a1", san: "Ra1" },
    );
    expect(model.targets).toEqual([
      { square: "a5", piece: "r", pieceName: "Rook", defended: true },
    ]);
    expect(model.arrows).toEqual([{ from: "a1", to: "a5" }]);
    expect(model.unprotected).toEqual([]);
    expect(model.caption).toBe("Ra1 now attacks a5. Rook on a5 is defended.");
  });

  it("uses the target's colour for defenders with Black as last mover", () => {
    // Black bishop f5 attacks the White knight b1, defended by White rook b2.
    const model = requireModel(
      fen("w", ["Ke1", "Nb1", "Rb2", "ke8", "bf5"]),
      { from: "c8", to: "f5", san: "Bf5" },
    );
    expect(model.moverColor).toBe("black");
    expect(model.attacker).toEqual({ square: "f5", label: "Bf5" });
    expect(model.targets).toEqual([
      { square: "b1", piece: "n", pieceName: "Knight", defended: true },
    ]);
    expect(model.unprotected).toEqual([]);
    expect(model.caption).toBe(
      "Bf5 now attacks b1. Knight on b1 is defended.",
    );
  });
});

describe("computeThreatModel attack geometry", () => {
  it("stops sliding rays at the first blocker", () => {
    // Black pawn c7 blocks the bishop's diagonal before the knight on b8.
    const model = requireModel(
      fen("b", ["Ke1", "Bf4", "ke8", "nb8", "pc7"]),
      EXAMPLE_MOVE,
    );
    expect(model.targets).toEqual([
      { square: "c7", piece: "p", pieceName: "Pawn", defended: false },
    ]);
    expect(model.arrows).toEqual([{ from: "f4", to: "c7" }]);
    expect(model.unprotected).toEqual([
      { square: "c7", pieceName: "Pawn", type: "p" },
    ]);
    expect(model.caption).toBe(
      "Bf4 now attacks c7. Pawn on c7 is unprotected.",
    );
  });

  it("treats own pieces as blockers that are never targets", () => {
    // White pawn e5 blocks the bishop's diagonal; no enemy piece is attacked.
    const model = requireModel(
      fen("b", ["Ke1", "Bf4", "Pe5", "ke8", "nb8"]),
      EXAMPLE_MOVE,
    );
    expect(model.targets).toEqual([]);
    expect(model.unprotected).toEqual([]);
    expect(model.arrows).toEqual([]);
    expect(model.check).toBe(false);
    expect(model.caption).toBe("Bf4 attacks no piece.");
  });

  it("gives pawns diagonal attacks but not forward attacks", () => {
    // White pawn e4 attacks d5 and f5; the Black bishop on e5 (straight
    // ahead) is not attacked. The bishop on f5 outranks the knight on d5.
    const model = requireModel(
      fen("b", ["Ke1", "Pe4", "ka8", "nd5", "bf5", "be5"]),
      { from: "e2", to: "e4", san: "e4" },
    );
    expect(model.targets.map((target) => target.square)).toEqual([
      "d5",
      "f5",
    ]);
    expect(model.unprotected.map((target) => target.square)).toEqual([
      "d5",
      "f5",
    ]);
    expect(model.arrows).toEqual([
      { from: "e4", to: "d5" },
      { from: "e4", to: "f5" },
    ]);
    // Bishop (f5) outranks knight (d5) for the caption.
    expect(model.caption).toBe(
      "e4 now attacks f5. Bishop on f5 is unprotected.",
    );
  });

  it("uses knight move geometry only (adjacent piece is not attacked)", () => {
    // Knight f7 attacks d8 and h8; the bishop on f8 is adjacent, not a
    // knight move away, and its presence blocks the rook behind the ray.
    const model = requireModel(
      fen("b", ["Ke1", "Nf7", "ka8", "rd8", "rh8", "bf8"]),
      { from: "e5", to: "f7", san: "Nf7" },
    );
    expect(model.targets.map((target) => target.square)).toEqual([
      "d8",
      "h8",
    ]);
    expect(model.arrows).toEqual([
      { from: "f7", to: "d8" },
      { from: "f7", to: "h8" },
    ]);
    // Two undefended rooks tie on value: the lower square wins.
    expect(model.caption).toBe(
      "Nf7 now attacks d8. Rook on d8 is unprotected.",
    );
  });

  it("supports queen attacks along a clear file", () => {
    const model = requireModel(
      fen("b", ["Ke1", "Qd4", "ka8", "rd7"]),
      { from: "d1", to: "d4", san: "Qd4" },
    );
    expect(model.targets).toEqual([
      { square: "d7", piece: "r", pieceName: "Rook", defended: false },
    ]);
    expect(model.arrows).toEqual([{ from: "d4", to: "d7" }]);
    expect(model.caption).toBe(
      "Qd4 now attacks d7. Rook on d7 is unprotected.",
    );
  });

  it("supports king attacks on adjacent squares", () => {
    const model = requireModel(
      fen("b", ["Ke4", "nf5", "ka8"]),
      { from: "e3", to: "e4", san: "Ke4" },
    );
    expect(model.targets).toEqual([
      { square: "f5", piece: "n", pieceName: "Knight", defended: false },
    ]);
    expect(model.arrows).toEqual([{ from: "e4", to: "f5" }]);
    expect(model.caption).toBe(
      "Ke4 now attacks f5. Knight on f5 is unprotected.",
    );
  });

  it("reports pseudo-legal attacks from a pinned moved piece", () => {
    // White bishop e2 is pinned to the king on e1 by the Black rook on e8,
    // but its attack on the knight b5 is still a pseudo-legal threat.
    const model = requireModel(
      fen("b", ["Ke1", "Be2", "ka8", "re8", "nb5"]),
      { from: "f1", to: "e2", san: "Be2" },
    );
    expect(model.targets).toEqual([
      { square: "b5", piece: "n", pieceName: "Knight", defended: false },
    ]);
    expect(model.unprotected).toEqual([
      { square: "b5", pieceName: "Knight", type: "n" },
    ]);
    expect(model.caption).toBe(
      "Be2 now attacks b5. Knight on b5 is unprotected.",
    );
  });
});

describe("computeThreatModel check handling", () => {
  it("reports check only with an arrow to the enemy king and no target", () => {
    const model = requireModel(
      fen("b", ["Ke1", "Bb5", "ke8"]),
      { from: "c4", to: "b5", san: "Bb5+" },
    );
    expect(model.attacker.label).toBe("Bb5");
    expect(model.check).toBe(true);
    expect(model.targets).toEqual([]);
    expect(model.unprotected).toEqual([]);
    expect(model.arrows).toEqual([{ from: "b5", to: "e8" }]);
    expect(model.caption).toBe("Bb5 gives check.");
  });

  it("keeps the enemy king out of targets/unprotected when also attacking a piece", () => {
    // Knight f6 forks the king e8 (check) and the undefended knight d5.
    const model = requireModel(
      fen("b", ["Ke1", "Nf6", "ke8", "nd5"]),
      { from: "e4", to: "f6", san: "Nf6+" },
    );
    expect(model.attacker.label).toBe("Nf6");
    expect(model.check).toBe(true);
    expect(model.targets.map((target) => target.square)).toEqual(["d5"]);
    expect(model.unprotected.map((target) => target.square)).toEqual(["d5"]);
    expect(model.arrows).toEqual([
      { from: "f6", to: "d5" },
      { from: "f6", to: "e8" },
    ]);
    expect(model.caption).toBe(
      "Nf6 now attacks d5. Knight on d5 is unprotected.",
    );
  });

  it("reports threats and check for Black as the last mover", () => {
    // Black bishop f5 attacks the undefended White knight b1.
    const attack = requireModel(
      fen("w", ["Ke1", "Nb1", "ke8", "bf5"]),
      { from: "c8", to: "f5", san: "Bf5" },
    );
    expect(attack.moverColor).toBe("black");
    expect(attack.targets).toEqual([
      { square: "b1", piece: "n", pieceName: "Knight", defended: false },
    ]);
    expect(attack.arrows).toEqual([{ from: "f5", to: "b1" }]);
    expect(attack.check).toBe(false);
    expect(attack.caption).toBe(
      "Bf5 now attacks b1. Knight on b1 is unprotected.",
    );

    // Black queen h4 checks the White king e1.
    const check = requireModel(
      fen("w", ["Ke1", "ke8", "qh4"]),
      { from: "d8", to: "h4", san: "Qh4+" },
    );
    expect(check.moverColor).toBe("black");
    expect(check.attacker.label).toBe("Qh4");
    expect(check.check).toBe(true);
    expect(check.targets).toEqual([]);
    expect(check.unprotected).toEqual([]);
    expect(check.arrows).toEqual([{ from: "h4", to: "e1" }]);
    expect(check.caption).toBe("Qh4 gives check.");
  });
});

describe("computeThreatModel caption and ordering", () => {
  it("prefers the highest-value undefended target even at a higher square", () => {
    // Queen h8 outranks rook d8; the bishop on f8 blocks the rook's defence.
    const model = requireModel(
      fen("b", ["Ke1", "Nf7", "ka8", "rd8", "qh8", "bf8"]),
      { from: "e5", to: "f7", san: "Nf7" },
    );
    expect(model.targets.map((target) => target.square)).toEqual([
      "d8",
      "h8",
    ]);
    expect(model.targets.every((target) => !target.defended)).toBe(true);
    expect(model.caption).toBe(
      "Nf7 now attacks h8. Queen on h8 is unprotected.",
    );
  });

  it("names the first attacked target when every target is defended", () => {
    // Rooks d7 and h7 defend the knights d8 and h8; both are defended, so
    // the caption names the first target in deterministic square order.
    const model = requireModel(
      fen("b", ["Ke1", "Nf7", "ka8", "nd8", "rd7", "nh8", "rh7"]),
      { from: "e5", to: "f7", san: "Nf7" },
    );
    expect(
      model.targets.map((target) => [target.square, target.defended]),
    ).toEqual([
      ["d8", true],
      ["h8", true],
    ]);
    expect(model.unprotected).toEqual([]);
    expect(model.caption).toBe(
      "Nf7 now attacks d8. Knight on d8 is defended.",
    );
  });

  it("is deterministic across repeated calls", () => {
    const position = fen("b", ["Ke1", "Nf7", "ka8", "rd8", "rh8", "bf8"]);
    const move: ThreatMove = { from: "e5", to: "f7", san: "Nf7" };
    const first = computeThreatModel({ fen: position, lastMove: move });
    const second = computeThreatModel({ fen: position, lastMove: move });
    expect(first).toEqual(second);
  });
});
