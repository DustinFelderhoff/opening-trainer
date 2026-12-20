import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { isIsoDate, MIN_EASE } from "./srs";
import type {
  Card,
  ProgressData,
  ReviewEntry,
  ReviewMode,
  Streak,
} from "./types";

const DB_NAME = "opening-trainer";
const DB_VERSION = 1;
const APP_ID = "opening-trainer";
const EXPORT_VERSION = 1;

type MetaRecord = { key: string; value: unknown };

interface TrainerDB extends DBSchema {
  cards: { key: string; value: Card };
  reviews: { key: string; value: ReviewEntry };
  meta: { key: string; value: MetaRecord };
}

let dbPromise: Promise<IDBPDatabase<TrainerDB>> | null = null;

function getDB(): Promise<IDBPDatabase<TrainerDB>> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is not available in this browser."));
  }
  if (!dbPromise) {
    dbPromise = openDB<TrainerDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("cards")) {
          db.createObjectStore("cards", { keyPath: "lineId" });
        }
        if (!db.objectStoreNames.contains("reviews")) {
          db.createObjectStore("reviews", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("meta")) {
          db.createObjectStore("meta", { keyPath: "key" });
        }
      },
      blocked() {
        console.warn("Opening Trainer database upgrade is blocked by another tab.");
      },
    });
  }
  return dbPromise;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readStreak(value: unknown): Streak {
  if (isRecord(value)) {
    const { current, longest, lastReviewDate } = value;
    if (
      typeof current === "number" &&
      Number.isInteger(current) &&
      current >= 0 &&
      typeof longest === "number" &&
      Number.isInteger(longest) &&
      longest >= 0 &&
      (lastReviewDate === null || isIsoDateString(lastReviewDate))
    ) {
      return { current, longest, lastReviewDate };
    }
  }
  return { current: 0, longest: 0, lastReviewDate: null };
}

function readIntroduced(value: unknown): Record<string, string> {
  if (!isRecord(value)) {
    return {};
  }
  const introduced: Record<string, string> = {};
  for (const [lineId, date] of Object.entries(value)) {
    if (typeof date === "string" && isIsoDate(date)) {
      introduced[lineId] = date;
    }
  }
  return introduced;
}

function isIsoDateString(value: unknown): value is string {
  return typeof value === "string" && isIsoDate(value);
}

/** Loads cards, the review log, streak and introduction dates from IndexedDB. */
export async function loadProgress(): Promise<ProgressData> {
  const db = await getDB();
  const tx = db.transaction(["cards", "reviews", "meta"], "readonly");
  const cardsRequest = tx.objectStore("cards").getAll();
  const reviewsRequest = tx.objectStore("reviews").getAll();
  const streakRequest = tx.objectStore("meta").get("streak");
  const introducedRequest = tx.objectStore("meta").get("introduced");
  const [cardRows, reviewRows, streakRow, introducedRow] = await Promise.all([
    cardsRequest,
    reviewsRequest,
    streakRequest,
    introducedRequest,
  ]);
  await tx.done;

  const cards: Record<string, Card> = {};
  for (const card of cardRows) {
    cards[card.lineId] = card;
  }
  const reviews = [...reviewRows].sort((a, b) =>
    a.timestamp === b.timestamp
      ? a.id.localeCompare(b.id)
      : a.timestamp.localeCompare(b.timestamp),
  );
  return {
    cards,
    reviews,
    streak: readStreak(streakRow?.value),
    introduced: readIntroduced(introducedRow?.value),
  };
}

/** Replaces the persisted snapshot in IndexedDB with `data`. */
export async function saveProgress(data: ProgressData): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(["cards", "reviews", "meta"], "readwrite");
  const cardsStore = tx.objectStore("cards");
  const reviewsStore = tx.objectStore("reviews");
  const metaStore = tx.objectStore("meta");

  // Queue every request synchronously so the transaction never goes inactive.
  const requests: Array<Promise<unknown>> = [
    cardsStore.clear(),
    reviewsStore.clear(),
    metaStore.clear(),
  ];
  for (const card of Object.values(data.cards)) {
    requests.push(cardsStore.put(card));
  }
  for (const review of data.reviews) {
    requests.push(reviewsStore.put(review));
  }
  requests.push(
    metaStore.put({ key: "streak", value: data.streak }),
    metaStore.put({ key: "introduced", value: data.introduced }),
  );
  await Promise.all(requests);
  await tx.done;
}

