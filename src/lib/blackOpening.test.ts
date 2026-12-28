import { readFileSync } from "node:fs";
import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import {
  branchScenarios,
  engineJudge,
  makeSlip,
  pickNextScenario,
  runAttempt,
  runReply,
  scenarioById,
  scenarioStatus,
  startRun,
  type EngineLine,
} from "./branchDrill";
import { mistakeRun, type MistakeScenario } from "./branchMistakes";
import { gamesFromPack, ownNodeCounts } from "./branchOwn";
import { parseLondonContent } from "./londonContent";
import { CARO_KANN_SPEC, cardIdFor, specForCard } from "./openingSpec";
import { emptyProgress } from "./progress";
import { newCard } from "./srs";
import type { CoachPack } from "./coachPack";

const read = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../content/openings/caro-kann/${name}.json`, import.meta.url), "utf8"));
const content = parseLondonContent(read("tree"), read("patterns"))!;
const { tree } = content;
const TODAY = "2026-12-29";

const cp = (value: number): EngineLine["score"] => ({ type: "cp", value });

describe("a Black opening in the shared drill (Caro-Kann)", () => {
  it("loads, with Black to move at every node", () => {
    expect(content).toBeTruthy();
    expect(tree.nodes[tree.root].correct).toBe("c6");
    for (const node of Object.values(tree.nodes)) expect(node.fen.split(" ")[1]).toBe("b");
  });

  it("scenarios start with White's reply and the first run has Black to move", () => {
    const scenarios = branchScenarios(tree, 3);
    expect(scenarios.length).toBeGreaterThan(5);
    const run = startRun(tree, scenarios[0], 3);
    expect(run.fen.split(" ")[1]).toBe("b");
    expect(run.moveNo).toBe(2);
    expect(run.lastMove?.san).toBe(scenarios[0].replies[0]);
  });

  it("plays a whole book line: correct moves advance, a wrong one is a miss", () => {
    const scenario = branchScenarios(tree, 4).find((s) => s.nodes.length >= 2)!;
    let run = startRun(tree, scenario, 4);
    const node = tree.nodes[scenario.nodes[0]];
    const wrong = new Chess(node.fen)
      .moves({ verbose: true })
      .find((move) => move.san !== node.correct && !node.lineAlternatives?.includes(move.san))!;
    const miss = runAttempt(tree, scenario, run, wrong.from, wrong.to);
    expect(miss.outcome).toBe("wrong");
    expect(miss.run.phase).toBe("miss");
    const board = new Chess(node.fen);
    const move = board.move(node.correct);
    const hit = runAttempt(tree, scenario, run, move.from, move.to);
    expect(hit.outcome).toBe("correct");
    run = hit.run;
    expect(run.phase).toBe("reply");
    const next = runReply(tree, scenario, run);
    expect(next.phase).toBe("move");
    expect(next.fen.split(" ")[1]).toBe("b");
  });

  it("grades a Black learner's engine moves from Black's side (White scores)", () => {
    // White's point of view: -20 is better for Black than +10.
    const lines: EngineLine[] = [
      { uci: "d7d5", score: cp(-20) },
      { uci: "e7e6", score: cp(-12) },
      { uci: "a7a5", score: cp(60) },
    ];
    expect(engineJudge(lines, "d7d5", 15, "black")).toBe(true);
    expect(engineJudge(lines, "e7e6", 15, "black")).toBe(true); // 8 cp worse
    expect(engineJudge(lines, "a7a5", 15, "black")).toBe(false); // 80 cp worse
    // The same lines for a White learner read the other way round.
    expect(engineJudge(lines, "a7a5", 15, "white")).toBe(true);
  });

  it("a White opponent's slip is a score drop for White", () => {
    const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    const before: EngineLine[] = [{ uci: "e2e4", score: cp(30) }];
    const bad: EngineLine[] = [{ uci: "d7d5", score: cp(-250), pv: ["d7d5"] }];
    // White to move, after its move the White score fell by 280: a slip for a Black learner.
    expect(makeSlip(fen, "g2g4", before, bad, "black")).not.toBeNull();
    // For a White learner the opponent is Black: the same fall is good for Black, no slip.
    expect(makeSlip(fen, "g2g4", before, bad, "white")).toBeNull();
  });

  it("past the book the engine plays White, and a bad White move is kept as a slip", async () => {
    const { engineAdvance } = await import("./branchEngine");
    const whiteToMove = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    const calls: string[] = [];
    const api = {
      playMove: async (fen: string) => {
        calls.push(`play ${fen.split(" ")[1]}`);
        return "g2g4";
      },
      analyseLines: async (fen: string) => {
        calls.push(`analyse ${fen.split(" ")[1]}`);
        return fen.split(" ")[1] === "w"
          ? { lines: [{ uci: "e2e4", score: cp(30) }] as EngineLine[] }
          : { lines: [{ uci: "d7d5", score: cp(-250), pv: ["d7d5"] }] as EngineLine[] };
      },
      dispose: () => undefined,
    };
    const scenario = branchScenarios(tree, 3)[0];
    const run = {
      ...startRun(tree, scenario, 0),
      fen: whiteToMove,
      phase: "reply" as const,
      engine: true,
    };
    const next = await engineAdvance(run, api);
    expect(calls).toEqual(["analyse w", "play w", "analyse b"]);
    expect(next.phase).toBe("move");
    expect(next.fen.split(" ")[1]).toBe("b");
    expect(next.slip).toBeTruthy();
  });

  it("a Black node's book mistake restarts move numbering on the same move", () => {
    const mistake: MistakeScenario = {
      id: "mistake:book:x:g2g4",
      kind: "book",
      fen: "rnbqkbnr/pppppppp/8/8/6P1/8/PPPPPP1P/RNBQKBNR b KQkq - 0 1",
      solutionUci: ["d7d5"],
      opponentSan: "g4",
      opponentUci: "g2g4",
      moveNumber: 2,
      idea: "Take the centre.",
    };
    expect(mistakeRun(mistake, 3).moveNo).toBe(2);
    const white = { ...mistake, fen: mistake.fen.replace(" b ", " w ") };
    expect(mistakeRun(white, 3).moveNo).toBe(3);
  });

  it("scenario status and picks use the Caro-Kann card ids, not London's", () => {
    const scenarios = branchScenarios(tree, 3);
    const first = scenarios[0];
    const progress = emptyProgress();
    const id = cardIdFor(CARO_KANN_SPEC, first.nodes[0]);
    expect(id.startsWith("caro-kann:")).toBe(true);
    expect(specForCard(id)).toBe(CARO_KANN_SPEC);
    expect(scenarioStatus(progress, first, TODAY, 21, CARO_KANN_SPEC)).toBe("new");
    for (const nodeId of first.nodes) {
      const cardId = cardIdFor(CARO_KANN_SPEC, nodeId);
      progress.cards[cardId] = { ...newCard(cardId, TODAY), intervalDays: 30, due: "2027-02-01" };
    }
    expect(scenarioStatus(progress, first, TODAY, 21, CARO_KANN_SPEC)).toBe("mastered");
    // The same cards under London's prefix do not count for Caro-Kann.
    expect(scenarioStatus(progress, first, TODAY, 21)).toBe("new");
    const pick = pickNextScenario(tree, progress, TODAY, 21, { spec: CARO_KANN_SPEC, depth: 3 });
    expect(pick).toBeTruthy();
    expect(scenarioById(tree, pick!.id, 3)).toBeTruthy();
  });

  it("counts your Black games by position, taking only the games you played as Black", () => {
    const root = tree.nodes[tree.root];
    const reply = root.replies[0];
    const child = tree.nodes[reply.child];
    const san = (path: string[]) => path.map((move) => ({ san: move }));
    const pack = {
      games: [
        { userColor: "black", review: { moves: san([...child.path]) } },
        { userColor: "white", review: { moves: san(["d4", "d5"]) } },
      ],
    } as unknown as CoachPack;
    const games = gamesFromPack(pack, "black");
    expect(games).toHaveLength(1);
    const counts = ownNodeCounts(tree, games, "black");
    expect(counts[child.id]).toBe(1);
  });
});
