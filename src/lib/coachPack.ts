import { Chess } from "chess.js";
import type { PuzzleRecord } from "./codec";
import type { ProgressData } from "./types";

export interface CoachPuzzleSource {
  username: string;
  gameUrl: string;
  gameDate: string;
  ply: number;
  moveNumber: number;
  color: "white" | "black";
  opponent: string;
  opponentRating: number | null;
  openingEco: string | null;
  openingName: string | null;
  playedSan: string;
  playedUci: string;
  classification: string;
  winPctLoss: number;
  cpLoss: number | null;
  evalBefore: unknown;
  evalAfter: unknown;
  bestMoveSan: string | null;
  result: string;
}

export type CrushPhase = "opening" | "middlegame" | "endgame";

export const CRUSH_PHASES: readonly CrushPhase[] = [
  "opening",
  "middlegame",
  "endgame",
];

export interface CoachPuzzle {
  id: string;
  type: "personal_puzzle" | "crush_puzzle";
  title: string;
  fen: string;
  sideToMove: "white" | "black";
  /** Phase of the mistake being punished. Optional for older crush puzzles. */
  phase?: CrushPhase;
  solutionSan: string[];
  solutionUci: string[];
  bestMove: { san: string; uci: string };
  motifTags: string[];
  motifEvidence: string[];
  evaluation: {
    bestForMover: { winPct: number; cp?: number; mate?: number };
    secondForMover: { winPct: number; cp?: number; mate?: number };
    gapWinPct: number;
    gapCp: number | null;
    multipv: number;
    depth: number;
    secondBestMoveSan: string;
  };
  source: CoachPuzzleSource;
}

export interface CoachOpeningCard {
  id: string;
  type: "opening_deviation";
  title: string;
  opening: { family: string; color: "white" | "black" };
  fen: string;
  sideToMove: "white" | "black";
  moveNumber: number;
  prefixSan: string[];
  acceptableMoves: string[];
  bookMove: string;
  candidateLines: Array<{
    san: string;
    lineIds: string[];
    endorsement: number;
    lineName: string | null;
  }>;
  sources: Array<{
    gameUrl: string;
    gameDate?: string;
    ply: number;
    playedSan: string;
    playedUci?: string;
    classification?: string;
    winPctLoss?: number;
    cpLoss?: number;
    bestMoveSan?: string | null;
    result?: string;
  }>;
  sourceCount: number;
  deviationStats?: unknown;
}

export type CoachEvalWhite =
  | { kind: "cp"; cp: number }
  | { kind: "mate"; mate: number }
  | { kind: "terminal"; winner: "white" | "black" | "draw" };

export const COACH_MOVE_CLASSIFICATIONS = [
  "ok",
  "inaccuracy",
  "mistake",
  "blunder",
] as const;

export type CoachMoveClassification = (typeof COACH_MOVE_CLASSIFICATIONS)[number];

export type CoachVerdict =
  | "best"
  | "excellent"
  | "good"
  | "inaccuracy"
  | "mistake"
  | "blunder";
export type CoachMissed = "win" | "mate";

export interface CoachKeyMoment {
  ply: number;
  grade: CoachVerdict | null;
  missed: CoachMissed | null;
  byUser: boolean;
}

export interface CoachGameReviewMove {
  ply: number;
  san: string;
  uci: string;
  byUser: boolean;
  classification: CoachMoveClassification;
  winPctLoss: number;
  cpLoss: number | null;
  evalAfter: CoachEvalWhite;
  winPctWhiteAfter: number;
  bestMoveSan: string | null;
  bestMoveUci: string | null;
  pvSan: string[];
  motifs?: string[];
  grade?: CoachVerdict | null;
  missed?: CoachMissed | null;
  replySan?: string | null;
  why?: string | null;
}

export interface CoachGameReview {
  version?: 2;
  startEval: CoachEvalWhite;
  startWinPctWhite: number;
  moves: CoachGameReviewMove[];
  keyMoments?: CoachKeyMoment[];
  accuracy: {
    user: number | null;
    opponent: number | null;
  };
}

