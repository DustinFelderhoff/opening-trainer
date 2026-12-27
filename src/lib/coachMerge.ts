// Pure helpers that merge a new batch of analysed games into what is already on
// the phone: games by id, puzzles/cards by id, with the 100-game cap.
import { MAX_STORED_GAMES } from "./coach/fetch";

/** Most personal puzzles and most Crush puzzles kept (300 in total). */
export const MAX_STORED_PUZZLES_PER_LIST = 150;

const epochOf = (date: unknown): number => {
  const t = typeof date === "string" ? Date.parse(date) : NaN;
  return Number.isFinite(t) ? t / 1000 : 0;
};

interface WithDate {
  date?: string | null;
}

/**
 * Stored and new analysed games, one per game id (a re-analysed game replaces
 * the stored one), newest first, at most `cap`.
 */
export function mergeAnalyses<T extends WithDate & { id: string }>(
  stored: T[],
  added: T[],
  cap: number = MAX_STORED_GAMES,
): T[] {
  const byId = new Map<string, T>();
  for (const game of stored) byId.set(game.id, game);
  for (const game of added) byId.set(game.id, game);
  return [...byId.values()]
    .sort((a, b) => epochOf(b.date) - epochOf(a.date))
    .slice(0, cap);
}

/** Epoch seconds of the oldest game, or null when there are none. */
export function oldestEpoch<T extends WithDate>(games: T[]): number | null {
  let oldest: number | null = null;
  for (const game of games) {
    const t = epochOf(game.date);
    if (t > 0 && (oldest === null || t < oldest)) oldest = t;
  }
  return oldest;
}

/**
 * Union of stored and new items by id. Stored items win a tie (so a puzzle
 * you already know never changes), newest game first, at most `cap`.
 */
export function mergeById<T extends { id: string }>(
  stored: T[],
  added: T[],
  dateOf: (item: T) => unknown,
  cap: number,
): T[] {
  const byId = new Map<string, T>();
  for (const item of added) byId.set(item.id, item);
  for (const item of stored) byId.set(item.id, item);
  return [...byId.values()]
    .sort((a, b) => epochOf(dateOf(b)) - epochOf(dateOf(a)))
    .slice(0, cap);
}

/**
 * Game URLs that puzzles or opening cards still point at although the game
 * itself is no longer in the pack (it dropped out of the 100-game window).
 */
export function retiredGameUrls(
  gameUrls: Set<string>,
  puzzles: Array<{ source?: { gameUrl?: string } }>,
  crushPuzzles: Array<{ source?: { gameUrl?: string } }>,
  cards: Array<{ sources?: Array<{ gameUrl?: string }> }>,
): string[] {
  const out = new Set<string>();
  const note = (url: unknown) => {
    if (typeof url === "string" && url && !gameUrls.has(url)) out.add(url);
  };
  for (const p of puzzles) note(p.source?.gameUrl);
  for (const p of crushPuzzles) note(p.source?.gameUrl);
  for (const c of cards) for (const s of c.sources ?? []) note(s.gameUrl);
  return [...out].sort();
}
