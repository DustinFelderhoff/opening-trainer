import { readFileSync, existsSync } from "node:fs";
import { Chess } from "chess.js";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const boardProps: { current: Record<string, unknown> | null } = { current: null };

vi.mock("../components/ChessBoard", () => ({
  ChessBoard: (props: Record<string, unknown>) => {
    boardProps.current = props;
    return null;
  },
}));

import { LondonOpeningsEntry } from "../components/LondonOpeningsEntry";
import { sideCopy } from "../copy/branchDrill";
import { bookMistakes } from "../lib/branchMistakes";
import {
  branchScenarios,
  pickNextScenario,
  runAttempt,
  runReply,
  startRun,
} from "../lib/branchDrill";
import { parseLondonContent } from "../lib/londonContent";
import {
  OPENING_SPECS,
  cardIdFor,
  colorName,
  opponentPlayed,
  opponentSide,
  type OpeningSpec,
} from "../lib/openingSpec";
import { emptyProgress } from "../lib/progress";
import { BranchDrillView } from "./BranchDrillScreen";
import {
  LondonTrainerView,
  applyTrainerMiss,
  initialTrainerState,
  londonGradeTarget,
} from "./LondonTrainerScreen";

/**
 * One suite for every opening: the same screens must behave the same whichever opening
 * (and side) is loaded. Add an opening to OPENING_SPECS and it is checked here.
 */
