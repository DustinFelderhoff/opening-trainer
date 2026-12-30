import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import {
  emptyGateCache,
  type CheckpointGateCache,
} from "./checkpointGate";
import {
  decodeCompactJson,
  encodeAttemptRolling,
  encodeCompactJson,
  encodeMistakeRolling,
  encodeReviewRolling,
} from "./codec";
import { emptyProfile, readProfile } from "./profile";
import { emptyRewards, readRewards } from "./rewards";
import { addDays, isIsoDate, MIN_EASE, todayISO } from "./srs";
import { emptyStreakMeta, readStreakMeta } from "./streak";
import type {
  Card,
  ProgressData,
  ReviewEntry,
  ReviewMode,
  Streak,
} from "./types";

const DB_NAME = "opening-trainer";
export const DB_VERSION = 3;

/** Activity-capture stores (added in DB v3). Cards, reviews and meta are untouched by them. */
export const ACTIVITY_STORES = ["events", "positionStats", "rollups", "milestones", "activityMeta"] as const;
export type ActivityStoreName = (typeof ACTIVITY_STORES)[number];
const ACTIVITY_KEY_PATHS: Record<ActivityStoreName, string> = {
  events: "id",
  positionStats: "key",
  rollups: "key",
  milestones: "id",
  activityMeta: "key",
};
const APP_ID = "opening-trainer";
export const EXPORT_VERSION = 2;
export const SUPPORTED_IMPORT_VERSIONS = [1, 2] as const;

export const NEWER_DATABASE_MESSAGE =
  "Your saved progress was created by a newer version of Opening Trainer. Update the app to open it. Your saved progress was not changed.";

export function isNewerDatabaseError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.message === NEWER_DATABASE_MESSAGE ||
      (error.name === "VersionError" && /newer version|version/i.test(error.message)))
  );
}

type MetaRecord = { key: string; value: unknown };

interface TrainerDB extends DBSchema {
  cards: { key: string; value: Card };
  reviews: { key: string; value: ReviewEntry };
  meta: { key: string; value: MetaRecord };
  events: { key: string; value: { id: string } };
  positionStats: { key: string; value: { key: string } };
  rollups: { key: string; value: { key: string } };
  milestones: { key: string; value: { id: string } };
  activityMeta: { key: string; value: { key: string; value: unknown } };
}

/** The shared database, for the activity modules (same connection as progress). */
export function getActivityDb(): Promise<IDBPDatabase<TrainerDB>> {
  return getDB();
}

let dbPromise: Promise<IDBPDatabase<TrainerDB>> | null = null;
/**
 * Settled chain of writes started on this tab. A read or an export must never
 * see the database before an earlier save has landed (saves are fire-and-forget
 * in the UI). The chain itself never rejects, so a failed save cannot wedge it.
 */
let writesDone: Promise<void> = Promise.resolve();

export interface UpgradeDbLike {
  objectStoreNames: { contains(name: string): boolean };
  createObjectStore(name: string, options?: { keyPath?: string }): unknown;
}

export interface UpgradeTxLike {
  objectStore(name: string): {
    put(value: MetaRecord): unknown;
  };
}

/**
 * IndexedDB schema migration path. v1 -> v2 is additive: cards, reviews and
 * existing meta records are left untouched while a schema marker is written.
 */
export function upgradeTrainerDatabase(
  db: UpgradeDbLike,
  oldVersion: number,
  transaction?: UpgradeTxLike,
): void {
  if (!db.objectStoreNames.contains("cards")) {
    db.createObjectStore("cards", { keyPath: "lineId" });
  }
  if (!db.objectStoreNames.contains("reviews")) {
    db.createObjectStore("reviews", { keyPath: "id" });
  }
  if (!db.objectStoreNames.contains("meta")) {
    db.createObjectStore("meta", { keyPath: "key" });
  }
  // v3 (additive): activity capture. Event ids start with the day, so no index is needed.
  for (const name of ACTIVITY_STORES) {
    if (!db.objectStoreNames.contains(name)) {
      db.createObjectStore(name, { keyPath: ACTIVITY_KEY_PATHS[name] });
    }
  }
  if (oldVersion >= 1 && oldVersion < 2 && transaction) {
    void transaction.objectStore("meta").put({ key: "schemaVersion", value: 2 });
  }
}

