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

/**
 * Fetches the latest `games` standard-chess games for `username`.
 * Archives are fetched newest-first sequentially and stop once enough are found.
 */
export async function fetchLatestGames({
  username,
  games: requested = 20,
  signal,
  onPhase,
  onArchiveStart,
  onArchiveDone,
} = {}) {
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
  const collected = [];
  const seen = new Set();
  const months = [];
  const fetchedArchives = [];
  for (const url of urls) {
    if (signal?.aborted) {
      throw new DOMException("Analysis cancelled", "AbortError");
    }
    const key = monthKeyOf(url);
    onArchiveStart?.(key, collected.length, requested);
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
    }
    onArchiveDone?.(key, Math.min(collected.length, requested), requested);
    if (collected.length >= requested) break;
  }
  collected.sort((a, b) => (b.endTimeEpoch ?? 0) - (a.endTimeEpoch ?? 0));
  const selected = collected.slice(0, requested);
  return {
    games: selected,
    totalStandardFound: collected.length,
    months,
    fetchedArchives,
    cachedArchives: [],
  };
}
