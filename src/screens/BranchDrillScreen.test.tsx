import { readFileSync } from "node:fs";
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

import { BranchDrillView } from "./BranchDrillScreen";
import { branchCopy } from "../copy/branchDrill";
import { mistakeRun } from "../lib/branchMistakes";
import {
  branchScenarios,
  runAttempt,
  runEngineLines,
  runEngineReply,
  runNode,
  runReply,
  startRun,
  type BranchRun,
} from "../lib/branchDrill";
import { parseLondonContent, type LondonContent } from "../lib/londonContent";

const content = parseLondonContent(
  JSON.parse(
    readFileSync(new URL("../../content/london/tree.json", import.meta.url), "utf8"),
  ),
  JSON.parse(
    readFileSync(new URL("../../content/london/patterns.json", import.meta.url), "utf8"),
  ),
) as LondonContent;
const { tree } = content;
const scenarios = branchScenarios(tree, 3);
const BANNED = /engine|Stockfish|\[CONFIRM|centipawn|\bcp\b/i;

function view(props: Partial<Parameters<typeof BranchDrillView>[0]> = {}) {
  return renderToStaticMarkup(
    <BranchDrillView
      content={content}
      initialDepth={3}
      initialOwn={{}}
      onExit={() => {}}
      {...props}
    />,
  );
}

/** A run that finished the book and is waiting for the learner past it. */
function engineRun(): { run: BranchRun; best: string } {
  const book = branchScenarios(tree, 0).sort((a, b) => a.nodes.length - b.nodes.length)[0];
  let run = startRun(tree, book, 0);
  for (let i = 0; i < book.nodes.length; i += 1) {
    const node = runNode(tree, book, run)!;
    run = runAttempt(tree, book, run, node.correctUci.slice(0, 2), node.correctUci.slice(2, 4)).run;
    if (i < book.nodes.length - 1) run = runReply(tree, book, run);
  }
  const reply = new Chess(run.fen).moves({ verbose: true })[0];
  run = runEngineReply(run, `${reply.from}${reply.to}`);
  const white = new Chess(run.fen).moves({ verbose: true });
  const best = white[0];
  run = runEngineLines(run, [
    { uci: `${best.from}${best.to}`, score: { type: "cp", value: 20 } },
    { uci: `${white[1].from}${white[1].to}`, score: { type: "cp", value: 10 } },
  ]);
  return { run: { ...run, scenarioId: book.id }, best: best.san };
}

describe("BranchDrillView", () => {
  it("renders the drill shell with Black's reply, Hint, Skip, Replies and the depth stepper", () => {
    const first = scenarios[0];
    const out = view();
    expect(out).toContain("Practice replies");
    expect(out).toContain(`Black played ${first.replies[0]}`);
    expect(out).toContain("Hint");
    expect(out).toContain("Skip");
    expect(out).toContain(">Replies<");
    expect(out).toContain("Up to move 3");
    expect(out).toContain('aria-label="Fewer moves"');
    expect(out).toContain('aria-label="More moves"');
    expect(boardProps.current?.fen).toBe(tree.nodes[first.nodes[0]].fen);
    expect(boardProps.current?.interactiveColor).toBe("white");
    expect(typeof boardProps.current?.onAttempt).toBe("function");
    expect(out).not.toMatch(BANNED);
    expect(out).not.toContain("Try again");
  });

  it("shows the chosen depth, with Play on at the end", () => {
    expect(view({ initialDepth: 6 })).toContain("Up to move 6");
    const out = view({ initialDepth: 0 });
    expect(out).toContain("Play on");
    expect(out).toMatch(/aria-label="More moves"[^>]*disabled/);
    expect(view({ initialDepth: 3 })).toMatch(/aria-label="Fewer moves"[^>]*disabled/);
  });

  it("starts with the replies your opponents play when your games are known", () => {
    const last = scenarios[scenarios.length - 1];
    const out = view({ initialOwn: { [last.nodes[0]]: 4 } });
    expect(out).toContain(`Black played ${last.replies[0]}`);
    expect(boardProps.current?.fen).toBe(tree.nodes[last.nodes[0]].fen);
  });

  it("starts a chosen scenario", () => {
    const target = scenarios[scenarios.length - 1];
    expect(view({ scenarioId: target.id })).toContain(`Black played ${target.replies[0]}`);
  });

  it("shows the pattern card with pinned Again, Next and Replies when a scenario ends", () => {
    const s = scenarios.find((x) => x.nodes.length === 2)!;
    const run = { ...startRun(tree, s, 3), step: 1, phase: "done" as const };
    const end = tree.nodes[s.nodes[1]];
    const pattern = content.patterns.patterns.find((p) => p.id === end.pattern)!;
    const out = view({ initialRun: run });
    expect(out).toContain(pattern.name);
    expect(out).toContain(pattern.response);
    expect(out).toContain(pattern.cue);
    expect(out).toContain(">Again<");
    expect(out).toContain(">Next<");
    expect(out).toContain(">Replies<");
    expect(boardProps.current?.interactiveColor).toBeUndefined();
  });

  it("shows the reply wait and the book miss message without a Try again button", () => {
    const base = startRun(tree, scenarios.find((x) => x.nodes.length === 2)!);
    expect(view({ initialRun: { ...base, phase: "reply" } })).toContain("Black replies");
    expect(boardProps.current?.interactiveColor).toBeUndefined();
    const miss = view({ initialRun: { ...base, phase: "miss", missPlayed: "a3" } });
    expect(miss).toContain("try ");
    expect(miss).not.toContain("Try again");
    expect(boardProps.current?.interactiveColor).toBe("white");
    expect((boardProps.current?.arrows as unknown[]).length).toBe(1);
  });

  it("plays on past the book: engine moves are marked off book and use plain wording", () => {
    const { run, best } = engineRun();
    const ready = view({ initialRun: run, initialDepth: 0 });
    expect(ready).toContain("Off book");
    expect(ready).toContain(branchCopy.offBookMove);
    expect(boardProps.current?.interactiveColor).toBe("white");
    expect(ready).not.toMatch(BANNED);

    const miss = view({ initialRun: { ...run, phase: "miss", missPlayed: "a3" }, initialDepth: 0 });
    expect(miss).toContain(`Not this move — try ${best}.`);
    expect(miss).not.toMatch(BANNED);
    expect((boardProps.current?.arrows as unknown[]).length).toBe(1);

    const wait = view({ initialRun: { ...run, phase: "think", lines: null }, initialDepth: 0 });
    expect(wait).toContain(branchCopy.thinking);
    expect(boardProps.current?.interactiveColor).toBeUndefined();
  });

  it("calls out an opponent slip with a hint that names no move, then shows what you won", () => {
    const { run } = engineRun();
    const slipped = view({
      initialRun: {
        ...run,
        slip: { uci: "e7e5", fenBefore: run.fen, idea: "Look for a free piece." },
      },
      initialDepth: 0,
    });
    expect(slipped).toContain(branchCopy.slipHeading);
    expect(slipped).toContain("Look for a free piece.");
    expect(slipped).not.toMatch(BANNED);
    expect(boardProps.current?.interactiveColor).toBe("white");

    const lines = ["Black's queen on h4 is unprotected.", "Take the queen with Nxh4."];
    const after = view({
      initialRun: { ...run, phase: "reply", punish: lines, lines: null, slip: null },
      initialDepth: 0,
    });
    expect(after).toContain(branchCopy.punishHeading);
    expect(after).toContain(lines.join(" ").replace("'", "&#x27;"));
    expect(boardProps.current?.interactiveColor).toBeUndefined();

    const done = view({
      initialRun: { ...run, phase: "done", punish: lines, lines: null, slip: null },
      initialDepth: 0,
    });
    expect(done).toContain(branchCopy.punishHeading);
    expect(done).toContain(">Again<");
  });

  it("tells you plainly when the opponent cannot continue", () => {
    const { run } = engineRun();
    const out = view({ initialRun: { ...run, phase: "done", engineError: true }, initialDepth: 0 });
    expect(out).toContain(branchCopy.engineFailed);
    expect(out).toContain(">Again<");
  });

  it("keeps every scenario's end text short and free of internal wording", () => {
    for (const s of branchScenarios(tree, 0)) {
      const end = tree.nodes[s.nodes[s.nodes.length - 1]];
      const p = content.patterns.patterns.find((x) => x.id === end.pattern)!;
      for (const text of [p.name, p.response, p.cue]) {
        expect(text.length).toBeLessThanOrEqual(110);
        expect(text).not.toMatch(BANNED);
      }
    }
    const texts: string[] = [];
    texts.push(branchCopy.scenarioName(["d5", "Nf6", "e6", "c5", "Nc6", "Be7", "O-O"]));
    for (const [key, value] of Object.entries(branchCopy)) {
      if (key === "scenarioName") continue;
      if (typeof value === "function") {
        texts.push((value as (...args: unknown[]) => string)("Nf6", 17, 3, 17));
      } else if (typeof value === "string") {
        texts.push(value);
      } else {
        texts.push(...Object.values(value));
      }
    }
    for (const text of texts) {
      expect(text.length).toBeLessThanOrEqual(110);
      expect(text).not.toMatch(BANNED);
    }
  });
});

describe("BranchDrillView reply list", () => {
  it("lists every reply with a status chip and a summary line", () => {
    const out = view({ initialList: true });
    expect(out).toContain("All replies");
    expect(out).toContain(`0 of ${scenarios.length} mastered · 0 due · ${scenarios.length} new`);
    expect(out.match(/data-branch-scenario=/g)).toHaveLength(scenarios.length);
    expect(out).toContain("New");
    expect(out).toContain("Back to drill");
    expect(out).not.toContain(branchCopy.sectionMine);
  });

  it("lists mistakes played against you and starts one on the position after the mistake", () => {
    const after = (() => {
      const c = new Chess("rnbqkbnr/pppp1ppp/4p3/8/3P4/5N2/PPP1PPPP/RNBQKB1R b KQkq - 1 2");
      c.move("Qh4");
      return c.fen();
    })();
    const mistake = {
      id: "mistake:cr-1",
      kind: "game" as const,
      fen: after,
      solutionUci: ["f3h4"],
      opponentSan: "Qh4",
      opponentUci: "d8h4",
      moveNumber: 3,
      idea: "Look for a free piece.",
    };
    const list = view({ initialList: true, initialMistakes: [mistake] });
    expect(list).toContain(branchCopy.sectionMistakes);
    expect(list).toContain("Move 3: Black played Qh4");
    expect(list).toContain(branchCopy.mistakeChip);
    expect(list.indexOf(branchCopy.opponentGroup)).toBeLessThan(
      list.indexOf(branchCopy.sectionMistakes),
    );
    expect(list.indexOf(branchCopy.sectionMistakes)).toBeLessThan(
      list.indexOf("data-branch-scenario="),
    );
    expect(view({ initialList: true })).not.toContain(branchCopy.sectionMistakes);

    const common = { ...mistake, id: "mistake:book:x:d8h4", kind: "book" as const };
    const both = view({ initialList: true, initialMistakes: [mistake, common] });
    expect(both).toContain(branchCopy.sectionMistakes);
    expect(both).toContain(branchCopy.sectionCommon);
    expect(both.indexOf(branchCopy.sectionMistakes)).toBeLessThan(
      both.indexOf(branchCopy.sectionCommon),
    );
    const onlyCommon = view({ initialList: true, initialMistakes: [common] });
    expect(onlyCommon).toContain(branchCopy.sectionCommon);
    expect(onlyCommon).not.toContain(branchCopy.sectionMistakes);

    const run = mistakeRun(mistake, 3);
    const out = view({ initialRun: run, initialMistakes: [mistake] });
    expect(out).toContain(branchCopy.slipHeading);
    expect(out).toContain("Look for a free piece.");
    expect(out).toContain(branchCopy.mistakeCount);
    expect(boardProps.current?.fen).toBe(after);
    expect(boardProps.current?.interactiveColor).toBe("white");
    expect(out).not.toMatch(BANNED);
  });

  it("lets you choose how strong the opponent is after the book", () => {
    const out = view({ initialList: true });
    expect(out).toContain(branchCopy.opponentGroup);
    expect(out).toContain(branchCopy.opponentClub);
    expect(out).toContain(branchCopy.opponentWeaker);
    expect(out).toMatch(/aria-checked="true"[^>]*>(?:(?!<\/button>).)*Club/s);
    const weaker = view({ initialList: true, initialOpponent: "weaker" });
    expect(weaker).toMatch(/aria-checked="true"[^>]*>(?:(?!<\/button>).)*Weaker/s);
  });

  it("splits replies played against you from book replies, with game counts", () => {
    const mine = scenarios[scenarios.length - 1];
    const out = view({ initialList: true, initialOwn: { [mine.nodes[0]]: 3 } });
    expect(out).toContain(branchCopy.sectionMine);
    expect(out).toContain(branchCopy.sectionBook);
    expect(out).toContain("3 games");
    const at = out.indexOf(`data-branch-scenario="${mine.id.replaceAll(">", "&gt;")}"`);
    expect(at).toBeGreaterThan(-1);
    expect(out.indexOf(branchCopy.sectionMine)).toBeLessThan(at);
    expect(at).toBeLessThan(out.indexOf(branchCopy.sectionBook));
  });

  it("lists longer lines at a deeper depth, each with its own name", () => {
    const deep = branchScenarios(tree, 6);
    const out = view({ initialList: true, initialDepth: 6 });
    expect(out.match(/data-branch-scenario=/g)).toHaveLength(deep.length);
    const names = deep.map((s) => branchCopy.scenarioName(s.replies));
    expect(new Set(names).size).toBe(deep.length);
  });
});
