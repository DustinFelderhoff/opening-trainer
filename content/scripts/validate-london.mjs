// Token-free validator for app/content/london/tree.json + patterns.json.
// Exits 0 only when every check passes:
//  - schema, source/licence, engine parameters (Stockfish 17.1 lite-single,
//    MultiPV 6, depth >= 18 for path length <= 10 else >= 14, tolerance 15 cp)
//  - every FEN legal, positionKey matches, every path/move/reply legal (chess.js)
//  - ONE correct White move per node AND per unique position (no position asks two moves)
//  - 15 cp rule: every node's selected move is within 15 cp of the engine best at
//    the node's stored depth (re-checked with the build cache / Stockfish)
//  - alternatives: 2-3 plausible wrong White moves, each with evalCp and lossCp
//    consistent with engine.bestCp (re-checked against the engine lines)
//  - patterns.json: 10-15 cards, authored fields present, legal mini FEN,
//    nodeIds == exactly the nodes referencing that pattern, exampleNode valid
//  - single root, reachability, edge/parent consistency, terminal flags
//  - >= 6 Black first-reply families with teaching order 1..N
//  - every London line id in app/src/data/repertoire.json is mapped (none dropped)
// Usage (from app/content): node scripts/validate-london.mjs [--skip-engine]

import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Chess } from "chess.js";
import { Engine, ENGINE_LABEL } from "./lib/engine.mjs";
import { GATE_CLAMP_CP } from "./lib/checkpoint-gate.mjs";
import { readRepertoire } from "./lib/opening-repertoire.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_ROOT = path.resolve(HERE, "..");
const REPO_ROOT = path.resolve(CONTENT_ROOT, "../..");
const TREE_FILE = path.join(CONTENT_ROOT, "london", "tree.json");
const PATTERNS_FILE = path.join(CONTENT_ROOT, "london", "patterns.json");
const REPERTOIRE_FILE = path.join(REPO_ROOT, "app/src/data/repertoire.json");
const CACHE_FILE = path.join(CONTENT_ROOT, ".cache", "london-tree-v2.json");

const TOLERANCE_CP = 15;
const DEPTH_EARLY = 18;
const EARLY_MAX_PATH = 10;
const DEPTH_LATE = 14;
const MULTIPV = 6;
const CACHE_VERSION = `${ENGINE_LABEL}|mpv${MULTIPV}|v2`;

