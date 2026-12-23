import { londonCardId } from "./londonSrs";
import { LONDON_NODE_ALIASES } from "./londonAliases";
import { INITIAL_EASE, MIN_EASE } from "./srs";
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
  const { lineId, ease, intervalDays, reps, due, lapses } =
    value as Partial<Card>;
  return (
    lineId === legacyId &&
    typeof ease === "number" &&
    Number.isFinite(ease) &&
    ease >= 1.3 &&
    typeof intervalDays === "number" &&
    Number.isInteger(intervalDays) &&
    intervalDays >= 0 &&
    typeof reps === "number" &&
    Number.isInteger(reps) &&
    reps >= 0 &&
    typeof lapses === "number" &&
    Number.isInteger(lapses) &&
    lapses >= 0 &&
    typeof due === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(due)
  );
}

function repairStoredCard(value: unknown, legacyId: string): Card | null {
  if (typeof value !== "object" || value === null) return null;
  const card = value as Partial<Card>;
  const nonNegativeInt = (input: unknown) =>
    typeof input === "number" && Number.isInteger(input) && input >= 0
      ? input
      : 0;
  return {
    lineId: legacyId,
    ease:
      typeof card.ease === "number" && Number.isFinite(card.ease)
        ? Math.max(MIN_EASE, card.ease)
        : INITIAL_EASE,
    intervalDays: nonNegativeInt(card.intervalDays),
    reps: nonNegativeInt(card.reps),
    lapses: nonNegativeInt(card.lapses),
    due:
      typeof card.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(card.due)
        ? card.due
        : "1970-01-01",
  };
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
    else {
      // Malformed legacy records degrade deterministically to a restart card
      // (epoch due = due immediately, no clock read) instead of vanishing.
      const repaired = repairStoredCard(card, line.lineId);
      if (repaired) entry.card = repaired;
    }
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

  for (const [oldId, newId] of Object.entries(LONDON_NODE_ALIASES)) {
    if (!tree.nodes[newId]) continue;
    const oldCardId = londonCardId(oldId);
    const targetId = londonCardId(newId);
    const raw = progress.cards?.[oldCardId];
    let candidate: Card | null = null;
    if (raw !== undefined) {
      candidate = isStoredCard(raw, oldCardId)
        ? { ...raw, lineId: targetId }
        : (() => {
            const repaired = repairStoredCard(raw, oldCardId);
            return repaired ? { ...repaired, lineId: targetId } : null;
          })();
    }
    const skipCard =
      reviewedTargets.has(targetId) || reviewedTargets.has(oldCardId);
    if (candidate && !skipCard) {
      const existing = cards[targetId];
      if (!existing || strictlyBetter(candidate, existing)) {
        cards[targetId] = candidate;
        cardsChanged = true;
      }
    }
    if (raw !== undefined && !skipCard) {
      delete cards[oldCardId];
      cardsChanged = true;
    }
    const oldIntro = progress.introduced?.[oldCardId];
    if (isValidIsoDate(oldIntro)) {
      if (!introduced[targetId]) {
        introduced[targetId] = oldIntro;
        introducedChanged = true;
      }
      delete introduced[oldCardId];
      introducedChanged = true;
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
