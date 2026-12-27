import { readFileSync } from "node:fs";
import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import {
  BRANCH_ROUTE,
  branchScenarios,
  branchSummary,
  runAttempt,
  runHint,
  runReply,
  startRun,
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

describe("branch run", () => {
  const scenario = branchScenarios(tree).find((s) => s.move3)!;
  const node2 = tree.nodes[scenario.move2];
  const node3 = tree.nodes[scenario.move3!];
  const uci = (n: typeof node2) =>
    [n.correctUci.slice(0, 2), n.correctUci.slice(2, 4)] as const;

  it("starts on move 2 with Black's reply as the last move", () => {
    const run = startRun(tree, scenario);
    expect(run.fen).toBe(node2.fen);
    expect(run.phase).toBe("move");
    expect(run.lastMove?.san).toBe(scenario.firstReply);
  });

  it("plays move 2, the opponent reply as its own step, move 3, then stops", () => {
    let run = startRun(tree, scenario);
    const [f2, t2] = uci(node2);
    const first = runAttempt(tree, scenario, run, f2, t2);
    expect(first.outcome).toBe("correct");
    expect(first.grade).toBe(true);
    expect(first.run.phase).toBe("reply");
    run = runReply(tree, scenario, first.run);
    expect(run.phase).toBe("move");
    expect(run.step).toBe(1);
    expect(run.fen).toBe(node3.fen);
    expect(run.lastMove?.san).toBe(scenario.secondReply);
    const [f3, t3] = uci(node3);
    const last = runAttempt(tree, scenario, run, f3, t3);
    expect(last.outcome).toBe("correct");
    expect(last.run.phase).toBe("done");
    expect(runReply(tree, scenario, last.run).phase).toBe("done");
  });

  it("grades a miss once, keeps the board live and accepts the right move straight away", () => {
    const run = startRun(tree, scenario);
    const wrong = new Chess(node2.fen)
      .moves({ verbose: true })
      .find((m) => m.san !== node2.correct)!;
    const miss = runAttempt(tree, scenario, run, wrong.from, wrong.to);
    expect(miss.outcome).toBe("wrong");
    expect(miss.grade).toBe(false);
    expect(miss.run.phase).toBe("miss");
    const again = runAttempt(tree, scenario, miss.run, wrong.from, wrong.to);
    expect(again.grade).toBeNull();
    const [f2, t2] = uci(node2);
    const fixed = runAttempt(tree, scenario, miss.run, f2, t2);
    expect(fixed.outcome).toBe("correct");
    expect(fixed.grade).toBeNull();
    expect(fixed.run.phase).toBe("reply");
  });

  it("counts a hint as a failed first attempt and ignores moves during the reply", () => {
    const hinted = runHint(startRun(tree, scenario));
    expect(hinted.grade).toBe(false);
    expect(runHint(hinted.run).grade).toBeNull();
    const [f2, t2] = uci(node2);
    const ok = runAttempt(tree, scenario, hinted.run, f2, t2);
    expect(ok.grade).toBeNull();
    expect(runAttempt(tree, scenario, ok.run, f2, t2).outcome).toBe("ignored");
  });

  it("uses the route name the Openings button sends", () => {
    expect(BRANCH_ROUTE).toBe("branch");
  });
});

describe("branch summary", () => {
  it("counts each scenario once by status", () => {
    const scenarios = branchScenarios(tree);
    const none = branchSummary(tree, progressWith({}), TODAY, MASTERED);
    expect(none).toEqual({
      total: scenarios.length,
      mastered: 0,
      due: 0,
      fresh: scenarios.length,
      missed: 0,
    });
    const cards: Record<string, Partial<ProgressData["cards"][string]>> = {};
    for (const s of scenarios) {
      for (const id of scenarioNodeIds(s)) cards[id] = { intervalDays: 30 };
    }
    const all = branchSummary(tree, progressWith(cards), TODAY, MASTERED);
    expect(all.mastered).toBe(scenarios.length);
    expect(all.fresh + all.due + all.missed).toBe(0);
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
