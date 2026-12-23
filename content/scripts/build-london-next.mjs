// Builds app/content/london/next/{tree.json,patterns.json} ONLY.
// Does not touch the current app/content/london/tree.json or patterns.json.
//
// Model (2026-12-23 "next"):
//  - White's candidate moves are restricted to the London-system move set
//    (isLondonMove). At every White node: if required variations (365chess +
//    lichess) demand a White move here, choose the required move with most lines
//    (tie: London priority); otherwise choose the best-scoring London move from
//    Stockfish MultiPV (fallback: a legal priority London move, single eval).
//  - Tolerance: <15 cp vs engine best => normal; 16-35 cp => `London choice
//    (engine prefers X, +N cp)`; >35 cp => `[CONFIRM] London exception` (still
//    the taught London move so the required variation stays reachable).
//  - Depth: 18 for path length <= 10, else 14. MultiPV 8 + single fallbacks.
//  - Every required variation (365chess page lines + 22 lichess London lines)
//    is traced and reported exact / transposition / missing.
//  - Branches continue to the middlegame stop rule: leaf after White's move 11
//    (plies >= 21) once no required continuation remains, hard cap 27 plies for
//    extension (required variation lines may run longer); every leaf links a
//    middlegame plan card.
//  - Node ids: reused from the current app/content/london/tree.json when the
//    position key matches; new ids are x-<8 hex>.
//
// Usage (from app/content): node scripts/build-london-next.mjs [--refresh] [--dry]

import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Chess } from "chess.js";
import { Engine, ENGINE_LABEL } from "./lib/engine.mjs";
import { GATE_CLAMP_CP } from "./lib/checkpoint-gate.mjs";
import { readRepertoire } from "./lib/opening-repertoire.mjs";
import { FAMILIES, FIRST_MOVE_GENERIC_WEIGHT, SOURCE } from "./lib/london-tree.mjs";
import { V365_LINES, SOURCE_365_URL, SOURCE_365_FETCHED } from "./lib/london-365.mjs";
import { NEXT_PATTERNS, NEXT_PATTERNS_SOURCE, classifyNextPattern } from "./lib/london-next-patterns.mjs";
import { MIDDLEGAME_PLANS, MIDDLEGAME_SOURCE, assignMiddlegamePlan } from "./lib/london-middlegame.mjs";
import { encodeCompact } from "./lib/london-compact.mjs";
import { gzipSync, brotliCompressSync } from "node:zlib";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_ROOT = path.resolve(HERE, "..");
const REPO_ROOT = path.resolve(CONTENT_ROOT, "../..");
const OUT_DIR = path.join(CONTENT_ROOT, "london", "next");
const COMPACT_DIR = path.join(OUT_DIR, "compact");
const TREE_OUT = path.join(OUT_DIR, "tree.json");
const PATTERNS_OUT = path.join(OUT_DIR, "patterns.json");
const COMPACT_TREE_OUT = path.join(COMPACT_DIR, "tree.json");
const COMPACT_PATTERNS_OUT = path.join(COMPACT_DIR, "patterns.json");
const CURRENT_TREE = path.join(CONTENT_ROOT, "london", "tree.json");
const REPERTOIRE_FILE = path.join(REPO_ROOT, "app/src/data/repertoire.json");
const GAMES_CONFIG_FILE = path.join(REPO_ROOT, "data/games/config.json");
const CACHE_FILE = path.join(CONTENT_ROOT, ".cache", "london-next-v1.json");

/** Resolve the personal games file outside app/: env LONDON_GAMES_DIR or data/games/config.json. Never logged. */
async function resolveGamesFile() {
  const dir = process.env.LONDON_GAMES_DIR;
  if (dir) return path.resolve(REPO_ROOT, dir, "games.json");
  try {
    const cfg = JSON.parse(await readFile(GAMES_CONFIG_FILE, "utf8"));
    if (cfg && typeof cfg.username === "string" && cfg.username) {
      return path.join(REPO_ROOT, "data", "games", cfg.username, "games.json");
    }
  } catch {
    /* no config */
  }
  return null;
}

const D_EARLY = 18;
const D_LATE = 14;
const EARLY_MAX_PATH = 10;
const MPV = 8;
const TOLERANCE = 15;
const HARD_CAP = 35;
const STOP_MIN_PLIES = 21;
const STOP_EXT_MAX_PLIES = 27;
const CACHE_VERSION = `${ENGINE_LABEL}|mpv${MPV}|next-v1`;

const PIECE_NAME = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
const LONDON_PAWN = new Set(["d4", "e3", "c3", "d5", "e4", "c4", "h3", "b3", "b4", "a3", "a4", "g3", "f4"]);
const LONDON_KNIGHT_DEST = new Set(["f3", "d2", "c3", "b5", "e5", "d4", "f5", "g5", "e2", "b1"]);
const LONDON_BISHOP_DEST = new Set(["f4", "g5", "g3", "h2", "e3", "d2", "c1", "d3", "e2", "b5", "c4", "a6", "a4", "b1", "f1", "h6", "b7", "c6", "d6", "e7", "f8", "g7"]);
const LONDON_QUEEN_DEST = new Set(["b3", "c2", "c1", "d2", "e2", "a4", "b1", "d3", "d1", "e1", "b2", "a3", "e3", "c3", "f3"]);
const LONDON_ROOK_DEST = new Set(["c1", "e1", "d1", "f1", "b1", "c2", "e2", "d2"]);
const LONDON_PRIORITY = [
  "d4", "Bf4", "Nf3", "Ngf3", "e3", "c3", "Nbd2", "Nd2", "Bd3", "O-O", "c4", "Nc3", "h3", "b4", "a4",
  "Qb3", "Qc2", "Qc1", "Rc1", "Be2", "Bd3", "Bg3", "Bg5", "Bb5", "Nb5", "Ne5", "Qa4", "Qb1", "Bh2", "Re1", "Ne2", "Be3", "Bc4",
];

function fail(msg) {
  console.error(`build-london-next: ${msg}`);
  process.exit(1);
}
function clamp(v) {
  return Math.max(-GATE_CLAMP_CP, Math.min(GATE_CLAMP_CP, v));
}
function scoreCp(score) {
  if (!score) return 0;
  if (score.type === "mate") return score.value > 0 ? GATE_CLAMP_CP : -GATE_CLAMP_CP;
  return clamp(score.value);
}
function fmtEval(cp) {
  return `${cp >= 0 ? "+" : "-"}${(Math.abs(cp) / 100).toFixed(2)}`;
}
function fnv1a32(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}
function positionKey(chess) {
  const parts = chess.fen().split(" ");
  let ep = parts[3];
  if (ep && ep !== "-") {
    const has = chess.moves({ verbose: true }).some((m) => m.flags.includes("e"));
    if (!has) ep = "-";
  }
  return `${parts[0]} ${parts[1]} ${parts[2]} ${ep}`;
}
function replay(moves) {
  const c = new Chess();
  for (const san of moves) {
    try {
      const mv = c.move(san);
      if (!mv) return null;
    } catch {
      return null;
    }
  }
  return c;
}
function uciToSan(fen, uci) {
  try {
    const c = new Chess(fen);
    const mv = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.slice(4) || undefined });
    return mv ? { san: mv.san, uci: mv.from + mv.to + (mv.promotion ?? ""), verbose: mv } : null;
  } catch {
    return null;
  }
}
function pvSan(fen, pv, limit) {
  const c = new Chess(fen);
  const out = [];
  for (const uci of (pv ?? []).slice(0, limit)) {
    try {
      const mv = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.slice(4) || undefined });
      if (!mv) break;
      out.push(mv.san);
    } catch {
      break;
    }
  }
  return out;
}
function depthFor(pathLen) {
  return pathLen <= EARLY_MAX_PATH ? D_EARLY : D_LATE;
}
function isLondonMove(verbose, san) {
  if (!verbose) return false;
  if (san === "O-O") return true;
  if (san === "O-O-O" || verbose.flags.includes("k")) return false;
  if (verbose.piece === "k") return false;
  if (san.includes("x")) return true; // captures (incl. en passant) stay available
  if (verbose.piece === "p") return LONDON_PAWN.has(san);
  if (verbose.piece === "n") return LONDON_KNIGHT_DEST.has(verbose.to);
  if (verbose.piece === "b") return LONDON_BISHOP_DEST.has(verbose.to);
  if (verbose.piece === "q") return LONDON_QUEEN_DEST.has(verbose.to);
  if (verbose.piece === "r") return LONDON_ROOK_DEST.has(verbose.to);
  return false;
}
function inferPlan(san, verbose) {
  if (!verbose) return "develop";
  if (verbose.flags.includes("k") || sanitizeCastle(san)) return "castle";
  if (san === "h3") return "prophylaxis";
  if (san === "Ne5") return "central-knight";
  if (san === "Bg3") return "retreat-bishop";
  if (san.includes("x")) return "capture";
  if (verbose.piece === "p") {
    if (san === "e3" || san === "c3") return "pawn-triangle";
    if (san === "d5" || san === "e4" || san === "c4") return "space";
    if (san === "d4") return "centre";
    return "pawn-move";
  }
  if (verbose.piece === "n") return "develop-knight";
  if (verbose.piece === "b") return san.startsWith("Bd3") ? "develop-bishop" : "develop-bishop";
  return "develop";
}
function sanitizeCastle(san) {
  return san.startsWith("O-O");
}
function describeMove(verbose, san) {
  if (!verbose) return san;
  if (verbose.flags.includes("k")) return "castles short, tucking the king on g1 and bringing the h1 rook toward the centre";
  if (verbose.flags.includes("q")) return "castles long";
  const piece = PIECE_NAME[verbose.piece] ?? "piece";
  let text;
  if (verbose.flags.includes("e")) text = `takes the ${PIECE_NAME[verbose.captured] ?? "piece"} on ${verbose.to} with the ${piece} from ${verbose.from}`;
  else if (verbose.piece === "p") text = `pushes the ${verbose.from[0]}-pawn to ${verbose.to}`;
  else text = `moves the ${piece} from ${verbose.from} to ${verbose.to}`;
  if (san.endsWith("#")) text += " (checkmate)";
  else if (san.endsWith("+")) text += " with check";
  return text;
}

