import { addDays, isIsoDate } from "./srs";
import type { Streak, StreakMeta } from "./types";

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export function emptyStreak(): Streak {
  return { current: 0, longest: 0, lastReviewDate: null };
}

export function emptyStreakMeta(): StreakMeta {
  return {
    version: 1,
    graceTokens: 2,
    lastGraceWeek: null,
    frozenDates: [],
    autoRestDates: [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function keepLast30SortedUnique(dates: string[]): string[] {
  const unique = [...new Set(dates.filter((date) => isIsoDate(date)))].sort();
  return unique.slice(-30);
}

/** Lenient additive sanitiser for grace/rest bookkeeping (STREAK-RULE.md §3). */
export function readStreakMeta(value: unknown): StreakMeta {
  if (!isRecord(value) || value.version !== 1) {
    return emptyStreakMeta();
  }
  const graceTokens =
    typeof value.graceTokens === "number" && Number.isInteger(value.graceTokens)
      ? Math.min(2, Math.max(0, value.graceTokens))
      : 2;
  const lastGraceWeek =
    typeof value.lastGraceWeek === "string" &&
    /^\d{4}-W\d{2}$/.test(value.lastGraceWeek)
      ? value.lastGraceWeek
      : null;
  const frozenDates = Array.isArray(value.frozenDates)
    ? keepLast30SortedUnique(
        value.frozenDates.filter((date): date is string => typeof date === "string"),
      )
    : [];
  const autoRestDates = Array.isArray(value.autoRestDates)
    ? keepLast30SortedUnique(
        value.autoRestDates.filter((date): date is string => typeof date === "string"),
      )
    : [];
  return { version: 1, graceTokens, lastGraceWeek, frozenDates, autoRestDates };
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

/** ISO week key "YYYY-Www" from a local calendar date string. */
export function weekKey(iso: string): string {
  if (!isIsoDate(iso)) {
    throw new Error(`Invalid ISO date: ${iso}`);
  }
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const dayOfWeek = date.getUTCDay() || 7; // Monday = 1 ... Sunday = 7
  date.setUTCDate(date.getUTCDate() + 4 - dayOfWeek); // Thursday of this ISO week
  const isoYear = date.getUTCFullYear();
  const yearStart = Date.UTC(isoYear, 0, 1);
  const week = Math.ceil(((date.getTime() - yearStart) / MS_PER_DAY + 1) / 7);
  return `${isoYear}-W${String(week).padStart(2, "0")}`;
}

/**
 * Records a completed review on `reviewDate` (legacy building block).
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
  if (gap < 0) {
    return streak;
  }
  if (gap === 0) {
    return {
      ...streak,
      current: Math.max(streak.current, 1),
      longest: Math.max(streak.longest, streak.current, 1),
    };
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

function grantWeekly(streak: Streak, meta: StreakMeta): {
  streak: Streak;
  meta: StreakMeta;
} {
  if (!streak.lastReviewDate) {
    return { streak, meta };
  }
  const wk = weekKey(streak.lastReviewDate);
  if (meta.lastGraceWeek === null || wk > meta.lastGraceWeek) {
    meta.lastGraceWeek = wk;
    meta.graceTokens = Math.min(2, meta.graceTokens + 1);
  }
  return { streak, meta };
}

/**
 * Records one qualifying Today attempt on `date` (STREAK-RULE.md §4). Pure; inputs
 * are never mutated. Repeated calls for the same date are no-ops.
 */
export function recordKeptDay(
  streak: Streak,
  meta: StreakMeta,
  date: string,
): { streak: Streak; meta: StreakMeta } {
  const m: StreakMeta = {
    ...meta,
    frozenDates: [...meta.frozenDates],
    autoRestDates: [...meta.autoRestDates],
  };
  let s: Streak = { ...streak };

  if (s.lastReviewDate === null) {
    s = {
      current: Math.max(1, s.current === 0 ? 1 : s.current),
      longest: Math.max(s.longest, 1),
      lastReviewDate: date,
    };
    // A fresh streak starts at 1 even if an inconsistent imported current was 0.
    s.current = 1;
    return grantWeekly(s, m);
  }

  const gap = daysBetween(s.lastReviewDate, date);
  if (gap < 0) return { streak: s, meta: m };
  if (gap === 0) return { streak: s, meta: m };

  if (gap === 1) {
    s.current += 1;
    s.longest = Math.max(s.longest, s.current);
    s.lastReviewDate = date;
    return grantWeekly(s, m);
  }

  const missed = gap - 1;
  if (missed <= m.graceTokens) {
    m.graceTokens -= missed;
    const frozen = [...m.frozenDates];
    for (let i = 1; i <= missed; i += 1) {
      frozen.push(addDays(s.lastReviewDate, i));
    }
    m.frozenDates = keepLast30SortedUnique(frozen);
    s.current += 1;
    s.longest = Math.max(s.longest, s.current);
    s.lastReviewDate = date;
  } else {
    // Break: tokens are not spent; the new run keeps the stored balance as cushion.
    s.current = 1;
    s.longest = Math.max(s.longest, 1);
    s.lastReviewDate = date;
  }
  return grantWeekly(s, m);
}

/**
 * Records an automatic Rest Day when the Today queue is empty and the streak pointer
 * is at least one day behind. Never changes current/longest or spends/grants tokens.
 */
export function recordRestDayIfEmpty(
  streak: Streak,
  meta: StreakMeta,
  today: string,
  queueIsEmpty: boolean,
): { streak: Streak; meta: StreakMeta } {
  if (!queueIsEmpty || streak.lastReviewDate === null) {
    return { streak, meta };
  }
  const gap = daysBetween(streak.lastReviewDate, today);
  if (gap < 1) {
    return { streak, meta };
  }
  return {
    streak: { ...streak, lastReviewDate: today },
    meta: {
      ...meta,
      frozenDates: [...meta.frozenDates],
      autoRestDates: keepLast30SortedUnique([...meta.autoRestDates, today]),
    },
  };
}

export type StreakState = "none" | "keptToday" | "alive" | "grace" | "broken";

export interface StreakStatus {
  days: number;
  state: StreakState;
  graceRemaining: number;
}

/** Read-only display status for `today` (never spends tokens or mutates state). */
export function streakStatus(
  streak: Streak,
  meta: StreakMeta,
  today: string,
): StreakStatus {
  if (!streak.lastReviewDate) {
    return { days: 0, state: "none", graceRemaining: meta.graceTokens };
  }
  const gap = daysBetween(streak.lastReviewDate, today);
  if (gap < 0) {
    return { days: streak.current, state: "alive", graceRemaining: meta.graceTokens };
  }
  if (gap === 0) {
    return { days: streak.current, state: "keptToday", graceRemaining: meta.graceTokens };
  }
  if (gap === 1) {
    return { days: streak.current, state: "alive", graceRemaining: meta.graceTokens };
  }
  const missedSoFar = gap - 1;
  if (missedSoFar <= meta.graceTokens) {
    return {
      days: streak.current,
      state: "grace",
      graceRemaining: meta.graceTokens - missedSoFar,
    };
  }
  return { days: 0, state: "broken", graceRemaining: meta.graceTokens };
}

/**
 * Numeric display wrapper. Accepts the legacy `(streak, today)` signature (default
 * meta) as well as `(streak, meta, today)`.
 */
export function activeStreak(streak: Streak, today: string): number;
export function activeStreak(streak: Streak, meta: StreakMeta, today: string): number;
export function activeStreak(
  streak: Streak,
  metaOrToday: StreakMeta | string,
  maybeToday?: string,
): number {
  if (typeof metaOrToday === "string") {
    return streakStatus(streak, emptyStreakMeta(), metaOrToday).days;
  }
  return streakStatus(streak, metaOrToday, maybeToday ?? "").days;
}
