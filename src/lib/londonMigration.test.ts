import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseLondonContent, type LondonContent } from "./londonContent";
import { planLondonMigration } from "./londonMigration";
import { emptyProgress } from "./progress";
import { emptyRewards } from "./rewards";
import { newCard } from "./srs";
import type { Card, ProgressData } from "./types";

const content = parseLondonContent(
  JSON.parse(
    readFileSync(
      new URL("../../content/london/tree.json", import.meta.url),
      "utf8",
    ),
  ),
  JSON.parse(
    readFileSync(
      new URL("../../content/london/patterns.json", import.meta.url),
      "utf8",
    ),
  ),
) as LondonContent;
const tree = content.tree;
const TODAY = "2026-12-23";
const targetOf = (lineId: string) =>
  tree.legacyLines.find((line) => line.lineId === lineId)!.mappedTo;
const capped = (target: string, intervalDays: number) =>
  target === "x-70b729d0" && intervalDays >= 21 ? 20 : intervalDays;

function card(
  lineId: string,
  intervalDays: number,
  overrides: Partial<Card> = {},
): Card {
  return {
    ...newCard(lineId, "2026-12-01"),
    intervalDays,
    reps: Math.max(1, Math.floor(intervalDays / 2)),
    lapses: 0,
    due: "2026-12-30",
    ...overrides,
  };
}

function progressWith(
  cards: Record<string, Card>,
  extra: Partial<ProgressData> = {},
): ProgressData {
  const base = emptyProgress();
  return {
    ...base,
    cards,
    introduced: Object.fromEntries(
      Object.keys(cards).map((id) => [id, "2026-12-02"]),
    ),
    ...extra,
  };
}

