/**
 * Activity capture: what the learner did, kept small and bounded.
 *
 *   events         raw, one per finished position, deleted after RETENTION_DAYS
 *   positionStats  per-position counters, permanent (weak spots survive pruning)
 *   rollups        one record per day, permanent
 *   milestones     permanent, fixed ids (no repeats)
 *
 * Everything here is pure; `store.ts` does the IndexedDB work.
 */

export const RETENTION_DAYS = 30;
/** A weak position leaves the list after this many clean passes in a row. */
export const CLEAN_PASSES_TO_CLEAR = 3;
export const MAX_WRONG_MOVES = 3;

export interface ActivityEvent {
  /** `<day>-<time36>-<random>`: sorts by day, so a day range is a primary-key range. */
  id: string;
  /** Local calendar day, YYYY-MM-DD. */
  day: string;
  /** UTC milliseconds. */
  ts: number;
  kind: string;
  /** Schema version of `data` for this kind. */
  v: number;
  /** Position key (the card id, e.g. "pirc:x-1a2b3c4d") or null. */
  subject: string | null;
  data: Record<string, unknown>;
}

// --- Kind registry ------------------------------------------------------------------------

export interface KindSpec {
  v: number;
  validate(data: Record<string, unknown>): boolean;
}

export type PositionOutcome = "pass" | "miss" | "hint";
export type PositionMode = "session" | "practice";

export interface PositionAttemptData {
  outcome: PositionOutcome;
  /** SAN of the wrong move, for a miss. */
  wrong?: string;
  mode: PositionMode;
}

export const POSITION_ATTEMPT = "position.attempt";

/** One finished puzzle. The subject is the puzzle id, not a position. */
export interface PuzzleAttemptData {
  solved: boolean;
  firstTry: boolean;
  attempts: number;
}

export const PUZZLE_ATTEMPT = "puzzle.attempt";

/** Adding a feature's activity is one entry here; storage, pruning and export do not change. */
export const KIND_REGISTRY: Record<string, KindSpec> = {
  [POSITION_ATTEMPT]: {
    v: 1,
    validate: (data) =>
      (data.outcome === "pass" || data.outcome === "miss" || data.outcome === "hint") &&
      (data.mode === "session" || data.mode === "practice") &&
      (data.wrong === undefined || typeof data.wrong === "string"),
  },
};

KIND_REGISTRY[PUZZLE_ATTEMPT] = {
  v: 1,
  validate: (data) =>
    typeof data.solved === "boolean" &&
    typeof data.firstTry === "boolean" &&
    typeof data.attempts === "number" &&
    Number.isInteger(data.attempts) &&
    data.attempts >= 1,
};

export function isKnownKind(kind: string): boolean {
  return Object.prototype.hasOwnProperty.call(KIND_REGISTRY, kind);
}

// --- Dates --------------------------------------------------------------------------------

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isDay(value: unknown): value is string {
  return typeof value === "string" && DAY_PATTERN.test(value);
}

