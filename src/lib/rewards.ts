import checkpointsFile from "../../content/plans/checkpoints.json";
import { isIsoDate } from "./srs";
import { activeStreak, emptyStreakMeta } from "./streak";
import type {
  BandId,
  Card,
  CheckpointLogEntry,
  PotdEntry,
  ProfileData,
  PuzzleFocus,
  PuzzleLogAggregate,
  PuzzleLogEntry,
  PuzzleSourceId,
  ReviewEntry,
  RewardsData,
  Streak,
  StreakMeta,
} from "./types";

export const MAX_PUZZLE_LOG_ENTRIES = 1000;
export const MAX_POTD_LOG_ENTRIES = 400;

const DEFAULT_BAND_IDS: readonly BandId[] = [
  "800-999",
  "1000-1199",
  "1200-1399",
  "1400-1599",
  "1600-1800",
];
export const BAND_IDS = DEFAULT_BAND_IDS;
const BAND_SET = new Set<string>(DEFAULT_BAND_IDS);
const SOURCE_IDS: readonly PuzzleSourceId[] = [
  "lichess-puzzle-db",
  "lichess-open-masters",
  "coach-pack",
];
const FOCUS_IDS: readonly PuzzleFocus[] = [
  "london",
  "caro-kann",
  "middlegame-tactics",
  "own-game",
];
export const BADGE_DEFINITIONS: ReadonlyArray<{
  id: string;
  name: string;
  condition: string;
}> = [
  { id: "first-recall", name: "First Recall", condition: "Pass your first review" },
  { id: "first-mastery", name: "First Mastery", condition: "Master a line (21+ day interval)" },
  { id: "retained-10", name: "Staying Power", condition: "10 retained reviews" },
  { id: "streak-7", name: "One Week Habit", condition: "Reach a 7-day streak" },
  { id: "streak-30", name: "One Month Habit", condition: "Reach a 30-day streak" },
  { id: "puzzle-first", name: "Tactician", condition: "Solve your first puzzle" },
  { id: "puzzle-25", name: "Sharp Eye", condition: "25 first-try puzzle solves" },
  { id: "puzzle-100", name: "Pattern Bank", condition: "100 first-try puzzle solves" },
  { id: "puzzle-hard-10", name: "Under Pressure", condition: "10 hard (1600+) first-try solves" },
  { id: "london-mastered", name: "London Complete", condition: "Master every London line" },
  { id: "caro-mastered", name: "Caro-Kann Complete", condition: "Master every Caro-Kann line" },
  { id: "repertoire-mastered", name: "Repertoire Complete", condition: "Master every repertoire line" },
];
const BADGE_IDS = new Set(BADGE_DEFINITIONS.map((badge) => badge.id));
const CHECKPOINT_IDS = new Set(
  (checkpointsFile.checkpoints as Array<{ id: string }>).map((c) => c.id),
);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIsoDateString(value: unknown): value is string {
  return typeof value === "string" && isIsoDate(value);
}

