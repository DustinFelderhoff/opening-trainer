import { Chess } from "chess.js";
import type { LondonContent } from "./londonContent";

export const LONDON_COMPACT_FORMAT = "london-next-compact/1";
export const LONDON_PAYLOAD_SCHEMA = 2;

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

function replay(moves: unknown): Chess {
  if (!Array.isArray(moves) || moves.some((move) => typeof move !== "string")) {
    throw new Error("invalid move path");
  }
  const chess = new Chess();
  for (const san of moves as string[]) chess.move(san);
  return chess;
}

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function deriveLegacyPolicy(lines: unknown): string {
  const entries = Array.isArray(lines) ? lines : [];
  const referenceOnly = entries.filter(
    (entry) => isRecord(entry) && entry.referenceOnly === true,
  ).length;
  return referenceOnly === entries.length && entries.length > 0
    ? `The ${entries.length} legacy lines are read-only reference variations; legacyLines maps each line to a tree node for best-state migration.`
    : `Legacy London mappings: ${referenceOnly} of ${entries.length} lines are reference-only; legacyLines maps each line to a tree node for best-state migration.`;
}

/**
 * Decodes the compact promoted payload into the full content shape used by the
 * London trainer. Total function: any malformed/wrong-version payload returns
 * null (never throws) so the loader can evict the cache and refetch.
 */
