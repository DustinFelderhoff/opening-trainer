import checkpointsFile from "../../content/plans/checkpoints.json";
import { isIsoDate } from "./srs";
import type {
  BandId,
  CheckpointLogEntry,
  PotdEntry,
  PuzzleFocus,
  PuzzleLogAggregate,
  PuzzleLogEntry,
  PuzzleSourceId,
  RewardsData,
} from "./types";

export const MAX_PUZZLE_LOG_ENTRIES = 1000;
export const MAX_POTD_LOG_ENTRIES = 400;

const BAND_IDS: readonly BandId[] = [
  "800-999",
  "1000-1199",
  "1200-1399",
  "1400-1599",
  "1600-1800",
];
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
const BADGE_IDS = new Set([
  "first-recall",
  "first-mastery",
  "retained-10",
  "streak-7",
  "streak-30",
  "puzzle-first",
  "puzzle-25",
  "puzzle-100",
  "puzzle-hard-10",
  "london-mastered",
  "caro-mastered",
  "repertoire-mastered",
]);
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
