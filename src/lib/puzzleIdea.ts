import { Chess, type Color, type Move, type Square } from "chess.js";

export interface PuzzleIdeaInput {
  fen: string;
  solverColor?: "white" | "black";
  solution: string[];
}

export const IDEA_CHECKMATE = "Checkmate is hiding in plain sight.";
export const IDEA_FREE_PIECE = "Look for a free piece.";
export const IDEA_FORK = "Look for a fork.";
export const IDEA_CHECK = "Start with a check.";
export const IDEA_FALLBACK_WHITE = "Find the best move for White.";
export const IDEA_FALLBACK_BLACK = "Find the best move for Black.";

function fallbackFor(color: Color): string {
  return color === "b" ? IDEA_FALLBACK_BLACK : IDEA_FALLBACK_WHITE;
}

function resolveSolverColor(
  solverColor: PuzzleIdeaInput["solverColor"],
  fenTurn: Color,
): Color {
  if (solverColor === "white") return "w";
  if (solverColor === "black") return "b";
  return fenTurn;
}

/** True when the captured square has no defending piece of the target colour. */
function isUndefendedCapture(
  before: Chess,
  capturedSquare: Square,
  enemyColor: Color,
): boolean {
  const defenders = before
    .attackers(capturedSquare, enemyColor)
    .filter((square) => square !== capturedSquare);
  return defenders.length === 0;
}

/** Counts enemy non-king pieces attacked by the moved piece on `to`. */
function countAttackedPieces(
  afterFirst: Chess,
  movedSquare: Square,
  moverColor: Color,
  enemyColor: Color,
): number {
  let attacked = 0;
  for (const row of afterFirst.board()) {
    for (const cell of row) {
      if (!cell || cell.color !== enemyColor || cell.type === "k") continue;
      if (afterFirst.attackers(cell.square, moverColor).includes(movedSquare)) {
        attacked += 1;
      }
    }
  }
  return attacked;
}

/**
 * One-line pre-move idea for a puzzle, derived from the position and its
 * solution with chess.js facts only. Returns exactly one fixed phrase and
 * never names a move or square.
 */
export function generatePuzzleIdea(input: PuzzleIdeaInput): string {
  try {
    if (!input || typeof input.fen !== "string") return IDEA_FALLBACK_WHITE;

    let before: Chess;
    try {
      before = new Chess(input.fen);
    } catch {
      return IDEA_FALLBACK_WHITE;
    }

    const solverColor = resolveSolverColor(input.solverColor, before.turn());
    const fallback = fallbackFor(solverColor);
    const solution = input.solution;
    if (!Array.isArray(solution) || solution.length === 0) return fallback;
    if (!solution.every((move) => typeof move === "string")) return fallback;

    const afterFirst = new Chess(input.fen);
    let first: Move;
    try {
      first = afterFirst.move(solution[0]);
    } catch {
      return fallback;
    }
    if (!first) return fallback;

    const final = new Chess(afterFirst.fen());
    try {
      for (let index = 1; index < solution.length; index += 1) {
        const played = final.move(solution[index]);
        if (!played) return fallback;
      }
    } catch {
      return fallback;
    }

    if (final.isCheckmate()) return IDEA_CHECKMATE;

    const moverColor: Color = first.color;
    const enemyColor: Color = moverColor === "w" ? "b" : "w";

    if (first.captured && first.captured !== "k") {
      const capturedSquare = (
        first.isEnPassant()
          ? `${first.to[0]}${first.from[1]}`
          : first.to
      ) as Square;
      if (isUndefendedCapture(before, capturedSquare, enemyColor)) {
        return IDEA_FREE_PIECE;
      }
    }

    if (countAttackedPieces(afterFirst, first.to, moverColor, enemyColor) >= 2) {
      return IDEA_FORK;
    }

    if (afterFirst.isCheck()) return IDEA_CHECK;

    return fallback;
  } catch {
    return IDEA_FALLBACK_WHITE;
  }
}
