// @ts-nocheck
// Personal puzzle generation from the user's own mistakes.
// A puzzle is emitted only when the engine's best move is unique enough (MultiPV=4)
// and the solution line validates move by move in chess.js.
import { Chess } from "chess.js";
import { ANALYSIS_SETTINGS } from "./settings";
import { clamp, phaseFor, pvToSan, round1, uciToSan, winPctFromCp } from "./util";

const MOTIF_TITLES = {
  missed_mate: "Find the mate",
  hanging_piece: "Don't leave a piece hanging",
  hanging_pawn: "Don't give away a pawn",
  missed_capture: "Win the material",
  allowed_fork: "Watch for the fork",
  allowed_pin: "See the pin",
  back_rank: "Back-rank danger",
  king_safety: "King safety",
  opening_pawn_move: "Opening move",
};

/** UCI score (side-to-move POV) -> comparable metrics for the side to move. */
function moverMetrics(score) {
  if (score.type === "cp") {
    const cp = clamp(score.value, -1000, 1000);
    return { kind: "cp", cp, winPct: winPctFromCp(cp) };
  }
  return {
    kind: "mate",
    mate: score.value,
    cp: null,
    winPct: score.value > 0 ? 100 : 0,
  };
}

function shortUuid(text) {
  const s = String(text || "game");
  const tail = s.split(/[/-]/).filter(Boolean).pop() || s;
  return tail.slice(-8);
}

