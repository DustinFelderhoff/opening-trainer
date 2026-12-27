import { Chess } from "chess.js";

export interface SquarePair {
  from: string;
  to: string;
}

const placement = (fen: string) => fen.split(" ")[0] ?? "";

/**
 * The move that turns one position into the next, or null when the new position
 * is not exactly one legal move away (a jump, a reset, a new puzzle).
 */
export function lastMoveBetween(prevFen: string | null | undefined, fen: string): SquarePair | null {
  if (!prevFen) return null;
  const target = placement(fen);
  if (placement(prevFen) === target) return null;
  try {
    for (const move of new Chess(prevFen).moves({ verbose: true })) {
      const next = new Chess(prevFen);
      next.move({ from: move.from, to: move.to, promotion: move.promotion });
      if (placement(next.fen()) === target) return { from: move.from, to: move.to };
    }
  } catch {
    // Malformed position: show no highlight.
  }
  return null;
}
