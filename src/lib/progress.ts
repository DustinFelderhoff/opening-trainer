import { emptyProfile } from "./profile";
import { OPENING_SPECS, specForCard } from "./openingSpec";
import {
  applyPositionAttempt,
  awardDailyGoal,
  awardMilestone,
  cloneRewards,
  completePotdAttempt,
  emptyRewards,
  evaluateBadges,
  recordCheckpointAttempt,
  recordPuzzleAttempt,
  sessionPositionsToday,
  syncXp,
  todayReviewPass,
  type PotdAttemptInput,
  type PuzzleAttemptInput,
} from "./rewards";
import { earnedMilestoneIds } from "./activity/milestones";
import { isMastered, isDue, newCard, todayISO, grade } from "./srs";
import {
  activeStreak,
  emptyStreakMeta,
  recordKeptDay,
  recordRestDayIfEmpty,
} from "./streak";
import type { MainLinesContent } from "./lessonContent";
import type {
  Card,
  ProgressData,
  Repertoire,
  ReviewEntry,
  ReviewMode,
  RewardsData,
  Streak,
} from "./types";

export const NEW_LINES_PER_DAY = 5;
export const NEW_LINES_CHOICES = [5, 10, 15] as const;

export const PROGRESS_RESET_SUMMARY = "Progress reset on this device.";

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function progressImportSummary(data: ProgressData): string {
  return `Progress imported: ${plural(Object.keys(data.cards).length, "card", "cards")}, ${plural(data.reviews.length, "review", "reviews")}, ${data.streak.current}-day streak.`;
}

export type LineStatus = "new" | "learning" | "mastered";

export function emptyProgress(): ProgressData {
  return {
    cards: {},
    reviews: [],
    streak: { current: 0, longest: 0, lastReviewDate: null },
    introduced: {},
    rewards: emptyRewards(),
    profile: emptyProfile(),
    streakMeta: emptyStreakMeta(),
  };
}

export function lineStatus(progress: ProgressData, lineId: string): LineStatus {
  const card = progress.cards[lineId];
  if (!card) {
    return "new";
  }
  return isMastered(card) ? "mastered" : "learning";
}

/**
 * Old line-list ids that no longer exist as lessons: every opening now has a tree built from the
 * Lichess lines, so the retired line families (all of them) are skipped everywhere.
 */
/** What a graded position reports back to the screen that asked for the grade. */
export interface GradeOutcome {
  xpGained: number;
  masteryBonus: boolean;
  bestInterval: number | null;
  intervalAfterDays: number;
  unlockedBadgeIds: string[];
}

export function legacyLondonLineIds(repertoire: Repertoire): string[] {
  if (repertoire.l) return repertoire.l;
  const retired = new Set(
    OPENING_SPECS.map((spec) => spec.legacyFamily).filter((name): name is string => Boolean(name)),
  );
  return repertoire.openings
    .filter((opening) => retired.has(opening.group ?? ""))
    .map((opening) => opening.id);
}

export function knownLineIds(repertoire: Repertoire): Set<string> {
  const legacy = legacyLondonLineIds(repertoire);
  return new Set(
    repertoire.openings
      .filter((opening) => !legacy.includes(opening.id))
      .map((opening) => opening.id),
  );
}

/** Old node ids whose correct move changed at promotion (read-only, never drillable). */
const RETIRED_MOVE_CHANGED_LONDON_IDS = new Set([
  "d5",
  "d5-nf6-bf4-g6-e3-bg7",
  "nf6",
  "g6",
  "g6-bg7-bf4-d6-nf6",
  "e6",
  "c5-nf6",
  "f5",
  "d6",
  "c6",
  "nc6",
]);

function isRetiredLondonCard(lineId: string): boolean {
  if (!lineId.startsWith("london:")) return false;
  const nodeId = lineId.slice("london:".length);
  return nodeId.startsWith("side:") || RETIRED_MOVE_CHANGED_LONDON_IDS.has(nodeId);
}

/** The clean pass a position already earned today, if any (any grading mode). */
export function cleanPassToday(
  reviews: ReviewEntry[],
  lineId: string,
  today: string,
): ReviewEntry | null {
  return (
    reviews.find(
      (review) => review.lineId === lineId && review.date === today && review.passed,
    ) ?? null
  );
}

