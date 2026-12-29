import { describe, expect, it } from "vitest";
import { nextStepCopy } from "../copy/nextStep";
import {
  chooseNextStep,
  closestFamily,
  familyProgress,
  type FamilyProgress,
  type NextStepInput,
  type WeakSpot,
} from "./nextStep";
import type { LondonFamily, LondonTree } from "./londonContent";
import { LONDON_SPEC } from "./openingSpec";
import { newCard } from "./srs";
import type { Card } from "./types";

const family = (over: Partial<FamilyProgress>): FamilyProgress => ({
  openingId: "caro-kann",
  openingTitle: "Caro-Kann",
  familyId: "advance",
  familyLabel: "Advance",
  total: 10,
  learned: 6,
  firstUnlearnedNodeId: "x-1",
  ...over,
});

const weakSpot = (over: Partial<WeakSpot> = {}): WeakSpot => ({
  openingId: "pirc",
  openingTitle: "Pirc",
  nodeId: "x-9",
  wrong: "Nf3",
  due: false,
  ...over,
});

const base: NextStepInput = {
  dueCount: 0,
  weak: [],
  families: [],
  nextNewCardId: null,
  nextNewOpeningId: null,
  nextNewOpeningTitle: null,
  openings: [
    { id: "london", title: "London", started: true },
    { id: "pirc", title: "Pirc", started: false },
  ],
};

describe("chooseNextStep", () => {
  it("1: due reviews come first, even when a new position is waiting", () => {
    const step = chooseNextStep({ ...base, dueCount: 8, nextNewCardId: "london:x-1", nextNewOpeningId: "london", nextNewOpeningTitle: "London" });
    expect(step).toMatchObject({ kind: "review", headline: "Review 8 due positions", action: { type: "review" } });
    expect(step.reason).toBe("Keeps what you learned from fading.");
  });

  it("1: names how many due positions were missed lately", () => {
    const step = chooseNextStep({ ...base, dueCount: 3, weak: [weakSpot({ due: true }), weakSpot({ due: true, nodeId: "x-2" }), weakSpot({ due: false })] });
    expect(step.reason).toBe("2 are positions you missed lately.");
    expect(chooseNextStep({ ...base, dueCount: 1, weak: [weakSpot({ due: true })] }).reason).toBe("1 is a position you missed lately.");
    expect(chooseNextStep({ ...base, dueCount: 1 }).headline).toBe("Review 1 due position");
  });

  it("2: a weak spot with nothing due points at that position", () => {
    const step = chooseNextStep({ ...base, weak: [weakSpot()], families: [family({})] });
    expect(step).toMatchObject({
      kind: "fix",
      headline: "Fix a slip in the Pirc",
      reason: "You often play Nf3 here.",
      action: { type: "position", openingId: "pirc", nodeId: "x-9" },
    });
    expect(chooseNextStep({ ...base, weak: [weakSpot({ wrong: null })] }).reason).toBe("You needed a hint here last time.");
  });

  it("3: the family closest to finished, when nothing is due or weak", () => {
    const step = chooseNextStep({
      ...base,
      families: [family({ learned: 5, total: 10 }), family({ familyId: "exchange", familyLabel: "Exchange", learned: 8, total: 10, firstUnlearnedNodeId: "x-77" })],
      nextNewCardId: "london:x-1",
      nextNewOpeningId: "london",
      nextNewOpeningTitle: "London",
    });
    expect(step).toMatchObject({
      kind: "family",
      headline: "2 positions left in Exchange",
      action: { type: "family", openingId: "caro-kann", nodeId: "x-77" },
    });
  });

  it("3: ignores families under half done, finished families, and ones with no position left", () => {
    expect(closestFamily([family({ learned: 4, total: 10 })])).toBeNull();
    expect(closestFamily([family({ learned: 10, total: 10, firstUnlearnedNodeId: null })])).toBeNull();
    expect(closestFamily([family({ learned: 5, total: 10, firstUnlearnedNodeId: null })])).toBeNull();
    expect(closestFamily([family({ learned: 5, total: 10 })])?.learned).toBe(5);
  });

  it("3: ties on positions left go to the family that is further along", () => {
    const a = family({ familyId: "a", learned: 6, total: 8 });
    const b = family({ familyId: "b", learned: 9, total: 11 });
    const c = family({ familyId: "c", learned: 4, total: 6 });
    // All three have 2 left; b is furthest along (9 of 11).
    expect(closestFamily([a, b, c])?.familyId).toBe("b");
    expect(closestFamily([family({ familyId: "x", learned: 5, total: 7 }), family({ familyId: "y", learned: 7, total: 9 })])?.familyId).toBe("y");
  });

  it("4: a new profile learns its first position", () => {
    const step = chooseNextStep({
      ...base,
      openings: base.openings.map((opening) => ({ ...opening, started: false })),
      nextNewCardId: "london:root",
      nextNewOpeningId: "london",
      nextNewOpeningTitle: "London",
    });
    expect(step).toMatchObject({ kind: "next", headline: "Next position: London", action: { type: "learn" } });
  });

  it("4 and 5: the next new position is a plain next position inside a started opening, and a new opening says so", () => {
    const inProgress = chooseNextStep({ ...base, nextNewCardId: "london:x-5", nextNewOpeningId: "london", nextNewOpeningTitle: "London" });
    expect(inProgress.kind).toBe("next");
    const fresh = chooseNextStep({ ...base, nextNewCardId: "pirc:root", nextNewOpeningId: "pirc", nextNewOpeningTitle: "Pirc" });
    expect(fresh).toMatchObject({ kind: "start", headline: "You have not started the Pirc", action: { type: "learn" } });
  });

  it("6: everything solid sends you to a puzzle", () => {
    expect(chooseNextStep(base)).toMatchObject({ kind: "caughtUp", headline: "All caught up", action: { type: "puzzles" } });
  });
});

