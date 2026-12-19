export type Color = "white" | "black";

export interface OpeningLine {
  id: string;
  name: string;
  eco: string;
  color: Color;
  /** Complete SAN move list from the standard start position, White first. */
  moves: string[];
}

export interface Repertoire {
  source: string;
  generated: string;
  openings: OpeningLine[];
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
}

export interface Streak {
  current: number;
  longest: number;
  lastReviewDate: string | null;
}

export interface ProgressData {
  cards: Record<string, Card>;
  reviews: ReviewEntry[];
  streak: Streak;
  /** lineId -> local calendar day (YYYY-MM-DD) the line was first introduced. */
  introduced: Record<string, string>;
}
