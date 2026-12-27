// @ts-nocheck
import {
  analyseGame,
} from "./coach/analyze";
import {
  fetchNewGames,
  CoachFetchError,
  GAMES_PER_PRESS,
  MAX_STORED_GAMES,
} from "./coach/fetch";
import {
  MAX_STORED_PUZZLES_PER_LIST,
  mergeAnalyses,
  mergeById,
  oldestEpoch,
  retiredGameUrls,
} from "./coachMerge";
import { parsePgn } from "./coach/pgn";
import { buildCrushPuzzles, buildPuzzles } from "./coach/puzzles";
import {
  buildOpeningDeviationCards,
  buildRepertoireTries,
  checkRepertoire,
} from "./coach/repertoire";
import { buildGameReview } from "./gameReview";
import { buildSummary } from "./coach/summary";
import { ANALYSIS_SETTINGS } from "./coach/settings";
import { createEngineSession } from "./engine";
import {
  CoachCancelledError,
  CoachRunError,
  cancelledMessage,
  fetchErrorOutcome,
  fetchFailedMessage,
  noGamesMessage,
  offlineMessage,
  unknownUserMessage,
  workerFailedMessage,
} from "./coachErrors";

export {
  CoachCancelledError,
  CoachRunError,
  cancelledMessage,
  fetchFailedMessage,
  noGamesMessage,
  offlineMessage,
  unknownUserMessage,
  workerFailedMessage,
} from "./coachErrors";

export const PACK_SCHEMA_VERSION = 1;

/**
 * Adds the next batch of games (at most 50 not yet stored, newest first) to what
 * is already on the phone and rebuilds the pack from the merged set (at most 100
 * games). Only the new games are analysed with the engine. Returns
 * `{ upToDate: true }` when there is nothing new.
 *
 * `storedPack` / `storedAnalyses` are the saved pack and the saved per-game
 * analyses; both may be missing on a first run or after an import.
 */
