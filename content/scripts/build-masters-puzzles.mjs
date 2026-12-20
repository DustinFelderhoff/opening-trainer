// Mines chess puzzles from CC0 Lichess open-database games with Stockfish.
//
// Source: https://database.lichess.org/standard/lichess_db_standard_rated_<YYYY-MM>.pgn.zst
// Licence: CC0 1.0 (database.lichess.org: "Database exports are released under the
// Creative Commons CC0 license"). Only an HTTP Range prefix of the month file is
// requested and cached under .cache/; the full monthly file is tens of GB and is
// never downloaded.
//
// Pipeline:
//   1. Parse complete games from the cached compressed prefix (line-based PGN parser).
//   2. Keep games where both players are Lichess-rated >= 2200, the result is
//      decisive, base time >= 180 s (rapid or slower) and there are >= 20 moves.
//   3. Candidates: the winner's moves from ply 16 on that are a capture, check or
//      promotion (at most MAX_CANDIDATES_PER_GAME per game, deduped by position).
//   4. Evaluate candidates with a pool of Stockfish 17.1 lite-single workers using
//      the same uniqueness gate as the personal coach pipeline (tools/coach):
//      depth 16, MultiPV 4; played move == engine best move; best-vs-second gap
//      >= 5 win% OR >= 80 cp; best win% >= 55; solution <= 6 PV plies replayed in
//      chess.js (win% = 50 + 50*(2/(1+exp(-0.00368208*cp)) - 1), cp clamped +/-1000,
//      mate = 100/0).
//   5. Classify each accepted puzzle into one coach weakness key from the PV /
//      position (mate, opening pawn move, hanging pawn/piece, fork, pin, king
//      safety, missed capture; fallback middlegame-tactics) and an estimated band.
//      The theme tags are stored in the puzzle `themes` so chunking (lib/chunks.mjs)
//      is driven by the same tags.
//   6. Accept at most MINED_CELL_CAP per (weakness, band) cell in bands 800-1599.
//
// The band is an ESTIMATE, not a measured rating: see estimateBand() / the
// `bandEstimate` string recorded in the cache. rating = band midpoint (900/1100/
// 1300/1500).
//
// Output: app/content/.cache/masters-mined.json (git-ignored) with LPK1-ready
// `records` and a `meta` sidecar (provenance + engine gate numbers) that
// build-puzzles.mjs merges into puzzles/puzzles.json and puzzles/masters-meta.json.
//
// Usage:
//   node scripts/build-masters-puzzles.mjs            # mine from cached prefix
//   node scripts/build-masters-puzzles.mjs --refresh  # re-download prefix + re-mine
//   node scripts/build-masters-puzzles.mjs --probe    # game counts only

import { createReadStream } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { createZstdDecompress } from "node:zlib";
import { fileURLToPath } from "node:url";
import { Chess } from "chess.js";
import { Engine, CONTENT_ROOT } from "./lib/engine.mjs";

export const MASTERS_MONTH = "2026-11";
export const MASTERS_URL = `https://database.lichess.org/standard/lichess_db_standard_rated_${MASTERS_MONTH}.pgn.zst`;
export const MASTERS_PAGE = "https://database.lichess.org/";
export const MASTERS_LICENSE =
  "CC0 1.0 Public Domain Dedication (database.lichess.org: 'Database exports are released under the Creative Commons CC0 license.')";
export const MASTERS_SOURCE_ID = "lichess-open-masters";
const USER_AGENT = "Mozilla/5.0 opening-trainer-content-builder";
const CACHE_FILE = path.join(CONTENT_ROOT, ".cache", "masters-mined.json");
const PREFIX_FILE = path.join(CONTENT_ROOT, ".cache", `masters_${MASTERS_MONTH}_prefix.zst`);