function nonNegInt(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0
    ? value
    : fallback;
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function emptyRewards(): RewardsData {
  return {
    version: 1,
    xp: 0,
    xpBySource: { review: 0, mastery: 0, puzzle: 0, streak: 0, potd: 0 },
    granted: {},
    bestInterval: {},
    streakXpDate: null,
    stats: { passedReviews: 0, retainedReviews: 0, firstTrySolves: 0, hardSolves: 0 },
    puzzleLog: {},
    potdLog: {},
    checkpointLog: {},
    badges: {},
    puzzleAggregates: {},
    puzzleLedger: [],
  };
}

function readPuzzleLogEntry(value: unknown): PuzzleLogEntry | null {
  if (!isRecord(value)) return null;
  const { date, source, rating, band, focus, solved, firstTrySolved, attempts, xpAwarded } =
    value;
  if (!isIsoDateString(date)) return null;
  if (typeof source !== "string" || !SOURCE_IDS.includes(source as PuzzleSourceId)) {
    return null;
  }
  if (rating !== null && (typeof rating !== "number" || !Number.isFinite(rating))) {
    return null;
  }
  if (band !== null && (typeof band !== "string" || !BAND_IDS.includes(band as BandId))) {
    return null;
  }
  if (typeof focus !== "string" || !FOCUS_IDS.includes(focus as PuzzleFocus)) {
    return null;
  }
  if (typeof solved !== "boolean" || typeof firstTrySolved !== "boolean") return null;
  if (
    typeof attempts !== "number" ||
    !Number.isInteger(attempts) ||
    attempts < 1 ||
    typeof xpAwarded !== "number" ||
    !Number.isInteger(xpAwarded) ||
    xpAwarded < 0
  ) {
    return null;
  }
  return {
    date,
    source: source as PuzzleSourceId,
    rating: rating === null ? null : rating,
    band: band === null ? null : (band as BandId),
    focus: focus as PuzzleFocus,
    solved,
    firstTrySolved,
    attempts,
    xpAwarded,
  };
}

function readPotdEntry(value: unknown): PotdEntry | null {
  if (!isRecord(value)) return null;
  const { puzzleId, source, sourceId, band, solved, firstTrySolved, attempts, xpAwarded } =
    value;
  if (typeof puzzleId !== "string" || puzzleId.length === 0) return null;
  if (source !== "lichess-puzzle-db" && source !== "lichess-open-masters") return null;
  if (typeof sourceId !== "string" || sourceId.length === 0) return null;
  if (typeof band !== "string" || !BAND_IDS.includes(band as BandId)) return null;
  if (typeof solved !== "boolean" || typeof firstTrySolved !== "boolean") return null;
  if (typeof attempts !== "number" || !Number.isInteger(attempts) || attempts < 0) {
    return null;
  }
  if (typeof xpAwarded !== "number" || !Number.isInteger(xpAwarded) || xpAwarded < 0) {
    return null;
  }
  return {
    puzzleId,
    source,
    sourceId,
    band: band as BandId,
    solved,
    firstTrySolved,
    attempts,
    xpAwarded,
  };
}

function aggregateKey(entry: Pick<PuzzleLogEntry, "band" | "focus">): string {
  return `${entry.band ?? "own-game"}|${entry.focus}`;
}

function emptyAggregate(): PuzzleLogAggregate {
  return { attempted: 0, firstTrySolved: 0, solved: 0, xpAwarded: 0, attempts: 0 };
}

function addEntryToAggregate(target: PuzzleLogAggregate, entry: PuzzleLogEntry): void {
  target.attempted += 1;
  if (entry.firstTrySolved) target.firstTrySolved += 1;
  if (entry.solved) target.solved += 1;
  target.xpAwarded += entry.xpAwarded;
  target.attempts += entry.attempts;
}

function readAggregates(value: unknown): Record<string, PuzzleLogAggregate> {
  const result: Record<string, PuzzleLogAggregate> = {};
  if (!isRecord(value)) return result;
  for (const [key, raw] of Object.entries(value)) {
    if (key.length === 0 || !isRecord(raw)) continue;
    result[key] = {
      attempted: nonNegInt(raw.attempted),
      firstTrySolved: nonNegInt(raw.firstTrySolved),
      solved: nonNegInt(raw.solved),
      xpAwarded: nonNegInt(raw.xpAwarded),
      attempts: nonNegInt(raw.attempts),
    };
  }
  return result;
}

/** Lenient sanitiser per 03-rewards.md §4 and REPORT S10. Never throws. */
export function readRewards(value: unknown): RewardsData {
  const empty = emptyRewards();
  if (!isRecord(value)) return empty;

  const rawXpBySource = isRecord(value.xpBySource) ? value.xpBySource : {};
  const xpBySource = {
    review: nonNegInt(rawXpBySource.review),
    mastery: nonNegInt(rawXpBySource.mastery),
    puzzle: nonNegInt(rawXpBySource.puzzle),
    streak: nonNegInt(rawXpBySource.streak),
    potd: nonNegInt(rawXpBySource.potd),
  };
  const xp =
    xpBySource.review +
    xpBySource.mastery +
    xpBySource.puzzle +
    xpBySource.streak +
    xpBySource.potd;

  const granted: Record<string, string> = {};
  if (isRecord(value.granted)) {
    for (const [key, date] of Object.entries(value.granted)) {
      if (key.length > 0 && isIsoDateString(date)) granted[key] = date;
    }
  }

  const bestInterval: Record<string, number> = {};
  if (isRecord(value.bestInterval)) {
    for (const [lineId, interval] of Object.entries(value.bestInterval)) {
      if (
        lineId.length > 0 &&
        typeof interval === "number" &&
        Number.isInteger(interval) &&
        interval >= 0
      ) {
        bestInterval[lineId] = interval;
      }
    }
  }

  const rawStats = isRecord(value.stats) ? value.stats : {};
  const stats = {
    passedReviews: nonNegInt(rawStats.passedReviews),
    retainedReviews: nonNegInt(rawStats.retainedReviews),
    firstTrySolves: nonNegInt(rawStats.firstTrySolves),
    hardSolves: nonNegInt(rawStats.hardSolves),
  };

  const puzzleAggregates = readAggregates(value.puzzleAggregates);
  const allEntries: Array<{ id: string; entry: PuzzleLogEntry; order: number }> = [];
  if (isRecord(value.puzzleLog)) {
    let order = 0;
    for (const [puzzleId, raw] of Object.entries(value.puzzleLog)) {
      const entry = readPuzzleLogEntry(raw);
      if (puzzleId.length > 0 && entry) {
        allEntries.push({ id: puzzleId, entry, order: order++ });
      }
    }
  }
  allEntries.sort((a, b) =>
    a.entry.date === b.entry.date
      ? a.order - b.order
      : a.entry.date.localeCompare(b.entry.date),
  );
  const dropped = Math.max(0, allEntries.length - MAX_PUZZLE_LOG_ENTRIES);
  for (let i = 0; i < dropped; i += 1) {
    const { entry } = allEntries[i];
    const key = aggregateKey(entry);
    const aggregate = puzzleAggregates[key] ?? emptyAggregate();
    addEntryToAggregate(aggregate, entry);
    puzzleAggregates[key] = aggregate;
  }
  const keptEntries = allEntries.slice(dropped);
  const puzzleLog: Record<string, PuzzleLogEntry> = {};
  for (const { id, entry } of keptEntries) puzzleLog[id] = entry;

  const ledgerSet = new Set<string>();
  if (Array.isArray(value.puzzleLedger)) {
    for (const id of value.puzzleLedger) {
      if (typeof id === "string" && id.length > 0) ledgerSet.add(id);
    }
  }
  for (const { id } of allEntries) ledgerSet.add(id);

  const potdLog: Record<string, PotdEntry> = {};
  if (isRecord(value.potdLog)) {
    const dates = Object.keys(value.potdLog)
      .filter((date) => isIsoDate(date))
      .sort();
    for (const date of dates.slice(-MAX_POTD_LOG_ENTRIES)) {
      const entry = readPotdEntry(value.potdLog[date]);
      if (entry) potdLog[date] = entry;
    }
  }

  const checkpointLog: Record<string, CheckpointLogEntry> = {};
  if (isRecord(value.checkpointLog)) {
    for (const [checkpointId, raw] of Object.entries(value.checkpointLog)) {
      if (!CHECKPOINT_IDS.has(checkpointId) || !isRecord(raw)) continue;
      if (!isIsoDateString(raw.date)) continue;
      if (typeof raw.firstTry !== "boolean") continue;
      if (
        typeof raw.attempts !== "number" ||
        !Number.isInteger(raw.attempts) ||
        raw.attempts < 1
      ) {
        continue;
      }
      checkpointLog[checkpointId] = {
        date: raw.date,
        firstTry: raw.firstTry,
        attempts: raw.attempts,
      };
    }
  }

  const badges: Record<string, string> = {};
  if (isRecord(value.badges)) {
    for (const [badgeId, date] of Object.entries(value.badges)) {
      if (BADGE_IDS.has(badgeId) && isIsoDateString(date)) badges[badgeId] = date;
    }
  }

  return {
    version: 1,
    xp,
    xpBySource,
    granted,
    bestInterval,
    streakXpDate: isIsoDateString(value.streakXpDate) ? value.streakXpDate : null,
    stats,
    puzzleLog,
    potdLog,
    checkpointLog,
    badges,
    puzzleAggregates,
    puzzleLedger: [...ledgerSet].sort(),
  };
}

export function xpForLevel(level: number): number {
  if (level <= 0) return 0;
  if (level <= 10) return 160 * level * (level + 1);
  return 17_600 + 2_000 * (level - 10);
}

export function levelForXp(xp: number): number {
  const safeXp = Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : 0;
  if (safeXp < xpForLevel(10)) {
    let level = 0;
    while (xpForLevel(level + 1) <= safeXp) level += 1;
    return level;
  }
  return 10 + Math.floor((safeXp - 17_600) / 2_000);
}

export function levelProgress(xp: number): {
  level: number;
  xp: number;
  into: number;
  span: number;
  fraction: number;
} {
  const safeXp = Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : 0;
  const level = levelForXp(safeXp);
  const floor = xpForLevel(level);
  const ceiling = xpForLevel(level + 1);
  const span = ceiling - floor;
  const into = safeXp - floor;
  return {
    level,
    xp: safeXp,
    into,
    span,
    fraction: span > 0 ? Math.min(1, Math.max(0, into / span)) : 0,
  };
}

export function startingBandFromStats(stats: {
  rapid: number | null;
  blitz?: number | null;
  bullet?: number | null;
  daily: number | null;
  tacticsHigh: number | null;
  tacticsLow: number | null;
}): BandId {
  const tacticsHigh = finiteOrNull(stats.tacticsHigh);
  const tacticsLow = finiteOrNull(stats.tacticsLow);
  const daily = finiteOrNull(stats.daily);
  const rapid = finiteOrNull(stats.rapid);
  let proxy: number | null = null;
  if (tacticsHigh !== null) proxy = tacticsHigh - 350;
  else if (tacticsLow !== null) proxy = tacticsLow - 350;
  else if (daily !== null || rapid !== null) {
    proxy = Math.max(daily ?? -Infinity, rapid ?? -Infinity) + 100;
  }
  if (proxy === null) return "800-999";
  proxy = Math.min(5000, Math.max(0, proxy));
  if (proxy <= 999) return "800-999";
  if (proxy <= 1199) return "1000-1199";
  if (proxy <= 1399) return "1200-1399";
  if (proxy <= 1599) return "1400-1599";
  return "1600-1800";
}

// --- Pure reward engine (03-rewards.md §2-3 / 04-content-spec.md §5) ---------

const BAND_XP: Record<BandId, number> = {
  "800-999": 6,
  "1000-1199": 8,
  "1200-1399": 10,
  "1400-1599": 12,
  "1600-1800": 14,
};

function cloneRewards(r: RewardsData): RewardsData {
  return {
    version: 1,
    xp: r.xp,
    xpBySource: { ...r.xpBySource },
    granted: { ...r.granted },
    bestInterval: { ...r.bestInterval },
    streakXpDate: r.streakXpDate,
    stats: { ...r.stats },
    puzzleLog: { ...r.puzzleLog },
    potdLog: { ...r.potdLog },
    checkpointLog: { ...r.checkpointLog },
    badges: { ...r.badges },
    puzzleAggregates: { ...r.puzzleAggregates },
    puzzleLedger: [...r.puzzleLedger],
  };
}

function syncXp(r: RewardsData): RewardsData {
  r.xp =
    r.xpBySource.review +
    r.xpBySource.mastery +
    r.xpBySource.puzzle +
    r.xpBySource.streak +
    r.xpBySource.potd;
  return r;
}

function hasXpEventOn(r: RewardsData, today: string): boolean {
  return Object.values(r.granted).includes(today);
}

function applyStreakBonusTo(
  rewards: RewardsData,
  today: string,
  active: number,
  todayReviewPass: boolean,
  hasXpToday: boolean,
): RewardsData {
  if (
    !todayReviewPass ||
    active < 1 ||
    rewards.streakXpDate === today ||
    !hasXpToday
  ) {
    return rewards;
  }
  const next = cloneRewards(rewards);
  const bonus = 2 * Math.min(active, 8);
  next.xpBySource.streak += bonus;
  next.streakXpDate = today;
  return syncXp(next);
}

export interface ReviewRewardInput {
  lineId: string;
  date: string;
  intervalAfterDays: number;
  mode: "session" | "practice";
  due: boolean;
  failedEarlierToday: boolean;
  firstAttemptToday?: boolean;
}

export interface ReviewRewardContext {
  streak: Streak;
  today: string;
  todayReviewPass: boolean;
  streakMeta?: StreakMeta;
}

/** High-water scheduled-review XP plus one-time mastery and streak bonus. */
export function applyReviewPass(
  rewards: RewardsData,
  input: ReviewRewardInput,
  context: ReviewRewardContext,
): RewardsData {
  const today = context.today;
  const key = `review:${input.lineId}:${today}`;
  const bestBefore = rewards.bestInterval[input.lineId] ?? 0;
  const payable =
    input.mode === "session" &&
    input.due &&
    !input.failedEarlierToday &&
    (input.firstAttemptToday ?? true) &&
    !(key in rewards.granted) &&
    input.intervalAfterDays > bestBefore;

  let next = rewards;
  if (payable) {
    next = cloneRewards(rewards);
    const hadPriorPayablePass = Object.keys(rewards.granted).some((k) =>
      k.startsWith(`review:${input.lineId}:`),
    );
    let xp: number;
    if (!hadPriorPayablePass) xp = 5;
    else if (input.intervalAfterDays <= 3) xp = 2;
    else if (input.intervalAfterDays <= 20) xp = 6;
    else xp = 15;
    next.xpBySource.review += xp;
    next.granted[key] = today;
    next.bestInterval[input.lineId] = input.intervalAfterDays;
    next.stats.passedReviews += 1;
    if (input.intervalAfterDays >= 21) next.stats.retainedReviews += 1;

    const masteryKey = `mastery:${input.lineId}`;
    if (input.intervalAfterDays >= 21 && !(masteryKey in rewards.granted)) {
      next.granted[masteryKey] = today;
      next.xpBySource.mastery += 50;
    }
    syncXp(next);
  }

  const active = context.streak
    ? activeStreak(
        context.streak,
        context.streakMeta ?? emptyStreakMeta(),
        today,
      )
    : 0;
  const hasXpToday = hasXpEventOn(next, today);
  return applyStreakBonusTo(
    next,
    today,
    active,
    context.todayReviewPass,
    hasXpToday,
  );
}

export function puzzleBandXp(
  source: PuzzleSourceId,
  rating: number | null | undefined,
  band: BandId | null | undefined,
): number {
  if (source === "coach-pack") return 8;
  if (band && BAND_SET.has(band)) return BAND_XP[band];
  if (typeof rating === "number" && Number.isFinite(rating)) {
    if (rating <= 999) return 6;
    if (rating <= 1199) return 8;
    if (rating <= 1399) return 10;
    if (rating <= 1599) return 12;
    return 14;
  }
  return 0;
}

function prunePuzzleLog(rewards: RewardsData): void {
  const entries = Object.entries(rewards.puzzleLog);
  if (entries.length <= MAX_PUZZLE_LOG_ENTRIES) return;
  const ordered = entries
    .map(([id, entry], order) => ({ id, entry, order }))
    .sort((a, b) =>
      a.entry.date === b.entry.date
        ? a.order - b.order
        : a.entry.date.localeCompare(b.entry.date),
    );
  const dropped = ordered.slice(0, ordered.length - MAX_PUZZLE_LOG_ENTRIES);
  const kept = ordered.slice(ordered.length - MAX_PUZZLE_LOG_ENTRIES);
  const aggregates = { ...rewards.puzzleAggregates };
  for (const { entry } of dropped) {
    const key = aggregateKey(entry);
    const bucket = aggregates[key] ?? emptyAggregate();
    addEntryToAggregate(bucket, entry);
    aggregates[key] = bucket;
  }
  const puzzleLog: Record<string, PuzzleLogEntry> = {};
  for (const { id, entry } of kept) puzzleLog[id] = entry;
  rewards.puzzleLog = puzzleLog;
  rewards.puzzleAggregates = aggregates;
}

function addLedgerId(rewards: RewardsData, puzzleId: string): void {
  if (!rewards.puzzleLedger.includes(puzzleId)) {
    rewards.puzzleLedger = [...rewards.puzzleLedger, puzzleId].sort();
  }
}

export interface PuzzleAttemptInput {
  puzzleId: string;
  source: PuzzleSourceId;
  rating: number | null;
  band: BandId | null;
  focus: PuzzleFocus;
  date: string;
  solved: boolean;
  firstTrySolved: boolean;
  attempts: number;
}

export interface PuzzleAttemptContext {
  today: string;
  activeStreak: number;
  todayReviewPass: boolean;
}

/** Records a puzzle attempt, immediate failure, once-only XP and streak bonus. */
export function recordPuzzleAttempt(
  rewards: RewardsData,
  input: PuzzleAttemptInput,
  context: PuzzleAttemptContext,
): RewardsData {
  const attemptedBefore =
    rewards.puzzleLog[input.puzzleId] !== undefined ||
    rewards.puzzleLedger.includes(input.puzzleId);

  if (attemptedBefore) {
    const existing = rewards.puzzleLog[input.puzzleId];
    if (!existing) return rewards;
    if (input.solved && !existing.solved) {
      const next = cloneRewards(rewards);
      next.puzzleLog[input.puzzleId] = {
        ...existing,
        solved: true,
        attempts: Math.max(
          existing.attempts + 1,
          Number.isInteger(input.attempts) && input.attempts >= 1
            ? input.attempts
            : 1,
        ),
      };
      return next;
    }
    return rewards;
  }

  const isFirstTrySolve = input.solved && input.firstTrySolved;
  const xp = isFirstTrySolve
    ? puzzleBandXp(input.source, input.rating, input.band)
    : 0;
  const entry: PuzzleLogEntry = {
    date: input.date,
    source: input.source,
    rating: input.rating,
    band: input.band,
    focus: input.focus,
    solved: input.solved,
    firstTrySolved: isFirstTrySolve,
    attempts:
      Number.isInteger(input.attempts) && input.attempts >= 1 ? input.attempts : 1,
    xpAwarded: xp,
  };
  const next = cloneRewards(rewards);
  next.puzzleLog[input.puzzleId] = entry;
  addLedgerId(next, input.puzzleId);
  if (xp > 0) {
    next.xpBySource.puzzle += xp;
    next.granted[`puzzle:${input.puzzleId}`] = context.today;
    next.stats.firstTrySolves += 1;
    if (typeof input.rating === "number" && input.rating >= 1600) {
      next.stats.hardSolves += 1;
    }
    syncXp(next);
  }
  prunePuzzleLog(next);
  const hasXpToday = hasXpEventOn(next, context.today);
  return applyStreakBonusTo(
    next,
    context.today,
    context.activeStreak,
    context.todayReviewPass,
    hasXpToday,
  );
}

export interface PotdAttemptInput {
  puzzleId: string;
  source: "lichess-puzzle-db" | "lichess-open-masters";
  sourceId?: string;
  band: BandId;
  rating?: number | null;
  focus?: PuzzleFocus;
  date?: string;
  solved: boolean;
  firstTrySolved: boolean;
  attempts: number;
}

/** Completes a puzzle-of-the-day attempt: band XP, +5 daily bonus, POTD log. */
export function completePotdAttempt(
  rewards: RewardsData,
  input: PotdAttemptInput,
  context: PuzzleAttemptContext,
): { rewards: RewardsData; xpGained: number } {
  const date = input.date ?? context.today;
  const priorPotd = rewards.potdLog[date];
  const isFirstPotdAttempt = !priorPotd || priorPotd.attempts === 0;
  const sourceId =
    input.sourceId ??
    (input.source === "lichess-puzzle-db"
      ? input.puzzleId
      : `${date.slice(0, 7)}:${input.puzzleId.replace(/^lx-/, "").replace(/-p/, ":")}`);
  const rating = input.rating ?? null;

  let next = recordPuzzleAttempt(
    rewards,
    {
      puzzleId: input.puzzleId,
      source: input.source,
      rating,
      band: input.band,
      focus: input.focus ?? "middlegame-tactics",
      date,
      solved: input.solved,
      firstTrySolved: input.firstTrySolved,
      attempts: input.attempts,
    },
    context,
  );
  const bandXp = next.xpBySource.puzzle - rewards.xpBySource.puzzle;
  const priorAttempts = priorPotd?.attempts ?? 0;
  const solved = input.solved ? true : (priorPotd?.solved ?? false);
  let firstTrySolved = priorPotd?.firstTrySolved ?? false;
  let attempts: number;
  if (isFirstPotdAttempt) {
    firstTrySolved = input.solved && input.firstTrySolved;
    attempts = Math.max(1, input.attempts);
  } else if (input.solved && !(priorPotd?.solved ?? false)) {
    attempts = Math.max(priorAttempts + 1, input.attempts);
  } else {
    attempts = priorAttempts;
  }

  const potdKey = `potd:${date}`;
  let potdXp = 0;
  if (
    input.solved &&
    input.firstTrySolved &&
    isFirstPotdAttempt &&
    !(potdKey in rewards.granted)
  ) {
    potdXp = 5;
  }

  if (
    next === rewards ||
    isFirstPotdAttempt ||
    input.solved ||
    potdXp > 0 ||
    bandXp > 0
  ) {
    // Ensure we have mutable copies for potdLog updates.
    next =
      next === rewards && (potdXp > 0 || isFirstPotdAttempt || input.solved)
        ? cloneRewards(rewards)
        : cloneRewards(next);
    if (potdXp > 0) {
      next.granted[potdKey] = date;
      next.xpBySource.potd += potdXp;
    }
    syncXp(next);
    const entry: PotdEntry = {
      puzzleId: input.puzzleId,
      source: input.source,
      sourceId,
      band: input.band,
      solved,
      firstTrySolved,
      attempts,
      xpAwarded: (priorPotd?.xpAwarded ?? 0) + bandXp + potdXp,
    };
    next.potdLog[date] = entry;
    const dates = Object.keys(next.potdLog).sort();
    if (dates.length > MAX_POTD_LOG_ENTRIES) {
      for (const old of dates.slice(0, dates.length - MAX_POTD_LOG_ENTRIES)) {
        delete next.potdLog[old];
      }
    }
    next = applyStreakBonusTo(
      next,
      context.today,
      context.activeStreak,
      context.todayReviewPass,
      hasXpEventOn(next, context.today),
    );
  }
  return { rewards: next, xpGained: next.xp - rewards.xp };
}

export interface CheckpointAttemptInput {
  checkpointId: string;
  date: string;
  correct: boolean;
}

/** Records a checkpoint submission; never changes XP or badges. */
export function recordCheckpointAttempt(
  rewards: RewardsData,
  input: CheckpointAttemptInput,
): RewardsData {
  const existing = rewards.checkpointLog[input.checkpointId];
  const next = cloneRewards(rewards);
  next.checkpointLog[input.checkpointId] = existing
    ? { ...existing, attempts: existing.attempts + 1 }
    : { date: input.date, firstTry: input.correct, attempts: 1 };
  return next;
}

/**
 * True iff `reviews` has a passing session review dated `today` that is the
 * earliest review for that lineId today (even when its review XP is 0).
 */
export function todayReviewPass(reviews: ReviewEntry[], today: string): boolean {
  const ordered = reviews
    .map((review, index) => ({ review, index }))
    .filter(({ review }) => review.date === today)
    .sort((a, b) => {
      if (a.review.timestamp === b.review.timestamp) return a.index - b.index;
      return a.review.timestamp < b.review.timestamp ? -1 : 1;
    });
  const seen = new Set<string>();
  for (const { review } of ordered) {
    if (seen.has(review.lineId)) continue;
    seen.add(review.lineId);
    if (review.passed && review.mode === "session") return true;
  }
  return false;
}

export interface BadgeContext {
  cards: Record<string, Card>;
  streak: Streak;
  lineIdsByColor: { white?: string[]; black?: string[] };
  today?: string;
}

function latestRewardDate(rewards: RewardsData): string {
  let latest = rewards.streakXpDate ?? "";
  for (const date of Object.values(rewards.granted)) {
    if (date > latest) latest = date;
  }
  for (const date of Object.values(rewards.badges)) {
    if (date > latest) latest = date;
  }
  return latest;
}

/** Unlocks any badges whose conditions hold; keeps existing dates forever. */
export function evaluateBadges(
  rewards: RewardsData,
  context: BadgeContext,
): RewardsData {
  const date = context.today ?? latestRewardDate(rewards);
  const allMastered = (ids: string[] | undefined): boolean =>
    ids !== undefined &&
    ids.length > 0 &&
    ids.every((id) => {
      const card = context.cards[id];
      return card !== undefined && card.intervalDays >= 21;
    });
  const maxStreak = Math.max(context.streak.current, context.streak.longest);
  const white = context.lineIdsByColor.white ?? [];
  const black = context.lineIdsByColor.black ?? [];
  const allLines = [...white, ...black];
  const conditions: Record<string, boolean> = {
    "first-recall": rewards.stats.passedReviews >= 1,
    "first-mastery": Object.keys(rewards.granted).some((k) => k.startsWith("mastery:")),
    "retained-10": rewards.stats.retainedReviews >= 10,
    "streak-7": maxStreak >= 7,
    "streak-30": maxStreak >= 30,
    "puzzle-first": rewards.stats.firstTrySolves >= 1,
    "puzzle-25": rewards.stats.firstTrySolves >= 25,
    "puzzle-100": rewards.stats.firstTrySolves >= 100,
    "puzzle-hard-10": rewards.stats.hardSolves >= 10,
    "london-mastered": allMastered(white),
    "caro-mastered": allMastered(black),
    "repertoire-mastered": allMastered(allLines),
  };
  let next: RewardsData | null = null;
  for (const badge of BADGE_DEFINITIONS) {
    if (rewards.badges[badge.id]) continue;
    if (!conditions[badge.id]) continue;
    if (!next) next = cloneRewards(rewards);
    next.badges[badge.id] = date;
  }
  return next ?? rewards;
}

export function puzzleBandStats(
  rewards: RewardsData,
  band: BandId,
  options?: { excludeSources?: readonly string[] },
): { attempted: number; firstTrySolved: number } {
  const stats = bandStatsFromRewards(rewards, band);
  if (!options?.excludeSources?.includes("potd")) return stats;
  const potdIds = new Set<number | string>(
    Object.values(rewards.potdLog).map((entry) => entry.puzzleId),
  );
  if (potdIds.size === 0) return stats;
  let excludedAttempted = 0;
  let excludedFirstTry = 0;
  for (const [id, entry] of Object.entries(rewards.puzzleLog)) {
    if (entry.band !== band || !potdIds.has(id)) continue;
    excludedAttempted += 1;
    if (entry.firstTrySolved) excludedFirstTry += 1;
  }
  return {
    attempted: Math.max(0, stats.attempted - excludedAttempted),
    firstTrySolved: Math.max(0, stats.firstTrySolved - excludedFirstTry),
  };
}

function bandStatsFromRewards(
  rewards: RewardsData,
  band: BandId,
): { attempted: number; firstTrySolved: number } {
  let attempted = 0;
  let firstTrySolved = 0;
  for (const [key, bucket] of Object.entries(rewards.puzzleAggregates)) {
    const [bandKey] = key.split("|");
    if (bandKey !== band) continue;
    attempted += bucket.attempted;
    firstTrySolved += bucket.firstTrySolved;
  }
  for (const entry of Object.values(rewards.puzzleLog)) {
    if (entry.band !== band) continue;
    attempted += 1;
    if (entry.firstTrySolved) firstTrySolved += 1;
  }
  return { attempted, firstTrySolved };
}

/** Adjusts the stored starting band by exact in-app puzzle performance. */
export function plannedPuzzleBand(
  profile: ProfileData | null | undefined,
  rewards: RewardsData,
): BandId {
  const stored = profile?.chesscom?.startingBand;
  let index = stored ? DEFAULT_BAND_IDS.indexOf(stored) : 0;
  if (index < 0) index = 0;
  const statsFor = (i: number) => {
    const stats = bandStatsFromRewards(rewards, DEFAULT_BAND_IDS[i]);
    const rate = stats.attempted > 0 ? stats.firstTrySolved / stats.attempted : 0;
    return { ...stats, rate };
  };
  for (;;) {
    if (index >= 4) break;
    const stats = statsFor(index);
    if (stats.attempted >= 10 && stats.rate >= 0.7) index += 1;
    else break;
  }
  for (;;) {
    if (index <= 0) break;
    const stats = statsFor(index);
    if (stats.attempted >= 10 && stats.rate < 0.4) index -= 1;
    else break;
  }
  return DEFAULT_BAND_IDS[index];
}

/** Weakest focus with >=5 attempts and <60% first-try rate, else "all". */
export function plannedFocus(
  rewards: RewardsData,
): "all" | "london" | "caro-kann" | "middlegame-tactics" {
  const focuses = ["london", "caro-kann", "middlegame-tactics"] as const;
  const stats: Record<string, { attempted: number; firstTry: number }> = {};
  for (const focus of focuses) stats[focus] = { attempted: 0, firstTry: 0 };
  for (const [key, bucket] of Object.entries(rewards.puzzleAggregates)) {
    const [bandKey, focusKey] = key.split("|");
    if (bandKey === "own-game" || !(focusKey in stats)) continue;
    stats[focusKey].attempted += bucket.attempted;
    stats[focusKey].firstTry += bucket.firstTrySolved;
  }
  for (const entry of Object.values(rewards.puzzleLog)) {
    if (entry.band === null || entry.focus === "own-game") continue;
    if (!(entry.focus in stats)) continue;
    stats[entry.focus].attempted += 1;
    if (entry.firstTrySolved) stats[entry.focus].firstTry += 1;
  }
  let weakest: (typeof focuses)[number] | null = null;
  let lowestRate = Infinity;
  for (const focus of focuses) {
    const { attempted, firstTry } = stats[focus];
    if (attempted < 5) continue;
    const rate = firstTry / attempted;
    if (rate < 0.6 && rate < lowestRate) {
      lowestRate = rate;
      weakest = focus;
    }
  }
  return weakest ?? "all";
}

export interface PuzzleCandidate {
  id: string;
  band: string | null;
  focus: string;
  rating: number | null;
}

/** Picks up to `count` puzzles in `band`, preferring unattempted matching focus. */
export function pickPuzzleSet<T extends PuzzleCandidate>(
  puzzles: T[],
  rewards: RewardsData,
  band: BandId,
  focus: "all" | "london" | "caro-kann" | "middlegame-tactics",
  count = 5,
  excludeIds: string[] = [],
): T[] {
  const excluded = new Set(excludeIds);
  const attempted = new Set([
    ...Object.keys(rewards.puzzleLog),
    ...rewards.puzzleLedger,
  ]);
  const inBand = puzzles
    .map((puzzle, index) => ({ puzzle, index }))
    .filter(({ puzzle }) => puzzle.band === band && !excluded.has(puzzle.id))
    .sort(
      (a, b) =>
        (a.puzzle.rating ?? 0) - (b.puzzle.rating ?? 0) || a.index - b.index,
    )
    .map(({ puzzle }) => puzzle);
  const unattempted = inBand.filter((puzzle) => !attempted.has(puzzle.id));
  const preferred =
    focus === "all"
      ? unattempted
      : [
          ...unattempted.filter((puzzle) => puzzle.focus === focus),
          ...unattempted.filter((puzzle) => puzzle.focus !== focus),
        ];
  const chosen = preferred.slice(0, count);
  if (chosen.length < count) {
    const chosenIds = new Set(chosen.map((puzzle) => puzzle.id));
    for (const puzzle of inBand) {
      if (chosen.length >= count) break;
      if (!chosenIds.has(puzzle.id)) {
        chosen.push(puzzle);
        chosenIds.add(puzzle.id);
      }
    }
  }
  return chosen;
}

export interface PotdPuzzleRecord {
  id: string;
  band: string | null;
  focus?: string;
  source?: string;
  sourceId?: string;
  rating?: number | null;
}

export interface CorePackLike {
  dailyCount?: number;
  puzzles: PotdPuzzleRecord[];
  dailyIndexes?: number[];
}

/** Freezes today's deterministic core-pack puzzle in `rewards.potdLog[today]`. */
export function ensurePuzzleOfDay(
  rewards: RewardsData,
  _profile: ProfileData | null | undefined,
  corePack: CorePackLike,
  today: string,
): { rewards: RewardsData; entry: PotdEntry } {
  const existing = rewards.potdLog[today];
  if (existing) return { rewards, entry: existing };
  const count = corePack.dailyCount ?? corePack.puzzles.length;
  if (!isIsoDate(today) || corePack.puzzles.length === 0 || count <= 0) {
    throw new Error("Cannot select a puzzle of the day without valid core content.");
  }
  const [year, month, day] = today.split("-").map(Number);
  const days = Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
  const k = ((days % count) + count) % count;
  const puzzle = corePack.puzzles[k % corePack.puzzles.length];
  const isOpenMasters = puzzle.id.startsWith("lx-");
  const source = isOpenMasters ? "lichess-open-masters" : "lichess-puzzle-db";
  const sourceId =
    puzzle.sourceId ??
    (isOpenMasters
      ? `${today.slice(0, 7)}:${puzzle.id.replace(/^lx-/, "").replace(/-p/, ":")}`
      : puzzle.id);
  const band: BandId =
    puzzle.band !== null && BAND_SET.has(puzzle.band)
      ? (puzzle.band as BandId)
      : "800-999";
  const entry: PotdEntry = {
    puzzleId: puzzle.id,
    source,
    sourceId,
    band,
    solved: false,
    firstTrySolved: false,
    attempts: 0,
    xpAwarded: 0,
  };
  const next = cloneRewards(rewards);
  next.potdLog[today] = entry;
  const dates = Object.keys(next.potdLog).sort();
  if (dates.length > MAX_POTD_LOG_ENTRIES) {
    for (const old of dates.slice(0, dates.length - MAX_POTD_LOG_ENTRIES)) {
      delete next.potdLog[old];
    }
  }
  return { rewards: next, entry };
}
