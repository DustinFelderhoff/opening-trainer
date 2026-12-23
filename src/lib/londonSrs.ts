import {
  commitGrade,
  lineStatus,
  markLineLearned,
  type GradedResult,
  type LineIdsByColor,
  type LineStatus,
} from "./progress";
import { MASTERED_INTERVAL_DAYS } from "./srs";
import { teachingSequence } from "./londonTree";
import type {
  LondonFamily,
  LondonPattern,
  LondonTree,
} from "./londonContent";
import type { ProgressData, ReviewMode } from "./types";

export const LONDON_CARD_PREFIX = "london:";

export function londonCardId(nodeId: string): string {
  return `${LONDON_CARD_PREFIX}${nodeId}`;
}

export function isLondonCardId(lineId: string): boolean {
  return lineId.startsWith(LONDON_CARD_PREFIX);
}

export function londonNodeIdFromCard(lineId: string): string | null {
  return isLondonCardId(lineId) ? lineId.slice(LONDON_CARD_PREFIX.length) : null;
}

/** A node passes only a first-try clean completion (no Hint, no miss). */
export function londonNodePassed(input: {
  hinted: boolean;
  missed: boolean;
}): boolean {
  return !input.hinted && !input.missed;
}

/** First walkthrough -> recall introduction: card due today, no review. */
export function introduceLondonNode(
  progress: ProgressData,
  nodeId: string,
  today: string,
): ProgressData {
  return markLineLearned(progress, londonCardId(nodeId), today);
}

/** Grades one completed node through the existing commitGrade rules. */
export function commitLondonNodeGrade(
  progress: ProgressData,
  nodeId: string,
  passed: boolean,
  scheduled: boolean,
  today: string,
  timestamp?: string,
  lineIdsByColor?: LineIdsByColor,
): GradedResult {
  const existing = progress.cards[londonCardId(nodeId)];
  const dueBeforeAttempt = existing ? existing.due <= today : true;
  const mode: ReviewMode =
    scheduled && dueBeforeAttempt && !nodeId.startsWith("side:")
      ? "session"
      : "practice";
  return commitGrade(
    progress,
    londonCardId(nodeId),
    passed,
    today,
    mode,
    timestamp,
    lineIdsByColor,
  );
}

export function londonNodeStatus(
  progress: ProgressData,
  nodeId: string,
): LineStatus {
  return lineStatus(progress, londonCardId(nodeId));
}

export function isLondonNodeMastered(
  progress: ProgressData,
  nodeId: string,
): boolean {
  const card = progress.cards?.[londonCardId(nodeId)];
  return Boolean(card && card.intervalDays >= MASTERED_INTERVAL_DAYS);
}

export interface LondonMastery {
  mastered: number;
  total: number;
}

function masteredCount(progress: ProgressData, nodeIds: string[]): number {
  const seen = new Set<string>();
  let mastered = 0;
  for (const id of nodeIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (isLondonNodeMastered(progress, id)) mastered += 1;
  }
  return mastered;
}

export function londonTreeMastery(
  progress: ProgressData,
  tree: LondonTree | null | undefined,
): LondonMastery {
  const nodeIds = Object.keys(tree?.nodes ?? {});
  return {
    mastered: masteredCount(progress, nodeIds),
    total: nodeIds.length,
  };
}

export function londonFamilyMastery(
  progress: ProgressData,
  family: LondonFamily | null | undefined,
): LondonMastery {
  const nodeIds = Array.isArray(family?.nodes) ? family.nodes : [];
  return {
    mastered: masteredCount(progress, nodeIds),
    total:
      typeof family?.nodeCount === "number" ? family.nodeCount : nodeIds.length,
  };
}

export function londonPatternMastery(
  progress: ProgressData,
  pattern: LondonPattern | null | undefined,
): LondonMastery {
  const nodeIds = Array.isArray(pattern?.nodeIds) ? pattern.nodeIds : [];
  return {
    mastered: masteredCount(progress, nodeIds),
    total:
      typeof pattern?.nodeCount === "number" ? pattern.nodeCount : nodeIds.length,
  };
}

/** Due `london:<nodeId>` card line ids, most overdue first. */
export function londonDueCardIds(
  progress: ProgressData,
  today: string,
  tree?: LondonTree | null,
): string[] {
  return Object.values(progress.cards ?? {})
    .filter((card) => {
      if (!isLondonCardId(card.lineId) || card.due > today) return false;
      const nodeId = londonNodeIdFromCard(card.lineId);
      if (!nodeId || nodeId.startsWith("side:")) return false;
      if (tree && !tree.nodes?.[nodeId]) return false;
      return true;
    })
    .sort(
      (a, b) =>
        a.due.localeCompare(b.due) ||
        a.reps - b.reps ||
        a.lineId.localeCompare(b.lineId),
    )
    .map((card) => card.lineId);
}

/** Due London node ids (without the `london:` prefix). */
export function londonDueNodeIds(
  progress: ProgressData,
  today: string,
  tree?: LondonTree | null,
): string[] {
  return londonDueCardIds(progress, today, tree).map(
    (lineId) => londonNodeIdFromCard(lineId) ?? lineId,
  );
}

/** Next new London position in teaching order (no card or introduction). */
export function londonNewNodeId(
  progress: ProgressData,
  tree: LondonTree | null | undefined,
): string | null {
  if (!tree?.nodes || !Array.isArray(tree.families) || tree.families.length === 0) {
    return null;
  }
  const sequence = teachingSequence(tree);
  return (
    sequence.find(
      (node) =>
        !progress.cards?.[londonCardId(node.id)] &&
        !progress.introduced?.[londonCardId(node.id)],
    )?.id ?? null
  );
}

/** Next London position in teaching order: new first, then unmastered. */
export function londonNextNodeId(
  progress: ProgressData,
  tree: LondonTree | null | undefined,
): string | null {
  if (!tree?.nodes || !Array.isArray(tree.families) || tree.families.length === 0) {
    return null;
  }
  const sequence = teachingSequence(tree);
  return (
    sequence.find((node) => londonNodeStatus(progress, node.id) === "new")?.id ??
    sequence.find((node) => londonNodeStatus(progress, node.id) !== "mastered")
      ?.id ??
    null
  );
}
