import type { Card } from "./types";

export const INITIAL_EASE = 2.5;
export const MIN_EASE = 1.3;
export const EASE_PENALTY = 0.2;
/** One pass multiplies the interval by at most one normal ease step, however late it is. */
export const MAX_PASS_GROWTH_FACTOR = INITIAL_EASE;
export const MASTERED_INTERVAL_DAYS = 21;

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** True when `value` is a real calendar date in YYYY-MM-DD form. */
export function isIsoDate(value: string): boolean {
  const match = ISO_DATE_PATTERN.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function parseIsoDate(iso: string): Date {
  if (!isIsoDate(iso)) {
    throw new Error(`Invalid ISO date: ${iso}`);
  }
  const match = ISO_DATE_PATTERN.exec(iso);
  if (!match) {
    throw new Error(`Invalid ISO date: ${iso}`);
  }
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

function formatUtcDate(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

/** Local calendar day of `now` as YYYY-MM-DD (the user's "today"). */
export function todayISO(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

/** Adds calendar days to an ISO date using UTC arithmetic (no DST surprises). */
export function addDays(iso: string, days: number): string {
  const date = parseIsoDate(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return formatUtcDate(date);
}

export function newCard(lineId: string, today: string): Card {
  return {
    lineId,
    ease: INITIAL_EASE,
    intervalDays: 0,
    reps: 0,
    due: today,
    lapses: 0,
  };
}

export function isMastered(card: Card): boolean {
  return card.intervalDays >= MASTERED_INTERVAL_DAYS;
}

export function isDue(card: Card, today: string): boolean {
  return card.due <= today;
}

/**
 * SM-2 style grading.
 *
 * Pass: the interval grows 1 day, then 3 days, then interval × ease (capped at one
 * normal step, even for a very overdue review); ease is unchanged. A position that
 * already passed today does not grow again.
 * Fail: interval resets to 0 (due today), reps reset to 0, lapses increments and ease
 * drops by 0.2 down to a floor of 1.3.
 */
export function grade(
  card: Card,
  passed: boolean,
  today: string,
  alreadyPassedToday = false,
): Card {
  if (passed && alreadyPassedToday) {
    return { ...card };
  }
  if (!passed) {
    const ease = Math.max(MIN_EASE, Math.round((card.ease - EASE_PENALTY) * 100) / 100);
    return {
      ...card,
      ease,
      intervalDays: 0,
      reps: 0,
      due: today,
      lapses: card.lapses + 1,
    };
  }

  const reps = card.reps + 1;
  let intervalDays: number;
  if (reps === 1) {
    intervalDays = 1;
  } else if (reps === 2) {
    intervalDays = 3;
  } else {
    intervalDays = Math.max(
      1,
      Math.round(card.intervalDays * Math.min(card.ease, MAX_PASS_GROWTH_FACTOR)),
    );
  }

  // A clean pass slowly earns back ease lost to lapses (never above the starting ease).
  const ease = Math.min(INITIAL_EASE, Math.round((card.ease + EASE_RECOVERY) * 100) / 100);

  return {
    ...card,
    ease,
    reps,
    intervalDays,
    due: addDays(today, intervalDays + fuzzDays(card.lineId, reps, intervalDays)),
  };
}

export const EASE_RECOVERY = 0.05;
export const FUZZ_MIN_INTERVAL_DAYS = 14;
export const FUZZ_FRACTION = 0.1;

/**
 * Spreads long intervals by up to +/-10% so cards learned together do not all fall due on one
 * day. Deterministic (hash of the card id and rep count): the same review always lands on the
 * same day, and the stored interval itself is never fuzzed.
 */
export function fuzzDays(lineId: string, reps: number, intervalDays: number): number {
  if (intervalDays < FUZZ_MIN_INTERVAL_DAYS) {
    return 0;
  }
  let hash = 2166136261;
  const key = `${lineId}#${reps}`;
  for (let index = 0; index < key.length; index += 1) {
    hash = Math.imul(hash ^ key.charCodeAt(index), 16777619) >>> 0;
  }
  const span = Math.max(1, Math.round(intervalDays * FUZZ_FRACTION));
  return (hash % (2 * span + 1)) - span;
}
