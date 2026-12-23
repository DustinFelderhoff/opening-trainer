// Compact encoding + loader contract for the London "next" output.
// Goal: a lazy payload whose tree + patterns gzip total is <= 40 kB.
//
// Compact tree node `nodes[id]` fields:
//   p  parent node id | null
//   m  path (SAN array from the start position to this White-to-move node)
//   c  correct (the single recommended White move)
//   pt pattern id
//   w  why text
//   pr prompt: ONLY when textSource==="authored" (otherwise prompt = pattern.cue)
//   e  engine: { d, bm, bc, pc, lc, lb, lm?, lmc?, lml? }
//        d depth, bm bestMove, bc bestCp, pc playedCp, lc lossCp (of the taught
//        move), lb label (null inside 15 cp), lm londonMove, lmc londonMoveCp,
//        lml londonMoveLossCp (only on [CONFIRM] exception nodes)
//   al alternatives: [[san, evalCp, lossCp], ...]
//   r  replies: [[san, childId], ...]
// Omitted (derived by the loader): fen, positionKey, correctUci, terminal, plan,
//   textSource, chosenBy, family/families, assets/first moves, aliases,
//   alternatives[].uci, engine constants and derived flags.
//
// Compact patterns: [{ id, name, trigger, cue, response, strategy }] only;
//   nodeIds/exampleNode/miniFen/nodeCount are derived from tree nodes (`pt`).
//
// Loader contract (decodeCompact):
//   1. Replay `m` from the initial position with chess.js -> fen, positionKey.
//   2. terminal = r.length === 0; prompt = pr ?? pattern.cue;
//      textSource = pr ? "authored" : "engine";
//      correctUci from the legal move `c`; plan = null (or recompute in app).
//   3. engine: add engine label, multiPv, toleranceCp (15), hardCapCp (35),
//      exception = lml !== undefined, londonChoice = !exception && lc > 15,
//      pass = lc <= 15, withinHardCap = !exception,
//      chosenIsEngineBest = c === bm,
//      chosenBy = root ? "repertoire-root" : exception ? "confirm-exception" :
//        c === bm ? "engine" : lc <= 15 ? "london-book" : "london-choice";
//      rootCommitment = parent === null.
//   4. alternatives: uci derived from san at the node fen.
//   5. replies -> [{san, child}].
//   6. families[].nodes = reachable nodes from rootNode (DFS over replies);
//      node.family/families derived from those lists.
//   7. patterns: nodeIds = nodes with pt===id (node order), nodeCount = len,
//      exampleNode = first (non-root if possible), miniFen = node.fen.
//   sideLessons and sideFamilies are stored as-is (already small).

import { Chess } from "chess.js";
import { ENGINE_LABEL } from "./engine.mjs";

export const COMPACT_FORMAT = "london-next-compact/1";
export const COMPACT_ENGINE = {
  engine: ENGINE_LABEL,
  depthEarly: 18,
  depthLate: 14,
  multiPv: 8,
  toleranceCp: 15,
  hardCapCp: 35,
};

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
  for (const san of moves) c.move(san);
  return c;
}

