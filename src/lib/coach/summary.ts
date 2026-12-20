// @ts-nocheck
// Aggregate pattern counts from the per-game analyses. All counts are exact
// sums over analysed moves; no estimates or extrapolations.
import { ANALYSIS_SETTINGS } from "./settings";
const SUMMARY_SCHEMA_VERSION = 1;
import { round1 } from "./util";

function bandsFor(moveNumber) {
  if (moveNumber <= 10) return "1-10";
  if (moveNumber <= 20) return "11-20";
  if (moveNumber <= 30) return "21-30";
  if (moveNumber <= 40) return "31-40";
  return "41+";
}

function emptySeverity() {
  return { userMoves: 0, inaccuracies: 0, mistakes: 0, blunders: 0, classified: 0, winPctLoss: 0 };
}

function addSeverity(bucket, m) {
  bucket.userMoves += 1;
  if (m.classification === "inaccuracy") bucket.inaccuracies += 1;
  if (m.classification === "mistake") bucket.mistakes += 1;
  if (m.classification === "blunder") bucket.blunders += 1;
  if (m.classification && m.classification !== "ok") {
    bucket.classified += 1;
    bucket.winPctLoss += m.winPctLoss || 0;
  }
}

function finalizeSeverity(bucket) {
  bucket.winPctLoss = round1(bucket.winPctLoss);
  return bucket;
}

function moveExample(analysis, m, extra = {}) {
  return {
    gameUrl: analysis.url,
    gameDate: analysis.date,
    opponent: analysis.opponent.username,
    color: analysis.userColor,
    ply: m.ply,
    moveNumber: m.moveNumber,
    colorPlayed: m.color,
    san: m.san,
    classification: m.classification,
    winPctLoss: m.winPctLoss,
    cpLoss: m.cpLoss,
    bestMoveSan: m.bestMove?.san ?? null,
    pvSan: m.pvSan?.slice(0, 4) ?? [],
    motifs: m.motifs || [],
    opening: analysis.opening.ecoName,
    result: analysis.result,
    ...extra,
  };
}

const SEVERITY_ORDER = { blunder: 0, mistake: 1, inaccuracy: 2, ok: 3 };
function sortExamples(a, b) {
  const s = (SEVERITY_ORDER[a.classification] ?? 9) - (SEVERITY_ORDER[b.classification] ?? 9);
  if (s !== 0) return s;
  return (b.winPctLoss || 0) - (a.winPctLoss || 0);
}

function clockBand(seconds) {
  if (seconds === null || seconds === undefined) return null;
  if (seconds < 3) return "0-2s";
  if (seconds < 6) return "3-5s";
  if (seconds < 11) return "6-10s";
  if (seconds < 21) return "11-20s";
  return "21s+";
}

