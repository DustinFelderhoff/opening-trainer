import { nextStepCopy } from "../copy/nextStep";
import type { LondonFamily } from "./londonContent";
import { cardIdFor, type OpeningSpec } from "./openingSpec";
import type { Card } from "./types";

/** What the card tells the learner to do; the app maps each to an existing handler. */
export type NextStepAction =
  | { type: "review" }
  | { type: "position"; openingId: string; nodeId: string }
  | { type: "family"; openingId: string; nodeId: string }
  | { type: "learn" }
  | { type: "opening"; openingId: string }
  | { type: "puzzles" };

export interface NextStep {
  /** Card label; carried here so the main bundle needs no copy of its own. */
  eyebrow: string;
  kind: "review" | "fix" | "family" | "next" | "start" | "caughtUp";
  headline: string;
  reason: string;
  button: string;
  action: NextStepAction;
}

export interface FamilyProgress {
  openingId: string;
  openingTitle: string;
  familyId: string;
  familyLabel: string;
  total: number;
  learned: number;
  /** First position of the family, in teaching order, that has not been learned yet. */
  firstUnlearnedNodeId: string | null;
}

export interface WeakSpot {
  openingId: string;
  openingTitle: string;
  nodeId: string;
  /** The wrong move played most often, or null if the position was only hinted. */
  wrong: string | null;
  /** True when the position is also due for review today. */
  due: boolean;
}

export interface NextStepInput {
  dueCount: number;
  weak: WeakSpot[];
  families: FamilyProgress[];
  /** Today's next new position (a card id), or null when none is left. */
  nextNewCardId: string | null;
  /** The opening that card belongs to, for the headline. */
  nextNewOpeningId?: string | null;
  nextNewOpeningTitle: string | null;
  /** Openings in teaching order, with whether any position has been learned. */
  openings: Array<{ id: string; title: string; started: boolean }>;
}

/** Families at least this far along count as "close to finished". */
export const CLOSE_TO_FINISHED = 0.5;

/**
 * Family completion from the saved cards: a position is learned once it has been recalled once.
 * `families` is the tree's families already in teaching order (the caller loads `orderedFamilies`
 * lazily, because London-named modules must only ever be dynamically imported).
 */
export function familyProgress(
  spec: OpeningSpec,
  families: LondonFamily[],
  cards: Record<string, Card>,
): FamilyProgress[] {
  return families.map((family) => {
    let learned = 0;
    let firstUnlearned: string | null = null;
    for (const nodeId of family.nodes) {
      const card = cards[cardIdFor(spec, nodeId)];
      if (card && card.reps >= 1) learned += 1;
      else if (firstUnlearned === null) firstUnlearned = nodeId;
    }
    return {
      openingId: spec.id,
      openingTitle: spec.title,
      familyId: family.id,
      familyLabel: family.label,
      total: family.nodes.length,
      learned,
      firstUnlearnedNodeId: firstUnlearned,
    };
  });
}

/** The nearest-to-finished family: at least half learned, something left, fewest left first. */
export function closestFamily(families: FamilyProgress[]): FamilyProgress | null {
  const candidates = families.filter(
    (family) =>
      family.firstUnlearnedNodeId !== null &&
      family.total > 0 &&
      family.learned < family.total &&
      family.learned / family.total >= CLOSE_TO_FINISHED,
  );
  candidates.sort(
    (a, b) =>
      a.total - a.learned - (b.total - b.learned) ||
      b.learned / b.total - a.learned / a.total,
  );
  return candidates[0] ?? null;
}

/** The first rule that applies wins. Due reviews come before anything new. */
export function chooseNextStep(input: NextStepInput): NextStep {
  const copy = nextStepCopy;
  if (input.dueCount > 0) {
    const missed = Math.min(input.dueCount, input.weak.filter((spot) => spot.due).length);
    return {
      eyebrow: copy.eyebrow,
      kind: "review",
      headline: copy.review.headline(input.dueCount),
      reason: copy.review.reason(missed),
      button: copy.review.button,
      action: { type: "review" },
    };
  }
  const weak = input.weak[0];
  if (weak) {
    return {
      eyebrow: copy.eyebrow,
      kind: "fix",
      headline: copy.fix.headline(weak.openingTitle),
      reason: copy.fix.reason(weak.wrong),
      button: copy.fix.button,
      action: { type: "position", openingId: weak.openingId, nodeId: weak.nodeId },
    };
  }
  const family = closestFamily(input.families);
  if (family && family.firstUnlearnedNodeId) {
    return {
      eyebrow: copy.eyebrow,
      kind: "family",
      headline: copy.family.headline(family.total - family.learned, family.familyLabel),
      reason: copy.family.reason,
      button: copy.family.button,
      action: { type: "family", openingId: family.openingId, nodeId: family.firstUnlearnedNodeId },
    };
  }
  if (input.nextNewCardId) {
    const anyStarted = input.openings.some((opening) => opening.started);
    const opening = input.openings.find((item) => item.id === input.nextNewOpeningId);
    // A brand-new profile just learns its first position; later, a new opening says so.
    if (opening && !opening.started && anyStarted) {
      return {
        eyebrow: copy.eyebrow,
        kind: "start",
        headline: copy.start.headline(opening.title),
        reason: copy.start.reason,
        button: copy.start.button,
        action: { type: "learn" },
      };
    }
    return {
      eyebrow: copy.eyebrow,
      kind: "next",
      headline: copy.next.headline(opening?.title ?? input.nextNewOpeningTitle ?? "next opening"),
      reason: copy.next.reason,
      button: copy.next.button,
      action: { type: "learn" },
    };
  }  return {
    eyebrow: copy.eyebrow,
    kind: "caughtUp",
    headline: copy.caughtUp.headline,
    reason: copy.caughtUp.reason,
    button: copy.caughtUp.button,
    action: { type: "puzzles" },
  };
}
