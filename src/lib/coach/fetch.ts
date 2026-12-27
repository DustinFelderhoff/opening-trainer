// @ts-nocheck
// Browser Chess.com Published-Data API fetch (public, no login, simple GET only:
// no custom headers, credentials omitted so no CORS preflight is triggered).
import { START_FEN } from "./util";

const API_ROOT = "https://api.chess.com/pub/player";
const REQUEST_TIMEOUT_MS = 30000;
const MAX_RETRIES = 3;

export class CoachFetchError extends Error {
  constructor(code, message, status = null) {
    super(message);
    this.name = "CoachFetchError";
    this.code = code;
    this.status = status;
  }
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Analysis cancelled", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Analysis cancelled", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function getJson(url, { signal, onAttempt } = {}) {
  let lastError = null;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    if (signal?.aborted) {
      throw new DOMException("Analysis cancelled", "AbortError");
    }
    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    signal?.addEventListener("abort", onExternalAbort, { once: true });
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method: "GET",
        credentials: "omit",
        signal: controller.signal,
      });
      clearTimeout(timeout);
      signal?.removeEventListener("abort", onExternalAbort);
      if (res.status === 404) {
        throw new CoachFetchError("404", "Chess.com user not found", 404);
      }
      if (res.status === 429 || res.status >= 500) {
        throw new CoachFetchError(
          "retry",
          `Chess.com returned HTTP ${res.status}`,
          res.status,
        );
      }
      if (!res.ok) {
        throw new CoachFetchError(
          "other",
          `Chess.com returned HTTP ${res.status}`,
          res.status,
        );
      }
      let body;
      try {
        body = await res.json();
      } catch {
        throw new CoachFetchError("other", "Chess.com returned an invalid response.");
      }
      return body;
    } catch (error) {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", onExternalAbort);
      if (error?.name === "AbortError") {
        if (signal?.aborted) throw error;
        lastError = new CoachFetchError("retry", "Chess.com request timed out.");
      } else if (error instanceof CoachFetchError) {
        lastError = error;
      } else {
        lastError = new CoachFetchError("network", "Network request failed.");
      }
      if (lastError.code === "404" || lastError.code === "other") break;
      if (attempt < MAX_RETRIES) {
        onAttempt?.(attempt, MAX_RETRIES - 1, lastError.message);
        await sleep(800 * attempt, signal);
      }
    }
  }
  throw lastError || new CoachFetchError("other", "Could not reach Chess.com.");
}

function standardStart(game) {
  if (!game.initial_setup) return true;
  return String(game.initial_setup).trim() === START_FEN;
}

function normalizeGame(game, username, fetchedFromArchive) {
  const white = game.white?.username ? String(game.white.username).toLowerCase() : "";
  const black = game.black?.username ? String(game.black.username).toLowerCase() : "";
  if (white !== username && black !== username) return null;
  if (game.rules !== "chess") return null;
  if (!standardStart(game)) return null;
  if (typeof game.pgn !== "string" || game.pgn.length === 0) return null;
  const userColor = white === username ? "white" : "black";
  return {
    uuid: game.uuid || game.url || `${game.end_time}-${white}-${black}`,
    url: game.url || null,
    endTime: game.end_time ? new Date(game.end_time * 1000).toISOString() : null,
    endTimeEpoch: game.end_time ?? null,
    timeClass: game.time_class || null,
    timeControl: game.time_control !== undefined ? String(game.time_control) : null,
    rated: typeof game.rated === "boolean" ? game.rated : null,
    userColor,
    white: { username: game.white?.username ?? null, rating: game.white?.rating ?? null },
    black: { username: game.black?.username ?? null, rating: game.black?.rating ?? null },
    eco: game.eco ?? null,
    pgn: game.pgn,
    fetchedFromArchive,
  };
}

function monthKeyOf(url) {
  const m = /\/games\/(\d{4})\/(\d{2})\/?$/.exec(url);
  return m ? `${m[1]}-${m[2]}` : url;
}

export const GAMES_PER_COLOR = 50;
/** Most games kept on the phone, and most added by one button press. */
export const MAX_STORED_GAMES = 100;
export const GAMES_PER_PRESS = 50;

/**
 * Picks the games to analyse next, newest first, skipping any already stored.
 * Pure: `games` are normalised games newest first, `have` the stored game ids.
 * A game is taken when it is newer than the oldest stored game (it pushes the
 * oldest out), or when the stored set still has room below `cap`.
 */
