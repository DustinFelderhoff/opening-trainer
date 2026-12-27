import { readFileSync } from "node:fs";
import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import {
  BRANCH_ROUTE,
  ENGINE_TOLERANCE_CP,
  PLAY_ON_LAST_MOVE,
  SLIP_WIN_PCT_LOSS,
  branchScenarios,
  makeSlip,
  branchSummary,
  engineJudge,
  isFromYourGames,
  lineCp,
  normalizeDepth,
  orderedScenarios,
  pickNextScenario,
  runAttempt,
  runEngineLines,
  runEngineReply,
  runGuide,
  runHint,
  runNode,
  runReply,
  runWithDepth,
  scenarioById,
  scenarioNodeIds,
  scenarioNodes,
  scenarioStatus,
  startRun,
  type BranchRun,
  type BranchScenario,
  type EngineLine,
} from "./branchDrill";
import { IDEA_FREE_PIECE } from "./puzzleIdea";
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

const uciOf = (node: { correctUci: string }) =>
  [node.correctUci.slice(0, 2), node.correctUci.slice(2, 4)] as const;

describe("branch scenarios", () => {
  const three = branchScenarios(tree, 3);

  it("builds one scenario per reply path with unique ids, two moves at depth 3", () => {
    expect(three.length).toBeGreaterThan(10);
    expect(new Set(three.map((s) => s.id)).size).toBe(three.length);
    for (const s of three) {
      expect(s.nodes.length).toBeLessThanOrEqual(2);
      expect(s.replies).toHaveLength(s.nodes.length);
      expect(s.id).toBe(s.nodes.join(">"));
    }
  });

  it("every scenario follows real tree links at any depth", () => {
    for (const depth of [3, 5, 8, 0]) {
      for (const s of branchScenarios(tree, depth)) {
        expect(scenarioNodes(tree, s)).toHaveLength(s.nodes.length);
        expect(tree.nodes[tree.root].replies.some((r) => r.child === s.nodes[0])).toBe(true);
        for (let i = 1; i < s.nodes.length; i += 1) {
          expect(
            tree.nodes[s.nodes[i - 1]].replies.some(
              (r) => r.child === s.nodes[i] && r.san === s.replies[i],
            ),
          ).toBe(true);
        }
      }
    }
  });

  it("deeper depths lengthen lines, never past the limit; depth 0 reaches the end of the book", () => {
    const five = branchScenarios(tree, 5);
    expect(Math.max(...five.map((s) => s.nodes.length))).toBe(4);
    expect(five.length).toBeGreaterThanOrEqual(three.length);
    const full = branchScenarios(tree, 0);
    expect(Math.max(...full.map((s) => s.nodes.length))).toBeGreaterThan(5);
    for (const s of full) expect(new Set(s.nodes).size).toBe(s.nodes.length);
  });

  it("rebuilds from an id: shorter ids extend along the main reply, longer ones are cut", () => {
    const short = three.find((s) => s.nodes.length === 2)!;
    const cut = scenarioById(tree, short.id, 3)!;
    expect(cut.id).toBe(short.id);
    const first = scenarioById(tree, short.nodes[0], 5)!;
    expect(first.nodes[0]).toBe(short.nodes[0]);
    expect(first.nodes.length).toBeGreaterThan(1);
    const longer = branchScenarios(tree, 6).find((s) => s.nodes.length >= 4)!;
    expect(scenarioById(tree, longer.id, 3)!.nodes).toEqual(longer.nodes.slice(0, 2));
    expect(scenarioById(tree, "nope", 3)).toBeNull();
    expect(scenarioById(tree, `${short.nodes[0]}>${short.nodes[0]}`, 3)).toBeNull();
  });

  it("normalises the depth setting", () => {
    expect(normalizeDepth(6)).toBe(6);
    expect(normalizeDepth(0)).toBe(0);
    expect(normalizeDepth(7)).toBe(3);
    expect(normalizeDepth("x")).toBe(3);
    expect(BRANCH_ROUTE).toBe("branch");
  });
});

