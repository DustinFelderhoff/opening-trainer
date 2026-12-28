import { getActivityDb } from "../storage";
import { isDay, KIND_REGISTRY, type ActivityEvent, type DayRollup, type PositionStats } from "./model";
import type { Milestone } from "./milestones";

/** What goes in an export file: counters, rollups and milestones, plus the kept events. */
export async function exportActivity(): Promise<Record<string, unknown>> {
  const db = await getActivityDb();
  const [positionStats, rollups, milestones, events] = await Promise.all([
    db.getAll("positionStats"),
    db.getAll("rollups"),
    db.getAll("milestones"),
    db.getAll("events"),
  ]);
  return { v: 1, positionStats, rollups, milestones, events };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const validStats = (value: unknown): value is PositionStats =>
  isRecord(value) &&
  typeof value.key === "string" &&
  typeof value.attempts === "number" &&
  typeof value.passes === "number" &&
  typeof value.misses === "number" &&
  typeof value.hints === "number" &&
  typeof value.cleanSince === "number" &&
  isDay(value.firstDay) &&
  isDay(value.lastDay) &&
  (value.lastMissDay === null || isDay(value.lastMissDay)) &&
  Array.isArray(value.wrong);

const validRollup = (value: unknown): value is DayRollup =>
  isRecord(value) && typeof value.key === "string" && isDay(value.day) && typeof value.attempts === "number";

const validMilestone = (value: unknown): value is Milestone =>
  isRecord(value) && typeof value.id === "string" && isDay(value.day);

/**
 * Replaces the activity stores with the file's activity (the same "replace" the progress import
 * does). Malformed rows are skipped, not fatal; events of kinds this version does not know are
 * kept so a newer app's data survives a round trip.
 */
export async function importActivity(data: Record<string, unknown> | undefined): Promise<void> {
  if (!data) return;
  const db = await getActivityDb();
  const tx = db.transaction(["events", "positionStats", "rollups", "milestones"], "readwrite");
  await Promise.all([
    tx.objectStore("events").clear(),
    tx.objectStore("positionStats").clear(),
    tx.objectStore("rollups").clear(),
    tx.objectStore("milestones").clear(),
  ]);
  const rows = (key: string) => (Array.isArray(data[key]) ? (data[key] as unknown[]) : []);
  for (const row of rows("positionStats")) if (validStats(row)) await tx.objectStore("positionStats").put(row);
  for (const row of rows("rollups")) if (validRollup(row)) await tx.objectStore("rollups").put(row);
  for (const row of rows("milestones")) if (validMilestone(row)) await tx.objectStore("milestones").put(row);
  for (const row of rows("events")) {
    if (isRecord(row) && typeof row.id === "string" && isDay(row.day) && typeof row.kind === "string") {
      const known = KIND_REGISTRY[row.kind];
      if (!known || known.validate(isRecord(row.data) ? row.data : {})) {
        await tx.objectStore("events").put(row as unknown as ActivityEvent);
      }
    }
  }
  await tx.done;
}
