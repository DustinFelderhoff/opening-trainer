import { Chess } from "chess.js";
import type { BranchRun } from "./branchDrill";
import type { CoachPack } from "./coachPack";
import type { LondonTree } from "./londonContent";
import { resolveLondonNodeId } from "./londonAliases";
import { fenAfterMove } from "./londonTree";
import { generatePuzzleIdea } from "./puzzleIdea";
import { LONDON_SPEC, contentBase, type OpeningSide, type OpeningSpec } from "./openingSpec";

/** Prefix of scenario ids that are real opponent mistakes, not tree paths. */
export const MISTAKE_PREFIX = "mistake:";

/** A mistake an opponent made against you in an opening, ready to punish. */
export interface MistakeScenario {
  /** `mistake:<puzzle id>` for your games, `mistake:book:<node>:<move>` for common ones. */
  id: string;
  /** From your own games, or a common mistake at a book position. */
  kind: "game" | "book";
  /** Position before their move, when known (common mistakes). */
  fenBefore?: string;
  /** Position after their mistake, you to move. */
  fen: string;
  /** Your winning line, then their replies, UCI. */
  solutionUci: string[];
  opponentSan: string;
  opponentUci: string;
  /** Your move number at that point. */
  moveNumber: number;
  /** Fixed hint that never names a move or square. */
  idea: string;
}

export function isMistakeId(id: string): boolean {
  return id.startsWith(MISTAKE_PREFIX);
}

const UCI_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

/**
 * Opening-phase mistakes your opponents made in your White games, taken from
 * the stored coach pack's crush puzzles. Invalid entries are skipped.
 */
export function mistakesFromPack(
  pack: CoachPack | null | undefined,
  side: OpeningSide = "white",
): MistakeScenario[] {
  const out: MistakeScenario[] = [];
  for (const puzzle of pack?.crushPuzzles ?? []) {
    try {
      if (puzzle.sideToMove !== side || puzzle.phase !== "opening") continue;
      const opponentUci = puzzle.source?.playedUci;
      const opponentSan = puzzle.source?.playedSan;
      if (typeof opponentUci !== "string" || !UCI_RE.test(opponentUci)) continue;
      if (typeof opponentSan !== "string" || opponentSan.length === 0) continue;
      const line = puzzle.solutionUci;
      if (!Array.isArray(line) || line.length === 0 || !line.every((m) => UCI_RE.test(m))) {
        continue;
      }
      const chess = new Chess(puzzle.fen);
      for (const uci of line) {
        chess.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          ...(uci.length > 4 ? { promotion: uci[4] } : {}),
        });
      }
      out.push({
        id: `${MISTAKE_PREFIX}${puzzle.id}`,
        kind: "game",
        fen: puzzle.fen,
        solutionUci: [...line],
        opponentSan,
        opponentUci,
        moveNumber: Math.max(2, Math.round(puzzle.source.moveNumber) || 2),
        idea: generatePuzzleIdea({ fen: puzzle.fen, solverColor: side, solution: line }),
      });
    } catch {
      // Skip a puzzle that does not replay.
    }
  }
  return out;
}

/** Shape of content/london/mistakes: [node id, Black's mistake UCI, winning line UCI, win% given up]. */
export interface BookMistakeData {
  items?: unknown;
}

/**
 * Common mistakes at book positions from the shipped list. Entries whose node
 * is missing from the tree, or whose moves do not replay, are skipped.
 */