describe("familyProgress", () => {
  const tree = {
    families: [
      { id: "b-fam", firstMove: "g6", label: "Modern", note: "", rootNode: "x-3", teachingOrder: 2, ownCount: 2, nodeCount: 2, nodes: ["x-3", "x-4"] },
      { id: "a-fam", firstMove: "d5", label: "Classical", note: "", rootNode: "x-1", teachingOrder: 1, ownCount: 3, nodeCount: 3, nodes: ["x-1", "x-2", "x-5"] },
    ],
  } as unknown as LondonTree;
  // The caller passes families already in teaching order.
  const sorted = [...(tree.families as unknown as LondonFamily[])].sort((a, b) => a.teachingOrder - b.teachingOrder);
  const card = (id: string, reps: number): Card => ({ ...newCard(`london:${id}`, "2026-12-29"), reps });

  it("counts positions recalled at least once and finds the first one left, in teaching order", () => {
    const result = familyProgress(LONDON_SPEC, sorted, {
      "london:x-1": card("x-1", 2),
      "london:x-2": card("x-2", 0),
      "london:x-5": card("x-5", 1),
    });
    expect(result.map((item) => item.familyId)).toEqual(["a-fam", "b-fam"]);
    expect(result[0]).toMatchObject({ total: 3, learned: 2, firstUnlearnedNodeId: "x-2", familyLabel: "Classical", openingId: "london" });
    expect(result[1]).toMatchObject({ total: 2, learned: 0, firstUnlearnedNodeId: "x-3" });
  });

  it("a fully learned family has nothing left", () => {
    const result = familyProgress(LONDON_SPEC, sorted, { "london:x-3": card("x-3", 1), "london:x-4": card("x-4", 3) });
    expect(result[1]).toMatchObject({ learned: 2, firstUnlearnedNodeId: null });
  });
});

describe("next step copy", () => {
  it("keeps every line short and plain", () => {
    const lines = [
      nextStepCopy.eyebrow,
      nextStepCopy.review.headline(12),
      nextStepCopy.review.reason(0),
      nextStepCopy.review.reason(3),
      nextStepCopy.review.button,
      nextStepCopy.fix.headline("King's Indian"),
      nextStepCopy.fix.reason("Nf3"),
      nextStepCopy.fix.reason(null),
      nextStepCopy.fix.button,
      nextStepCopy.family.headline(3, "Caro-Kann: Advance Variation"),
      nextStepCopy.family.reason,
      nextStepCopy.family.button,
      nextStepCopy.next.headline("Queen's Gambit"),
      nextStepCopy.next.reason,
      nextStepCopy.next.button,
      nextStepCopy.start.headline("King's Indian"),
      nextStepCopy.start.reason,
      nextStepCopy.start.button,
      nextStepCopy.caughtUp.headline,
      nextStepCopy.caughtUp.reason,
      nextStepCopy.caughtUp.button,
    ];
    for (const line of lines) {
      expect(line.length).toBeLessThanOrEqual(110);
      expect(line).not.toMatch(/engine|stockfish|\bcp\b|\beval|\bdepth\b|\bbook\b|\[CONFIRM/i);
    }
  });
});