class Store {
  constructor() {
    this.map = new Map();
    this.dirty = false;
    this.n = 0;
    this.engine = null;
    this.searches = 0;
  }
  async load(refresh) {
    if (refresh) return this;
    try {
      const data = JSON.parse(await readFile(CACHE_FILE, "utf8"));
      if (data?.version === CACHE_VERSION && data?.results) for (const [k, v] of Object.entries(data.results)) if (Array.isArray(v) && v.length) this.map.set(k, v);
    } catch {
      /* none */
    }
    return this;
  }
  async query(kind, depth, fen, multipv) {
    const k = `${kind}|${depth}|${fen}`;
    const hit = this.map.get(k);
    if (hit) return hit;
    if (!this.engine) {
      this.engine = new Engine();
      await this.engine.start();
    }
    const r = await this.engine.analyse(fen, { depth, multipv, timeoutMs: 240000 });
    if (!r.lines.length) throw new Error(`engine returned no lines for ${fen}`);
    const lines = r.lines.map((l) => ({
      multipv: l.multipv,
      uci: l.pvUci[0],
      score: { type: l.score.type, value: l.score.value },
      pv: (l.pvUci ?? []).slice(0, 6),
      best: r.bestMoveUci ?? l.pvUci[0],
    }));
    this.map.set(k, lines);
    this.dirty = true;
    this.searches += 1;
    this.n += 1;
    if (this.n >= 8) await this.flush();
    return lines;
  }
  async flush() {
    if (!this.dirty) return;
    await mkdir(path.dirname(CACHE_FILE), { recursive: true });
    const results = {};
    for (const k of [...this.map.keys()].sort()) results[k] = this.map.get(k);
    await writeFile(CACHE_FILE, `${JSON.stringify({ version: CACHE_VERSION, note: "Stockfish evals keyed kind|depth|FEN (mpv8 / single / black), side-to-move POV. Generated by scripts/build-london-next.mjs.", results })}\n`, "utf8");
    this.dirty = false;
    this.n = 0;
  }
  async close() {
    await this.flush();
    if (this.engine) {
      await this.engine.close();
      this.engine = null;
    }
  }
}

function candidatesFrom(fen, lines) {
  const out = [];
  for (const l of lines) {
    const info = uciToSan(fen, l.uci);
    if (!info) continue;
    out.push({ san: info.san, uci: info.uci, cp: scoreCp(l.score), pvSan: pvSan(fen, l.pv ?? [l.uci], 5), verbose: info.verbose });
  }
  return out;
}