export async function buildPuzzles(engine, username, analyses, { log } = {}) {
  const gate = ANALYSIS_SETTINGS.puzzleGate;
  const puzzles = [];
  const skipped = [];
  for (const analysis of analyses) {
    const candidates = analysis.moves.filter(
      (m) =>
        m.byUser &&
        (m.classification === "mistake" || m.classification === "blunder") &&
        (m.winPctLoss >= gate.puzzleWinPctLoss ||
          (m.cpLoss !== null && m.cpLoss >= gate.puzzleCpLoss)),
    );
    for (const m of candidates) {
      const fen = m.fenBefore;
      const playedUci = m.uci;
      const base = { gameUrl: analysis.url, ply: m.ply, moveNumber: m.moveNumber, san: m.san };
      const skip = (reason) => skipped.push({ ...base, reason });
      let result;
      try {
        result = await engine.analyse(fen, {
          depth: ANALYSIS_SETTINGS.puzzlePassDepth,
          multipv: ANALYSIS_SETTINGS.puzzlePassMultiPv,
        });
      } catch (error) {
        skip(`engine error: ${error.message}`);
        continue;
      }
      const lines = result.lines.filter((l) => l.pvUci.length > 0);
      if (lines.length < 2) {
        skip("no alternative move in MultiPV search (only move or terminal)");
        continue;
      }
      const best = lines[0];
      const second = lines[1];
      const bestUci = best.pvUci[0];
      if (!bestUci) {
        skip("engine returned no best move");
        continue;
      }
      if (bestUci === playedUci) {
        skip("deeper search prefers the move actually played");
        continue;
      }
      const bestM = moverMetrics(best.score);
      const secondM = moverMetrics(second.score);
      const gapWinPct = round1(bestM.winPct - secondM.winPct);
      let gapCp = null;
      if (bestM.kind === "cp" && secondM.kind === "cp") gapCp = bestM.cp - secondM.cp;
      else if (bestM.kind === "mate" && bestM.mate > 0 && secondM.winPct < 100) gapCp = 999;
      const unique =
        gapWinPct >= gate.uniqueMinWinPctGap || (gapCp !== null && gapCp >= gate.uniqueMinCpGap);
      if (!unique) {
        skip(
          `best move not unique enough (gap ${gapWinPct} win%, ${gapCp === null ? "n/a" : gapCp} cp, best ${uciToSan(fen, bestUci)} vs second ${uciToSan(fen, second.pvUci[0])})`,
        );
        continue;
      }
      const solution = pvToSan(fen, best.pvUci, ANALYSIS_SETTINGS.maxPuzzleSolutionPlies);
      if (solution.san.length === 0) {
        skip("solution line failed SAN conversion");
        continue;
      }
      // Independent validation: replay the whole solution from the FEN in a fresh chess.js board.
      let valid = true;
      try {
        const check = new Chess(fen);
        for (const u of solution.uci) {
          const mv = check.move({
            from: u.slice(0, 2),
            to: u.slice(2, 4),
            ...(u.length > 4 ? { promotion: u[4] } : {}),
          });
          if (!mv) {
            valid = false;
            break;
          }
        }
      } catch {
        valid = false;
      }
      if (!valid) {
        skip("solution line illegal in chess.js");
        continue;
      }
      const primaryMotif = m.motifs[0] || null;
      const titleBase = primaryMotif && MOTIF_TITLES[primaryMotif]
        ? MOTIF_TITLES[primaryMotif]
        : "Find the best move";
      const puzzle = {
        id: `pz-${username}-${shortUuid(analysis.id)}-p${m.ply}`,
        type: "personal_puzzle",
        title: `${titleBase} — move ${m.moveNumber} vs ${analysis.opponent.username}`,
        fen,
        sideToMove: analysis.userColor,
        solutionSan: solution.san,
        solutionUci: solution.uci,
        bestMove: { san: solution.san[0], uci: bestUci },
        motifTags: [...m.motifs],
        motifEvidence: [...m.motifEvidence],
        evaluation: {
          bestForMover: { winPct: round1(bestM.winPct), ...(bestM.kind === "cp" ? { cp: bestM.cp } : { mate: bestM.mate }) },
          secondForMover: { winPct: round1(secondM.winPct), ...(secondM.kind === "cp" ? { cp: secondM.cp } : { mate: secondM.mate }) },
          gapWinPct,
          gapCp,
          multipv: ANALYSIS_SETTINGS.puzzlePassMultiPv,
          depth: ANALYSIS_SETTINGS.puzzlePassDepth,
          secondBestMoveSan: uciToSan(fen, second.pvUci[0]),
        },
        source: {
          username,
          gameUrl: analysis.url,
          gameDate: analysis.date,
          ply: m.ply,
          moveNumber: m.moveNumber,
          color: analysis.userColor,
          opponent: analysis.opponent.username,
          opponentRating: analysis.opponent.rating,
          openingEco: analysis.opening.ecoCode,
          openingName: analysis.opening.ecoName,
          playedSan: m.san,
          playedUci: playedUci,
          classification: m.classification,
          winPctLoss: m.winPctLoss,
          cpLoss: m.cpLoss,
          evalBefore: m.evalBefore,
          evalAfter: m.evalAfter,
          bestMoveSan: m.bestMove?.san ?? null,
          result: analysis.result,
        },
      };
      puzzles.push(puzzle);
    }
  }
  log?.(
    `Personal puzzles: ${puzzles.length} generated, ${skipped.length} candidate mistake(s) skipped (not unique / not a puzzle position)`,
  );
  return { puzzles, skipped };
}