/** Removes all persisted progress. */
export async function clearProgress(): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(["cards", "reviews", "meta"], "readwrite");
  await Promise.all([
    tx.objectStore("cards").clear(),
    tx.objectStore("reviews").clear(),
    tx.objectStore("meta").clear(),
  ]);
  await tx.done;
}

/** Serialises progress for moving between phone and PC. */
export function exportJSON(data: ProgressData, now: Date = new Date()): string {
  return JSON.stringify(
    {
      app: APP_ID,
      version: EXPORT_VERSION,
      exportedAt: now.toISOString(),
      progress: data,
    },
    null,
    2,
  );
}

function parseCard(lineId: string, value: unknown): Card {
  if (!isRecord(value)) {
    failImport(`Card "${lineId}" is not an object.`);
  }
  const { lineId: storedLineId, ease, intervalDays, reps, due, lapses } = value;
  if (storedLineId !== lineId) {
    failImport(`Card "${lineId}" has a mismatched lineId.`);
  }
  if (typeof ease !== "number" || !Number.isFinite(ease) || ease < MIN_EASE) {
    failImport(`Card "${lineId}" has an invalid ease.`);
  }
  if (
    typeof intervalDays !== "number" ||
    !Number.isFinite(intervalDays) ||
    intervalDays < 0
  ) {
    failImport(`Card "${lineId}" has an invalid interval.`);
  }
  if (typeof reps !== "number" || !Number.isInteger(reps) || reps < 0) {
    failImport(`Card "${lineId}" has an invalid rep count.`);
  }
  if (!isIsoDateString(due)) {
    failImport(`Card "${lineId}" has an invalid due date.`);
  }
  if (typeof lapses !== "number" || !Number.isInteger(lapses) || lapses < 0) {
    failImport(`Card "${lineId}" has an invalid lapse count.`);
  }
  return { lineId, ease, intervalDays, reps, due, lapses };
}

function parseReview(value: unknown, index: number): ReviewEntry {
  if (!isRecord(value)) {
    failImport(`Review entry ${index + 1} is not an object.`);
  }
  const { id, lineId, date, passed, mode, timestamp } = value;
  if (typeof id !== "string" || id.length === 0) {
    failImport(`Review entry ${index + 1} has an invalid id.`);
  }
  if (typeof lineId !== "string" || lineId.length === 0) {
    failImport(`Review entry ${index + 1} has an invalid lineId.`);
  }
  if (!isIsoDateString(date)) {
    failImport(`Review entry ${index + 1} has an invalid date.`);
  }
  if (typeof passed !== "boolean") {
    failImport(`Review entry ${index + 1} has an invalid pass flag.`);
  }
  if (mode !== "session" && mode !== "practice") {
    failImport(`Review entry ${index + 1} has an invalid mode.`);
  }
  const normalizedMode: ReviewMode = mode;
  let normalizedTimestamp: string;
  if (timestamp === undefined) {
    normalizedTimestamp = `${date}T12:00:00.000Z`;
  } else if (typeof timestamp !== "string" || timestamp.length === 0) {
    failImport(`Review entry ${index + 1} has an invalid timestamp.`);
  } else {
    normalizedTimestamp = timestamp;
  }
  return {
    id,
    lineId,
    date,
    passed,
    mode: normalizedMode,
    timestamp: normalizedTimestamp,
  };
}

