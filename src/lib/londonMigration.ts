import { londonCardId } from "./londonSrs";
import type { LondonTree } from "./londonContent";
import type { Card, ProgressData } from "./types";

export interface LondonMigrationPlan {
  progress: ProgressData;
  changed: boolean;
}

const APPLIED_RELATIONS = new Set([
  "exact",
  "prefix",
  "legacy-line-ends-here",
  "diverges-at-node",
]);

interface LegacyEntry {
  legacyId: string;
  relation: string;
  card?: Card;
  introduced?: string;
}

function isValidIsoDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isStoredCard(value: unknown, legacyId: string): value is Card {
  if (typeof value !== "object" || value === null) return false;
  const card = value as Partial<Card>;
  return (
    card.lineId === legacyId &&
    typeof card.ease === "number" &&
    Number.isFinite(card.ease) &&
    typeof card.intervalDays === "number" &&
    Number.isFinite(card.intervalDays) &&
    typeof card.reps === "number" &&
    Number.isInteger(card.reps) &&
    typeof card.due === "string" &&
    typeof card.lapses === "number" &&
    Number.isInteger(card.lapses)
  );
}

function compareBest(
  a: Pick<Card, "intervalDays" | "reps" | "lapses">,
  b: Pick<Card, "intervalDays" | "reps" | "lapses">,
): number {
  if (a.intervalDays !== b.intervalDays) {
    return b.intervalDays - a.intervalDays;
  }
  if (a.reps !== b.reps) return b.reps - a.reps;
  if (a.lapses !== b.lapses) return a.lapses - b.lapses;
  return 0;
}

function strictlyBetter(candidate: Card, existing: Card): boolean {
  return compareBest(candidate, existing) < 0;
}

function compareCandidates(
  a: { legacyId: string; card: Card },
  b: { legacyId: string; card: Card },
): number {
  return (
    compareBest(a.card, b.card) ||
    (a.legacyId < b.legacyId ? -1 : a.legacyId > b.legacyId ? 1 : 0)
  );
}

/**
 * Pure deterministic London migration planner (LON-11). Copies winning legacy
 * SRS state to `london:<nodeId>` cards and earliest introduction dates only;
 * legacy records/reviews/rewards/streak are never modified.
 */
export function planLondonMigration(
  progress: ProgressData,
  tree: LondonTree,
): LondonMigrationPlan {
  if (
    !progress ||
    !tree ||
    typeof tree.nodes !== "object" ||
    tree.nodes === null ||
    !Array.isArray(tree.legacyLines)
  ) {
    return { progress, changed: false };
  }
  const byTarget = new Map<string, LegacyEntry[]>();
  for (const raw of tree.legacyLines) {
    if (typeof raw !== "object" || raw === null) continue;
    const line = raw as {
      lineId?: unknown;
      mappedTo?: unknown;
      relation?: unknown;
    };
    if (
      typeof line.lineId !== "string" ||
      typeof line.mappedTo !== "string" ||
      typeof line.relation !== "string" ||
      !APPLIED_RELATIONS.has(line.relation) ||
      !tree.nodes[line.mappedTo]
    ) {
      continue;
    }
    const entry: LegacyEntry = {
      legacyId: line.lineId,
      relation: line.relation,
    };
    const card = progress.cards?.[line.lineId];
    if (isStoredCard(card, line.lineId)) entry.card = card;
    const intro = progress.introduced?.[line.lineId];
    if (isValidIsoDate(intro)) entry.introduced = intro;
    const list = byTarget.get(line.mappedTo);
    if (list) list.push(entry);
    else byTarget.set(line.mappedTo, [entry]);
  }

  const reviewedTargets = new Set<string>();
  for (const review of progress.reviews ?? []) {
    if (review && typeof review.lineId === "string") {
      reviewedTargets.add(review.lineId);
    }
  }

  const cards = { ...(progress.cards ?? {}) };
  const introduced = { ...(progress.introduced ?? {}) };
  let cardsChanged = false;
  let introducedChanged = false;

  for (const [mappedTo, entries] of byTarget) {
    const targetId = londonCardId(mappedTo);
    const candidates = entries
      .filter((entry): entry is LegacyEntry & { card: Card } =>
        Boolean(entry.card),
      )
      .map((entry) => ({
        legacyId: entry.legacyId,
        card: { ...entry.card, lineId: targetId },
      }));
    if (candidates.length > 0 && !reviewedTargets.has(targetId)) {
      candidates.sort(compareCandidates);
      const candidate = candidates[0].card;
      const divergesOnly = entries.every(
        (entry) => entry.relation === "diverges-at-node",
      );
      if (divergesOnly && candidate.intervalDays >= 21) {
        candidate.intervalDays = 20;
      }
      const existing = cards[targetId];
      if (!existing || strictlyBetter(candidate, existing)) {
        cards[targetId] = candidate;
        cardsChanged = true;
      }
    }
    if (!introduced[targetId]) {
      const dates = entries
        .map((entry) => entry.introduced)
        .filter((value): value is string => Boolean(value));
      if (dates.length > 0) {
        dates.sort();
        introduced[targetId] = dates[0];
        introducedChanged = true;
      }
    }
  }

  if (!cardsChanged && !introducedChanged) {
    return { progress, changed: false };
  }
  return {
    progress: {
      ...progress,
      cards: cardsChanged ? cards : progress.cards,
      introduced: introducedChanged ? introduced : progress.introduced,
    },
    changed: true,
  };
}
