import { Chess } from "chess.js";

const PIECE_NAMES: Record<string, string> = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
};

/** Reads the side to move from a FEN string, defaulting to White. */
export function sideToMoveName(fen: string): "White" | "Black" {
  return fen.split(" ")[1] === "b" ? "Black" : "White";
}

/**
 * Human-readable description of a FEN position for screen readers: side to
 * move plus every piece and its square.
 */
export function describeFen(fen: string): string {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return "Position unavailable.";
  }

  const white: string[] = [];
  const black: string[] = [];
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell) {
        continue;
      }
      const piece = `${PIECE_NAMES[cell.type] ?? cell.type} on ${cell.square}`;
      if (cell.color === "w") {
        white.push(piece);
      } else {
        black.push(piece);
      }
    }
  }

  const side = sideToMoveName(fen);
  return `${side} to move. White pieces: ${
    white.length > 0 ? white.join(", ") : "none"
  }. Black pieces: ${black.length > 0 ? black.join(", ") : "none"}.`;
}
