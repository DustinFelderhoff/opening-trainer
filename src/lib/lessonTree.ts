import type { Color } from "./types";

export const INITIAL_LESSON_PLIES = 8;

export interface LessonNode {
  move: string;
  ply: number;
  count: number;
  children: LessonNode[];
  endIds?: string[];
}

export interface LessonLine {
  id?: string;
  moves: string[];
}

export interface BranchOption {
  prefix: string[];
  move: string;
  ply: number;
}

/** Builds the opening variation tree from repertoire lines (shared prefixes merge). */
export function buildLessonTree(lines: LessonLine[]): LessonNode {
  const root: LessonNode = { move: "", ply: -1, count: 0, children: [] };
  for (const line of lines) {
    let node = root;
    node.count += 1;
    for (let ply = 0; ply < line.moves.length; ply += 1) {
      const san = line.moves[ply];
      let child = node.children.find((candidate) => candidate.move === san);
      if (!child) {
        child = { move: san, ply, count: 0, children: [] };
        node.children.push(child);
      }
      child.count += 1;
      node = child;
    }
    if (line.id) {
      node.endIds = [...(node.endIds ?? []), line.id];
    }
  }
  return root;
}

export interface LessonResolution {
  id: string;
  moves: string[];
  extends: boolean;
}

/**
 * Resolves a single-line lesson to the line whose moves are shown and explained.
 * The guide extends the tapped row to its leaf (capped at INITIAL_LESSON_PLIES);
 * if that lands on a longer named line, the resolved id is that extended line.
 */
export function resolveLessonLine<T extends LessonLine & { id: string }>(
  line: T,
  tree: LessonNode,
  initialPlies = INITIAL_LESSON_PLIES,
): LessonResolution {
  const moves = extendToLeaf(
    tree,
    line.moves,
    Math.max(line.moves.length, initialPlies),
  );
  let node: LessonNode | null = tree;
  let resolvedId = line.id;
  let bestLength = -1;
  for (let index = 0; index < moves.length; index += 1) {
    node = node?.children.find((child) => child.move === moves[index]) ?? null;
    if (!node) break;
    if (node.endIds && node.endIds.length > 0 && index + 1 > bestLength) {
      bestLength = index + 1;
      resolvedId = node.endIds[0];
    }
  }
  return {
    id: resolvedId,
    moves,
    extends: moves.length > line.moves.length || resolvedId !== line.id,
  };
}

/** Heading for one branch-ply group: move number from ply + opponent suffix. */
export function plyMoveHeading(ply: number, userColor: Color): string {
  const moveNumber = Math.floor(ply / 2) + 1;
  const isUserMove = (ply % 2 === 0 ? "white" : "black") === userColor;
  return `Move ${moveNumber}${isUserMove ? "" : " · opponent reply"}`;
}

export interface NamedLessonLine extends LessonLine {
  id: string;
  name: string;
}

/**
 * Longest repertoire line whose moves are a prefix of the walked guide
 * (an exact match wins by length; ties keep repertoire order).
 */
export function resolveGuideLine<T extends LessonLine>(
  guide: string[],
  lines: T[],
): T | undefined {
  let best: T | undefined;
  for (const line of lines) {
    if (
      line.moves.length <= guide.length &&
      line.moves.every((move, index) => move === guide[index]) &&
      (!best ||
        line.moves.length > best.moves.length ||
        (line.moves.length === guide.length &&
          best.moves.length !== guide.length))
    ) {
      best = line;
    }
  }
  return best;
}

/** True while a scrollable region still has content below the visible area. */
export function hasMoreBelow(
  scrollTop: number,
  scrollHeight: number,
  clientHeight: number,
): boolean {
  return scrollHeight - scrollTop - clientHeight > 1;
}

export interface GuideIdentity {
  title: string;
  caption?: string;
  learnedId: string;
  drillId: string;
  learnedIds: string[];
}

/** Exact-line walkthrough: the line's own moves (study guides keep tree walking). */
export function initialLessonGuide<T extends LessonLine>(
  line: T,
  tree: LessonNode,
  guideTitle?: string,
): string[] {
  return guideTitle === undefined ? [...line.moves] : extendToLeaf(tree, []);
}

/** Identity for an exact-line lesson: the named line itself is learned and drilled. */
export function exactLessonIdentity<T extends NamedLessonLine>(
  line: T,
): GuideIdentity {
  return {
    title: line.name,
    learnedId: line.id,
    drillId: line.id,
    learnedIds: [line.id],
  };
}

/**
 * Single identity for a lesson header, learned card and drill target, derived
 * from the current walked guide. Study guides keep their own title and mark
 * every walked line, drilling the longest walked line.
 */
export function guideIdentity<T extends NamedLessonLine>({
  line,
  guide,
  lines,
  guideTitle,
}: {
  line: T;
  guide: string[];
  lines: T[];
  guideTitle?: string;
}): GuideIdentity {
  if (guideTitle !== undefined) {
    const walked = walkedLines(lines, guide);
    const drillId =
      [...walked].sort((a, b) => b.moves.length - a.moves.length)[0]?.id ??
      line.id;
    return {
      title: guideTitle,
      learnedId: drillId,
      drillId,
      learnedIds: walked.map((item) => item.id),
    };
  }
  const resolved = resolveGuideLine(guide, lines);
  const id = resolved?.id ?? line.id;
  return {
    title: resolved?.name ?? line.name,
    ...(resolved && resolved.id !== line.id && resolved.name !== line.name
      ? { caption: `Includes: ${line.name}` }
      : {}),
    learnedId: id,
    drillId: id,
    learnedIds: [id],
  };
}

/** Repertoire lines whose full move sequence was walked by `moves`. */
export function walkedLines<T extends LessonLine>(lines: T[], moves: string[]): T[] {
  return lines.filter(
    (line) =>
      line.moves.length <= moves.length &&
      line.moves.every((move, index) => move === moves[index]),
  );
}

export function nodeAtPath(root: LessonNode, path: string[]): LessonNode | null {
  let node: LessonNode | null = root;
  for (const san of path) {
    node = node.children.find((child) => child.move === san) ?? null;
    if (!node) {
      return null;
    }
  }
  return node;
}

/** Most-used continuation (ties keep repertoire order). */
export function preferredChild(node: LessonNode): LessonNode | null {
  let best: LessonNode | null = null;
  for (const child of node.children) {
    if (!best || child.count > best.count) {
      best = child;
    }
  }
  return best;
}

/**
 * Extends a move prefix along the most common continuation until a leaf or
 * maxPlies is reached.
 */
export function extendToLeaf(
  root: LessonNode,
  prefix: string[],
  maxPlies = Infinity,
): string[] {
  const path = [...prefix];
  let node = nodeAtPath(root, prefix);
  while (node && path.length < maxPlies) {
    const child = preferredChild(node);
    if (!child) {
      break;
    }
    path.push(child.move);
    node = child;
  }
  return path;
}

/**
 * Sibling moves at every branch point along a path, in path order.
 * Each option stores the prefix before the branch and the alternative move.
 */
export function branchAlternatives(
  root: LessonNode,
  path: string[],
): BranchOption[] {
  const options: BranchOption[] = [];
  let node: LessonNode | null = root;
  for (let ply = 0; ply < path.length; ply += 1) {
    if (!node) {
      break;
    }
    const taken = path[ply];
    for (const child of node.children) {
      if (child.move !== taken) {
        options.push({ prefix: path.slice(0, ply), move: child.move, ply });
      }
    }
    node = node.children.find((child) => child.move === taken) ?? null;
  }
  return options;
}