async function main() {
  const refresh = process.argv.includes("--refresh");
  const dry = process.argv.includes("--dry");
  const store = await new Store().load(refresh);

  // ---- current tree (read-only): id reuse + old authored text/replies ----
  let oldTree = null;
  try {
    oldTree = JSON.parse(await readFile(CURRENT_TREE, "utf8"));
  } catch {
    oldTree = null;
  }
  const oldByKey = new Map();
  if (oldTree?.nodes) for (const n of Object.values(oldTree.nodes)) oldByKey.set(n.positionKey, n);

  // ---- required variation lines: 365chess + lichess London (22) ----
  let rep;
  try {
    rep = await readRepertoire(REPERTOIRE_FILE);
  } catch (error) {
    fail(`cannot read repertoire: ${error?.message ?? error}`);
  }
  const lichessLines = rep.filter((l) => l.group === "London System").map((l) => ({
    id: l.id,
    source: "lichess",
    section: `${l.name} (${l.eco})`,
    moves: l.moves,
  }));
  const required = [...V365_LINES, ...lichessLines];

  const trie = { id: 0, children: new Map(), count: 0, endLines: [] };
  let trieSeq = 1;
  const rootInsertable = [];
  const prefixUnreachable = [];
  for (const line of required) {
    const check = replay(line.moves);
    if (!check) fail(`required line ${line.id} has an illegal move: ${line.moves.join(" ")}`);
    if (line.moves[0] !== "d4") {
      prefixUnreachable.push(line);
      continue;
    }
    rootInsertable.push(line);
    const weight = line.source === "365chess" ? 5 : line.source === "365chess-search" ? 2 : 1;
    let t = trie;
    for (const san of line.moves) {
      if (!t.children.has(san)) t.children.set(san, { id: trieSeq, seq: trieSeq++, children: new Map(), count: 0, endLines: [] });
      t = t.children.get(san);
      t.count += weight;
    }
    t.endLines.push(line.id);
  }

  // ---- expansion ----
  const nodes = [];
  const nodeById = new Map();
  const byKey = new Map();
  const afterKeys = new Map(); // positionKey after node.correct -> node id
  const visitedExp = new Set();
  let stoppedCount = 0;

  function addNode(obj) {
    nodes.push(obj);
    nodeById.set(obj.id, obj);
    byKey.set(obj.positionKey, obj);
    afterKeys.set(obj.afterKey, obj.id);
    return obj;
  }

  async function evaluateWhite(nodePath, trieNodeWhite, parentNode, blackMove) {
    const position = replay(nodePath);
    const fen = position.fen();
    const key = positionKey(position);
    const existing = byKey.get(key);
    const expected = trieNodeWhite?.children ?? null;
    if (existing) {
      if (nodePath.length !== existing.path.length || nodePath.some((m, i) => m !== existing.path[i])) {
        existing.aliases.push({ path: nodePath, lastBlackMove: nodePath.length ? nodePath[nodePath.length - 1] : null });
      }
      if (parentNode && !parentNode.replies.some((r) => r.child === existing.id && r.san === blackMove)) {
        parentNode.replies.push({ san: blackMove, child: existing.id });
      }
      // Continue expansion with the trie continuation that matches the canonical move.
      if (expected && expected.has(existing.correct)) {
        await expandBlack(existing, [...existing.path, existing.correct], expected.get(existing.correct));
      }
      return existing;
    }

    const depth = depthFor(nodePath.length);
    const old = oldByKey.get(key) ?? null;
    const id = old?.id ?? `x-${fnv1a32(key)}`;
    if (nodeById.has(id)) fail(`node id collision ${id} for ${key}`);

    let chosen = null;
    let chosenCand = null;
    let trieAfterWhite = null;
    if (nodePath.length === 0) {
      chosen = "d4";
      trieAfterWhite = trie.children.get("d4") ?? null;
    } else if (expected && expected.size > 0) {
      let bestChoice = null;
      for (const [san, child] of expected.entries()) {
        if (!bestChoice || child.count > bestChoice.count || (child.count === bestChoice.count && child.seq < bestChoice.seq)) {
          bestChoice = { san, child, count: child.count, seq: child.seq };
        }
      }
      chosen = bestChoice.san;
      trieAfterWhite = bestChoice.child;
    }

    let cands = [];
    let best = null;
    let bestCp = 0;
    let chosenCpOverride = null;
    if (!dry) {
      const lines = await store.query("mpv", depth, fen, MPV);
      cands = candidatesFrom(fen, lines);
      if (!cands.length) fail(`no engine candidates at ${key}`);
      best = cands[0];
      bestCp = best.cp;
      if (chosen) chosenCand = cands.find((c) => c.san === chosen) ?? null;
      else {
        chosenCand = cands.find((c) => isLondonMove(c.verbose, c.san)) ?? null;
        if (chosenCand) chosen = chosenCand.san;
      }
      if (!chosen) {
        // fallback: legal London priority move
        const board = new Chess(fen);
        const legal = board.moves({ verbose: true });
        const londonMoves = legal.filter((m) => isLondonMove(m, m.san));
        const sorted = [...londonMoves].sort((a, b) => {
          const ia = LONDON_PRIORITY.indexOf(a.san) === -1 ? 99 : LONDON_PRIORITY.indexOf(a.san);
          const ib = LONDON_PRIORITY.indexOf(b.san) === -1 ? 99 : LONDON_PRIORITY.indexOf(b.san);
          return ia - ib || a.san.localeCompare(b.san);
        });
        if (!sorted.length) fail(`no legal London move at ${key}`);
        chosen = sorted[0].san;
      }
      // eval of chosen move (single-PV fallback if not in top MPV)
      if (!chosenCand) {
        const after = new Chess(fen);
        const mv = after.move(chosen);
        const lines2 = await store.query("single", depth, after.fen(), 1);
        chosenCpOverride = -scoreCp(lines2[0].score); // Black to move -> negate to White POV
        chosenCand = { san: chosen, uci: mv.from + mv.to + (mv.promotion ?? ""), cp: chosenCpOverride, verbose: mv, pvSan: [chosen] };
      }
      if (trieAfterWhite && !expected) fail("internal: trieAfterWhite without expected");
    } else {
      // dry run: no engine; use trie or priority
      if (!chosen) {
        const board = new Chess(fen);
        const legal = board.moves({ verbose: true }).filter((m) => isLondonMove(m, m.san));
        const sorted = [...legal].sort((a, b) => {
          const ia = LONDON_PRIORITY.indexOf(a.san) === -1 ? 99 : LONDON_PRIORITY.indexOf(a.san);
          const ib = LONDON_PRIORITY.indexOf(b.san) === -1 ? 99 : LONDON_PRIORITY.indexOf(b.san);
          return ia - ib || a.san.localeCompare(b.san);
        });
        chosen = sorted[0]?.san ?? "d4";
      }
      best = { san: "e4", cp: 0 };
      chosenCand = { san: chosen, cp: 0, uci: "", verbose: new Chess(fen).moves({ verbose: true }).find((m) => m.san === chosen) };
      chosenCpOverride = 0;
      bestCp = 0;
    }

    const lossVsBest = Math.max(0, bestCp - chosenCand.cp);
    const originalLondonMove = chosen;
    const originalLondonCp = chosenCand.cp;
    const originalLondonUci = chosenCand.uci || null;
    let londonChoice = false;
    let exception = false;
    let label = null;
    let chosenBy;
    let londonMove = null;
    let londonMoveCp = null;
    let londonMoveLossCp = null;
    if (nodePath.length === 0) {
      chosenBy = "repertoire-root";
    } else if (lossVsBest > HARD_CAP) {
      // Exception rule: best-by-engine is taught; the London move is recorded in
      // the label/why as the exception and is only an alternative card.
      exception = true;
      londonMove = originalLondonMove;
      londonMoveCp = originalLondonCp;
      londonMoveLossCp = lossVsBest;
      chosen = best.san;
      chosenCand = best;
      chosenBy = "confirm-exception";
      label = `[CONFIRM] London exception (engine prefers ${best.san} over London move ${londonMove}, +${londonMoveLossCp} cp for the London move)`;
      if (trieAfterWhite) trieAfterWhite = null; // required continuation for the London move is handled as side-lesson/coverage
    } else if (lossVsBest > TOLERANCE) {
      londonChoice = true;
      chosenBy = "london-choice";
      label = `London choice (engine prefers ${best.san}, +${lossVsBest} cp)`;
    } else {
      chosenBy = chosen === best.san ? "engine" : "london-book";
    }
    const chosenCp = chosenCand.cp;
    const lossCp = Math.max(0, bestCp - chosenCp); // 0 for exception nodes (chosen = engine best)

    // wrong-move alternatives: top candidates excluding chosen and engine best, positive loss
    const alternatives = [];
    if (!dry) {
      if (exception && londonMove && londonMove !== chosen) {
        alternatives.push({ san: londonMove, uci: originalLondonUci, evalCp: londonMoveCp, lossCp: londonMoveLossCp });
      }
      for (const c of cands) {
        if (c.san === chosen || c.san === best.san) continue;
        if (bestCp - c.cp <= 0) continue;
        if (alternatives.some((a) => a.san === c.san)) continue;
        alternatives.push({ san: c.san, uci: c.uci, evalCp: c.cp, lossCp: Math.max(0, bestCp - c.cp) });
        if (alternatives.length === 3) break;
      }
      if (alternatives.length < 2) {
        // fetch a wider candidate list once (rare)
        const wide = await store.query("wide", depth, fen, 14);
        for (const c of candidatesFrom(fen, wide)) {
          if (c.san === chosen || c.san === best.san) continue;
          if (bestCp - c.cp <= 0) continue;
          if (alternatives.some((a) => a.san === c.san)) continue;
          alternatives.push({ san: c.san, uci: c.uci, evalCp: c.cp, lossCp: Math.max(0, bestCp - c.cp) });
          if (alternatives.length === 3) break;
        }
      }
    }

    const plan = inferPlan(chosen, chosenCand.verbose);
    const node = {
      id,
      parent: parentNode ? parentNode.id : null,
      path: nodePath,
      lastBlackMove: nodePath.length ? nodePath[nodePath.length - 1] : null,
      positionKey: key,
      fen,
      correct: chosen,
      correctUci: chosenCand.uci || null,
      plan,
      engine: {
        engine: ENGINE_LABEL,
        depth,
        multiPv: MPV,
        toleranceCp: TOLERANCE,
        hardCapCp: HARD_CAP,
        bestMove: best.san,
        bestMoveUci: best.uci ?? null,
        bestCp,
        playedCp: chosenCp,
        lossCp,
        pass: lossCp <= TOLERANCE,
        withinHardCap: !exception,
        chosenIsEngineBest: chosen === best.san,
        chosenBy,
        londonChoice,
        exception,
        label,
        ...(exception ? { londonMove, londonMoveCp, londonMoveLossCp } : {}),
        rootCommitment: nodePath.length === 0,
      },
      alternatives,
      replies: [],
      aliases: [],
      families: [],
      pattern: null,
      middlegamePlan: null,
      chosenBy,
      textSource: "engine",
      prompt: null,
      why: null,
    };
    const after = new Chess(fen);
    after.move(chosen);
    node.afterKey = positionKey(after);

    // text: reuse old authored text only when same position + same move + authored
    if (!exception && old && old.correct === chosen && old.textSource === "authored" && typeof old.prompt === "string" && typeof old.why === "string") {
      node.prompt = old.prompt;
      node.why = old.why;
      node.textSource = "authored";
      if (old.plan) node.plan = old.plan;
    }
    // pattern
    const pattern = NEXT_PATTERNS.find((p) => p.id === classifyNextPattern(node));
    if (!pattern) fail(`no pattern for ${id}`);
    node.pattern = pattern.id;
    if (node.textSource !== "authored") {
      const cont = (chosenCand.pvSan ?? []).slice(1, 4).join(" ");
      const contText = cont ? `; line continues ${cont}` : "";
      const desc = describeMove(chosenCand.verbose, chosen);
      if (exception) {
        node.why = `[CONFIRM] London exception: the engine's first choice at depth ${depth} is ${best.san} (${fmtEval(bestCp)} for White), so ${best.san} is taught here; the London move ${londonMove} is ${fmtEval(londonMoveCp)} and costs ${londonMoveLossCp} cp, beyond the ${HARD_CAP} cp hard cap. ${pattern.idea}.`;
      } else {
        const prefix = label ? `${label}. ` : "";
        node.why = `${prefix}Stockfish depth ${depth} (${fmtEval(chosenCp)} for White; engine best ${best.san} ${fmtEval(bestCp)}${contText}): ${chosen} ${desc} - ${pattern.idea}.`;
      }
      node.prompt = pattern.cue;
    }

    addNode(node);
    if (parentNode) parentNode.replies.push({ san: blackMove, child: node.id });

    // stop / continue
    const plies = nodePath.length + 1;
    const trieChildren = trieAfterWhite?.children?.size ?? 0;
    if (trieAfterWhite) node.trieAfter = trieAfterWhite.id;
    const requiredContinues = trieChildren > 0;
    const stop = (!requiredContinues && plies >= STOP_MIN_PLIES) || (!requiredContinues && plies >= STOP_EXT_MAX_PLIES) || plies >= 40;
    if (stop) {
      stoppedCount += 1;
      node.terminalStopped = true;
      return node;
    }
    await expandBlack(node, [...nodePath, chosen], trieAfterWhite);
    return node;
  }

  async function expandBlack(node, pathAfterWhite, trieAfterWhite) {
    const guardKey = `${node.id}|${trieAfterWhite?.id ?? "ext"}`;
    if (visitedExp.has(guardKey)) return;
    visitedExp.add(guardKey);
    const after = replay(pathAfterWhite);
    const fenAfter = after.fen();
    const plies = pathAfterWhite.length; // after White move
    const trieChildren = trieAfterWhite?.children ?? null;

    const replies = [];
    const addReply = (san) => {
      if (!san) return;
      if (!after.moves().includes(san)) return;
      if (replies.some((r) => r.san === san)) return;
      replies.push({ san, trieChild: trieChildren?.get(san) ?? null });
    };

    if (trieChildren && trieChildren.size > 0) {
      for (const san of trieChildren.keys()) addReply(san);
    }
    // preserve old Black replies when the old node's position + move match exactly
    const old = oldByKey.get(node.positionKey);
    if (old && old.correct === node.correct && Array.isArray(old.replies)) {
      for (const r of old.replies) addReply(r.san);
    }
    // extension: when no required continuation for this branch
    if (replies.length === 0 || !trieChildren || trieChildren.size === 0) {
      // add one engine-selected main Black reply for continuation (not when required children already give continuation)
      if (replies.length === 0) {
        let san = null;
        if (!dry) {
          const bDepth = plies <= EARLY_MAX_PATH ? 14 : 12;
          const lines = await store.query("black", bDepth, fenAfter, 1);
          const uci = lines[0].best ?? lines[0].uci;
          san = uci ? uciToSan(fenAfter, uci)?.san ?? null : null;
        }
        if (!san) {
          const board = new Chess(fenAfter);
          const legal = board.moves({ verbose: true });
          const prefs = ["e6", "d5", "c5", "Nf6", "O-O", "Be7", "Nc6", "d6", "Bg7", "b6", "Re8", "Qe7", "Qb6", "Bd7", "h6", "a6"];
          const pick = prefs.map((p) => legal.find((m) => m.san === p)).find(Boolean) ?? legal[0];
          san = pick?.san ?? null;
        }
        if (san) addReply(san);
      }
    }
    if (!replies.length) return;

    for (const r of replies) {
      const nextPath = [...pathAfterWhite, r.san];
      await evaluateWhite(nextPath, r.trieChild, node, r.san);
    }
  }

  try {
    // root is a White-to-move node
    await evaluateWhite([], trie, null, null);
  } finally {
    await store.flush();
    await store.close();
  }

  // ---- root + sanity ----
  const rootNode = nodes.find((n) => n.parent === null);
  if (!rootNode) fail("no root node");
  if (!nodeById.has(rootNode.id)) fail("root not in node map");
  if (nodes.some((n) => n.parent === null && n !== rootNode)) fail("multiple roots");
  const rootReplies = rootNode.replies;
  if (!rootReplies.length) fail("root has no replies");

  // ---- reachability ----
  const reachable = new Set();
  {
    const st = [rootNode.id];
    while (st.length) {
      const id = st.pop();
      if (reachable.has(id)) continue;
      reachable.add(id);
      const n = nodeById.get(id);
      if (!n) fail(`edge to missing node ${id}`);
      for (const r of n.replies) st.push(r.child);
    }
  }
  for (const n of nodes) {
    if (!reachable.has(n.id)) fail(`unreachable node ${n.id}`);
    if (n.parent && !nodeById.has(n.parent)) fail(`missing parent ${n.parent} for ${n.id}`);
  }

  // ---- middlegame plan on leaves ----
  for (const n of nodes) {
    if (n.replies.length === 0) n.middlegamePlan = assignMiddlegamePlan(n);
  }
  const usedMgs = new Set(nodes.filter((n) => n.middlegamePlan).map((n) => n.middlegamePlan));
  for (const id of usedMgs) if (!MIDDLEGAME_PLANS.some((m) => m.id === id)) fail(`unknown middlegame plan ${id}`);

  // ---- families ----
  const fams = [];
  for (const fam of FAMILIES) {
    const edge = rootReplies.find((r) => r.san === fam.firstMove);
    if (!edge) continue;
    const set = new Set();
    const st = [edge.child];
    while (st.length) {
      const id = st.pop();
      if (set.has(id)) continue;
      set.add(id);
      const n = nodeById.get(id);
      for (const r of n.replies) st.push(r.child);
    }
    fams.push({ ...fam, rootNode: edge.child, nodes: [...set], count: set.size });
  }
  for (const n of nodes) n.families = fams.filter((f) => f.nodes.includes(n.id)).map((f) => f.id);

  // ---- own-game / teaching order (counts only, no personal ids) ----
  let own = null;
  try {
    const gamesFile = await resolveGamesFile();
    if (!gamesFile) throw new Error("no games dir");
    const games = JSON.parse(await readFile(gamesFile, "utf8")).games ?? [];
    const first = {};
    let whiteLondon = 0;
    for (const g of games) {
      if (g.userColor !== "white") continue;
      const c = new Chess();
      try {
        c.loadPgn(String(g.pgn).replace(/\{[^}]*\}/g, " "));
      } catch {
        continue;
      }
      const sans = c.history();
      if (sans[0] !== "d4") continue;
      if (!sans.some((s, i) => i % 2 === 0 && s === "Bf4")) continue;
      whiteLondon += 1;
      if (sans[1]) first[sans[1]] = (first[sans[1]] ?? 0) + 1;
    }
    own = { source: "private coach pack (10 White London games, 2026-12-20; counts only, no identifiers)", sampleWhiteLondonGames: whiteLondon, firstReplyCounts: first };
  } catch {
    own = null;
  }
  const teaching = fams.map((f, i) => ({
    id: f.id,
    firstMove: f.firstMove,
    ownCount: own?.firstReplyCounts?.[f.firstMove] ?? 0,
    genericWeight: FIRST_MOVE_GENERIC_WEIGHT?.[f.firstMove] ?? 0,
    authoredIndex: i,
  }));
  teaching.sort((a, b) => b.ownCount - a.ownCount || b.genericWeight - a.genericWeight || a.authoredIndex - b.authoredIndex);
  teaching.forEach((t, i) => {
    t.order = i + 1;
    const fam = fams.find((f) => f.id === t.id);
    fam.teachingOrder = i + 1;
    fam.ownCount = t.ownCount;
  });

  // ---- coverage of required variations ----
  const coverage = [];
  function trace(moves) {
    let node = rootNode;
    let matched = 0;
    let failMsg = null;
    for (let i = 0; i < moves.length; i += 1) {
      if (i % 2 === 0) {
        if (node && moves[i] === node.correct) {
          matched += 1;
        } else {
          failMsg = `White move ${moves[i]} at ply ${i + 1} differs from tree move ${node?.correct ?? "(none)"}`;
          break;
        }
      } else {
        const edge = node?.replies.find((r) => r.san === moves[i]);
        if (edge) {
          matched += 1;
          node = nodeById.get(edge.child);
        } else {
          failMsg = `Black reply ${moves[i]} at ply ${i + 1} is not a tree edge`;
          break;
        }
      }
    }
    if (matched === moves.length) return { status: "exact", matchedPlies: matched, node: node?.id ?? null };
    // transposition: final position exists as a node or as an after-move position
    const finalC = replay(moves);
    const fk = finalC ? positionKey(finalC) : null;
    let transNode = null;
    if (fk) {
      if (byKey.has(fk)) transNode = byKey.get(fk).id;
      else if (afterKeys.has(fk)) transNode = afterKeys.get(fk);
    }
    if (transNode) {
      // matched prefix depth before divergence
      let pre = 0;
      while (pre < moves.length) {
        // compute prefix match against root->? not trivial; report matched as prefix found above
        break;
      }
      return { status: "transposition", matchedPlies: matched, node: transNode, reason: failMsg };
    }
    return {
      status: "missing",
      matchedPlies: matched,
      node: null,
      reason: failMsg,
      confirm: `[CONFIRM: required variation ${moves.join(" ")} not reachable exactly or by transposition: ${failMsg}]`,
    };
  }
  for (const line of required) {
    if (prefixUnreachable.includes(line)) continue;
    const t = trace(line.moves);
    coverage.push({
      id: line.id,
      source: line.source,
      section: line.section,
      moves: line.moves,
      status: t.status,
      matchedPlies: t.matchedPlies,
      totalPlies: line.moves.length,
      reachedNode: t.node,
      ...(t.reason ? { reason: t.reason } : {}),
      ...(t.confirm ? { confirm: t.confirm } : {}),
      ...(line.note ? { note: line.note } : {}),
    });
  }
  for (const line of prefixUnreachable) {
    coverage.push({
      id: line.id,
      source: line.source,
      section: line.section,
      moves: line.moves,
      status: "missing",
      matchedPlies: 0,
      totalPlies: line.moves.length,
      reachedNode: null,
      reason: `first move ${line.moves[0]} is not the London root move 1.d4`,
      confirm: `[CONFIRM: variation ${line.id} starts with ${line.moves[0]}, outside the 1.d4 London root; listed only for reference]`,
    });
  }

  // ---- side lessons + Jobava side family (taught alternatives, never main recall) ----
  const sideLessons = [];
  const sideFamilies = [];
  const nextPatternById = new Map(NEXT_PATTERNS.map((p) => [p.id, p]));
  const sideStore = dry ? null : await new Store().load(false);
  try {
    const querySide = async (kind, depth, fen, mpv) => {
      if (!sideStore) return [];
      return sideStore.query(kind, depth, fen, mpv);
    };
    const evalAlternative = async (attach, altSan) => {
      const depth = attach.engine.depth;
      const lines = await querySide("mpv", depth, attach.fen, MPV);
      const cands = candidatesFrom(attach.fen, lines);
      let hit = cands.find((c) => c.san === altSan);
      if (!hit) {
        const after = new Chess(attach.fen);
        const mv = after.move(altSan);
        const single = await querySide("single", depth, after.fen(), 1);
        const cp = single.length ? -scoreCp(single[0].score) : 0;
        hit = { san: altSan, uci: mv.from + mv.to + (mv.promotion ?? ""), cp, verbose: mv, pvSan: [altSan] };
      }
      const loss = Math.max(0, attach.engine.bestCp - hit.cp);
      return { cp: hit.cp, uci: hit.uci, loss, verbose: hit.verbose, bestCp: attach.engine.bestCp, bestMove: attach.engine.bestMove, depth };
    };

    // Jobava London side family (2.Nc3 lines)
    const jobavaLines = V365_LINES.filter((l) => l.source === "365chess" && l.id.startsWith("365-jobava"));
    const nf6Node = nodes.find((n) => n.path.length === 2 && n.path[0] === "d4" && n.path[1] === "Nf6");
    if (jobavaLines.length && nf6Node) {
      const jtrie = { children: new Map() };
      let jseq = 1;
      for (const line of jobavaLines) {
        let t = jtrie;
        for (const san of line.moves.slice(2)) {
          if (!t.children.has(san)) t.children.set(san, { seq: jseq++, children: new Map(), count: 0 });
          t = t.children.get(san);
          t.count += 5;
        }
      }
      const jNodes = {};
      const jList = [];
      const jPrefix = ["d4", "Nf6"];
      const jobavaWhy = (san, verbose) => {
        const desc = describeMove(verbose, san);
        const base = `${san} ${desc}`;
        if (san === "Nc3") return `Jobava London side lesson: ${base} - the Jobava move: the knight develops to c3 and prepares Bf4 with e4; it is accepted only inside this side lesson, never at the main 2.Bf4 node.`;
        if (san === "Bf4") return `Jobava London side lesson: ${base} - the bishop comes outside the pawn chain and the knight on c3 supports the e4 push.`;
        if (san === "Nb5") return `Jobava London side lesson: ${base} - the knight jumps to b5 hitting c7 and d6, forcing Black to answer on the queenside.`;
        if (san === "e3") return `Jobava London side lesson: ${base} - e3 supports the centre and opens the f1 bishop's diagonal.`;
        return `Jobava London side lesson: ${base} - keep developing and watch the c7 and e4 squares.`;
      };
      async function buildJobavaNode(path, trieNode, parentSideId, blackMove) {
        const position = replay(path);
        const fen = position.fen();
        const key = positionKey(position);
        const depth = depthFor(path.length);
        const lines = await querySide("mpv", depth, fen, MPV);
        const cands = candidatesFrom(fen, lines);
        const best = cands[0] ?? { san: "?", uci: null, cp: 0, verbose: null };
        const expected = trieNode?.children ?? null;
        let chosen = null;
        let trieAfter = null;
        if (expected && expected.size > 0) {
          let bc = null;
          for (const [san, child] of expected.entries()) {
            if (!bc || child.count > bc.count || (child.count === bc.count && child.seq < bc.seq)) bc = { san, child };
          }
          chosen = bc.san;
          trieAfter = bc.child;
        } else {
          const lc = cands.find((c) => isLondonMove(c.verbose, c.san));
          chosen = lc?.san ?? cands[0]?.san ?? null;
        }
        if (!chosen) fail(`jobava side node no move at ${key}`);
        let cand = cands.find((c) => c.san === chosen) ?? null;
        if (!cand) {
          const after = new Chess(fen);
          const mv = after.move(chosen);
          const single = await querySide("single", depth, after.fen(), 1);
          const cp = single.length ? -scoreCp(single[0].score) : 0;
          cand = { san: chosen, uci: mv.from + mv.to + (mv.promotion ?? ""), cp, verbose: mv, pvSan: [chosen] };
        }
        const loss = Math.max(0, best.cp - cand.cp);
        const id = parentSideId === null ? "sj-root" : `sj-${fnv1a32(path.join(" "))}`;
        const node = {
          id,
          alternative: true,
          sideFamily: "jobava-london",
          parent: parentSideId,
          path,
          lastBlackMove: path.length ? path[path.length - 1] : null,
          fen,
          positionKey: key,
          correct: chosen,
          correctUci: cand.uci || null,
          prompt: "Jobava London side lesson: find the Jobava move (2.Nc3 / Nb5 idea) — this alternative is accepted only here.",
          why: `${jobavaWhy(chosen, cand.verbose)} Engine depth ${depth}: ${chosen} ${fmtEval(cand.cp)} for White, best ${best.san} ${fmtEval(best.cp)} (${loss} cp).`,
          engine: {
            engine: ENGINE_LABEL,
            depth,
            multiPv: MPV,
            toleranceCp: TOLERANCE,
            hardCapCp: HARD_CAP,
            bestMove: best.san,
            bestCp: best.cp,
            playedCp: cand.cp,
            lossCp: loss,
            pass: loss <= TOLERANCE,
            chosenBy: "side-lesson",
            alternative: true,
          },
          replies: [],
        };
        jNodes[id] = node;
        jList.push(node);
        if (trieAfter) {
          for (const [blackSan, blackTrie] of trieAfter.children.entries()) {
            const childPath = [...path, chosen, blackSan];
            const child = await buildJobavaNode(childPath, blackTrie, id, blackSan);
            node.replies.push({ san: blackSan, child: child.id });
          }
        }
        return node;
      }
      if (!dry) {
        const rootSide = await buildJobavaNode(jPrefix, jtrie, null, null);
        const jTrace = (moves) => {
          let n = jNodes["sj-root"];
          let matched = 0;
          for (let i = 0; i < moves.length; i += 1) {
            if (i < 2) {
              if (i === 0 && moves[i] !== "d4") return 0;
              if (i === 1 && moves[i] !== "Nf6") return 0;
              matched += 1;
              continue;
            }
            if (i % 2 === 0) {
              if (n && moves[i] === n.correct) matched += 1;
              else break;
            } else {
              const edge = n?.replies.find((r) => r.san === moves[i]);
              if (edge) {
                matched += 1;
                n = jNodes[edge.child];
              } else break;
            }
          }
          return matched;
        };
        const solvedJobava = [];
        for (const line of jobavaLines) {
          if (jTrace(line.moves) === line.moves.length) solvedJobava.push(line.id);
        }
        sideFamilies.push({
          id: "jobava-london",
          name: "Jobava London (2.Nc3) — side family",
          alternative: true,
          sideLessonOnly: true,
          source: "365chess",
          parentNode: nf6Node.id,
          parentPositionKey: nf6Node.positionKey,
          parentMainMove: nf6Node.correct,
          entryMove: "Nc3",
          entryWhy: rootSide.why,
          entryEngine: { ...rootSide.engine, label: null },
          rootSideNode: rootSide.id,
          variations: jobavaLines.map((l) => ({ id: l.id, moves: l.moves, reachable: solvedJobava.includes(l.id) })),
          plan: "Jobava idea: 2.Nc3 and 3.Bf4 with quick e4 or Nb5 hitting c7. It is another opening by itself (365chess), so it is offered only as an alternative side family; the main London answer at this node stays 2.Bf4.",
          nodes: jNodes,
          counts: { nodes: jList.length, leaves: jList.filter((x) => x.replies.length === 0).length },
        });
        for (const c of coverage) {
          if (solvedJobava.includes(c.id)) {
            c.status = "side-lesson";
            c.sideFamily = "jobava-london";
            c.sideLesson = "jobava-london";
            c.reachedNode = "sj-root";
            delete c.confirm;
          }
        }
      }
    }
    if (!dry && sideStore) {
      // Side lesson cards for non-reachable primary 365chess lines (non-Jobava) and any
      // required line lost to a [CONFIRM] exception (e.g. lichess Pterodactyl).
      for (const c of coverage) {
        if (c.status !== "missing" || c.sideLesson) continue;
        const is365Article = c.source === "365chess" && c.id.startsWith("365-") && !c.id.startsWith("365-jobava");
        const isPtero = c.id === "d02-queen-s-pawn-game-london-system-pterodactyl-variation";
        if (!is365Article && !isPtero) continue;
        const matched = c.matchedPlies;
        if (matched % 2 !== 0) continue;
        const attachPath = c.moves.slice(0, matched);
        const attach = nodes.find((n) => n.path.length === matched && n.path.every((m, i) => m === attachPath[i]));
        if (!attach) continue;
        const altSan = c.moves[matched];
        if (!altSan || altSan === attach.correct) continue;
        let legal = false;
        try {
          legal = new Chess(attach.fen).moves().includes(altSan);
        } catch {
          legal = false;
        }
        if (!legal) continue;
        const ev = await evalAlternative(attach, altSan);
        const pattern = nextPatternById.get(attach.pattern) ?? { idea: "it is the alternative London move in this position" };
        const altLabel = ev.loss <= TOLERANCE ? "within 15 cp" : ev.loss <= HARD_CAP ? `London choice (engine prefers ${ev.bestMove}, +${ev.loss} cp)` : `[CONFIRM] beyond ${HARD_CAP} cp (+${ev.loss})`;
        const desc = describeMove(ev.verbose, altSan);
        const tail = c.moves.slice(matched + 1);
        const card = {
          id: `side-${c.id}`,
          variationId: c.id,
          title: "Another way players handle this",
          source: c.source,
          section: c.section,
          alternative: true,
          attachNode: attach.id,
          attachPositionKey: attach.positionKey,
          sharedPosition: attach.fen,
          sharedMainMove: attach.correct,
          alternativeMove: altSan,
          alternativeUci: ev.uci,
          prefixPlies: matched,
          moves: c.moves,
          tailAfterAlternative: tail,
          why: `Another way players handle this: ${altSan} ${desc} - ${pattern.idea}. Engine depth ${ev.depth}: ${altSan} ${fmtEval(ev.cp)} for White vs best ${ev.bestMove} ${fmtEval(ev.bestCp)} (${ev.loss} cp). Accepted only in this side lesson, never as the main recall answer at this position.`,
          engine: {
            engine: ENGINE_LABEL,
            depth: ev.depth,
            bestMove: ev.bestMove,
            bestCp: ev.bestCp,
            altCp: ev.cp,
            lossCp: ev.loss,
            toleranceCp: TOLERANCE,
            hardCapCp: HARD_CAP,
            withinTolerance: ev.loss <= TOLERANCE,
            label: altLabel,
          },
          sideLessonOnly: true,
        };
        sideLessons.push(card);
        c.status = "side-lesson";
        c.sideLesson = card.id;
        c.alternativeMove = altSan;
        c.reachedNode = attach.id;
        delete c.confirm;
      }
    }
  } finally {
    if (sideStore) await sideStore.close();
  }

  // ---- legacy mapping (22 lichess London ids; same longest-prefix rule) ----
  const legacyLines = [];
  for (const line of lichessLines) {
    const moves = line.moves;
    let best = null;
    for (const node of nodes) {
      const seq = [...node.path, node.correct];
      let cp = 0;
      while (cp < moves.length && cp < seq.length && moves[cp] === seq[cp]) cp += 1;
      const pathInLine = node.path.length <= moves.length && node.path.every((m, i) => m === moves[i]);
      if (!pathInLine) continue;
      const moveMatches = moves[node.path.length] === node.correct;
      if (
        !best ||
        cp > best.cp ||
        (cp === best.cp && moveMatches && !best.moveMatches) ||
        (cp === best.cp && moveMatches === best.moveMatches && node.path.length > best.node.path.length)
      ) {
        best = { node, cp, moveMatches, seq };
      }
    }
    if (!best) best = { node: rootNode, cp: 0, moveMatches: false, seq: [rootNode.correct] };
    const { node, cp } = best;
    const seq = best.seq;
    let relation;
    if (best.moveMatches && cp === moves.length && seq.length === moves.length) relation = "exact";
    else if (cp === moves.length && seq.length > moves.length) relation = "legacy-line-ends-here";
    else if (best.moveMatches && cp === node.path.length + 1 && cp < moves.length) relation = "prefix";
    else if (!best.moveMatches && cp === node.path.length) relation = "diverges-at-node";
    else if (cp === seq.length && cp < moves.length) relation = "prefix";
    else relation = "diverges-at-node";
    legacyLines.push({
      lineId: line.id,
      name: line.section,
      moves,
      mappedTo: node.id,
      matchedPlies: cp,
      legacyPlies: moves.length,
      relation,
      referenceOnly: true,
    });
  }

  // ---- pattern cards (15) ----
  const patternsDocCards = [];
  for (const p of NEXT_PATTERNS) {
    const members = nodes.filter((n) => n.pattern === p.id);
    if (!members.length) continue;
    const example = members.find((n) => n.id !== "root") ?? members[0];
    patternsDocCards.push({
      id: p.id,
      name: p.name,
      trigger: p.trigger,
      cue: p.cue,
      response: p.response,
      idea: p.idea,
      strategy: p.strategy,
      exampleNode: example.id,
      miniFen: example.fen,
      nodeCount: members.length,
      nodeIds: members.map((n) => n.id),
    });
  }
  const patIds = new Set(patternsDocCards.map((p) => p.id));
  for (const n of nodes) if (!patIds.has(n.pattern)) fail(`node ${n.id}: pattern ${n.pattern} has no card`);

  // ---- ids diff vs current tree ----
  const oldIds = new Set(oldTree?.nodes ? Object.keys(oldTree.nodes) : []);
  const newIds = new Set(nodes.map((n) => n.id));
  const keptIds = [...newIds].filter((id) => oldIds.has(id));
  const newOnlyIds = [...newIds].filter((id) => !oldIds.has(id));
  const removedOldIds = [...oldIds].filter((id) => !newIds.has(id));
  const movedSameId = [];
  if (oldTree?.nodes) {
    for (const n of nodes) {
      const old = oldTree.nodes[n.id];
      if (old && old.positionKey === n.positionKey && old.correct !== n.correct) {
        movedSameId.push({ id: n.id, oldMove: old.correct, newMove: n.correct });
      }
    }
  }

  // ---- counts ----
  const londonChoices = nodes.filter((n) => n.engine?.londonChoice && !n.engine?.exception);
  const exceptions = nodes.filter((n) => n.engine?.exception);
  const leaves = nodes.filter((n) => n.replies.length === 0);
  const counts = {
    nodes: nodes.length,
    edges: nodes.reduce((s, n) => s + n.replies.length, 0),
    families: fams.length,
    aliases: nodes.reduce((s, n) => s + n.aliases.length, 0),
    leaves: leaves.length,
    middlegamePlans: MIDDLEGAME_PLANS.filter((m) => usedMgs.has(m.id)).length,
    patterns: patternsDocCards.length,
    legacyLinesMapped: legacyLines.length,
    maxPlies: Math.max(...nodes.map((n) => n.path.length + 1)),
    deepestLeafPlies: Math.max(...leaves.map((n) => n.path.length + 1)),
    depth18: nodes.filter((n) => n.engine?.depth === D_EARLY).length,
    depth14: nodes.filter((n) => n.engine?.depth === D_LATE).length,
    engineAligned: nodes.filter((n) => !n.engine?.londonChoice && !n.engine?.exception).length,
    londonChoice: londonChoices.length,
    exception: exceptions.length,
    londonChoiceCosts: londonChoices.map((n) => ({ id: n.id, move: n.correct, engineBest: n.engine.bestMove, lossCp: n.engine.lossCp })),
    exceptionNodes: exceptions.map((n) => ({ id: n.id, taughtMove: n.correct, engineBest: n.engine.bestMove, londonMove: n.engine.londonMove, londonMoveCp: n.engine.londonMoveCp, londonMoveLossCp: n.engine.londonMoveLossCp })),
    sideLessons: sideLessons.length,
    sideFamilies: sideFamilies.length,
    sideLessonNodes: sideFamilies.reduce((s, f) => s + Object.keys(f.nodes).length, 0),
    coverage: {
      total: coverage.length,
      exact: coverage.filter((c) => c.status === "exact").length,
      transposition: coverage.filter((c) => c.status === "transposition").length,
      sideLesson: coverage.filter((c) => c.status === "side-lesson").length,
      missing: coverage.filter((c) => c.status === "missing").length,
    },
    ids: {
      kept: keptIds.length,
      new: newOnlyIds.length,
      removedFromCurrent: removedOldIds.length,
      sameIdMoveChanged: movedSameId.length,
    },
    authoredTextReused: nodes.filter((n) => n.textSource === "authored").length,
  };

  const nodesOut = {};
  for (const n of nodes) {
    nodesOut[n.id] = {
      id: n.id,
      family: n.families[0] ?? null,
      families: n.families,
      parent: n.parent,
      path: n.path,
      lastBlackMove: n.lastBlackMove,
      positionKey: n.positionKey,
      fen: n.fen,
      correct: n.correct,
      correctUci: n.correctUci,
      plan: n.plan,
      pattern: n.pattern,
      prompt: n.prompt,
      why: n.why,
      textSource: n.textSource,
      chosenBy: n.chosenBy,
      engine: n.engine,
      alternatives: n.alternatives,
      replies: n.replies.map((r) => ({ san: r.san, child: r.child })),
      terminal: n.replies.length === 0,
      ...(n.middlegamePlan ? { middlegamePlan: n.middlegamePlan } : {}),
      aliases: n.aliases,
    };
  }
  const familiesOut = fams.map((f) => ({
    id: f.id,
    firstMove: f.firstMove,
    label: f.label,
    note: f.note,
    rootNode: f.rootNode,
    teachingOrder: f.teachingOrder,
    ownCount: f.ownCount,
    nodeCount: f.count,
    nodes: f.nodes,
  }));

  const tree = {
    schema: 1,
    contentId: "london-system-white-next",
    title: "London System for White: 365chess + lichess variations, London move set, middlegame entry (next)",
    source:
      "Original text (CC0 dedication); move facts from 365chess.com London page + lichess-org/chess-openings (CC0) legacy ids; legality chess.js; engine Stockfish 17.1 lite-single; own-game counts from the private coach pack without personal identifiers.",
    licence: SOURCE.licence,
    generator: "app/content/scripts/build-london-next.mjs",
    generatedAt: new Date().toISOString(),
    outputScope: "work/curriculum/london/next output only (app/content/london/next/); does not replace current tree.json/patterns.json",
    engine: {
      engine: ENGINE_LABEL,
      depthEarly: D_EARLY,
      depthLate: D_LATE,
      earlyRule: `depth ${D_EARLY} for path length <= ${EARLY_MAX_PATH}, else depth ${D_LATE}`,
      multiPv: MPV,
      toleranceCp: TOLERANCE,
      hardCapCp: HARD_CAP,
      londonMoveSet:
        "White candidates restricted to London-system moves: pawn moves d4/e3/c3/d5/e4/c4/h3/b3/b4/a3/a4/g3/f4; knight moves to f3/d2/c3/b5/e5/d4/f5/g5/e2/b1/a3/c2/e1/g1/h4/h2; bishop moves to f4/g5/g3/h2/e3/d2/c1/d3/e2/b5/c4/a6/a4/b1/f1/h6/b7/c6/d6/e7/f8/g7; queen moves to b3/c2/c1/d2/e2/a4/b1/d3/e1/b2/a3/e3/f3/c3/d1/f1/c4/b4/a5/b5; rook moves to c1/e1/d1/f1/b1/c2/e2/d2/a2/b2/c3/e3; O-O; any capture by a non-king piece.",
      selection:
        "Required variation White moves are chosen first (most-line required move at a position); otherwise the highest-evaluated London candidate in MultiPV 8 (fallback: priority London move with a single-PV eval). Loss vs engine best: <=15 normal; 16-35 London choice; >35 [CONFIRM] exception.",
      missMessage:
        "engine.playedCp (recommended move eval), engine.bestCp (engine best eval) and alternatives[] (top 3 wrong moves, excluding the chosen and engine best, each with evalCp/lossCp) are static White-POV numbers from the build engine at the node's depth.",
    },
    source365: {
      url: SOURCE_365_URL,
      fetched: SOURCE_365_FETCHED,
      note: "Only move sequences and short factual labels are recorded from 365chess; page prose is not copied. See work/curriculum/london/SOURCE-365chess.md.",
    },
    counts,
    rootDecision: {
      movePlayed: "d4",
      engineBestMove: rootNode.engine.bestMove,
      engineBestCp: rootNode.engine.bestCp,
      d4Cp: rootNode.engine.playedCp,
      d4LossCp: rootNode.engine.lossCp,
      depth: rootNode.engine.depth,
      withinTolerance: rootNode.engine.lossCp <= TOLERANCE,
    },
    system: {
      name: "The London setup",
      targetPieces: [
        { piece: "pawns", squares: ["d4", "c3", "e3"], note: "triangle; Slav lines use c4 with Nc3 instead of c3" },
        { piece: "knights", squares: ["f3", "d2"], note: "Nf3 then Nb1-d2 (Nc3 in Slav/Jobava-style lines)" },
        { piece: "bishops", squares: ["f4", "d3"], note: "Bf4 outside the chain before e3; Bd3 or Be2" },
        { piece: "king", squares: ["g1"], note: "castle short once f1 is free" },
      ],
      moveOrder: ["d4", "Nf3", "Bf4", "e3", "Nbd2", "c3", "Bd3", "O-O"],
      fallback: "If Black plays a move not in the tree, continue the London move list or the pattern cue; the engine-first rule still picks among London candidates.",
    },
    teachingOrder: {
      rule: "Own-game frequency of Black's first reply first, then generic weight, then authored order. Required 365chess variation order is preserved inside the trie (all Black branches at a node are edges).",
      families: teaching,
      ownGames: own,
      sampleNote: "Own counts are from the 10-game coach pack; small sample, not a population estimate.",
    },
    middlegameEntry: {
      stopRule: `A leaf is a White node with no replies: after White's move on plies >= ${STOP_MIN_PLIES} (move 11) when no required variation continues on that branch, or plies >= ${STOP_EXT_MAX_PLIES} for extension play; required variation lines may continue past ${STOP_EXT_MAX_PLIES} (hard bound 40 plies). Every leaf links one middlegamePlan card.`,
      planCount: MIDDLEGAME_PLANS.length,
      plans: MIDDLEGAME_PLANS,
      source: MIDDLEGAME_SOURCE,
    },
    patternsFile: "patterns.json",
    compactFiles: { tree: "compact/tree.json", patterns: "compact/patterns.json", format: "london-next-compact/1" },
    sideLessonPolicy:
      "Side lessons are taught alternatives only: cards in sideLessons[] attach to a shared main node (attachNode) and show an alternative White move, why and engine cost; Jobava London lines live in sideFamilies[] as a separate 2.Nc3 side family. The alternative move is accepted as correct ONLY inside the side lesson/Jobava drill, never in the main recall of the shared node. Main node.correct stays the single main answer.",
    nodeIdPolicy:
      "Node ids reuse the current app/content/london/tree.json id when the node positionKey matches; new ids are x-<8 hex of positionKey>; side-lesson node ids are sj-*. Aliases are not nodes. This output is written only under app/content/london/next/.",
    idDiff: {
      keptFromCurrent: keptIds.length,
      newIds: newOnlyIds.length,
      removedFromCurrent: removedOldIds.length,
      sameIdMoveChanged: movedSameId,
      removedIds: removedOldIds,
      newIdSample: newOnlyIds.slice(0, 20),
    },
    root: rootNode.id,
    families: familiesOut,
    nodes: nodesOut,
    legacyLines,
    coverage,
    sideLessons,
    sideFamilies,
  };

  const patternsDoc = {
    schema: 1,
    contentId: "london-system-white-next-patterns",
    title: "London patterns (next): 15 cards for the 365chess + lichess London tree",
    source: NEXT_PATTERNS_SOURCE,
    licence: SOURCE.licence,
    generator: "app/content/scripts/build-london-next.mjs",
    generatedAt: tree.generatedAt,
    treeFile: "tree.json",
    counts: { patterns: patternsDocCards.length, nodesAssigned: nodes.length },
    patterns: patternsDocCards,
  };

  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(TREE_OUT, `${JSON.stringify(tree, null, 2)}\n`, "utf8");
  await writeFile(PATTERNS_OUT, `${JSON.stringify(patternsDoc, null, 2)}\n`, "utf8");

  // compact build (decode contract: lib/london-compact.mjs + NEXT.md)
  const compact = encodeCompact(tree, patternsDoc);
  const compactTreeStr = `${JSON.stringify(compact.tree)}\n`;
  const compactPatternsStr = `${JSON.stringify(compact.patterns)}\n`;
  await mkdir(COMPACT_DIR, { recursive: true });
  await writeFile(COMPACT_TREE_OUT, compactTreeStr, "utf8");
  await writeFile(COMPACT_PATTERNS_OUT, compactPatternsStr, "utf8");
  const fullGz = gzipSync(await readFile(TREE_OUT), { level: 9 }).length + gzipSync(await readFile(PATTERNS_OUT), { level: 9 }).length;
  const compactGz = gzipSync(Buffer.from(compactTreeStr), { level: 9 }).length + gzipSync(Buffer.from(compactPatternsStr), { level: 9 }).length;
  const compactBr = brotliCompressSync(Buffer.from(compactTreeStr)).length + brotliCompressSync(Buffer.from(compactPatternsStr)).length;
  const compactRaw = Buffer.byteLength(compactTreeStr) + Buffer.byteLength(compactPatternsStr);

  console.log(`[next] Engine ${ENGINE_LABEL}, MultiPV ${MPV}, depth ${D_EARLY}/${D_LATE}, tolerance ${TOLERANCE}, hard cap ${HARD_CAP}${dry ? " (DRY)" : ""}`);
  console.log(`[next] nodes ${counts.nodes}, edges ${counts.edges}, leaves ${counts.leaves}, families ${counts.families}, patterns ${counts.patterns}, legacy ${counts.legacyLinesMapped}, maxPlies ${counts.maxPlies}, deepestLeaf ${counts.deepestLeafPlies}`);
  console.log(`[next] depth18 ${counts.depth18}, depth14 ${counts.depth14}; aligned ${counts.engineAligned}, londonChoice ${counts.londonChoice}, exception ${counts.exception}`);
  console.log(`[next] coverage total ${counts.coverage.total}: exact ${counts.coverage.exact}, transposition ${counts.coverage.transposition}, side-lesson ${counts.coverage.sideLesson}, missing ${counts.coverage.missing}`);
  console.log(`[next] sideLessons ${sideLessons.length}, sideFamilies ${sideFamilies.length} (nodes ${counts.sideLessonNodes})`);
  console.log(`[next] ids kept ${counts.ids.kept}, new ${counts.ids.new}, removedFromCurrent ${counts.ids.removedFromCurrent}, sameIdMoveChanged ${counts.ids.sameIdMoveChanged}`);
  console.log(`[next] root: engine best ${rootNode.engine.bestMove} ${rootNode.engine.bestCp}, d4 ${rootNode.engine.playedCp}, loss ${rootNode.engine.lossCp}, depth ${rootNode.engine.depth}`);
  console.log(`[next] patterns: ${patternsDocCards.map((p) => `${p.id}:${p.nodeCount}`).join(" ")}`);
  console.log(`[next] middlegame plans: ${[...usedMgs].join(", ")}`);
  const lc = counts.londonChoiceCosts;
  if (lc.length) console.log(`[next] London choices (>15..35): ${lc.map((x) => `${x.id}:${x.move}(+${x.lossCp} vs ${x.engineBest})`).join("; ")}`);
  const ex = counts.exceptionNodes;
  if (ex.length) {
    console.log(`[next] EXCEPTIONS (engine move taught, London move over cap): ${ex.map((x) => `${x.id}: taught ${x.taughtMove}; London ${x.londonMove} +${x.londonMoveLossCp}`).join("; ")}`);
  }
  if (sideLessons.length) console.log(`[next] sideLessons cards: ${sideLessons.map((s) => `${s.id}@${s.attachNode}:${s.alternativeMove}(+${s.engine.lossCp})`).join("; ")}`);
  if (sideFamilies.length) console.log(`[next] sideFamilies: ${sideFamilies.map((f) => `${f.id} nodes=${f.counts.nodes} lines=${f.variations.filter((v) => v.reachable).length}/${f.variations.length}`).join("; ")}`);
  const miss = coverage.filter((c) => c.status === "missing");
  if (miss.length) {
    console.log(`[next] MISSING variations (${miss.length}):`);
    for (const m of miss) console.log(`  - ${m.id} [${m.source}] matched ${m.matchedPlies}/${m.totalPlies}: ${m.reason}`);
  }
  const tp = coverage.filter((c) => c.status === "transposition");
  if (tp.length) console.log(`[next] transposition variations (${tp.length}): ${tp.map((c) => c.id).join(", ")}`);
  console.log(`[next] wrote ${path.relative(process.cwd(), TREE_OUT)} + ${path.relative(process.cwd(), PATTERNS_OUT)} (gzip total ${fullGz})`);
  console.log(`[next] compact wrote ${path.relative(process.cwd(), COMPACT_TREE_OUT)} + ${path.relative(process.cwd(), COMPACT_PATTERNS_OUT)}: raw ${compactRaw}, gzip ${compactGz}, brotli ${compactBr}${compactGz <= 40960 ? " (<= 40960 gzip target OK)" : " (ABOVE 40960 gzip target!)"}`);
  if (compactGz > 40960) process.exitCode = 3;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