const BANNED = /engine|Stockfish|\[CONFIRM|centipawn|\bcp\b/i;
const TODAY = "2026-12-29";

function readJson(spec: OpeningSpec, name: string): any | null {
  const url = new URL(`../../content/${spec.contentFolder}/${name}.json`, import.meta.url);
  return existsSync(url) ? JSON.parse(readFileSync(url, "utf8")) : null;
}

const loaded = OPENING_SPECS.map((spec) => ({
  spec,
  content: parseLondonContent(readJson(spec, "tree"), readJson(spec, "patterns")),
  mistakes: readJson(spec, "mistakes"),
}));

describe("every registered opening has content", () => {
  it.each(loaded.map((entry) => [entry.spec.id, entry] as const))("%s", (_id, entry) => {
    expect(entry.content, `${entry.spec.id} tree and patterns decode`).not.toBeNull();
  });
});

describe.each(loaded.filter((entry) => entry.content).map((entry) => [entry.spec.id, entry] as const))(
  "opening parity: %s",
  (_id, { spec, content, mistakes }) => {
    const { tree } = content!;
    const me = colorName(spec.side);
    const them = colorName(opponentSide(spec.side));
    const root = tree.nodes[tree.root];

    const trainer = (state = initialTrainerState(tree, undefined, undefined, spec)) => {
      boardProps.current = null;
      const out = renderToStaticMarkup(
        <LondonTrainerView content={content!} spec={spec} initialState={state} onExit={() => {}} />,
      );
      return out;
    };
    const drill = (props: Partial<Parameters<typeof BranchDrillView>[0]> = {}) => {
      boardProps.current = null;
      return renderToStaticMarkup(
        <BranchDrillView
          content={content!}
          spec={spec}
          initialDepth={3}
          initialOwn={{}}
          onExit={() => {}}
          {...props}
        />,
      );
    };

    it("trainer: board is on the learner's side, the learner moves, the heading names the opponent's move", () => {
      const out = trainer();
      expect(boardProps.current?.orientation).toBe(spec.side);
      expect(boardProps.current?.interactiveColor).toBe(spec.side);
      expect(new Chess(root.fen).turn()).toBe(spec.side === "white" ? "w" : "b");
      const heading = root.lastBlackMove ? opponentPlayed(spec, root.lastBlackMove) : `${me} to move`;
      expect(out).toContain(heading);
      expect(String(boardProps.current?.ariaDescription)).toContain(`You play ${me}`);
      expect(out).not.toMatch(BANNED);
    });

    it("trainer: the Explain switch sits inline in the meter row", () => {
      const out = trainer();
      expect(out).toContain('data-toggle="inline"');
      expect(out).toContain("Explain");
      expect(out).toContain(`${spec.title.replace(/'/g, "&#x27;")} progress`);
    });

    it("trainer: a miss keeps the board live and offers no Try again", () => {
      const out = trainer(applyTrainerMiss(initialTrainerState(tree, undefined, undefined, spec), "a3"));
      expect(out).toContain("Miss —");
      expect(out).not.toContain("Try again");
      expect(boardProps.current?.interactiveColor).toBe(spec.side);
    });

    it("trainer: grades go to this opening's cards", () => {
      expect(londonGradeTarget("root", true, false, spec).lineId).toBe(cardIdFor(spec, "root"));
      expect(londonGradeTarget("root", true, false, spec).lineId.startsWith(`${spec.cardPrefix}:`)).toBe(true);
    });

    it("drill: first reply is shown from the opponent's side, board and controls match", () => {
      const scenarios = branchScenarios(tree, 3);
      // An opening with fixed first moves (the Italian) has one line to this depth.
      expect(scenarios.length).toBeGreaterThanOrEqual(1);
      const first = scenarios[0];
      const out = drill();
      expect(out).toContain("Practice replies");
      expect(out).toContain(`${them} played ${first.replies[0]}`);
      expect(out).toContain("Hint");
      expect(out).toContain("Skip");
      expect(out).toContain(">Replies<");
      expect(out).toContain("Up to move 3");
      expect(out).toContain('aria-label="Fewer moves"');
      expect(out).toContain('aria-label="More moves"');
      expect(boardProps.current?.orientation).toBe(spec.side);
      expect(boardProps.current?.interactiveColor).toBe(spec.side);
      expect(out).not.toMatch(BANNED);
      expect(out).not.toContain("Try again");
    });

    it("drill: Play on is offered and the stepper stops at both ends", () => {
      const out = drill({ initialDepth: 0 });
      expect(out).toContain("Play on");
      expect(out).toMatch(/aria-label="More moves"[^>]*disabled/);
      expect(drill({ initialDepth: 3 })).toMatch(/aria-label="Fewer moves"[^>]*disabled/);
    });

    it("drill: a book move advances, a wrong move is a miss on a live board", () => {
      const scenario = branchScenarios(tree, 4).find((s) => s.nodes.length >= 2)!;
      const run = startRun(tree, scenario, 4);
      const node = tree.nodes[scenario.nodes[0]];
      const wrong = new Chess(node.fen)
        .moves({ verbose: true })
        .find((m) => m.san !== node.correct && !node.lineAlternatives?.includes(m.san))!;
      const miss = runAttempt(tree, scenario, run, wrong.from, wrong.to);
      expect(miss.outcome).toBe("wrong");
      const out = drill({ initialRun: miss.run, initialDepth: 4 });
      expect(out).not.toContain("Try again");
      expect(boardProps.current?.interactiveColor).toBe(spec.side);
      const move = new Chess(node.fen).move(node.correct);
      const hit = runAttempt(tree, scenario, run, move.from, move.to);
      expect(hit.outcome).toBe("correct");
      const next = runReply(tree, scenario, hit.run);
      expect(next.phase).toBe("move");
      expect(new Chess(next.fen).turn()).toBe(spec.side === "white" ? "w" : "b");
    });

    it("drill: Next spreads across different replies before repeating one", () => {
      const scenarios = branchScenarios(tree, 3);
      const firsts = new Set(scenarios.map((s) => s.nodes[0]));
      const progress = emptyProgress();
      const recent: string[] = [];
      const seen = new Set<string>();
      for (let i = 0; i < firsts.size; i += 1) {
        const pick = pickNextScenario(tree, progress, TODAY, 21, {
          spec,
          depth: 3,
          recent,
          excludeId: recent[recent.length - 1],
        })!;
        recent.push(pick.id);
        seen.add(pick.nodes[0]);
      }
      expect(seen.size).toBe(firsts.size);
    });

    it("drill: the reply list names each reply from the opponent's side", () => {
      const scenarios = branchScenarios(tree, 3);
      const out = drill({ initialList: true });
      expect(out.match(/data-branch-scenario=/g)).toHaveLength(scenarios.length);
      expect(out).toContain(sideCopy(spec).scenarioName(scenarios[0].replies).replace(/'/g, "&#x27;"));
      expect(out).toContain("Back to drill");
    });

    it("mistakes: common mistakes (if any) replay and list under Common mistakes", () => {
      if (!mistakes) return;
      const list = bookMistakes(tree, mistakes, spec.side);
      // An opening whose lines give the opponent no tempting mistake has an empty list.
      if (list.length === 0) return;
      for (const item of list) {
        expect(new Chess(item.fen).turn()).toBe(spec.side === "white" ? "w" : "b");
        expect(item.moveNumber).toBeGreaterThan(0);
      }
      const out = drill({ initialList: true, initialMistakes: list });
      expect(out).toContain("Common mistakes");
      expect(out).toContain(sideCopy(spec).mistakeName(list[0].moveNumber, list[0].opponentSan).replace(/'/g, "&#x27;"));
    });

    it("entry card: same layout, one row per family, Practice replies on top", () => {
      boardProps.current = null;
      const out = renderToStaticMarkup(
        <LondonOpeningsEntry spec={spec} query="" initialContent={content!} onOpenNode={() => {}} />,
      );
      expect(out).toContain(`${me} repertoire`);
      expect(out).toContain("Practice replies");
      expect(out.match(/data-london-family=/g)).toHaveLength(tree.families.length);
      expect(out).toContain("mastered");
      expect(out).not.toMatch(BANNED);
    });
  },
);
