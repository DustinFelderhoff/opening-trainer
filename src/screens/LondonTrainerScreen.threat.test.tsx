import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseLondonContent } from "../lib/londonContent";
import { applyTrainerMiss } from "./LondonTrainerScreen";

const h = vi.hoisted(() => ({
  pref: true,
  withModule: true,
  boardProps: { current: null as Record<string, unknown> | null },
  threatBoard: { current: null as Record<string, unknown> | null },
  threatCaption: { current: null as Record<string, unknown> | null },
}));

vi.mock("../components/explainFeatures", async () => {
  const { createElement } = await import("react");
  const module = {
    attachThreatOverlayFor: (
      _board: unknown,
      getThreat: () => unknown,
    ) => {
      h.threatBoard.current = { getThreat };
      return { redraw() {}, destroy() {} };
    },
    ThreatCaption: (props: Record<string, unknown>) => {
      h.threatCaption.current = props;
      return createElement("div", { "data-threat-caption": "" });
    },
  };
  return {
    useExplainPref: () => h.pref,
    useLazyFeature: () => (h.withModule ? module : null),
    loadBoardThreat: async () => module,
    subscribeOpeningThreat: () => () => {},
  };
});

vi.mock("../components/ChessBoard", () => ({
  ChessBoard: (props: Record<string, unknown>) => {
    h.boardProps.current = props;
    return null;
  },
}));

import {
  LondonTrainerView,
  initialTrainerState,
  type TrainerState,
} from "./LondonTrainerScreen";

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
)!;
const tree = content.tree;
const noop = () => {};

function renderView(state: TrainerState) {
  h.boardProps.current = null;
  h.threatBoard.current = null;
  h.threatCaption.current = null;
  return renderToStaticMarkup(
    <LondonTrainerView
      content={content}
      initialState={state}
      onExit={noop}
    />,
  );
}

function threatOf() {
  const extension = h.boardProps.current?.overlayExtension as
    | ((board: unknown) => void)
    | undefined;
  expect(extension).toBeTypeOf("function");
  extension!({});
  const getThreat = h.threatBoard.current?.getThreat as
    | (() => unknown)
    | undefined;
  expect(getThreat).toBeTypeOf("function");
  return getThreat!() as {
    fen: string;
    lastMove: { from: string; to: string; san?: string } | null;
    enabled: boolean;
    visible: boolean;
  };
}

beforeEach(() => {
  h.pref = true;
  h.withModule = true;
});

describe("London trainer threat overlay wiring", () => {
  it("shows the overlay and caption in the coach bubble during walkthrough", () => {
    const node = tree.nodes["d5~Bf4"];
    const out = renderView(initialTrainerState(tree, "d5~Bf4"));
    const threat = threatOf();
    expect(threat.enabled).toBe(true);
    expect(threat.visible).toBe(true);
    expect(threat.fen).toBe(node.fen);
    expect(threat.lastMove).toEqual({ from: "d7", to: "d5", san: "d5" });
    expect(out).toMatch(/data-coach-bubble[\s\S]*data-threat-caption/);
    expect(out.match(/role="status"/g)).toHaveLength(1);
    expect(out).not.toMatch(/data-threat-caption[^>]*aria-live/);
    expect(h.threatCaption.current?.visible).toBe(true);
    expect(h.threatCaption.current?.fen).toBe(node.fen);
    expect(String(h.boardProps.current?.ariaDescription)).not.toMatch(
      /Engine:/i,
    );
  });

  it("hides the overlay and caption while a recall or miss answer is pending", () => {
    const recall = renderView({
      ...initialTrainerState(tree, "d5~Bf4"),
      mode: "recall",
    });
    expect(threatOf().visible).toBe(false);
    expect(threatOf().enabled).toBe(true);
    expect(h.threatCaption.current).toBeNull();
    expect(recall).not.toContain("data-threat-caption");

    const miss = renderView(
      applyTrainerMiss(
        initialTrainerState(tree, "d5~Bf4"),
        tree.nodes["d5~Bf4"].alternatives[0].san,
      ),
    );
    expect(threatOf().visible).toBe(false);
    expect(h.threatCaption.current).toBeNull();
    expect(miss).not.toContain("data-threat-caption");
  });

  it("hides during recall even when explore Explain is off, and respects the opening pref", () => {
    renderView({ ...initialTrainerState(tree, "d5~Bf4"), explain: false });
    expect(threatOf().visible).toBe(false);
    expect(h.threatCaption.current).toBeNull();

    h.pref = false;
    const off = renderView(initialTrainerState(tree, "d5~Bf4"));
    expect(h.boardProps.current?.overlayExtension).toBeUndefined();
    expect(h.threatCaption.current).toBeNull();
    expect(off).not.toContain("data-threat-caption");

    h.pref = true;
    h.withModule = false;
    renderView(initialTrainerState(tree, "d5~Bf4"));
    expect(h.boardProps.current?.fen).toBe(tree.nodes["d5~Bf4"].fen);
    expect(h.boardProps.current?.overlayExtension).toBeUndefined();
  });

  it("shows the overlay on the leaf position after the answer with the played move", () => {
    const leafNode = Object.values(tree.nodes).find((node) => node.terminal)!;
    const out = renderView({
      ...initialTrainerState(tree, leafNode.id),
      mode: "leaf",
    });
    expect(threatOf().visible).toBe(true);
    expect(threatOf().lastMove?.san).toBe(leafNode.correct);
    expect(threatOf().lastMove?.from).toBe(leafNode.correctUci.slice(0, 2));
    expect(threatOf().lastMove?.to).toBe(leafNode.correctUci.slice(2, 4));
    expect(out).toContain("data-threat-caption");
  });

  it("shows the overlay after a side drill is answered and hides it while pending", () => {
    const lesson = tree.sideLessons![0];
    const pending = renderView({
      ...initialTrainerState(tree, "nf6~Bf4"),
      mode: "recall",
      side: { kind: "lesson", id: lesson.id, done: false, missed: null },
    });
    expect(threatOf().visible).toBe(false);
    expect(h.threatCaption.current).toBeNull();
    expect(pending).not.toContain("data-threat-caption");

    renderView({
      ...initialTrainerState(tree, "nf6~Bf4"),
      mode: "recall",
      side: { kind: "lesson", id: lesson.id, done: true, missed: null },
    });
    expect(threatOf().visible).toBe(true);
    expect(threatOf().fen).toBe(lesson.sharedPosition);
    expect(threatOf().lastMove?.to).toBe("f6");
    expect(h.threatCaption.current?.visible).toBe(true);
  });
});