export async function runCoachAnalysis(options) {
  const {
    username,
    repertoire,
    storedPack = null,
    storedAnalyses: storedAnalysesInput = [],
    signal = null,
    onProgress = null,
  } = options || {};
  const storedAnalyses = Array.isArray(storedAnalysesInput) ? storedAnalysesInput : [];
  const have = new Set();
  for (const analysis of storedAnalyses) {
    if (analysis?.id) have.add(analysis.id);
    if (analysis?.url) have.add(analysis.url);
  }
  let session = null;
  const abortListener = () => {
    if (session) session.dispose();
  };
  signal?.addEventListener("abort", abortListener, { once: true });
  try {
    onProgress?.({ phase: "checking", text: "Checking Chess.com…", percent: 0 });
    let fetched;
    try {
      const downloading = (month, found) => {
        onProgress?.({
          phase: "downloading",
          text: `Downloading games — month ${month}: ${found} new so far`,
          percent: 0,
        });
      };
      fetched = await fetchNewGames({
        username,
        have,
        storedCount: storedAnalyses.length,
        oldestEpoch: oldestEpoch(storedAnalyses),
        signal,
        onPhase: () => {
          onProgress?.({ phase: "checking", text: "Checking Chess.com…", percent: 0 });
        },
        onArchiveStart: (month, found) => downloading(month, found),
        onArchiveDone: (month, found) => downloading(month, found),
      });
    } catch (error) {
      if (signal?.aborted || error?.name === "AbortError") {
        throw new CoachCancelledError();
      }
      if (error instanceof CoachFetchError) {
        if (error.code === "offline" || error.code === "network") {
          const onLine =
            typeof navigator === "undefined" || navigator.onLine !== false;
          const outcome = fetchErrorOutcome(error.code, onLine);
          throw new CoachRunError(outcome.code, outcome.message);
        }
        if (error.code === "404") {
          throw new CoachRunError("404", unknownUserMessage(username));
        }
        if (error.code === "empty") {
          throw new CoachRunError("empty", noGamesMessage(username));
        }
        throw new CoachRunError("fetch", fetchFailedMessage());
      }
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new CoachRunError("offline", offlineMessage());
      }
      throw new CoachRunError("fetch", fetchFailedMessage());
    }
    if (!fetched.games || fetched.games.length === 0) {
      if (storedAnalyses.length > 0 || (storedPack?.games?.length ?? 0) > 0) {
        return { upToDate: true, pack: storedPack, summary: null, analyses: storedAnalyses, added: 0 };
      }
      throw new CoachRunError("empty", noGamesMessage(username));
    }

    const newAnalyses = [];
    const totalGames = fetched.games.length;
    const ensureSession = async () => {
      if (!session) {
        if (signal?.aborted) throw new CoachCancelledError();
        session = await createEngineSession();
        if (signal?.aborted) {
          session.dispose();
          throw new CoachCancelledError();
        }
      }
      return session;
    };

    for (let i = 0; i < fetched.games.length; i += 1) {
      if (signal?.aborted) throw new CoachCancelledError();
      const game = fetched.games[i];
      const totalMoves = parsePgn(game.pgn).moves.length;
      let moveCounter = 0;
      const current = await ensureSession();
      const progressEngine = {
        async analyse(fen, opts = {}) {
          if (signal?.aborted) throw new CoachCancelledError();
          const result = await current.engine.analyse(fen, opts);
          const optsDepth = opts.depth ?? 14;
          const optsMpv = opts.multipv ?? 1;
          if (optsDepth === ANALYSIS_SETTINGS.mainPassDepth && optsMpv === 1 && moveCounter < totalMoves) {
            moveCounter += 1;
            onProgress?.({
              phase: "analyzing",
              text: `Analysing game ${i + 1} of ${totalGames} — move ${moveCounter} of ${Math.max(totalMoves, 1)}`,
              percent: Math.round(((i + moveCounter / Math.max(1, totalMoves)) / totalGames) * 85),
            });
          }
          return result;
        },
      };
      let analysis;
      try {
        analysis = await analyseGame(progressEngine, game, { log: () => undefined });
      } catch (error) {
        if (signal?.aborted || error instanceof CoachCancelledError || error?.name === "AbortError") {
          throw new CoachCancelledError();
        }
        throw new CoachRunError("worker-failed", workerFailedMessage());
      }
      newAnalyses.push(analysis);
      onProgress?.({
        phase: "analyzing",
        text: `Analysing game ${i + 1} of ${totalGames} — move ${analysis.plyCount} of ${totalMoves}`,
        percent: Math.round(((i + 1) / totalGames) * 85),
      });
    }

    if (signal?.aborted) throw new CoachCancelledError();
    onProgress?.({
      phase: "building",
      text: "Building puzzles, opening cards and your plan…",
      percent: 90,
    });
    // Everything on the phone plus the new games (newest 100), so totals are exact.
    const analyses = mergeAnalyses(storedAnalyses, newAnalyses, MAX_STORED_GAMES);
    const tries = buildRepertoireTries(repertoire);
    const checks = analyses.map((analysis) => checkRepertoire(analysis, tries));
    // Cards are rebuilt from all kept games; cards from games that dropped out stay.
    const rebuiltCards = buildOpeningDeviationCards(analyses, checks);
    const rebuiltCardIds = new Set(rebuiltCards.map((card) => card.id));
    const openingCards = [
      ...rebuiltCards,
      ...(storedPack?.openingCards ?? []).filter((card) => !rebuiltCardIds.has(card.id)),
    ];

    const cacheEngine = {
      async analyse(fen, opts = {}) {
        if (signal?.aborted) throw new CoachCancelledError();
        const current = await ensureSession();
        return current.engine.analyse(fen, opts);
      },
    };
    let puzzles;
    let puzzleSkipped;
    let crushPuzzles;
    try {
      // Only the new games need the engine; earlier puzzles are kept as they are.
      const built = await buildPuzzles(cacheEngine, username, newAnalyses, {
        log: () => undefined,
      });
      puzzles = mergeById(
        storedPack?.puzzles ?? [],
        built.puzzles,
        (puzzle) => puzzle.source?.gameDate,
        MAX_STORED_PUZZLES_PER_LIST,
      );
      puzzleSkipped = built.skipped;
      const builtCrush = await buildCrushPuzzles(cacheEngine, username, newAnalyses, {
        log: () => undefined,
      });
      crushPuzzles = mergeById(
        storedPack?.crushPuzzles ?? [],
        builtCrush.puzzles,
        (puzzle) => puzzle.source?.gameDate,
        MAX_STORED_PUZZLES_PER_LIST,
      );
    } catch (error) {
      if (signal?.aborted || error instanceof CoachCancelledError || error?.name === "AbortError") {
        throw new CoachCancelledError();
      }
      throw new CoachRunError("worker-failed", workerFailedMessage());
    }

    const summary = buildSummary({
      username,
      requestedGames: analyses.length,
      months: fetched.months,
      fetchedArchives: fetched.fetchedArchives,
      cachedArchives: fetched.cachedArchives,
      analyses,
      checks,
      puzzles,
      puzzleSkipped,
      openingCards,
    });

    const packGames = analyses.map((analysis, i) => ({
      id: analysis.id,
      url: analysis.url,
      date: analysis.date,
      timeClass: analysis.timeClass,
      timeControl: analysis.timeControl,
      rated: analysis.rated,
      userColor: analysis.userColor,
      user: analysis.user,
      opponent: analysis.opponent,
      result: analysis.result,
      termination: analysis.termination,
      opening: analysis.opening,
      family: checks[i]?.family ?? null,
      plyCount: analysis.plyCount,
      userMoves: analysis.userMoves,
      counts: analysis.counts,
      totalWinPctLoss: analysis.totalWinPctLoss,
      avgWinPctLossPerUserMove: analysis.avgWinPctLossPerUserMove,
      repertoire: checks[i]
        ? {
            lastInBookPly: checks[i].lastInBookPly,
            userLastInBookPly: checks[i].userLastInBookPly,
            userDeviation: checks[i].userDeviation
              ? {
                  ply: checks[i].userDeviation.ply,
                  moveNumber: checks[i].userDeviation.moveNumber,
                  san: checks[i].userDeviation.san,
                  fen: checks[i].userDeviation.fen,
                  candidates: checks[i].userDeviation.candidates,
                  classification: checks[i].userDeviation.classification,
                  winPctLoss: checks[i].userDeviation.winPctLoss,
                  cpLoss: checks[i].userDeviation.cpLoss,
                }
              : null,
            opponentDeviation: checks[i].opponentDeviation
              ? {
                  ply: checks[i].opponentDeviation.ply,
                  moveNumber: checks[i].opponentDeviation.moveNumber,
                  san: checks[i].opponentDeviation.san,
                  fen: checks[i].opponentDeviation.fen,
                }
              : null,
          }
        : null,
      review: buildGameReview(analysis),
    }));

    // Games from an older pack that were never saved with analyses stay listed while there is room.
    const analysedIds = new Set(analyses.map((analysis) => analysis.id));
    const olderGames = (storedPack?.games ?? [])
      .filter((game) => !analysedIds.has(game.id))
      .sort((a, b) => Date.parse(b.date ?? "") - Date.parse(a.date ?? ""))
      .slice(0, Math.max(0, MAX_STORED_GAMES - packGames.length));
    const allPackGames = [...packGames, ...olderGames];
    const keptUrls = new Set(allPackGames.map((game) => game.url));

    const pack = {
      schema: "coach-pack",
      schemaVersion: PACK_SCHEMA_VERSION,
      generatedAt: new Date().toISOString(),
      username,
      visibility: ["private", "personal", "data"].join(String.fromCharCode(45)),
      source: {
        api: "Chess.com Published-Data API (public games, no login)",
        gamesAnalysed: allPackGames.length,
        requestedGames: allPackGames.length,
        requestedPerColor: GAMES_PER_PRESS,
        months: fetched.months,
        sampleNote:
          "Personal pack generated from the user's own public games. Patterns describe this sample only; do not merge into the public app repo without explicit user approval.",
      },
      analysisSettings: ANALYSIS_SETTINGS,
      planPath: null,
      games: allPackGames,
      puzzles,
      crushPuzzles,
      openingCards,
      retiredGameUrls: retiredGameUrls(keptUrls, puzzles, crushPuzzles, openingCards),
      repertoireDeviations: {
        user: summary.repertoire.userDeviationGroups,
        opponent: summary.repertoire.opponentDeviationGroups,
      },
      patterns: {
        totals: summary.totals,
        byColor: summary.byColor,
        byPhase: summary.byPhase,
        byMotif: summary.byMotif,
        byOpeningFamily: summary.byOpeningFamily,
        byTimeClass: summary.byTimeClass,
        byMoveNumberBand: summary.byMoveNumberBand,
        clock: summary.clock,
        repertoire: {
          gamesWithUserDeviation: summary.repertoire.gamesWithUserDeviation,
          gamesWithOpponentDeviationFirst: summary.repertoire.gamesWithOpponentDeviationFirst,
          gamesStayedInBookForUser: summary.repertoire.gamesStayedInBookForUser,
          userInBookMovesTotal: summary.repertoire.userInBookMovesTotal,
          userMovesTotal: summary.repertoire.userMovesTotal,
          results: summary.repertoire.results,
        },
        recurringThreshold: summary.recurringThreshold,
      },
    };

    if (signal?.aborted) throw new CoachCancelledError();
    onProgress?.({
      phase: "done",
      text: `Added ${newAnalyses.length} games: ${puzzles.length} puzzles, ${crushPuzzles.length} crush puzzles, ${openingCards.length} opening cards.`,
      percent: 100,
    });
    return { pack, summary, analyses, added: newAnalyses.length, upToDate: false };
  } finally {
    signal?.removeEventListener("abort", abortListener);
    if (session) {
      session.dispose();
      session = null;
    }
  }
}
