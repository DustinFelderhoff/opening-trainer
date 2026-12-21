// @ts-nocheck
// Per-game Stockfish analysis: eval per ply, user-move classification, motif tags.
import { Chess } from "chess.js";
import { parsePgn, parseTimeControl } from "./pgn";
import { ANALYSIS_SETTINGS } from "./settings";
import {
  START_FEN,
  attackedSquaresBy,
  boardPieceAt,
  clamp,
  cpWhiteIfCp,
  opposite,
  phaseFor,
  pieceValue,
  pvToSan,
  round1,
  staticCaptureNet,
  uciToMove,
  uciToSan,
  winPctWhite,
} from "./util";

export function analysisSignature() {
  return JSON.stringify({
    // v2: motif names aligned with the puzzle-pack canonical list
    // (allowed_mate and back_rank folded into king_safety / evidence).
    v: 2,
    engine: ANALYSIS_SETTINGS.engine,
    mainPassDepth: ANALYSIS_SETTINGS.mainPassDepth,
    puzzlePassDepth: ANALYSIS_SETTINGS.puzzlePassDepth,
    puzzlePassMultiPv: ANALYSIS_SETTINGS.puzzlePassMultiPv,
    maxPvStoredPlies: ANALYSIS_SETTINGS.maxPvStoredPlies,
    classification: ANALYSIS_SETTINGS.classification,
    phases: ANALYSIS_SETTINGS.phases,
    winPctModel: ANALYSIS_SETTINGS.winPctModel,
    clockDailyCutoffSeconds: ANALYSIS_SETTINGS.clock.dailyCutoffInitialSeconds,
  });
}

/** Parse a game's PGN into a validated move list with FENs and clock data. */
export function buildMoveRecords(game, userColor) {
  const { headers, moves: tokens } = parsePgn(game.pgn);
  const { initialSeconds, incrementSeconds } = parseTimeControl(game.timeControl);
  const dailyLike =
    initialSeconds !== null && initialSeconds > ANALYSIS_SETTINGS.clock.dailyCutoffInitialSeconds;
  const chess = new Chess(START_FEN);
  const fens = [chess.fen()];
  const moves = [];
  const lastClock = { w: initialSeconds, b: initialSeconds };
  const movesSeen = { w: 0, b: 0 };
  for (let i = 0; i < tokens.length; i++) {
    const { san, clockSeconds } = tokens[i];
    const fenBefore = chess.fen();
    const turn = chess.turn();
    let played;
    try {
      played = chess.move(san);
    } catch {
      throw new Error(
        `Illegal or unparsable SAN "${san}" at ply ${i + 1} in ${game.url || game.uuid}`,
      );
    }
    if (!played) {
      throw new Error(`Illegal SAN "${san}" at ply ${i + 1} in ${game.url || game.uuid}`);
    }
    const ply = i + 1;
    const fenAfter = chess.fen();
    fens.push(fenAfter);
    const kingInCheck = chess.isCheck();
    const pieceBefore = boardPieceAt(new Chess(fenBefore), played.from)?.type ?? null;
    let clockBefore = null;
    let clockAfter = null;
    let secondsSpent = null;
    if (!dailyLike && typeof clockSeconds === "number" && Number.isFinite(clockSeconds)) {
      clockAfter = round1(clockSeconds);
      const prev = lastClock[turn];
      if (typeof prev === "number" && Number.isFinite(prev)) {
        clockBefore = round1(prev);
        const spent = prev + incrementSeconds - clockSeconds;
        secondsSpent = round1(Math.max(0, spent));
      }
      lastClock[turn] = clockSeconds;
    }
    movesSeen[turn] += 1;
    moves.push({
      ply,
      moveNumber: Math.floor((ply + 1) / 2),
      color: turn === "w" ? "white" : "black",
      san: played.san,
      uci: played.from + played.to + (played.promotion || ""),
      fenBefore,
      fenAfter,
      piece: played.piece || pieceBefore,
      captured: played.captured || null,
      givesCheck: kingInCheck,
      clockBefore,
      clockAfter,
      secondsSpent,
    });
  }
  return { headers, moves, fens, initialSeconds, incrementSeconds, finalFen: chess.fen() };
}

