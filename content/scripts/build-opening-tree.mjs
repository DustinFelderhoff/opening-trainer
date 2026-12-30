// Generic opening-tree builder: one script for every opening.
//
//   node scripts/build-opening-tree.mjs --spec openings/caro-kann/spec.json [--offline] [--max-nodes N]
//
// Inputs
//   - Variation names and the required lines: the vendored CC0 lichess-org/chess-openings dataset
//     (data/lichess-openings/*.tsv).
//   - Opponent reply frequencies: the Lichess masters explorer (counts only), cached per opening in
//     openings/<id>/explorer-cache.json so reruns and CI never touch the network.
//   - Your move at each position: Stockfish 17.1 lite (MultiPV). The engine's best move is kept unless
//     a true book move (dataset line or frequent master move) is within toleranceCp of it.
//   - Reasons: short plain facts read from the board (piece, square, capture, check, castling) plus the
//     dataset's variation name. No strategy text is invented.
//
// Output (same compact format the London trainer reads): openings/<id>/tree.json, patterns.json.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Chess } from "chess.js";
import { Engine } from "./lib/engine.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const FORMAT = "london-next-compact/1";
const MAX_TEXT = 110;

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name) => {
  const at = args.indexOf(`--${name}`);
  return at !== -1 ? args[at + 1] : undefined;
};
const specPath = path.resolve(ROOT, option("spec") ?? "");
if (!option("spec")) throw new Error("Usage: build-opening-tree.mjs --spec openings/<id>/spec.json");
const SPEC = JSON.parse(readFileSync(specPath, "utf8"));
const OUT_DIR = path.dirname(specPath);
const OFFLINE = flag("offline");
const MAX_NODES = Number(option("max-nodes") ?? SPEC.maxNodes ?? 400);
const LEARNER = SPEC.side === "white" ? "w" : "b";
// Alternative line moves (`la`) become learnable subtrees when masters play them often enough.
// These are builder defaults, never a cap on what the learner may practise.
const ALT_SHARE_CUTOFF = Number(option("alt-share") ?? SPEC.altShare ?? 0.1);
const ALT_DEPTH_CAP = Number(option("alt-depth") ?? SPEC.altDepth ?? 8);
const OTHER_LINES_FAMILY = "other-lines";

// ---------- helpers ----------

function positionKey(chess) {
  const parts = chess.fen().split(" ");
  let ep = parts[3];
  if (ep && ep !== "-") {
    const has = chess.moves({ verbose: true }).some((move) => move.flags.includes("e"));
    if (!has) ep = "-";
  }
  return `${parts[0]} ${parts[1]} ${parts[2]} ${ep}`;
}

function replay(moves) {
  const chess = new Chess();
  for (const san of moves) chess.move(san);
  return chess;
}

function uciOf(move) {
  return move.from + move.to + (move.promotion ?? "");
}

function nodeIdFor(key) {
  return `x-${createHash("sha1").update(key).digest("hex").slice(0, 8)}`;
}

