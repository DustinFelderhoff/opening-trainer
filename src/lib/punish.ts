import { Chess, type Color, type PieceSymbol, type Square } from "chess.js";
import { generatePuzzleIdea } from "./puzzleIdea";
import { computeThreatModel } from "./threats";

/**
 * Plain-language "how to capitalize" lines for an opponent's mistake. Every
 * sentence is derived from the position and the winning line with chess.js
 * facts (loose pieces, captures, material, mate). Pure, lazy-only, no engine
 * words. Lines stay within the 110-character explanation cap.
 */
export interface PunishInput {
  /** Position with the opponent to move, before their move. */
  fenBefore?: string;
  /**
   * Position after their move, when the earlier one is not known. The slip
   * line then names any unprotected piece without claiming what caused it.
   */
  fenAfter?: string;
  /** The opponent's move, SAN or UCI. */
  opponentMove: string;
  /** The winning line after that move, UCI, the learner's move first. */
  line: string[];
}

export interface PunishFacts {
  /** Shown before the move: a fixed phrase that never names a move or square. */
  idea: string;
  /** What the opponent's move left open, or null when nothing simple applies. */
  slip: string | null;
  /** How the winning move works, or null. */
  how: string | null;
  /** What the main line wins, or null. */
  win: string | null;
  /** slip, how, win without the empty ones. */
  after: string[];
}

const NAME: Record<PieceSymbol, string> = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
};
const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const MAX_LINE_PLIES = 6;
const CAP = 110;

const EMPTY: PunishFacts = { idea: "", slip: null, how: null, win: null, after: [] };

function other(color: Color): Color {
  return color === "w" ? "b" : "w";
}

function playMove(chess: Chess, move: string) {
  if (/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move)) {
    return chess.move({
      from: move.slice(0, 2),
      to: move.slice(2, 4),
      ...(move.length > 4 ? { promotion: move[4] } : {}),
    });
  }
  return chess.move(move);
}

/** Pieces of `color` that are attacked and have no defender (pseudo-legal, pins ignored). */
function loosePieces(chess: Chess, color: Color) {
  const out: Array<{ square: Square; type: PieceSymbol }> = [];
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell || cell.color !== color || cell.type === "k") continue;
      const attacked = chess.attackers(cell.square, other(color)).length > 0;
      if (!attacked) continue;
      const defended =
        chess.attackers(cell.square, color).filter((s) => s !== cell.square).length > 0;
      if (!defended) out.push({ square: cell.square, type: cell.type });
    }
  }
  return out;
}

function material(chess: Chess, color: Color): number {
  let total = 0;
  for (const row of chess.board()) {
    for (const cell of row) if (cell && cell.color === color) total += VALUE[cell.type];
  }
  return total;
}

function winPhrase(gain: number): string | null {
  if (gain >= 9) return "a queen";
  if (gain >= 5) return "a rook";
  if (gain >= 3) return "a piece";
  if (gain >= 1) return gain === 1 ? "a pawn" : "material";
  return null;
}

function fit(text: string | null): string | null {
  return text && text.length <= CAP ? text : null;
}

/** Plain facts about an opponent's mistake and how to take advantage of it. Never throws. */
export function explainPunish(input: PunishInput): PunishFacts {
  try {
    let mover: Color;
    let looseBefore: Array<{ square: Square; type: PieceSymbol }> = [];
    let playedTo: string;
    let afterFen: string;
    if (input.fenBefore) {
      const before = new Chess(input.fenBefore);
      mover = before.turn();
      looseBefore = loosePieces(before, mover);
      playedTo = playMove(before, input.opponentMove).to;
      afterFen = before.fen();
    } else if (input.fenAfter) {
      const given = new Chess(input.fenAfter);
      mover = other(given.turn());
      afterFen = given.fen();
      playedTo = /^[a-h][1-8][a-h][1-8]/.test(input.opponentMove)
        ? input.opponentMove.slice(2, 4)
        : "";
    } else {
      return { ...EMPTY };
    }
    const learner = other(mover);
    const afterBlack = new Chess(afterFen);

    // What the opponent's move left open: a piece that is now attacked with no defender.
    const wasLoose = new Set(looseBefore.map((p) => p.square));
    const fresh = loosePieces(afterBlack, mover)
      .filter((p) => !wasLoose.has(p.square))
      .sort((a, b) => VALUE[b.type] - VALUE[a.type] || (a.square < b.square ? -1 : 1))[0];
    let slip: string | null = null;
    if (fresh) {
      const known = Boolean(input.fenBefore);
      slip =
        fresh.square === playedTo || !known
          ? `Black's ${NAME[fresh.type]} on ${fresh.square} is unprotected.`
          : `Black's move left the ${NAME[fresh.type]} on ${fresh.square} unprotected.`;
    }

    const idea = generatePuzzleIdea({
      fen: afterFen,
      solverColor: learner === "w" ? "white" : "black",
      solution: input.line,
    });

    // Play the line to count what it wins and to describe the first move.
    const line = input.line.slice(0, MAX_LINE_PLIES);
    const run = new Chess(afterFen);
    const startDiff = material(run, learner) - material(run, other(learner));
    let first: ReturnType<typeof run.move> | null = null;
    let afterFirstFen = afterFen;
    let played_ok = 0;
    for (const uci of line) {
      try {
        const move = playMove(run, uci);
        if (!first) {
          first = move;
          afterFirstFen = run.fen();
        }
        played_ok += 1;
      } catch {
        break;
      }
    }
    if (!first) return { ...EMPTY, idea, slip: fit(slip), after: slip ? [slip] : [] };

    let how: string | null;
    if (first.captured) {
      how = `Take the ${NAME[first.captured]} with ${first.san}.`;
    } else {
      const model = computeThreatModel({
        fen: afterFirstFen,
        lastMove: { from: first.from, to: first.to, san: first.san },
      });
      how =
        model && !model.caption.endsWith("attacks no piece.")
          ? model.caption
          : `Play ${first.san}.`;
    }

    let win: string | null = null;
    if (run.isCheckmate()) {
      win = "The main line ends in checkmate.";
    } else if (played_ok >= 1) {
      const gain = material(run, learner) - material(run, other(learner)) - startDiff;
      const what = winPhrase(gain);
      if (what) win = `In the main line you win ${what}.`;
    }

    const facts: PunishFacts = {
      idea,
      slip: fit(slip),
      how: fit(how),
      win: fit(win),
      after: [],
    };
    facts.after = [facts.slip, facts.how, facts.win].filter((s): s is string => Boolean(s));
    return facts;
  } catch {
    return { ...EMPTY };
  }
}