export function encodeCompact(tree, patternsDoc) {
  const nodes = {};
  for (const [id, n] of Object.entries(tree.nodes)) {
    const e = n.engine ?? {};
    const ce = {
      d: e.depth,
      bm: e.bestMove,
      bc: e.bestCp,
      pc: e.playedCp,
      lc: e.lossCp,
      lb: e.label ?? null,
    };
    if (e.exception) {
      ce.lm = e.londonMove;
      ce.lmc = e.londonMoveCp;
      ce.lml = e.londonMoveLossCp;
    }
    const cn = {
      p: n.parent,
      m: n.path,
      c: n.correct,
      pt: n.pattern,
      w: n.why,
      e: ce,
      al: (n.alternatives ?? []).map((a) => [a.san, a.evalCp, a.lossCp]),
      r: (n.replies ?? []).map((r) => [r.san, r.child]),
    };
    if (n.textSource === "authored") cn.pr = n.prompt;
    if (n.middlegamePlan) cn.mg = n.middlegamePlan;
    nodes[id] = cn;
  }
  const compactTree = {
    format: COMPACT_FORMAT,
    schema: 1,
    contentId: tree.contentId,
    title: tree.title,
    source: tree.source,
    licence: tree.licence,
    generator: tree.generator,
    generatedAt: tree.generatedAt,
    outputScope: tree.outputScope,
    nodeIdPolicy: tree.nodeIdPolicy,
    engine: {
      ...COMPACT_ENGINE,
      earlyRule: tree.engine.earlyRule,
      londonMoveSet: tree.engine.londonMoveSet,
      selection: tree.engine.selection,
      missMessage: tree.engine.missMessage,
    },
    source365: tree.source365,
    counts: tree.counts,
    rootDecision: tree.rootDecision,
    system: tree.system,
    teachingOrder: tree.teachingOrder,
    middlegameEntry: tree.middlegameEntry,
    sideLessonPolicy: tree.sideLessonPolicy,
    patternsFile: "patterns.json",
    root: tree.root,
    families: tree.families.map((f) => ({
      id: f.id,
      firstMove: f.firstMove,
      label: f.label,
      note: f.note,
      rootNode: f.rootNode,
      teachingOrder: f.teachingOrder,
      ownCount: f.ownCount,
    })),
    nodes,
    legacyLines: tree.legacyLines,
    coverage: tree.coverage,
    idDiff: tree.idDiff,
    sideLessons: tree.sideLessons ?? [],
    sideFamilies: tree.sideFamilies ?? [],
  };
  const compactPatterns = {
    format: COMPACT_FORMAT,
    schema: 1,
    contentId: patternsDoc.contentId,
    title: patternsDoc.title,
    source: patternsDoc.source,
    licence: patternsDoc.licence,
    generator: patternsDoc.generator,
    generatedAt: patternsDoc.generatedAt,
    treeFile: "tree.json",
    patterns: patternsDoc.patterns.map((p) => ({
      id: p.id,
      name: p.name,
      trigger: p.trigger,
      cue: p.cue,
      response: p.response,
      strategy: p.strategy,
    })),
  };
  return { tree: compactTree, patterns: compactPatterns };
}

