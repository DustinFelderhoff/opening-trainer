import { startingBandFromStats } from "./rewards";
import type { BandId, ChesscomSnapshot, ProfileData } from "./types";

// New input (Today prompt, Settings save) uses the strict 3-25 rule.
const USERNAME_RE = /^[a-z0-9_-]{3,25}$/;
// Saved/imported data stays readable under the previous 2-30 contract so
// existing names of length 2 or 26-30 are never dropped or reinterpreted.
const STORED_USERNAME_RE = /^[a-z0-9_-]{2,30}$/;
const BAND_IDS: readonly BandId[] = [
  "800-999",
  "1000-1199",
  "1200-1399",
  "1400-1599",
  "1600-1800",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeWith(value: unknown, pattern: RegExp): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return pattern.test(normalized) ? normalized : null;
}

/** Trims, lowercases and validates new Chess.com username input; invalid -> null. */
export function normalizeChesscomUsername(value: unknown): string | null {
  return normalizeWith(value, USERNAME_RE);
}

/** Lenient read/import sanitiser for previously stored/exported usernames. */
export function normalizeStoredChesscomUsername(value: unknown): string | null {
  return normalizeWith(value, STORED_USERNAME_RE);
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function readSnapshot(
  value: unknown,
  fallbackUsername: string | null,
): ChesscomSnapshot | null {
  if (!isRecord(value)) return null;
  const username =
    normalizeStoredChesscomUsername(value.username) ?? fallbackUsername ?? "";
  if (typeof value.fetchedAt !== "string" || value.fetchedAt.length === 0) return null;
  const rapid = numberOrNull(value.rapid);
  const blitz = numberOrNull(value.blitz);
  const bullet = numberOrNull(value.bullet);
  const daily = numberOrNull(value.daily);
  const tacticsHigh = numberOrNull(value.tacticsHigh);
  const tacticsLow = numberOrNull(value.tacticsLow);
  if (
    rapid === null &&
    blitz === null &&
    bullet === null &&
    daily === null &&
    tacticsHigh === null &&
    tacticsLow === null
  ) {
    return null;
  }
  const startingBand = startingBandFromStats({
    rapid,
    blitz,
    bullet,
    daily,
    tacticsHigh,
    tacticsLow,
  });
  if (value.startingBand !== undefined && typeof value.startingBand === "string") {
    // startingBand is always recomputed from stats; unknown values are intentionally ignored.
    if (!BAND_IDS.includes(value.startingBand as BandId)) {
      // still keep the recomputed band
    }
  }
  return {
    username,
    fetchedAt: value.fetchedAt,
    rapid,
    blitz,
    bullet,
    daily,
    tacticsHigh,
    tacticsLow,
    startingBand,
    ruleVersion: 1,
  };
}

export function emptyProfile(): ProfileData {
  return { username: null, chesscom: null };
}

/** Sets the pack's username only when no username is saved and the pack one is valid. */
export function mergeImportedUsername(
  profile: ProfileData | null | undefined,
  pack: { username?: unknown } | null | undefined,
): ProfileData {
  const base = profile ?? emptyProfile();
  if (base.username) return base;
  const username = normalizeStoredChesscomUsername(pack?.username);
  return username ? { ...base, username } : base;
}

/** Lenient sanitiser; recomputes the Chess.com starting band from its stats. */
export function readProfile(value: unknown): ProfileData {
  if (!isRecord(value)) return emptyProfile();
  const stored = normalizeStoredChesscomUsername(value.username);
  const chesscom = readSnapshot(value.chesscom, stored);
  const username = stored ?? (chesscom?.username || null);
  return { username, chesscom };
}