/** Evaluate every position of a game. `positions[i]` is the position before move i+1; last is the final position. */
export async function analysePositions(engine, fens, depth, maxPvPlies) {
  const positions = [];
  for (let i = 0; i < fens.length; i++) {
    const fen = fens[i];
    const probe = new Chess(fen);
    const turn = probe.turn();
    let record;
    if (probe.isCheckmate()) {
      const winner = turn === "w" ? "black" : "white";
      record = {
        ply: i,
        fen,
        sideToMove: turn === "w" ? "white" : "black",
        eval: { kind: "terminal", winner },
        bestMoveUci: null,
        bestMoveSan: null,
        pvUci: [],
        pvSan: [],
        depth: null,
      };
    } else if (probe.isStalemate()) {
      record = {
        ply: i,
        fen,
        sideToMove: turn === "w" ? "white" : "black",
        eval: { kind: "terminal", winner: "draw" },
        bestMoveUci: null,
        bestMoveSan: null,
        pvUci: [],
        pvSan: [],
        depth: null,
      };
    } else {
      const result = await engine.analyse(fen, { depth, multipv: 1 });
      const line = result.lines[0] || null;
      const bestUci = result.bestMoveUci || (line ? line.pvUci[0] : null);
      const pvUci = line ? line.pvUci.slice(0, maxPvPlies || 8) : [];
      let evalWhite;
      if (line && line.score) {
        if (line.score.type === "cp") {
          const cp = Number(line.score.value);
          evalWhite = { kind: "cp", cp: turn === "w" ? cp : -cp };
        } else {
          const mateRaw = Number(line.score.value);
          evalWhite = { kind: "mate", mate: turn === "w" ? mateRaw : -mateRaw };
        }
      } else {
        evalWhite = { kind: "cp", cp: 0 };
      }
      const pvSan = pvToSan(fen, pvUci, maxPvPlies || 8).san;
      record = {
        ply: i,
        fen,
        sideToMove: turn === "w" ? "white" : "black",
        eval: evalWhite,
        bestMoveUci: bestUci,
        bestMoveSan: bestUci ? uciToSan(fen, bestUci) : null,
        pvUci,
        pvSan,
        depth: line?.depth ?? depth,
      };
    }
    positions.push(record);
  }
  return positions;
}

/** Classify a user move from before/after white-POV evals. */
export function classifyMove(beforeEvalWhite, afterEvalWhite, userColor) {
  const userIsWhite = userColor === "white";
  const winBefore = userIsWhite ? winPctWhite(beforeEvalWhite) : 100 - winPctWhite(beforeEvalWhite);
  const winAfter = userIsWhite ? winPctWhite(afterEvalWhite) : 100 - winPctWhite(afterEvalWhite);
  const winLoss = round1(Math.max(0, winBefore - winAfter));
  const cpBefore = cpWhiteIfCp(beforeEvalWhite);
  const cpAfter = cpWhiteIfCp(afterEvalWhite);
  const cpLoss =
    cpBefore !== null && cpAfter !== null
      ? Math.round(Math.max(0, (cpBefore - cpAfter) * (userIsWhite ? 1 : -1)))
      : null;
  const th = ANALYSIS_SETTINGS.classification;
  let classification = "ok";
  if (winLoss >= th.winPctLoss.blunder || (cpLoss !== null && cpLoss >= th.cpLoss.blunder)) {
    classification = "blunder";
  } else if (
    winLoss >= th.winPctLoss.mistake ||
    (cpLoss !== null && cpLoss >= th.cpLoss.mistake)
  ) {
    classification = "mistake";
  } else if (
    winLoss >= th.winPctLoss.inaccuracy ||
    (cpLoss !== null && cpLoss >= th.cpLoss.inaccuracy)
  ) {
    classification = "inaccuracy";
  }
  return {
    classification,
    winLoss,
    cpLoss,
    winPctBefore: round1(winBefore),
    winPctAfter: round1(winAfter),
  };
}