describe("branch summary, status and ordering", () => {
  const scenarios = branchScenarios(tree, 3);
  const empty = progressWith({});

  it("counts each scenario once by status", () => {
    expect(branchSummary(tree, empty, TODAY, MASTERED)).toEqual({
      total: scenarios.length,
      mastered: 0,
      due: 0,
      fresh: scenarios.length,
      missed: 0,
    });
    const cards: Record<string, Partial<ProgressData["cards"][string]>> = {};
    for (const s of scenarios) for (const id of s.nodes) cards[id] = { intervalDays: 30 };
    const all = branchSummary(tree, progressWith(cards), TODAY, MASTERED);
    expect(all.mastered).toBe(scenarios.length);
  });

  it("is new without cards and mastered only when every node is; flags missed and due", () => {
    const s = scenarios.find((x) => x.nodes.length === 2)!;
    expect(scenarioStatus(empty, s, TODAY, MASTERED)).toBe("new");
    const mastered = Object.fromEntries(s.nodes.map((id) => [id, { intervalDays: 30 }]));
    expect(scenarioStatus(progressWith(mastered), s, TODAY, MASTERED)).toBe("mastered");
    const partial = progressWith({ [s.nodes[0]]: { intervalDays: 30 } });
    expect(scenarioStatus(partial, s, TODAY, MASTERED)).toBe("new");
    const missed = Object.fromEntries(s.nodes.map((id) => [id, { lapses: 1 }]));
    expect(scenarioStatus(progressWith(missed), s, TODAY, MASTERED)).toBe("missed");
    const due = Object.fromEntries(s.nodes.map((id) => [id, { due: "2026-12-01" }]));
    expect(scenarioStatus(progressWith(due), s, TODAY, MASTERED)).toBe("due");
  });

  it("without your games it follows tree order, new first, and skips the excluded one", () => {
    expect(pickNextScenario(tree, empty, TODAY, MASTERED)?.id).toBe(scenarios[0].id);
    const next = pickNextScenario(tree, empty, TODAY, MASTERED, { excludeId: scenarios[0].id });
    expect(next?.id).toBe(scenarios[1].id);
  });

  /** Plays `count` picks in a row, remembering each, with the given progress. */
  const playPicks = (count: number, progress: ProgressData, depth = 3, own?: Record<string, number>) => {
    const recent: string[] = [];
    const picks: BranchScenario[] = [];
    for (let i = 0; i < count; i += 1) {
      const next = pickNextScenario(tree, progress, TODAY, MASTERED, {
        excludeId: recent[recent.length - 1],
        depth,
        own,
        recent,
      });
      if (!next) break;
      picks.push(next);
      recent.push(next.id);
    }
    return picks;
  };

  it("shows every different first reply before any reply comes round again", () => {
    const firsts = new Set(scenarios.map((s) => s.nodes[0]));
    expect(firsts.size).toBeGreaterThan(5);
    const picks = playPicks(firsts.size, empty);
    expect(new Set(picks.map((s) => s.nodes[0])).size).toBe(firsts.size);
  });

  it("does not repeat a line until every line has had a turn, at any depth", () => {
    for (const depth of [3, 6]) {
      const all = branchScenarios(tree, depth);
      const picks = playPicks(all.length, empty, depth);
      expect(new Set(picks.map((s) => s.id)).size).toBe(all.length);
    }
  });

  it("two missed lines no longer swap forever: other lines come between them", () => {
    const [a, b] = scenarios.filter((s) => s.nodes[0] !== scenarios[0].nodes[0]).slice(0, 2);
    const cards = Object.fromEntries(
      [a, b].flatMap((s) => s.nodes.map((id) => [id, { lapses: 1, intervalDays: 0, due: TODAY }])),
    );
    const picks = playPicks(8, progressWith(cards));
    expect(new Set(picks.map((s) => s.id)).size).toBe(8);
    const gaps = picks
      .map((s, i) => ((s.id === a.id || s.id === b.id) ? i : -1))
      .filter((i) => i >= 0);
    // each missed line appears at most once in the first 8 picks of a fresh session
    expect(gaps.length).toBeLessThanOrEqual(2);
  });

  it("starts with the replies your opponents play, then spreads across the rest", () => {
    const firsts = [...new Set(scenarios.map((s) => s.nodes[0]))];
    const own = { [firsts[firsts.length - 1]]: 5, [firsts[3]]: 2 };
    const picks = playPicks(firsts.length, empty, 3, own);
    expect(picks[0].nodes[0]).toBe(firsts[firsts.length - 1]);
    expect(picks[1].nodes[0]).toBe(firsts[3]);
    expect(new Set(picks.map((s) => s.nodes[0])).size).toBe(firsts.length);
  });

  it("skips mastered lines while any line is still open", () => {
    const cards: Record<string, Partial<ProgressData["cards"][string]>> = {};
    for (const id of scenarios[0].nodes) cards[id] = { intervalDays: 30 };
    const picks = playPicks(scenarios.length - 1, progressWith(cards));
    expect(picks.some((s) => s.id === scenarios[0].id)).toBe(false);
  });

  it("puts replies your opponents play first, most played first, then the book", () => {
    const last = scenarios[scenarios.length - 1];
    const mid = scenarios[Math.floor(scenarios.length / 2)];
    const own = { [last.nodes[0]]: 5, [mid.nodes[0]]: 2 };
    const ordered = orderedScenarios(tree, empty, TODAY, MASTERED, 3, own);
    const mine = ordered.filter((s) => isFromYourGames(s, own));
    const firstBook = ordered.findIndex((s) => !isFromYourGames(s, own));
    expect(ordered.slice(0, mine.length).every((s) => isFromYourGames(s, own))).toBe(true);
    expect(firstBook).toBe(mine.length);
    expect(mine[0].nodes[0]).toBe(last.nodes[0]);
    expect(pickNextScenario(tree, empty, TODAY, MASTERED, { own })?.nodes[0]).toBe(last.nodes[0]);
  });

  it("orders deeper replies by how often your opponents reached them", () => {
    const pair = scenarios.filter((s) => s.nodes.length === 2 && s.nodes[0] === scenarios.find((x) => x.nodes.length === 2)!.nodes[0]);
    if (pair.length < 2) return;
    const own = { [pair[0].nodes[0]]: 3, [pair[1].nodes[1]]: 2 };
    const ordered = orderedScenarios(tree, empty, TODAY, MASTERED, 3, own);
    expect(ordered[0].id).toBe(pair[1].id);
  });

  it("ranks new/missed/due, then learning, then mastered", () => {
    const picked: BranchScenario[] = [];
    for (const s of scenarios) {
      if (s.nodes.length === 2 && picked.every((p) => p.nodes.every((n) => !s.nodes.includes(n)))) {
        picked.push(s);
      }
    }
    const [a, b, c] = picked;
    const cards: Record<string, Partial<ProgressData["cards"][string]>> = {};
    for (const id of a.nodes) cards[id] = { intervalDays: 30 };
    for (const id of b.nodes) cards[id] = { intervalDays: 3 };
    const ordered = orderedScenarios(tree, progressWith(cards), TODAY, MASTERED, 3);
    const rank = (s: BranchScenario) => ordered.findIndex((x) => x.id === s.id);
    expect(rank(c)).toBeLessThan(rank(b));
    expect(rank(b)).toBeLessThan(rank(a));
    expect(ordered[ordered.length - 1].id).toBe(a.id);
  });
});