export interface CoachGame {
  id: string;
  url: string;
  date: string;
  timeClass: string | null;
  timeControl: string | null;
  rated: boolean | null;
  userColor: "white" | "black";
  user: { username: string; rating: number | null };
  opponent: { username: string; rating: number | null };
  result: "win" | "draw" | "loss";
  termination: string | null;
  opening: { ecoCode: string | null; ecoName: string | null };
  family: string | null;
  plyCount: number;
  userMoves: number;
  counts: { inaccuracy: number; mistake: number; blunder: number };
  totalWinPctLoss: number;
  avgWinPctLossPerUserMove: number;
  repertoire: unknown;
  /** Compact per-move review for offline game review. Absent in older packs. */
  review?: CoachGameReview;
}

export interface CoachPack {
  schema: "coach-pack";
  schemaVersion: 1;
  generatedAt: string;
  username: string;
  visibility: string;
  source: {
    api: string;
    gamesAnalysed: number;
    requestedGames: number;
    requestedPerColor?: number;
    months: string[];
    sampleNote: string;
  };
  analysisSettings: {
    engine: string;
    mainPassDepth: number;
    mainPassMultiPv: number;
    puzzlePassDepth: number;
    puzzlePassMultiPv: number;
    [key: string]: unknown;
  };
  planPath?: string | null;
  /**
   * URLs of games that dropped out of the 100-game window but whose puzzles or
   * opening cards are still kept. Lets a puzzle point at a game the pack no longer lists.
   */
  retiredGameUrls?: string[];
  games: CoachGame[];
  puzzles: CoachPuzzle[];
  crushPuzzles?: CoachPuzzle[];
  openingCards: CoachOpeningCard[];
  repertoireDeviations?: {
    user: unknown[];
    opponent: unknown[];
  };
  patterns: {
    totals: {
      games: number;
      userMoves: number;
      inaccuracies: number;
      mistakes: number;
      blunders: number;
      classified: number;
      totalWinPctLoss: number;
      avgWinPctLossPerUserMove: number;
      results: { win: number; draw: number; loss: number };
      perGame?: Record<string, number>;
      [key: string]: unknown;
    };
    byColor?: Record<string, unknown>;
    byPhase?: Record<string, unknown>;
    byMotif?: Record<
      string,
      {
        count: number;
        games: number;
        recurring: boolean;
        examples: Array<Record<string, unknown>>;
      }
    >;
    byOpeningFamily?: Array<Record<string, unknown>>;
    byTimeClass?: Array<Record<string, unknown>>;
    byMoveNumberBand?: Record<string, unknown>;
    clock?: Record<string, unknown>;
    repertoire?: Record<string, unknown>;
    recurringThreshold?: { minEvents: number; minDistinctGames: number };
  };
}

function isValidFen(fen: unknown): fen is string {
  if (typeof fen !== "string") return false;
  try {
    new Chess(fen);
    return true;
  } catch {
    return false;
  }
}

export interface CoachPackIds {
  id?: string;
  username?: string;
  puzzles?: Array<{ id: string }> | null;
  openingCards?: Array<{ id: string }> | null;
}

/** Personal puzzle ids that are new (no card yet) or due on/before `today`. */
export function dueCoachPuzzleIds(
  pack: CoachPackIds | null | undefined,
  progress: Pick<ProgressData, "cards">,
  today: string,
): string[] {
  if (!pack) return [];
  const out: string[] = [];
  for (const puzzle of pack.puzzles ?? []) {
    const card = progress.cards[puzzle.id];
    if (!card || card.due <= today) out.push(puzzle.id);
  }
  return out.sort();
}

/** Opening-deviation card ids that are new (no card yet) or due on/before `today`. */
export function dueCoachOpeningCardIds(
  pack: CoachPackIds | null | undefined,
  progress: Pick<ProgressData, "cards">,
  today: string,
): string[] {
  if (!pack) return [];
  const out: string[] = [];
  for (const card of pack.openingCards ?? []) {
    const record = progress.cards[card.id];
    if (!record || record.due <= today) out.push(card.id);
  }
  return out.sort();
}