export function buildSummary({
  username,
  requestedGames,
  months,
  fetchedArchives,
  cachedArchives,
  analyses,
  checks,
  puzzles,
  puzzleSkipped,
  openingCards,
}) {
  const threshold = ANALYSIS_SETTINGS.recurringWeaknessThreshold;
  const totalGames = analyses.length;
  const resultsAll = [];
  const totals = {
    ...emptySeverity(),
    games: totalGames,
    plies: 0,
    totalWinPctLoss: 0,
  };
  const results = { win: 0, draw: 0, loss: 0 };
  const colors = {
    white: { games: 0, results: { win: 0, draw: 0, loss: 0 }, ...emptySeverity(), winPctLoss: 0 },
    black: { games: 0, results: { win: 0, draw: 0, loss: 0 }, ...emptySeverity(), winPctLoss: 0 },
  };
  const phases = {
    opening: emptySeverity(),
    middlegame: emptySeverity(),
    endgame: emptySeverity(),
  };
  const moveBands = {};
  for (const b of ["1-10", "11-20", "21-30", "31-40", "41+"]) moveBands[b] = emptySeverity();
  const byMoveNumber = {};
  const families = new Map();
  const timeClasses = new Map();
  const motifStats = new Map(); // motif -> { count, gameSet:Set, examples:[] }
  const allClassifiedExamples = [];
  const bestPositionLosses = { count: 0, gameSet: new Set(), winPctLoss: 0, examples: [] };
  const clockStats = {
    movesWithClock: 0,
    userMovesWithClock: 0,
    secondsSpentBands: {},
    quickMoves: { thresholdSeconds: ANALYSIS_SETTINGS.timePressure.quickMoveSeconds, ...emptySeverity() },
    timePressureMoves: {
      thresholdFractionOfInitial: ANALYSIS_SETTINGS.timePressure.lowClockFractionOfInitial,
      ...emptySeverity(),
    },
    secondsSpentOnClassified: [],
    secondsSpentOnOk: [],
  };
  for (const b of ["0-2s", "3-5s", "6-10s", "11-20s", "21s+"]) {
    clockStats.secondsSpentBands[b] = emptySeverity();
  }

  const gameIndexByUrl = new Map();
  analyses.forEach((analysis, idx) => {
    gameIndexByUrl.set(analysis.url, idx);
    const gameResult = analysis.result;
    results[gameResult] = (results[gameResult] || 0) + 1;
    resultsAll.push(gameResult);
    const colorBucket = colors[analysis.userColor];
    colorBucket.games += 1;
    colorBucket.results[gameResult] = (colorBucket.results[gameResult] || 0) + 1;
    totals.plies += analysis.plyCount;

    const family = checks[idx]?.family || analysis.opening.ecoName || "Unknown";
    if (!families.has(family)) {
      families.set(family, {
        family,
        color: analysis.userColor,
        games: 0,
        results: { win: 0, draw: 0, loss: 0 },
        ...emptySeverity(),
        examples: [],
      });
    }
    const famBucket = families.get(family);
    famBucket.games += 1;
    famBucket.results[gameResult] = (famBucket.results[gameResult] || 0) + 1;

    const tcKey = analysis.timeClass || "unknown";
    if (!timeClasses.has(tcKey)) {
      timeClasses.set(tcKey, {
        timeClass: tcKey,
        games: 0,
        results: { win: 0, draw: 0, loss: 0 },
        ...emptySeverity(),
      });
    }
    const tcBucket = timeClasses.get(tcKey);
    tcBucket.games += 1;
    tcBucket.results[gameResult] = (tcBucket.results[gameResult] || 0) + 1;

    for (const m of analysis.moves) {
      if (m.clockAfter !== null && m.clockAfter !== undefined) clockStats.movesWithClock += 1;
      if (!m.byUser) continue;
      addSeverity(totals, m);
      addSeverity(colorBucket, m);
      addSeverity(phases[m.phase] || (phases[m.phase] = emptySeverity()), m);
      addSeverity(moveBands[bandsFor(m.moveNumber)], m);
      addSeverity(famBucket, m);
      addSeverity(tcBucket, m);
      if (m.classification !== "ok") {
        totals.totalWinPctLoss += m.winPctLoss || 0;
        // bucket.winPctLoss is already accumulated by addSeverity(bucket, m)
        byMoveNumber[m.moveNumber] = byMoveNumber[m.moveNumber] || { inaccuracies: 0, mistakes: 0, blunders: 0, total: 0 };
        const nb = byMoveNumber[m.moveNumber];
        nb.total += 1;
        if (m.classification === "inaccuracy") nb.inaccuracies += 1;
        if (m.classification === "mistake") nb.mistakes += 1;
        if (m.classification === "blunder") nb.blunders += 1;
        const ex = moveExample(analysis, m);
        allClassifiedExamples.push(ex);
        if (m.classification !== "inaccuracy" && m.winPctBefore >= 50) {
          bestPositionLosses.count += 1;
          bestPositionLosses.gameSet.add(idx);
          bestPositionLosses.winPctLoss += m.winPctLoss || 0;
          bestPositionLosses.examples.push(ex);
        }
        for (const motif of m.motifs || []) {
          if (!motifStats.has(motif)) motifStats.set(motif, { motif, count: 0, gameSet: new Set(), examples: [] });
          const ms = motifStats.get(motif);
          ms.count += 1;
          ms.gameSet.add(idx);
          ms.examples.push(ex);
        }
        if (m.secondsSpent !== null && m.secondsSpent !== undefined) {
          clockStats.secondsSpentOnClassified.push(m.secondsSpent);
        }
      } else if (m.secondsSpent !== null && m.secondsSpent !== undefined) {
        clockStats.secondsSpentOnOk.push(m.secondsSpent);
      }
      if (m.secondsSpent !== null && m.secondsSpent !== undefined) {
        clockStats.userMovesWithClock += 1;
        const band = clockBand(m.secondsSpent);
        if (band) addSeverity(clockStats.secondsSpentBands[band], m);
        if (m.secondsSpent < clockStats.quickMoves.thresholdSeconds) {
          addSeverity(clockStats.quickMoves, m);
        }
        if (
          analysis.initialSeconds &&
          m.clockBefore !== null &&
          m.clockBefore !== undefined &&
          m.clockBefore <=
            analysis.initialSeconds * ANALYSIS_SETTINGS.timePressure.lowClockFractionOfInitial
        ) {
          addSeverity(clockStats.timePressureMoves, m);
        }
      }
    }
  });

  const avg = (arr) => (arr.length > 0 ? round1(arr.reduce((a, b) => a + b, 0) / arr.length) : null);

  finalizeSeverity(totals);
  totals.games = totalGames;
  totals.totalWinPctLoss = round1(totals.totalWinPctLoss);
  totals.perGame = {
    userMoves: totalGames ? round1(totals.userMoves / totalGames) : 0,
    inaccuracies: totalGames ? round1(totals.inaccuracies / totalGames) : 0,
    mistakes: totalGames ? round1(totals.mistakes / totalGames) : 0,
    blunders: totalGames ? round1(totals.blunders / totalGames) : 0,
    classified: totalGames ? round1(totals.classified / totalGames) : 0,
    totalWinPctLoss: totalGames ? round1(totals.totalWinPctLoss / totalGames) : 0,
  };
  totals.avgWinPctLossPerUserMove = totals.userMoves ? round1(totals.totalWinPctLoss / totals.userMoves) : 0;
  for (const c of Object.values(colors)) {
    finalizeSeverity(c);
    c.winPctLoss = round1(c.winPctLoss);
    c.avgWinPctLossPerUserMove = c.userMoves ? round1(c.winPctLoss / c.userMoves) : 0;
  }
  for (const p of Object.values(phases)) finalizeSeverity(p);
  for (const b of Object.values(moveBands)) finalizeSeverity(b);
  for (const f of families.values()) {
    finalizeSeverity(f);
    f.winPctLoss = round1(f.winPctLoss);
    f.avgWinPctLossPerUserMove = f.userMoves ? round1(f.winPctLoss / f.userMoves) : 0;
    f.examples.sort(sortExamples);
    f.examples = f.examples.slice(0, 3);
  }
  for (const t of timeClasses.values()) {
    finalizeSeverity(t);
    t.winPctLoss = round1(t.winPctLoss);
    t.avgWinPctLossPerUserMove = t.userMoves ? round1(t.winPctLoss / t.userMoves) : 0;
  }
  for (const b of Object.values(clockStats.secondsSpentBands)) finalizeSeverity(b);
  finalizeSeverity(clockStats.quickMoves);
  finalizeSeverity(clockStats.timePressureMoves);
  clockStats.avgSecondsSpentOnClassifiedMoves = avg(clockStats.secondsSpentOnClassified);
  clockStats.avgSecondsSpentOnOkMoves = avg(clockStats.secondsSpentOnOk);
  delete clockStats.secondsSpentOnClassified;
  delete clockStats.secondsSpentOnOk;

  const byMotif = {};
  for (const [motif, ms] of [...motifStats.entries()].sort((a, b) => b[1].count - a[1].count)) {
    ms.examples.sort(sortExamples);
    byMotif[motif] = {
      count: ms.count,
      games: ms.gameSet.size,
      recurring: ms.count >= threshold.minEvents && ms.gameSet.size >= threshold.minDistinctGames,
      examples: ms.examples.slice(0, 3),
    };
  }
  allClassifiedExamples.sort(sortExamples);
  bestPositionLosses.examples.sort(sortExamples);
  bestPositionLosses.examples = bestPositionLosses.examples.slice(0, 5);

  // ---- Repertoire patterns ----
  const rep = {
    gamesWithUserDeviation: 0,
    gamesWithOpponentDeviationFirst: 0,
    gamesStayedInBookForUser: 0,
    userInBookMovesTotal: 0,
    userMovesTotal: 0,
    results: {
      stayedInBook: { win: 0, draw: 0, loss: 0, games: 0 },
      leftByUser: { win: 0, draw: 0, loss: 0, games: 0 },
      opponentLeftFirst: { win: 0, draw: 0, loss: 0, games: 0 },
    },
    userDeviationGroups: [],
    opponentDeviationGroups: [],
  };
  rep.userInBookMovesTotal = 0;
  rep.userMovesTotal = 0;
  const userDevGroups = new Map();
  const oppDevGroups = new Map();
  analyses.forEach((analysis, idx) => {
    const chk = checks[idx];
    if (!chk) return;
    rep.userInBookMovesTotal += chk.userInBookMoves || 0;
    rep.userMovesTotal += chk.userMovesTotal || 0;
    let status;
    let bucket;
    if (chk.userDeviation) {
      rep.gamesWithUserDeviation += 1;
      status = "leftByUser";
      bucket = rep.results.leftByUser;
      const key = `${chk.userDeviation.fen}|${chk.userDeviation.san}`;
      if (!userDevGroups.has(key)) {
        userDevGroups.set(key, {
          ply: chk.userDeviation.ply,
          moveNumber: chk.userDeviation.moveNumber,
          playedSan: chk.userDeviation.san,
          fen: chk.userDeviation.fen,
          prefixSan: chk.userDeviation.prefixSan,
          repertoireMoves: chk.userDeviation.candidates,
          family: chk.family,
          color: analysis.userColor,
          games: 0,
          classified: 0,
          results: { win: 0, draw: 0, loss: 0 },
          examples: [],
        });
      }
      const grp = userDevGroups.get(key);
      grp.games += 1;
      if (chk.userDeviation.classification && chk.userDeviation.classification !== "ok") grp.classified += 1;
      grp.results[analysis.result] = (grp.results[analysis.result] || 0) + 1;
      grp.examples.push({
        gameUrl: analysis.url,
        ply: chk.userDeviation.ply,
        san: chk.userDeviation.san,
        classification: chk.userDeviation.classification,
        winPctLoss: chk.userDeviation.winPctLoss,
        cpLoss: chk.userDeviation.cpLoss,
        result: analysis.result,
      });
    } else if (chk.opponentDeviation) {
      rep.gamesWithOpponentDeviationFirst += 1;
      status = "opponentLeftFirst";
      bucket = rep.results.opponentLeftFirst;
      const od = chk.opponentDeviation;
      const key = `${od.fen}|${od.san}`;
      if (!oppDevGroups.has(key)) {
        oppDevGroups.set(key, {
          ply: od.ply,
          moveNumber: od.moveNumber,
          opponentMoveSan: od.san,
          fen: od.fen,
          prefixSan: od.prefixSan,
          family: chk.family,
          color: analysis.userColor,
          games: 0,
          results: { win: 0, draw: 0, loss: 0 },
          examples: [],
        });
      }
      const grp = oppDevGroups.get(key);
      grp.games += 1;
      grp.results[analysis.result] = (grp.results[analysis.result] || 0) + 1;
      grp.examples.push({ gameUrl: analysis.url, ply: od.ply, san: od.san, result: analysis.result });
    } else {
      rep.gamesStayedInBookForUser += 1;
      status = "stayedInBook";
      bucket = rep.results.stayedInBook;
    }
    void status;
    bucket.games += 1;
    bucket[analysis.result] = (bucket[analysis.result] || 0) + 1;
  });
  rep.userDeviationGroups = [...userDevGroups.values()].sort(
    (a, b) => b.games - a.games || b.classified - a.classified,
  );
  rep.opponentDeviationGroups = [...oppDevGroups.values()].sort((a, b) => b.games - a.games);

  const puzzleMotifs = {};
  for (const p of puzzles) {
    const tag = p.motifTags[0] || "positional";
    puzzleMotifs[tag] = (puzzleMotifs[tag] || 0) + 1;
  }
  const puzzleGameUrls = new Set(puzzles.map((p) => p.source.gameUrl));
  const puzzlesSection = {
    count: puzzles.length,
    skippedCandidates: puzzleSkipped?.length ?? 0,
    gamesWithAtLeastOnePuzzle: puzzleGameUrls.size,
    byPrimaryMotif: puzzleMotifs,
    byClassification: {
      blunder: puzzles.filter((p) => p.source.classification === "blunder").length,
      mistake: puzzles.filter((p) => p.source.classification === "mistake").length,
    },
  };

  const openingsUsed = [];
  for (const a of analyses) {
    if (a.opening?.ecoName) openingsUsed.push(a.opening.ecoName);
  }

  return {
    schemaVersion: SUMMARY_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    username,
    sample: {
      requestedGames,
      gamesAnalysed: totalGames,
      months,
      fetchedArchives,
      cachedArchives,
      note: "Counts are exact totals over the games listed in games.json. They describe this small sample only; no extrapolation.",
    },
    analysisSettings: ANALYSIS_SETTINGS,
    totals: {
      games: totals.games,
      plies: totals.plies,
      userMoves: totals.userMoves,
      inaccuracies: totals.inaccuracies,
      mistakes: totals.mistakes,
      blunders: totals.blunders,
      classified: totals.classified,
      totalWinPctLoss: totals.totalWinPctLoss,
      perGame: totals.perGame,
      avgWinPctLossPerUserMove: totals.avgWinPctLossPerUserMove,
      results,
      bestPositionLosses: {
        note: "User mistakes/blunders made while the engine evaluated the position as equal or better for the user (win% before >= 50 at the pre-move position).",
        count: bestPositionLosses.count,
        games: bestPositionLosses.gameSet.size,
        winPctLoss: round1(bestPositionLosses.winPctLoss),
        examples: bestPositionLosses.examples,
      },
    },
    byColor: colors,
    byPhase: phases,
    byMotif,
    byOpeningFamily: [...families.values()],
    byTimeClass: [...timeClasses.values()],
    byMoveNumberBand: moveBands,
    byMoveNumber,
    clock: clockStats,
    repertoire: rep,
    puzzles: puzzlesSection,
    openingCards: {
      count: openingCards.length,
      byFamily: openingCards.reduce((acc, c) => {
        acc[c.opening.family] = (acc[c.opening.family] || 0) + 1;
        return acc;
      }, {}),
    },
    recurringThreshold: threshold,
  };
}