/** Line ids of due cards (repertoire + London tree nodes), most overdue first. */
export function dueLineIds(
  repertoire: Repertoire,
  progress: ProgressData,
  today: string,
): string[] {
  const known = knownLineIds(repertoire);
  // A clean pass today already advanced this position; a stale or imported due
  // date must not put it back in the queue for a same-day re-pass.
  const passedToday = new Set(
    progress.reviews
      .filter((review) => review.date === today && review.passed)
      .map((review) => review.lineId),
  );
  return Object.values(progress.cards)
    .filter(
      (card) =>
        (known.has(card.lineId) || specForCard(card.lineId) !== null) &&
        !isRetiredLondonCard(card.lineId) &&
        !passedToday.has(card.lineId) &&
        isDue(card, today),
    )
    .sort(
      (a, b) =>
        a.due.localeCompare(b.due) ||
        (a.reps - b.reps) ||
        a.lineId.localeCompare(b.lineId),
    )
    .map((card) => card.lineId);
}

/** How many new lines were first introduced on `today` (all modes). */
export function introducedTodayCount(progress: ProgressData, today: string): number {
  return Object.values(progress.introduced).filter((date) => date === today).length;
}

/** Remaining automatic new-line slots for `today`, never negative. */
export function remainingNewAllowance(
  progress: ProgressData,
  today: string,
  limit: number = NEW_LINES_PER_DAY,
): number {
  return Math.max(0, limit - introducedTodayCount(progress, today));
}

/** Today's effective new-line limit: the base default plus a same-day boost. */
export function effectiveNewLineLimit(
  base: number,
  extra: number,
  boostDate: string | null,
  today: string,
): number {
  return base + (boostDate === today ? extra : 0);
}

/** Reads the stored "new lines per day" default; only 10 or 15 override 5. */
export function readNewLinesPerDay(raw: unknown): number {
  return raw === 10 || raw === 15 ? raw : NEW_LINES_PER_DAY;
}

/** Reads today's extra new-line allowance; stale or invalid values count as 0. */
export function readNewLinesBoost(raw: unknown, today: string): number {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return 0;
  const record = raw as Record<string, unknown>;
  if (record.date !== today) return 0;
  const extra = record.extra;
  return typeof extra === "number" && Number.isInteger(extra) && extra >= 0
    ? extra
    : 0;
}

export interface NewLinesBoost {
  date: string;
  extra: number;
}

/** Adds one "Learn 5 more" step to today's boost, capped to the remaining pool. */
export function nextNewLinesBoost(
  raw: unknown,
  today: string,
  poolSize: number,
  step: number = NEW_LINES_PER_DAY,
): NewLinesBoost {
  const cap = Math.max(0, poolSize);
  const current = readNewLinesBoost(raw, today);
  return { date: today, extra: Math.min(cap, current + step) };
}

/** Lines with no SRS card yet, in repertoire order. */
export function unintroducedLineIds(
  repertoire: Repertoire,
  progress: ProgressData,
): string[] {
  const known = knownLineIds(repertoire);
  return repertoire.openings
    .filter((opening) => known.has(opening.id) && !progress.cards[opening.id])
    .map((opening) => opening.id);
}

/** Due reviews only, most overdue first; never mixed with new lines. */
export function buildReviewQueue(
  repertoire: Repertoire,
  progress: ProgressData,
  today: string,
): string[] {
  return dueLineIds(repertoire, progress, today);
}

/**
 * Learning order: mainLines families in order (mainLineId first, then their
 * lineIds), with any remaining repertoire lines in repertoire order. Falls back
 * to repertoire order when mainLines is empty or missing.
 */
export function learningOrder(
  repertoire: Repertoire,
  mainLines?: MainLinesContent | null,
): string[] {
  const known = knownLineIds(repertoire);
  const seen = new Set<string>();
  const order: string[] = [];
  const push = (lineId: string) => {
    if (known.has(lineId) && !seen.has(lineId)) {
      seen.add(lineId);
      order.push(lineId);
    }
  };
  for (const opening of mainLines?.openings ?? []) {
    push(opening.mainLineId);
    for (const lineId of opening.lineIds) push(lineId);
  }
  for (const line of repertoire.openings) push(line.id);
  return order;
}

/** First unintroduced line in learning order, with no daily allowance cap. */
export function nextLearningLineId(
  repertoire: Repertoire,
  progress: ProgressData,
  mainLines?: MainLinesContent | null,
): string | null {
  for (const lineId of learningOrder(repertoire, mainLines)) {
    if (!progress.cards[lineId]) return lineId;
  }
  return null;
}

export interface LearningSessionStart {
  lineId: string;
  queue: [string];
  openLearn: boolean;
}

