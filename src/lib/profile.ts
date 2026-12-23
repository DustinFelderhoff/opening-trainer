import { startingBandFromStats } from "./rewards";
import type { BandId, ChesscomSnapshot, ProfileData } from "./types";

const USERNAME_RE = /^[a-z0-9_-]{3,25}$/;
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

/** Trims, lowercases and validates a Chess.com username; invalid/empty -> null. */
export function normalizeChesscomUsername(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return USERNAME_RE.test(normalized) ? normalized : null;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function readSnapshot(value: unknown): ChesscomSnapshot | null {
  if (!isRecord(value)) return null;
  const username = normalizeChesscomUsername(value.username);
  if (!username) return null;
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
  const username = normalizeChesscomUsername(pack?.username);
  return username ? { ...base, username } : base;
}

/** Lenient sanitiser; recomputes the Chess.com starting band from its stats. */
export function readProfile(value: unknown): ProfileData {
  if (!isRecord(value)) return emptyProfile();
  const chesscom = readSnapshot(value.chesscom);
  const username =
    normalizeChesscomUsername(value.username) ?? chesscom?.username ?? null;
  return { username, chesscom };
}