function cpOf(score) {
  if (score.type === "cp") return score.value;
  return score.value > 0 ? 3000 - score.value : -3000 - score.value;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------- dataset ----------

function parsePgn(pgn) {
  return pgn.split(/\s+/).filter((token) => token && !/^\d+\.(\.\.)?$/.test(token));
}

function loadDataset() {
  const rows = [];
  for (const letter of ["a", "b", "c", "d", "e"]) {
    const text = readFileSync(path.join(ROOT, "data/lichess-openings", `${letter}.tsv`), "utf8");
    for (const line of text.split(/\r?\n/).slice(1)) {
      if (!line.trim()) continue;
      const [eco, name, pgn] = line.split("\t");
      rows.push({ eco, name, moves: parsePgn(pgn) });
    }
  }
  return rows;
}

const dataset = loadDataset();
const start = SPEC.startMoves;
// An opening that can start many ways (the London) also names the variations it takes by name.
const nameMatch = SPEC.nameMatch ? new RegExp(SPEC.nameMatch) : null;
const lines = dataset.filter(
  (row) =>
    row.moves.length >= start.length &&
    start.every((san, index) => row.moves[index] === san) &&
    (!nameMatch || nameMatch.test(row.name)),
);
if (lines.length === 0) throw new Error(`No dataset lines start with ${start.join(" ")}`);

const nameByPos = new Map(); // position -> deepest (longest) dataset name there
const nextByPos = new Map(); // position -> Map(san -> lines through it)
for (const row of dataset) {
  try {
    const chess = new Chess();
    for (const san of row.moves) chess.move(san);
    const key = positionKey(chess);
    const old = nameByPos.get(key);
    if (!old || row.name.length > old.length) nameByPos.set(key, row.name);
  } catch {
    // A dataset row that does not replay is ignored for naming.
  }
}
// Very deep dataset lines are cut at maxLinePlies so big families stay a sensible size.
const LINE_CAP = SPEC.maxLinePlies ?? 99;
for (const row of lines) {
  const chess = new Chess();
  for (const san of row.moves.slice(0, LINE_CAP)) {
    const key = positionKey(chess);
    const bucket = nextByPos.get(key) ?? new Map();
    bucket.set(san, (bucket.get(san) ?? 0) + 1);
    nextByPos.set(key, bucket);
    chess.move(san);
  }
}

// ---------- explorer (masters, cached) ----------

const explorerPath = path.join(OUT_DIR, "explorer-cache.json");
const explorerCache = existsSync(explorerPath) ? JSON.parse(readFileSync(explorerPath, "utf8")) : {};
// Same-board fallback for alternative-move shares (exact FEN first).
const explorerByBoard = new Map();
for (const [fen, entry] of Object.entries(explorerCache)) {
  const board = fen.split(" ").slice(0, 4).join(" ");
  if (!explorerByBoard.has(board)) explorerByBoard.set(board, entry);
}
let explorerDirty = false;
let lastRequest = 0;
let networkFailures = 0;

async function explorer(fen) {
  if (explorerCache[fen]) return explorerCache[fen];
  if (OFFLINE || networkFailures >= 3) return null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const wait = 1200 - (Date.now() - lastRequest);
    if (wait > 0) await sleep(wait);
    lastRequest = Date.now();
    try {
      const response = await fetch(
        `https://explorer.lichess.ovh/masters?fen=${encodeURIComponent(fen)}&moves=12&topGames=0`,
      );
      if (response.status === 429) {
        await sleep(60000);
        continue;
      }
      if (!response.ok) {
        networkFailures += 1;
        console.warn(`explorer ${response.status} for ${fen}`);
        return null;
      }
      const json = await response.json();
      const entry = {
        total: json.white + json.draws + json.black,
        moves: (json.moves ?? []).map((move) => ({
          san: move.san,
          n: move.white + move.draws + move.black,
        })),
      };
      explorerCache[fen] = entry;
      const board = fen.split(" ").slice(0, 4).join(" ");
      if (!explorerByBoard.has(board)) explorerByBoard.set(board, entry);
      explorerDirty = true;
      if (explorerDirty && Object.keys(explorerCache).length % 20 === 0) saveExplorer();
      return entry;
    } catch (error) {
      networkFailures += 1;
      console.warn(`explorer error: ${error?.message ?? error}`);
      return null;
    }
  }
  return null;
}

function saveExplorer() {
  if (!explorerDirty) return;
  writeFileSync(explorerPath, JSON.stringify(explorerCache));
  explorerDirty = false;
}

// ---------- engine (cached) ----------

const cachePath = path.join(ROOT, ".cache", `opening-eval-${SPEC.id}.json`);
const evalCache = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, "utf8")) : {};
let evalDirty = 0;
const engine = new Engine({ hashMb: 64 });

async function analyse(fen, depth) {
  const key = `${fen}|${depth}|${SPEC.multiPv}`;
  if (evalCache[key]) return evalCache[key];
  await engine.start();
  const result = await engine.analyse(fen, { depth, multipv: SPEC.multiPv, timeoutMs: 120000 });
  const lines = result.lines.map((line) => ({ u: line.pvUci[0], cp: cpOf(line.score) }));
  evalCache[key] = lines;
  evalDirty += 1;
  if (evalDirty % 10 === 0) saveEval();
  return lines;
}

function saveEval() {
  mkdirSync(path.dirname(cachePath), { recursive: true });
  writeFileSync(cachePath, JSON.stringify(evalCache));
}

// ---------- text from board facts ----------

const PIECE = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

function classify(move) {
  if (move.flags.includes("k") || move.flags.includes("q")) return "pat-castle";
  if (move.captured) return "pat-capture";
  if (move.san.includes("+") || move.san.includes("#")) return "pat-check";
  if (move.piece === "p") return "pat-pawn";
  const backRank = move.color === "w" ? "1" : "8";
  if ((move.piece === "n" || move.piece === "b") && move.from[1] === backRank) return "pat-develop";
  return "pat-reposition";
}

function shortenName(name, room) {
  let current = name;
  while (current.length > room) {
    const cut = current.lastIndexOf(", ");
    if (cut === -1) {
      const colon = current.lastIndexOf(": ");
      if (colon === -1) return null;
      current = current.slice(0, colon);
    } else {
      current = current.slice(0, cut);
    }
  }
  return current;
}

