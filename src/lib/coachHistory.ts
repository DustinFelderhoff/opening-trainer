import { encodeCompactJson, decodeCompactJson } from "./codec";
import type { CoachPack } from "./coachPack";
import { decodeCoachPackBytes, validateCoachPack } from "./coachPackValidation";
import { getMetaValue, saveProgress, setMetaValue } from "./storage";
import type { ProgressData } from "./types";

export { decodeCoachPackBytes };

const PACK_KEY = "coachPackLcj1";
const HISTORY_KEY = "coachHistory";

/** A locally stored coach pack (lossless LCJ1 bytes in IndexedDB meta). */
export async function loadStoredCoachPack(): Promise<CoachPack | null> {
  try {
    const stored = await getMetaValue(PACK_KEY);
    if (stored === undefined || stored === null) return null;
    const value =
      stored instanceof Uint8Array
        ? decodeCompactJson(stored)
        : typeof stored === "string"
          ? JSON.parse(stored)
          : stored;
    const checked = validateCoachPack(value);
    if (!checked.ok) {
      console.warn("Stored coach pack is invalid; ignoring it.");
      return null;
    }
    return checked.pack;
  } catch {
    return null;
  }
}

/** Stores the pack atomically as compact LCJ1 bytes; never touches progress. */
export async function saveStoredCoachPack(pack: CoachPack): Promise<void> {
  await setMetaValue(PACK_KEY, encodeCompactJson(pack));
}

/** Stores the pack and progress in one transaction (pack import). */
export async function saveCoachPackWithProgress(
  pack: CoachPack,
  progress: ProgressData,
): Promise<void> {
  await saveProgress(progress, { [PACK_KEY]: encodeCompactJson(pack) });
}

export interface CoachHistoryEntry {
  date: string;
  username: string;
  games: number;
  months: string[];
  gameUrls: string[];
  totals: {
    userMoves: number;
    inaccuracies: number;
    mistakes: number;
    blunders: number;
    classified: number;
    totalWinPctLoss: number;
    avgWinPctLossPerUserMove: number;
    perGame: Record<string, number>;
    results: { win: number; draw: number; loss: number };
  };
  motifRates: Record<string, { count: number; games: number; perGame: number }>;
  repertoire: {
    userDeviationGames: number;
    opponentDeviationGames: number;
    stayedInBookGames: number;
    userInBookMovesTotal: number;
    userMovesTotal: number;
  };
  puzzles: number;
  openingCards: number;
}

type Rec = Record<string, unknown>;

function rec(value: unknown): Rec {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Rec)
    : {};
}

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/** Builds the desktop `history.json` entry (same metrics) from a pack + summary. */
export function buildCoachHistoryEntry(
  pack: CoachPack,
  summary?: {
    generatedAt?: string;
    totals?: unknown;
    byMotif?: unknown;
    repertoire?: unknown;
  } | null,
): CoachHistoryEntry {
  const patterns = rec((pack as unknown as Rec).patterns);
  const totals = rec(summary?.totals ?? patterns.totals);
  const byMotif = rec(summary?.byMotif ?? patterns.byMotif);
  const rep = rec(summary?.repertoire ?? patterns.repertoire);
  const games = Array.isArray(pack.games) ? pack.games : [];
  const motifRates: CoachHistoryEntry["motifRates"] = {};
  for (const [motif, value] of Object.entries(byMotif)) {
    const stat = rec(value);
    const count = num(stat.count);
    motifRates[motif] = {
      count,
      games: num(stat.games),
      perGame: games.length > 0 ? Math.round((count / games.length) * 100) / 100 : 0,
    };
  }
  const perGame: Record<string, number> = {};
  for (const [key, value] of Object.entries(rec(totals.perGame))) {
    if (typeof value === "number" && Number.isFinite(value)) perGame[key] = value;
  }
  const results = rec(totals.results);
  return {
    date: summary?.generatedAt || pack.generatedAt,
    username: pack.username,
    games: pack.source?.gamesAnalysed ?? games.length,
    months: Array.isArray(pack.source?.months) ? [...pack.source.months] : [],
    gameUrls: games.map((game) => game.url),
    totals: {
      userMoves: num(totals.userMoves),
      inaccuracies: num(totals.inaccuracies),
      mistakes: num(totals.mistakes),
      blunders: num(totals.blunders),
      classified: num(totals.classified),
      totalWinPctLoss: num(totals.totalWinPctLoss),
      avgWinPctLossPerUserMove: num(totals.avgWinPctLossPerUserMove),
      perGame,
      results: { win: num(results.win), draw: num(results.draw), loss: num(results.loss) },
    },
    motifRates,
    repertoire: {
      userDeviationGames: num(rep.gamesWithUserDeviation),
      opponentDeviationGames: num(rep.gamesWithOpponentDeviationFirst),
      stayedInBookGames: num(rep.gamesStayedInBookForUser),
      userInBookMovesTotal: num(rep.userInBookMovesTotal),
      userMovesTotal: num(rep.userMovesTotal),
    },
    puzzles: pack.puzzles?.length ?? 0,
    openingCards: pack.openingCards?.length ?? 0,
  };
}

export async function loadCoachHistory(): Promise<CoachHistoryEntry[]> {
  try {
    const stored = await getMetaValue(HISTORY_KEY);
    return Array.isArray(stored) ? (stored as CoachHistoryEntry[]) : [];
  } catch {
    return [];
  }
}

/** Appends one dated run entry (re-runs append; never replaces history). */
export async function appendCoachHistory(entry: CoachHistoryEntry): Promise<void> {
  const history = await loadCoachHistory();
  history.push(entry);
  await setMetaValue(HISTORY_KEY, history);
}
