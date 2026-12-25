import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ExplanationsContent } from "../lib/lessonContent";
import type { OpeningLine } from "../lib/types";
import { LearnScreen } from "./LearnScreen";

const {
  stateQueue,
  boardProps,
  buttons,
  toggles,
  setMetaValueMock,
  threatProps,
} = vi.hoisted(() => ({
  stateQueue: {
    values: [] as unknown[],
    index: 0,
    updates: [] as [number, unknown][],
  },
  boardProps: { current: null as Record<string, unknown> | null },
  buttons: [] as Record<string, unknown>[],
  toggles: [] as Record<string, unknown>[],
  setMetaValueMock: vi.fn(() => Promise.resolve()),
  threatProps: {
    board: null as Record<string, unknown> | null,
    caption: null as Record<string, unknown> | null,
  },
}));

vi.mock("../lib/storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/storage")>();
  return { ...actual, setMetaValue: setMetaValueMock };
});

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      void initial;
      if (stateQueue.index >= stateQueue.values.length) {
        throw new Error("useState queue exhausted: update LearnScreen state slots");
      }
      const slot = stateQueue.index++;
      return [
        stateQueue.values[slot],
        (next: unknown) => {
          const value =
            typeof next === "function"
              ? (next as (current: unknown) => unknown)(stateQueue.values[slot])
              : next;
          stateQueue.updates.push([slot, value]);
        },
      ];
    },
  } as unknown as typeof actual;
});

vi.mock("../components/ChessBoard", () => ({
  ChessBoard: (props: Record<string, unknown>) => {
    boardProps.current = props;
    return null;
  },
}));

vi.mock("../components/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../components/ui")>();
  return {
    ...actual,
    Button: (props: ComponentProps<typeof actual.Button>) => {
      buttons.push(props as Record<string, unknown>);
      return actual.Button(props);
    },
    Toggle: (props: ComponentProps<typeof actual.Toggle>) => {
      toggles.push(props as Record<string, unknown>);
      return actual.Toggle(props);
    },
  };
});

const noop = () => {};

const fakeThreatModule = {
  attachThreatOverlayFor: (
    _board: unknown,
    getThreat: () => Record<string, unknown>,
  ) => {
    threatProps.board = { getThreat };
    return { redraw() {}, destroy() {} };
  },
  ThreatCaption: (props: Record<string, unknown>) => {
    threatProps.caption = props;
    return <div data-threat-caption="" />;
  },
};

function attachedThreat() {
  const extension = boardProps.current?.overlayExtension as
    | ((board: unknown) => void)
    | undefined;
  expect(extension).toBeTypeOf("function");
  extension!({});
  const getThreat = threatProps.board?.getThreat as
    | (() => Record<string, unknown>)
    | undefined;
  expect(getThreat).toBeTypeOf("function");
  return getThreat!() as {
    fen: string;
    lastMove: { from: string; to: string; san?: string } | null;
    enabled: boolean;
    visible: boolean;
  };
}

const line: OpeningLine = {
  id: "white-line",
  name: "London System",
  eco: "A48",
  color: "white",
  moves: ["d4", "Nf6", "Nf3"],
};

function renderLearn(options: {
  step?: number;
  explain?: boolean;
  lineIntroduced?: boolean;
  backLabel?: string;
  onDrill?: (lineId?: string) => void;
  explanations?: ExplanationsContent;
  pref?: boolean;
  withThreat?: boolean;
} = {}) {
  // Slot order mirrors LearnScreen.tsx useState calls:
  // 1 step, 2 explain, 3 explanations, 4 opening pref, 5 lazy threat module.
  stateQueue.values = [
    options.step ?? 0,
    options.explain ?? true,
    options.explanations ?? { lines: {} },
    options.pref ?? true,
    options.withThreat ? fakeThreatModule : null,
  ];
  stateQueue.index = 0;
  stateQueue.updates = [];
  boardProps.current = null;
  threatProps.board = null;
  threatProps.caption = null;
  buttons.length = 0;
  toggles.length = 0;
  const markup = renderToStaticMarkup(
    <LearnScreen
      line={line}
      lineIntroduced={options.lineIntroduced ?? false}
      backLabel={options.backLabel ?? "Openings"}
      onExit={noop}
      onDrill={options.onDrill ?? noop}
      onLearned={noop}
    />,
  );
  expect(stateQueue.index).toBe(5);
  return markup;
}

