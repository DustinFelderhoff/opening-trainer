import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("./BoardThreat", () => ({
  ThreatBoard: () => null,
  ThreatCaption: () => null,
}));
vi.mock("./PuzzleIdea", () => ({
  PuzzleIdeaLine: () => null,
}));

import {
  EXPLAIN_FEATURE_DEFAULTS,
  loadBoardThreat,
  loadPuzzleIdea,
  subscribeOpeningThreat,
  useExplainPref,
  type ExplainPrefKey,
} from "./explainFeatures";

function Probe({ prefKey }: { prefKey: ExplainPrefKey }) {
  const value = useExplainPref(prefKey);
  return <span>{String(value)}</span>;
}

describe("explainFeatures", () => {
  it("defaults opening lessons ON and puzzles/Crush OFF before storage loads", () => {
    expect(EXPLAIN_FEATURE_DEFAULTS).toEqual({
      explainOpeningLessons: true,
      explainPuzzlesCrush: false,
      showEvalBar: false,
    });
    expect(
      renderToStaticMarkup(<Probe prefKey="explainOpeningLessons" />),
    ).toContain("true");
    expect(
      renderToStaticMarkup(<Probe prefKey="explainPuzzlesCrush" />),
    ).toContain("false");
  });

  it("supplies safe lazy loaders for both feature components", async () => {
    const threat = await loadBoardThreat();
    const idea = await loadPuzzleIdea();
    expect(typeof threat?.ThreatBoard).toBe("function");
    expect(typeof threat?.ThreatCaption).toBe("function");
    expect(typeof idea?.PuzzleIdeaLine).toBe("function");
  });

  it("subscription bridge emits the default enabled state and lazy module, then stops", async () => {
    const states: Array<{
      module: { ThreatBoard?: unknown } | null;
      enabled: boolean;
    }> = [];
    const unsubscribe = subscribeOpeningThreat((state) => states.push(state));
    expect(states[0]?.enabled).toBe(true);
    await vi.waitFor(() =>
      expect(typeof states.at(-1)?.module?.ThreatBoard).toBe("function"),
    );
    const seen = states.length;
    unsubscribe();
    await Promise.resolve();
    expect(states.length).toBe(seen);
  });
});