function getDB(): Promise<IDBPDatabase<TrainerDB>> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is not available in this browser."));
  }
  if (!dbPromise) {
    const request = openDB<TrainerDB>(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion, _newVersion, transaction) {
        upgradeTrainerDatabase(db, oldVersion, transaction);
      },
      blocked() {
        console.warn("Opening Trainer database upgrade is blocked by another tab.");
      },
    }).catch((error: unknown) => {
      dbPromise = null;
      if (
        error instanceof DOMException &&
        (error.name === "VersionError" ||
          /requested version|newer version/i.test(error.message))
      ) {
        const wrapped = new Error(NEWER_DATABASE_MESSAGE);
        wrapped.name = "VersionError";
        throw wrapped;
      }
      if (error instanceof Error && error.name === "VersionError") {
        const wrapped = new Error(NEWER_DATABASE_MESSAGE);
        wrapped.name = "VersionError";
        throw wrapped;
      }
      throw error;
    });
    dbPromise = request;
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

/** Reads one meta record's value (used for coach packs/caches/gate state). */
export async function getMetaValue(key: string): Promise<unknown> {
  const db = await getDB();
  const row = await db.get("meta", key);
  return row?.value;
}

/** Writes one meta record without touching progress or other meta keys. */
export async function setMetaValue(key: string, value: unknown): Promise<void> {
  const db = await getDB();
  await db.put("meta", { key, value });
}

/** Loads the cached checkpoint-gate results from meta["checkpointGate"]. */
export async function loadCheckpointGateCache(): Promise<CheckpointGateCache> {
  const db = await getDB();
  const row = await db.get("meta", "checkpointGate");
  const value = row?.value;
  if (
    isRecord(value) &&
    typeof value.cacheVersion === "string" &&
    isRecord(value.results)
  ) {
    return value as unknown as CheckpointGateCache;
  }
  return emptyGateCache();
}

/** Persists checkpoint-gate results in meta["checkpointGate"]. */
export async function saveCheckpointGateCache(
  cache: CheckpointGateCache,
): Promise<void> {
  const db = await getDB();
  await db.put("meta", { key: "checkpointGate", value: cache });
}