const visibleText = (markup: string) => markup.replace(/<[^>]*>/g, " ");

describe("LearnScreen practice shell", () => {
  it("renders the shell with coach heading, Explain toggle, step count and Next action", () => {
    setMetaValueMock.mockClear();
    const out = renderLearn();
    expect(out).toContain("player-screen");
    expect(out).toContain("puzzle-board-area");
    expect(out).toContain("data-practice-meter");
    expect(out).toContain("data-practice-actions");
    expect(out).toContain('data-coach-bubble="muted"');
    expect(out).toContain("White to move");
    expect(out).toContain(">London System</h1>");
    expect(out.match(/<h1/g)).toHaveLength(1);
    expect(out).toContain("data-practice-count");
    expect(out).toContain("Step 0 of 3");
    expect(out).toContain('aria-label="Learn progress, step 0 of 3"');
    expect(out).toContain('aria-valuemax="3"');
    expect(out).toContain('aria-valuenow="0"');
    expect(out.match(/role="switch"/g)).toHaveLength(1);
    expect(toggles).toHaveLength(1);
    expect(toggles[0].label).toBe("Explain");
    expect(toggles[0].checked).toBe(true);
    expect(toggles[0].onChange).toBeTypeOf("function");
    expect(out).toContain(">Back</button>");
    expect(out).toContain(">Next: 1. d4</button>");
    expect(out).toMatch(/role="status"[^>]*aria-live="polite"/);
    expect(out).toContain("Next: 1. d4");
    expect(out).not.toContain("Lesson instructions");
    expect(out).not.toContain("Move list");
    expect(out).not.toContain("Tap a move");
    expect(out).not.toContain("your moves");
    expect(out).not.toContain("More below");
    expect(out).not.toContain("Learn · Step");
    expect(out).not.toContain("h-[15.25rem]");
    expect(out).not.toContain("h-[5.75rem]");
    expect(out).not.toContain("h-[5.5rem]");
    expect(out).not.toContain("w-[5.5rem]");
    expect(out).not.toContain("text-xs");
    expect(visibleText(out)).not.toContain("ECO");
    expect(boardProps.current?.orientation).toBe("white");
    expect(String(boardProps.current?.ariaDescription)).toContain(
      "Learn mode. You play White.",
    );
    expect(String(boardProps.current?.ariaDescription)).toContain("Step 0 of 3.");
    expect(String(boardProps.current?.ariaDescription)).toContain("Moves played: none.");

    expect(buttons.map((button) => button.children)).toEqual([
      "Back",
      "Next: 1. d4",
    ]);
    expect(buttons[0].disabled).toBe(true);
    expect(buttons[1].disabled).toBeFalsy();
    const bubbleLine = (out.match(/data-status-line="muted"[^>]*>([^<]*)</) ??
      [])[1];
    expect(bubbleLine).not.toBe("Next: 1. d4");
    (buttons[1].onClick as () => void)();
    expect(stateQueue.updates).toEqual([[0, 1]]);

    (toggles[0].onChange as (next: boolean) => void)(false);
    expect(stateQueue.updates).toContainEqual([1, false]);
    expect(setMetaValueMock).toHaveBeenLastCalledWith("learnExplain", false);
  });

  it("shows the authored reason in the bubble StatusLine when Explain is on", () => {
    const reason = "Control the centre and free the bishop.";
    const out = renderLearn({
      explanations: {
        lines: {
          "white-line": {
            moves: ["d4", "Nf6", "Nf3"],
            why: [reason, "", ""],
          },
        },
      },
    });
    const bubble = out.match(/data-status-line="muted"[^>]*>([^<]*)</);
    expect(bubble).not.toBeNull();
    expect(bubble?.[1]).toBe(reason);
    expect(out).toContain('data-status-line="muted"');
    expect(out).not.toMatch(/data-status-line="muted"[^>]*>Next: 1\. d4</);
    expect(out).toMatch(/role="status"[^>]*aria-live="polite"[^>]*>Next: 1\. d4</);
  });

  it("steps Back and shows the final step with the Drill this line primary action", () => {
    const onDrill = vi.fn();
    const final = renderLearn({ step: 3, onDrill });
    expect(final).toContain("Line complete. Tap Drill this line.");
    expect(final).toContain("Step 3 of 3");
    expect(final).toContain('aria-valuenow="3"');
    expect(final).toContain(">Drill this line</button>");
    expect(final).not.toContain(">Next");
    expect(buttons.map((button) => button.children)).toEqual([
      "Back",
      "Drill this line",
    ]);
    expect(buttons[0].disabled).toBe(false);
    expect(String(boardProps.current?.ariaDescription)).toContain("Step 3 of 3.");
    expect(String(boardProps.current?.ariaDescription)).toContain(
      "Moves played: 1. d4 Nf6 2. Nf3.",
    );
    expect(visibleText(final)).not.toMatch(/Move list|Tap a move|More below/);
    (buttons[1].onClick as () => void)();
    expect(onDrill).toHaveBeenCalledWith("white-line");

    const step1 = renderLearn({ step: 1 });
    expect(step1).toContain("Just played 1. d4. Next: 1... Nf6.");
    expect(step1).toContain(">Next: 1... Nf6</button>");
    (buttons[0].onClick as () => void)();
    expect(stateQueue.updates).toEqual([[0, 0]]);
  });

  it("wires the lazy threat overlay and caption from the opening pref, independent of Explain", () => {
    const out = renderLearn({ step: 1, withThreat: true });
    const threat = attachedThreat();
    expect(threat.enabled).toBe(true);
    expect(threat.visible).toBe(true);
    expect(threat.lastMove).toEqual({ from: "d2", to: "d4", san: "d4" });
    expect(threat.fen).toContain("3P4");
    expect(out).toMatch(/data-coach-bubble[\s\S]*data-threat-caption/);
    expect(out).not.toMatch(/data-threat-caption[^>]*role="status"|aria-live[^>]*data-threat-caption/);
    expect(threatProps.caption?.fen).toBe(threat.fen);
    expect(threatProps.caption?.visible).toBe(true);
    expect(threatProps.caption?.enabled).toBe(true);

    const hidden = renderLearn({
      step: 1,
      explain: false,
      withThreat: true,
      explanations: {
        lines: {
          "white-line": {
            moves: ["d4", "Nf6", "Nf3"],
            why: ["Authored reason.", "", ""],
          },
        },
      },
    });
    expect(attachedThreat().visible).toBe(true);
    expect(hidden).toContain("data-threat-caption");
    expect(hidden).not.toContain("Authored reason.");
    expect(threatProps.caption?.visible).toBe(true);

    const off = renderLearn({ step: 1, pref: false, withThreat: true });
    expect(boardProps.current?.overlayExtension).toBeUndefined();
    expect(off).not.toContain("data-threat-caption");
    expect(threatProps.caption).toBeNull();

    renderLearn({ step: 0, withThreat: true });
    expect(attachedThreat().lastMove).toBeNull();
    expect(threatProps.caption).toBeNull();
  });

  it("keeps the ChessBoard component when the lazy threat module arrives or the pref flips", () => {
    const before = renderLearn({ step: 1, withThreat: false });
    expect(boardProps.current).not.toBeNull();
    expect(boardProps.current?.overlayExtension).toBeUndefined();
    expect(before).not.toContain("data-threat-caption");

    renderLearn({ step: 1, withThreat: true });
    expect(boardProps.current).not.toBeNull();
    expect(boardProps.current?.overlayExtension).toBeTypeOf("function");
    expect(attachedThreat().visible).toBe(true);
    threatProps.caption = null;

    renderLearn({ step: 1, pref: false, withThreat: true });
    expect(boardProps.current).not.toBeNull();
    expect(boardProps.current?.overlayExtension).toBeUndefined();
  });

  it("can turn Explain off and back on with the Toggle value", () => {
    setMetaValueMock.mockClear();
    const out = renderLearn({
      explain: false,
      explanations: {
        lines: {
          "white-line": {
            moves: ["d4", "Nf6", "Nf3"],
            why: ["Control the centre and free the bishop.", "", ""],
          },
        },
      },
    });
    expect(toggles[0].checked).toBe(false);
    expect(out).toContain(">Next: 1. d4</p>");
    expect(out).not.toContain("Control the centre and free the bishop.");
    (toggles[0].onChange as (next: boolean) => void)(true);
    expect(stateQueue.updates).toContainEqual([1, true]);
    expect(setMetaValueMock).toHaveBeenLastCalledWith("learnExplain", true);
  });
});