export function pickNewGames({
  games,
  have,
  storedCount,
  oldestEpoch,
  cap = MAX_STORED_GAMES,
  batch = GAMES_PER_PRESS,
}) {
  const picked = [];
  let finished = false;
  for (const game of games) {
    if (picked.length >= batch) {
      finished = true;
      break;
    }
    const id = game.uuid || game.url;
    if (have.has(id) || have.has(game.url)) continue;
    const epoch = game.endTimeEpoch ?? 0;
    const newer = oldestEpoch !== null && oldestEpoch !== undefined && epoch > oldestEpoch;
    const fits = storedCount + picked.length < cap;
    if (newer || fits) {
      picked.push(game);
    } else {
      // Newest first: everything after this is older still and would not be kept.
      finished = true;
      break;
    }
  }
  return { picked, finished: finished || picked.length >= batch };
}

/**
 * Fetches the next games not yet stored: archives newest-first, at most `batch`
 * (50) new games per call, never more than `cap` (100) once merged.
 *
 * @returns {Promise<{ games: any[], months: string[], fetchedArchives: string[], cachedArchives: string[] }>}
 */
export async function fetchNewGames(options) {
  const {
    username = "",
    have = new Set(),
    storedCount = 0,
    oldestEpoch = null,
    cap = MAX_STORED_GAMES,
    batch = GAMES_PER_PRESS,
    signal = null,
    onPhase = null,
    onArchiveStart = null,
    onArchiveDone = null,
  } = options || {};
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new CoachFetchError("offline", "offline");
  }
  if (signal?.aborted) {
    throw new DOMException("Analysis cancelled", "AbortError");
  }
  onPhase?.("checking");
  const archiveList = await getJson(
    `${API_ROOT}/${encodeURIComponent(username)}/games/archives`,
    { signal },
  );
  const urls = Array.isArray(archiveList.archives) ? [...archiveList.archives] : [];
  urls.sort((a, b) => monthKeyOf(b).localeCompare(monthKeyOf(a)));
  if (urls.length === 0) {
    throw new CoachFetchError("empty", "No archives");
  }
  const byNewest = (a, b) => (b.endTimeEpoch ?? 0) - (a.endTimeEpoch ?? 0);
  const picked = [];
  const months = [];
  const fetchedArchives = [];
  for (const url of urls) {
    if (signal?.aborted) {
      throw new DOMException("Analysis cancelled", "AbortError");
    }
    const key = monthKeyOf(url);
    // No room left and this month is older than the oldest stored game: nothing here
    // (or in later, older months) could be kept, so do not fetch it.
    if (
      oldestEpoch !== null &&
      oldestEpoch !== undefined &&
      storedCount + picked.length >= cap &&
      key < new Date(oldestEpoch * 1000).toISOString().slice(0, 7)
    ) {
      break;
    }
    onArchiveStart?.(key, picked.length, batch, { found: picked.length, requested: batch });
    const archive = await getJson(url, { signal });
    fetchedArchives.push(key);
    months.push(key);
    const month = (Array.isArray(archive.games) ? archive.games : [])
      .map((raw) => normalizeGame(raw, username, key))
      .filter(Boolean)
      .sort(byNewest);
    const step = pickNewGames({
      games: month,
      have,
      storedCount: storedCount + 0,
      oldestEpoch,
      cap: cap - picked.length,
      batch: batch - picked.length,
    });
    // `cap` shrinks as games are picked so room is counted once across months.
    picked.push(...step.picked);
    onArchiveDone?.(key, picked.length, batch, { found: picked.length, requested: batch });
    if (step.finished) break;
  }
  return { games: picked, months, fetchedArchives, cachedArchives: [] };
}

/**
 * Resolves the per-colour quota. New callers pass `gamesPerColor`; legacy
 * `requestedGames` is a TOTAL split across White and Black.
 */
export function resolvePerColorQuota({ gamesPerColor, requestedGames } = {}) {
  if (Number.isFinite(gamesPerColor) && gamesPerColor > 0) {
    return Math.floor(gamesPerColor);
  }
  if (Number.isFinite(requestedGames) && requestedGames > 0) {
    return Math.max(1, Math.floor(requestedGames / 2));
  }
  return GAMES_PER_COLOR;
}

