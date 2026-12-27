import { Chess } from "chess.js";
import type { BranchRun } from "./branchDrill";
import type { CoachPack } from "./coachPack";
import { generatePuzzleIdea } from "./puzzleIdea";

/** Prefix of scenario ids that are real opponent mistakes, not tree paths. */
export const MISTAKE_PREFIX = "mistake:";

/** A mistake an opponent made against you in an opening, ready to punish. */
export interface MistakeScenario {
  /** `mistake:<puzzle id>` */
  id: string;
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
export function mistakesFromPack(pack: CoachPack | null | undefined): MistakeScenario[] {
  const out: MistakeScenario[] = [];
  for (const puzzle of pack?.crushPuzzles ?? []) {
    try {
      if (puzzle.sideToMove !== "white" || puzzle.phase !== "opening") continue;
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
        fen: puzzle.fen,
        solutionUci: [...line],
        opponentSan,
        opponentUci,
        moveNumber: Math.max(2, Math.round(puzzle.source.moveNumber) || 2),
        idea: generatePuzzleIdea({ fen: puzzle.fen, solverColor: "white", solution: line }),
      });
    } catch {
      // Skip a puzzle that does not replay.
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
    moveNo: mistake.moveNumber,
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
      fenBefore: "",
      fenAfter: mistake.fen,
      idea: mistake.idea,
    },
    punish: null,
  };
}

/** Loads your opening mistakes from the stored games; never throws. */
export async function loadMistakes(): Promise<MistakeScenario[]> {
  try {
    const { loadStoredCoachPack } = await import("./coachHistory");
    return mistakesFromPack(await loadStoredCoachPack());
  } catch {
    return [];
  }
}