// Mining settings (echoed into the output file).
export const MIN_ELO = 2200;
export const MIN_BASE_SECONDS = 180;
export const MASTERS_MAX_BYTES = 256 * 1024 * 1024; // compressed prefix (HTTP Range)
export const MASTERS_ENGINE_DEPTH = 16;
export const MASTERS_ENGINE_MULTIPV = 4;
export const MASTERS_MAX_PV_PLIES = 6;
export const UNIQUE_MIN_WIN_PCT_GAP = 5;
export const UNIQUE_MIN_CP_GAP = 80;
export const MASTERS_BANDS = ["800-999", "1000-1199", "1200-1399", "1400-1599"];
export const MINED_CELL_CAP = 24; // per (weakness key, band)
export const MAX_EVALUATIONS = 3600;
export const MAX_ELIGIBLE_GAMES = 500;
export const MAX_CANDIDATES_PER_GAME = 12;
export const ENGINE_WORKERS = 10;

const BAND_MIDPOINT = {
  "800-999": 900,
  "1000-1199": 1100,
  "1200-1399": 1300,
  "1400-1599": 1500,
  "1600-1800": 1700,
};

export const MASTERS_BAND_RULE =
  "estimateBand (heuristic, NOT a measured rating): mate-in-1 -> 1000-1199, mate-in-2 -> 1200-1399, longer mate -> 1400-1599; non-mate gap = max(gapWinPct, gapCp/16): >=30 -> 800-999, >=20 -> 1000-1199, >=13 -> 1200-1399, else 1400-1599; rating = band midpoint";

function clampCp(cp) {
  return Math.max(-1000, Math.min(1000, cp));
}

export function winPctFromScore(score) {
  if (score.type === "mate") return score.value > 0 ? 100 : 0;
  const cp = clampCp(score.value);
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

/** Estimated band from forced-mate length and the best-vs-second gap (heuristic). */
export function estimateBand(solutionPlies, mateForSolver, gapWinPct, gapCp) {
  const solverMoves = Math.ceil(solutionPlies / 2);
  if (mateForSolver) {
    return solverMoves <= 1 ? "1000-1199" : solverMoves === 2 ? "1200-1399" : "1400-1599";
  }
  const gap = Math.max(gapWinPct, (gapCp ?? 0) / 16);
  if (gap >= 30) return "800-999";
  if (gap >= 20) return "1000-1199";
  if (gap >= 13) return "1200-1399";
  return "1400-1599";
}

function parseHeaderLine(line) {
  const match = /^\[([A-Za-z0-9_]+)\s+"(.*)"\]\s*$/.exec(line);
  return match ? [match[1], match[2]] : null;
}

function baseSeconds(timeControl) {
  if (!timeControl) return null;
  const match = /^(\d+)(?:\+(\d+))?$/.exec(timeControl);
  if (!match) return null;
  return Number(match[1]);
}

function movetextToSan(movetext) {
  const cleaned = movetext
    .replace(/\{[^}]*\}/g, " ")
    .replace(/;[^\n]*/g, " ")
    .replace(/\$\d+/g, " ")
    .replace(/\([^()]*\)/g, " ")
    .replace(/\([^()]*\)/g, " ");
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  const moves = [];
  for (const token of tokens) {
    if (/^\d+\.+$/.test(token)) continue;
    if (/^\d+\.+\S/.test(token)) {
      const rest = token.replace(/^\d+\.+/, "");
      if (rest) moves.push(rest);
      continue;
    }
    if (token === "1-0" || token === "0-1" || token === "1/2-1/2" || token === "*") continue;
    moves.push(token);
  }
  return moves.map((san) => san.replace(/[!?]+$/, ""));
}

function parseGame(text) {
  const lines = text.split("\n");
  const headers = {};
  let movetextStart = lines.length;
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith("[")) {
      const header = parseHeaderLine(trimmed);
      if (header) headers[header[0]] = header[1];
    } else if (trimmed.length > 0) {
      movetextStart = i;
      break;
    }
  }
  return { headers, san: movetextToSan(lines.slice(movetextStart).join(" ")) };
}

