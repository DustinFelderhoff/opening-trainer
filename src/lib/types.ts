export type Color = "white" | "black";

export interface OpeningLine {
  id: string;
  name: string;
  eco: string;
  color: Color;
  /** Opening family label (additive; e.g. "London System"). */
  group?: string;
  /** Complete SAN move list from the standard start position, White first. */
  moves: string[];
}

export interface Repertoire {
  source: string;
  generated: string;
  openings: OpeningLine[];
  /** Session-only validated tree legacy ids; [] when the loaded tree has none; never persisted. */
  l?: string[];
}

/** Spaced-repetition card for one repertoire line. */
export interface Card {
  lineId: string;
  ease: number;
  intervalDays: number;
  reps: number;
  /** Local calendar day (YYYY-MM-DD) on which the line is next due. */
  due: string;
  lapses: number;
}

export type ReviewMode = "session" | "practice";

export interface ReviewEntry {
  id: string;
  lineId: string;
  /** Local calendar day (YYYY-MM-DD) of the completed attempt. */
  date: string;
  passed: boolean;
  mode: ReviewMode;
  /** Full timestamp, used only to keep the log in chronological order. */
  timestamp: string;
  /** Optional additive marker for non-line coach reviews. */
  kind?: "coach-puzzle" | "opening-card";
}

export interface Streak {
  current: number;
  longest: number;
  lastReviewDate: string | null;
}

/** Additive grace/rest-day bookkeeping; existing `Streak` shape is unchanged. */
export interface StreakMeta {
  version: 1;
  /** Unspent grace tokens, integer 0..2. */
  graceTokens: number;
  /** ISO week key "YYYY-Www" of the last week a token was granted, or null. */
  lastGraceWeek: string | null;
  /** Dates bridged by spent grace tokens, oldest first, max 30. */
  frozenDates: string[];
  /** Dates auto-kept as Rest Days, oldest first, max 30. */
  autoRestDates: string[];
}

export type BandId =
  | "800-999"
  | "1000-1199"
  | "1200-1399"
  | "1400-1599"
  | "1600-1800";
export type PuzzleSourceId =
  | "lichess-puzzle-db"
  | "lichess-open-masters"
  | "coach-pack";
export type PuzzleFocus =
  | "london"
  | "caro-kann"
  | "middlegame-tactics"
  | "own-game";

export interface PuzzleLogEntry {
  date: string;
  source: PuzzleSourceId;
  rating: number | null;
  band: BandId | null;
  focus: PuzzleFocus;
  solved: boolean;
  firstTrySolved: boolean;
  attempts: number;
  xpAwarded: number;
}

export interface PotdEntry {
  puzzleId: string;
  source: "lichess-puzzle-db" | "lichess-open-masters";
  sourceId: string;
  band: BandId;
  solved: boolean;
  firstTrySolved: boolean;
  attempts: number;
  xpAwarded: number;
}

export interface CheckpointLogEntry {
  date: string;
  firstTry: boolean;
  attempts: number;
}

/** S10: exact per-(band, focus) totals rolled out of the capped detailed log. */
export interface PuzzleLogAggregate {
  attempted: number;
  firstTrySolved: number;
  solved: number;
  xpAwarded: number;
  attempts: number;
}

export interface RewardsData {
  version: 1;
  xp: number;
  xpBySource: {
    /** Legacy sources: carried over, frozen for position attempts. */
    review: number;
    mastery: number;
    puzzle: number;
    streak: number;
    potd: number;
    /** PracticeXP-style sources (absent in older saves -> 0). */
    position: number;
    accuracy: number;
    milestone: number;
    dailyGoal: number;
  };
  granted: Record<string, string>;
  bestInterval: Record<string, number>;
  /** Subject -> last local day a session position attempt was evaluated. */
  positionDay: Record<string, string>;
  /** Last local day the once-per-day goal bonus was paid. */
  dailyGoalDay: string | null;
  streakXpDate: string | null;
  stats: {
    passedReviews: number;
    retainedReviews: number;
    firstTrySolves: number;
    hardSolves: number;
  };
  puzzleLog: Record<string, PuzzleLogEntry>;
  potdLog: Record<string, PotdEntry>;
  checkpointLog: Record<string, CheckpointLogEntry>;
  badges: Record<string, string>;
  /** Rolled-out detailed puzzle entries, keyed by `${band ?? "own-game"}|${focus}`. */
  puzzleAggregates: Record<string, PuzzleLogAggregate>;
  /** Once-only XP ledger: sorted puzzle ids that have ever been attempted. */
  puzzleLedger: string[];
}

export interface ChesscomSnapshot {
  username: string;
  fetchedAt: string;
  rapid: number | null;
  blitz: number | null;
  bullet: number | null;
  daily: number | null;
  tacticsHigh: number | null;
  tacticsLow: number | null;
  startingBand: BandId;
  ruleVersion: 1;
}

export interface ProfileData {
  /** Saved Chess.com username, lowercased, or null when cleared/unset. */
  username: string | null;
  chesscom: ChesscomSnapshot | null;
}

export interface ProgressData {
  cards: Record<string, Card>;
  reviews: ReviewEntry[];
  streak: Streak;
  /** lineId -> local calendar day (YYYY-MM-DD) the line was first introduced. */
  introduced: Record<string, string>;
  rewards?: RewardsData;
  profile?: ProfileData;
  streakMeta?: StreakMeta;
}