export async function buildCrushPuzzles(engine, username, analyses, { log } = {}) {
  const gate = ANALYSIS_SETTINGS.puzzleGate;
  const puzzles = [];
  const skipped = [];
  for (const analysis of analyses) {
    const candidates = analysis.moves.filter(
      (m) =>
        !m.byUser &&
        (m.classification === "mistake" || m.classification === "blunder") &&
        (m.winPctLoss >= gate.puzzleWinPctLoss ||
          (m.cpLoss !== null && m.cpLoss >= gate.puzzleCpLoss)),
    );
    for (const m of candidates) {
      const fen = m.fenAfter;
      const base = { gameUrl: analysis.url, ply: m.ply, moveNumber: m.moveNumber, san: m.san };
      const skip = (reason) => skipped.push({ ...base, reason });
      let result;
      try {
        result = await engine.analyse(fen, {
          depth: ANALYSIS_SETTINGS.puzzlePassDepth,
          multipv: ANALYSIS_SETTINGS.puzzlePassMultiPv,
        });
      } catch (error) {
        skip(`engine error: ${error.message}`);
        continue;
      }
      const lines = result.lines.filter((l) => l.pvUci.length > 0);
      if (lines.length < 2) {
        skip("no alternative move in MultiPV search (only move or terminal)");
        continue;
      }
      const best = lines[0];
      const second = lines[1];
      const bestUci = best.pvUci[0];
      if (!bestUci) {
        skip("engine returned no best move");
        continue;
      }
      const bestM = moverMetrics(best.score);
      const secondM = moverMetrics(second.score);
      const gapWinPct = round1(bestM.winPct - secondM.winPct);
      let gapCp = null;
      if (bestM.kind === "cp" && secondM.kind === "cp") gapCp = bestM.cp - secondM.cp;
      else if (bestM.kind === "mate" && bestM.mate > 0 && secondM.winPct < 100) gapCp = 999;
      const unique =
        gapWinPct >= gate.uniqueMinWinPctGap || (gapCp !== null && gapCp >= gate.uniqueMinCpGap);
      if (!unique) {
        skip(
          `best move not unique enough (gap ${gapWinPct} win%, ${gapCp === null ? "n/a" : gapCp} cp, best ${uciToSan(fen, bestUci)} vs second ${uciToSan(fen, second.pvUci[0])})`,
        );
        continue;
      }
      const solution = pvToSan(fen, best.pvUci, ANALYSIS_SETTINGS.maxPuzzleSolutionPlies);
      if (solution.san.length === 0) {
        skip("solution line failed SAN conversion");
        continue;
      }
      let valid = true;
      try {
        const check = new Chess(fen);
        for (const u of solution.uci) {
          const mv = check.move({
            from: u.slice(0, 2),
            to: u.slice(2, 4),
            ...(u.length > 4 ? { promotion: u[4] } : {}),
          });
          if (!mv) {
            valid = false;
            break;
          }
        }
      } catch {
        valid = false;
      }
      if (!valid) {
        skip("solution line illegal in chess.js");
        continue;
      }
      let phase = m.phase;
      if (phase !== "opening" && phase !== "middlegame" && phase !== "endgame") {
        try {
          phase = phaseFor(m.moveNumber, new Chess(fen));
        } catch {
          phase = "middlegame";
        }
      }
      const puzzle = {
        id: `cr-${username}-${shortUuid(analysis.id)}-p${m.ply}`,
        type: "crush_puzzle",
        title: `Crush the mistake — move ${m.moveNumber} vs ${analysis.opponent.username}`,
        fen,
        sideToMove: analysis.userColor,
        phase,
        solutionSan: solution.san,
        solutionUci: solution.uci,
        bestMove: { san: solution.san[0], uci: bestUci },
        motifTags: [],
        motifEvidence: [
          `Opponent ${m.classification === "blunder" ? "blundered" : "made a mistake"} with ${m.san} at move ${m.moveNumber}.`,
        ],
        evaluation: {
          bestForMover: { winPct: round1(bestM.winPct), ...(bestM.kind === "cp" ? { cp: bestM.cp } : { mate: bestM.mate }) },
          secondForMover: { winPct: round1(secondM.winPct), ...(secondM.kind === "cp" ? { cp: secondM.cp } : { mate: secondM.mate }) },
          gapWinPct,
          gapCp,
          multipv: ANALYSIS_SETTINGS.puzzlePassMultiPv,
          depth: ANALYSIS_SETTINGS.puzzlePassDepth,
          secondBestMoveSan: uciToSan(fen, second.pvUci[0]),
        },
        source: {
          username,
          gameUrl: analysis.url,
          gameDate: analysis.date,
          ply: m.ply,
          moveNumber: m.moveNumber,
          color: analysis.userColor,
          opponent: analysis.opponent.username,
          opponentRating: analysis.opponent.rating,
          openingEco: analysis.opening.ecoCode,
          openingName: analysis.opening.ecoName,
          playedSan: m.san,
          playedUci: m.uci,
          classification: m.classification,
          winPctLoss: m.winPctLoss,
          cpLoss: m.cpLoss,
          evalBefore: m.evalBefore,
          evalAfter: m.evalAfter,
          bestMoveSan: solution.san[0],
          result: analysis.result,
        },
      };
      puzzles.push(puzzle);
    }
  }
  log?.(
    `Crush puzzles: ${puzzles.length} generated, ${skipped.length} candidate opponent mistake(s) skipped`,
  );
  return { puzzles, skipped };
}