describe("planLondonMigration", () => {
  it("maps exact, legacy-line-ends-here and diverges-at-node records", () => {
    const cases: Array<[string, number]> = [
      ["a45-indian-defense-accelerated-london-system", 25], // exact -> nf6
      ["d02-queen-s-pawn-game-london-system", 12], // diverges -> d5
      [
        "d00-queen-s-pawn-game-accelerated-london-system-steinitz-countergambit",
        28, // legacy-line-ends-here -> x-395f91e0
      ],
      [
        "d02-queen-s-pawn-game-london-system-pterodactyl-variation",
        17, // diverges-only -> x-70b729d0
      ],
    ];
    const cards: Record<string, Card> = {};
    for (const [legacyId, intervalDays] of cases) {
      cards[legacyId] = card(legacyId, intervalDays);
    }
    const progress = progressWith(cards);
    const plan = planLondonMigration(progress, tree);
    expect(plan.changed).toBe(true);
    for (const [legacyId, intervalDays] of cases) {
      const target = targetOf(legacyId);
      const stored = progress.cards[legacyId];
      const migrated = plan.progress.cards[`london:${target}`];
      expect(migrated, target).toEqual({
        ...stored,
        lineId: `london:${target}`,
        intervalDays: capped(target, intervalDays),
      });
      expect(plan.progress.cards[legacyId]).toBe(stored);
      expect(plan.progress.introduced[legacyId]).toBe("2026-12-02");
    }
    expect(targetOf("a45-indian-defense-accelerated-london-system")).toBe("nf6~Bf4");
    expect(
      targetOf("d00-queen-s-pawn-game-accelerated-london-system-steinitz-countergambit"),
    ).toBe("x-395f91e0");
    expect(targetOf("d02-queen-s-pawn-game-london-system")).toBe("d5~Bf4");
    expect(
      targetOf("d02-queen-s-pawn-game-london-system-pterodactyl-variation"),
    ).toBe("x-70b729d0");
    expect("london:x-395f91e0" in plan.progress.cards).toBe(true);
    // Legacy records and unrelated state stay untouched.
    expect(plan.progress.reviews).toBe(progress.reviews);
    expect(plan.progress.rewards).toBe(progress.rewards);
    expect(plan.progress.streak).toBe(progress.streak);
    expect(plan.progress.profile).toBe(progress.profile);
    expect(plan.progress.streakMeta).toBe(progress.streakMeta);
    expect(plan.progress.cards.other).toBe(progress.cards.other);
  });

  it("ignores malformed entries, unknown relations and unknown targets; non-London cards untouched", () => {
    const caro = card("caro-main", 25);
    const progress = progressWith({ "caro-main": caro });
    const malformed = {
      ...tree,
      legacyLines: [
        { lineId: "a48-london-system", mappedTo: "nf6", relation: "unknown" },
        { lineId: "a48-london-system", mappedTo: "missing-node", relation: "exact" },
        null,
      ],
    } as unknown as typeof tree;
    const plan = planLondonMigration(progress, malformed);
    expect(plan).toEqual({ progress, changed: false });
    expect(plan.progress.cards["caro-main"]).toBe(caro);
    expect(planLondonMigration(progress, null as unknown as typeof tree)).toEqual({
      progress,
      changed: false,
    });
  });

  it("picks the best state per node and breaks ties by legacyId ascending", () => {
    // a48-* legacy lines map to nf6; highest interval wins unless diverges-only.
    const a = card("a48-london-system-3", 20, { reps: 5, lapses: 1 });
    const b = card("a48-london-system-with-bd3", 20, { reps: 5, lapses: 0 });
    const c = card("a48-london-system-with-be2", 20, { reps: 4, lapses: 0 });
    const d = card("a48-london-system-with-be2-2", 23, { reps: 1, lapses: 4 });
    const progress = progressWith({
      "a48-london-system-3": a,
      "a48-london-system-with-bd3": b,
      "a48-london-system-with-be2": c,
      "a48-london-system-with-be2-2": d,
    });
    const plan = planLondonMigration(progress, tree);
    // Highest interval wins (d, 23); nf6 also has an exact legacy mapping so mastery is allowed.
    expect(plan.progress.cards["london:nf6~Bf4"]).toEqual({
      ...d,
      lineId: "london:nf6~Bf4",
    });

    const tie = progressWith({
      "a48-london-system-3": card("a48-london-system-3", 22, { reps: 3, lapses: 0 }),
      "a48-london-system-with-bd3": card(
        "a48-london-system-with-bd3",
        22,
        { reps: 3, lapses: 0 },
      ),
    });
    const tiePlan = planLondonMigration(tie, tree);
    expect(tiePlan.progress.cards["london:nf6~Bf4"]).toEqual({
      ...tie.cards["a48-london-system-3"],
      lineId: "london:nf6~Bf4",
    });
  });

  it("caps diverges-only nodes at 20 days and leaves other nodes mastered", () => {
    const d5Winner = card("d00-queen-s-pawn-game-accelerated-london-system", 30, {
      ease: 2.1,
      due: "2026-12-29",
      reps: 9,
      lapses: 2,
    });
    const d5Loser = card(
      "d00-queen-s-pawn-game-accelerated-london-system-steinitz-countergambit",
      8,
    );
    const pterodactyl = card(
      "d02-queen-s-pawn-game-london-system-pterodactyl-variation",
      21,
    );
    const nf6Legacy = card("a48-london-system", 26);
    const progress = progressWith({
      [d5Winner.lineId]: d5Winner,
      [d5Loser.lineId]: d5Loser,
      [pterodactyl.lineId]: pterodactyl,
      [nf6Legacy.lineId]: nf6Legacy,
    });
    const plan = planLondonMigration(progress, tree);
    expect(plan.progress.cards["london:d5~Bf4"]).toEqual({
      ...d5Winner,
      lineId: "london:d5~Bf4",
      intervalDays: 30,
    });
    expect(plan.progress.cards["london:x-395f91e0"]).toEqual({
      ...d5Loser,
      lineId: "london:x-395f91e0",
    });
    expect(plan.progress.cards["london:x-70b729d0"]).toEqual({
      ...pterodactyl,
      lineId: "london:x-70b729d0",
      intervalDays: 20,
    });
    expect(plan.progress.cards["london:nf6~Bf4"]).toEqual({
      ...nf6Legacy,
      lineId: "london:nf6~Bf4",
      intervalDays: 26,
    });
    // Under the cap stays unchanged only when < 21.
    const low = progressWith({
      [pterodactyl.lineId]: { ...pterodactyl, intervalDays: 18 },
    });
    expect(
      planLondonMigration(low, tree).progress.cards["london:x-70b729d0"].intervalDays,
    ).toBe(18);
    expect(
      planLondonMigration(low, tree).progress.cards["london:x-70b729d0"].ease,
    ).toBe(pterodactyl.ease);
  });

  it("never downgrades an existing target card and never touches a reviewed target", () => {
    const legacyId = "a48-london-system";
    const legacy = card(legacyId, 10);
    const betterExisting = {
      ...card("london:nf6~Bf4", 30),
      due: "2027-01-10",
      ease: 2.7,
    };
    const kept = progressWith(
      { [legacyId]: legacy, "london:nf6~Bf4": betterExisting },
    );
    const plan = planLondonMigration(kept, tree);
    expect(plan.progress.cards["london:nf6~Bf4"]).toBe(betterExisting);

    const worseExisting = card("london:nf6~Bf4", 4);
    const upgraded = planLondonMigration(
      progressWith({ [legacyId]: legacy, "london:nf6~Bf4": worseExisting }),
      tree,
    );
    expect(upgraded.progress.cards["london:nf6~Bf4"]).toEqual({
      ...legacy,
      lineId: "london:nf6~Bf4",
    });

    const tieExisting = card("london:nf6~Bf4", 10, {
      reps: legacy.reps,
      lapses: legacy.lapses,
      ease: 2.9,
    });
    const tiePlan = planLondonMigration(
      progressWith({ [legacyId]: legacy, "london:nf6~Bf4": tieExisting }),
      tree,
    );
    expect(tiePlan.progress.cards["london:nf6~Bf4"]).toBe(tieExisting);

    const reviewed = progressWith(
      { [legacyId]: legacy, "london:nf6~Bf4": worseExisting },
      {
        reviews: [
          {
            id: "r1",
            lineId: "london:nf6~Bf4",
            date: TODAY,
            passed: false,
            mode: "session",
            timestamp: "2026-12-23T12:00:00.000Z",
          },
        ],
      },
    );
    const reviewedPlan = planLondonMigration(reviewed, tree);
    expect(reviewedPlan.progress.cards["london:nf6~Bf4"]).toBe(worseExisting);
    expect(reviewedPlan.changed).toBe(false);
  });

  it("writes the earliest mapped legacy introduction date only when absent", () => {
    const progress = progressWith(
      {
        "a48-london-system-3": card("a48-london-system-3", 5),
        "a48-london-system-with-bd3": card("a48-london-system-with-bd3", 3),
      },
      {
        introduced: {
          "a48-london-system-3": "2026-12-10",
          "a48-london-system-with-bd3": "2026-12-05",
        },
      },
    );
    const plan = planLondonMigration(progress, tree);
    expect(plan.progress.introduced["london:nf6~Bf4"]).toBe(
      "2026-12-05",
    );
    expect(progress.introduced["a48-london-system-3"]).toBe("2026-12-10");

    const existing = progressWith(
      {
        "a48-london-system-3": card("a48-london-system-3", 5),
      },
      {
        introduced: {
          "a48-london-system-3": "2026-12-10",
          "london:nf6~Bf4": "2026-12-20",
        },
      },
    );
    const existingPlan = planLondonMigration(existing, tree);
    expect(existingPlan.progress.introduced["london:nf6~Bf4"]).toBe(
      "2026-12-20",
    );
  });

  it("is deterministic and idempotent with no reward/streak backfill", () => {
    const progress = progressWith(
      {
        "a48-london-system": card("a48-london-system", 26),
        "d00-queen-s-pawn-game-accelerated-london-system": card(
          "d00-queen-s-pawn-game-accelerated-london-system",
          30,
        ),
      },
      { rewards: emptyRewards() },
    );
    const first = planLondonMigration(progress, tree);
    expect(first.changed).toBe(true);
    expect(first.progress.rewards).toEqual(emptyRewards());
    expect(first.progress.reviews).toEqual([]);
    expect(first.progress.streak).toEqual(progress.streak);
    expect(Object.keys(first.progress.rewards?.granted ?? {})).toEqual([]);
    expect(Object.keys(first.progress.rewards?.bestInterval ?? {})).toEqual([]);

    const second = planLondonMigration(first.progress, tree);
    expect(second.changed).toBe(false);
    expect(second.progress).toBe(first.progress);
  });

  it("migrates saved london:* cards from removed ids through the alias map", () => {
    const progress = progressWith(
      {
        "london:nf6-g6": card("london:nf6-g6", 18),
        "london:d5-e6": card("london:d5-e6", 4),
      },
      {
        introduced: {
          "london:nf6-g6": "2026-12-04",
          "london:d5-e6": "2026-12-06",
        },
      },
    );
    const plan = planLondonMigration(progress, tree);
    expect(plan.changed).toBe(true);
    expect(plan.progress.cards["london:nf6~Bf4"]).toMatchObject({
      lineId: "london:nf6~Bf4",
      intervalDays: 18,
    });
    expect(plan.progress.cards["london:d5~Bf4"]).toMatchObject({
      lineId: "london:d5~Bf4",
      intervalDays: 4,
    });
    expect(plan.progress.cards["london:nf6-g6"]).toBeUndefined();
    expect(plan.progress.cards["london:d5-e6"]).toBeUndefined();
    expect(plan.progress.introduced["london:nf6~Bf4"]).toBe("2026-12-04");
  });

  it("repairs malformed legacy cards to one canonical restart card", () => {
    const legacyId = "a48-london-system";
    const valid = card(legacyId, 22);
    const cases: Array<[string, Partial<Card>]> = [
      ["impossible month/day 2026-13-45", { due: "2026-13-45" }],
      ["impossible Feb 31", { due: "2026-02-31" }],
      ["impossible 9999-99-99", { due: "9999-99-99" }],
      ["garbage due", { due: "tomorrow" }],
      ["ease below floor", { ease: 1.2 }],
      ["negative interval", { intervalDays: -1 }],
      ["fraction interval", { intervalDays: 1.5 }],
      ["negative reps", { reps: -1 }],
      ["fraction reps", { reps: 1.5 }],
      ["negative lapses", { lapses: -1 }],
      ["fraction lapses", { lapses: 0.5 }],
    ];
    for (const [label, override] of cases) {
      const progress = emptyProgress();
      const stored = { ...valid, ...override } as Card;
      progress.cards[legacyId] = stored;
      const plan = planLondonMigration(progress, tree);
      expect(plan.changed, label).toBe(true);
      // One canonical restart state (never per-field mixing), due at the epoch.
      expect(plan.progress.cards["london:nf6~Bf4"], label).toEqual(
        newCard("london:nf6~Bf4", "1970-01-01"),
      );
      expect(plan.progress.cards[legacyId], label).toBe(stored);
    }

    const missingDue = emptyProgress();
    missingDue.cards[legacyId] = { ...valid, due: undefined } as unknown as Card;
    expect(
      planLondonMigration(missingDue, tree).progress.cards["london:nf6~Bf4"],
    ).toEqual(newCard("london:nf6~Bf4", "1970-01-01"));
  });

  it("caps alias transfers at 20 days (different positions never confer mastery)", () => {
    const oldId = "nf6-g6";
    const stored = card(`london:${oldId}`, 30, {
      ease: 2.2,
      reps: 9,
      lapses: 3,
      due: "2027-01-15",
    });
    const progress = progressWith({ [`london:${oldId}`]: stored });
    const plan = planLondonMigration(progress, tree);
    expect(plan.changed).toBe(true);
    expect(plan.progress.cards["london:nf6~Bf4"]).toEqual({
      ...stored,
      lineId: "london:nf6~Bf4",
      intervalDays: 20,
    });
    expect(plan.progress.cards[`london:${oldId}`]).toBeUndefined();
    expect(plan.progress.cards["london:side:side-365-setup-order-alt"]).toBeUndefined();

    // Second run is byte-identical / no-op.
    const second = planLondonMigration(plan.progress, tree);
    expect(second.changed).toBe(false);
    expect(second.progress).toBe(plan.progress);
    expect(JSON.stringify(second.progress)).toBe(JSON.stringify(plan.progress));
  });

  it("leaves old move-changed id cards/introductions untouched and never transfers them", () => {
    const oldCard = card("london:d5", 40, { reps: 8, due: "2027-02-01" });
    const progress = progressWith(
      { "london:d5": oldCard },
      { introduced: { "london:d5": "2026-12-01" } },
    );
    const plan = planLondonMigration(progress, tree);
    expect(plan.changed).toBe(false);
    expect(plan.progress).toBe(progress);
    expect(plan.progress.cards["london:d5"]).toBe(oldCard);
    expect(plan.progress.cards["london:d5~Bf4"]).toBeUndefined();
    expect(plan.progress.introduced["london:d5"]).toBe("2026-12-01");
    expect(plan.progress.introduced["london:d5~Bf4"]).toBeUndefined();
  });

  it("refuses to migrate when the tree does not match the alias set identity", () => {
    const progress = progressWith({
      "london:nf6-g6": card("london:nf6-g6", 18),
      "a48-london-system": card("a48-london-system", 26),
    });
    for (const badTree of [
      { ...tree, schema: 1 },
      { ...tree, format: "old" },
      { ...tree, contentId: "stale" },
      { ...tree, idDiff: undefined },
      { ...tree, idDiff: { removedIds: ["missing"] } },
    ]) {
      const plan = planLondonMigration(progress, badTree as unknown as typeof tree);
      expect(plan.changed).toBe(false);
      expect(plan.progress).toBe(progress);
      expect(plan.progress.cards["london:nf6-g6"]).toBe(progress.cards["london:nf6-g6"]);
      expect(plan.progress.cards["london:nf6"]).toBeUndefined();
    }
  });
});