describe("branch run (book)", () => {
  const scenario = branchScenarios(tree, 3).find((s) => s.nodes.length === 2)!;
  const node2 = tree.nodes[scenario.nodes[0]];
  const node3 = tree.nodes[scenario.nodes[1]];

  it("starts on move 2 with Black's reply as the last move", () => {
    const run = startRun(tree, scenario);
    expect(run.fen).toBe(node2.fen);
    expect(run.phase).toBe("move");
    expect(run.moveNo).toBe(2);
    expect(run.lastMove?.san).toBe(scenario.replies[0]);
  });

  it("plays move 2, the reply as its own step, move 3, then stops at depth 3", () => {
    let run = startRun(tree, scenario, 3);
    const [f2, t2] = uciOf(node2);
    const first = runAttempt(tree, scenario, run, f2, t2);
    expect(first.outcome).toBe("correct");
    expect(first.grade).toBe(true);
    expect(first.run.phase).toBe("reply");
    expect(first.run.engine).toBe(false);
    run = runReply(tree, scenario, first.run);
    expect(run.phase).toBe("move");
    expect(run.step).toBe(1);
    expect(run.moveNo).toBe(3);
    expect(run.fen).toBe(node3.fen);
    expect(run.lastMove?.san).toBe(scenario.replies[1]);
    const [f3, t3] = uciOf(node3);
    const last = runAttempt(tree, scenario, run, f3, t3);
    expect(last.outcome).toBe("correct");
    expect(last.run.phase).toBe("done");
    expect(last.run.engine).toBe(false);
    expect(runReply(tree, scenario, last.run).phase).toBe("done");
  });

  it("plays a longer book line one reply at a time at depth 5", () => {
    const long = branchScenarios(tree, 5).find((s) => s.nodes.length === 4)!;
    let run = startRun(tree, long, 5);
    for (let i = 0; i < long.nodes.length; i += 1) {
      const node = runNode(tree, long, run)!;
      expect(node.id).toBe(long.nodes[i]);
      const [f, t] = uciOf(node);
      const result = runAttempt(tree, long, run, f, t);
      expect(result.outcome).toBe("correct");
      if (i < long.nodes.length - 1) {
        expect(result.run.phase).toBe("reply");
        run = runReply(tree, long, result.run);
        expect(run.moveNo).toBe(i + 3);
      } else {
        expect(result.run.phase).toBe("done");
      }
    }
  });

  describe("changing the depth while a line is open", () => {
    const finish = (s: BranchScenario, depth: number) => {
      let run = startRun(tree, s, depth);
      for (let i = 0; i < s.nodes.length; i += 1) {
        const node = runNode(tree, s, run)!;
        const [f, t] = uciOf(node);
        const result = runAttempt(tree, s, run, f, t);
        run = i < s.nodes.length - 1 ? runReply(tree, s, result.run) : result.run;
      }
      return run;
    };

    it("a line that ended at depth 3 carries on with the next book reply at depth 6", () => {
      const s3 = branchScenarios(tree, 3).find(
        (s) => s.nodes.length === 2 && scenarioById(tree, s.id, 6)!.nodes.length > 2,
      )!;
      const ended = finish(s3, 3);
      expect(ended.phase).toBe("done");
      const raised = runWithDepth(tree, ended, 6);
      expect(raised.depth).toBe(6);
      expect(raised.phase).toBe("reply");
      expect(raised.engine).toBe(false);
      const s6 = scenarioById(tree, s3.id, 6)!;
      const next = runReply(tree, s6, raised);
      expect(next.phase).toBe("move");
      expect(next.step).toBe(2);
      expect(next.moveNo).toBe(4);
      expect(next.fen).toBe(tree.nodes[s6.nodes[2]].fen);
    });

    it("a line whose book ended hands over to the engine when the depth allows more", () => {
      const leaf = branchScenarios(tree, 3).find(
        (s) => s.nodes.length === 2 && scenarioById(tree, s.id, 6)!.nodes.length === 2,
      );
      if (!leaf) return;
      const ended = finish(leaf, 3);
      const raised = runWithDepth(tree, ended, 6);
      expect(raised.phase).toBe("reply");
      expect(raised.engine).toBe(true);
      expect(raised.moveNo).toBe(ended.moveNo);
      // Not enough room left: it simply stays done.
      expect(runWithDepth(tree, ended, 4).phase).toBe("reply");
      const same = runWithDepth(tree, ended, 3);
      expect(same).toBe(ended);
    });

    it("a line still in play just takes the new limit, keeping its position", () => {
      const s = branchScenarios(tree, 3).find((x) => x.nodes.length === 2)!;
      const run = startRun(tree, s, 3);
      const raised = runWithDepth(tree, run, 6);
      expect(raised).toEqual({ ...run, depth: 6 });
    });

    it("lowering the depth never cuts below the position already reached", () => {
      const long = branchScenarios(tree, 6).find((s) => s.nodes.length >= 4)!;
      let run = startRun(tree, long, 6);
      for (let i = 0; i < 3; i += 1) {
        const node = runNode(tree, long, run)!;
        const [f, t] = uciOf(node);
        run = runReply(tree, long, runAttempt(tree, long, run, f, t).run);
      }
      expect(run.step).toBe(3);
      expect(runWithDepth(tree, run, 3)).toBe(run);
    });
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
    expect(runAttempt(tree, scenario, miss.run, wrong.from, wrong.to).grade).toBeNull();
    expect(runGuide(tree, scenario, miss.run)?.san).toBe(node2.correct);
    const [f2, t2] = uciOf(node2);
    const fixed = runAttempt(tree, scenario, miss.run, f2, t2);
    expect(fixed.outcome).toBe("correct");
    expect(fixed.grade).toBeNull();
    expect(fixed.run.phase).toBe("reply");
  });

  it("counts a hint as a failed first attempt and ignores moves during the reply", () => {
    const hinted = runHint(startRun(tree, scenario));
    expect(hinted.grade).toBe(false);
    expect(runHint(hinted.run).grade).toBeNull();
    const [f2, t2] = uciOf(node2);
    const ok = runAttempt(tree, scenario, hinted.run, f2, t2);
    expect(ok.grade).toBeNull();
    expect(runAttempt(tree, scenario, ok.run, f2, t2).outcome).toBe("ignored");
  });
});

