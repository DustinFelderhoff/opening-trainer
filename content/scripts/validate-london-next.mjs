// Token-free validator for the London "next" output (app/content/london/next/):
//   tree.json + patterns.json + compact/tree.json + compact/patterns.json
//
// Rules (2026-12-23 pass 3 + personal-data + side-lesson + compact revision):
//  - NO personal handle: reads the username from data/games/config.json (outside
//    app/) and fails if it appears in ANY text file under app/content/ (never
//    prints the handle, only file paths).
//  - schema/source/licence/engine parameters; legal FEN/path/move/replies/aliases
//  - one correct White move per node and per unique position
//  - London move set for normal/choice nodes; exception nodes teach the engine's
//    first move and record the London move/cost ([CONFIRM] label + why)
//  - depth >= 18 (path <=10) / >=14; loss <=15 normal; 16-35 London choice; >35
//    exception; engine re-check from the build cache (MultiPV 8 / single)
//  - alternatives 2-3 with eval/loss consistency
//  - patterns 10-15, exact membership; middlegame plans valid on every leaf
//  - sideLessons[]: alternative cards attached to a shared main node; alt move
//    legal there, != main correct, accepted only in the side lesson; engine cost
//  - sideFamilies[]: Jobava London side family node-set, alternative only, not
//    in the main nodes map; all its variations reachable inside it
//  - coverage: every 365chess + lichess variation has a record; exact re-traced,
//    transposition final position verified, side-lesson references verified,
//    missing carries [CONFIRM]
//  - families, 22 legacy ids mapped, compact decode equality + <=40 kB gzip target
//
// Usage (from app/content): node scripts/validate-london-next.mjs [--skip-engine]

import { readFile, readdir } from "node:fs/promises";
import { readFileSync, statSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync, brotliCompressSync } from "node:zlib";
import { Chess } from "chess.js";
import { Engine, ENGINE_LABEL } from "./lib/engine.mjs";
import { GATE_CLAMP_CP } from "./lib/checkpoint-gate.mjs";
import { readRepertoire } from "./lib/opening-repertoire.mjs";
import { V365_LINES } from "./lib/london-365.mjs";
import { decodeCompact } from "./lib/london-compact.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_ROOT = path.resolve(HERE, "..");
const REPO_ROOT = path.resolve(CONTENT_ROOT, "../..");
const NEXT_DIR = path.join(CONTENT_ROOT, "london", "next");
const TREE_FILE = path.join(NEXT_DIR, "tree.json");
const PATTERNS_FILE = path.join(NEXT_DIR, "patterns.json");
const COMPACT_TREE_FILE = path.join(NEXT_DIR, "compact", "tree.json");
const COMPACT_PATTERNS_FILE = path.join(NEXT_DIR, "compact", "patterns.json");
const REPERTOIRE_FILE = path.join(REPO_ROOT, "app/src/data/repertoire.json");
const GAMES_CONFIG_FILE = path.join(REPO_ROOT, "data/games/config.json");
const CACHE_FILE = path.join(CONTENT_ROOT, ".cache", "london-next-v1.json");

const D_EARLY = 18;
const D_LATE = 14;
const EARLY_MAX_PATH = 10;
const MPV = 8;
const TOL = 15;
const HARD = 35;
const COMPACT_GZIP_MAX = 40960;
const CACHE_VERSION = `${ENGINE_LABEL}|mpv${MPV}|next-v1`;

const LONDON_PAWN = new Set(["d4", "e3", "c3", "d5", "e4", "c4", "h3", "b3", "b4", "a3", "a4", "g3", "f4"]);
const LONDON_KNIGHT_DEST = new Set(["f3", "d2", "c3", "b5", "e5", "d4", "f5", "g5", "e2", "b1"]);
const LONDON_BISHOP_DEST = new Set(["f4", "g5", "g3", "h2", "e3", "d2", "c1", "d3", "e2", "b5", "c4", "a6", "a4", "b1", "f1", "h6", "b7", "c6", "d6", "e7", "f8", "g7"]);
const LONDON_QUEEN_DEST = new Set(["b3", "c2", "c1", "d2", "e2", "a4", "b1", "d3", "d1", "e1", "b2", "a3", "e3", "c3", "f3"]);
const LONDON_ROOK_DEST = new Set(["c1", "e1", "d1", "f1", "b1", "c2", "e2", "d2"]);

function isLondonMove(verbose, san) {
  if (!verbose) return false;
  if (san === "O-O") return true;
  if (san === "O-O-O" || verbose.flags.includes("k")) return false;
  if (verbose.piece === "k") return false;
  if (san.includes("x")) return true;
  if (verbose.piece === "p") return LONDON_PAWN.has(san);
  if (verbose.piece === "n") return LONDON_KNIGHT_DEST.has(verbose.to);
  if (verbose.piece === "b") return LONDON_BISHOP_DEST.has(verbose.to);
  if (verbose.piece === "q") return LONDON_QUEEN_DEST.has(verbose.to);
  if (verbose.piece === "r") return LONDON_ROOK_DEST.has(verbose.to);
  return false;
}
const errors = [];
function err(msg) {
  errors.push(msg);
}
function clamp(v) {
  return Math.max(-GATE_CLAMP_CP, Math.min(GATE_CLAMP_CP, v));
}
function scoreCp(score) {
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
    return mv ? mv.san : null;
  } catch {
    return null;
  }
}
function isNonEmptyLine(t) {
  return typeof t === "string" && t.trim().length > 0 && !/[\r\n]/.test(t);
}
function legalAt(fen, san) {
  try {
    return new Chess(fen).moves().includes(san);
  } catch {
    return false;
  }
}

/** Personal-data scan: username from data/games/config.json anywhere under app/content. */
async function scanPersonalData() {
  let handle = null;
  try {
    const cfg = JSON.parse(await readFile(GAMES_CONFIG_FILE, "utf8"));
    if (cfg && typeof cfg.username === "string" && cfg.username) handle = cfg.username;
  } catch {
    err("personal scan: cannot read data/games/config.json");
    return;
  }
  if (!handle) {
    err("personal scan: no username in data/games/config.json");
    return;
  }
  const files = [];
  (function walk(dir) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === ".git") continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) files.push(p);
    }
  })(CONTENT_ROOT);
  let scanned = 0;
  for (const f of files) {
    let st;
    try {
      st = statSync(f);
    } catch {
      continue;
    }
    if (st.size > 8 * 1024 * 1024) continue;
    let txt;
    try {
      txt = readFileSync(f, "utf8");
    } catch {
      continue;
    }
    scanned += 1;
    if (txt.includes(handle)) err(`personal handle found in ${path.relative(REPO_ROOT, f)}`);
  }
  return scanned;
}