export function decodeCompact(compactTree, compactPatterns) {
  if (compactTree?.format !== COMPACT_FORMAT || compactPatterns?.format !== COMPACT_FORMAT) {
    throw new Error(`decodeCompact: unsupported format`);
  }
  const cueById = new Map((compactPatterns.patterns ?? []).map((p) => [p.id, p.cue]));
  const patById = new Map((compactPatterns.patterns ?? []).map((p) => [p.id, p]));
  const nodes = {};
  const engineTop = compactTree.engine;
  for (const [id, cn] of Object.entries(compactTree.nodes ?? {})) {
    const c = replay(cn.m);
    const fen = c.fen();
    const key = positionKey(c);
    const mv = c.move(cn.c);
    const correctUci = mv.from + mv.to + (mv.promotion ?? "");
    const prompt = cn.pr ?? cueById.get(cn.pt) ?? "";
    const e = cn.e ?? {};
    const exception = e.lml !== undefined;
    const engine = {
      engine: engineTop.engine ?? COMPACT_ENGINE.engine,
      depth: e.d,
      multiPv: engineTop.multiPv ?? COMPACT_ENGINE.multiPv,
      toleranceCp: engineTop.toleranceCp ?? COMPACT_ENGINE.toleranceCp,
      hardCapCp: engineTop.hardCapCp ?? COMPACT_ENGINE.hardCapCp,
      bestMove: e.bm,
      bestCp: e.bc,
      playedCp: e.pc,
      lossCp: e.lc,
      pass: e.lc <= 15,
      withinHardCap: !exception,
      chosenIsEngineBest: cn.c === e.bm,
      chosenBy:
        cn.p === null
          ? "repertoire-root"
          : exception
            ? "confirm-exception"
            : cn.c === e.bm
              ? "engine"
              : e.lc <= 15
                ? "london-book"
                : "london-choice",
      londonChoice: !exception && e.lc > 15,
      exception,
      label: e.lb ?? null,
      rootCommitment: cn.p === null,
    };
    if (exception) {
      engine.londonMove = e.lm;
      engine.londonMoveCp = e.lmc;
      engine.londonMoveLossCp = e.lml;
    }
    const alternatives = (cn.al ?? []).map(([san, evalCp, lossCp]) => {
      const board = new Chess(fen);
      const amv = board.move(san);
      return { san, uci: amv.from + amv.to + (amv.promotion ?? ""), evalCp, lossCp };
    });
    nodes[id] = {
      id,
      family: null,
      families: [],
      parent: cn.p,
      path: cn.m,
      lastBlackMove: cn.m && cn.m.length ? cn.m[cn.m.length - 1] : null,
      positionKey: key,
      fen,
      correct: cn.c,
      correctUci,
      plan: null,
      pattern: cn.pt,
      prompt,
      why: cn.w,
      textSource: cn.pr !== undefined ? "authored" : "engine",
      chosenBy: engine.chosenBy,
      engine,
      alternatives,
      replies: (cn.r ?? []).map(([san, child]) => ({ san, child })),
      terminal: (cn.r ?? []).length === 0,
      ...(cn.middlegamePlan ? { middlegamePlan: cn.middlegamePlan } : {}),
      ...(cn.mg ? { middlegamePlan: cn.mg } : {}),
      aliases: [],
    };
  }
  // families: derive reachable node lists
  const families = (compactTree.families ?? []).map((f) => {
    const set = new Set();
    const st = [f.rootNode];
    while (st.length) {
      const x = st.pop();
      if (set.has(x) || !nodes[x]) continue;
      set.add(x);
      for (const r of nodes[x].replies) st.push(r.child);
    }
    const list = [...set];
    for (const x of list) {
      const n = nodes[x];
      n.families.push(f.id);
      if (!n.family) n.family = f.id;
    }
    return { ...f, nodeCount: list.length, nodes: list };
  });
  // (middlegamePlan is carried as `mg` and rehydrated above)
  // patterns: derive membership
  const patterns = (compactPatterns.patterns ?? []).map((p) => {
    const members = Object.values(nodes).filter((n) => n.pattern === p.id).map((n) => n.id);
    const example = members.find((x) => nodes[x].parent !== null) ?? members[0] ?? null;
    return {
      ...p,
      idea: null,
      exampleNode: example,
      miniFen: example ? nodes[example].fen : null,
      nodeCount: members.length,
      nodeIds: members,
    };
  });
  const tree = {
    schema: 1,
    contentId: compactTree.contentId,
    title: compactTree.title,
    source: compactTree.source,
    licence: compactTree.licence,
    generator: compactTree.generator,
    generatedAt: compactTree.generatedAt,
    outputScope: compactTree.outputScope,
    nodeIdPolicy: compactTree.nodeIdPolicy,
    engine: engineTop,
    source365: compactTree.source365,
    counts: compactTree.counts,
    rootDecision: compactTree.rootDecision,
    system: compactTree.system,
    teachingOrder: compactTree.teachingOrder,
    middlegameEntry: compactTree.middlegameEntry,
    sideLessonPolicy: compactTree.sideLessonPolicy,
    patternsFile: compactTree.patternsFile,
    root: compactTree.root,
    families,
    nodes,
    legacyLines: compactTree.legacyLines,
    coverage: compactTree.coverage,
    idDiff: compactTree.idDiff,
    sideLessons: compactTree.sideLessons ?? [],
    sideFamilies: compactTree.sideFamilies ?? [],
  };
  const patternsDoc = {
    schema: 1,
    contentId: compactPatterns.contentId,
    title: compactPatterns.title,
    source: compactPatterns.source,
    licence: compactPatterns.licence,
    generator: compactPatterns.generator,
    generatedAt: compactPatterns.generatedAt,
    treeFile: compactPatterns.treeFile,
    counts: { patterns: patterns.length, nodesAssigned: Object.keys(nodes).length },
    patterns,
  };
  return { tree, patterns: patternsDoc };
}