function isEligibleGame(headers, san) {
  if (headers.Variant && headers.Variant.toLowerCase() !== "standard") return false;
  if (headers.Result !== "1-0" && headers.Result !== "0-1") return false;
  const white = Number(headers.WhiteElo);
  const black = Number(headers.BlackElo);
  if (!Number.isFinite(white) || !Number.isFinite(black)) return false;
  if (white < MIN_ELO || black < MIN_ELO) return false;
  const base = baseSeconds(headers.TimeControl);
  if (base === null || base < MIN_BASE_SECONDS) return false;
  return san.length >= 20;
}

export function pvUciToSan(fen, pvUci) {
  const board = new Chess(fen);
  const san = [];
  for (const uci of pvUci) {
    const move = board.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      ...(uci.length > 4 ? { promotion: uci[4] } : {}),
    });
    if (!move) throw new Error(`illegal PV move ${uci}`);
    san.push(move.san);
  }
  return san;
}

function gameIdFromHeaders(headers) {
  const site = headers.Site ?? "";
  const parts = site.split(/[/-]/).filter(Boolean);
  return parts[parts.length - 1] ?? null;
}

// ---------------------------------------------------------------- classification

const PIECE_VALUE = { n: 3, b: 3, r: 5, q: 9 };

/** Squares attacked by the piece on `from` in `chess` (ignores pins). */
function attackedSquares(chess, from) {
  const piece = chess.get(from);
  if (!piece) return [];
  const board = chess.board();
  const file = from.charCodeAt(0) - 97;
  const rank = Number(from[1]) - 1;
  const out = [];
  const at = (f, r) => (f >= 0 && f < 8 && r >= 0 && r < 8 ? board[7 - r][f] : undefined);
  const push = (f, r) => {
    const sq = at(f, r);
    if (sq) out.push({ square: `${String.fromCharCode(97 + f)}${r + 1}`, piece: sq });
    return sq;
  };
  const dirs = {
    n: [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]],
    k: [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]],
    b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
    r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
  };
  if (piece.type === "p") {
    const d = piece.color === "w" ? 1 : -1;
    push(file - 1, rank + d);
    push(file + 1, rank + d);
  } else if (piece.type === "n" || piece.type === "k") {
    for (const [df, dr] of dirs[piece.type]) push(file + df, rank + dr);
  } else {
    const rays = piece.type === "q" ? [...dirs.b, ...dirs.r] : dirs[piece.type];
    for (const [df, dr] of rays) {
      for (let f = file + df, r = rank + dr; f >= 0 && f < 8 && r >= 0 && r < 8; f += df, r += dr) {
        const hit = push(f, r);
        if (hit) break;
      }
    }
  }
  return out.filter((entry) => entry.piece);
}

/** True when an enemy piece is pinned to their king by a solver slider. */
function hasPin(fenAfter, solversColor) {
  const chess = new Chess(fenAfter);
  const board = chess.board();
  let enemyKing = null;
  for (const row of board) {
    for (const cell of row) {
      if (cell && cell.type === "k" && cell.color !== solversColor) {
        enemyKing = cell.square;
      }
    }
  }
  if (!enemyKing) return false;
  const kf = enemyKing.charCodeAt(0) - 97;
  const kr = Number(enemyKing[1]) - 1;
  const at = (f, r) => (f >= 0 && f < 8 && r >= 0 && r < 8 ? board[7 - r][f] : null);
  const rays = [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const [df, dr] of rays) {
    let between = null;
    for (let f = kf + df, r = kr + dr; f >= 0 && f < 8 && r >= 0 && r < 8; f += df, r += dr) {
      const cell = at(f, r);
      if (!cell) continue;
      if (cell.color === solversColor) {
        const diagonal = df !== 0 && dr !== 0;
        if ((diagonal && (cell.type === "b" || cell.type === "q")) || (!diagonal && (cell.type === "r" || cell.type === "q"))) {
          if (between) return true;
        }
        break;
      }
      if (between) break; // two enemy pieces on the ray: no pin
      between = cell;
    }
  }
  return false;
}