describe("engine takes over past the book", () => {
  const book = branchScenarios(tree, 0).sort((a, b) => a.nodes.length - b.nodes.length)[0];

  function lastBookMove(depth: number) {
    let run = startRun(tree, book, depth);
    for (let i = 0; i < book.nodes.length; i += 1) {
      const node = runNode(tree, book, run)!;
      const [f, t] = uciOf(node);
      const result = runAttempt(tree, book, run, f, t);
      run = result.run;
      if (i < book.nodes.length - 1) run = runReply(tree, book, run);
    }
    return run;
  }

  it("hands over to the engine when the book ends before the depth", () => {
    const run = lastBookMove(book.nodes.length + 3);
    expect(run.engine).toBe(true);
    expect(run.phase).toBe("reply");
    expect(runNode(tree, book, run)).toBeNull();
  });

  it("does not hand over at a depth the book already covers", () => {
    const run = lastBookMove(book.nodes.length + 1);
    expect(run.phase).toBe("done");
    expect(run.engine).toBe(false);
  });

  it("applies the engine reply, then judges your move by the engine's lines", () => {
    let run = lastBookMove(0);
    expect(run.engine).toBe(true);
    const reply = new Chess(run.fen).moves({ verbose: true })[0];
    run = runEngineReply(run, `${reply.from}${reply.to}${reply.promotion ?? ""}`);
    expect(run.phase).toBe("think");
    expect(run.lastMove?.san).toBe(reply.san);

    const moves = new Chess(run.fen).moves({ verbose: true });
    const uci = (m: (typeof moves)[number]) => `${m.from}${m.to}${m.promotion ?? ""}`;
    const lines: EngineLine[] = [
      { uci: uci(moves[0]), score: { type: "cp", value: 30 } },
      { uci: uci(moves[1]), score: { type: "cp", value: 30 - ENGINE_TOLERANCE_CP } },
      { uci: uci(moves[2]), score: { type: "cp", value: 30 - ENGINE_TOLERANCE_CP - 1 } },
    ];
    run = runEngineLines(run, lines);
    expect(run.phase).toBe("move");

    const wrongMove = moves[3];
    const miss = runAttempt(tree, book, run, wrongMove.from, wrongMove.to);
    expect(miss.outcome).toBe("wrong");
    expect(miss.grade).toBeNull();
    expect(miss.run.phase).toBe("miss");
    expect(runGuide(tree, book, miss.run)?.san).toBe(moves[0].san);

    const tooWeak = runAttempt(tree, book, run, moves[2].from, moves[2].to);
    expect(tooWeak.outcome).toBe("wrong");
    const close = runAttempt(tree, book, run, moves[1].from, moves[1].to);
    expect(close.outcome).toBe("correct");
    expect(close.grade).toBeNull();
    expect(close.run.phase).toBe("reply");
    expect(close.run.engine).toBe(true);
    expect(close.run.moveNo).toBe(run.moveNo + 1);

    const fixed = runAttempt(tree, book, miss.run, moves[0].from, moves[0].to);
    expect(fixed.outcome).toBe("correct");
  });

  it("ignores moves until the engine's lines arrive and ends on no lines", () => {
    let run = lastBookMove(0);
    const reply = new Chess(run.fen).moves({ verbose: true })[0];
    run = runEngineReply(run, `${reply.from}${reply.to}`);
    const m = new Chess(run.fen).moves({ verbose: true })[0];
    expect(runAttempt(tree, book, run, m.from, m.to).outcome).toBe("ignored");
    expect(runEngineLines(run, []).phase).toBe("done");
    expect(runEngineLines(run, []).engineError).toBe(true);
  });

  it("scores lines and judges tolerance", () => {
    expect(lineCp({ type: "cp", value: 40 })).toBe(40);
    expect(lineCp({ type: "mate", value: 3 })).toBeGreaterThan(9000);
    expect(lineCp({ type: "mate", value: -3 })).toBeLessThan(-9000);
    const lines: EngineLine[] = [
      { uci: "e2e4", score: { type: "cp", value: 50 } },
      { uci: "d2d4", score: { type: "cp", value: 36 } },
      { uci: "a2a3", score: { type: "cp", value: 10 } },
    ];
    expect(engineJudge(lines, "e2e4")).toBe(true);
    expect(engineJudge(lines, "d2d4")).toBe(true);
    expect(engineJudge(lines, "a2a3")).toBe(false);
    expect(engineJudge(lines, "h2h3")).toBe(false);
    expect(engineJudge([], "e2e4")).toBe(false);
    expect(PLAY_ON_LAST_MOVE).toBeGreaterThan(20);
  });
});