/** Loads cards, the review log, streak, introduction dates, rewards and profile. */
export async function loadProgress(): Promise<ProgressData> {
  await writesDone;
  const db = await getDB();
  const tx = db.transaction(["cards", "reviews", "meta"], "readonly");
  const cardsRequest = tx.objectStore("cards").getAll();
  const reviewsRequest = tx.objectStore("reviews").getAll();
  const streakRequest = tx.objectStore("meta").get("streak");
  const introducedRequest = tx.objectStore("meta").get("introduced");
  const rewardsRequest = tx.objectStore("meta").get("rewards");
  const rewardsCompactRequest = tx.objectStore("meta").get("rewardsCompacted");
  const profileRequest = tx.objectStore("meta").get("profile");
  const streakMetaRequest = tx.objectStore("meta").get("streakMeta");
  const [
    cardRows,
    reviewRows,
    streakRow,
    introducedRow,
    rewardsRow,
    rewardsCompactRow,
    profileRow,
    streakMetaRow,
  ] = await Promise.all([
    cardsRequest,
    reviewsRequest,
    streakRequest,
    introducedRequest,
    rewardsRequest,
    rewardsCompactRequest,
    profileRequest,
    streakMetaRequest,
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
  let rewardsValue: unknown = rewardsRow?.value;
  if (rewardsValue === undefined && rewardsCompactRow?.value instanceof Uint8Array) {
    try {
      rewardsValue = decodeCompactJson(rewardsCompactRow.value);
    } catch {
      rewardsValue = undefined;
    }
  }
  return {
    cards,
    reviews,
    streak: readStreak(streakRow?.value),
    introduced: readIntroduced(introducedRow?.value),
    rewards: readRewards(rewardsValue),
    profile: readProfile(profileRow?.value),
    streakMeta: readStreakMeta(streakMetaRow?.value),
  };
}

/** Review log kept on the device: recent days only (the activity record holds the long-term view). */
export const REVIEW_KEEP_DAYS = 60;
export const REVIEW_KEEP_MAX = 2000;

/** Newest reviews only: within REVIEW_KEEP_DAYS of today and at most REVIEW_KEEP_MAX. */
export function trimReviews(reviews: ReviewEntry[], today: string = todayISO()): ReviewEntry[] {
  const cutoff = addDays(today, -REVIEW_KEEP_DAYS);
  const recent = reviews.filter((review) => review.date >= cutoff);
  return recent.length > REVIEW_KEEP_MAX ? recent.slice(-REVIEW_KEEP_MAX) : recent;
}

function sameCard(a: Card, b: Card): boolean {
  return (
    a.ease === b.ease &&
    a.intervalDays === b.intervalDays &&
    a.reps === b.reps &&
    a.due === b.due &&
    a.lapses === b.lapses
  );
}

/** Replaces the persisted snapshot in IndexedDB with `data` (writing only the differences). */
export function saveProgress(
  data: ProgressData,
  extraMeta?: Record<string, unknown>,
): Promise<void> {
  const done = writeProgress(data, extraMeta);
  const settled = done.then(
    () => undefined,
    () => undefined,
  );
  writesDone = writesDone.then(() => settled);
  return done;
}

async function writeProgress(
  data: ProgressData,
  extraMeta?: Record<string, unknown>,
): Promise<void> {
  const db = await getDB();
  const existingAttempt = await db.get("meta", "attemptLog");
  const existingMistake = await db.get("meta", "mistakeLog");
  const tx = db.transaction(["cards", "reviews", "meta"], "readwrite");
  const cardsStore = tx.objectStore("cards");
  const reviewsStore = tx.objectStore("reviews");
  const metaStore = tx.objectStore("meta");

  // Write only what differs from what is stored (reads are cheap; clear + rewrite was not), and
  // keep the review log bounded. The comparison is against the database itself, so a second
  // tab's earlier write is still overwritten the same way the old full rewrite did.
  const [storedCards, storedReviewIds] = await Promise.all([
    cardsStore.getAll(),
    reviewsStore.getAllKeys(),
  ]);
  const reviews = trimReviews(data.reviews);
  const requests: Array<Promise<unknown>> = [];
  const storedById = new Map(storedCards.map((card) => [card.lineId, card]));
  for (const card of Object.values(data.cards)) {
    const stored = storedById.get(card.lineId);
    if (!stored || !sameCard(stored, card)) requests.push(cardsStore.put(card));
  }
  for (const lineId of storedById.keys()) {
    if (!(lineId in data.cards)) requests.push(cardsStore.delete(lineId));
  }
  const keepIds = new Set(reviews.map((review) => review.id));
  const haveIds = new Set(storedReviewIds as string[]);
  for (const review of reviews) {
    if (!haveIds.has(review.id)) requests.push(reviewsStore.put(review));
  }
  for (const id of haveIds) {
    if (!keepIds.has(id)) requests.push(reviewsStore.delete(id));
  }
  const rewards = data.rewards ?? emptyRewards();
  const profile = data.profile ?? emptyProfile();
  const streakMeta = data.streakMeta ?? emptyStreakMeta();
  requests.push(
    metaStore.put({ key: "streak", value: data.streak }),
    metaStore.put({ key: "introduced", value: data.introduced }),
    metaStore.put({ key: "rewards", value: rewards }),
    metaStore.put({ key: "profile", value: profile }),
    metaStore.put({ key: "streakMeta", value: streakMeta }),
    metaStore.put({ key: "reviewsRolling", value: encodeReviewRolling(reviews) }),
    metaStore.put({ key: "rewardsCompacted", value: encodeCompactJson(rewards) }),
    metaStore.put({
      key: "attemptLog",
      value: existingAttempt?.value ?? encodeAttemptRolling([]),
    }),
    metaStore.put({
      key: "mistakeLog",
      value: existingMistake?.value ?? encodeMistakeRolling([]),
    }),
  );
  for (const [key, value] of Object.entries(extraMeta ?? {})) {
    requests.push(metaStore.put({ key, value }));
  }
  await Promise.all(requests);
  await tx.done;
}

/** Removes all persisted progress. */
export async function clearProgress(): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(["cards", "reviews", "meta", ...ACTIVITY_STORES], "readwrite");
  await Promise.all([
    tx.objectStore("cards").clear(),
    tx.objectStore("reviews").clear(),
    tx.objectStore("meta").clear(),
    ...ACTIVITY_STORES.map((name) => tx.objectStore(name).clear()),
  ]);
  await tx.done;
}

/** Serialises progress for moving between phone and PC (export format v2). */
export function exportJSON(
  data: ProgressData,
  now: Date = new Date(),
  activity?: Record<string, unknown>,
  appVersion: string = __APP_VERSION__,
): string {
  return JSON.stringify(
    {
      app: APP_ID,
      version: EXPORT_VERSION,
      exportedAt: now.toISOString(),
      // Additive and optional fields, so the export version stays 2 and older files still import.
      ...(appVersion ? { appVersion } : {}),
      ...(activity ? { activity } : {}),
      progress: {
        cards: data.cards,
        reviews: data.reviews,
        streak: data.streak,
        introduced: data.introduced,
        rewards: data.rewards ?? emptyRewards(),
        profile: data.profile ?? emptyProfile(),
        streakMeta: data.streakMeta ?? emptyStreakMeta(),
      },
    },
    null,
    2,
  );
}

/**
 * Serialises the persisted snapshot for export. Reads from storage (after any
 * in-flight save) instead of an in-memory snapshot that may still be the empty
 * initial state while the app's async progress load is running.
 */
export async function exportProgressJSON(
  now: Date = new Date(),
  activity?: Record<string, unknown>,
  appVersion: string = __APP_VERSION__,
): Promise<string> {
  return exportJSON(await loadProgress(), now, activity, appVersion);
}

export interface ProgressSummary {
  cards: number;
  reviews: number;
  lastActivity: string | null;
}

/** Counts and last activity date used by the import confirmation. */
export function progressSummary(data: ProgressData): ProgressSummary {
  let lastActivity: string | null = null;
  const consider = (date: string | null | undefined) => {
    if (date && isIsoDate(date) && (!lastActivity || date > lastActivity)) {
      lastActivity = date;
    }
  };
  consider(data.streak.lastReviewDate);
  for (const review of data.reviews) consider(review.date);
  for (const date of Object.values(data.introduced)) consider(date);
  return {
    cards: Object.keys(data.cards).length,
    reviews: data.reviews.length,
    lastActivity,
  };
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
  const { id, lineId, date, passed, mode, timestamp, kind } = value;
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
    ...(kind === "coach-puzzle" || kind === "opening-card" ? { kind } : {}),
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
 * Accepts export format v1 (rewards default to empty, profile omitted so the
 * local profile is preserved on replace) and v2. Future versions are rejected.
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
  const version = parsed.version;
  if (version !== 1 && version !== 2) {
    failImport(`unsupported progress export version: ${String(version)}.`);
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
  const base: ProgressData = {
    cards,
    reviews,
    streak,
    introduced,
    rewards: version === 1 ? emptyRewards() : readRewards(raw.rewards),
    streakMeta:
      version === 2 ? readStreakMeta(raw.streakMeta) : readStreakMeta(undefined),
  };
  if (version === 2 && isRecord(raw.profile)) {
    base.profile = readProfile(raw.profile);
  }
  // Optional additive part (added after export v2): older files simply do not have it.
  if (isRecord(parsed.activity)) {
    importedActivity.set(base, parsed.activity);
  }
  return base;
}

/** The activity part of an imported file, keyed by the ProgressData it came with. */
export const importedActivity = new WeakMap<ProgressData, Record<string, unknown>>();
