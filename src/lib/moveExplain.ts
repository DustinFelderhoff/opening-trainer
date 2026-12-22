import { Chess, type Color, type Move, type PieceSymbol, type Square } from "chess.js";

const PIECE_NAMES: Record<PieceSymbol, string> = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
};

const CENTRE: Square[] = ["d4", "d5", "e4", "e5"];

const KNIGHT_OFFSETS: Array<[number, number]> = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
];

const BISHOP_DIRS: Array<[number, number]> = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
const ROOK_DIRS: Array<[number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function squareAt(file: number, rank: number): Square | null {
  if (file < 0 || file > 7 || rank < 0 || rank > 7) {
    return null;
  }
  return `${String.fromCharCode(97 + file)}${rank + 1}` as Square;
}

function fileOf(square: string): number {
  return square.charCodeAt(0) - 97;
}

function rankOf(square: string): number {
  return Number(square[1]) - 1;
}

function joinList(items: string[]): string {
  if (items.length <= 1) {
    return items[0] ?? "";
  }
  if (items.length === 2) {
    return `${items[0]} and ${items[1]}`;
  }
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * Squares the piece standing on `from` attacks in `chess`, using movement
 * geometry and blockers. Empty and enemy-occupied squares count as attacked.
 */
function attackedSquares(chess: Chess, from: Square, piece: PieceSymbol, color: Color): Square[] {
  const out: Square[] = [];
  const add = (file: number, rank: number): boolean => {
    const square = squareAt(file, rank);
    if (!square) {
      return false;
    }
    const occupant = chess.get(square);
    if (occupant && occupant.color === color) {
      return false;
    }
    out.push(square);
    return !occupant;
  };

  const file = fileOf(from);
  const rank = rankOf(from);

  if (piece === "p") {
    const forward = color === "w" ? 1 : -1;
    add(file - 1, rank + forward);
    add(file + 1, rank + forward);
  } else if (piece === "n") {
    for (const [df, dr] of KNIGHT_OFFSETS) {
      const square = squareAt(file + df, rank + dr);
      if (square && chess.get(square)?.color !== color) {
        out.push(square);
      }
    }
  } else if (piece === "k") {
    for (let df = -1; df <= 1; df += 1) {
      for (let dr = -1; dr <= 1; dr += 1) {
        if (df !== 0 || dr !== 0) {
          add(file + df, rank + dr);
        }
      }
    }
  } else {
    const directions: Array<[number, number]> = [];
    if (piece === "b" || piece === "q") {
      directions.push(...BISHOP_DIRS);
    }
    if (piece === "r" || piece === "q") {
      directions.push(...ROOK_DIRS);
    }
    for (const [df, dr] of directions) {
      let f = file + df;
      let r = rank + dr;
      while (f >= 0 && f <= 7 && r >= 0 && r <= 7) {
        if (!add(f, r)) {
          break;
        }
        f += df;
        r += dr;
      }
    }
  }
  return out;
}

function replay(moves: string[], count: number): Chess | null {
  const chess = new Chess();
  try {
    for (let index = 0; index < count; index += 1) {
      if (!chess.move(moves[index])) {
        return null;
      }
    }
  } catch {
    return null;
  }
  return chess;
}

/** True only when `capturer` has a legal capture on `square` in `chess`. */
function hasLegalCapture(chess: Chess, capturer: Color, square: Square): boolean {
  const parts = chess.fen().split(" ");
  parts[1] = capturer;
  parts[3] = "-";
  try {
    const probe = new Chess(parts.join(" "));
    return probe
      .moves({ verbose: true })
      .some((move) => move.to === square && Boolean(move.captured));
  } catch {
    return false;
  }
}

/**
 * Plain-fact explanation of `moves[ply]` in the position after the preceding
 * moves. Derived only from chess.js position facts (movement, captures,
 * development, castling, centre squares and attacks, check, and the threat the
 * move answers); returns null when the move cannot be replayed.
 */
export function explainMove(moves: string[], ply: number): string | null {
  if (!Number.isInteger(ply) || ply < 0 || ply >= moves.length) {
    return null;
  }
  const before = replay(moves, ply);
  if (!before) {
    return null;
  }
  let matched: Move | undefined;
  try {
    matched = before
      .moves({ verbose: true })
      .find((candidate) => candidate.san === moves[ply]);
  } catch {
    matched = undefined;
  }
  if (!matched) {
    return null;
  }
  const moverColor = matched.color;
  const opponent: Color = moverColor === "w" ? "b" : "w";
  const pieceName = PIECE_NAMES[matched.piece];
  const from = matched.from;
  const to = matched.to;
  const after = new Chess(before.fen());
  let made: Move;
  try {
    made = after.move(moves[ply]);
  } catch {
    return null;
  }
  if (!made) {
    return null;
  }

  const sentences: string[] = [];
  const isCapture = made.isCapture() || made.isEnPassant();

  if (made.isKingsideCastle()) {
    sentences.push(`Castles kingside, moving the king from ${from} to ${to}.`);
  } else if (made.isQueensideCastle()) {
    sentences.push(`Castles queenside, moving the king from ${from} to ${to}.`);
  } else {
    const isMinorDevelopment =
      (matched.piece === "n" || matched.piece === "b") &&
      ((moverColor === "w" && rankOf(from) === 0) ||
        (moverColor === "b" && rankOf(from) === 7));

    if (isCapture && matched.captured) {
      const capturedSquare = made.isEnPassant()
        ? (`${to[0]}${from[1]}` as Square)
        : to;
      const capturedName = PIECE_NAMES[matched.captured];
      if (isMinorDevelopment) {
        sentences.push(
          `Develops the ${pieceName} from ${from} to ${to}, capturing the ${capturedName} on ${capturedSquare}.`,
        );
      } else {
        sentences.push(
          `Captures the ${capturedName} on ${capturedSquare} with the ${pieceName} from ${from}.`,
        );
      }
    } else if (isMinorDevelopment) {
      sentences.push(`Develops the ${pieceName} from ${from} to ${to}.`);
    } else if (matched.piece === "p" && CENTRE.includes(to)) {
      sentences.push(`Moves the pawn from ${from} to ${to} in the centre.`);
    } else {
      sentences.push(`Moves the ${pieceName} from ${from} to ${to}.`);
    }

    if (made.promotion) {
      sentences.push(
        `Promotes the pawn on ${to} to a ${PIECE_NAMES[made.promotion]}.`,
      );
    }
  }

  if (before.isCheck()) {
    const kingSquare = before.findPiece({ type: "k", color: moverColor })[0];
    sentences.push(
      kingSquare
        ? `It answers the check on the king at ${kingSquare}.`
        : "It answers a check.",
    );
  } else if (
    ply > 0 &&
    !isCapture &&
    !after.isCheck() &&
    matched.piece !== "k" &&
    hasLegalCapture(before, opponent, from)
  ) {
    sentences.push(`The ${pieceName} on ${from} was attacked before this move.`);
  }

  const afterPiece = after.get(to);
  const attacks = afterPiece
    ? attackedSquares(after, to, afterPiece.type, moverColor)
    : [];
  const centreAttacked = CENTRE.filter(
    (square) => attacks.includes(square) && !after.get(square),
  );
  const enemyAttacked = attacks
    .map((square) => ({ square, piece: after.get(square) }))
    .filter(
      (entry) =>
        entry.piece !== undefined && entry.piece.color === opponent,
    )
    .map(
      (entry) =>
        `${PIECE_NAMES[entry.piece!.type]} on ${entry.square}`,
    );

  const attackClauses: string[] = [];
  if (centreAttacked.length > 0) {
    attackClauses.push(`controls ${joinList(centreAttacked)}`);
  }
  if (enemyAttacked.length > 0) {
    attackClauses.push(`attacks the ${joinList(enemyAttacked)}`);
  }
  if (attackClauses.length > 0) {
    sentences.push(`It ${joinList(attackClauses)}.`);
  }

  if (after.isCheckmate()) {
    sentences.push("It gives checkmate.");
  } else if (after.isCheck()) {
    sentences.push("It gives check.");
  }

  return sentences.join(" ");
}