/**
 * Deterministic weakness classification for a mined puzzle from its validated PV.
 * Returns { key, themes } where themes are the tags stored on the puzzle and the
 * chunk rules in scripts/lib/chunks.mjs recognise them.
 */
export function classifyMined({ fen, pvUci, mateForSolver, ply }) {
  const sanFirst = pvUciToSan(fen, [pvUci[0]])[0];
  const chess = new Chess(fen);
  const from = pvUci[0].slice(0, 2);
  const to = pvUci[0].slice(2, 4);
  const mover = chess.get(from);
  const target = chess.get(to);
  const played = chess.move({
    from,
    to,
    ...(pvUci[0].length > 4 ? { promotion: pvUci[0][4] } : {}),
  });
  const afterFen = chess.fen();
  const givesCheck = /[+#]/.test(played.san) && !chess.isCheckmate();
  const solverColor = mover.color;

  if (mateForSolver || chess.isCheckmate()) {
    const solverMoves = Math.ceil(pvUci.length / 2);
    return { key: "missed_mate", themes: ["mate", `mateIn${solverMoves}`] };
  }
  if (mover.type === "p" && ply < 40) {
    return { key: "opening_pawn_move", themes: ["opening"] };
  }
  if (target && target.type === "p") {
    return { key: "hanging_pawn", themes: ["hangingPawn"] };
  }
  if (target && target.type !== "p") {
    return { key: "hanging_piece", themes: ["hangingPiece"] };
  }
  // Fork: the moved piece attacks two or more enemy pieces, or the king + a piece.
  const attacks = attackedSquares(new Chess(afterFen), to).filter((a) => a.piece.color !== solverColor);
  const attackedPieces = attacks.filter((a) => a.piece.type !== "p" && a.piece.type !== "k");
  const attacksKing = attacks.some((a) => a.piece.type === "k");
  if (attackedPieces.length >= 2 || (attacksKing && attackedPieces.length >= 1)) {
    return { key: "allowed_fork", themes: ["fork"] };
  }
  if (hasPin(afterFen, solverColor)) {
    return { key: "allowed_pin", themes: ["pin"] };
  }
  if (givesCheck) {
    return { key: "king_safety", themes: ["kingSafety"] };
  }
  // Sacrifice / deflection: the opponent's PV reply captures the moved piece.
  if (pvUci.length >= 2) {
    const reply = new Chess(afterFen);
    const cap = reply.move({
      from: pvUci[1].slice(0, 2),
      to: pvUci[1].slice(2, 4),
      ...(pvUci[1].length > 4 ? { promotion: pvUci[1][4] } : {}),
    });
    if (cap && cap.captured) {
      return { key: "missed_capture", themes: ["missedCapture"] };
    }
  }
  return { key: "middlegame-tactics", themes: ["middlegameTactic"] };
}

// ---------------------------------------------------------------- prefix + parsing

async function ensurePrefix(maxBytes, refresh) {
  if (!refresh) {
    try {
      const info = await stat(PREFIX_FILE);
      if (info.size === maxBytes) return PREFIX_FILE;
    } catch {
      // not cached yet
    }
  }
  await mkdir(path.dirname(PREFIX_FILE), { recursive: true });
  console.log(`Downloading first ${(maxBytes / 1048576).toFixed(0)} MB of ${MASTERS_URL} ...`);
  const response = await fetch(MASTERS_URL, {
    headers: { "User-Agent": USER_AGENT, Range: `bytes=0-${maxBytes - 1}` },
  });
  if (response.status !== 206 && response.status !== 200) {
    throw new Error(`HTTP ${response.status} for ${MASTERS_URL}`);
  }
  const chunks = [];
  let written = 0;
  let lastLog = 0;
  const started = Date.now();
  for await (const chunk of response.body) {
    const buffer = Buffer.from(chunk);
    written += buffer.length;
    chunks.push(buffer);
    if (written - lastLog >= 32 * 1024 * 1024) {
      lastLog = written;
      const sec = Math.max(1, (Date.now() - started) / 1000);
      console.log(`  ${(written / 1048576).toFixed(0)} / ${(maxBytes / 1048576).toFixed(0)} MB (${(written / 1048576 / sec).toFixed(2)} MB/s)`);
    }
  }
  if (written !== maxBytes) throw new Error(`Downloaded ${written} bytes, expected ${maxBytes}.`);
  await writeFile(PREFIX_FILE, Buffer.concat(chunks));
  return PREFIX_FILE;
}

async function collectEligibleGames(maxBytes, refresh, { probe = false, log = () => {} } = {}) {
  const prefixFile = await ensurePrefix(maxBytes, refresh);
  const { readFile: readFileFn } = await import("node:fs/promises");
  const buffer = await readFileFn(prefixFile);
  // The month file is a zstd seekable archive: repeated (12-byte skippable frame +
  // standard zstd frame) segments. Find each segment start (magic + frame magic),
  // decode the frame and stop early once enough eligible games have been collected.
  const segMagic = Buffer.from("502a4d1804000000", "hex");
  const frameMagic = Buffer.from("28b52ffd", "hex");
  const starts = [];
  for (let i = 0; i + 16 <= buffer.length; i += 1) {
    if (buffer.compare(segMagic, 0, 8, i, i + 8) !== 0) continue;
    if (buffer.compare(frameMagic, 0, 4, i + 12, i + 16) !== 0) continue;
    starts.push(i);
    i += 15;
  }
  if (starts.length === 0 || starts[0] !== 0) {
    throw new Error(`Unexpected masters prefix format: ${starts.length} segments`);
  }

  const games = [];
  let parsed = 0;
  let eligible = 0;
  let current = null;
  let carry = "";
  const maxEligible = probe ? Number.POSITIVE_INFINITY : MAX_ELIGIBLE_GAMES;

  const finalize = () => {
    if (!current || current.movetext.length === 0) {
      current = null;
      return;
    }
    const text = `${current.header.join("\n")}\n\n${current.movetext.join("\n")}`;
    current = null;
    parsed += 1;
    const game = parseGame(text);
    if (isEligibleGame(game.headers, game.san)) {
      eligible += 1;
      if (!probe) games.push(game);
    }
  };
  const handleLine = (rawLine) => {
    const line = rawLine.replace(/\r$/, "");
    if (line.startsWith("[Event ")) {
      if (current && current.movetext.length > 0) finalize();
      if (!current) current = { header: [], movetext: [] };
    }
    if (line.trim() === "") {
      if (current && current.header.length > 0 && current.movetext.length > 0) finalize();
      return;
    }
    if (!current) return;
    if (line.startsWith("[")) {
      if (current.movetext.length === 0) current.header.push(line);
      return;
    }
    current.movetext.push(line);
  };

  const stream = await import("node:stream");
  outer: for (let s = 0; s < starts.length; s += 1) {
    const start = starts[s] + 12;
    const end = (s + 1 < starts.length ? starts[s + 1] : buffer.length) - 1;
    if (end < start) continue;
    const unzip = createZstdDecompress();
    unzip.on("error", () => {});
    const source = stream.Readable.from([buffer.subarray(start, end + 1)]);
    source.on("error", () => {});
    source.pipe(unzip);
    try {
      for await (const chunk of unzip) {
        const text = carry + chunk.toString("utf8");
        const lines = text.split("\n");
        carry = lines.pop() ?? "";
        for (const line of lines) {
          handleLine(line);
          if (eligible >= maxEligible) {
            if (current) finalize();
            source.destroy();
            unzip.destroy();
            break outer;
          }
        }
      }
    } catch {
      // last segment may be truncated (Range end)
    }
  }
  if (eligible < maxEligible) {
    if (carry.length > 0) handleLine(carry);
    finalize();
  }
  log(`  parsed ${parsed} games, ${eligible} eligible`);
  return { games, parsed, eligible };
}

function buildCandidates(games) {
  const candidates = [];
  const seenFen = new Set();
  for (const game of games) {
    const board = new Chess();
    const fensBefore = [];
    const uciPlayed = [];
    try {
      for (let i = 0; i < game.san.length; i += 1) {
        fensBefore.push(board.fen());
        const played = board.move(game.san[i]);
        uciPlayed.push(`${played.from}${played.to}${played.promotion ?? ""}`);
      }
    } catch {
      continue;
    }
    const whiteWins = game.headers.Result === "1-0";
    const gameId = gameIdFromHeaders(game.headers);
    if (!gameId) continue;
    let used = 0;
    for (let i = 16; i < game.san.length - 1 && used < MAX_CANDIDATES_PER_GAME; i += 1) {
      if ((i % 2 === 0) !== whiteWins) continue;
      if (!/[x+#=]/.test(game.san[i])) continue;
      const fen = fensBefore[i];
      if (seenFen.has(fen)) continue;
      seenFen.add(fen);
      used += 1;
      candidates.push({
        index: candidates.length,
        game,
        gameId,
        ply: i,
        fen,
        playedUci: uciPlayed[i],
        playedSan: game.san[i],
      });
      if (candidates.length >= MAX_EVALUATIONS) return candidates;
    }
  }
  return candidates;
}

async function evaluateCandidates(candidates, log) {
  const results = new Array(candidates.length).fill(null);
  let next = 0;
  let done = 0;
  const started = Date.now();
  async function worker() {
    const engine = new Engine({ hashMb: 64 });
    try {
      await engine.start();
      while (next < candidates.length) {
        const index = next;
        next += 1;
        const candidate = candidates[index];
        try {
          const analysis = await engine.analyse(candidate.fen, {
            depth: MASTERS_ENGINE_DEPTH,
            multipv: MASTERS_ENGINE_MULTIPV,
            timeoutMs: 60000,
          });
          results[index] = analysis;
        } catch (error) {
          results[index] = { error: String(error?.message ?? error) };
        }
        done += 1;
        if (done % 100 === 0 || done === candidates.length) {
          const sec = Math.max(1, (Date.now() - started) / 1000);
          log(`  evaluated ${done}/${candidates.length} candidates (${(done / sec).toFixed(1)}/s)`);
        }
      }
    } finally {
      await engine.close();
    }
  }
  await Promise.all(Array.from({ length: Math.min(ENGINE_WORKERS, candidates.length) }, () => worker()));
  return results;
}

export async function mineMasters({ log = () => {}, refresh = false, probe = false } = {}) {
  const { games, parsed, eligible } = await collectEligibleGames(MASTERS_MAX_BYTES, refresh, { probe, log });
  const counters = {
    gamesParsed: parsed,
    eligibleGames: eligible,
    candidates: 0,
    evaluated: 0,
    skippedNotUnique: 0,
    skippedPlayedNotBest: 0,
    skippedWinPct: 0,
    skippedPv: 0,
    skippedBand: 0,
    skippedCap: 0,
    accepted: 0,
  };
  if (probe) return { probe: true, counters };

  const candidates = buildCandidates(games);
  counters.candidates = candidates.length;
  log(`  ${candidates.length} candidate positions to evaluate with ${ENGINE_WORKERS} workers`);
  const results = await evaluateCandidates(candidates, log);

  const cellCounts = new Map();
  const records = [];
  const meta = [];
  const seenIds = new Set();
  const seenPositions = new Set();

  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    const analysis = results[i];
    counters.evaluated += 1;
    if (!analysis || analysis.error) continue;
    const lines = (analysis.lines ?? []).filter((line) => line.pvUci.length > 0);
    if (lines.length < 2) {
      counters.skippedNotUnique += 1;
      continue;
    }
    const best = lines[0];
    const second = lines[1];
    if (best.pvUci[0] !== candidate.playedUci) {
      counters.skippedPlayedNotBest += 1;
      continue;
    }
    const bestWin = winPctFromScore(best.score);
    const secondWin = winPctFromScore(second.score);
    const gapWinPct = round1(bestWin - secondWin);
    const gapCp =
      best.score.type === "cp" && second.score.type === "cp"
        ? best.score.value - second.score.value
        : null;
    const unique =
      gapWinPct >= UNIQUE_MIN_WIN_PCT_GAP || (gapCp !== null && gapCp >= UNIQUE_MIN_CP_GAP);
    if (!unique) {
      counters.skippedNotUnique += 1;
      continue;
    }
    if (bestWin < 55) {
      counters.skippedWinPct += 1;
      continue;
    }
    const pvUci = best.pvUci.slice(0, MASTERS_MAX_PV_PLIES);
    let solutionSan;
    try {
      solutionSan = pvUciToSan(candidate.fen, pvUci);
    } catch {
      counters.skippedPv += 1;
      continue;
    }
    if (solutionSan.length === 0) {
      counters.skippedPv += 1;
      continue;
    }
    const mateForSolver = best.score.type === "mate" && best.score.value > 0;
    const band = estimateBand(pvUci.length, mateForSolver, gapWinPct, gapCp);
    if (!MASTERS_BANDS.includes(band)) {
      counters.skippedBand += 1;
      continue;
    }
    let classification;
    try {
      classification = classifyMined({
        fen: candidate.fen,
        pvUci,
        mateForSolver,
        ply: candidate.ply,
      });
    } catch {
      counters.skippedPv += 1;
      continue;
    }
    if (classification.key === "middlegame-tactics") {
      // The mined set feeds the coach weakness chunks; unclassified tactics are skipped.
      counters.skippedCap += 1;
      continue;
    }
    const cell = `${classification.key}/${band}`;
    const cellCount = cellCounts.get(cell) ?? 0;
    if (cellCount >= MINED_CELL_CAP) {
      counters.skippedCap += 1;
      continue;
    }
    const id = `lx-${candidate.gameId}-p${candidate.ply}`;
    if (seenIds.has(id)) continue;
    const positionKey = `${candidate.fen}|${pvUci.join(" ")}`;
    if (seenPositions.has(positionKey)) continue;
    seenIds.add(id);
    seenPositions.add(positionKey);
    cellCounts.set(cell, cellCount + 1);
    counters.accepted += 1;
    const headers = candidate.game.headers;
    const date = headers.UTCDate
      ? `${headers.UTCDate.replace(/\./g, "-")}${headers.UTCTime ? `T${headers.UTCTime}Z` : ""}`
      : headers.Date
        ? headers.Date.replace(/\./g, "-")
        : null;
    records.push({
      id,
      fen: candidate.fen,
      moves: pvUci,
      rating: BAND_MIDPOINT[band],
      band,
      focus: "middlegame-tactics",
      themes: classification.themes,
      openingTags: [],
      popularity: 0,
      nbPlays: 0,
    });
    meta.push({
      id,
      weakness: classification.key,
      sourceId: `${MASTERS_MONTH}:${candidate.gameId}:${candidate.ply}`,
      month: MASTERS_MONTH,
      gameUrl: headers.Site ?? null,
      date,
      white: headers.White ?? null,
      black: headers.Black ?? null,
      whiteElo: Number(headers.WhiteElo),
      blackElo: Number(headers.BlackElo),
      ply: candidate.ply,
      moveNumber: Math.floor(candidate.ply / 2) + 1,
      san: candidate.playedSan,
      result: headers.Result,
      opening: headers.Opening ?? null,
      eco: headers.ECO ?? null,
      engine: {
        depth: MASTERS_ENGINE_DEPTH,
        multipv: MASTERS_ENGINE_MULTIPV,
        bestWinPct: round1(bestWin),
        secondWinPct: round1(secondWin),
        gapWinPct,
        gapCp,
        secondBestMoveSan: (() => {
          try {
            return pvUciToSan(candidate.fen, [second.pvUci[0]])[0] ?? null;
          } catch {
            return null;
          }
        })(),
      },
    });
  }

  records.sort((a, b) => a.rating - b.rating || a.id.localeCompare(b.id));
  meta.sort((a, b) => a.id.localeCompare(b.id));
  const output = {
    schema: 1,
    source: {
      id: MASTERS_SOURCE_ID,
      name: `Lichess open database standard rated games, ${MASTERS_MONTH} (first ${(MASTERS_MAX_BYTES / 1048576).toFixed(0)} MB of the compressed month file)`,
      url: MASTERS_URL,
      page: MASTERS_PAGE,
      license: MASTERS_LICENSE,
      month: MASTERS_MONTH,
      rangeRequested: `bytes=0-${MASTERS_MAX_BYTES - 1}`,
      downloadedAt: new Date().toISOString(),
    },
    selection: {
      minEloBoth: MIN_ELO,
      minBaseSeconds: MIN_BASE_SECONDS,
      decisiveOnly: true,
      candidateMoves: "winner's move that is a capture, check or promotion, from ply 16 onward",
      engine: "Stockfish 17.1 lite-single (WASM)",
      depth: MASTERS_ENGINE_DEPTH,
      multipv: MASTERS_ENGINE_MULTIPV,
      maxPvPlies: MASTERS_MAX_PV_PLIES,
      uniquenessGate:
        "played move == engine best move; best-vs-second gap >= 5 win% OR >= 80 cp; best win% >= 55; PV legal in chess.js",
      winPctModel:
        "50 + 50*(2/(1+exp(-0.00368208*cp)) - 1); cp clamped +/-1000; mate = 100/0",
      bandEstimate: MASTERS_BAND_RULE,
      classification:
        "from the validated PV/position: mate -> missed_mate; opening-phase pawn move -> opening_pawn_move; pawn capture -> hanging_pawn; piece capture -> hanging_piece; fork -> allowed_fork; pin -> allowed_pin; check -> king_safety; sacrifice/deflection -> missed_capture; otherwise skipped",
      cellCap: MINED_CELL_CAP,
      maxEvaluations: MAX_EVALUATIONS,
      maxCandidatesPerGame: MAX_CANDIDATES_PER_GAME,
    },
    counters,
    cellCounts: Object.fromEntries([...cellCounts.entries()].sort()),
    records,
    meta,
  };
  await mkdir(path.dirname(CACHE_FILE), { recursive: true });
  await writeFile(CACHE_FILE, `${JSON.stringify(output)}\n`, "utf8");
  return output;
}

export async function loadMastersMined({ refresh = false, log = () => {} } = {}) {
  if (!refresh) {
    try {
      const info = await stat(CACHE_FILE);
      if (info.size > 0) {
        log("Using cached mined masters puzzles (.cache/masters-mined.json).");
        return JSON.parse(await readFile(CACHE_FILE, "utf8"));
      }
    } catch {
      // not cached yet
    }
  }
  return mineMasters({ log, refresh });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = new Set(process.argv.slice(2));
  mineMasters({ log: console.log, probe: args.has("--probe"), refresh: args.has("--refresh") })
    .then((result) => {
      if (result.probe) {
        console.log("probe counters:", result.counters);
        return;
      }
      console.log(`Mined ${result.records.length} masters puzzles`, result.cellCounts);
      console.log("counters:", result.counters);
    })
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
