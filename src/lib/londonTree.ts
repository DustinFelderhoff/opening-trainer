import { Chess, type Square } from "chess.js";
import type {
  LondonContent,
  LondonFamily,
  LondonMiddlegamePlan,
  LondonNode,
  LondonPattern,
  LondonPatterns,
  LondonReply,
  LondonSideFamily,
  LondonSideLesson,
  LondonTree,
} from "./londonContent";

export type PromotionPiece = "q" | "r" | "b" | "n";

export type LondonMoveOutcome = "correct" | "wrong" | "illegal";

export interface LondonMoveAttempt {
  outcome: LondonMoveOutcome;
  san: string | null;
  uci: string | null;
  /** True when the move is another move the Lichess lines make here (not the taught one). */
  alternative?: boolean;
}

/** Formats White-POV centipawns as pawns: +0.28 / −0.42 / 0.00. */
export function formatCp(cp: number): string {
  const value = Number.isFinite(cp) ? cp : 0;
  const abs = (Math.abs(value) / 100).toFixed(2);
  if (value > 0) return `+${abs}`;
  if (value < 0) return `−${abs}`;
  return abs;
}

/** Human-readable stored engine + depth label, e.g. "Stockfish 17.1 lite-single, depth 18". */
export function engineLabel(node: LondonNode): string {
  const raw = node.engine.engine;
  const name = raw
    .replace(/^stockfish-/i, "Stockfish ")
    .replace(/^Stockfish (\d+\.\d+)-/, "Stockfish $1 ");
  return `${name}, depth ${node.engine.depth}`;
}

const MISS_TEXT_MAX = 110;

/** Plain learner-facing miss text, kept short for the coach bubble. */
function shortMissText(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= MISS_TEXT_MAX) return clean;
  return `${clean.slice(0, MISS_TEXT_MAX - 1).trimEnd()}…`;
}

/**
 * Plain miss feedback from the node only: name the tried move when it is known
 * and point to the taught move. No engine names, depths or numeric evals.
 */
export function missMessage(
  node: LondonNode,
  played: string | null | undefined,
): string {
  const key = (played ?? "").trim();
  const alt = key
    ? (node.alternatives ?? []).find(
        (item) => item.san === key || item.uci === key,
      )
    : undefined;
  const tried = alt?.san ?? key;
  const base =
    tried && tried !== node.correct
      ? `That move (${tried}) doesn't work — try ${node.correct}.`
      : `Not this move — try ${node.correct}.`;
  return shortMissText(base);
}

/** Plain note naming the taught move and its explanation, capped for the coach bubble. */
export function missNote(node: LondonNode): string {
  return shortMissText(`Best move: ${node.correct}. ${node.why}`);
}

/** FEN after playing one SAN move in `fen` (returns the input on failure). */
export function fenAfterMove(fen: string, san: string): string {
  try {
    const chess = new Chess(fen);
    chess.move(san);
    return chess.fen();
  } catch {
    return fen;
  }
}

/** Origin/destination squares of the node's single recommended move. */
export function correctMove(
  node: LondonNode,
): { san: string; from: string; to: string; promotion?: string } {
  const uci = node.correctUci;
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promotion = uci.length > 4 ? uci.slice(4) : undefined;
  return { san: node.correct, from, to, ...(promotion ? { promotion } : {}) };
}

/**
 * Judges one board attempt against the single correct move at `fen`. Illegal
 * attempts are ignored; any other legal White move is a miss.
 */
export function judgeMoveAt(
  fen: string,
  correct: string,
  from: string,
  to: string,
  promotion?: PromotionPiece,
  lineAlternatives: readonly string[] = [],
): LondonMoveAttempt {
  try {
    const chess = new Chess(fen);
    const piece = chess.get(from as Square);
    if (!piece) return { outcome: "illegal", san: null, uci: null };
    const lastRank = piece.color === "w" ? "8" : "1";
    const needsPromotion = piece.type === "p" && to.endsWith(lastRank);
    const move = chess.move({
      from: from as Square,
      to: to as Square,
      ...(needsPromotion ? { promotion: promotion ?? "q" } : {}),
    });
    const uci = `${move.from}${move.to}${move.promotion ?? ""}`;
    if (move.san !== correct && lineAlternatives.includes(move.san)) {
      return { outcome: "correct", san: move.san, uci, alternative: true };
    }
    return {
      outcome: move.san === correct ? "correct" : "wrong",
      san: move.san,
      uci,
    };
  } catch {
    return { outcome: "illegal", san: null, uci: null };
  }
}