async function main() {
  const skipEngine = process.argv.includes("--skip-engine");
  const scanned = await scanPersonalData();

  let rawTree = "";
  let rawPatterns = "";
  let tree;
  let patternsDoc;
  try {
    rawTree = await readFile(TREE_FILE, "utf8");
    tree = JSON.parse(rawTree);
  } catch (e) {
    console.error(`validate-london-next: cannot read ${TREE_FILE}: ${e?.message ?? e}`);
    process.exit(1);
  }
  try {
    rawPatterns = await readFile(PATTERNS_FILE, "utf8");
    patternsDoc = JSON.parse(rawPatterns);
  } catch (e) {
    err(`cannot read ${PATTERNS_FILE}: ${e?.message ?? e}`);
  }
  let rawCompactTree = "";
  let rawCompactPatterns = "";
  let compactTree;
  let compactPatterns;
  try {
    rawCompactTree = await readFile(COMPACT_TREE_FILE, "utf8");
    compactTree = JSON.parse(rawCompactTree);
    rawCompactPatterns = await readFile(COMPACT_PATTERNS_FILE, "utf8");
    compactPatterns = JSON.parse(rawCompactPatterns);
  } catch (e) {
    err(`cannot read compact output: ${e?.message ?? e}`);
  }

  // generic personal markers (no handle literal)
  for (const [name, raw] of [["tree", rawTree], ["patterns", rawPatterns], ["compact tree", rawCompactTree], ["compact patterns", rawCompactPatterns]]) {
    if (/chess\.com\/game|daily\/\d{6,}/i.test(raw)) err(`${name}.json contains a personal game URL`);
    if (/<user>/.test(raw)) err(`${name}.json contains a "<user>" placeholder leaked into output`);
  }

  // ---- metadata ----
  if (tree.schema !== 1) err("tree.schema must be 1");
  for (const f of ["contentId", "title", "source", "licence", "generator", "outputScope", "nodeIdPolicy"]) {
    if (typeof tree[f] !== "string" || !tree[f].trim()) err(`tree.${f} missing`);
  }
  if (!/CC0|original/i.test(String(tree.licence))) err("tree.licence must state original/CC0");
  if (!/chess\.js/.test(tree.source) || !/Stockfish/.test(tree.source)) err("tree.source must name chess.js + Stockfish");
  if (!/next/i.test(String(tree.outputScope))) err("tree.outputScope must state next-only output");
  if (tree.engine?.engine !== ENGINE_LABEL) err(`engine must be ${ENGINE_LABEL}`);
  if (!(tree.engine?.depthEarly >= D_EARLY)) err(`engine.depthEarly >= ${D_EARLY}`);
  if (!(tree.engine?.depthLate >= D_LATE)) err(`engine.depthLate >= ${D_LATE}`);
  if (!(tree.engine?.multiPv >= MPV)) err(`engine.multiPv >= ${MPV}`);
  if (tree.engine?.toleranceCp !== TOL) err(`engine.toleranceCp must be ${TOL}`);
  if (tree.engine?.hardCapCp !== HARD) err(`engine.hardCapCp must be ${HARD}`);
  if (typeof tree.engine?.londonMoveSet !== "string" || !tree.engine.londonMoveSet.includes("knight")) err("engine.londonMoveSet missing");
  if (typeof tree.engine?.selection !== "string" || !/35/.test(tree.engine.selection)) err("engine.selection must document the cap");
  if (typeof tree.sideLessonPolicy !== "string" || !/only/i.test(tree.sideLessonPolicy)) err("tree.sideLessonPolicy missing");
  if (tree.patternsFile !== "patterns.json") err("tree.patternsFile must be patterns.json");

  const nodes = tree.nodes && typeof tree.nodes === "object" ? tree.nodes : {};
  const ids = Object.keys(nodes);
  if (!ids.length) err("tree has no nodes");
  if (!nodes[tree.root]) err(`root ${tree.root} missing`);
  else if (nodes[tree.root].parent !== null) err("root.parent must be null");
  if (nodes[tree.root]?.correct !== "d4") err("root correct move must be d4");

  // ---- patterns ----
  const patternById = new Map();
  const patternMembers = new Map();
  if (patternsDoc) {
    if (patternsDoc.schema !== 1) err("patterns.schema must be 1");
    if (!/CC0|original/i.test(String(patternsDoc.licence ?? ""))) err("patterns licence must state original/CC0");
    if (typeof patternsDoc.source !== "string" || !/chess\.js/.test(patternsDoc.source)) err("patterns.source provenance");
    const list = Array.isArray(patternsDoc.patterns) ? patternsDoc.patterns : [];
    if (list.length < 10 || list.length > 15) err(`patterns count must be 10-15 (found ${list.length})`);
    for (const p of list) {
      if (!p || typeof p.id !== "string" || !/^pat-[a-z0-9-]+$/.test(p.id)) {
        err(`pattern bad id ${p?.id}`);
        continue;
      }
      if (patternById.has(p.id)) err(`duplicate pattern ${p.id}`);
      for (const f of ["name", "trigger", "cue", "response", "idea", "strategy"]) {
        if (typeof p[f] !== "string" || p[f].trim().length < 8) err(`pattern ${p.id}: ${f} missing/short`);
      }
      if (!isNonEmptyLine(p.cue)) err(`pattern ${p.id}: cue single line`);
      if (typeof p.strategy === "string" && p.strategy.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 10).length < 2) err(`pattern ${p.id}: strategy >=2 sentences`);
      try {
        new Chess(p.miniFen);
      } catch {
        err(`pattern ${p.id}: miniFen illegal`);
      }
      if (!Array.isArray(p.nodeIds) || p.nodeIds.length < 1) err(`pattern ${p.id}: nodeIds empty`);
      else {
        if (new Set(p.nodeIds).size !== p.nodeIds.length) err(`pattern ${p.id}: duplicate nodeIds`);
        if (p.nodeCount !== p.nodeIds.length) err(`pattern ${p.id}: nodeCount mismatch`);
        if (!p.nodeIds.includes(p.exampleNode)) err(`pattern ${p.id}: exampleNode not in nodeIds`);
        if (nodes[p.exampleNode] && p.miniFen !== nodes[p.exampleNode].fen) err(`pattern ${p.id}: miniFen != exampleNode.fen`);
      }
      patternById.set(p.id, p);
    }
    if (patternsDoc.counts?.patterns !== list.length) err("patterns.counts.patterns mismatch");
    if (patternsDoc.counts?.nodesAssigned !== ids.length) err("patterns.counts.nodesAssigned != node count");
  }

  // ---- middlegame plans ----
  const plans = Array.isArray(tree.middlegameEntry?.plans) ? tree.middlegameEntry.plans : [];
  if (plans.length < 2) err("middlegame plans missing");
  const planById = new Map();
  for (const p of plans) {
    if (!p || typeof p.id !== "string" || !/^mg-[a-z0-9-]+$/.test(p.id)) {
      err(`middlegame plan bad id ${p?.id}`);
      continue;
    }
    for (const f of ["name", "structure", "pieceTargets", "pawnBreaks", "plans", "blackCounterplay"]) {
      if (typeof p[f] !== "string" || p[f].trim().length < 15) err(`plan ${p.id}: ${f} missing/short`);
    }
    if (!Array.isArray(p.patternIds) || p.patternIds.length < 2) err(`plan ${p.id}: patternIds missing`);
    else for (const pid of p.patternIds) if (!patternById.has(pid)) err(`plan ${p.id}: pattern ${pid} not in patterns.json`);
    planById.set(p.id, p);
  }
  if (typeof tree.middlegameEntry?.stopRule !== "string" || !/21/.test(tree.middlegameEntry.stopRule)) err("middlegameEntry.stopRule missing/does not state stop rule");

  // ---- main nodes ----
  const byKey = new Map();
  const afterKeys = new Map();
  let legalNodes = 0;
  let londonChoices = 0;
  let exceptions = 0;
  let leaves = 0;
  let exceptionCount = 0;
  for (const id of ids) {
    const n = nodes[id];
    if (!n || typeof n !== "object") {
      err(`node ${id}: not object`);
      continue;
    }
    if (n.id !== id) err(`node key ${id} != id`);
    if (!Array.isArray(n.path) || n.path.length % 2 !== 0) {
      err(`node ${id}: path even-length SAN list required`);
      continue;
    }
    if (!isNonEmptyLine(n.prompt)) err(`node ${id}: prompt single non-empty line`);
    if (typeof n.why !== "string" || n.why.trim().length < 20) err(`node ${id}: why missing/short`);
    if (typeof n.plan !== "string" || !n.plan.trim()) err(`node ${id}: plan missing`);
    if (!["authored", "engine"].includes(n.textSource)) err(`node ${id}: textSource`);
    if (typeof n.correct !== "string" || !n.correct) {
      err(`node ${id}: correct single move required`);
      continue;
    }
    if (typeof n.pattern !== "string" || !patternById.has(n.pattern)) err(`node ${id}: pattern missing/unknown`);
    else {
      if (!patternMembers.has(n.pattern)) patternMembers.set(n.pattern, []);
      patternMembers.get(n.pattern).push(id);
    }
    const c = replay(n.path);
    if (!c) {
      err(`node ${id}: illegal path`);
      continue;
    }
    if (c.turn() !== "w") err(`node ${id}: not White to move`);
    if (n.fen !== c.fen()) err(`node ${id}: fen mismatch`);
    const key = positionKey(c);
    if (n.positionKey !== key) err(`node ${id}: positionKey mismatch`);
    if (byKey.has(key)) {
      const p = byKey.get(key);
      err(p.correct === n.correct ? `duplicate position ${p.id}/${id}` : `position ${key}: two correct moves (${p.correct} vs ${n.correct})`);
    } else byKey.set(key, { id, correct: n.correct });
    if (n.lastBlackMove !== (n.path.length ? n.path[n.path.length - 1] : null)) err(`node ${id}: lastBlackMove mismatch`);
    let mv;
    try {
      mv = c.move(n.correct);
    } catch {
      err(`node ${id}: correct move illegal`);
      continue;
    }
    if (mv.san !== n.correct) err(`node ${id}: SAN mismatch`);
    if (n.correctUci !== mv.from + mv.to + (mv.promotion ?? "")) err(`node ${id}: correctUci mismatch`);
    legalNodes += 1;
    const afterC = new Chess(n.fen);
    afterC.move(n.correct);
    afterKeys.set(positionKey(afterC), id);

    const e = n.engine;
    const needDepth = n.path.length <= EARLY_MAX_PATH ? D_EARLY : D_LATE;
    const isException = Boolean(e?.exception);
    if (isException) exceptionCount += 1;
    else if (!isLondonMove(mv, n.correct)) err(`node ${id}: correct ${n.correct} not in London move set`);
    if (!e || typeof e !== "object") {
      err(`node ${id}: engine missing`);
    } else {
      if (e.engine !== ENGINE_LABEL) err(`node ${id}: engine label`);
      if (!(e.depth >= needDepth)) err(`node ${id}: depth ${e.depth} < ${needDepth}`);
      if (e.toleranceCp !== TOL) err(`node ${id}: tolerance`);
      if (e.hardCapCp !== HARD) err(`node ${id}: hardCap`);
      if (!(e.multiPv >= MPV)) err(`node ${id}: multiPv`);
      for (const f of ["bestCp", "playedCp", "lossCp"]) if (typeof e[f] !== "number") err(`node ${id}: engine.${f} missing`);
      if (typeof e.bestCp === "number" && typeof e.playedCp === "number" && typeof e.lossCp === "number") {
        if (e.playedCp > e.bestCp) err(`node ${id}: playedCp > bestCp`);
        if (Math.abs(Math.max(0, e.bestCp - e.playedCp) - e.lossCp) > 1e-6) err(`node ${id}: lossCp formula`);
        if (isException) {
          if (e.lossCp !== 0) err(`node ${id}: exception teaches engine best so lossCp must be 0`);
          if (n.correct !== e.bestMove) err(`node ${id}: exception correct must equal engine bestMove`);
          if (e.playedCp !== e.bestCp) err(`node ${id}: exception playedCp must equal bestCp`);
          if (!(typeof e.londonMove === "string" && e.londonMove)) err(`node ${id}: exception londonMove missing`);
          else {
            if (e.londonMove === n.correct) err(`node ${id}: exception londonMove equals taught move`);
            if (!legalAt(n.fen, e.londonMove)) err(`node ${id}: exception londonMove illegal`);
            else {
              const lm = (() => {
                try {
                  const cc = new Chess(n.fen);
                  return cc.move(e.londonMove);
                } catch {
                  return null;
                }
              })();
              if (!lm || !isLondonMove(lm, e.londonMove)) err(`node ${id}: exception londonMove not in London move set`);
            }
            if (!(typeof e.londonMoveCp === "number" && typeof e.londonMoveLossCp === "number")) err(`node ${id}: exception londonMove numbers missing`);
            else {
              if (Math.abs(Math.max(0, e.bestCp - e.londonMoveCp) - e.londonMoveLossCp) > 1e-6) err(`node ${id}: exception londonMoveLossCp formula`);
              if (!(e.londonMoveLossCp > HARD)) err(`node ${id}: exception London move loss ${e.londonMoveLossCp} not > ${HARD}`);
            }
          }
          if (e.londonChoice !== false) err(`node ${id}: exception londonChoice must be false`);
          const want = "Careful: unusual move";
          if (e.label !== want) err(`node ${id}: exception label must be "${want}"`);
          if (typeof e.internalLabel !== "string" || !/^\[CONFIRM\] London exception/.test(e.internalLabel)) err(`node ${id}: internalLabel must keep the [CONFIRM] London exception note`);
          if (!n.why.includes(String(e.londonMove))) err(`node ${id}: why must name the usual London move ${e.londonMove} in plain words`);
          if (/\[CONFIRM|Stockfish|engine|centipawn|\bcp\b|depth/i.test(n.why)) err(`node ${id}: why must be plain text without internal/engine wording`);
        } else {
          const isLC = e.lossCp > TOL;
          if (e.lossCp > HARD) err(`node ${id}: non-exception node loss ${e.lossCp} exceeds ${HARD}`);
          if (e.londonChoice !== isLC) err(`node ${id}: londonChoice flag mismatch`);
          if (isLC) {
            londonChoices += 1;
            const want = "Playable London move";
            if (e.label !== want) err(`node ${id}: London choice label must be "${want}"`);
            if (typeof e.internalLabel !== "string" || !/^London choice/.test(e.internalLabel)) err(`node ${id}: internalLabel must keep the engine preference note`);
          } else {
            exceptions += 0;
            if (e.label !== null) err(`node ${id}: label must be null inside 15 cp`);
          }
          if (typeof e.londonMove !== "undefined" && e.londonMove !== null) err(`node ${id}: non-exception node must not carry londonMove`);
        }
        if (e.pass !== (e.lossCp <= TOL)) err(`node ${id}: pass flag`);
        if (e.withinHardCap !== !isException) err(`node ${id}: withinHardCap flag`);
        const expectedBy =
          id === tree.root
            ? "repertoire-root"
            : isException
              ? "confirm-exception"
              : n.correct === e.bestMove
                ? "engine"
                : e.lossCp <= TOL
                  ? "london-book"
                  : "london-choice";
        if (n.chosenBy !== expectedBy) err(`node ${id}: chosenBy ${n.chosenBy} != ${expectedBy}`);
        if (e.chosenIsEngineBest !== (n.correct === e.bestMove)) err(`node ${id}: chosenIsEngineBest mismatch`);
        if (isException && !e.chosenIsEngineBest) err(`node ${id}: exception chosenIsEngineBest must be true`);
      }
      if (typeof e.bestMove !== "string" || !e.bestMove) err(`node ${id}: bestMove missing`);
      else if (!legalAt(n.fen, e.bestMove)) err(`node ${id}: bestMove illegal`);
      if (e.rootCommitment !== (id === tree.root)) err(`node ${id}: rootCommitment flag`);
    }

    // alternatives
    const alts = n.alternatives;
    if (!Array.isArray(alts)) err(`node ${id}: alternatives missing`);
    else {
      if (alts.length < 2 || alts.length > 3) err(`node ${id}: alternatives 2-3 (found ${alts.length})`);
      const seen = new Set();
      for (const a of alts) {
        if (!a || typeof a.san !== "string") {
          err(`node ${id}: bad alternative`);
          continue;
        }
        if (!legalAt(n.fen, a.san)) err(`node ${id}: alternative ${a.san} illegal`);
        if (a.san === n.correct) err(`node ${id}: alternative equals correct`);
        if (a.san === n.engine?.bestMove) err(`node ${id}: alternative equals engine best`);
        if (seen.has(a.san)) err(`node ${id}: duplicate alternative`);
        seen.add(a.san);
        if (typeof a.evalCp !== "number" || typeof a.lossCp !== "number") err(`node ${id}: alternative ${a.san} numbers`);
        else if (typeof n.engine?.bestCp === "number") {
          if (Math.abs(Math.max(0, n.engine.bestCp - a.evalCp) - a.lossCp) > 1e-6) err(`node ${id}: alternative ${a.san} loss formula`);
          if (!(a.lossCp > 0)) err(`node ${id}: alternative ${a.san} has no loss`);
          if (a.evalCp > n.engine.bestCp) err(`node ${id}: alternative eval > bestCp`);
        }
        if (typeof a.uci !== "string" || uciToSan(n.fen, a.uci) !== a.san) err(`node ${id}: alternative ${a.san} uci`);
      }
      if (isException && e?.londonMove && !alts.some((a) => a.san === e.londonMove)) err(`node ${id}: exception alternatives must include the London move ${e.londonMove}`);
    }

    // replies
    if (!Array.isArray(n.replies)) err(`node ${id}: replies array`);
    else {
      const seen = new Set();
      for (const r of n.replies) {
        if (!r || typeof r.san !== "string" || typeof r.child !== "string") {
          err(`node ${id}: bad reply`);
          continue;
        }
        if (seen.has(r.san)) err(`node ${id}: duplicate reply ${r.san}`);
        seen.add(r.san);
      }
    }
    const terminal = Array.isArray(n.replies) && n.replies.length === 0;
    if (n.terminal !== terminal) err(`node ${id}: terminal flag`);
    if (terminal) {
      leaves += 1;
      if (!n.middlegamePlan || !planById.has(n.middlegamePlan)) err(`node ${id}: leaf missing valid middlegamePlan`);
    }
  }
  exceptions = exceptionCount;

  for (const p of patternById.values()) {
    const actual = patternMembers.get(p.id) ?? [];
    const listed = Array.isArray(p.nodeIds) ? p.nodeIds : [];
    const sa = new Set(actual);
    const sl = new Set(listed);
    for (const x of sa) if (!sl.has(x)) err(`pattern ${p.id}: node ${x} not listed`);
    for (const x of sl) if (!sa.has(x)) err(`pattern ${p.id}: nodeIds ${x} does not reference pattern`);
  }
  for (const id of ids) if (!nodes[id]?.pattern || !patternById.has(nodes[id]?.pattern)) err(`node ${id}: missing pattern`);

  // ---- edges/reachability ----
  for (const id of ids) {
    const n = nodes[id];
    if (!Array.isArray(n.replies)) continue;
    for (const r of n.replies) {
      const child = nodes[r.child];
      if (!child) {
        err(`node ${id}: reply ${r.san} -> missing child`);
        continue;
      }
      const after = replay([...n.path, n.correct]);
      if (!after) continue;
      if (!after.moves().includes(r.san)) {
        err(`node ${id}: reply ${r.san} illegal`);
        continue;
      }
      after.move(r.san);
      if (positionKey(after) !== child.positionKey) err(`node ${id} --${r.san}--> ${r.child}: child position mismatch`);
    }
  }
  const reachable = new Set();
  {
    const st = [tree.root];
    while (st.length) {
      const id = st.pop();
      if (reachable.has(id) || !nodes[id]) continue;
      reachable.add(id);
      for (const r of nodes[id].replies ?? []) st.push(r.child);
    }
  }
  for (const id of ids) if (!reachable.has(id)) err(`node ${id}: unreachable`);
  const targets = new Set();
  for (const id of ids) for (const r of nodes[id].replies ?? []) targets.add(r.child);
  for (const id of ids) if (id !== tree.root && !targets.has(id)) err(`node ${id}: not a reply target`);
  for (const id of ids) for (const a of nodes[id].aliases ?? []) {
    const c = replay(a.path);
    if (!c || positionKey(c) !== nodes[id].positionKey) err(`node ${id}: bad alias`);
  }

  // ---- families ----
  if (!Array.isArray(tree.families) || tree.families.length < 6) err("families: need >= 6");
  else {
    const seen = new Set();
    for (const f of tree.families) {
      if (!f?.firstMove || seen.has(f.firstMove)) err(`family ${f?.id}: firstMove`);
      seen.add(f?.firstMove);
      const edge = (nodes[tree.root]?.replies ?? []).find((r) => r.san === f.firstMove);
      if (!edge) {
        err(`family ${f.id}: root reply ${f.firstMove} missing`);
        continue;
      }
      if (f.rootNode !== edge.child) err(`family ${f.id}: rootNode`);
      if (!Array.isArray(f.nodes) || f.nodes.length !== f.nodeCount || f.nodeCount < 1) err(`family ${f.id}: nodeCount`);
      else {
        const set = new Set(f.nodes);
        for (const x of f.nodes) if (!nodes[x]) err(`family ${f.id}: unknown node ${x}`);
        const st = [f.rootNode];
        const sf = new Set();
        while (st.length) {
          const x = st.pop();
          if (sf.has(x) || !nodes[x]) continue;
          sf.add(x);
          for (const r of nodes[x].replies ?? []) st.push(r.child);
        }
        for (const x of sf) if (!set.has(x)) err(`family ${f.id}: reachable ${x} not listed`);
        for (const x of set) if (!sf.has(x)) err(`family ${f.id}: listed ${x} not reachable`);
      }
      if (!Number.isInteger(f.teachingOrder) || f.teachingOrder < 1) err(`family ${f.id}: teachingOrder`);
    }
    const ords = tree.families.map((f) => f.teachingOrder).sort((a, b) => a - b);
    for (let i = 0; i < ords.length; i += 1) if (ords[i] !== i + 1) err("family teachingOrder 1..N");
  }

  // ---- coverage + side lessons + Jobava side family ----
  let lichess = [];
  try {
    const rep = await readRepertoire(REPERTOIRE_FILE);
    lichess = rep.filter((l) => l.group === "London System");
  } catch (e) {
    err(`cannot read repertoire: ${e?.message ?? e}`);
  }
  const requiredById = new Map();
  for (const l of V365_LINES) requiredById.set(l.id, { moves: l.moves, source: l.source });
  for (const l of lichess) requiredById.set(l.id, { moves: l.moves, source: "lichess" });
  const covList = Array.isArray(tree.coverage) ? tree.coverage : [];
  if (covList.length !== requiredById.size) err(`coverage ${covList.length} != required ${requiredById.size}`);
  const covById = new Map();
  for (const c of covList) {
    if (!c || typeof c.id !== "string") {
      err("coverage bad id");
      continue;
    }
    if (covById.has(c.id)) err(`coverage duplicate ${c.id}`);
    covById.set(c.id, c);
    const req = requiredById.get(c.id);
    if (!req) {
      err(`coverage unknown id ${c.id}`);
      continue;
    }
    if (JSON.stringify(c.moves) !== JSON.stringify(req.moves)) err(`coverage ${c.id}: moves differ from source`);
    if (!Array.isArray(c.moves) || !replay(c.moves)) {
      err(`coverage ${c.id}: illegal moves`);
      continue;
    }
    if (!["exact", "transposition", "side-lesson", "missing"].includes(c.status)) err(`coverage ${c.id}: bad status ${c.status}`);
    if (!(Number.isInteger(c.matchedPlies) && c.matchedPlies >= 0 && c.matchedPlies <= c.totalPlies && c.totalPlies === c.moves.length)) err(`coverage ${c.id}: matchedPlies/totalPlies`);
    if (c.status === "exact") {
      let node = nodes[tree.root];
      let ok = true;
      for (let i = 0; i < c.moves.length; i += 1) {
        if (i % 2 === 0) {
          if (node?.correct !== c.moves[i]) {
            ok = false;
            break;
          }
        } else {
          const edge = (node?.replies ?? []).find((r) => r.san === c.moves[i]);
          if (!edge) {
            ok = false;
            break;
          }
          node = nodes[edge.child];
        }
      }
      if (!ok) err(`coverage ${c.id}: exact but not a correct tree path`);
      if (c.matchedPlies !== c.moves.length) err(`coverage ${c.id}: exact matchedPlies`);
    } else if (c.status === "transposition") {
      const finalC = replay(c.moves);
      const fk = finalC ? positionKey(finalC) : null;
      if (!(fk && (byKey.has(fk) || afterKeys.has(fk)))) err(`coverage ${c.id}: transposition final position not in tree`);
    } else if (c.status === "side-lesson") {
      if (!c.sideLesson && !c.sideFamily) err(`coverage ${c.id}: side-lesson needs sideLesson or sideFamily`);
    } else {
      if (typeof c.confirmInternal !== "string" || !/^\[CONFIRM/.test(c.confirmInternal)) err(`coverage ${c.id}: missing needs internal confirmInternal note`);
      if (typeof c.confirm === "string") err(`coverage ${c.id}: confirm must live in internal-only confirmInternal (not a user-visible field)`);
      if (typeof c.reason !== "string" || !c.reason.trim()) err(`coverage ${c.id}: missing needs reason`);
    }
  }
  for (const id of requiredById.keys()) if (!covById.has(id)) err(`coverage missing record ${id}`);

  // sideLessons cards
  const sideLessons = Array.isArray(tree.sideLessons) ? tree.sideLessons : [];
  const sideLessonIds = new Set();
  for (const s of sideLessons) {
    if (!s || typeof s.id !== "string" || sideLessonIds.has(s.id)) {
      err(`sideLesson bad/duplicate id ${s?.id}`);
      continue;
    }
    sideLessonIds.add(s.id);
    if (s.alternative !== true || s.sideLessonOnly !== true) err(`sideLesson ${s.id}: alternative/sideLessonOnly flags`);
    if (s.title !== "Another way players handle this") err(`sideLesson ${s.id}: title`);
    const attach = nodes[s.attachNode];
    if (!attach) {
      err(`sideLesson ${s.id}: attachNode ${s.attachNode} missing`);
      continue;
    }
    const cov = covById.get(s.variationId);
    if (!cov || cov.status !== "side-lesson" || cov.sideLesson !== s.id) err(`sideLesson ${s.id}: coverage record not linked as side-lesson`);
    if (attach.positionKey !== s.attachPositionKey) err(`sideLesson ${s.id}: attachPositionKey mismatch`);
    if (s.sharedMainMove !== attach.correct) err(`sideLesson ${s.id}: sharedMainMove != attachNode.correct`);
    if (typeof s.alternativeMove !== "string" || !legalAt(attach.fen, s.alternativeMove)) err(`sideLesson ${s.id}: alternativeMove illegal`);
    if (s.alternativeMove === attach.correct) err(`sideLesson ${s.id}: alternativeMove equals main correct (main recall ambiguity)`);
    if (s.alternativeMove !== attach.engine?.londonMove && attach.engine?.exception && s.alternativeMove === attach.correct) err(`sideLesson ${s.id}: alt equals exception taught move`);
    if (s.lateralMove === attach.correct) err(`sideLesson ${s.id}: alt equals correct`);
    if (s.prefixPlies !== attach.path.length) err(`sideLesson ${s.id}: prefixPlies != attach path length`);
    if (cov && s.moves && JSON.stringify(cov.moves) !== JSON.stringify(s.moves)) err(`sideLesson ${s.id}: moves != coverage moves`);
    if (typeof s.tailAfterAlternative !== "object") err(`sideLesson ${s.id}: tailAfterAlternative`);
    if (typeof s.why !== "string" || s.why.length < 20 || /\[CONFIRM|Stockfish|engine|centipawn|\bcp\b|depth/i.test(s.why)) err(`sideLesson ${s.id}: why must be plain text (>= 20 chars, no internal/engine wording)`);
    const se = s.engine;
    if (!se || se.engine !== ENGINE_LABEL) err(`sideLesson ${s.id}: engine label`);
    if (se.depth !== attach.engine?.depth) err(`sideLesson ${s.id}: depth != attach depth`);
    if (se.toleranceCp !== TOL || se.hardCapCp !== HARD) err(`sideLesson ${s.id}: tolerance/hardCap`);
    if (se.bestMove !== attach.engine?.bestMove || se.bestCp !== attach.engine?.bestCp) err(`sideLesson ${s.id}: bestMove/bestCp != attach engine evidence`);
    if (typeof se.altCp !== "number" || typeof se.lossCp !== "number") err(`sideLesson ${s.id}: altCp/lossCp`);
    else {
      if (se.altCp > se.bestCp) err(`sideLesson ${s.id}: altCp > bestCp`);
      if (Math.abs(Math.max(0, se.bestCp - se.altCp) - se.lossCp) > 1e-6) err(`sideLesson ${s.id}: loss formula`);
      const wantLabel = se.lossCp <= TOL ? "Good alternative" : se.lossCp <= HARD ? "Playable alternative" : "Different try";
      if (se.label !== wantLabel) err(`sideLesson ${s.id}: label must be "${wantLabel}"`);
      if (typeof se.internalLabel !== "string" || se.internalLabel.trim().length === 0) err(`sideLesson ${s.id}: internalLabel must keep the internal engine note`);
    }
  }
  for (const c of covList) if (c.sideLesson && !c.sideFamily && !sideLessonIds.has(c.sideLesson)) err(`coverage ${c.id}: unknown sideLesson ${c.sideLesson}`);

  // sideFamilies (Jobava)
  const sideFamilies = Array.isArray(tree.sideFamilies) ? tree.sideFamilies : [];
  const sideNodeAll = [];
  const sideFamiliesIds = new Set();
  for (const f of sideFamilies) {
    if (!f || typeof f.id !== "string") {
      err("sideFamily bad id");
      continue;
    }
    sideFamiliesIds.add(f.id);
    if (!/jobava/i.test(String(f.name))) err(`sideFamily ${f.id}: name must say Jobava`);
    if (f.alternative !== true || f.sideLessonOnly !== true) err(`sideFamily ${f.id}: alternative/sideLessonOnly flags`);
    const parent = nodes[f.parentNode];
    if (!parent) err(`sideFamily ${f.id}: parentNode missing`);
    else {
      if (f.parentMainMove !== parent.correct) err(`sideFamily ${f.id}: parentMainMove != main correct`);
      if (f.entryMove === parent.correct) err(`sideFamily ${f.id}: entryMove must differ from main correct`);
    }
    if (!f.nodes || typeof f.nodes !== "object") {
      err(`sideFamily ${f.id}: nodes missing`);
      continue;
    }
    const sids = Object.keys(f.nodes);
    for (const sid of sids) {
      if (nodes[sid]) err(`sideFamily ${f.id}: side node ${sid} collides with main tree`);
      if (!/^sj-/.test(sid)) err(`sideFamily ${f.id}: side node id ${sid} must start sj-`);
    }
    const rootSide = f.nodes[f.rootSideNode];
    if (!rootSide) {
      err(`sideFamily ${f.id}: rootSideNode missing`);
      continue;
    }
    if (rootSide.parent !== null) err(`sideFamily ${f.id}: root side node parent must be null`);
    if (rootSide.correct !== f.entryMove) err(`sideFamily ${f.id}: root side correct != entryMove`);
    const reachedSide = new Set();
    for (const sid of sids) {
      const sn = f.nodes[sid];
      sideNodeAll.push({ sideFamily: f.id, node: sn });
      if (sn.id !== sid) err(`side ${sid}: id mismatch`);
      if (sn.alternative !== true || sn.sideFamily !== f.id) err(`side ${sid}: alternative/sideFamily flags`);
      const c = replay(sn.path);
      if (!c) {
        err(`side ${sid}: illegal path`);
        continue;
      }
      if (sn.fen !== c.fen()) err(`side ${sid}: fen`);
      if (sn.positionKey !== positionKey(c)) err(`side ${sid}: positionKey`);
      if (sn.lastBlackMove !== (sn.path.length ? sn.path[sn.path.length - 1] : null)) err(`side ${sid}: lastBlackMove`);
      if (!isNonEmptyLine(sn.prompt)) err(`side ${sid}: prompt`);
      if (typeof sn.why !== "string" || sn.why.length < 20) err(`side ${sid}: why`);
      let smv;
      try {
        smv = c.move(sn.correct);
      } catch {
        err(`side ${sid}: correct illegal`);
        continue;
      }
      if (!isLondonMove(smv, sn.correct)) err(`side ${sid}: correct ${sn.correct} not London/Jobava move set`);
      if (sn.correctUci !== smv.from + smv.to + (smv.promotion ?? "")) err(`side ${sid}: correctUci`);
      const se = sn.engine;
      const need = sn.path.length <= EARLY_MAX_PATH ? D_EARLY : D_LATE;
      if (!se || se.engine !== ENGINE_LABEL) err(`side ${sid}: engine label`);
      else {
        if (!(se.depth >= need)) err(`side ${sid}: depth ${se.depth} < ${need}`);
        if (se.toleranceCp !== TOL || se.hardCapCp !== HARD || !(se.multiPv >= MPV)) err(`side ${sid}: engine params`);
        if (typeof se.bestCp !== "number" || typeof se.playedCp !== "number" || typeof se.lossCp !== "number") err(`side ${sid}: engine numbers`);
        else {
          if (se.playedCp > se.bestCp) err(`side ${sid}: playedCp > bestCp`);
          if (Math.abs(Math.max(0, se.bestCp - se.playedCp) - se.lossCp) > 1e-6) err(`side ${sid}: loss formula`);
          if (se.pass !== (se.lossCp <= TOL)) err(`side ${sid}: pass flag`);
        }
        if (se.chosenBy !== "side-lesson" || se.alternative !== true) err(`side ${sid}: engine chosenBy/alternative`);
        if (typeof se.bestMove !== "string" || !legalAt(sn.fen, se.bestMove)) err(`side ${sid}: bestMove illegal`);
      }
      if (!Array.isArray(sn.replies)) err(`side ${sid}: replies array`);
      else {
        const seen = new Set();
        for (const r of sn.replies) {
          if (!r || typeof r.san !== "string" || typeof r.child !== "string") {
            err(`side ${sid}: bad reply`);
            continue;
          }
          if (seen.has(r.san)) err(`side ${sid}: duplicate reply`);
          seen.add(r.san);
          const ch = f.nodes[r.child];
          if (!ch) {
            err(`side ${sid}: reply child ${r.child} not in side family`);
            continue;
          }
          if (ch.parent !== sid) err(`side ${sid}: child ${r.child}.parent != ${sid}`);
          const after = replay([...sn.path, sn.correct]);
          if (!after || !after.moves().includes(r.san)) err(`side ${sid}: reply ${r.san} illegal`);
          else {
            after.move(r.san);
            if (positionKey(after) !== ch.positionKey) err(`side ${sid} --${r.san}--> ${r.child}: position mismatch`);
          }
        }
      }
    }
    // reachability + variation traces inside side family
    {
      const st = [f.rootSideNode];
      while (st.length) {
        const x = st.pop();
        if (reachedSide.has(x) || !f.nodes[x]) continue;
        reachedSide.add(x);
        for (const r of f.nodes[x].replies ?? []) st.push(r.child);
      }
      for (const sid of sids) {
        if (reachedSide.has(sid)) {
          if (f.nodes[sid].parent === null) continue;
          const par = f.nodes[f.nodes[sid].parent];
          if (!par || !(par.replies ?? []).some((r) => r.child === sid)) err(`side ${sid}: parent has no reply edge`);
        } else err(`side ${sid}: unreachable in side family`);
      }
    }
    if (!Array.isArray(f.variations) || !f.variations.length) err(`sideFamily ${f.id}: variations missing`);
    else {
      for (const v of f.variations) {
        if (!v || !requiredById.has(v.id)) {
          err(`sideFamily ${f.id}: variation unknown ${v?.id}`);
          continue;
        }
        const moves = requiredById.get(v.id).moves;
        if (JSON.stringify(moves) !== JSON.stringify(v.moves)) err(`sideFamily ${f.id}: variant ${v.id} moves differ`);
        // trace inside side family from sj-root (paths include d4 Nf6 prefix)
        let cur = f.nodes[f.rootSideNode];
        let ok = true;
        for (let i = 0; i < moves.length; i += 1) {
          if (i < 2) {
            if ((i === 0 && moves[i] !== "d4") || (i === 1 && moves[i] !== "Nf6")) {
              ok = false;
              break;
            }
            continue;
          }
          if (i % 2 === 0) {
            if (!cur || cur.correct !== moves[i]) {
              ok = false;
              break;
            }
          } else {
            const edge = (cur?.replies ?? []).find((r) => r.san === moves[i]);
            if (!edge) {
              ok = false;
              break;
            }
            cur = f.nodes[edge.child];
          }
        }
        if (v.reachable !== true || !ok) err(`sideFamily ${f.id}: variation ${v.id} not reachable inside the Jobava side family`);
        const cov = covById.get(v.id);
        if (!cov || cov.status !== "side-lesson" || cov.sideFamily !== f.id) err(`sideFamily ${f.id}: coverage for ${v.id} must be side-lesson/sideFamily ${f.id}`);
      }
    }
    if (f.counts?.nodes !== sids.length) err(`sideFamily ${f.id}: counts.nodes mismatch`);
    if (f.counts?.leaves !== sids.filter((x) => (f.nodes[x].replies ?? []).length === 0).length) err(`sideFamily ${f.id}: counts.leaves mismatch`);
    if (typeof f.plan !== "string" || f.plan.length < 20) err(`sideFamily ${f.id}: plan missing`);
  }
  // any side-lesson coverage must reference an existing side lesson / side family
  for (const c of covList) {
    if (c.status !== "side-lesson") continue;
    if (c.sideFamily && !sideFamiliesIds.has(c.sideFamily)) err(`coverage ${c.id}: unknown sideFamily ${c.sideFamily}`);
    if (!c.sideFamily && (!c.sideLesson || !sideLessonIds.has(c.sideLesson))) err(`coverage ${c.id}: unknown sideLesson ${c.sideLesson}`);
  }

  // ---- legacy ----
  const legacyMap = new Map((tree.legacyLines ?? []).map((l) => [l.lineId, l]));
  if ((tree.legacyLines ?? []).length !== lichess.length) err(`legacyLines count ${tree.legacyLines?.length} != ${lichess.length}`);
  for (const l of lichess) {
    const m = legacyMap.get(l.id);
    if (!m) err(`legacy id missing ${l.id}`);
    else {
      if (!nodes[m.mappedTo]) err(`legacy ${l.id}: mappedTo not a node`);
      if (m.referenceOnly !== true) err(`legacy ${l.id}: referenceOnly`);
      if (m.legacyPlies !== l.moves.length) err(`legacy ${l.id}: legacyPlies`);
    }
  }

  // ---- rootDecision/idDiff ----
  if (!tree.idDiff || !Array.isArray(tree.idDiff.removedIds) || !Array.isArray(tree.idDiff.sameIdMoveChanged)) err("idDiff missing");
  const rd = tree.rootDecision;
  if (!rd || rd.movePlayed !== "d4" || rd.engineBestMove !== nodes[tree.root]?.engine?.bestMove || rd.d4LossCp !== nodes[tree.root]?.engine?.lossCp) err("rootDecision inconsistent");

  // ---- engine re-check ----
  let engineChecked = 0;
  let sideChecked = 0;
  if (!skipEngine) {
    const cache = new Map();
    try {
      const data = JSON.parse(await readFile(CACHE_FILE, "utf8"));
      if (data?.version === CACHE_VERSION && data?.results) for (const [k, v] of Object.entries(data.results)) if (Array.isArray(v) && v.length) cache.set(k, v);
    } catch {
      /* none */
    }
    let engine = null;
    const get = async (kind, depth, fen, mpv) => {
      const k = `${kind}|${depth}|${fen}`;
      const hit = cache.get(k);
      if (hit) return hit;
      if (!engine) {
        engine = new Engine();
        await engine.start();
      }
      const r = await engine.analyse(fen, { depth, multipv: mpv, timeoutMs: 240000 });
      const lines = r.lines.map((l) => ({ multipv: l.multipv, uci: l.pvUci[0], score: { type: l.score.type, value: l.score.value }, pv: (l.pvUci ?? []).slice(0, 6), best: r.bestMoveUci ?? l.pvUci[0] }));
      cache.set(k, lines);
      return lines;
    };
    const candsOf = (fen, lines) => lines.map((l) => ({ san: uciToSan(fen, l.uci), uci: l.uci, cp: scoreCp(l.score) })).filter((c) => c.san);
    const evalMove = async (fen, depth, san, cands) => {
      const hit = cands.find((c) => c.san === san);
      if (hit) return hit.cp;
      const after = new Chess(fen);
      const mv = after.move(san);
      const single = await get("single", depth, after.fen(), 1);
      return single.length ? -scoreCp(single[0].score) : null;
    };
    try {
      for (const id of ids) {
        const n = nodes[id];
        if (typeof n.correct !== "string" || !n.engine || typeof n.engine.depth !== "number") continue;
        const before = replay(n.path);
        if (!before) continue;
        const depth = n.engine.depth;
        const lines = await get("mpv", depth, n.fen, n.engine.multiPv ?? MPV);
        const cands = candsOf(n.fen, lines);
        if (!cands.length) {
          err(`engine re-check ${id}: no lines`);
          continue;
        }
        const best = cands[0];
        const chosenCp = await evalMove(n.fen, depth, n.correct, cands);
        if (chosenCp === null) {
          err(`engine re-check ${id}: no eval for chosen`);
          continue;
        }
        const loss = Math.max(0, best.cp - chosenCp);
        if (Math.abs(loss - n.engine.lossCp) > 3) err(`engine re-check ${id}: stored loss ${n.engine.lossCp} vs ${loss}`);
        if (n.engine.bestMove !== best.san) {
          const hit = cands.find((c) => c.san === n.engine.bestMove);
          if (!hit || Math.abs(hit.cp - best.cp) > 2) err(`engine re-check ${id}: stored bestMove ${n.engine.bestMove} vs ${best.san}`);
        }
        if (n.engine.exception) {
          const lcp = await evalMove(n.fen, depth, n.engine.londonMove, cands);
          if (lcp === null) err(`engine re-check ${id}: no eval for exception londonMove`);
          else {
            if (Math.abs(lcp - n.engine.londonMoveCp) > 3) err(`engine re-check ${id}: londonMoveCp ${n.engine.londonMoveCp} vs ${lcp}`);
            if (Math.abs(Math.max(0, best.cp - lcp) - n.engine.londonMoveLossCp) > 3) err(`engine re-check ${id}: londonMoveLossCp mismatch`);
          }
        }
        for (const a of Array.isArray(n.alternatives) ? n.alternatives : []) {
          const hit = cands.find((c) => c.san === a.san);
          if (!hit) {
            // alternatives outside MultiPV 8 were evaluated (and stored) via single-PV or wide MultiPV
            const cpSingle = await evalMove(n.fen, depth, a.san, cands);
            let ok = typeof cpSingle === "number" && typeof a.evalCp === "number" && Math.abs(cpSingle - a.evalCp) <= 5;
            if (!ok) {
              const wide = candsOf(n.fen, await get("wide", depth, n.fen, 14));
              const wHit = wide.find((c) => c.san === a.san);
              ok = Boolean(wHit && typeof a.evalCp === "number" && Math.abs(wHit.cp - a.evalCp) <= 5);
            }
            if (!ok) err(`engine re-check ${id}: alternative ${a.san} eval ${a.evalCp} not matched by single/wide eval`);
          } else if (typeof a.evalCp === "number" && Math.abs(hit.cp - a.evalCp) > 5) {
            err(`engine re-check ${id}: alternative ${a.san} eval ${a.evalCp} vs ${hit.cp}`);
          }
        }
        engineChecked += 1;
      }
      // side family nodes
      for (const { sideFamily, node: sn } of sideNodeAll) {
        if (!sn || typeof sn.correct !== "string" || !sn.engine) continue;
        const depth = sn.engine.depth;
        const lines = await get("mpv", depth, sn.fen, sn.engine.multiPv ?? MPV);
        const cands = candsOf(sn.fen, lines);
        if (!cands.length) {
          err(`engine re-check ${sideFamily}/${sn.id}: no lines`);
          continue;
        }
        const best = cands[0];
        const chosenCp = await evalMove(sn.fen, depth, sn.correct, cands);
        if (chosenCp === null) {
          err(`engine re-check ${sideFamily}/${sn.id}: no eval`);
          continue;
        }
        const loss = Math.max(0, best.cp - chosenCp);
        if (Math.abs(loss - sn.engine.lossCp) > 3) err(`engine re-check ${sideFamily}/${sn.id}: stored loss ${sn.engine.lossCp} vs ${loss}`);
        if (sn.engine.bestMove !== best.san) {
          const hit = cands.find((c) => c.san === sn.engine.bestMove);
          if (!hit || Math.abs(hit.cp - best.cp) > 2) err(`engine re-check ${sideFamily}/${sn.id}: bestMove ${sn.engine.bestMove} vs ${best.san}`);
        }
        sideChecked += 1;
      }
      // side lesson alternative evaluations
      for (const s of sideLessons) {
        const attach = nodes[s.attachNode];
        if (!attach) continue;
        const depth = s.engine.depth;
        const lines = await get("mpv", depth, attach.fen, attach.engine.multiPv ?? MPV);
        const cands = candsOf(attach.fen, lines);
        const cp = await evalMove(attach.fen, depth, s.alternativeMove, cands);
        if (cp === null) err(`engine re-check sideLesson ${s.id}: no eval for alternative`);
        else {
          if (Math.abs(cp - s.engine.altCp) > 3) err(`engine re-check sideLesson ${s.id}: altCp ${s.engine.altCp} vs ${cp}`);
          if (Math.abs(Math.max(0, attach.engine.bestCp - cp) - s.engine.lossCp) > 3) err(`engine re-check sideLesson ${s.id}: lossCp mismatch`);
        }
      }
    } finally {
      if (engine) await engine.close();
    }
  }

  // ---- compact decode equality + size target ----
  let compactSizes = null;
  if (compactTree && compactPatterns) {
    let dec;
    try {
      dec = decodeCompact(compactTree, compactPatterns);
    } catch (e) {
      err(`compact decode failed: ${e?.message ?? e}`);
    }
    if (dec) {
      const dn = dec.tree.nodes;
      if (Object.keys(dn).length !== ids.length) err("compact: node count differs");
      for (const id of ids) {
        const a = nodes[id];
        const b = dn[id];
        if (!b) {
          err(`compact: node ${id} missing after decode`);
          continue;
        }
        for (const f of ["parent", "correct", "pattern", "prompt", "why", "positionKey", "fen", "textSource", "chosenBy", "middlegamePlan"]) {
          if ((a[f] ?? null) !== (b[f] ?? null)) err(`compact node ${id}: ${f} differs after decode`);
        }
        if (JSON.stringify(a.path) !== JSON.stringify(b.path)) err(`compact node ${id}: path differs`);
        if (JSON.stringify(a.replies) !== JSON.stringify(b.replies)) err(`compact node ${id}: replies differ`);
        if (JSON.stringify((a.alternatives ?? []).map((x) => [x.san, x.evalCp, x.lossCp])) !== JSON.stringify((b.alternatives ?? []).map((x) => [x.san, x.evalCp, x.lossCp]))) err(`compact node ${id}: alternatives differ`);
        for (const f of ["depth", "bestMove", "bestCp", "playedCp", "lossCp", "label", "exception", "londonChoice", "pass", "chosenIsEngineBest", "chosenBy", "londonMove", "londonMoveCp", "londonMoveLossCp"]) {
          if (JSON.stringify(a.engine?.[f] ?? null) !== JSON.stringify(b.engine?.[f] ?? null)) err(`compact node ${id}: engine.${f} differs after decode`);
        }
      }
      if (dec.patterns.patterns.length !== patternById.size) err("compact: pattern count differs");
      for (const p of patternsDoc.patterns) {
        const q = dec.patterns.patterns.find((x) => x.id === p.id);
        if (!q) {
          err(`compact: pattern ${p.id} missing`);
          continue;
        }
        for (const f of ["name", "trigger", "cue", "response", "strategy"]) if (p[f] !== q[f]) err(`compact pattern ${p.id}: ${f} differs`);
        if (JSON.stringify(p.nodeIds) !== JSON.stringify(q.nodeIds)) err(`compact pattern ${p.id}: nodeIds differ`);
        if (p.nodeCount !== q.nodeCount || p.miniFen !== q.miniFen || p.exampleNode !== q.exampleNode) err(`compact pattern ${p.id}: derived fields differ`);
      }
      if (JSON.stringify(tree.sideLessons ?? []) !== JSON.stringify(dec.tree.sideLessons ?? [])) err("compact: sideLessons differ");
      if (JSON.stringify(tree.sideFamilies ?? []) !== JSON.stringify(dec.tree.sideFamilies ?? [])) err("compact: sideFamilies differ");
      if (JSON.stringify(tree.coverage) !== JSON.stringify(dec.tree.coverage)) err("compact: coverage differs");
      if (JSON.stringify(tree.families.map((f) => f.nodes)) !== JSON.stringify(dec.tree.families.map((f) => f.nodes))) err("compact: family node lists differ");
    }
    const gzTree = gzipSync(Buffer.from(rawCompactTree), { level: 9 }).length;
    const gzPat = gzipSync(Buffer.from(rawCompactPatterns), { level: 9 }).length;
    const brTree = brotliCompressSync(Buffer.from(rawCompactTree)).length;
    const brPat = brotliCompressSync(Buffer.from(rawCompactPatterns)).length;
    compactSizes = {
      treeRaw: Buffer.byteLength(rawCompactTree),
      patternsRaw: Buffer.byteLength(rawCompactPatterns),
      raw: Buffer.byteLength(rawCompactTree) + Buffer.byteLength(rawCompactPatterns),
      gzip: gzTree + gzPat,
      brotli: brTree + brPat,
    };
    if (compactSizes.gzip > COMPACT_GZIP_MAX) err(`compact gzip total ${compactSizes.gzip} > ${COMPACT_GZIP_MAX}`);
  }

  // ---- report ----
  const counts = {
    nodes: ids.length,
    legalNodes,
    edges: ids.reduce((s, id) => s + (nodes[id].replies?.length ?? 0), 0),
    leaves,
    fullGzip: gzipSync(Buffer.from(rawTree), { level: 9 }).length + gzipSync(Buffer.from(rawPatterns), { level: 9 }).length,
    families: tree.families?.length ?? 0,
    patterns: patternById.size,
    plans: planById.size,
    legacyLines: tree.legacyLines?.length ?? 0,
    repoTargets: lichess.length,
    coverage: {
      total: covList.length,
      exact: covList.filter((c) => c.status === "exact").length,
      transposition: covList.filter((c) => c.status === "transposition").length,
      sideLesson: covList.filter((c) => c.status === "side-lesson").length,
      missing: covList.filter((c) => c.status === "missing").length,
    },
    sideLessons: sideLessons.length,
    sideFamilies: sideFamilies.length,
    sideNodes: sideNodeAll.length,
    londonChoice: londonChoices,
    exception: exceptions,
    maxPlies: Math.max(0, ...ids.map((id) => (nodes[id].path?.length ?? 0) + 1)),
    depth18: ids.filter((id) => nodes[id].engine?.depth >= D_EARLY).length,
    engineChecked: skipEngine ? "skipped" : engineChecked,
    sideEngineChecked: skipEngine ? "skipped" : sideChecked,
    compact: compactSizes,
    personalScanFiles: scanned,
  };
  if (errors.length) {
    console.error(`validate-london-next: FAIL (${errors.length} error${errors.length === 1 ? "" : "s"})`);
    for (const e of errors.slice(0, 80)) console.error(`  - ${e}`);
    console.error(`Counts: ${JSON.stringify(counts)}`);
    process.exit(1);
  }
  console.log("validate-london-next: PASS");
  console.log(`Counts: ${JSON.stringify(counts)}`);
  console.log(`Personal-data scan: ${scanned} files under app/content, no handle found`);
  console.log(`One correct White move per position: ${byKey.size} main positions; side-lesson nodes ${sideNodeAll.length}; London move set enforced on main non-exception nodes`);
  console.log(`15/35 rule re-checked on ${engineChecked} main + ${sideChecked} side nodes; exceptions ${exceptions}; London choices ${londonChoices}`);
  console.log(`Coverage: ${counts.coverage.exact} exact, ${counts.coverage.transposition} transposition, ${counts.coverage.sideLesson} side-lesson, ${counts.coverage.missing} missing (all missing [CONFIRM])`);
  console.log(`Compact: raw ${compactSizes?.raw}, gzip ${compactSizes?.gzip} (target <= ${COMPACT_GZIP_MAX}), brotli ${compactSizes?.brotli}; decode equality checked`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