const errors = [];
function err(message) {
  errors.push(message);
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
function legalMoves(fen) {
  try {
    return new Set(new Chess(fen).moves());
  } catch {
    return new Set();
  }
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
function isNonEmptyLine(text) {
  return typeof text === "string" && text.trim().length > 0 && !/[\r\n]/.test(text);
}

async function main() {
  const skipEngine = process.argv.includes("--skip-engine");
  let tree;
  let patternsDoc;
  try {
    tree = JSON.parse(await readFile(TREE_FILE, "utf8"));
  } catch (error) {
    console.error(`validate-london: cannot read ${TREE_FILE}: ${error?.message ?? error}`);
    process.exit(1);
  }
  try {
    patternsDoc = JSON.parse(await readFile(PATTERNS_FILE, "utf8"));
  } catch (error) {
    err(`cannot read ${PATTERNS_FILE}: ${error?.message ?? error}`);
  }

  // ---- schema / metadata ----
  if (tree.schema !== 1) err("tree.schema must be 1");
  for (const field of ["contentId", "title", "source", "licence", "generator"]) {
    if (typeof tree[field] !== "string" || !tree[field].trim()) err(`top-level ${field} missing`);
  }
  if (!/CC0|original/i.test(String(tree.licence))) err("licence must state the original/CC0 basis");
  if (!/chess\.js/.test(String(tree.source)) || !/Stockfish/.test(String(tree.source))) {
    err("source must name chess.js and Stockfish provenance");
  }
  if (tree.engine?.engine !== ENGINE_LABEL) err(`engine.engine must be ${ENGINE_LABEL}`);
  if (!(tree.engine?.depthEarly >= DEPTH_EARLY)) err(`engine.depthEarly must be >= ${DEPTH_EARLY}`);
  if (!(tree.engine?.depthLate >= DEPTH_LATE)) err(`engine.depthLate must be >= ${DEPTH_LATE}`);
  if (tree.engine?.toleranceCp !== TOLERANCE_CP) err(`engine.toleranceCp must be ${TOLERANCE_CP}`);
  if (!(tree.engine?.multiPv >= MULTIPV)) err(`engine.multiPv must be >= ${MULTIPV}`);
  if (!tree.engine?.policy || !/15/.test(tree.engine.policy)) err("engine.policy must state the 15 cp rule");
  if (tree.patternsFile !== "patterns.json") err('tree.patternsFile must be "patterns.json"');

  const nodes = tree.nodes && typeof tree.nodes === "object" ? tree.nodes : {};
  const ids = Object.keys(nodes);
  if (ids.length === 0) err("tree has no nodes");
  if (!nodes[tree.root]) err(`root node "${tree.root}" missing`);
  else if (nodes[tree.root].parent !== null) err("root node must have parent null");
  if (nodes[tree.root] && nodes[tree.root].correct !== "d4") err("root move must be the London commitment 1.d4");

  // ---- patterns ----
  const patternById = new Map();
  const patternMembers = new Map(); // patternId -> [nodeId] from tree
  if (patternsDoc) {
    if (patternsDoc.schema !== 1) err("patterns.schema must be 1");
    if (!/CC0|original/i.test(String(patternsDoc.licence ?? ""))) err("patterns licence must state the original/CC0 basis");
    if (typeof patternsDoc.source !== "string" || !/chess\.js/.test(patternsDoc.source) || !/Stockfish/.test(patternsDoc.source)) {
      err("patterns.source must name chess.js and Stockfish provenance");
    }
    const list = Array.isArray(patternsDoc.patterns) ? patternsDoc.patterns : [];
    if (list.length < 10 || list.length > 15) err(`patterns count must be 10-15 (found ${list.length})`);
    for (const p of list) {
      if (!p || typeof p.id !== "string" || !/^pat-[a-z0-9-]+$/.test(p.id)) {
        err(`pattern bad id: ${p?.id}`);
        continue;
      }
      if (patternById.has(p.id)) err(`duplicate pattern id ${p.id}`);
      for (const field of ["name", "trigger", "cue", "response", "idea", "strategy"]) {
        if (typeof p[field] !== "string" || p[field].trim().length < 8) err(`pattern ${p.id}: ${field} missing/short`);
      }
      if (!isNonEmptyLine(p.cue)) err(`pattern ${p.id}: cue must be a single non-empty line`);
      if (typeof p.strategy === "string" && p.strategy.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 10).length < 2) {
        err(`pattern ${p.id}: strategy must be at least 2 sentences`);
      }
      if (typeof p.miniFen !== "string") err(`pattern ${p.id}: miniFen missing`);
      else {
        try {
          const c = new Chess(p.miniFen);
          if (positionKey(c) === "") err(`pattern ${p.id}: miniFen invalid`);
        } catch (error) {
          err(`pattern ${p.id}: miniFen illegal: ${error?.message ?? error}`);
        }
      }
      if (!Array.isArray(p.nodeIds) || p.nodeIds.length < 1) err(`pattern ${p.id}: nodeIds empty`);
      else {
        if (new Set(p.nodeIds).size !== p.nodeIds.length) err(`pattern ${p.id}: duplicate nodeIds`);
        if (p.nodeCount !== p.nodeIds.length) err(`pattern ${p.id}: nodeCount != nodeIds length`);
        if (!p.nodeIds.includes(p.exampleNode)) err(`pattern ${p.id}: exampleNode not in nodeIds`);
        if (nodes[p.exampleNode] && p.miniFen !== nodes[p.exampleNode].fen) err(`pattern ${p.id}: miniFen != exampleNode.fen`);
      }
      patternById.set(p.id, p);
    }
    if (patternsDoc.counts?.patterns !== list.length) err("patterns.counts.patterns mismatch");
    if (patternsDoc.counts?.nodesAssigned !== ids.length) err("patterns.counts.nodesAssigned != node count");
  }

  // ---- per-node checks ----
  const byPosition = new Map();
  let legalNodes = 0;
  const depth18 = { count: 0 };
  for (const id of ids) {
    const n = nodes[id];
    if (!n || typeof n !== "object") {
      err(`node ${id}: not an object`);
      continue;
    }
    if (n.id !== id) err(`node key ${id} != node.id ${n.id}`);
    if (!Array.isArray(n.path) || n.path.length % 2 !== 0) {
      err(`node ${id}: path must be an even-length SAN list (or empty at root)`);
      continue;
    }
    if (!isNonEmptyLine(n.prompt)) err(`node ${id}: prompt must be a non-empty single line`);
    if (typeof n.why !== "string" || n.why.trim().length < 20) err(`node ${id}: why missing/short`);
    if (typeof n.plan !== "string" || !n.plan.trim()) err(`node ${id}: plan missing`);
    if (typeof n.correct !== "string") {
      err(`node ${id}: correct must be exactly one move string`);
      continue;
    }
    if (Array.isArray(n.alternatives) === false) err(`node ${id}: alternatives array missing`);
    if (typeof n.pattern !== "string" || !patternById.has(n.pattern)) {
      err(`node ${id}: pattern "${n.pattern}" not in patterns.json`);
    } else {
      if (!patternMembers.has(n.pattern)) patternMembers.set(n.pattern, []);
      patternMembers.get(n.pattern).push(id);
    }
    if (!["authored", "engine"].includes(n.textSource)) err(`node ${id}: textSource must be authored|engine`);
    if (!["engine", "london-book", "repertoire-root"].includes(n.chosenBy)) err(`node ${id}: chosenBy invalid`);

    const c = replay(n.path);
    if (!c) {
      err(`node ${id}: illegal path [${n.path.join(" ")}]`);
      continue;
    }
    if (n.lastBlackMove !== (n.path.length ? n.path[n.path.length - 1] : null)) err(`node ${id}: lastBlackMove mismatch`);
    if (c.turn() !== "w") err(`node ${id}: node position is not White to move`);
    if (n.fen !== c.fen()) err(`node ${id}: fen does not match path replay`);
    const key = positionKey(c);
    if (n.positionKey !== key) err(`node ${id}: positionKey mismatch`);
    if (byPosition.has(key)) {
      const prior = byPosition.get(key);
      if (prior.correct !== n.correct) err(`position ${key}: TWO different correct moves (${prior.correct} in ${prior.id}, ${n.correct} in ${id})`);
      else err(`position ${key}: duplicate nodes ${prior.id} and ${id}`);
    } else byPosition.set(key, { correct: n.correct, id });

    let mv;
    try {
      mv = c.move(n.correct);
    } catch (error) {
      err(`node ${id}: correct move "${n.correct}" illegal: ${error?.message ?? error}`);
      continue;
    }
    if (!mv) {
      err(`node ${id}: correct move "${n.correct}" illegal`);
      continue;
    }
    if (mv.san !== n.correct) err(`node ${id}: correct SAN mismatch`);
    if (n.correctUci !== mv.from + mv.to + (mv.promotion ?? "")) err(`node ${id}: correctUci mismatch`);
    legalNodes += 1;

    // Engine evidence (stored).
    const e = n.engine;
    const expectDepth = n.path.length <= EARLY_MAX_PATH ? DEPTH_EARLY : DEPTH_LATE;
    if (!e || typeof e !== "object") {
      err(`node ${id}: engine evidence missing`);
    } else {
      if (e.engine !== ENGINE_LABEL) err(`node ${id}: engine label ${e.engine}`);
      if (!(e.depth >= expectDepth)) err(`node ${id}: engine depth ${e.depth} < required ${expectDepth} (path ${n.path.length})`);
      if (e.depth === DEPTH_EARLY) depth18.count += 1;
      if (e.toleranceCp !== TOLERANCE_CP) err(`node ${id}: tolerance ${e.toleranceCp}`);
      if (e.multiPv !== MULTIPV) err(`node ${id}: multiPv ${e.multiPv}`);
      if (!["cp", "mate"].includes(e.bestMove ? "cp" : "x") || typeof e.bestMove !== "string" || !e.bestMove) err(`node ${id}: engine.bestMove missing`);
      for (const f of ["bestCp", "playedCp", "lossCp"]) if (typeof e[f] !== "number") err(`node ${id}: engine.${f} not a number`);
      if (typeof e.bestCp === "number" && typeof e.playedCp === "number" && typeof e.lossCp === "number") {
        if (Math.abs(Math.max(0, e.bestCp - e.playedCp) - e.lossCp) > 1e-6) err(`node ${id}: lossCp != max(0, bestCp - playedCp)`);
        if (e.lossCp > TOLERANCE_CP) err(`node ${id}: lossCp ${e.lossCp} exceeds ${TOLERANCE_CP} cp`);
        if (e.playedCp > e.bestCp) err(`node ${id}: playedCp ${e.playedCp} > bestCp ${e.bestCp}`);
      }
      if (e.pass !== (typeof e.lossCp === "number" && e.lossCp <= TOLERANCE_CP)) err(`node ${id}: engine.pass inconsistent`);
      if (e.chosenIsEngineBest !== (n.correct === e.bestMove)) err(`node ${id}: chosenIsEngineBest inconsistent`);
      if (e.bestMove && !legalMoves(n.fen).has(e.bestMove)) err(`node ${id}: engine.bestMove ${e.bestMove} not legal`);
      if (e.rootCommitment !== (id === tree.root)) err(`node ${id}: rootCommitment flag wrong`);
      const expectedBy = id === tree.root ? "repertoire-root" : n.correct === e.bestMove ? "engine" : "london-book";
      // A node where authored move == engine best has chosenBy engine; generated engine moves too.
      if (n.chosenBy !== expectedBy && !(expectedBy === "engine" && n.chosenBy === "engine")) err(`node ${id}: chosenBy ${n.chosenBy} != ${expectedBy}`);
      if (id !== tree.root && n.chosenBy === "london-book" && !(e.lossCp <= TOLERANCE_CP)) err(`node ${id}: book move outside 15 cp`);
    }

    // Wrong-move evaluations (top 2-3 plausible alternatives, excluding the engine best).
    if (Array.isArray(n.alternatives)) {
      if (n.alternatives.length < 2 || n.alternatives.length > 3) err(`node ${id}: alternatives must have 2-3 entries (found ${n.alternatives.length})`);
      const legal = legalMoves(n.fen);
      const seen = new Set();
      for (const a of n.alternatives) {
        if (!a || typeof a.san !== "string" || !a.san) {
          err(`node ${id}: bad alternative entry`);
          continue;
        }
        if (!legal.has(a.san)) err(`node ${id}: alternative ${a.san} not legal`);
        if (a.san === n.correct) err(`node ${id}: alternative ${a.san} equals correct move`);
        if (a.san === n.engine?.bestMove) err(`node ${id}: alternative ${a.san} is the engine best move`);
        if (seen.has(a.san)) err(`node ${id}: duplicate alternative ${a.san}`);
        seen.add(a.san);
        if (typeof a.evalCp !== "number") err(`node ${id}: alternative ${a.san} evalCp missing`);
        if (typeof a.lossCp !== "number") err(`node ${id}: alternative ${a.san} lossCp missing`);
        if (typeof a.evalCp === "number" && typeof a.lossCp === "number" && typeof n.engine?.bestCp === "number") {
          if (Math.abs(Math.max(0, n.engine.bestCp - a.evalCp) - a.lossCp) > 1e-6) {
            err(`node ${id}: alternative ${a.san} lossCp != max(0, bestCp - evalCp)`);
          }
          if (a.lossCp <= 0) err(`node ${id}: alternative ${a.san} has no loss`);
        }
        if (typeof a.uci !== "string" || uciToSan(n.fen, a.uci) !== a.san) err(`node ${id}: alternative ${a.san} uci mismatch`);
      }
    }

    // Replies syntax.
    if (!Array.isArray(n.replies)) err(`node ${id}: replies must be an array`);
    else {
      const s = new Set();
      for (const r of n.replies) {
        if (!r || typeof r.san !== "string" || typeof r.child !== "string") {
          err(`node ${id}: bad reply entry`);
          continue;
        }
        if (s.has(r.san)) err(`node ${id}: duplicate reply ${r.san}`);
        s.add(r.san);
      }
    }
    if (typeof n.terminal !== "boolean") err(`node ${id}: terminal boolean missing`);
    else if (n.terminal !== (Array.isArray(n.replies) && n.replies.length === 0)) err(`node ${id}: terminal flag disagrees with replies`);
  }

  // pattern membership must match exactly
  for (const p of patternById.values()) {
    const actual = patternMembers.get(p.id) ?? [];
    const listed = Array.isArray(p.nodeIds) ? p.nodeIds : [];
    const setA = new Set(actual);
    const setL = new Set(listed);
    for (const x of setA) if (!setL.has(x)) err(`pattern ${p.id}: node ${x} references it but is not in nodeIds`);
    for (const x of setL) if (!setA.has(x)) err(`pattern ${p.id}: nodeIds lists ${x} but node.pattern differs`);
  }
  for (const id of ids) {
    if (!nodes[id]?.pattern || !patternById.has(nodes[id].pattern)) err(`node ${id}: missing pattern assignment`);
  }

  // ---- edges: legality + reachability ----
  for (const id of ids) {
    const n = nodes[id];
    if (!Array.isArray(n.replies)) continue;
    for (const r of n.replies) {
      const child = nodes[r.child];
      if (!child) {
        err(`node ${id}: reply ${r.san} points to missing node ${r.child}`);
        continue;
      }
      const afterMove = replay([...n.path, n.correct]);
      if (!afterMove) continue;
      if (!afterMove.moves().includes(r.san)) {
        err(`node ${id}: Black reply ${r.san} illegal after ${n.correct}`);
        continue;
      }
      afterMove.move(r.san);
      if (positionKey(afterMove) !== child.positionKey) err(`node ${id} --${r.san}--> ${r.child}: child position mismatch`);
      if (child.parent !== id && (!child.parent || !nodes[child.parent])) err(`node ${id} --${r.san}--> ${r.child}: child has no valid canonical parent`);
    }
  }
  const reachable = new Set();
  if (nodes[tree.root]) {
    const stack = [tree.root];
    while (stack.length) {
      const id = stack.pop();
      if (reachable.has(id) || !nodes[id]) continue;
      reachable.add(id);
      for (const r of nodes[id].replies ?? []) stack.push(r.child);
    }
  }
  for (const id of ids) if (!reachable.has(id)) err(`node ${id} is unreachable from root`);
  // every non-root node must be the target of at least one legal edge
  const targets = new Set();
  for (const id of ids) for (const r of nodes[id].replies ?? []) targets.add(r.child);
  for (const id of ids) if (id !== tree.root && !targets.has(id)) err(`node ${id} is not the target of any reply edge`);
  for (const id of ids) {
    const n = nodes[id];
    if (id === tree.root) continue;
    if (!n.parent || !nodes[n.parent]) {
      err(`node ${id}: parent ${n.parent} missing`);
      continue;
    }
    const direct = (nodes[n.parent].replies ?? []).find((r) => r.child === id);
    if (!direct) {
      const anyEdge = Object.values(nodes).some((p) =>
        (p.replies ?? []).some((r) => r.child === id && replay([...p.path, p.correct, r.san]) && positionKey(replay([...p.path, p.correct, r.san])) === n.positionKey),
      );
      if (!anyEdge) err(`node ${id}: no legal edge reaches it`);
    }
  }

  // ---- families / teaching order ----
  const rootNode = nodes[tree.root];
  if (!Array.isArray(tree.families) || tree.families.length < 6) {
    err(`at least 6 Black first-reply families required (found ${tree.families?.length ?? 0})`);
  } else if (rootNode) {
    const seenFirst = new Set();
    for (const f of tree.families) {
      if (!f || typeof f.firstMove !== "string" || !f.firstMove) {
        err("family missing firstMove");
        continue;
      }
      if (seenFirst.has(f.firstMove)) err(`duplicate family firstMove ${f.firstMove}`);
      seenFirst.add(f.firstMove);
      const edge = (rootNode.replies ?? []).find((r) => r.san === f.firstMove);
      if (!edge) {
        err(`family ${f.id}: root has no reply ${f.firstMove}`);
        continue;
      }
      if (f.rootNode !== edge.child) err(`family ${f.id}: rootNode must be root reply child ${edge.child}`);
      if (!(f.nodeCount >= 1) || !Array.isArray(f.nodes) || f.nodes.length !== f.nodeCount) {
        err(`family ${f.id}: nodeCount/nodes mismatch`);
      } else {
        const set = new Set(f.nodes);
        for (const nid of f.nodes) if (!nodes[nid]) err(`family ${f.id}: unknown node ${nid}`);
        if (!set.has(f.rootNode)) err(`family ${f.id}: rootNode not in nodes`);
        const st = [f.rootNode];
        const seen = new Set();
        while (st.length) {
          const x = st.pop();
          if (seen.has(x) || !nodes[x]) continue;
          seen.add(x);
          for (const r of nodes[x].replies ?? []) st.push(r.child);
        }
        for (const x of seen) if (!set.has(x)) err(`family ${f.id}: reachable node ${x} not listed`);
        for (const x of f.nodes) if (!seen.has(x)) err(`family ${f.id}: listed node ${x} not reachable from family root`);
      }
      if (!Number.isInteger(f.teachingOrder) || f.teachingOrder < 1) err(`family ${f.id}: teachingOrder missing`);
    }
    const orders = tree.families.map((f) => f.teachingOrder).sort((a, b) => a - b);
    for (let i = 0; i < orders.length; i += 1) if (orders[i] !== i + 1) err("family teachingOrder must be 1..N without gaps");
  }
  if (!Array.isArray(tree.teachingOrder?.families) || tree.teachingOrder.families.length !== (tree.families?.length ?? 0)) {
    err("teachingOrder.families must list every family");
  }

  // ---- legacy mapping ----
  let legacyLines = [];
  try {
    const lines = await readRepertoire(REPERTOIRE_FILE);
    legacyLines = lines.filter((l) => l.group === "London System");
  } catch (error) {
    err(`cannot read repertoire for legacy check: ${error?.message ?? error}`);
  }
  const legacyMap = new Map((tree.legacyLines ?? []).map((l) => [l.lineId, l]));
  for (const line of legacyLines) {
    const m = legacyMap.get(line.id);
    if (!m) {
      err(`legacy London line id missing from tree.legacyLines: ${line.id}`);
      continue;
    }
    if (!nodes[m.mappedTo]) err(`legacy ${line.id}: mappedTo unknown node ${m.mappedTo}`);
    if (!(m.matchedPlies >= 1)) err(`legacy ${line.id}: matchedPlies missing`);
    if (m.legacyPlies !== line.moves.length) err(`legacy ${line.id}: legacyPlies mismatch`);
    if (m.referenceOnly !== true) err(`legacy ${line.id}: referenceOnly must be true`);
  }
  if ((tree.legacyLines ?? []).length !== legacyLines.length) err("legacyLines count != London lines in repertoire");

  // ---- engine re-check (cache + Stockfish) ----
  let engineChecked = 0;
  if (!skipEngine && legalNodes > 0) {
    const cache = new Map();
    try {
      const data = JSON.parse(await readFile(CACHE_FILE, "utf8"));
      if (data?.version === CACHE_VERSION && data?.results && typeof data.results === "object") {
        for (const [k, v] of Object.entries(data.results)) if (Array.isArray(v) && v.length) cache.set(k, v);
      }
    } catch {
      // no cache; engine runs
    }
    let engine = null;
    let dirty = false;
    const getLines = async (depth, fen, mpv) => {
      const k = `${depth}|${fen}`;
      const hit = cache.get(k);
      if (hit) return hit;
      if (!engine) {
        engine = new Engine();
        await engine.start();
      }
      const r = await engine.analyse(fen, { depth, multipv: mpv, timeoutMs: 180000 });
      const lines = r.lines.map((l) => ({
        multipv: l.multipv,
        uci: l.pvUci[0],
        score: { type: l.score.type, value: l.score.value },
        pv: (l.pvUci ?? []).slice(0, 5),
      }));
      cache.set(k, lines);
      dirty = true;
      return lines;
    };
    const getSingle = async (depth, fen) => {
      const k = `single|${depth}|${fen}`;
      const hit = cache.get(k);
      if (hit) return hit;
      const lines = await getLines(depth, fen, 1);
      cache.set(k, lines);
      return lines;
    };
    try {
      for (const id of ids) {
        const n = nodes[id];
        if (typeof n.correct !== "string" || !n.engine || typeof n.engine.depth !== "number") continue;
        const before = replay(n.path);
        if (!before) continue;
        const depth = n.engine.depth;
        const lines = await getLines(depth, n.fen, MULTIPV);
        const cands = [];
        for (const l of lines) {
          const san = uciToSan(n.fen, l.uci);
          if (san) cands.push({ san, cp: scoreCp(l.score) });
        }
        if (!cands.length) {
          err(`node ${id}: engine re-check returned no lines`);
          continue;
        }
        const bestCp = cands[0].cp;
        let playedCp = null;
        const chosenCand = cands.find((c) => c.san === n.correct);
        if (chosenCand) playedCp = chosenCand.cp;
        else {
          const afterBoard = new Chess(n.fen);
          afterBoard.move(n.correct);
          const single = await getSingle(depth, afterBoard.fen());
          playedCp = -scoreCp(single[0].score); // Black to move -> negate to White POV
        }
        const loss = Math.max(0, bestCp - playedCp);
        if (loss > TOLERANCE_CP) {
          err(`node ${id}: ${n.correct} loses ${loss} cp vs best ${cands[0].san} at depth ${depth} (bestCp ${bestCp}, playedCp ${playedCp})`);
        }
        if (Math.abs(loss - n.engine.lossCp) > 3) {
          err(`node ${id}: stored lossCp ${n.engine.lossCp} differs from re-check ${loss}`);
        }
        if (n.engine.bestMove && cands[0].san !== n.engine.bestMove) {
          // A stored best move that is still within tolerance of the re-checked best is allowed only if equal score; report drift.
          const stored = cands.find((c) => c.san === n.engine.bestMove);
          if (!stored || Math.abs(stored.cp - bestCp) > 2) err(`node ${id}: stored bestMove ${n.engine.bestMove} differs from re-check ${cands[0].san}`);
        }
        // alternatives must appear in the engine lines with consistent evals
        for (const a of Array.isArray(n.alternatives) ? n.alternatives : []) {
          const hit = cands.find((c) => c.san === a.san);
          if (!hit) err(`node ${id}: alternative ${a.san} not in engine top lines`);
          else if (typeof a.evalCp === "number" && Math.abs(hit.cp - a.evalCp) > 2) {
            err(`node ${id}: alternative ${a.san} evalCp ${a.evalCp} differs from engine ${hit.cp}`);
          }
        }
        engineChecked += 1;
      }
    } finally {
      if (engine) await engine.close();
      if (dirty) {
        try {
          await mkdir(path.dirname(CACHE_FILE), { recursive: true });
          const results = {};
          for (const k of [...cache.keys()].sort()) results[k] = cache.get(k);
          await writeFile(CACHE_FILE, `${JSON.stringify({ version: CACHE_VERSION, note: "Stockfish MultiPV 6 (and single) evals keyed depth|FEN, side-to-move POV. Generated by scripts/build-london-tree.mjs.", results })}\n`, "utf8");
        } catch {
          /* ignore cache write errors */
        }
      }
    }
  }

  // ---- report ----
  const counts = {
    nodes: ids.length,
    legalNodes,
    edges: ids.reduce((s, id) => s + (nodes[id].replies?.length ?? 0), 0),
    families: tree.families?.length ?? 0,
    patterns: patternById.size,
    legacyLines: tree.legacyLines?.length ?? 0,
    repoTargets: legacyLines.length,
    engineChecked: skipEngine ? "skipped" : engineChecked,
    maxPlies: Math.max(0, ...ids.map((id) => (nodes[id].path?.length ?? 0) + 1)),
    depth18: ids.filter((id) => nodes[id].engine?.depth === DEPTH_EARLY).length,
  };
  if (errors.length) {
    console.error(`validate-london: FAIL (${errors.length} error${errors.length === 1 ? "" : "s"})`);
    for (const e of errors) console.error(`  - ${e}`);
    console.error(`Counts: ${JSON.stringify(counts)}`);
    process.exit(1);
  }
  console.log("validate-london: PASS");
  console.log(`Counts: ${JSON.stringify(counts)}`);
  console.log(`One correct White move per position: ${byPosition.size} unique positions checked; 15 cp rule re-checked on ${engineChecked} nodes`);
  console.log(`Patterns: ${patternById.size} cards, ${ids.length} nodes assigned; legacy London ids mapped: ${counts.legacyLines}/${counts.repoTargets}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
