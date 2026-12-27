import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  branchScenarios,
  pickNextScenario,
  scenarioById,
  scenarioNodeIds,
  scenarioNodes,
  scenarioStatus,
} from "./branchDrill";
import { parseLondonContent, type LondonContent } from "./londonContent";
import { londonCardId } from "./londonSrs";
import type { ProgressData } from "./types";

const content = parseLondonContent(
  JSON.parse(
    readFileSync(new URL("../../content/london/tree.json", import.meta.url), "utf8"),
  ),
  JSON.parse(
    readFileSync(new URL("../../content/london/patterns.json", import.meta.url), "utf8"),
  ),
) as LondonContent;
const { tree } = content;
const TODAY = "2026-12-26";
const MASTERED = 21;

function progressWith(
  cards: Record<string, Partial<ProgressData["cards"][string]>>,
): ProgressData {
  const full: Record<string, unknown> = {};
  for (const [nodeId, card] of Object.entries(cards)) {
    full[londonCardId(nodeId)] = {
      lineId: londonCardId(nodeId),
      due: "2027-01-30",
      intervalDays: 3,
      reps: 2,
      lapses: 0,
      ...card,
    };
  }
  return { cards: full, introduced: {} } as unknown as ProgressData;
}

describe("branch scenarios", () => {
  const scenarios = branchScenarios(tree);

  it("builds one scenario per opponent reply path with unique ids", () => {
    expect(scenarios.length).toBeGreaterThan(10);
    expect(new Set(scenarios.map((s) => s.id)).size).toBe(scenarios.length);
  });

  it("every scenario resolves to real tree nodes and stops after move 3", () => {
    for (const scenario of scenarios) {
      const ids = scenarioNodeIds(scenario);
      expect(ids.length).toBeLessThanOrEqual(2);
      expect(scenarioNodes(tree, scenario)).toHaveLength(ids.length);
      const move2 = tree.nodes[scenario.move2];
      expect(
        tree.nodes[tree.root].replies.some((r) => r.child === move2.id),
      ).toBe(true);
      if (scenario.move3) {
        expect(move2.replies.some((r) => r.child === scenario.move3)).toBe(true);
      }
    }
  });

  it("finds a scenario by id and returns null for unknown ids", () => {
    const first = scenarios[0];
    expect(scenarioById(tree, first.id)?.id).toBe(first.id);
    expect(scenarioById(tree, "nope")).toBeNull();
  });
});

describe("scenario status and picking", () => {
  const scenarios = branchScenarios(tree);
  const empty = progressWith({});

  it("is new without cards, mastered only when every node is mastered", () => {
    const s = scenarios.find((x) => x.move3) ?? scenarios[0];
    expect(scenarioStatus(empty, s, TODAY, MASTERED)).toBe("new");
    const ids = scenarioNodeIds(s);
    const all = Object.fromEntries(ids.map((id) => [id, { intervalDays: 30 }]));
    expect(scenarioStatus(progressWith(all), s, TODAY, MASTERED)).toBe("mastered");
    if (ids.length > 1) {
      const partial = progressWith({ [ids[0]]: { intervalDays: 30 } });
      expect(scenarioStatus(partial, s, TODAY, MASTERED)).toBe("new");
    }
  });

  it("flags missed and due cards", () => {
    const s = scenarios[0];
    const ids = scenarioNodeIds(s);
    const cards = Object.fromEntries(ids.map((id) => [id, { lapses: 1 }]));
    expect(scenarioStatus(progressWith(cards), s, TODAY, MASTERED)).toBe("missed");
    const due = Object.fromEntries(ids.map((id) => [id, { due: "2026-12-01" }]));
    expect(scenarioStatus(progressWith(due), s, TODAY, MASTERED)).toBe("due");
  });

  it("picks unseen first, then missed, and never repeats the excluded one", () => {
    const first = pickNextScenario(tree, empty, TODAY, MASTERED);
    expect(first?.id).toBe(scenarios[0].id);
    const next = pickNextScenario(tree, empty, TODAY, MASTERED, first?.id);
    expect(next?.id).not.toBe(first?.id);

    // Everything learned and mastered except one missed scenario.
    const cards: Record<string, Partial<ProgressData["cards"][string]>> = {};
    for (const s of scenarios) {
      for (const id of scenarioNodeIds(s)) cards[id] = { intervalDays: 30 };
    }
    const target = [...scenarios].reverse().find((s) => s.move3)!;
    cards[target.move3!] = { intervalDays: 2, lapses: 2 };
    const picked = pickNextScenario(tree, progressWith(cards), TODAY, MASTERED);
    expect(scenarioNodeIds(picked!)).toContain(target.move3);
    expect(
      scenarioStatus(progressWith(cards), picked!, TODAY, MASTERED),
    ).toBe("missed");
  });
});