export function judgeMove(
  node: LondonNode,
  from: string,
  to: string,
  promotion?: PromotionPiece,
): LondonMoveAttempt {
  return judgeMoveAt(node.fen, node.correct, from, to, promotion, node.lineAlternatives);
}

/** First opponent reply after another line move, when that move has an expanded subtree. */
export function alternateReply(
  tree: LondonTree,
  node: LondonNode,
  san: string,
): LondonReply | null {
  const branch = (node.alternateBranches ?? []).find((item) => item.san === san);
  if (!branch) return null;
  return branch.replies.find((reply) => Boolean(tree.nodes[reply.child])) ?? null;
}

/** The node reached after another line move and the opponent's first reply. */
export function alternateChild(
  tree: LondonTree,
  node: LondonNode,
  san: string,
): LondonNode | null {
  const reply = alternateReply(tree, node, san);
  return reply ? (tree.nodes[reply.child] ?? null) : null;
}

/** Families in teachingOrder (`...d5` first). */
export function orderedFamilies(tree: LondonTree): LondonFamily[] {
  const order = new Map(
    (tree.teachingOrder?.families ?? []).map((entry) => [entry.id, entry.order]),
  );
  return tree.families.slice().sort((a, b) => {
    const ao = order.get(a.id) ?? a.teachingOrder;
    const bo = order.get(b.id) ?? b.teachingOrder;
    return ao - bo || a.id.localeCompare(b.id);
  });
}

export function familyById(
  tree: LondonTree,
  familyId: string | null | undefined,
): LondonFamily | null {
  if (!familyId) return null;
  return tree.families.find((family) => family.id === familyId) ?? null;
}

export function familyForNode(
  tree: LondonTree,
  node: LondonNode,
): LondonFamily | null {
  return familyById(tree, node.family ?? node.families[0]);
}

/** Next family in teaching order (cyclic over the 10 families). */
export function nextFamily(
  tree: LondonTree,
  currentFamilyId: string | null | undefined,
): LondonFamily | null {
  const families = orderedFamilies(tree);
  if (families.length === 0) return null;
  const index = families.findIndex((family) => family.id === currentFamilyId);
  const next = families[(index + 1) % families.length];
  if (next.id === currentFamilyId && families.length > 1) {
    return families[(index + 2) % families.length];
  }
  return next ?? families[0] ?? null;
}

const positionIndexCache = new WeakMap<LondonTree, Map<string, LondonNode>>();

/** Transposition lookup: one node per positionKey. */
export function nodeByPositionKey(
  tree: LondonTree,
  positionKey: string,
): LondonNode | null {
  let index = positionIndexCache.get(tree);
  if (!index) {
    index = new Map();
    for (const node of Object.values(tree.nodes)) {
      index.set(node.positionKey, node);
    }
    positionIndexCache.set(tree, index);
  }
  return index.get(positionKey) ?? null;
}

const sequenceCache = new WeakMap<LondonTree, LondonNode[]>();

/**
 * Deterministic teaching traversal: the root, then each family in teaching
 * order, main reply `replies[0]` first, depth-first, unique by node id.
 */
export function teachingSequence(tree: LondonTree): LondonNode[] {
  const cached = sequenceCache.get(tree);
  if (cached) return cached;
  const out: LondonNode[] = [];
  const seen = new Set<string>();
  const visit = (nodeId: string) => {
    if (seen.has(nodeId)) return;
    const node = tree.nodes[nodeId];
    if (!node) return;
    seen.add(nodeId);
    out.push(node);
    for (const reply of node.replies) visit(reply.child);
  };
  if (tree.nodes[tree.root]) {
    seen.add(tree.root);
    out.push(tree.nodes[tree.root]);
  }
  // Positions before the first point where the opponent can choose belong to no family
  // (an opening whose first moves are fixed, such as the Italian): teach them first.
  const familyRoots = new Set(tree.families.map((family) => family.rootNode));
  let cursor: LondonNode | undefined = tree.nodes[tree.root];
  while (cursor && cursor.replies.length === 1) {
    const next: LondonNode | undefined = tree.nodes[cursor.replies[0].child];
    if (!next || seen.has(next.id) || familyRoots.has(next.id)) break;
    seen.add(next.id);
    out.push(next);
    cursor = next;
  }
  for (const family of orderedFamilies(tree)) {
    visit(family.rootNode);
  }
  // Alternate line positions come after every main-line family, in their stored order.
  for (const node of Object.values(tree.nodes)) {
    if (node.alt && !seen.has(node.id)) visit(node.id);
  }
  sequenceCache.set(tree, out);
  return out;
}

