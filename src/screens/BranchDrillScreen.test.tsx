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
import { branchScenarios } from "../lib/branchDrill";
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

  it("starts a chosen scenario", () => {
    const scenarios = branchScenarios(content.tree);
    const target = scenarios[scenarios.length - 1];
    const out = renderToStaticMarkup(
      <BranchDrillView content={content} scenarioId={target.id} onExit={() => {}} />,
    );
    expect(out).toContain(`Black played ${target.firstReply}`);
  });
});