/** RUN-1 status line derived only from the stored pack. */
export function coachPackStatusLine(pack: CoachPack): string {
  const depth = pack.analysisSettings?.mainPassDepth ?? 14;
  const date =
    typeof pack.generatedAt === "string" && pack.generatedAt.length > 0
      ? pack.generatedAt.slice(0, 10)
      : "unknown date";
  const games = pack.source?.gamesAnalysed ?? pack.games?.length ?? 0;
  const puzzles = pack.puzzles?.length ?? 0;
  const cards = pack.openingCards?.length ?? 0;
  const crush = pack.crushPuzzles?.length ?? 0;
  return `Last analysed ${date} · ${games} games · Stockfish 17.1 lite-single at depth ${depth} · ${puzzles} puzzles · ${crush} crush puzzles · ${cards} opening cards`;
}

export interface MappedCoachPuzzle {
  puzzle: CoachPuzzle;
  record: PuzzleRecord;
}

function mapCoachPuzzleList(puzzles: CoachPuzzle[] | undefined): MappedCoachPuzzle[] {
  const out: MappedCoachPuzzle[] = [];
  for (const puzzle of puzzles ?? []) {
    try {
      if (
        !isValidFen(puzzle.fen) ||
        !Array.isArray(puzzle.solutionUci) ||
        puzzle.solutionUci.length === 0
      ) {
        console.warn(`Skipping coach puzzle ${puzzle.id}: invalid data.`);
        continue;
      }
      const chess = new Chess(puzzle.fen);
      for (const uci of puzzle.solutionUci) {
        if (typeof uci !== "string" || uci.length < 4) throw new Error("bad move");
        const mv = chess.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          ...(uci.length > 4 ? { promotion: uci[4].toLowerCase() } : {}),
        });
        if (!mv) throw new Error("illegal move");
      }
      out.push({
        puzzle,
        record: {
          id: puzzle.id,
          fen: puzzle.fen,
          moves: [...puzzle.solutionUci],
          rating: null,
          ratingKind: "none",
          band: null,
          focus: "own-game",
          themes: [...(puzzle.motifTags ?? [])],
          source: "coach-pack",
          sourceId: puzzle.id,
          setup: null,
        },
      });
    } catch (error) {
      console.warn(`Skipping coach puzzle ${puzzle.id}:`, error);
    }
  }
  return out;
}

/** Maps pack.puzzles[] into the runtime PuzzleRecord shape, skipping invalid entries. */
export function mapCoachPackPuzzles(pack: CoachPack | null): MappedCoachPuzzle[] {
  return mapCoachPuzzleList(pack?.puzzles);
}

/** Maps pack.crushPuzzles[] (punish opponent mistakes) into PuzzleRecord shape. */
export function mapCoachPackCrushPuzzles(pack: CoachPack | null): MappedCoachPuzzle[] {
  return mapCoachPuzzleList(pack?.crushPuzzles);
}

export function mapOpeningCards(
  pack: CoachPack | null,
): Array<{ card: CoachOpeningCard; valid: boolean }> {
  if (!pack) return [];
  const out: Array<{ card: CoachOpeningCard; valid: boolean }> = [];
  for (const card of pack.openingCards ?? []) {
    let valid = false;
    try {
      valid =
        isValidFen(card.fen) &&
        Array.isArray(card.acceptableMoves) &&
        card.acceptableMoves.length > 0 &&
        new Chess(card.fen) !== null &&
        card.acceptableMoves.every((san) => {
          try {
            new Chess(card.fen).move(san);
            return true;
          } catch {
            return false;
          }
        });
    } catch {
      valid = false;
    }
    if (!valid) console.warn(`Skipping opening card ${card.id}: invalid data.`);
    out.push({ card, valid });
  }
  return out;
}
