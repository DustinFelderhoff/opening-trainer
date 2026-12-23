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

function joinList(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** True only when `capturer` has a legal capture on `square` in `chess`. */
function hasLegalCapture(chess: Chess, capturer: Color, square: Square): boolean {
  const parts = chess.fen().split(" ");
  parts[1] = capturer;
  parts[3] = "-";
  try {
    return new Chess(parts.join(" "))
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
export function explainMove(moves: readonly string[], ply: number): string | null {
  if (!Number.isInteger(ply) || ply < 0 || ply >= moves.length) return null;
  const before = new Chess();
  try {
    for (let index = 0; index < ply; index += 1) {
      if (!before.move(moves[index])) return null;
    }
  } catch {
    return null;
  }
  const after = new Chess(before.fen());
  let made: Move;
  try {
    made = after.move(moves[ply]);
  } catch {
    return null;
  }
  if (!made) return null;
  const moverColor = made.color;
  const opponent: Color = moverColor === "w" ? "b" : "w";
  const pieceName = PIECE_NAMES[made.piece];
  const from = made.from;
  const to = made.to;

  const sentences: string[] = [];

  const kingside = made.isKingsideCastle();
  if (kingside || made.isQueensideCastle()) {
    sentences.push(
      `Castles ${kingside ? "kingside" : "queenside"}, moving the king from ${from} to ${to}.`,
    );
  } else {
    const homeRank = moverColor === "w" ? 0 : 7;
    const developed =
      (made.piece === "n" || made.piece === "b") &&
      Number(from[1]) - 1 === homeRank;
    if (made.captured) {
      const capturedSquare = made.isEnPassant()
        ? (`${to[0]}${from[1]}` as Square)
        : to;
      sentences.push(
        developed
          ? `Develops the ${pieceName} from ${from} to ${to}, capturing the ${PIECE_NAMES[made.captured]} on ${capturedSquare}.`
          : `Captures the ${PIECE_NAMES[made.captured]} on ${capturedSquare} with the ${pieceName} from ${from}.`,
      );
    } else if (developed) {
      sentences.push(`Develops the ${pieceName} from ${from} to ${to}.`);
    } else if (made.piece === "p" && CENTRE.includes(to)) {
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
    !made.captured &&
    !after.isCheck() &&
    made.piece !== "k" &&
    hasLegalCapture(before, opponent, from)
  ) {
    sentences.push(`The ${pieceName} on ${from} was attacked before this move.`);
  }

  const centreAttacked: Square[] = [];
  const enemyAttacked: string[] = [];
  const attacksFromTo = (square: Square) =>
    after.attackers(square, moverColor).includes(to);
  for (const file of "abcdefgh") {
    for (let rank = 1; rank <= 8; rank += 1) {
      const square = `${file}${rank}` as Square;
      const piece = after.get(square);
      if (!piece) {
        if (CENTRE.includes(square) && attacksFromTo(square)) {
          centreAttacked.push(square);
        }
      } else if (piece.color === opponent && attacksFromTo(square)) {
        enemyAttacked.push(`${PIECE_NAMES[piece.type]} on ${square}`);
      }
    }
  }
  const clauses: string[] = [];
  if (centreAttacked.length > 0) clauses.push(`controls ${joinList(centreAttacked)}`);
  if (enemyAttacked.length > 0) clauses.push(`attacks the ${joinList(enemyAttacked)}`);
  if (clauses.length > 0) sentences.push(`It ${joinList(clauses)}.`);

  if (after.isCheck()) {
    sentences.push(
      after.isCheckmate() ? "It gives checkmate." : "It gives check.",
    );
  }

  return sentences.join(" ");
}