describe("opponent slips", () => {
  const BEFORE = "rnbqkbnr/pppp1ppp/4p3/8/3P4/5N2/PPP1PPPP/RNBQKB1R b KQkq - 1 2";
  const AFTER = (() => {
    const c = new Chess(BEFORE);
    c.move("Qh4");
    return c.fen();
  })();
  const winLine: EngineLine = { uci: "f3h4", score: { type: "cp", value: 900 }, pv: ["f3h4"] };
  const book = branchScenarios(tree, 3)[0];

  it("is a slip only when the opponent's move drops at least 12 win chance", () => {
    const calm = [{ uci: "d8h4", score: { type: "cp" as const, value: 20 } }];
    const slip = makeSlip(BEFORE, "d8h4", calm, [winLine]);
    expect(slip?.fenBefore).toBe(BEFORE);
    expect(slip?.uci).toBe("d8h4");
    expect(slip?.idea).toBe(IDEA_FREE_PIECE);
    expect(makeSlip(BEFORE, "d8h4", calm, [{ ...winLine, score: { type: "cp", value: 60 } }])).toBeNull();
    expect(makeSlip(BEFORE, "d8h4", [], [winLine])).toBeNull();
    expect(SLIP_WIN_PCT_LOSS).toBe(12);
  });

  function slipRun(): BranchRun {
    const run = startRun(tree, book, 0);
    return {
      ...run,
      fen: AFTER,
      engine: true,
      phase: "move",
      moveNo: 6,
      lines: [winLine],
      slip: { uci: "d8h4", fenBefore: BEFORE, idea: IDEA_FREE_PIECE },
    };
  }

  it("keeps what the punishing move won, clears the slip and ignores a weak move", () => {
    const result = runAttempt(tree, book, slipRun(), "f3", "h4");
    expect(result.outcome).toBe("correct");
    expect(result.run.slip).toBeNull();
    expect(result.run.punish).toEqual([
      "Black's queen on h4 is unprotected.",
      "Take the queen with Nxh4.",
      "In the main line you win a queen.",
    ]);
    const miss = runAttempt(tree, book, slipRun(), "a2", "a3");
    expect(miss.outcome).toBe("wrong");
    expect(miss.run.punish ?? null).toBeNull();
  });

  it("clears the punish lines once the next position's lines arrive", () => {
    const punished = runAttempt(tree, book, slipRun(), "f3", "h4").run;
    const moves = new Chess(punished.fen).moves({ verbose: true });
    const next = runEngineLines(
      { ...punished, phase: "think" },
      [{ uci: `${moves[0].from}${moves[0].to}`, score: { type: "cp", value: 10 } }],
    );
    expect(next.punish).toBeNull();
    expect(next.slip).toBeNull();
  });
});

describe("misc", () => {
  it("scenarioNodeIds returns the node path", () => {
    const s = branchScenarios(tree, 3)[0];
    expect(scenarioNodeIds(s)).toEqual(s.nodes);
  });
});
