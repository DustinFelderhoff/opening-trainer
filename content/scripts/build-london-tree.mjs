// Builds app/content/london/tree.json + patterns.json.
//
// Model (2026-12-23 rebuild):
//  - One London-style setup for White, but at every White-to-move node the
//    recommended move is ENGINE-BEST (Stockfish 17.1 lite-single, MultiPV 6).
//    A book/London-system move kept from the authored routes may replace the
//    engine's first choice ONLY when it is within 15 cp of it (book preference
//    among ties); otherwise the engine's first move is taught and labelled
//    chosenBy:"engine".
//  - Root ply 1 is the repertoire commitment 1.d4 (London) and is exempt from
//    the 15 cp replacement rule; its engine numbers (best move + d4 eval/loss)
//    are still recorded.
//  - Depth: 18 for the first 10 plies of every route (nodes with path length
//    <= 10), 14 for deeper nodes. Fixed depth; cache .cache/london-tree-v2.json.
//  - Every node stores the selected move's White-POV eval (engine.playedCp)
//    and the top 3 plausible wrong White moves (alternatives: san, evalCp,
//    lossCp) for the miss message ("that move is worth -0.6; the best is Bf4").
//  - Every node references one pattern id (lib/london-patterns.mjs); pattern
//    member lists, example FENs and counts are written to patterns.json.
//
// Usage (from app/content):
//   node scripts/build-london-tree.mjs [--refresh]

import { readFile, writeFile, mkdir, access } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Chess } from "chess.js";
import { Engine, ENGINE_LABEL } from "./lib/engine.mjs";
import { GATE_CLAMP_CP } from "./lib/checkpoint-gate.mjs";
import {
  NODES,
  SYSTEM,
  FAMILIES,
  SOURCE,
  FIRST_MOVE_GENERIC_WEIGHT,
} from "./lib/london-tree.mjs";
import { PATTERNS, PATTERNS_SOURCE, PATTERN_IDS } from "./lib/london-patterns.mjs";
import { readRepertoire } from "./lib/opening-repertoire.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_ROOT = path.resolve(HERE, "..");
const REPO_ROOT = path.resolve(CONTENT_ROOT, "../..");
const CACHE_FILE = path.join(CONTENT_ROOT, ".cache", "london-tree-v2.json");
const OUT_FILE = path.join(CONTENT_ROOT, "london", "tree.json");
const PATTERNS_OUT = path.join(CONTENT_ROOT, "london", "patterns.json");
const REPERTOIRE_FILE = path.join(REPO_ROOT, "app/src/data/repertoire.json");
const COACH_REPORT_FILE = path.join(REPO_ROOT, "work/coach/london-replies.md");

// Personal game data lives outside app/; take its directory from LONDON_GAMES_DIR
// or the project-level data/games/config.json profile, never as a hard-coded name.
async function personalGamesPath(name) {
  if (process.env.LONDON_GAMES_DIR) {
    return path.join(path.resolve(process.env.LONDON_GAMES_DIR), name);
  }
  try {
    const config = JSON.parse(
      await readFile(path.join(REPO_ROOT, "data/games/config.json"), "utf8"),
    );
    const profile =
      typeof config?.username === "string" ? config.username.trim() : "";
    if (!profile) return null;
    return path.join(REPO_ROOT, "data/games", profile, name);
  } catch {
    return null;
  }
}

const TOLERANCE_CP = 15;
const BOOK_PREFERENCE_CP = 15;
const DEPTH_EARLY = 18;
const DEPTH_LATE = 14;
const EARLY_MAX_PATH = 10; // path length before White's move: <=10 covers the first 10 plies + White's 6th move
const MULTIPV = 6;
const CACHE_VERSION = `${ENGINE_LABEL}|mpv${MULTIPV}|v2`;

const PIECE_NAME = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

