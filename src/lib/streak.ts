import type { Streak } from "./types";

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export function emptyStreak(): Streak {
  return { current: 0, longest: 0, lastReviewDate: null };
}

function dayNumber(iso: string): number {
  const match = ISO_DATE_PATTERN.exec(iso);
  if (!match) {
    throw new Error(`Invalid ISO date: ${iso}`);
  }
  return Math.floor(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / MS_PER_DAY,
  );
}

/** Whole days from `earlier` to `later` (negative when `later` is earlier). */
export function daysBetween(earlier: string, later: string): number {
  return dayNumber(later) - dayNumber(earlier);
}

/**
 * Records a completed review on `reviewDate`.
 *
 * Several reviews on the same day count once. A review on the day after the last
 * counted day extends the streak; a longer gap starts a new streak at 1. Out-of-order
 * dates are ignored.
 */
export function updateStreak(streak: Streak, reviewDate: string): Streak {
  if (!streak.lastReviewDate) {
    return {
      current: 1,
      longest: Math.max(streak.longest, 1),
      lastReviewDate: reviewDate,
    };
  }

  const gap = daysBetween(streak.lastReviewDate, reviewDate);
  if (gap === 0 || gap < 0) {
    return streak;
  }
  if (gap === 1) {
    const current = streak.current + 1;
    return {
      current,
      longest: Math.max(streak.longest, current),
      lastReviewDate: reviewDate,
    };
  }
  return {
    current: 1,
    longest: Math.max(streak.longest, 1),
    lastReviewDate: reviewDate,
  };
}

/**
 * Streak to display on `today`. Yesterday's streak is still alive until today ends,
 * but once a full day has been missed it resets to 0. A last review date in the
 * future (for example, imported from a device whose clock is ahead) is treated as
 * today so the exported streak stays intact until a day is genuinely missed.
 */
export function activeStreak(streak: Streak, today: string): number {
  if (!streak.lastReviewDate) {
    return 0;
  }
  const gap = daysBetween(streak.lastReviewDate, today);
  return gap <= 1 ? streak.current : 0;
}