/** +1 when a white-POV mate score means the user is the side delivering mate, -1 when the user is being mated. */
function mateSignForUser(mateValue, userColor) {
  const userDelivers = userColor === "white" ? mateValue > 0 : mateValue < 0;
  return userDelivers ? 1 : -1;
}

/**
 * Motif tags for a classified user move. Each tag is anchored either to the engine's
 * best line before the move, the engine's refutation after it, or static geometry of
 * that refutation. Heuristic tags are named *_move and documented in SCHEMA.md.
 *
 * Only the canonical motif names used by the puzzle packs are emitted (FORMATS.md
 * §3.2 / STORAGE_MOTIFS in tools/size/lib/storage.mjs, coach subset):
 *   missed_mate, missed_capture, hanging_piece, hanging_pawn, allowed_fork,
 *   allowed_pin, king_safety, opening_pawn_move.
 * Forced mate for the opponent and back-rank mates are evidence on `king_safety`,
 * not separate tags.
 */
export function detectMotifs({
  userColor,
  move,
  phase,
  winLoss,
  cpLoss,
  beforePos,
  afterPos,
}) {
  const motifs = [];
  const evidence = [];
  const add = (tag, text) => {
    if (!motifs.includes(tag)) motifs.push(tag);
    if (text) evidence.push(text);
  };
  const userIsWhite = userColor === "white";
  const oppChar = userIsWhite ? "b" : "w";
  const userChar = userIsWhite ? "w" : "b";
  const beforeEval = beforePos.eval;
  const afterEval = afterPos.eval;

  // ---- Missed mate / allowed mate (engine mate scores) ----
  if (beforeEval.kind === "mate" && mateSignForUser(beforeEval.mate, userColor) === 1) {
    const n = Math.abs(beforeEval.mate);
    if (!(afterEval.kind === "mate" && mateSignForUser(afterEval.mate, userColor) === 1)) {
      add(
        "missed_mate",
        `engine had mate in ${n} for ${userColor} (best ${beforePos.bestMoveSan || beforePos.bestMoveUci})`,
      );
    }
  }
  if (afterEval.kind === "mate" && mateSignForUser(afterEval.mate, userColor) === -1) {
    // A forced mate for the opponent after your move is the extreme case of an unsafe
    // king; the canonical tag list has no separate allowed_mate tag, so this is tagged
    // king_safety with mate evidence.
    add(
      "king_safety",
      `after ${move.san}, ${opposite(userColor)} has forced mate in ${Math.abs(afterEval.mate)}`,
    );
  }

  // ---- Best move before the mistake ----
  const bestUci = beforePos.bestMoveUci || beforePos.pvUci[0] || null;
  if (bestUci) {
    const bestNet = staticCaptureNet(move.fenBefore, bestUci);
    if (bestNet.isCapture && bestNet.net >= 100) {
      add(
        "missed_capture",
        `best move ${beforePos.bestMoveSan || uciToSan(move.fenBefore, bestUci)} captures and wins ${(
          bestNet.net / 100
        ).toFixed(1)} pawns of material`,
      );
    }
  }

  // ---- Refutation after the played move (opponent's engine best reply) ----
  const refUci = afterPos.bestMoveUci || afterPos.pvUci[0] || null;
  const refSan = refUci ? afterPos.bestMoveSan || uciToSan(move.fenAfter, refUci) : null;
  let refBoard = null;
  let refApplied = null;
  if (refUci) {
    const refCapture = staticCaptureNet(move.fenAfter, refUci);
    if (refCapture.isCapture && refCapture.net >= 200) {
      add(
        "hanging_piece",
        `refutation ${refSan} wins a piece or better (static gain ${(refCapture.net / 100).toFixed(1)} pawns)`,
      );
    } else if (refCapture.isCapture && refCapture.net >= 100) {
      add("hanging_pawn", `refutation ${refSan} wins a pawn (static gain ${(refCapture.net / 100).toFixed(1)})`);
    }
    try {
      refBoard = new Chess(move.fenAfter);
      const targetBefore = boardPieceAt(refBoard, uciToMove(refUci).to);
      refApplied = refBoard.move(uciToMove(refUci));
      const movedType = refApplied.piece;
      const movedFrom = refApplied.from;
      const movedTo = refApplied.to;
      const givesCheck = refBoard.isCheck();
      if (givesCheck) {
        add("king_safety", `refutation ${refSan} gives check to the ${userColor} king`);
      }
      // Fork: a non-pawn, non-capturing refutation move attacks two valuable pieces,
      // or attacks a valuable piece while giving check.
      if (movedType !== "p" && movedType !== "k" && !targetBefore) {
        const squares = attackedSquaresBy(refBoard, movedTo, { type: movedType, color: oppChar });
        const attackedValuable = [];
        for (const sq of squares) {
          const p = boardPieceAt(refBoard, sq);
          if (p && p.color === userChar && pieceValue(p.type) >= 300) attackedValuable.push(sq);
        }
        if (attackedValuable.length >= 2 || (attackedValuable.length >= 1 && givesCheck)) {
          add(
            "allowed_fork",
            `refutation ${refSan} forks ${attackedValuable.length} valuable ${userColor} piece(s)${
              givesCheck ? " with check" : ""
            }`,
          );
        }
      }
      // Pin / skewer created by a refutation slider move: own (user) valuable piece on the
      // ray, then own king or queen behind it.
      if (movedType === "b" || movedType === "r" || movedType === "q") {
        const dirMap = {
          b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
          r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
          q: [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]],
        };
        const f0 = movedTo.charCodeAt(0) - 97;
        const r0 = Number(movedTo[1]);
        let pinnedText = null;
        for (const [df, dr] of dirMap[movedType]) {
          let f = f0 + df;
          let r = r0 + dr;
          let first = null;
          let second = null;
          while (f >= 0 && f < 8 && r >= 1 && r <= 8) {
            const sq = String.fromCharCode(97 + f) + String(r);
            const p = boardPieceAt(refBoard, sq);
            if (p) {
              if (!first) first = { sq, p };
              else {
                second = { sq, p };
                break;
              }
            }
            f += df;
            r += dr;
          }
          if (
            first &&
            second &&
            first.p.color === userChar &&
            second.p.color === userChar &&
            pieceValue(first.p.type) >= 300 &&
            (second.p.type === "k" || second.p.type === "q")
          ) {
            pinnedText = `refutation ${refSan} pins the ${first.p.type} on ${first.sq} to the ${
              second.p.type === "k" ? "king" : "queen"
            } on ${second.sq}`;
            break;
          }
        }
        if (pinnedText) add("allowed_pin", pinnedText);
      }
      void movedFrom;
    } catch {
      // Geometry helpers are best-effort tags only; never fail the analysis on them.
    }
  }

  // ---- Back-rank mate: the refutation's PV ends in mate by a rook/queen on the user's back rank ----
  if (afterEval.kind === "mate" && mateSignForUser(afterEval.mate, userColor) === -1) {
    try {
      const replay = new Chess(move.fenAfter);
      let lastMove = null;
      const pv = afterPos.pvUci.slice(0, 15);
      for (const u of pv) {
        const played = replay.move(uciToMove(u));
        if (!played) break;
        lastMove = played;
        if (replay.isCheckmate() || replay.isStalemate()) break;
      }
      const backRank = userIsWhite ? "1" : "8";
      let kingSq = null;
      for (const row of replay.board()) {
        for (const cell of row) {
          if (cell && cell.type === "k" && cell.color === userChar) kingSq = cell.square;
        }
      }
      if (
        replay.isCheckmate() &&
        lastMove &&
        (lastMove.piece === "r" || lastMove.piece === "q")
        && lastMove.to[1] === backRank &&
        kingSq &&
        kingSq[1] === backRank
      ) {
        // Back-rank mate is evidence on king_safety (no separate tag in the canonical list).
        add(
          "king_safety",
          `forced mate ends with ${lastMove.san} on the back rank (${lastMove.to}) against the king on ${kingSq}`,
        );
      }
    } catch {
      /* best-effort tag */
    }
  }

  // ---- Heuristic: losing pawn move in the opening phase ----
  if (
    phase === "opening" &&
    move.piece === "p" &&
    (winLoss >= ANALYSIS_SETTINGS.classification.winPctLoss.mistake ||
      (cpLoss !== null && cpLoss >= ANALYSIS_SETTINGS.classification.cpLoss.mistake))
  ) {
    add(
      "opening_pawn_move",
      `pawn move ${move.san} in the opening (move ${move.moveNumber}) loses >= mistake-level evaluation`,
    );
  }

  void refBoard;
  return { motifs, evidence };
}