export function bookMistakes(
  tree: LondonTree,
  data: BookMistakeData | null | undefined,
  side: OpeningSide = "white",
): MistakeScenario[] {
  const out: MistakeScenario[] = [];
  const items = Array.isArray(data?.items) ? (data!.items as unknown[]) : [];
  for (const item of items) {
    try {
      if (!Array.isArray(item)) continue;
      const [nodeId, blackUci, line, , whiteSan] = item as [
        unknown,
        unknown,
        unknown,
        unknown,
        unknown,
      ];
      if (typeof nodeId !== "string" || typeof blackUci !== "string" || typeof line !== "string") {
        continue;
      }
      // Older ids resolve through the alias table, or by the `<id>~<move>` rename.
      const liveId =
        [nodeId, resolveLondonNodeId(nodeId) ?? nodeId].find((id) => tree.nodes[id]) ??
        Object.keys(tree.nodes).find((id) => id.startsWith(`${nodeId}~`)) ??
        nodeId;
      const node = tree.nodes[liveId];
      if (!node || !UCI_RE.test(blackUci)) continue;
      // The position must still be the one the entry was built for.
      if (typeof whiteSan === "string" && node.correct !== whiteSan) continue;
      const solution = line.split(" ").filter(Boolean);
      if (solution.length === 0 || !solution.every((m) => UCI_RE.test(m))) continue;
      const fenBefore = fenAfterMove(node.fen, node.correct);
      const chess = new Chess(fenBefore);
      const played = chess.move({
        from: blackUci.slice(0, 2),
        to: blackUci.slice(2, 4),
        ...(blackUci.length > 4 ? { promotion: blackUci[4] } : {}),
      });
      const fen = chess.fen();
      for (const uci of solution) {
        chess.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          ...(uci.length > 4 ? { promotion: uci[4] } : {}),
        });
      }
      out.push({
        id: `${MISTAKE_PREFIX}book:${liveId}:${blackUci}`,
        kind: "book",
        fenBefore,
        fen,
        solutionUci: solution,
        opponentSan: played.san,
        opponentUci: blackUci,
        // The opponent's move number: the board number after your book move.
        moveNumber: new Chess(fenBefore).moveNumber(),
        idea: generatePuzzleIdea({ fen, solverColor: side, solution }),
      });
    } catch {
      // Skip an entry that does not replay.
    }
  }
  return out;
}

export function mistakeById(
  mistakes: readonly MistakeScenario[],
  id: string,
): MistakeScenario | null {
  return mistakes.find((mistake) => mistake.id === id) ?? null;
}

/** A run that starts on the position after their mistake, graded by the winning line. */
export function mistakeRun(mistake: MistakeScenario, depth: number): BranchRun {
  return {
    scenarioId: mistake.id,
    step: 0,
    fen: mistake.fen,
    lastMove: {
      from: mistake.opponentUci.slice(0, 2),
      to: mistake.opponentUci.slice(2, 4),
      san: mistake.opponentSan,
    },
    phase: "move",
    missPlayed: null,
    hinted: false,
    graded: true,
    depth,
    // The move you are about to play: one past their number when you are White,
    // the same number when you are Black (Black moves after White on one move number).
    moveNo: mistake.moveNumber + (mistake.fen.split(" ")[1] === "w" ? 1 : 0),
    engine: true,
    lines: [
      {
        uci: mistake.solutionUci[0],
        score: { type: "cp", value: 300 },
        pv: mistake.solutionUci,
      },
    ],
    slip: {
      uci: mistake.opponentUci,
      fenBefore: mistake.fenBefore ?? "",
      fenAfter: mistake.fen,
      idea: mistake.idea,
    },
    punish: null,
  };
}

/** Your opening mistakes from the stored games, then the common ones; never throws. */
export async function loadMistakes(
  tree: LondonTree,
  spec: OpeningSpec = LONDON_SPEC,
): Promise<MistakeScenario[]> {
  let own: MistakeScenario[] = [];
  let common: MistakeScenario[] = [];
  try {
    const { loadStoredCoachPack } = await import("./coachHistory");
    own = mistakesFromPack(await loadStoredCoachPack(), spec.side);
  } catch {
    own = [];
  }
  try {
    const base = typeof document !== "undefined" ? document.baseURI : "http://localhost/";
    const response = await fetch(new URL(`${contentBase(spec)}mistakes`, base).href);
    if (response.ok) {
      common = bookMistakes(tree, (await response.json()) as BookMistakeData, spec.side);
    }
  } catch {
    common = [];
  }
  return [...own, ...common];
}