export function decodeLondonCompact(
  compactTree: unknown,
  compactPatterns: unknown,
): LondonContent | null {
  if (!isRecord(compactTree) || !isRecord(compactPatterns)) return null;
  try {
    const ct = compactTree;
    const cp = compactPatterns;
    if (
      ct.format !== LONDON_COMPACT_FORMAT ||
      cp.format !== LONDON_COMPACT_FORMAT ||
      ct.schema !== LONDON_PAYLOAD_SCHEMA ||
      cp.schema !== LONDON_PAYLOAD_SCHEMA
    ) {
      return null;
    }
    if (
      !isRecord(ct.nodes) ||
      !Array.isArray(cp.patterns)
    ) {
      return null;
    }
    const patternList = cp.patterns as unknown[];
    const cueById = new Map<string, string>();
    for (const pattern of patternList) {
      if (!isRecord(pattern) || typeof pattern.id !== "string") return null;
      if (typeof pattern.cue === "string") cueById.set(pattern.id, pattern.cue);
    }
    const engineTop = isRecord(ct.engine) ? ct.engine : {};
    const nodes: Record<string, any> = {};
    for (const [id, raw] of Object.entries(ct.nodes)) {
      if (!isRecord(raw)) return null;
      const cn = raw;
      const c = replay(cn.m);
      const fen = c.fen();
      const key = positionKey(c);
      if (typeof cn.c !== "string") return null;
      const mv = c.move(cn.c);
      const correctUci = mv.from + mv.to + (mv.promotion ?? "");
      if (!isRecord(cn.e)) return null;
      const e = cn.e;
      if (
        typeof e.d !== "number" ||
        typeof e.bm !== "string" ||
        typeof e.bc !== "number" ||
        typeof e.pc !== "number" ||
        typeof e.lc !== "number"
      ) {
        return null;
      }
      const prompt = cn.pr ?? cueById.get(cn.pt) ?? "";
      const exception = e.lml !== undefined;
      const engine: Record<string, unknown> = {
        engine: typeof engineTop.engine === "string" ? engineTop.engine : "stockfish-17.1-lite-single",
        depth: e.d,
        multiPv: typeof engineTop.multiPv === "number" ? engineTop.multiPv : 8,
        toleranceCp: typeof engineTop.toleranceCp === "number" ? engineTop.toleranceCp : 15,
        hardCapCp: typeof engineTop.hardCapCp === "number" ? engineTop.hardCapCp : 35,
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
      if (!Array.isArray(cn.al)) return null;
      const alternatives = cn.al.map((entry: any) => {
        if (
          !Array.isArray(entry) ||
          entry.length !== 3 ||
          typeof entry[0] !== "string" ||
          typeof entry[1] !== "number" ||
          typeof entry[2] !== "number"
        ) {
          throw new Error("invalid alternative");
        }
        const board = new Chess(fen);
        const amv = board.move(entry[0]);
        return {
          san: entry[0],
          uci: amv.from + amv.to + (amv.promotion ?? ""),
          evalCp: entry[1],
          lossCp: entry[2],
        };
      });
      if (!Array.isArray(cn.r)) return null;
      const replies = cn.r.map((reply: any) => {
        if (
          !Array.isArray(reply) ||
          reply.length !== 2 ||
          typeof reply[0] !== "string" ||
          typeof reply[1] !== "string"
        ) {
          throw new Error("invalid reply");
        }
        return { san: reply[0], child: reply[1] };
      });
      let alternateBranches: Array<{ san: string; replies: Array<{ san: string; child: string }> }> | undefined;
      if (cn.ra !== undefined) {
        if (!Array.isArray(cn.ra)) return null;
        alternateBranches = cn.ra.map((branch: any) => {
          if (
            !Array.isArray(branch) ||
            branch.length !== 2 ||
            typeof branch[0] !== "string" ||
            !Array.isArray(branch[1])
          ) {
            throw new Error("invalid alternate branch");
          }
          const altReplies = branch[1].map((reply: any) => {
            if (
              !Array.isArray(reply) ||
              reply.length !== 2 ||
              typeof reply[0] !== "string" ||
              typeof reply[1] !== "string"
            ) {
              throw new Error("invalid alternate reply");
            }
            return { san: reply[0], child: reply[1] };
          });
          return { san: branch[0], replies: altReplies };
        });
      }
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
        plan: typeof cn.pl === "string" ? cn.pl : "",
        pattern: cn.pt,
        prompt,
        why: cn.w,
        textSource: cn.pr !== undefined ? "authored" : "engine",
        chosenBy: engine.chosenBy,
        engine,
        alternatives,
        ...(Array.isArray(cn.la)
          ? { lineAlternatives: cn.la.filter((san: unknown): san is string => typeof san === "string") }
          : {}),
        ...(alternateBranches ? { alternateBranches } : {}),
        ...(cn.alt === 1 ? { alt: true } : {}),
        replies,
        terminal: replies.length === 0,
        ...(cn.mg ? { middlegamePlan: cn.mg } : {}),
        aliases: Array.isArray(cn.ax) ? cn.ax : [],
      };
    }
    if (typeof ct.root !== "string" || !nodes[ct.root]) return null;
    for (const node of Object.values(nodes)) {
      if (node.parent !== null && typeof node.parent !== "string") return null;
      if (node.parent !== null && !nodes[node.parent]) return null;
      for (const reply of node.replies) {
        if (!nodes[reply.child]) return null;
      }
      for (const branch of node.alternateBranches ?? []) {
        for (const reply of branch.replies) {
          if (!nodes[reply.child]) return null;
        }
      }
      if (typeof node.why !== "string" || typeof node.prompt !== "string") return null;
    }
    if (!Array.isArray(ct.families)) return null;
    const families = ct.families.map((family: any) => {
      if (!isRecord(family) || typeof family.rootNode !== "string") {
        throw new Error("invalid family");
      }
      if (!nodes[family.rootNode]) throw new Error("missing family root");
      const seen = new Set<string>();
      const stack = [family.rootNode];
      while (stack.length) {
        const id = stack.pop() as string;
        if (seen.has(id) || !nodes[id]) continue;
        seen.add(id);
        for (const reply of nodes[id].replies) stack.push(reply.child);
      }
      const list =
        family.id === "other-lines"
          ? Object.values(nodes)
              .filter((node) => node.alt)
              .map((node) => node.id)
          : [...seen];
      for (const id of list) {
        const node = nodes[id];
        node.families.push(family.id);
        if (!node.family) node.family = family.id;
      }
      return { ...family, nodeCount: list.length, nodes: list };
    });
    const patterns = patternList.map((rawPattern: any) => {
      if (!isRecord(rawPattern) || typeof rawPattern.id !== "string") {
        throw new Error("invalid pattern");
      }
      const pattern = rawPattern;
      const members = Object.values(nodes)
        .filter((node) => node.pattern === pattern.id)
        .map((node) => node.id);
      const example =
        members.find((id) => nodes[id].parent !== null) ?? members[0] ?? null;
      return {
        ...pattern,
        idea: pattern.idea ?? null,
        exampleNode: example,
        miniFen: example ? nodes[example].fen : null,
        nodeCount: members.length,
        nodeIds: members,
      };
    });
    return {
      tree: {
        schema: LONDON_PAYLOAD_SCHEMA,
        format: ct.format,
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
        legacyPolicy: deriveLegacyPolicy(ct.legacyLines),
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
        schema: LONDON_PAYLOAD_SCHEMA,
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
  } catch {
    return null;
  }
}
