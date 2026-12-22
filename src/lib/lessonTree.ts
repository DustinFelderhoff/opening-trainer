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