/** Subtracts calendar days from a YYYY-MM-DD string (UTC arithmetic, no DST drift). */
export function daysBefore(day: string, days: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

/** A day in the future (bad clock) is clamped to today so it can never outlive pruning. */
export function clampDay(day: string, today: string): string {
  return day > today ? today : day;
}

// --- Events -------------------------------------------------------------------------------

export function makeEventId(day: string, ts: number, random: () => number = Math.random): string {
  const tail = Math.floor(random() * 36 ** 4)
    .toString(36)
    .padStart(4, "0");
  return `${day}-${ts.toString(36)}-${tail}`;
}

export function makeEvent(
  kind: string,
  subject: string | null,
  data: Record<string, unknown>,
  today: string,
  now: number = Date.now(),
  random?: () => number,
): ActivityEvent | null {
  const spec = KIND_REGISTRY[kind];
  if (!spec || !spec.validate(data)) return null;
  return { id: makeEventId(today, now, random), day: today, ts: now, kind, v: spec.v, subject, data };
}

// --- Per-position counters ----------------------------------------------------------------

export interface WrongMove {
  san: string;
  n: number;
}

export interface PositionStats {
  /** The card id, e.g. "pirc:x-1a2b3c4d". Position ids are hashes of the board position. */
  key: string;
  attempts: number;
  passes: number;
  misses: number;
  hints: number;
  firstDay: string;
  lastDay: string;
  /** Last day the learner missed or needed a hint; null if never. */
  lastMissDay: string | null;
  /** Clean passes in a row since the last miss or hint. */
  cleanSince: number;
  /** Last local day a session attempt was evaluated (additive; older rows may omit it). */
  lastSessionDay?: string | null;
  /** The wrong moves played most often, at most MAX_WRONG_MOVES. */
  wrong: WrongMove[];
}

export function emptyStats(key: string, day: string): PositionStats {
  return {
    key,
    attempts: 0,
    passes: 0,
    misses: 0,
    hints: 0,
    firstDay: day,
    lastDay: day,
    lastMissDay: null,
    cleanSince: 0,
    lastSessionDay: null,
    wrong: [],
  };
}

export function applyAttempt(
  stats: PositionStats,
  event: ActivityEvent,
): PositionStats {
  const data = event.data as unknown as PositionAttemptData;
  const next: PositionStats = {
    ...stats,
    attempts: stats.attempts + 1,
    lastDay: event.day > stats.lastDay ? event.day : stats.lastDay,
    firstDay: event.day < stats.firstDay ? event.day : stats.firstDay,
    wrong: stats.wrong,
  };
  if (data.outcome === "pass") {
    next.passes += 1;
    // Only a paying session pass (first session attempt of the local day) counts
    // toward clearing a weak spot; practice/replays never advance it.
    const firstSessionToday =
      data.mode === "session" && stats.lastSessionDay !== event.day;
    if (data.mode === "session") next.lastSessionDay = event.day;
    if (firstSessionToday && next.lastMissDay !== null) next.cleanSince += 1;
    return next;
  }
  next.cleanSince = 0;
  next.lastMissDay = event.day;
  if (data.mode === "session") next.lastSessionDay = event.day;
  if (data.outcome === "hint") {
    next.hints += 1;
    return next;
  }
  next.misses += 1;
  if (data.wrong) {
    const wrong = stats.wrong.map((entry) => ({ ...entry }));
    const found = wrong.find((entry) => entry.san === data.wrong);
    if (found) found.n += 1;
    else wrong.push({ san: data.wrong, n: 1 });
    wrong.sort((a, b) => b.n - a.n);
    next.wrong = wrong.slice(0, MAX_WRONG_MOVES);
  }
  return next;
}

/** Weak until three clean passes in a row after the last miss or hint. */
export function isWeak(stats: PositionStats): boolean {
  return stats.lastMissDay !== null && stats.cleanSince < CLEAN_PASSES_TO_CLEAR;
}

/** Most recently missed first, then most misses. */
export function rankWeak(all: PositionStats[]): PositionStats[] {
  return all
    .filter(isWeak)
    .sort(
      (a, b) =>
        (b.lastMissDay ?? "").localeCompare(a.lastMissDay ?? "") ||
        b.misses + b.hints - (a.misses + a.hints),
    );
}

// --- Daily rollup -------------------------------------------------------------------------

export interface DayRollup {
  key: string;
  day: string;
  attempts: number;
  passes: number;
  misses: number;
  hints: number;
  /** Positions practised for the first time that day. */
  newPositions: number;
  /** Puzzles finished that day, and how many were solved first try (absent in older records). */
  puzzles?: number;
  puzzlesFirstTry?: number;
}

export const dayRollupKey = (day: string) => `day:${day}`;

export function emptyDayRollup(day: string): DayRollup {
  return { key: dayRollupKey(day), day, attempts: 0, passes: 0, misses: 0, hints: 0, newPositions: 0 };
}

export function applyPuzzleToDay(roll: DayRollup, event: ActivityEvent): DayRollup {
  const data = event.data as unknown as PuzzleAttemptData;
  return {
    ...roll,
    puzzles: (roll.puzzles ?? 0) + 1,
    puzzlesFirstTry: (roll.puzzlesFirstTry ?? 0) + (data.solved && data.firstTry ? 1 : 0),
  };
}

export function applyToDay(roll: DayRollup, event: ActivityEvent, firstTime: boolean): DayRollup {
  const data = event.data as unknown as PositionAttemptData;
  return {
    ...roll,
    attempts: roll.attempts + 1,
    passes: roll.passes + (data.outcome === "pass" ? 1 : 0),
    misses: roll.misses + (data.outcome === "miss" ? 1 : 0),
    hints: roll.hints + (data.outcome === "hint" ? 1 : 0),
    newPositions: roll.newPositions + (firstTime ? 1 : 0),
  };
}
