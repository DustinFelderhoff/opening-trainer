import { Chess } from "chess.js";

export interface SquarePair {
  from: string;
  to: string;
}

const placement = (fen: string) => fen.split(" ")[0] ?? "";

/**
 * The latest move that turns one position into the next. Looks for one legal move
 * first, then two (your move and the reply shown together). Returns null when the
 * new position is not that close (a jump, a reset, a new puzzle).
 */
export function lastMoveBetween(prevFen: string | null | undefined, fen: string): SquarePair | null {
  if (!prevFen) return null;
  const target = placement(fen);
  if (placement(prevFen) === target) return null;
  try {
    const chess = new Chess(prevFen);
    const first = chess.moves({ verbose: true });
    for (const move of first) {
      chess.move({ from: move.from, to: move.to, promotion: move.promotion });
      const hit = placement(chess.fen()) === target;
      chess.undo();
      if (hit) return { from: move.from, to: move.to };
    }
    for (const move of first) {
      chess.move({ from: move.from, to: move.to, promotion: move.promotion });
      for (const reply of chess.moves({ verbose: true })) {
        chess.move({ from: reply.from, to: reply.to, promotion: reply.promotion });
        const hit = placement(chess.fen()) === target;
        chess.undo();
        if (hit) {
          chess.undo();
          return { from: reply.from, to: reply.to };
        }
      }
      chess.undo();
    }
  } catch {
    // Malformed position: show no highlight.
  }
  return null;
}