/**
 * Next node in teaching order for the leaf's `Next position` primary. Always
 * returns a different node (wraps around; optional skip set for variety).
 */
export function nextPosition(
  tree: LondonTree,
  currentId: string | null | undefined,
  skipIds?: ReadonlySet<string>,
): LondonNode | null {
  const sequence = teachingSequence(tree);
  if (sequence.length === 0) return null;
  const index = sequence.findIndex((node) => node.id === currentId);
  const start = index >= 0 ? index : -1;
  for (let step = 1; step <= sequence.length; step += 1) {
    const node = sequence[(start + step) % sequence.length];
    if (!node || node.id === currentId) continue;
    if (skipIds?.has(node.id)) continue;
    return node;
  }
  return null;
}

export function patternById(
  patterns: LondonPatterns | null | undefined,
  id: string | null | undefined,
): LondonPattern | null {
  if (!patterns || !id) return null;
  return patterns.patterns.find((pattern) => pattern.id === id) ?? null;
}

export function patternForNode(
  patterns: LondonPatterns | null | undefined,
  node: LondonNode,
): LondonPattern | null {
  return patternById(patterns, node.pattern);
}

export function patternIncludesNode(
  pattern: LondonPattern | null | undefined,
  nodeId: string,
): boolean {
  return Boolean(pattern?.nodeIds?.includes(nodeId));
}

export function patternNodes(
  tree: LondonTree,
  pattern: LondonPattern | null | undefined,
): LondonNode[] {
  if (!pattern) return [];
  return pattern.nodeIds
    .map((id) => tree.nodes[id])
    .filter((node): node is LondonNode => Boolean(node));
}

/** Badge rule (LON-4): only engine-chosen moves with generated engine text. */
export function isEngineSays(node: LondonNode): boolean {
  return node.chosenBy === "engine" && node.textSource === "engine";
}

/** Legacy London reference rows (22 ids) from the tree, in authored order. */
export function legacyReferenceLines(tree: LondonTree): LondonTree["legacyLines"] {
  return tree.legacyLines.filter((line) => line.referenceOnly);
}

/** Ancestor node ids from the node up to the root. */
export function branchNodeIds(tree: LondonTree, node: LondonNode): string[] {
  const ids: string[] = [];
  let current: LondonNode | undefined = node;
  while (current) {
    ids.push(current.id);
    current = current.parent ? tree.nodes[current.parent] : undefined;
  }
  return ids;
}

/** Side lessons attached to any node on this branch. */
export function sideLessonsForBranch(
  tree: LondonTree,
  node: LondonNode,
): LondonSideLesson[] {
  const branch = new Set(branchNodeIds(tree, node));
  return (tree.sideLessons ?? []).filter((lesson) =>
    branch.has(lesson.attachNode),
  );
}

/** Side families (Jobava London) attached to any node on this branch. */
export function sideFamiliesForBranch(
  tree: LondonTree,
  node: LondonNode,
): LondonSideFamily[] {
  const branch = new Set(branchNodeIds(tree, node));
  return (tree.sideFamilies ?? []).filter((family) =>
    branch.has(family.parentNode),
  );
}

export function middlegamePlanForNode(
  tree: LondonTree,
  node: LondonNode,
): LondonMiddlegamePlan | null {
  const id = node.middlegamePlan;
  if (!id) return null;
  return tree.middlegameEntry?.plans?.find((plan) => plan.id === id) ?? null;
}

export function sideLessonById(
  tree: LondonTree,
  id: string,
): LondonSideLesson | null {
  return (tree.sideLessons ?? []).find((lesson) => lesson.id === id) ?? null;
}

export function sideFamilyById(
  tree: LondonTree,
  id: string,
): LondonSideFamily | null {
  return (tree.sideFamilies ?? []).find((family) => family.id === id) ?? null;
}

/** Pattern name for a node, falling back to its stored pattern id. */
export function patternNameForNode(
  content: LondonContent | null | undefined,
  node: LondonNode,
): string {
  return patternForNode(content?.patterns, node)?.name ?? node.pattern;
}