/** Starts the single-line learning session for the next unintroduced line. */
export function startLearningSession(
  repertoire: Repertoire,
  progress: ProgressData,
  mainLines?: MainLinesContent | null,
): LearningSessionStart | null {
  const lineId = nextLearningLineId(repertoire, progress, mainLines);
  if (!lineId) return null;
  return {
    lineId,
    queue: [lineId],
    openLearn: !progress.introduced[lineId] && !progress.cards[lineId],
  };
}

/**
 * Today's review queue: every due line first, then unintroduced lines up to the
 * remaining daily allowance (at most 5 new lines introduced per day by this queue).
 */
export function buildTodayQueue(
  repertoire: Repertoire,
  progress: ProgressData,
  today: string,
  limit: number = NEW_LINES_PER_DAY,
): string[] {
  const due = dueLineIds(repertoire, progress, today);
  const allowance = remainingNewAllowance(progress, today, limit);
  const fresh = unintroducedLineIds(repertoire, progress).slice(0, allowance);
  return [...due, ...fresh];
}

/**
 * Finishing Learn mode introduces a line as a new card due today without logging a
 * graded review. Already-introduced lines are returned unchanged.
 */
export function markLineLearned(
  progress: ProgressData,
  lineId: string,
  today: string,
): ProgressData {
  if (progress.cards[lineId]) {
    return progress;
  }
  const card = newCard(lineId, today);
  return {
    ...progress,
    cards: { ...progress.cards, [lineId]: card },
    introduced: {
      ...progress.introduced,
      [lineId]: progress.introduced[lineId] ?? today,
    },
  };
}

function newReviewId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface LineIdsByColor {
  white: string[];
  black: string[];
}

export interface GradedResult {
  progress: ProgressData;
  card: Card;
  review: ReviewEntry;
  streak: Streak;
  firstIntroduction: boolean;
  xpGained: number;
  masteryBonus: boolean;
  bestInterval: number | null;
  intervalAfterDays: number;
  unlockedBadgeIds: string[];
}

/**
 * Grades a line (pass = no mistakes), appends a review log entry, updates the streak
 * and records the first introduction date. Pure: returns a new ProgressData.
 * Scheduled Today passes also run the high-water XP, mastery, streak-bonus and
 * badge rules from 03-rewards.md.
 */
export function commitGrade(
  progress: ProgressData,
  lineId: string,
  passed: boolean,
  today: string,
  mode: ReviewMode = "session",
  timestamp: string = new Date().toISOString(),
  lineIdsByColor: LineIdsByColor = { white: [], black: [] },
): GradedResult {
  const existing = progress.cards[lineId];
  const base = existing ?? newCard(lineId, today);
  // One clean pass per position per local day grows the interval once. A late
  // or repeated attempt is graded as practice: no second growth, XP or streak day.
  const repeatCleanPass = passed && cleanPassToday(progress.reviews, lineId, today) !== null;
  const effectiveMode: ReviewMode = repeatCleanPass ? "practice" : mode;
  const card = grade(base, passed, today, repeatCleanPass);
  const alreadyIntroduced = progress.introduced[lineId] !== undefined;
  const firstIntroduction = !existing && !alreadyIntroduced;
  const introduced = alreadyIntroduced
    ? progress.introduced
    : { ...progress.introduced, [lineId]: today };
  // A Day is kept only by a graded Today-queue attempt on a due/new item; solo
  // practice and non-due re-drills never touch the streak or grace bookkeeping.
  const dueBeforeAttempt = existing ? existing.due <= today : true;
  const qualifiesForStreak = effectiveMode === "session" && dueBeforeAttempt;
  const meta = progress.streakMeta ?? emptyStreakMeta();
  const streakResult = qualifiesForStreak
    ? recordKeptDay(progress.streak, meta, today)
    : { streak: progress.streak, meta };
  const streak = streakResult.streak;
  const review: ReviewEntry = {
    id: newReviewId(),
    lineId,
    date: today,
    passed,
    mode: effectiveMode,
    timestamp,
  };
  const cards = { ...progress.cards, [lineId]: card };
  const reviews = [...progress.reviews, review];
  const oldRewards = progress.rewards ?? emptyRewards();
  let rewards: RewardsData = oldRewards;
  if (effectiveMode === "session") {
    // PracticeXP economy (work/xp/practicexp-economy-20261229.md):
    // one payout per position per local day, clean pass only; legacy position
    // awarders (review, mastery +50, streak gate) no longer run here.
    const candidate = cloneRewards(oldRewards);
    const attempt = applyPositionAttempt(candidate, {
      subject: lineId,
      day: today,
      mode: effectiveMode,
      outcome: passed ? "pass" : "miss",
      intervalAfterDays: card.intervalDays,
      firstEverPass: base.reps === 0,
      streakDays: activeStreak(streak, streakResult.meta, today),
    });
    const goalXp = awardDailyGoal(candidate, {
      day: today,
      positionsDone: sessionPositionsToday(reviews, today),
    });
    let milestoneXp = 0;
    for (const earned of earnedMilestoneIds(cards)) {
      milestoneXp += awardMilestone(candidate, { milestoneId: earned.id, day: today });
    }
    let statsChanged = false;
    if (attempt.paid) {
      const bestBefore = oldRewards.bestInterval[lineId] ?? 0;
      if (card.intervalDays > bestBefore) {
        candidate.bestInterval[lineId] = card.intervalDays;
      }
      candidate.stats.passedReviews += 1;
      if (card.intervalDays >= 21) {
        candidate.stats.retainedReviews += 1;
        const masteryKey = `mastery:${lineId}`;
        if (!(masteryKey in oldRewards.granted)) {
          candidate.granted[masteryKey] = today;
        }
      }
      statsChanged = true;
    }
    const changed =
      attempt.paid ||
      attempt.blocked === "failure" ||
      goalXp > 0 ||
      milestoneXp > 0 ||
      statsChanged;
    if (changed) rewards = syncXp(candidate);
    if (passed) {
      rewards = evaluateBadges(rewards, {
        cards,
        streak,
        lineIdsByColor,
        today,
      });
    }
  }
  const xpGained = rewards.xp - oldRewards.xp;
  const masteryKey = `mastery:${lineId}`;
  const masteryBonus =
    !(masteryKey in oldRewards.granted) && masteryKey in rewards.granted;
  const unlockedBadgeIds = Object.keys(rewards.badges).filter(
    (id) => !oldRewards.badges[id],
  );
  const next: ProgressData = {
    ...progress,
    cards,
    reviews,
    streak,
    introduced,
    streakMeta: streakResult.meta,
    rewards,
  };
  return {
    progress: next,
    card,
    review,
    streak,
    firstIntroduction,
    xpGained,
    masteryBonus,
    bestInterval: rewards.bestInterval[lineId] ?? null,
    intervalAfterDays: card.intervalDays,
    unlockedBadgeIds,
  };
}