function reasonFor(move, name) {
  let action;
  if (move.flags.includes("k")) action = "Castle short";
  else if (move.flags.includes("q")) action = "Castle long";
  else if (move.captured) action = `Capture the ${PIECE[move.captured]} on ${move.to} with the ${PIECE[move.piece]}`;
  else action = `Move the ${PIECE[move.piece]} to ${move.to}`;
  if (!move.flags.includes("k") && !move.flags.includes("q") && (move.san.includes("+") || move.san.includes("#"))) {
    action += " and give check";
  }
  let fact = "";
  const backRank = move.color === "w" ? "1" : "8";
  if (move.flags.includes("k") || move.flags.includes("q")) fact = "the king is safer and the rooks can connect";
  else if (!move.captured && (move.piece === "n" || move.piece === "b") && move.from[1] === backRank) {
    fact = `it brings the ${PIECE[move.piece]} into play`;
  } else if (!move.captured && move.piece === "p" && ["d4", "e4", "d5", "e5"].includes(move.to)) {
    fact = "the pawn takes a central square";
  }
  let text = fact ? `${action}: ${fact}.` : `${action}.`;
  if (name) {
    const room = MAX_TEXT - text.length - 2;
    const shown = room > 8 ? shortenName(name, room) : null;
    if (shown) text += ` ${shown}.`;
  }
  return text;
}

const PATTERNS = {
  "pat-castle": {
    name: "Castle the king",
    trigger: "The king is still in the middle and the way to castle is clear.",
    cue: "Castle when you can.",
    response: "Castle: the king moves to safety and a rook joins the game.",
    strategy: "Castling moves the king to the side and brings a rook toward the centre.",
    idea: "it moves the king to safety",
  },
  "pat-capture": {
    name: "Take a piece",
    trigger: "You can capture something this move.",
    cue: "Look at the captures first.",
    response: "Capture the piece or pawn the opening calls for.",
    strategy: "Many opening moves are captures that open the position or recover a pawn.",
    idea: "it takes material or opens the position",
  },
  "pat-check": {
    name: "Give check",
    trigger: "A move gives check and also helps your position.",
    cue: "Check the opponent's king.",
    response: "Give the check that the opening calls for.",
    strategy: "A check forces a reply and can win time.",
    idea: "it gives check",
  },
  "pat-pawn": {
    name: "Pawn move",
    trigger: "A pawn move claims space or opens a line.",
    cue: "Play the pawn move.",
    response: "Move the pawn the opening calls for.",
    strategy: "Pawn moves decide where space is and which pieces can move.",
    idea: "it claims space",
  },
  "pat-develop": {
    name: "Bring a piece out",
    trigger: "A knight or bishop is still on its starting square.",
    cue: "Bring a knight or bishop into play.",
    response: "Move a knight or bishop off its starting square.",
    strategy: "Pieces on their starting squares do little. Bring them out toward the centre.",
    idea: "it brings a piece into play",
  },
  "pat-reposition": {
    name: "Improve a piece",
    trigger: "No capture or check is needed; a piece can move to a better square.",
    cue: "Improve your pieces.",
    response: "Move a piece to the square the opening calls for.",
    strategy: "Quiet moves put pieces on squares where they work together.",
    idea: "it improves a piece",
  },
};

// ---------- build ----------

const rootChess = replay(SPEC.rootMoves);

// The opening's defining moves (startMoves) are forced for the learner wherever the opponent
// follows the line; everywhere else the engine and the book decide.
const forced = new Map(); // position -> learner SAN
{
  const walk = new Chess();
  for (const san of SPEC.startMoves) {
    if (walk.turn() === LEARNER) forced.set(positionKey(walk), san);
    walk.move(san);
  }
}
const nodes = new Map(); // id -> record
const idByKey = new Map();
const queue = [];

function enqueue(moves) {
  const chess = replay(moves);
  const key = positionKey(chess);
  const existing = idByKey.get(key);
  if (existing) return existing;
  const id = moves.length === SPEC.rootMoves.length ? "root" : nodeIdFor(key);
  idByKey.set(key, id);
  queue.push({ id, moves, key });
  return id;
}

