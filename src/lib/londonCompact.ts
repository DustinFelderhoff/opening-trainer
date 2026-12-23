import { Chess } from "chess.js";
import type { LondonContent } from "./londonContent";

export const LONDON_COMPACT_FORMAT = "london-next-compact/1";

function positionKey(chess: Chess): string {
  const parts = chess.fen().split(" ");
  let ep = parts[3];
  if (ep && ep !== "-") {
    const has = chess
      .moves({ verbose: true })
      .some((move) => move.flags.includes("e"));
    if (!has) ep = "-";
  }
  return `${parts[0]} ${parts[1]} ${parts[2]} ${ep}`;
}

function replay(moves: string[]): Chess {
  const chess = new Chess();
  for (const san of moves) chess.move(san);
  return chess;
}

/**
 * Decodes the compact `london-next-compact/1` payload into the full content
 * shape used by the London trainer (same contract as content/scripts/lib/london-compact.mjs).
 */
export function decodeLondonCompact(
  compactTree: unknown,
  compactPatterns: unknown,
): LondonContent | null {
  if (
    typeof compactTree !== "object" ||
    compactTree === null ||
    typeof compactPatterns !== "object" ||
    compactPatterns === null
  ) {
    return null;
  }
  const ct = compactTree as Record<string, any>;
  const cp = compactPatterns as Record<string, any>;
  if (ct.format !== LONDON_COMPACT_FORMAT || cp.format !== LONDON_COMPACT_FORMAT) {
    return null;
  }
  const cueById = new Map<string, string>(
    (cp.patterns ?? []).map((pattern: any) => [pattern.id, pattern.cue]),
  );
  const nodes: Record<string, any> = {};
  const engineTop = ct.engine ?? {};
  for (const [id, cn] of Object.entries(ct.nodes ?? {}) as Array<[string, any]>) {
    const c = replay(cn.m ?? []);
    const fen = c.fen();
    const key = positionKey(c);
    const mv = c.move(cn.c);
    const correctUci = mv.from + mv.to + (mv.promotion ?? "");
    const prompt = cn.pr ?? cueById.get(cn.pt) ?? "";
    const e = cn.e ?? {};
    const exception = e.lml !== undefined;
    const engine: Record<string, unknown> = {
      engine: engineTop.engine ?? "stockfish-17.1-lite-single",
      depth: e.d,
      multiPv: engineTop.multiPv ?? 8,
      toleranceCp: engineTop.toleranceCp ?? 15,
      hardCapCp: engineTop.hardCapCp ?? 35,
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
    const alternatives = (cn.al ?? []).map(
      ([san, evalCp, lossCp]: [string, number, number]) => {
        const board = new Chess(fen);
        const amv = board.move(san);
        return {
          san,
          uci: amv.from + amv.to + (amv.promotion ?? ""),
          evalCp,
          lossCp,
        };
      },
    );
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
      plan: "",
      pattern: cn.pt,
      prompt,
      why: cn.w,
      textSource: cn.pr !== undefined ? "authored" : "engine",
      chosenBy: engine.chosenBy,
      engine,
      alternatives,
      replies: (cn.r ?? []).map(([san, child]: [string, string]) => ({
        san,
        child,
      })),
      terminal: (cn.r ?? []).length === 0,
      ...(cn.mg ? { middlegamePlan: cn.mg } : {}),
      aliases: [],
    };
  }
  const families = (ct.families ?? []).map((family: any) => {
    const seen = new Set<string>();
    const stack = [family.rootNode];
    while (stack.length) {
      const id = stack.pop() as string;
      if (seen.has(id) || !nodes[id]) continue;
      seen.add(id);
      for (const reply of nodes[id].replies) stack.push(reply.child);
    }
    const list = [...seen];
    for (const id of list) {
      const node = nodes[id];
      node.families.push(family.id);
      if (!node.family) node.family = family.id;
    }
    return { ...family, nodeCount: list.length, nodes: list };
  });
  const patterns = (cp.patterns ?? []).map((pattern: any) => {
    const members = Object.values(nodes)
      .filter((node) => node.pattern === pattern.id)
      .map((node) => node.id);
    const example =
      members.find((id) => nodes[id].parent !== null) ?? members[0] ?? null;
    return {
      ...pattern,
      idea: null,
      exampleNode: example,
      miniFen: example ? nodes[example].fen : null,
      nodeCount: members.length,
      nodeIds: members,
    };
  });
  return {
    tree: {
      schema: 1,
      contentId: ct.contentId,
      title: ct.title,
      source: ct.source,
      licence: ct.licence,
      generator: ct.generator,
      generatedAt: ct.generatedAt,
      outputScope: ct.outputScope,
      nodeIdPolicy: ct.nodeIdPolicy,
      engine: engineTop,
      source365: ct.source365,
      counts: ct.counts,
      rootDecision: ct.rootDecision,
      system: ct.system,
      teachingOrder: ct.teachingOrder,
      middlegameEntry: ct.middlegameEntry,
      legacyPolicy: ct.sideLessonPolicy ?? ct.legacyPolicy,
      patternsFile: ct.patternsFile,
      root: ct.root,
      families,
      nodes,
      legacyLines: ct.legacyLines,
      coverage: ct.coverage,
      idDiff: ct.idDiff,
      sideLessons: ct.sideLessons ?? [],
      sideFamilies: ct.sideFamilies ?? [],
    },
    patterns: {
      schema: 1,
      contentId: cp.contentId,
      title: cp.title,
      source: cp.source,
      licence: cp.licence,
      generator: cp.generator,
      generatedAt: cp.generatedAt,
      treeFile: cp.treeFile,
      counts: { patterns: patterns.length, nodesAssigned: Object.keys(nodes).length },
      patterns,
    },
  } as unknown as LondonContent;
}