function gradeCoachCard(
  progress: ProgressData,
  cardId: string,
  passed: boolean,
  today: string,
  fromToday: boolean,
  kind: "coach-puzzle" | "opening-card",
): ProgressData {
  const existing = progress.cards[cardId];
  const base = existing ?? newCard(cardId, today);
  const card = grade(base, passed, today);
  const dueBefore = existing ? existing.due <= today : true;
  const meta = progress.streakMeta ?? emptyStreakMeta();
  const streakResult =
    fromToday && dueBefore
      ? recordKeptDay(progress.streak, meta, today)
      : { streak: progress.streak, meta };
  const review: ReviewEntry = {
    id: newReviewId(),
    lineId: cardId,
    date: today,
    passed,
    mode: fromToday ? "session" : "practice",
    timestamp: new Date().toISOString(),
    kind,
  };
  return {
    ...progress,
    cards: { ...progress.cards, [cardId]: card },
    reviews: [...progress.reviews, review],
    streak: streakResult.streak,
    streakMeta: streakResult.meta,
  };
}

export interface CoachAttemptOutcome extends PuzzleGradeResult {}

/** Grades a first attempt on a personal (own-game) puzzle card + puzzle rewards. */
export function commitCoachPuzzleAttempt(
  progress: ProgressData,
  puzzleId: string,
  payload: {
    solved: boolean;
    firstTrySolved: boolean;
    attempts: number;
    gradeCard?: boolean;
  },
  fromToday: boolean,
  today: string,
  lineIdsByColor: LineIdsByColor = { white: [], black: [] },
): CoachAttemptOutcome {
  let next = progress;
  if (payload.gradeCard) {
    next = gradeCoachCard(
      next,
      puzzleId,
      payload.solved && payload.firstTrySolved,
      today,
      fromToday,
      "coach-puzzle",
    );
  }
  const oldRewards = next.rewards ?? emptyRewards();
  const meta = next.streakMeta ?? emptyStreakMeta();
  let rewards = recordPuzzleAttempt(
    oldRewards,
    {
      puzzleId,
      source: "coach-pack",
      rating: null,
      band: null,
      focus: "own-game",
      date: today,
      solved: payload.solved,
      firstTrySolved: payload.firstTrySolved,
      attempts: payload.attempts,
    },
    {
      today,
      activeStreak: activeStreak(next.streak, meta, today),
      todayReviewPass: todayReviewPass(next.reviews, today),
    },
  );
  rewards = evaluateBadges(rewards, {
    cards: next.cards,
    streak: next.streak,
    lineIdsByColor,
    today,
  });
  next = { ...next, rewards };
  return {
    progress: next,
    xpGained: rewards.xp - oldRewards.xp,
    unlockedBadgeIds: Object.keys(rewards.badges).filter(
      (id) => !oldRewards.badges[id],
    ),
  };
}