/**
 * @typedef {object} FetchLatestGamesOptions
 * @property {string} username
 * @property {number} [games] per-colour quota (default 50 White + 50 Black)
 * @property {AbortSignal} [signal]
 * @property {(phase?: string) => void} [onPhase]
 * @property {(month: string, found: number, requested: number, counts?: { white: number, black: number, whiteQuota: number, blackQuota: number }) => void} [onArchiveStart]
 * @property {(month: string, found: number, requested: number, counts?: { white: number, black: number, whiteQuota: number, blackQuota: number }) => void} [onArchiveDone]
 */

/**
 * Fetches the latest standard-chess games for `username`: the latest `games`
 * (default 50) games where the user played White and the latest `games` where
 * they played Black. Archives are fetched newest-first and stop once both
 * colour quotas are met or the archives run out.
 *
 * @param {FetchLatestGamesOptions} [options]
 * @returns {Promise<{ games: any[], whiteGames: number, blackGames: number, perColorQuota: number, totalStandardFound: number, months: string[], fetchedArchives: string[], cachedArchives: string[] }>}
 */
export async function fetchLatestGames(options) {
  const {
    username = "",
    games: perColorRequested = GAMES_PER_COLOR,
    signal = null,
    onPhase = null,
    onArchiveStart = null,
    onArchiveDone = null,
  } = options || {};
  const perColor =
    Number.isFinite(perColorRequested) && perColorRequested > 0
      ? Math.floor(perColorRequested)
      : GAMES_PER_COLOR;
  const totalRequested = perColor * 2;
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new CoachFetchError("offline", "offline");
  }
  if (typeof signal === "object" && signal?.aborted) {
    throw new DOMException("Analysis cancelled", "AbortError");
  }
  const archivesUrl = `${API_ROOT}/${encodeURIComponent(username)}/games/archives`;
  onPhase?.("checking");
  const archiveList = await getJson(archivesUrl, { signal });
  const urls = Array.isArray(archiveList.archives) ? [...archiveList.archives] : [];
  urls.sort((a, b) => monthKeyOf(b).localeCompare(monthKeyOf(a)));
  if (urls.length === 0) {
    throw new CoachFetchError("empty", "No archives");
  }
  const collected: any[] = [];
  const buckets: { white: any[]; black: any[] } = { white: [], black: [] };
  const seen = new Set();
  const months = [];
  const fetchedArchives = [];
  const snapshot = (key) => {
    const white = Math.min(buckets.white.length, perColor);
    const black = Math.min(buckets.black.length, perColor);
    return {
      month: key,
      found: white + black,
      requested: totalRequested,
      white,
      black,
      whiteQuota: perColor,
      blackQuota: perColor,
    };
  };
  for (const url of urls) {
    if (signal?.aborted) {
      throw new DOMException("Analysis cancelled", "AbortError");
    }
    const key = monthKeyOf(url);
    const before = snapshot(key);
    onArchiveStart?.(key, before.found, before.requested, before);
    const archive = await getJson(url, { signal });
    fetchedArchives.push(key);
    months.push(key);
    for (const raw of Array.isArray(archive.games) ? archive.games : []) {
      const game = normalizeGame(raw, username, key);
      if (!game) continue;
      const id = game.uuid || game.url;
      if (seen.has(id)) continue;
      seen.add(id);
      collected.push(game);
      if (game.userColor === "white") buckets.white.push(game);
      else buckets.black.push(game);
    }
    const after = snapshot(key);
    onArchiveDone?.(key, after.found, after.requested, after);
    if (after.white >= perColor && after.black >= perColor) break;
  }
  const byNewest = (a, b) => (b.endTimeEpoch ?? 0) - (a.endTimeEpoch ?? 0);
  buckets.white.sort(byNewest);
  buckets.black.sort(byNewest);
  const selectedWhite = buckets.white.slice(0, perColor);
  const selectedBlack = buckets.black.slice(0, perColor);
  const selected = [...selectedWhite, ...selectedBlack].sort(byNewest);
  return {
    games: selected as any[],
    whiteGames: selectedWhite.length,
    blackGames: selectedBlack.length,
    perColorQuota: perColor,
    totalStandardFound: collected.length,
    months,
    fetchedArchives,
    cachedArchives: [],
  };
}