function parseStreak(value: unknown): Streak {
  if (!isRecord(value)) {
    failImport("Progress streak is missing or invalid.");
  }
  const { current, longest, lastReviewDate } = value;
  if (typeof current !== "number" || !Number.isInteger(current) || current < 0) {
    failImport("Streak current count is invalid.");
  }
  if (typeof longest !== "number" || !Number.isInteger(longest) || longest < 0) {
    failImport("Streak longest count is invalid.");
  }
  if (lastReviewDate !== null && !isIsoDateString(lastReviewDate)) {
    failImport("Streak last review date is invalid.");
  }
  return { current, longest, lastReviewDate };
}

export const IMPORT_FAILED_SUFFIX = "Your progress was not changed.";

/** Builds the consistent user-facing message for any failed progress import. */
export function importFailureMessage(detail: string): string {
  const trimmed = detail.trim();
  const normalized =
    trimmed.length > 0
      ? `${trimmed[0].toLowerCase()}${trimmed.slice(1)}`
      : "the file could not be read.";
  const punctuation = normalized.endsWith(".") ? "" : ".";
  return `Import failed: ${normalized}${punctuation} ${IMPORT_FAILED_SUFFIX}`;
}

function failImport(detail: string): never {
  throw new Error(importFailureMessage(detail));
}

export type ProgressImportResult =
  | { ok: true; data: ProgressData }
  | { ok: false; message: string };

/**
 * Reads and validates a selected progress file, turning any read or validation
 * failure into a user-readable message rather than an unhandled rejection.
 */
export async function readProgressFile(file: {
  text(): Promise<string>;
}): Promise<ProgressImportResult> {
  let text: string;
  try {
    text = await file.text();
  } catch {
    return { ok: false, message: importFailureMessage("could not read that file.") };
  }
  try {
    return { ok: true, data: importJSON(text) };
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.startsWith("Import failed:") &&
      error.message.endsWith(IMPORT_FAILED_SUFFIX)
    ) {
      return { ok: false, message: error.message };
    }
    return {
      ok: false,
      message: importFailureMessage(
        error instanceof Error && error.message
          ? error.message
          : "could not read that file.",
      ),
    };
  }
}

/**
 * Parses and validates an export produced by `exportJSON`.
 * Throws an Error with a user-readable message when the file cannot be imported.
 */
export function importJSON(json: string): ProgressData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    failImport("that file is not valid JSON.");
  }
  if (!isRecord(parsed)) {
    failImport(`that file is not an Opening Trainer progress export.`);
  }
  if (parsed.app !== APP_ID) {
    failImport(`that file is not an Opening Trainer progress export.`);
  }
  if (parsed.version !== EXPORT_VERSION) {
    failImport(`Unsupported progress export version: ${String(parsed.version)}.`);
  }
  const raw = parsed.progress;
  if (!isRecord(raw)) {
    failImport("The progress export is missing its progress data.");
  }
  if (!isRecord(raw.cards)) {
    failImport("The progress export has invalid cards.");
  }
  const cards: Record<string, Card> = {};
  for (const [lineId, value] of Object.entries(raw.cards)) {
    cards[lineId] = parseCard(lineId, value);
  }
  if (!Array.isArray(raw.reviews)) {
    failImport("The progress export has an invalid review log.");
  }
  const reviews = raw.reviews.map((value, index) => parseReview(value, index));
  const seenReviewIds = new Set<string>();
  for (const review of reviews) {
    if (seenReviewIds.has(review.id)) {
      failImport("The progress export contains duplicate review ids.");
    }
    seenReviewIds.add(review.id);
  }
  const streak = parseStreak(raw.streak);
  let introduced: Record<string, string> = {};
  if (raw.introduced !== undefined) {
    if (!isRecord(raw.introduced)) {
      failImport("The progress export has invalid introduction dates.");
    }
    for (const [lineId, date] of Object.entries(raw.introduced)) {
      if (!isIsoDateString(date)) {
        failImport(`Introduction date for "${lineId}" is invalid.`);
      }
      introduced = { ...introduced, [lineId]: date };
    }
  }
  return { cards, reviews, streak, introduced };
}