function fail(message) {
  console.error(`build-london-tree: ${message}`);
  process.exit(1);
}
async function exists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}
function clamp(v) {
  return Math.max(-GATE_CLAMP_CP, Math.min(GATE_CLAMP_CP, v));
}
function depthFor(pathLen) {
  return pathLen <= EARLY_MAX_PATH ? DEPTH_EARLY : DEPTH_LATE;
}
/** White-POV cp from a UCI score when White is to move. */
function whiteScoreCp(score) {
  if (!score) return 0;
  if (score.type === "mate") return score.value > 0 ? GATE_CLAMP_CP : -GATE_CLAMP_CP;
  return clamp(score.value);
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
      if (!mv) throw new Error("no move returned");
    } catch (error) {
      fail(`illegal SAN "${san}" in [${moves.join(" ")}]: ${error?.message ?? error}`);
    }
  }
  return c;
}
function uciToSan(fen, uci) {
  const c = new Chess(fen);
  const mv = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.slice(4) || undefined });
  return mv ? { san: mv.san, uci: mv.from + mv.to + (mv.promotion ?? ""), verbose: mv } : null;
}
function pvSan(fen, pvUci, limit) {
  const c = new Chess(fen);
  const out = [];
  for (const uci of pvUci.slice(0, limit)) {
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

class Store {
  constructor() {
    this.map = new Map();
    this.dirty = false;
    this.sinceFlush = 0;
    this.engine = null;
    this.searches = 0;
  }
  key(depth, fen) {
    return `${depth}|${fen}`;
  }
  async load(refresh) {
    if (refresh) return this;
    try {
      const data = JSON.parse(await readFile(CACHE_FILE, "utf8"));
      if (data?.version === CACHE_VERSION && data?.results && typeof data.results === "object") {
        for (const [k, lines] of Object.entries(data.results)) {
          if (Array.isArray(lines) && lines.length) this.map.set(k, lines);
        }
      }
    } catch {
      // no cache yet
    }
    return this;
  }
  async get(depth, fen) {
    const k = this.key(depth, fen);
    const hit = this.map.get(k);
    if (hit) return hit;
    if (!this.engine) {
      this.engine = new Engine();
      await this.engine.start();
    }
    const r = await this.engine.analyse(fen, { depth, multipv: MULTIPV, timeoutMs: 180000 });
    if (!r.lines.length) throw new Error(`engine returned no lines for ${fen}`);
    const lines = r.lines.map((l) => ({
      multipv: l.multipv,
      uci: l.pvUci[0],
      score: { type: l.score.type, value: l.score.value },
      pv: l.pvUci.slice(0, 5),
    }));
    this.map.set(k, lines);
    this.dirty = true;
    this.searches += 1;
    this.sinceFlush += 1;
    if (this.sinceFlush >= 8) await this.flush();
    return lines;
  }
  /** One MultiPV-1 search after a specific move (only when the authored move is outside top 6). */
  async single(depth, fen) {
    const k = `single|${depth}|${fen}`;
    const hit = this.map.get(k);
    if (hit) return hit;
    if (!this.engine) {
      this.engine = new Engine();
      await this.engine.start();
    }
    const r = await this.engine.analyse(fen, { depth, multipv: 1, timeoutMs: 180000 });
    const l = r.lines[0];
    const out = [{ multipv: 1, uci: r.bestMoveUci ?? l.pvUci[0], score: { type: l.score.type, value: l.score.value }, pv: (l.pvUci ?? []).slice(0, 5) }];
    this.map.set(k, out);
    this.dirty = true;
    this.sinceFlush += 1;
    if (this.sinceFlush >= 8) await this.flush();
    return out;
  }
  async flush() {
    if (!this.dirty) return;
    await mkdir(path.dirname(CACHE_FILE), { recursive: true });
    const results = {};
    for (const k of [...this.map.keys()].sort()) results[k] = this.map.get(k);
    await writeFile(
      CACHE_FILE,
      `${JSON.stringify({ version: CACHE_VERSION, note: "Stockfish MultiPV 6 (and single) evals keyed depth|FEN, side-to-move POV. Generated by scripts/build-london-tree.mjs.", results })}\n`,
      "utf8",
    );
    this.dirty = false;
    this.sinceFlush = 0;
  }
  async close() {
    await this.flush();
    if (this.engine) {
      await this.engine.close();
      this.engine = null;
    }
  }
}

/** Map a Stockfish line list to White-POV candidates for a White-to-move position. */
function candidatesFrom(fen, storeLines) {
  const cands = [];
  for (const l of storeLines) {
    const info = uciToSan(fen, l.uci);
    if (!info) continue;
    cands.push({
      san: info.san,
      uci: info.uci,
      cp: whiteScoreCp(l.score),
      pvSan: pvSan(fen, l.pv ?? [l.uci], 4),
      verbose: info.verbose,
    });
  }
  return cands;
}

/** Infer a plan tag for auto-selected moves (used for pattern assignment and prompts). */
function inferPlan(san, verbose) {
  if (!verbose) return "develop";
  if (verbose.flags.includes("k") || verbose.flags.includes("q") || san === "O-O" || san === "O-O-O") return "castle";
  if (san === "h3") return "prophylaxis";
  if (san === "Ne5") return "central-knight";
  if (san === "Bg3") return "retreat-bishop";
  if (verbose.flags.includes("e")) return "capture";
  if (verbose.piece === "p") {
    if (san === "e3" || san === "c3") return "pawn-triangle";
    if (san === "d5" || san === "e4") return "space";
    if (san === "d4") return "centre";
    return "pawn-move";
  }
  if (verbose.piece === "n") return "develop-knight";
  if (verbose.piece === "b") return san.startsWith("Bd3") || san === "Bd3" ? "develop-bishop" : "develop-bishop";
  if (verbose.piece === "r" || verbose.piece === "q") return "develop";
  return "develop";
}

/** Pattern assignment (deterministic, one pattern per node). */
function classifyPattern(n) {
  if (!PATTERN_IDS.has("pat-london-setup")) fail("patterns module broken");
  const mv = n.correct;
  if (n.id === "root") return "pat-london-setup";
  if (n.path.includes("Bh6")) return "pat-minor-harassment";
  if (["Bf5", "Bg4", "Nh5"].includes(n.lastBlackMove)) return "pat-minor-harassment";
  if (n.lastBlackMove === "c5") return "pat-c5-break";
  if (mv.includes("x") || ["win-piece", "win-pawn", "capture"].includes(n.plan)) return "pat-loose-piece";
  if (n.plan === "retreat-bishop" || mv === "Bg3") return "pat-bishop-retreat";
  if (mv === "Ne5" || n.plan === "central-knight") return "pat-ne5-outpost";
  if (n.plan === "castle" || mv.startsWith("O-O")) return "pat-castling";
  if (mv === "h3" || n.plan === "prophylaxis") return "pat-h3-prophylaxis";
  if (mv === "Bf4") return "pat-bishop-f4";
  if (mv === "Bd3") return "pat-bishop-d3";
  if (["space", "centre"].includes(n.plan) || ["d5", "e4", "c4"].includes(mv)) return "pat-open-centre";
  if (["recapture", "pawn-triangle", "support-d4"].includes(n.plan) || ["e3", "c3"].includes(mv)) return "pat-pawn-triangle";
  if (
    n.plan === "develop-knight" ||
    (n.plan === "meet-check" && mv.startsWith("N")) ||
    ["Nf3", "Nbd2", "Nc3"].includes(mv)
  ) {
    return "pat-knights";
  }
  if (n.plan === "meet-check") return "pat-pawn-triangle";
  if (n.textSource === "engine" || n.chosenBy === "engine") return "pat-engine-deviation";
  if (mv.startsWith("B")) return "pat-bishop-f4";
  return "pat-london-setup";
}

function fmtEval(cp) {
  return `${cp >= 0 ? "+" : "-"}${(Math.abs(cp) / 100).toFixed(2)}`;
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

function generatedWhy(n, pattern, candidates) {
  const engine = n.engine;
  const cand = candidates.find((c) => c.san === n.correct);
  const cont = (cand?.pvSan ?? []).slice(1, 4).join(" ");
  const contText = cont ? `; line continues ${cont}` : "";
  const desc = describeMove(cand?.verbose, n.correct);
  return `Stockfish first choice at depth ${engine.depth} (${fmtEval(engine.playedCp)} for White${contText}): ${n.correct} ${desc} - ${pattern.idea}.`;
}

async function main() {
  const refresh = process.argv.includes("--refresh");
  const store = await new Store().load(refresh);

  const byKey = new Map(); // positionKey -> node
  const authored = new Map(); // authored row id -> { canonical, alias? } | null (dropped)
  const nodes = []; // canonical nodes, creation order
  const dropped = [];

  async function analysePosition(fen, depth) {
    const lines = await store.get(depth, fen);
    return candidatesFrom(fen, lines.filter((l) => !l.uci?.startsWith?.("single|")));
  }

  try {
    for (const row of NODES) {
      if (!Array.isArray(row) || row.length !== 7) fail(`node row must have 7 fields: ${JSON.stringify(row)}`);
      const [id, parentId, black, authoredMove, authoredPlan, authoredPrompt, authoredWhy] = row;
      if (typeof authoredPrompt !== "string" || !authoredPrompt.trim() || /[\r\n]/.test(authoredPrompt)) fail(`node ${id}: prompt must be non-empty single line`);
      if (typeof authoredWhy !== "string" || authoredWhy.trim().length < 20) fail(`node ${id}: why missing/short`);

      let path;
      let parentNode = null;
      if (parentId === null) {
        path = [];
      } else {
        const pMap = authored.get(parentId);
        if (!pMap || !pMap.canonical) {
          dropped.push({ id, reason: `parent ${parentId} dropped` });
          authored.set(id, null);
          continue;
        }
        parentNode = nodes.find((n) => n.id === pMap.canonical);
        if (!parentNode) {
          dropped.push({ id, reason: `parent node ${pMap.canonical} missing` });
          authored.set(id, null);
          continue;
        }
        if (typeof black !== "string" || !black.trim()) {
          dropped.push({ id, reason: "missing black move" });
          authored.set(id, null);
          continue;
        }
        const afterParent = replay([...parentNode.path, parentNode.correct]);
        if (!afterParent.moves().includes(black)) {
          dropped.push({ id, reason: `Black reply ${black} illegal after ${parentNode.correct}` });
          authored.set(id, null);
          continue;
        }
        path = [...parentNode.path, parentNode.correct, black];
      }

      const position = replay(path);
      const fen = position.fen();
      const key = positionKey(position);
      const existing = byKey.get(key);
      if (existing) {
        // Transposition: point the authored row at the canonical node; do not
        // ask this position for a second move.
        if (path.length !== existing.path.length || path.some((m, i) => m !== existing.path[i])) {
          existing.aliases.push({ path, lastBlackMove: path.length ? path[path.length - 1] : null, fromId: id });
        }
        authored.set(id, { canonical: existing.id, alias: true });
        if (parentNode && !parentNode.replies.some((r) => r.child === existing.id && r.san === black)) {
          parentNode.replies.push({ san: black, child: existing.id });
        }
        continue;
      }

      const depth = depthFor(path.length);
      const candidates = await analysePosition(fen, depth);
      if (!candidates.length) fail(`no legal candidates for ${id} (${fen})`);
      const best = candidates[0];
      const bestCp = best.cp;

      let chosen = null;
      let chosenCp = null;
      let chosenBy = "engine";
      let chosenVerbose = null;
      let chosenCand = null;

      if (id === "root") {
        // Repertoire commitment: White plays the London 1.d4.
        chosen = "d4";
        chosenBy = "repertoire-root";
        chosenCand = candidates.find((c) => c.san === "d4") ?? null;
        if (chosenCand) {
          chosenCp = chosenCand.cp;
          chosenVerbose = chosenCand.verbose;
        } else {
          const c = new Chess(fen);
          const mv = c.move("d4");
          const single = await store.single(depth, c.fen());
          chosenCp = -whiteScoreCp(single[0].score); // after White's move Black is to move
          chosenVerbose = mv;
          chosenCand = { san: "d4", uci: mv.from + mv.to, cp: chosenCp, pvSan: ["d4"], verbose: mv };
        }
      } else {
        const moveLegal = (() => {
          try {
            const c = new Chess(fen);
            return c.moves().includes(authoredMove);
          } catch {
            return false;
          }
        })();
        // Book preference among engine ties: keep the authored London move only
        // when the engine itself lists it within MultiPV and it is within 15 cp.
        const authoredCand = moveLegal ? candidates.find((c) => c.san === authoredMove) ?? null : null;
        const authoredCp = authoredCand ? authoredCand.cp : null;
        const keepAuthored = Boolean(authoredCand) && bestCp - authoredCp <= BOOK_PREFERENCE_CP;
        if (keepAuthored) {
          chosen = authoredMove;
          chosenCp = authoredCp;
          chosenVerbose = authoredCand.verbose;
          chosenCand = authoredCand;
          chosenBy = authoredMove === best.san ? "engine" : "london-book";
        } else {
          chosen = best.san;
          chosenCp = best.cp;
          chosenVerbose = best.verbose;
          chosenCand = best;
          chosenBy = "engine";
        }
      }
      if (chosenCp === null || !chosenCand || !chosenVerbose) fail(`could not evaluate chosen move at ${id}`);
      const lossCp = Math.max(0, bestCp - chosenCp);
      const chosenIsEngineBest = chosen === best.san;

      // Plausible wrong White moves: top candidates excluding chosen and the engine best.
      const alternatives = [];
      for (const c of candidates) {
        if (c.san === chosen || c.san === best.san) continue;
        if (bestCp - c.cp <= 0) continue; // not a wrong move: tied with best
        if (alternatives.some((a) => a.san === c.san)) continue;
        alternatives.push({
          san: c.san,
          uci: c.uci,
          evalCp: c.cp,
          lossCp: Math.max(0, bestCp - c.cp),
        });
        if (alternatives.length === 3) break;
      }

      const node = {
        id,
        parent: parentNode ? parentNode.id : null,
        path,
        lastBlackMove: path.length ? path[path.length - 1] : null,
        positionKey: key,
        fen,
        correct: chosen,
        correctUci: chosenCand.uci,
        plan: chosen === authoredMove ? authoredPlan : inferPlan(chosen, chosenVerbose),
        authoredMove,
        chosenBy,
        textSource: chosen === authoredMove ? "authored" : "engine",
        prompt: authoredPrompt,
        why: authoredWhy,
        engine: {
          engine: ENGINE_LABEL,
          depth,
          multiPv: MULTIPV,
          toleranceCp: TOLERANCE_CP,
          bestMove: best.san,
          bestMoveUci: best.uci,
          bestCp,
          playedCp: chosenCp,
          lossCp,
          pass: lossCp <= TOLERANCE_CP,
          chosenIsEngineBest,
          chosenBy,
          rootCommitment: id === "root",
        },
        alternatives,
        replies: [],
        aliases: [],
        families: [],
        pattern: null,
        afterFen: null,
      };
      // after position for later reference (not stored in JSON except maybe not needed)
      const afterBoard = new Chess(fen);
      afterBoard.move(chosen);
      node.afterFen = afterBoard.fen();

      byKey.set(key, node);
      nodes.push(node);
      authored.set(id, { canonical: node.id, alias: false });
      if (parentNode) parentNode.replies.push({ san: black, child: node.id });
    }
  } finally {
    await store.flush();
    await store.close();
  }

  // ---- root / reachability ----
  const rootNode = nodes.find((n) => n.parent === null);
  if (!rootNode) fail("no root node");
  for (const n of nodes) {
    if (n !== rootNode && !n.parent) fail(`node ${n.id} has no parent`);
  }
  const reachable = new Set();
  {
    const stack = [rootNode.id];
    while (stack.length) {
      const id = stack.pop();
      if (reachable.has(id)) continue;
      reachable.add(id);
      const n = nodes.find((x) => x.id === id);
      for (const r of n.replies) stack.push(r.child);
    }
  }
  for (const n of nodes) if (!reachable.has(n.id)) fail(`node ${n.id} is not reachable from root`);

  // ---- families ----
  const fams = [];
  for (const fam of FAMILIES) {
    const edge = rootNode.replies.find((r) => r.san === fam.firstMove);
    if (!edge) {
      dropped.push({ id: `family:${fam.id}`, reason: "root reply missing" });
      continue;
    }
    const set = new Set();
    const st = [edge.child];
    while (st.length) {
      const id = st.pop();
      if (set.has(id)) continue;
      set.add(id);
      const n = nodes.find((x) => x.id === id);
      for (const r of n.replies) st.push(r.child);
    }
    fams.push({ ...fam, rootNode: edge.child, nodes: [...set] });
  }
  for (const n of nodes) n.families = fams.filter((f) => f.nodes.includes(n.id)).map((f) => f.id);

  // ---- patterns ----
  for (const n of nodes) {
    n.pattern = classifyPattern(n);
    if (!PATTERN_IDS.has(n.pattern)) fail(`node ${n.id}: unknown pattern ${n.pattern}`);
  }
  const patternCards = [];
  for (const p of PATTERNS) {
    const members = nodes.filter((n) => n.pattern === p.id);
    if (!members.length) {
      dropped.push({ id: `pattern:${p.id}`, reason: "pattern has no member nodes" });
      continue;
    }
    const example = members.find((n) => n.id !== "root") ?? members[0];
    patternCards.push({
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
  const usedIds = new Set(patternCards.map((p) => p.id));
  for (const n of nodes) if (!usedIds.has(n.pattern)) fail(`node ${n.id}: pattern ${n.pattern} missing from cards`);

  // ---- generated text for engine-selected nodes (pattern idea + engine facts) ----
  for (const n of nodes) {
    if (n.id === "root") continue;
    if (n.textSource === "authored") continue;
    const pattern = patternCards.find((p) => p.id === n.pattern);
    const depth = n.engine.depth;
    const lines = store.map.get(store.key(depth, n.fen)) ?? [];
    // rebuild candidate info (pv + verbose) for the why sentence
    const cands = candidatesFrom(n.fen, lines);
    let cand = cands.find((c) => c.san === n.correct);
    if (!cand) {
      const c = new Chess(n.fen);
      const mv = c.move(n.correct);
      cand = { san: n.correct, uci: mv.from + mv.to + (mv.promotion ?? ""), cp: n.engine.playedCp, pvSan: [n.correct], verbose: mv };
    }
    const cont = (cand.pvSan ?? []).slice(1, 4).join(" ");
    const contText = cont ? `; line continues ${cont}` : "";
    n.prompt =
      pattern.id === "pat-engine-deviation"
        ? pattern.cue
        : `Engine check: find the move Stockfish prefers here - the routine London move is not its first choice in this position.`;
    n.why = `Engine says: Stockfish first choice at depth ${n.engine.depth} (${fmtEval(n.engine.playedCp)} for White${contText}): ${n.correct} ${describeMove(cand.verbose, n.correct)}. It replaces the routine London move here; pattern: ${pattern.name}.`;
    n.plan = n.plan;
  }

  // ---- own-game counts ----
  let own = null;
  const ownGamesFile = await personalGamesPath("games.json");
  const coachJsonFile = await personalGamesPath("london-replies.json");
  try {
    if (!ownGamesFile) throw new Error("personal games directory unavailable");
    const games = JSON.parse(await readFile(ownGamesFile, "utf8")).games ?? [];
    const first = {};
    const vsBf4 = {};
    let whiteGames = 0;
    let london = 0;
    for (const g of games) {
      if (g.userColor !== "white") continue;
      whiteGames += 1;
      const c = new Chess();
      try {
        c.loadPgn(String(g.pgn).replace(/\{[^}]*\}/g, " "));
      } catch {
        continue;
      }
      const sans = c.history();
      if (sans[0] !== "d4") continue;
      const bf4 = sans.findIndex((s, i) => i % 2 === 0 && s === "Bf4");
      if (bf4 === -1) continue;
      london += 1;
      if (sans[1]) first[sans[1]] = (first[sans[1]] ?? 0) + 1;
      if (sans[bf4 + 1]) vsBf4[sans[bf4 + 1]] = (vsBf4[sans[bf4 + 1]] ?? 0) + 1;
    }
    const coach = {
      report: (await exists(COACH_REPORT_FILE)) ? "work/coach/london-replies.md (game-coach, 2026-12-23)" : null,
      json: coachJsonFile && (await exists(coachJsonFile)) ? "coach pack london-replies.json" : null,
      note:
        "Parallel game-coach report over the same 10 White London games. Its first-reply frequencies agree with these own counts (d5 6/10; c6, d6, g6, Nf6 1/10 each). It recommends 2.Bf4 immediately; this tree is engine-first and keeps 2.Nf3 only where the engine's first move at depth 18 (or a move within 15 cp of it) is Nf3 - see tree.nodes[first reply].engine and rootDecision.",
    };
    own = {
      source: "learner's own Chess.com games (coach pack 2026-12-20)",
      sampleWhiteGames: whiteGames,
      sampleWhiteLondonGames: london,
      firstReplyCounts: first,
      vsBf4Counts: vsBf4,
      coachCrossCheck: coach,
    };
  } catch {
    own = null;
  }

  // ---- teaching order ----
  const teaching = fams.map((f, index) => ({
    id: f.id,
    firstMove: f.firstMove,
    ownCount: own?.firstReplyCounts?.[f.firstMove] ?? 0,
    genericWeight: FIRST_MOVE_GENERIC_WEIGHT[f.firstMove] ?? 0,
    authoredIndex: index,
  }));
  teaching.sort((a, b) => b.ownCount - a.ownCount || b.genericWeight - a.genericWeight || a.authoredIndex - b.authoredIndex);
  teaching.forEach((t, i) => {
    t.order = i + 1;
    const fam = fams.find((f) => f.id === t.id);
    fam.teachingOrder = i + 1;
    fam.ownCount = t.ownCount;
  });

  // ---- legacy mapping ----
  const legacy = [];
  try {
    const lines = (await readRepertoire(REPERTOIRE_FILE)).filter(
      (l) => l.group === "London System",
    );
    for (const line of lines) {
      const moves = line.moves;
      let best = null;
      for (const node of nodes) {
        const seq = [...node.path, node.correct];
        let cp = 0;
        while (cp < moves.length && cp < seq.length && moves[cp] === seq[cp]) cp += 1;
        const pathInLine = node.path.length <= moves.length && node.path.every((m, i) => m === moves[i]);
        if (!pathInLine) continue;
        const moveMatches = moves[node.path.length] === node.correct;
        const score = cp;
        const cand = { node, cp, moveMatches, seq };
        if (
          !best ||
          cand.cp > best.cp ||
          (cand.cp === best.cp && cand.moveMatches && !best.moveMatches) ||
          (cand.cp === best.cp && cand.moveMatches === best.moveMatches && node.path.length > best.node.path.length)
        ) {
          best = cand;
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
      legacy.push({
        lineId: line.id,
        name: line.name,
        eco: line.eco,
        moves,
        mappedTo: node.id,
        matchedPlies: cp,
        legacyPlies: moves.length,
        relation,
        referenceOnly: true,
      });
    }
  } catch (error) {
    if (String(error?.message ?? error).includes("ENOENT")) console.warn("warning: repertoire.json missing; legacyLines empty");
    else throw error;
  }

  // ---- assemble ----
  const failing = nodes.filter((n) => !n.engine.pass && n.id !== "root");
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
      replies: n.replies,
      terminal: n.replies.length === 0,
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
    nodeCount: f.nodes.length,
    nodes: f.nodes,
  }));
  const rootEngine = nodesOut[rootNode.id].engine;
  const rootDecision = {
    movePlayed: "d4",
    reason: rootEngine.lossCp <= TOLERANCE_CP
      ? `Repertoire commitment 1.d4; it is also within the ${TOLERANCE_CP} cp rule (loss ${rootEngine.lossCp} cp vs ${rootEngine.bestMove}). All later White decisions are engine-first under the same rule.`
      : `Repertoire commitment 1.d4, exempt from the ${TOLERANCE_CP} cp move-replacement rule because playing anything else is not the London; all later White decisions are engine-first under the rule.`,
    engineBestMove: rootEngine.bestMove,
    engineBestCp: rootEngine.bestCp,
    d4Cp: rootEngine.playedCp,
    d4LossCp: rootEngine.lossCp,
    depth: rootEngine.depth,
    withinTolerance: rootEngine.lossCp <= TOLERANCE_CP,
    confirm: "[CONFIRM: 1.d4 fixed as the London commitment; the engine prefers 1.e4 by a margin recorded in rootDecision. Teaching 1.e4 instead would no longer be the London.]",
  };

  const counts = {
    nodes: nodes.length,
    edges: nodes.reduce((s, n) => s + n.replies.length, 0),
    families: fams.length,
    aliases: nodes.reduce((s, n) => s + n.aliases.length, 0),
    terminalNodes: nodes.filter((n) => n.replies.length === 0).length,
    maxPlies: Math.max(...nodes.map((n) => n.path.length + 1)),
    legacyLinesMapped: legacy.length,
    patterns: patternCards.length,
    failingNodes: failing.length,
    engineBestChosen: nodes.filter((n) => n.engine.chosenIsEngineBest && n.id !== "root").length,
    rootFixed: 1,
    bookMovesKept: nodes.filter((n) => n.engine.chosenBy === "london-book").length,
    engineSelectedMoves: nodes.filter((n) => n.chosenBy === "engine").length,
    nodesAtDepth18: nodes.filter((n) => n.engine.depth === DEPTH_EARLY).length,
    nodesAtDepth14: nodes.filter((n) => n.engine.depth === DEPTH_LATE).length,
    generatedText: nodes.filter((n) => n.textSource === "engine" && n.id !== "root").length,
    authoredText: nodes.filter((n) => n.textSource === "authored").length,
    droppedAuthoredRows: dropped.length,
  };

  const tree = {
    schema: 1,
    contentId: SOURCE.id,
    title: SOURCE.title,
    source: SOURCE.source,
    licence: SOURCE.licence,
    generator: "app/content/scripts/build-london-tree.mjs",
    generatedAt: new Date().toISOString(),
    engine: {
      engine: ENGINE_LABEL,
      depthEarly: DEPTH_EARLY,
      depthLate: DEPTH_LATE,
      earlyPliesRule: `depth ${DEPTH_EARLY} for nodes with path length <= ${EARLY_MAX_PATH} (first 10 plies of every route and White's 6th move); depth ${DEPTH_LATE} for deeper nodes`,
      multiPv: MULTIPV,
      toleranceCp: TOLERANCE_CP,
      bookPreferenceCp: BOOK_PREFERENCE_CP,
      scoreConvention:
        "White POV cp clamped to +/-1000. MultiPV lines give each candidate move's White-POV eval (bestCp / playedCp / alternatives[].evalCp); lossCp = max(0, bestCp - evalCp); pass = lossCp <= 15. Mate = +/-1000 for White.",
      policy:
        "At every White node the recommended move is the engine's first choice at the node's fixed depth, unless the authored London/book move is within 15 cp of it (book preference among ties). Root ply 1 is the London commitment 1.d4 and is exempt from replacement (numbers recorded in rootDecision). Where the engine's move is not a London-system move, it is still the single taught move and chosenBy is 'engine'.",
      missMessage:
        "Use node.engine.playedCp / node.engine.bestCp for the recommended move and node.alternatives[] (top 3 other plausible White moves, excluding the engine best) for 'that move is worth <evalCp>; the best is <bestMove> (<playedCp>)'.",
    },
    counts,
    rootDecision,
    system: SYSTEM,
    teachingOrder: {
      rule: "Most frequent Black first reply in the learner's own White London games first (ownCount desc), then conventional club frequency weight, then authored order. Within a family, Black replies follow the authored main-first order where the edge order survived.",
      sampleNote:
        "Own counts come from the 10-game coach pack (learner's own games); a small sample, not a population estimate.",
      confirmItems: [
        "Generic first-reply weights (d5/Nf6/e6/c5/g6/f5/d6/c6/Nc6/e5) are conventional estimates, not measured; own-game counts override where seen.",
      ],
      families: teaching,
      ownGames: own,
    },
    legacyPolicy:
      "The 22 lichess London lines stay in app/src/data/repertoire.json and saved cards/reviews are not deleted. For learning they are hidden behind this one engine-first London tree as reference variations; each legacy id maps to the tree node where its sequence matches or first diverges (legacyLines). progress-guardian: migrate a legacy London card's SRS state to the node it maps to (best state wins), keep old records read-only.",
    root: rootNode.id,
    patternsFile: "patterns.json",
    families: familiesOut,
    nodes: nodesOut,
    legacyLines: legacy,
  };

  const patternsDoc = {
    schema: 1,
    contentId: `${SOURCE.id}-patterns`,
    title: "London patterns: recurring structures and motifs trained by the tree",
    source: PATTERNS_SOURCE,
    licence: SOURCE.licence,
    generator: "app/content/scripts/build-london-tree.mjs",
    generatedAt: tree.generatedAt,
    treeFile: "tree.json",
    counts: { patterns: patternCards.length, nodesAssigned: nodes.length, patternsWithNodes: patternCards.length },
    patterns: patternCards,
  };

  await mkdir(path.dirname(OUT_FILE), { recursive: true });
  await writeFile(OUT_FILE, `${JSON.stringify(tree, null, 2)}\n`, "utf8");
  await writeFile(PATTERNS_OUT, `${JSON.stringify(patternsDoc, null, 2)}\n`, "utf8");

  console.log(`Engine ${ENGINE_LABEL}, MultiPV ${MULTIPV}, depth ${DEPTH_EARLY} (path<=${EARLY_MAX_PATH}) / ${DEPTH_LATE}, tolerance ${TOLERANCE_CP} cp`);
  console.log(`Nodes: ${counts.nodes} (aliases ${counts.aliases}), edges ${counts.edges}, families ${counts.families}, patterns ${counts.patterns}`);
  console.log(`Depth18 ${counts.nodesAtDepth18}, depth14 ${counts.nodesAtDepth14}; engine-selected ${counts.engineSelectedMoves}, boundary-kept (<=15cp London book) ${counts.bookMovesKept}; engine best chosen ${counts.engineBestChosen}; failing ${failing.length}; dropped rows ${dropped.length}`);
  console.log(`Text: authored ${counts.authoredText}, generated ${counts.generatedText}`);
  console.log(`Root: 1.d4 (fixed); engine best ${rootDecision.engineBestMove} ${rootDecision.engineBestCp}cp, d4 ${rootDecision.d4Cp}cp, loss ${rootDecision.d4LossCp}cp at depth ${rootDecision.depth}`);
  console.log(`Teaching order: ${teaching.map((t) => `${t.order}.${t.firstMove}${t.ownCount ? `(${t.ownCount})` : ""}`).join(" ")}`);
  console.log(`Patterns: ${patternCards.map((p) => `${p.id}:${p.nodeCount}`).join(" ")}`);
  console.log(`Legacy mapped: ${legacy.length}`);
  if (failing.length) {
    console.log("\nFAILING White moves (loss > 15 cp):");
    for (const n of failing) {
      console.log(`  ${n.id} [${n.path.join(" ")}] -> ${n.correct}: best ${n.engine.bestMove} bestCp ${n.engine.bestCp} playedCp ${n.engine.playedCp} loss ${n.engine.lossCp}`);
    }
  }
  if (dropped.length) {
    console.log(`\nDropped authored rows (${dropped.length}):`);
    for (const d of dropped.slice(0, 40)) console.log(`  ${d.id}: ${d.reason}`);
  }
  console.log(`\nWrote ${path.relative(process.cwd(), OUT_FILE)} (${counts.nodes} nodes) and ${path.relative(process.cwd(), PATTERNS_OUT)} (${patternCards.length} patterns).`);
  if (failing.length) process.exitCode = 2;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
