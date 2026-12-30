import { specForCard } from "../openingSpec";
import { getActivityDb } from "../storage";
import {
  applyAttempt,
  applyPuzzleToDay,
  applyToDay,
  clampDay,
  CLEAN_PASSES_TO_CLEAR,
  daysBefore,
  dayRollupKey,
  emptyDayRollup,
  emptyStats,
  POSITION_ATTEMPT,
  PUZZLE_ATTEMPT,
  rankWeak,
  RETENTION_DAYS,
  type ActivityEvent,
  type DayRollup,
  type PositionStats,
} from "./model";
import type { Milestone } from "./milestones";

/** Soft cap on stored events (~150 bytes each, so about 3 MB). Oldest go first past it. */
export const MAX_EVENTS = 20000;

/**
 * Writes finished events: the raw event, the position counters and today's rollup, all in one
 * transaction, so a crash can never leave them disagreeing.
 */
export async function recordEvents(events: ActivityEvent[], today: string): Promise<void> {
  if (events.length === 0) return;
  const db = await getActivityDb();
  const tx = db.transaction(["events", "positionStats", "rollups", "milestones"], "readwrite");
  const eventsStore = tx.objectStore("events");
  const statsStore = tx.objectStore("positionStats");
  const rollupStore = tx.objectStore("rollups");
  const milestoneStore = tx.objectStore("milestones");
  const milestoneIds = new Set((await milestoneStore.getAllKeys()) as string[]);

  const stats = new Map<string, PositionStats>();
  const rolls = new Map<string, DayRollup>();
  for (const raw of events) {
    const event: ActivityEvent = { ...raw, day: clampDay(raw.day, today) };
    await eventsStore.put(event);
    if (event.kind === PUZZLE_ATTEMPT) {
      const key = dayRollupKey(event.day);
      const roll =
        rolls.get(key) ??
        (((await rollupStore.get(key)) as DayRollup | undefined) ?? emptyDayRollup(event.day));
      rolls.set(key, applyPuzzleToDay(roll, event));
      continue;
    }
    if (event.kind !== POSITION_ATTEMPT || !event.subject) continue;

    let current = stats.get(event.subject);
    let firstTime = false;
    if (!current) {
      const saved = (await statsStore.get(event.subject)) as PositionStats | undefined;
      firstTime = !saved;
      current = saved ?? emptyStats(event.subject, event.day);
    }
    const updated = applyAttempt(current, event);
    stats.set(event.subject, updated);
    if (
      updated.lastMissDay !== null &&
      updated.cleanSince >= CLEAN_PASSES_TO_CLEAR
    ) {
      const milestoneId = `weak-cleared:${event.subject}`;
      if (!milestoneIds.has(milestoneId)) {
        milestoneIds.add(milestoneId);
        await milestoneStore.put({
          id: milestoneId,
          day: event.day,
          opening: specForCard(event.subject)?.id ?? null,
        } as Milestone);
      }
    }

    const rollKey = dayRollupKey(event.day);
    let roll = rolls.get(rollKey);
    if (!roll) {
      roll = ((await rollupStore.get(rollKey)) as DayRollup | undefined) ?? emptyDayRollup(event.day);
    }
    rolls.set(rollKey, applyToDay(roll, event, firstTime));
  }
  for (const value of stats.values()) await statsStore.put(value);
  for (const value of rolls.values()) await rollupStore.put(value);
  await tx.done;
}

/**
 * Deletes raw events older than the retention window, then the oldest ones if the soft cap is
 * exceeded. Rollups, counters and milestones are already written, so this only ever deletes.
 */
export async function pruneEvents(
  today: string,
  retentionDays: number = RETENTION_DAYS,
): Promise<number> {
  const db = await getActivityDb();
  const tx = db.transaction("events", "readwrite");
  const store = tx.objectStore("events");
  // Ids are "YYYY-MM-DD-...": every id of the cutoff day sorts after the bare date, so this
  // deletes only days strictly before the cutoff.
  const cutoff = daysBefore(today, retentionDays);
  let removed = 0;
  let cursor = await store.openCursor(IDBKeyRange.upperBound(cutoff, true));
  while (cursor) {
    await cursor.delete();
    removed += 1;
    cursor = await cursor.continue();
  }
  let count = await store.count();
  if (count > MAX_EVENTS) {
    let oldest = await store.openCursor();
    while (oldest && count > MAX_EVENTS) {
      await oldest.delete();
      removed += 1;
      count -= 1;
      oldest = await oldest.continue();
    }
  }
  await tx.done;
  return removed;
}

export async function loadAllStats(): Promise<PositionStats[]> {
  const db = await getActivityDb();
  return (await db.getAll("positionStats")) as PositionStats[];
}

/** The positions to work on, most recently missed first. */
export async function loadWeakSpots(limit = 20): Promise<PositionStats[]> {
  return rankWeak(await loadAllStats()).slice(0, limit);
}

export async function loadDayRollups(): Promise<DayRollup[]> {
  const db = await getActivityDb();
  const all = (await db.getAll("rollups")) as Array<{ key: string }>;
  return all.filter((row) => row.key.startsWith("day:")) as DayRollup[];
}

export async function countEvents(): Promise<number> {
  const db = await getActivityDb();
  return db.count("events");
}