/**
 * Full analysis of one game. Returns the stored analysis record (see SCHEMA.md).
 */
export async function analyseGame(engine, game, { log } = {}) {
  const userColor = game.userColor;
  const built = buildMoveRecords(game, userColor);
  const startedAt = Date.now();
  const positions = await analysePositions(
    engine,
    built.fens,
    ANALYSIS_SETTINGS.mainPassDepth,
    ANALYSIS_SETTINGS.maxPvStoredPlies,
  );

  const moveRecords = [];
  const userMistakes = [];
  let userMoves = 0;
  let inaccuracies = 0;
  let mistakes = 0;
  let blunders = 0;
  let totalWinLoss = 0;

  for (let i = 0; i < built.moves.length; i++) {
    const m = built.moves[i];
    const beforePos = positions[i];
    const afterPos = positions[i + 1];
    const isUserMove = m.color === userColor;
    const boardAfter = new Chess(m.fenAfter);
    const phase = phaseFor(m.moveNumber, boardAfter);
    const rec = {
      ply: m.ply,
      moveNumber: m.moveNumber,
      color: m.color,
      san: m.san,
      uci: m.uci,
      fenBefore: m.fenBefore,
      fenAfter: m.fenAfter,
      phase,
      byUser: isUserMove,
      classification: null,
      winPctLoss: null,
      cpLoss: null,
      evalBefore: null,
      evalAfter: null,
      bestMove: null,
      pvSan: [],
      pvUci: [],
      motifs: [],
      motifEvidence: [],
      clockBefore: m.clockBefore,
      clockAfter: m.clockAfter,
      secondsSpent: m.secondsSpent,
    };
    if (isUserMove) {
      userMoves += 1;
      const cls = classifyMove(beforePos.eval, afterPos.eval, userColor);
      const motifs = detectMotifs({
        userColor,
        move: m,
        phase,
        winLoss: cls.winLoss,
        cpLoss: cls.cpLoss,
        beforePos,
        afterPos,
      });
      rec.classification = cls.classification;
      rec.winPctLoss = cls.winLoss;
      rec.cpLoss = cls.cpLoss;
      rec.evalBefore = beforePos.eval;
      rec.evalAfter = afterPos.eval;
      rec.winPctBefore = cls.winPctBefore;
      rec.winPctAfter = cls.winPctAfter;
      rec.bestMove = beforePos.bestMoveSan
        ? { san: beforePos.bestMoveSan, uci: beforePos.bestMoveUci }
        : null;
      rec.pvSan = beforePos.pvSan;
      rec.pvUci = beforePos.pvUci;
      rec.motifs = motifs.motifs;
      rec.motifEvidence = motifs.evidence;
      rec.opponentBestReply = afterPos.bestMoveSan
        ? { san: afterPos.bestMoveSan, uci: afterPos.bestMoveUci }
        : null;
      totalWinLoss += cls.winLoss;
      if (cls.classification === "inaccuracy") inaccuracies += 1;
      if (cls.classification === "mistake") mistakes += 1;
      if (cls.classification === "blunder") blunders += 1;
      if (cls.classification !== "ok") {
        userMistakes.push(rec);
      }
    } else {
      const opponentColor = userColor === "white" ? "black" : "white";
      const cls = classifyMove(beforePos.eval, afterPos.eval, opponentColor);
      rec.classification = cls.classification;
      rec.winPctLoss = cls.winLoss;
      rec.cpLoss = cls.cpLoss;
      rec.evalBefore = beforePos.eval;
      rec.evalAfter = afterPos.eval;
      rec.winPctBefore = cls.winPctBefore;
      rec.winPctAfter = cls.winPctAfter;
      rec.bestMove = afterPos.bestMoveSan
        ? { san: afterPos.bestMoveSan, uci: afterPos.bestMoveUci }
        : null;
      rec.pvSan = afterPos.pvSan;
      rec.pvUci = afterPos.pvUci;
    }
    moveRecords.push(rec);
  }

  const record = {
    id: game.uuid,
    url: game.url,
    date: game.endTime,
    timeClass: game.timeClass,
    timeControl: game.timeControl,
    initialSeconds: built.initialSeconds,
    incrementSeconds: built.incrementSeconds,
    rated: game.rated,
    userColor,
    user: {
      username: userColor === "white" ? game.white.username : game.black.username,
      rating: userColor === "white" ? game.white.rating : game.black.rating,
    },
    opponent: {
      username: userColor === "white" ? game.black.username : game.white.username,
      rating: userColor === "white" ? game.black.rating : game.white.rating,
    },
    result: resultForUser(game, userColor),
    termination: built.headers.Termination || null,
    opening: {
      ecoCode: built.headers.ECO || null,
      ecoName: openingNameFromUrl(built.headers.ECOUrl || game.eco) || null,
    },
    plyCount: built.moves.length,
    userMoves,
    counts: { inaccuracy: inaccuracies, mistake: mistakes, blunder: blunders },
    totalWinPctLoss: round1(totalWinLoss),
    avgWinPctLossPerUserMove: userMoves > 0 ? round1(totalWinLoss / userMoves) : 0,
    positions,
    moves: moveRecords,
    analysedAt: new Date().toISOString(),
    analysisMs: Date.now() - startedAt,
    analysisSettings: {
      engine: ANALYSIS_SETTINGS.engine,
      depth: ANALYSIS_SETTINGS.mainPassDepth,
      multipv: 1,
    },
  };
  log?.(
    `  ${game.url} ${game.userColor} vs ${record.opponent.username} (${record.result}, ${built.moves.length} plies): +${inaccuracies} inacc / ${mistakes} mistakes / ${blunders} blunders`,
  );
  return record;
}

export function resultForUser(game, userColor) {
  // Prefer the PGN Result header; fall back to the Chess.com per-colour result field.
  const { headers } = parsePgn(game.pgn || "");
  const pgnResult = headers.Result;
  if (pgnResult === "1-0") return userColor === "white" ? "win" : "loss";
  if (pgnResult === "0-1") return userColor === "black" ? "win" : "loss";
  if (pgnResult === "1/2-1/2") return "draw";
  const sideResult = userColor === "white" ? game.white?.result : game.black?.result;
  if (sideResult === "win") return "win";
  if (typeof sideResult === "string") {
    if (["agreed", "repetition", "stalemate", "insufficient", "50move"].includes(sideResult)) {
      return "draw";
    }
    return "loss";
  }
  return "draw";
}

export function openingNameFromUrl(url) {
  if (!url) return null;
  try {
    const parts = String(url).split("/").filter(Boolean);
    const slug = decodeURIComponent(parts[parts.length - 1] || "");
    if (!slug) return null;
    return slug
      .replace(/-/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  } catch {
    return null;
  }
}

export { clamp };
