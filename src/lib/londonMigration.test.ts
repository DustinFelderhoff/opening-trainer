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
  it("maps exact, prefix, legacy-line-ends-here and diverges-at-node records", () => {
    const cases: Array<[string, string, number]> = [
      ["a48-london-system", "nf6-g6", 25], // exact
      ["a46-indian-defense-london-system", "nf6", 12], // prefix
      [
        "a48-london-system-3",
        "nf6-g6-bg7-e3-d6",
        28, // legacy-line-ends-here (also has diverges mappings)
      ],
      [
        "d00-queen-s-pawn-game-accelerated-london-system",
        "d5",
        30, // diverges-at-node
      ],
    ];
    const cards: Record<string, Card> = {};
    for (const [legacyId, , intervalDays] of cases) {
      cards[legacyId] = card(legacyId, intervalDays);
    }
    const progress = progressWith(cards);
    const plan = planLondonMigration(progress, tree);
    expect(plan.changed).toBe(true);
    for (const [legacyId, target, intervalDays] of cases) {
      const stored = progress.cards[legacyId];
      const migrated = plan.progress.cards[`london:${target}`];
      expect(migrated, target).toEqual({
        ...stored,
        lineId: `london:${target}`,
        intervalDays: intervalDays >= 21 && target === "d5" ? 20 : intervalDays,
      });
      expect(plan.progress.cards[legacyId]).toBe(stored);
      expect(plan.progress.introduced[legacyId]).toBe("2026-12-02");
    }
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
        { lineId: "a48-london-system", mappedTo: "nf6-g6", relation: "unknown" },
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
    // nf6-g6-bg7-e3-d6 gets four mappings (1 line-ends-here + 3 diverges).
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
    // Highest interval wins (d, 23); node is not diverges-only because of the
    // legacy-line-ends-here entry, so mastery is allowed.
    expect(plan.progress.cards["london:nf6-g6-bg7-e3-d6"]).toEqual({
      ...d,
      lineId: "london:nf6-g6-bg7-e3-d6",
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
    expect(tiePlan.progress.cards["london:nf6-g6-bg7-e3-d6"]).toEqual({
      ...tie.cards["a48-london-system-3"],
      lineId: "london:nf6-g6-bg7-e3-d6",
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
    const g6 = card(
      "d02-queen-s-pawn-game-london-system-pterodactyl-variation",
      21,
    );
    const nf6g6 = card("a48-london-system", 26);
    const progress = progressWith({
      [d5Winner.lineId]: d5Winner,
      [d5Loser.lineId]: d5Loser,
      [g6.lineId]: g6,
      [nf6g6.lineId]: nf6g6,
    });
    const plan = planLondonMigration(progress, tree);
    expect(plan.progress.cards["london:d5"]).toEqual({
      ...d5Winner,
      lineId: "london:d5",
      intervalDays: 20,
    });
    expect(plan.progress.cards["london:g6"]).toEqual({
      ...g6,
      lineId: "london:g6",
      intervalDays: 20,
    });
    expect(plan.progress.cards["london:nf6-g6"]).toEqual({
      ...nf6g6,
      lineId: "london:nf6-g6",
      intervalDays: 26,
    });
    // Under the cap stays capped only when >= 21.
    const low = progressWith({
      [d5Winner.lineId]: { ...d5Winner, intervalDays: 18 },
    });
    expect(planLondonMigration(low, tree).progress.cards["london:d5"].intervalDays).toBe(
      18,
    );
  });

  it("never downgrades an existing target card and never touches a reviewed target", () => {
    const legacyId = "a48-london-system";
    const legacy = card(legacyId, 10);
    const betterExisting = {
      ...card("london:nf6-g6", 30),
      due: "2027-01-10",
      ease: 2.7,
    };
    const kept = progressWith(
      { [legacyId]: legacy, "london:nf6-g6": betterExisting },
    );
    const plan = planLondonMigration(kept, tree);
    expect(plan.progress.cards["london:nf6-g6"]).toBe(betterExisting);

    const worseExisting = card("london:nf6-g6", 4);
    const upgraded = planLondonMigration(
      progressWith({ [legacyId]: legacy, "london:nf6-g6": worseExisting }),
      tree,
    );
    expect(upgraded.progress.cards["london:nf6-g6"]).toEqual({
      ...legacy,
      lineId: "london:nf6-g6",
    });

    const tieExisting = card("london:nf6-g6", 10, {
      reps: legacy.reps,
      lapses: legacy.lapses,
      ease: 2.9,
    });
    const tiePlan = planLondonMigration(
      progressWith({ [legacyId]: legacy, "london:nf6-g6": tieExisting }),
      tree,
    );
    expect(tiePlan.progress.cards["london:nf6-g6"]).toBe(tieExisting);

    const reviewed = progressWith(
      { [legacyId]: legacy, "london:nf6-g6": worseExisting },
      {
        reviews: [
          {
            id: "r1",
            lineId: "london:nf6-g6",
            date: TODAY,
            passed: false,
            mode: "session",
            timestamp: "2026-12-23T12:00:00.000Z",
          },
        ],
      },
    );
    const reviewedPlan = planLondonMigration(reviewed, tree);
    expect(reviewedPlan.progress.cards["london:nf6-g6"]).toBe(worseExisting);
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
    expect(plan.progress.introduced["london:nf6-g6-bg7-e3-d6"]).toBe(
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
          "london:nf6-g6-bg7-e3-d6": "2026-12-20",
        },
      },
    );
    const existingPlan = planLondonMigration(existing, tree);
    expect(existingPlan.progress.introduced["london:nf6-g6-bg7-e3-d6"]).toBe(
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

  it("repairs legacy cards failing Card invariants deterministically", () => {
    const legacyId = "a48-london-system";
    const valid = card(legacyId, 22);
    const cases: Array<[Partial<Card>, Partial<Card>]> = [
      [{ ease: 1.2 }, { ease: 1.3 }],
      [{ intervalDays: -1 }, { intervalDays: 0 }],
      [{ intervalDays: 1.5 }, { intervalDays: 0 }],
      [{ reps: -1 }, { reps: 0 }],
      [{ reps: 1.5 }, { reps: 0 }],
      [{ lapses: -1 }, { lapses: 0 }],
      [{ lapses: 0.5 }, { lapses: 0 }],
      [{ due: "tomorrow" }, { due: "1970-01-01" }],
    ];
    for (const [override, expected] of cases) {
      const progress = emptyProgress();
      const stored = { ...valid, ...override } as Card;
      progress.cards[legacyId] = stored;
      const plan = planLondonMigration(progress, tree);
      expect(plan.changed, JSON.stringify(override)).toBe(true);
      expect(plan.progress.cards["london:nf6-g6"]).toEqual({
        ...stored,
        lineId: "london:nf6-g6",
        ...expected,
      });
      expect(plan.progress.cards[legacyId]).toBe(stored);
    }
  });
});
