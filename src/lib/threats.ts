import { Chess, type Color, type PieceSymbol, type Square } from "chess.js";

export interface ThreatMove {
  from: string;
  to: string;
  san?: string;
}

export interface ThreatTarget {
  square: string;
  piece: "p" | "n" | "b" | "r" | "q" | "k";
  pieceName: string;
  defended: boolean;
}

export interface ThreatModel {
  moverColor: "white" | "black";
  lastMove: { from: string; to: string };
  attacker: { square: string; label: string };
  arrows: Array<{ from: string; to: string }>;
  targets: ThreatTarget[];
  unprotected: Array<{ square: string; pieceName: string; type: string }>;
  check: boolean;
  caption: string;
}

const SQUARE_RE = /^[a-h][1-8]$/;

const PIECE_NAMES: Record<PieceSymbol, string> = {
  p: "Pawn",
  n: "Knight",
  b: "Bishop",
  r: "Rook",
  q: "Queen",
  k: "King",
};

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 2,
  b: 3,
  r: 4,
  q: 5,
  k: 6,
};

const MAX_LABEL_LENGTH = 12;
const SAN_RE =
  /^(?:O-O(?:-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?)$/;

function isValidMove(move: ThreatMove | null | undefined): move is ThreatMove {
  if (!move || typeof move !== "object") return false;
  const { from, to } = move;
  return (
    typeof from === "string" &&
    typeof to === "string" &&
    SQUARE_RE.test(from) &&
    SQUARE_RE.test(to) &&
    from !== to
  );
}

function squareCompare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Caption label for the moved piece: the move's SAN without a trailing `+`/`#`
 * when it matches SAN shape, otherwise piece letter plus destination square
 * (a pawn uses just the square). Never derived from user content.
 */
function attackerLabel(
  move: ThreatMove,
  pieceType: PieceSymbol,
  to: string,
): string {
  if (typeof move.san === "string") {
    const san = move.san.trim().replace(/[+#]+$/, "");
    if (SAN_RE.test(san)) {
      return san.slice(0, MAX_LABEL_LENGTH);
    }
  }
  return pieceType === "p" ? to : `${pieceType.toUpperCase()}${to}`;
}

/**
 * Pure pseudo-legal threat calculation for the position after `lastMove`.
 * Uses chess.js geometry only (no engine, no search, pins ignored). Returns
 * null for a missing/invalid last move, malformed FEN, or no piece on the
 * last move's destination square; never throws.
 */
export function computeThreatModel(input: {
  fen: string;
  lastMove?: ThreatMove | null;
}): ThreatModel | null {
  try {
    if (!input || typeof input.fen !== "string") return null;
    if (!isValidMove(input.lastMove)) return null;
    const last = input.lastMove;

    const chess = new Chess(input.fen);
    const to = last.to as Square;
    const movedPiece = chess.get(to);
    if (!movedPiece) return null;

    const mover: Color = movedPiece.color;
    const moverColor = mover === "w" ? "white" : "black";
    const enemy: Color = mover === "w" ? "b" : "w";

    const pieces: Array<{
      square: Square;
      type: PieceSymbol;
      color: Color;
    }> = [];
    for (const row of chess.board()) {
      for (const cell of row) {
        if (cell) {
          pieces.push({
            square: cell.square,
            type: cell.type,
            color: cell.color,
          });
        }
      }
    }

    // The moved piece attacks every square for which it appears among the
    // attackers of `mover` (pseudo-legal: pinned attackers still count).
    const movedPieceAttacks = (square: Square): boolean =>
      chess.attackers(square, mover).includes(to);

    const targets: ThreatTarget[] = [];
    let enemyKingSquare: Square | null = null;
    for (const piece of pieces) {
      if (piece.color !== enemy) continue;
      if (piece.type === "k") {
        enemyKingSquare = piece.square;
        continue;
      }
      if (!movedPieceAttacks(piece.square)) continue;
      // Defenders are looked up for the target's own colour. Pseudo-legal
      // attackers include pinned defenders (pins are out of scope), exclude
      // the target itself, and include a same-colour slider behind it.
      const defenders = chess
        .attackers(piece.square, enemy)
        .filter((square) => square !== piece.square);
      targets.push({
        square: piece.square,
        piece: piece.type,
        pieceName: PIECE_NAMES[piece.type],
        defended: defenders.length > 0,
      });
    }
    targets.sort((a, b) => squareCompare(a.square, b.square));

    const check =
      enemyKingSquare !== null && movedPieceAttacks(enemyKingSquare);

    const arrowTargets: string[] = targets.map((target) => target.square);
    if (check && enemyKingSquare) arrowTargets.push(enemyKingSquare);
    arrowTargets.sort(squareCompare);
    const arrows = arrowTargets.map((square) => ({
      from: last.to,
      to: square,
    }));

    const unprotected = targets
      .filter((target) => !target.defended)
      .map((target) => ({
        square: target.square,
        pieceName: target.pieceName,
        type: target.piece as string,
      }));

    const label = attackerLabel(last, movedPiece.type, last.to);

    let best: ThreatTarget | null = null;
    for (const target of targets) {
      if (target.defended) continue;
      if (
        best === null ||
        PIECE_VALUES[target.piece] > PIECE_VALUES[best.piece] ||
        (PIECE_VALUES[target.piece] === PIECE_VALUES[best.piece] &&
          target.square < best.square)
      ) {
        best = target;
      }
    }

    let caption: string;
    if (best) {
      caption = `${label} now attacks ${best.square}. ${best.pieceName} on ${best.square} is unprotected.`;
    } else if (targets.length > 0) {
      const target = targets[0];
      caption = `${label} now attacks ${target.square}. ${target.pieceName} on ${target.square} is defended.`;
    } else if (check) {
      caption = `${label} gives check.`;
    } else {
      caption = `${label} attacks no piece.`;
    }

    return {
      moverColor,
      lastMove: { from: last.from, to: last.to },
      attacker: { square: last.to, label },
      arrows,
      targets,
      unprotected,
      check,
      caption,
    };
  } catch {
    return null;
  }
}