/** Grades a first attempt on an opening-deviation card (SM-2 + review, no XP). */
export function commitCoachOpeningCardAttempt(
  progress: ProgressData,
  cardId: string,
  passed: boolean,
  fromToday: boolean,
  today: string,
): ProgressData {
  return gradeCoachCard(progress, cardId, passed, today, fromToday, "opening-card");
}

export interface PuzzleGradeResult {
  progress: ProgressData;
  xpGained: number;
  unlockedBadgeIds: string[];
}

/** Applies a content/own-game puzzle attempt through rewards + badge evaluation. */
export function commitPuzzleAttempt(
  progress: ProgressData,
  input: PuzzleAttemptInput,
  today: string,
  lineIdsByColor: LineIdsByColor = { white: [], black: [] },
): PuzzleGradeResult {
  const oldRewards = progress.rewards ?? emptyRewards();
  const meta = progress.streakMeta ?? emptyStreakMeta();
  let rewards = recordPuzzleAttempt(oldRewards, input, {
    today,
    activeStreak: activeStreak(progress.streak, meta, today),
    todayReviewPass: todayReviewPass(progress.reviews, today),
  });
  rewards = evaluateBadges(rewards, {
    cards: progress.cards,
    streak: progress.streak,
    lineIdsByColor,
    today,
  });
  return {
    progress: { ...progress, rewards },
    xpGained: rewards.xp - oldRewards.xp,
    unlockedBadgeIds: Object.keys(rewards.badges).filter(
      (id) => !oldRewards.badges[id],
    ),
  };
}

/** Applies a puzzle-of-the-day attempt (+5 once/day) and badge evaluation. */
export function commitPotdAttempt(
  progress: ProgressData,
  input: PotdAttemptInput,
  today: string,
  lineIdsByColor: LineIdsByColor = { white: [], black: [] },
): PuzzleGradeResult {
  const oldRewards = progress.rewards ?? emptyRewards();
  const meta = progress.streakMeta ?? emptyStreakMeta();
  const result = completePotdAttempt(oldRewards, input, {
    today,
    activeStreak: activeStreak(progress.streak, meta, today),
    todayReviewPass: todayReviewPass(progress.reviews, today),
  });
  const rewards = evaluateBadges(result.rewards, {
    cards: progress.cards,
    streak: progress.streak,
    lineIdsByColor,
    today,
  });
  return {
    progress: { ...progress, rewards },
    xpGained: rewards.xp - oldRewards.xp,
    unlockedBadgeIds: Object.keys(rewards.badges).filter(
      (id) => !oldRewards.badges[id],
    ),
  };
}

/** Applies a checkpoint submission (first-try/attempts only; never XP/badges). */
export function commitCheckpointAttempt(
  progress: ProgressData,
  checkpointId: string,
  correct: boolean,
  date: string,
): ProgressData {
  const rewards = recordCheckpointAttempt(progress.rewards ?? emptyRewards(), {
    checkpointId,
    date,
    correct,
  });
  return { ...progress, rewards };
}

/** Applies a Rest Day when the Today queue is empty for `repertoire` on `today`. */
export function applyRestDayIfNeeded(
  progress: ProgressData,
  repertoire: Repertoire,
  today: string,
  hasDuePersonal = false,
  limit: number = NEW_LINES_PER_DAY,
): ProgressData {
  const meta = progress.streakMeta ?? emptyStreakMeta();
  const queueIsEmpty =
    !hasDuePersonal &&
    dueLineIds(repertoire, progress, today).length === 0 &&
    (unintroducedLineIds(repertoire, progress).length === 0 ||
      remainingNewAllowance(progress, today, limit) === 0);
  const result = recordRestDayIfEmpty(progress.streak, meta, today, queueIsEmpty);
  if (result.streak === progress.streak && result.meta === meta) {
    return progress;
  }
  return { ...progress, streak: result.streak, streakMeta: result.meta };
}

export { newCard, todayISO };
