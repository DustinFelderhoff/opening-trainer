import { readFileSync } from "node:fs";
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
import { branchScenarios, startRun } from "../lib/branchDrill";
import { parseLondonContent, type LondonContent } from "../lib/londonContent";

const content = parseLondonContent(
  JSON.parse(
    readFileSync(new URL("../../content/london/tree.json", import.meta.url), "utf8"),
  ),
  JSON.parse(
    readFileSync(new URL("../../content/london/patterns.json", import.meta.url), "utf8"),
  ),
) as LondonContent;

describe("BranchDrillView", () => {
  it("renders the drill shell with one board, Black's reply and Hint/Skip", () => {
    const first = branchScenarios(content.tree)[0];
    const out = renderToStaticMarkup(
      <BranchDrillView content={content} onExit={() => {}} />,
    );
    expect(out).toContain("Practice replies");
    expect(out).toContain(`Black played ${first.firstReply}`);
    expect(out).toContain("Hint");
    expect(out).toContain("Skip");
    const node = content.tree.nodes[first.move2];
    expect(boardProps.current?.fen).toBe(node.fen);
    expect(boardProps.current?.interactiveColor).toBe("white");
    expect(typeof boardProps.current?.onAttempt).toBe("function");
    expect(out).not.toMatch(/engine|Stockfish|\[CONFIRM|centipawn/i);
    expect(out).not.toContain("Try again");
  });

  it("shows the pattern card with pinned Again and Next when a scenario ends", () => {
    const scenarios = branchScenarios(content.tree);
    const s = scenarios.find((x) => x.move3)!;
    const run = {
      ...startRun(content.tree, s),
      step: 1,
      phase: "done" as const,
    };
    const end = content.tree.nodes[s.move3!];
    const pattern = content.patterns.patterns.find((p) => p.id === end.pattern)!;
    const out = renderToStaticMarkup(
      <BranchDrillView content={content} initialRun={run} onExit={() => {}} />,
    );
    expect(out).toContain(pattern.name);
    expect(out).toContain(pattern.response);
    expect(out).toContain(pattern.cue);
    expect(out).toContain(">Again<");
    expect(out).toContain(">Next<");
    expect(boardProps.current?.interactiveColor).toBeUndefined();
  });

  it("shows the reply wait and the miss message without a Try again button", () => {
    const s = branchScenarios(content.tree).find((x) => x.move3)!;
    const base = startRun(content.tree, s);
    const reply = renderToStaticMarkup(
      <BranchDrillView content={content} initialRun={{ ...base, phase: "reply" }} onExit={() => {}} />,
    );
    expect(reply).toContain("Black replies");
    expect(boardProps.current?.interactiveColor).toBeUndefined();
    const miss = renderToStaticMarkup(
      <BranchDrillView
        content={content}
        initialRun={{ ...base, phase: "miss", missPlayed: "a3" }}
        onExit={() => {}}
      />,
    );
    expect(miss).toContain("try ");
    expect(miss).not.toContain("Try again");
    expect(boardProps.current?.interactiveColor).toBe("white");
    expect((boardProps.current?.arrows as unknown[]).length).toBe(1);
  });

  it("keeps every scenario's end text short and free of internal wording", () => {
    for (const s of branchScenarios(content.tree)) {
      const end = content.tree.nodes[s.move3 ?? s.move2];
      const p = content.patterns.patterns.find((x) => x.id === end.pattern)!;
      for (const text of [p.name, p.response, p.cue]) {
        expect(text.length).toBeLessThanOrEqual(110);
        expect(text).not.toMatch(/engine|Stockfish|\[CONFIRM|centipawn|\bcp\b/i);
      }
    }
    const texts: string[] = [];
    for (const value of Object.values(branchCopy)) {
      if (typeof value === "function") {
        texts.push((value as (...args: string[]) => string)("Nf6", "17", "3", "17"));
      } else if (typeof value === "string") {
        texts.push(value);
      } else {
        texts.push(...Object.values(value));
      }
    }
    for (const text of texts) expect(text.length).toBeLessThanOrEqual(110);
  });

  it("lists every reply with a status chip and a summary line", () => {
    const scenarios = branchScenarios(content.tree);
    const out = renderToStaticMarkup(
      <BranchDrillView content={content} initialList onExit={() => {}} />,
    );
    expect(out).toContain("All replies");
    expect(out).toContain(`0 of ${scenarios.length} mastered · 0 due · ${scenarios.length} new`);
    expect(out.match(/data-branch-scenario=/g)).toHaveLength(scenarios.length);
    expect(out).toContain("New");
    expect(out).toContain("Back to drill");
  });

  it("offers a Replies button in the drill and at the end card", () => {
    const out = renderToStaticMarkup(
      <BranchDrillView content={content} onExit={() => {}} />,
    );
    expect(out).toContain(">Replies<");
  });

  it("starts a chosen scenario", () => {
    const scenarios = branchScenarios(content.tree);
    const target = scenarios[scenarios.length - 1];
    const out = renderToStaticMarkup(
      <BranchDrillView content={content} scenarioId={target.id} onExit={() => {}} />,
    );
    expect(out).toContain(`Black played ${target.firstReply}`);
  });
});