function bookRank(map) {
  return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

async function processNode(item) {
  const chess = replay(item.moves);
  const fen = chess.fen();
  const depth = item.moves.length <= SPEC.earlyPlies ? SPEC.depthEarly : SPEC.depthLate;
  const rows = await analyse(fen, depth);
  const options = [];
  for (const row of rows) {
    try {
      const board = new Chess(fen);
      const move = board.move({ from: row.u.slice(0, 2), to: row.u.slice(2, 4), promotion: row.u[4] });
      options.push({ san: move.san, cp: row.cp });
    } catch {
      // ignore an unreadable engine line
    }
  }
  if (options.length === 0) throw new Error(`no engine moves for ${fen}`);
  const best = options[0];

  // Book candidates: dataset lines and frequent master moves at this position.
  const book = new Map();
  for (const [san, count] of nextByPos.get(item.key) ?? []) book.set(san, { lines: count, games: 0 });
  const stats = item.moves.length <= SPEC.extPlies ? await explorer(fen) : null;
  if (stats && stats.total > 0) {
    for (const move of stats.moves) {
      if (move.n / stats.total >= SPEC.minShare) {
        const entry = book.get(move.san) ?? { lines: 0, games: 0 };
        entry.games = move.n;
        book.set(move.san, entry);
      }
    }
  }

  let chosen;
  let chosenCp;
  // Lichess lines come first: the move most lines make here (then the masters' count). Stockfish
  // only decides where no line has a move at this position.
  const lineMoves = [...(nextByPos.get(item.key) ?? [])]
    .filter(([san]) => {
      try {
        new Chess(fen).move(san);
        return true;
      } catch {
        return false;
      }
    })
    .sort(
      (a, b) =>
        b[1] - a[1] || (book.get(b[0])?.games ?? 0) - (book.get(a[0])?.games ?? 0) || a[0].localeCompare(b[0]),
    );
  const fromLine = forced.has(item.key) || lineMoves.length > 0;
  if (forced.has(item.key) || lineMoves.length > 0) {
    chosen = forced.has(item.key) ? forced.get(item.key) : lineMoves[0][0];
    const found = options.find((option) => option.san === chosen);
    chosenCp = found?.cp;
    if (chosenCp === undefined) {
      const after = new Chess(fen);
      after.move(chosen);
      const reply = await analyse(after.fen(), Math.max(8, depth - 2));
      chosenCp = reply.length ? -reply[0].cp : best.cp - 60;
    }
  } else {
    // Only positions the Lichess lines reach become nodes; past them the app's drill lets the
    // engine play live ("Play on"), so nothing is precomputed here.
    throw new Error(`no line move at ${fen}`);
  }

  const move = new Chess(fen).move(chosen);
  const after = new Chess(fen);
  after.move(chosen);
  const afterKey = positionKey(after);
  // Only a named variation is worth showing; the bare family name adds nothing.
  const specific = (value) => (value && value.includes(": ") ? value : null);
  const name = specific(nameByPos.get(afterKey)) ?? specific(nameByPos.get(item.key));

  const alternatives = options
    .filter((option) => option.san !== chosen)
    .slice(0, 3)
    .map((option) => [option.san, option.cp, Math.max(0, best.cp - option.cp)]);

  // Opponent replies: dataset lines plus frequent master moves, most common first.
  const replies = new Map(); // san -> weight
  for (const [san, count] of nextByPos.get(afterKey) ?? []) replies.set(san, { lines: count, games: 0 });
  // Masters counts only order the replies (most played first); they never add a move.
  let opponentStats = null;
  if (item.moves.length + 1 <= SPEC.extPlies) {
    opponentStats = await explorer(after.fen());
    if (opponentStats) {
      for (const entry of opponentStats.moves) {
        const known = replies.get(entry.san);
        if (known) known.games = entry.n;
      }
    }
  }
  const ordered = [...replies.entries()].sort(
    (a, b) => b[1].games - a[1].games || b[1].lines - a[1].lines || a[0].localeCompare(b[0]),
  );
  const out = [];
  for (const [san] of ordered) {
    // Inside the opening's defining moves the opponent's reply is fixed (Italian: 1...e5 2...Nc6).
    const replyIndex = item.moves.length + 1;
    if (replyIndex < SPEC.startMoves.length && san !== SPEC.startMoves[replyIndex]) continue;
    let next;
    try {
      next = new Chess(after.fen());
      next.move(san);
    } catch {
      continue; // an illegal dataset or explorer move
    }
    if (next.moves().length === 0) continue;
    // Keep the reply only if the lines carry on with a move of yours after it.
    const childKey = positionKey(next);
    const carryOn = [...(nextByPos.get(childKey) ?? [])].some(([move]) => {
      try {
        new Chess(next.fen()).move(move);
        return true;
      } catch {
        return false;
      }
    });
    if (!carryOn && !forced.has(childKey)) continue;
    out.push([san, enqueue([...item.moves, chosen, san])]);
  }

  nodes.set(item.id, {
    p: item.parent ?? null,
    m: item.moves,
    c: chosen,
    pt: classify(move),
    w: reasonFor(move, name),
    e: { d: depth, bm: best.san, bc: best.cp, pc: chosenCp, lc: Math.max(0, best.cp - chosenCp), lb: null, ...(fromLine ? { ln: 1 } : {}) },
    al: alternatives,
    // Other moves the Lichess lines make for you here: accepted as correct, but the lines continue
    // another way, so the position ends there and the live engine plays on.
    ...(lineMoves.length > 1 ? { la: lineMoves.map(([san]) => san).filter((san) => san !== chosen) } : {}),
    r: out,
    _opp: opponentStats ? opponentStats.total : 0,
    _replyGames: Object.fromEntries(ordered.map(([san, w]) => [san, w.games])),
  });
}

// ---------- other lines (alternative Lichess line moves) ----------
// Every alternative move (`la`) that masters play at or above ALT_SHARE_CUTOFF gets its own
// subtree built from the same Lichess lines, up to ALT_DEPTH_CAP plies from the branch node.
// The explorer cache only supplies the game share; it never adds a move.

function statsShare(entry, san) {
  if (!entry || !(entry.total > 0)) return null;
  const move = entry.moves.find((item) => item.san === san);
  if (!move) return 0;
  return move.n / entry.total;
}

function lineInfoFor(moves) {
  const chess = replay(moves);
  const key = positionKey(chess);
  const fen = chess.fen();
  const orderingStats = moves.length <= SPEC.extPlies ? explorerCache[fen] ?? null : null;
  const book = new Map();
  for (const [san, count] of nextByPos.get(key) ?? []) book.set(san, { lines: count, games: 0 });
  if (orderingStats && orderingStats.total > 0) {
    for (const move of orderingStats.moves) {
      if (move.n / orderingStats.total >= SPEC.minShare) {
        const entry = book.get(move.san) ?? { lines: 0, games: 0 };
        entry.games = move.n;
        book.set(move.san, entry);
      }
    }
  }
  const lineMoves = [...(nextByPos.get(key) ?? [])]
    .filter(([san]) => {
      try {
        new Chess(fen).move(san);
        return true;
      } catch {
        return false;
      }
    })
    .sort(
      (a, b) =>
        b[1] - a[1] || (book.get(b[0])?.games ?? 0) - (book.get(a[0])?.games ?? 0) || a[0].localeCompare(b[0]),
    );
  const chosen = forced.has(key) ? forced.get(key) : lineMoves[0]?.[0];
  if (!chosen) throw new Error(`no line move at ${fen} (${SPEC.id})`);
  const la = lineMoves.map(([san]) => san).filter((san) => san !== chosen);
  const shareEntry = explorerCache[fen] ?? explorerByBoard.get(key) ?? null;
  const shareMap = new Map();
  for (const san of la) shareMap.set(san, statsShare(shareEntry, san));
  return { key, fen, chosen, la, lineMoves, shareMap };
}

function repliesAfter(movesBefore, moveSan) {
  const before = replay(movesBefore);
  const after = new Chess(before.fen());
  after.move(moveSan);
  const afterKey = positionKey(after);
  const replies = new Map();
  for (const [san, count] of nextByPos.get(afterKey) ?? []) replies.set(san, { lines: count, games: 0 });
  const opponentStats = movesBefore.length + 1 <= SPEC.extPlies ? explorerCache[after.fen()] ?? null : null;
  if (opponentStats) {
    for (const entry of opponentStats.moves) {
      const known = replies.get(entry.san);
      if (known) known.games = entry.n;
    }
  }
  const ordered = [...replies.entries()].sort(
    (a, b) => b[1].games - a[1].games || b[1].lines - a[1].lines || a[0].localeCompare(b[0]),
  );
  const replyIndex = movesBefore.length + 1;
  const out = [];
  for (const [san, weight] of ordered) {
    if (replyIndex < SPEC.startMoves.length && san !== SPEC.startMoves[replyIndex]) continue;
    let next;
    try {
      next = new Chess(after.fen());
      next.move(san);
    } catch {
      continue;
    }
    if (next.moves().length === 0) continue;
    const childKey = positionKey(next);
    const carryOn = [...(nextByPos.get(childKey) ?? [])].some(([mv]) => {
      try {
        new Chess(next.fen()).move(mv);
        return true;
      } catch {
        return false;
      }
    });
    if (!carryOn && !forced.has(childKey)) continue;
    out.push({ san, childKey, childMoves: [...movesBefore, moveSan, san], games: weight.games, lines: weight.lines });
  }
  return out;
}

function buildExtraNode(extra) {
  const { moves, info } = extra;
  const chosen = info.chosen;
  const fen = replay(moves).fen();
  const move = new Chess(fen).move(chosen);
  const after = new Chess(fen);
  after.move(chosen);
  const afterKey = positionKey(after);
  const name = specificName(nameByPos.get(afterKey)) ?? specificName(nameByPos.get(info.key));
  const depth = moves.length <= SPEC.earlyPlies ? SPEC.depthEarly : SPEC.depthLate;
  let e;
  let al = [];
  const evalKey = `${fen}|${depth}|${SPEC.multiPv}`;
  if (evalCache[evalKey]) {
    const options = [];
    for (const row of evalCache[evalKey]) {
      try {
        const board = new Chess(fen);
        const mv = board.move({ from: row.u.slice(0, 2), to: row.u.slice(2, 4), promotion: row.u[4] });
        options.push({ san: mv.san, cp: row.cp });
      } catch {
        // ignore an unreadable cached engine line
      }
    }
    if (options.length > 0) {
      const best = options[0];
      const found = options.find((option) => option.san === chosen);
      let chosenCp = found?.cp;
      if (chosenCp === undefined) {
        const replyDepth = Math.max(8, depth - 2);
        const reply = evalCache[`${after.fen()}|${replyDepth}|${SPEC.multiPv}`];
        chosenCp = reply && reply.length ? -reply[0].cp : best.cp - 60;
      }
      e = {
        d: depth,
        bm: best.san,
        bc: best.cp,
        pc: chosenCp,
        lc: Math.max(0, best.cp - chosenCp),
        lb: null,
        ln: 1,
      };
      al = options
        .filter((option) => option.san !== chosen)
        .slice(0, 3)
        .map((option) => [option.san, option.cp, Math.max(0, best.cp - option.cp)]);
    }
  }
  if (!e) {
    // No cached entry: keep a deterministic line-only card (no engine run).
    e = { d: depth, bm: chosen, bc: 30, pc: 30, lc: 0, lb: null, ln: 1 };
    al = [];
  }
  return {
    p: extra.parentId,
    m: moves,
    c: chosen,
    pt: classify(move),
    w: reasonFor(move, name),
    e,
    al,
    ...(info.lineMoves.length > 1 ? { la: info.la } : {}),
    r: extra.mainChildren.map((child) => [child.san, child.childId]),
    alt: 1,
  };
}

function specificName(value) {
  return value && value.includes(": ") ? value : null;
}

function expandOtherLines() {
  const refs = new Map(); // position key -> baseline or extra node
  for (const [id, node] of nodes) {
    const info = lineInfoFor(node.m);
    refs.set(info.key, { kind: "baseline", id, key: info.key, moves: node.m, info });
  }
  const extras = new Map(); // position key -> extra node state
  const altLinks = new Map(); // source node id -> [{ altSan, replies: [{ san, childId }] }]
  const altQueue = [];
  const mainQueue = [];
  const altQueued = new Set();

  const queueAlt = (key) => {
    if (altQueued.has(key)) return;
    altQueued.add(key);
    altQueue.push(key);
  };

  const ensureExtra = (childKey, childMoves, parentId, allowance, info) => {
    const ref = refs.get(childKey);
    if (ref) {
      if (ref.kind === "extra" && allowance > ref.extra.allowance) {
        ref.extra.allowance = allowance;
        if (allowance > ref.extra.expandedAllowance) mainQueue.push(childKey);
      }
      return ref;
    }
    const id = nodeIdFor(childKey);
    const extra = {
      id,
      key: childKey,
      moves: childMoves,
      info: info ?? lineInfoFor(childMoves),
      parentId,
      allowance,
      expandedAllowance: -Infinity,
      mainChildren: [],
    };
    const extraRef = { kind: "extra", id, key: childKey, moves: childMoves, info: extra.info, extra };
    extras.set(childKey, extra);
    refs.set(childKey, extraRef);
    mainQueue.push(childKey);
    queueAlt(childKey);
    return extraRef;
  };

  const addAltLink = (sourceId, altSan, replies) => {
    if (replies.length === 0) return;
    const list = altLinks.get(sourceId) ?? [];
    list.push({ altSan, replies });
    altLinks.set(sourceId, list);
  };

  const processAlt = (key) => {
    const ref = refs.get(key);
    if (!ref) return;
    const info = ref.info;
    if (!info || info.la.length === 0) return;
    const movePly = ref.moves.length;
    const branchAllowance = movePly + ALT_DEPTH_CAP;
    const childPly = movePly + 2;
    if (childPly > branchAllowance) return;
    for (const altSan of info.la) {
      const share = info.shareMap.get(altSan);
      if (share === null || share === undefined) continue;
      if (share < ALT_SHARE_CUTOFF) continue;
      const replies = repliesAfter(ref.moves, altSan);
      const included = [];
      for (const reply of replies) {
        if (childPly > branchAllowance) continue;
        const res = ensureExtra(reply.childKey, reply.childMoves, ref.id, branchAllowance, null);
        included.push({ san: reply.san, childId: res.id });
      }
      addAltLink(ref.id, altSan, included);
    }
  };

  const processMain = (key) => {
    const ref = refs.get(key);
    if (!ref || ref.kind !== "extra") return;
    const extra = ref.extra;
    if (!(extra.allowance > extra.expandedAllowance)) return;
    extra.expandedAllowance = extra.allowance;
    const childPly = extra.moves.length + 2;
    if (childPly > extra.allowance) return;
    const replies = repliesAfter(extra.moves, extra.info.chosen);
    for (const reply of replies) {
      const res = ensureExtra(reply.childKey, reply.childMoves, extra.id, extra.allowance, null);
      if (!extra.mainChildren.some((child) => child.san === reply.san && child.childId === res.id)) {
        extra.mainChildren.push({ san: reply.san, childId: res.id });
      }
    }
  };

  for (const ref of refs.values()) {
    if (ref.kind === "baseline") queueAlt(ref.key);
  }
  while (altQueue.length > 0 || mainQueue.length > 0) {
    while (altQueue.length > 0) processAlt(altQueue.shift());
    while (mainQueue.length > 0) processMain(mainQueue.shift());
  }

  for (const extra of extras.values()) {
    nodes.set(extra.id, buildExtraNode(extra));
  }
  for (const [sourceId, links] of altLinks) {
    const node = nodes.get(sourceId);
    if (!node) continue;
    node.ra = links.map((link) => [link.altSan, link.replies.map((reply) => [reply.san, reply.childId])]);
  }
  return extras;
}

async function main() {
  enqueue(SPEC.rootMoves);
  let done = 0;
  while (queue.length > 0) {
    const item = queue.shift();
    // Parent is the first node that reached this child; fill it from the discovery order.
    await processNode(item);
    done += 1;
    if (done % 10 === 0) console.log(`nodes ${done}, queued ${queue.length}`);
  }
  if (engine.proc) await engine.close();
  saveEval();
  saveExplorer();

  // Parents: the first node whose replies lead here.
  for (const [id, node] of nodes) {
    for (const [, child] of node.r) {
      const target = nodes.get(child);
      if (target && target.p === null && child !== "root") target.p = id;
    }
  }
  nodes.get("root").p = null;

  const extras = expandOtherLines();

  // Families: one per opponent reply at the first position where the opponent can choose
  // (the "hub"), most played first. Before the hub the opening's defining moves are fixed.
  let hub = nodes.get("root");
  while (hub.r.length === 1 && nodes.get(hub.r[0][1])) hub = nodes.get(hub.r[0][1]);
  const rootGames = hub._replyGames;
  const rootTotal = hub._opp || 0;
  const hubBoard = replay([...hub.m, hub.c]);
  const dotted =
    SPEC.side === "white" ? `${hubBoard.moveNumber()}...` : `${hubBoard.moveNumber()}.`;
  const families = hub.r.map(([san, child], index) => {
    const board = replay([...hub.m, hub.c, san]);
    const named = nameByPos.get(positionKey(board));
    const name = named && named.includes(": ") ? named : null;
    const games = rootGames[san] ?? 0;
    const pct = rootTotal > 0 ? Math.round((games / rootTotal) * 100) : 0;
    const note = name
      ? name.slice(0, MAX_TEXT)
      : pct > 0
        ? `Played in ${pct}% of master games here.`
        : "A side line.";
    return {
      id: san.toLowerCase().replace(/[^a-z0-9]/g, ""),
      firstMove: san,
      label: `${dotted}${san}`,
      note,
      rootNode: child,
      teachingOrder: index + 1,
      ownCount: 0,
      _games: games,
    };
  });

  if (extras.size > 0) {
    // Alternate line subtrees are taught only after every main-line family.
    families.push({
      id: OTHER_LINES_FAMILY,
      firstMove: "Other lines",
      label: "Other lines",
      note: "More moves the Lichess lines play, with their replies.",
      rootNode: extras.values().next().value.id,
      teachingOrder: families.length + 1,
      ownCount: 0,
      _games: 0,
    });
  }

  // Coverage of the dataset lines by the tree.
  const coverage = [];
  for (const row of lines) {
    // Walk the line: at each learner turn the tree must hold the same move; after each opponent
    // move the new position must be a node (the opponent reply was added to the tree).
    const board = new Chess();
    let nodeId = null;
    let matched = 0;
    let status = "exact";
    const lineMoves = row.moves.slice(0, LINE_CAP);
    for (let index = 0; index < lineMoves.length; index += 1) {
      const san = lineMoves[index];
      const learnerTurn = board.turn() === LEARNER;
      if (index >= SPEC.rootMoves.length && status === "exact") {
        if (learnerTurn) {
          const node = nodes.get(idByKey.get(positionKey(board)));
          if (!node) status = "outside";
          else if (node.c !== san) status = "diverges";
          else {
            matched += 1;
            nodeId = idByKey.get(positionKey(board));
          }
        }
      } else if (index < SPEC.rootMoves.length) {
        matched += 1;
      }
      board.move(san);
      if (index >= SPEC.rootMoves.length && status === "exact" && !learnerTurn) {
        const id = idByKey.get(positionKey(board));
        if (id) {
          matched += 1;
          nodeId = id;
        } else if (index === lineMoves.length - 1) {
          // The line ends on the opponent's move: the tree stops after your last move.
          matched += 1;
        } else {
          status = "outside";
        }
      } else if (index >= SPEC.rootMoves.length && status === "exact" && learnerTurn) {
        matched += 0;
      }
    }
    coverage.push({
      id: row.name,
      source: "lichess-chess-openings",
      section: row.eco,
      moves: lineMoves,
      status,
      matchedPlies: matched,
      totalPlies: lineMoves.length,
      reachedNode: nodeId,
    });
  }

  const stats = {
    nodes: nodes.size,
    families: families.length,
    leaves: [...nodes.values()].filter((node) => node.r.length === 0).length,
    maxPlies: Math.max(...[...nodes.values()].map((node) => node.m.length + 1)),
    datasetLines: lines.length,
    linesExact: coverage.filter((entry) => entry.status === "exact").length,
    linesDiverge: coverage.filter((entry) => entry.status === "diverges").length,
    linesOutside: coverage.filter((entry) => entry.status === "outside").length,
  };

  const used = new Set([...nodes.values()].map((node) => node.pt));
  const patterns = [...used].sort().map((id) => ({ id, ...PATTERNS[id] }));
  const generatedAt = new Date().toISOString();
  const source =
    "Opening names and lines: lichess-org/chess-openings (CC0). Reply counts: Lichess masters explorer (counts only). Moves: Stockfish 17.1 lite-single. Text: generated from board facts.";
  const compactNodes = {};
  for (const [id, node] of nodes) {
    const { _opp, _replyGames, ...rest } = node;
    compactNodes[id] = rest;
  }
  const tree = {
    format: FORMAT,
    schema: 2,
    contentId: `${SPEC.id}-tree`,
    title: SPEC.title,
    source,
    licence: "CC0-1.0 (generated; names and lines from the CC0 Lichess dataset)",
    generator: "app/content/scripts/build-opening-tree.mjs",
    generatedAt,
    side: SPEC.side,
    engine: {
      engine: "stockfish-17.1-lite-single",
      depthEarly: SPEC.depthEarly,
      depthLate: SPEC.depthLate,
      multiPv: SPEC.multiPv,
      toleranceCp: SPEC.toleranceCp,
      hardCapCp: 35,
    },
    counts: stats,
    teachingOrder: {
      rule: "Most played first reply (masters), then dataset order.",
      families: families.map((family, index) => ({
        id: family.id,
        firstMove: family.firstMove,
        ownCount: 0,
        genericWeight: rootTotal > 0 ? Math.round((family._games / rootTotal) * 100) : 0,
        authoredIndex: index,
        order: index + 1,
      })),
    },
    patternsFile: "patterns.json",
    root: "root",
    families: families.map(({ _games, ...family }) => family),
    nodes: compactNodes,
    legacyLines: [],
    coverage,
    sideLessons: [],
    sideFamilies: [],
  };
  const patternsOut = {
    format: FORMAT,
    schema: 2,
    contentId: `${SPEC.id}-patterns`,
    title: `${SPEC.title} patterns`,
    source: "Generated generic move-type cards; no strategy beyond the move itself.",
    licence: "CC0-1.0",
    generator: "app/content/scripts/build-opening-tree.mjs",
    generatedAt,
    treeFile: "tree.json",
    patterns,
  };
  writeFileSync(path.join(OUT_DIR, "tree.json"), JSON.stringify(tree));
  writeFileSync(path.join(OUT_DIR, "patterns.json"), JSON.stringify(patternsOut));
  console.log(JSON.stringify(stats));
}

main().catch(async (error) => {
  console.error(error);
  try {
    saveEval();
    saveExplorer();
    if (engine.proc) await engine.close();
  } catch {
    // ignore
  }
  process.exit(1);
});
