import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createDrill } from "../lib/drill";
import {
  startDrill,
  type DrillResultSummary,
  type DrillSessionView,
} from "../lib/drillSession";
import type { OpeningLine } from "../lib/types";
import { DrillScreen } from "./DrillScreen";

const { stateQueue, boardProps } = vi.hoisted(() => ({
  stateQueue: { values: [] as unknown[], index: 0 },
  boardProps: { current: null as Record<string, unknown> | null },
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      void initial;
      if (stateQueue.index >= stateQueue.values.length) {
        throw new Error("useState queue exhausted: update the DrillScreen state slots");
      }
      return [stateQueue.values[stateQueue.index++], () => undefined];
    },
  } as unknown as typeof actual;
});

vi.mock("../components/ChessBoard", () => ({
  ChessBoard: (props: Record<string, unknown>) => {
    boardProps.current = props;
    return null;
  },
}));

const noop = () => {};
type Props = ComponentProps<typeof DrillScreen>;

const whiteLine: OpeningLine = {
  id: "white-line",
  name: "London System",
  eco: "A48",
  color: "white",
  moves: ["d4", "Nf6", "Nf3"],
};
const blackLine: OpeningLine = {
  id: "black-line",
  name: "Caro-Kann Defense",
  eco: "B18",
  color: "black",
  moves: ["e4", "c6", "d4", "d5"],
};
const emptyLine: OpeningLine = {
  id: "empty-line",
  name: "Empty line",
  eco: "A00",
  color: "white",
  moves: [],
};

function completedDrill(line: OpeningLine) {
  return {
    ...createDrill(line, line.color),
    cursor: line.moves.length,
    complete: true,
  };
}

function renderDrill(options: {
  line?: OpeningLine;
  session?: Props["session"];
  drill?: ReturnType<typeof createDrill>;
  flow?: DrillSessionView;
  message?: string;
  retryFeedback?: { text: string; announcement: string } | null;
  result?: DrillResultSummary | null;
}) {
  const line = options.line ?? whiteLine;
  const drill = options.drill ?? createDrill(line, line.color);
  // Slot order mirrors DrillScreen.tsx useState calls:
  // 1 drill (:95), 2 flow (:97), 3 message (:99), 4 retryFeedback (:100),
  // 5 result (:104), 6 gradeOutcome (:106).
  stateQueue.values = [
    drill,
    options.flow ?? startDrill(),
    options.message ?? "Your move.",
    options.retryFeedback ?? null,
    options.result ?? null,
    null,
  ];
  stateQueue.index = 0;
  boardProps.current = null;
  const markup = renderToStaticMarkup(
    <DrillScreen
      line={line}
      session={options.session ?? null}
      onExit={noop}
      onGrade={noop}
      onContinue={noop}
      onDone={noop}
    />,
  );
  expect(stateQueue.index).toBe(stateQueue.values.length);
  return markup;
}

const visibleText = (markup: string) => markup.replace(/<[^>]*>/g, " ");
const progressBars = (markup: string) =>
  markup.match(/role="progressbar"/g)?.length ?? 0;

describe("DrillScreen minimal layout", () => {
  it("renders one progress bar, a muted status line and no banned copy while drilling", () => {
    const out = renderDrill({});
    expect(progressBars(out)).toBe(1);
    expect(out).toContain('aria-label="Drill progress, move 0 of 2"');
    expect(out).toContain('aria-valuemax="2"');
    expect(out).toContain('aria-valuenow="0"');
    expect(out.match(/data-status-line="muted"/g)).toHaveLength(1);
    expect(out).toContain("Your move.");
    expect(out).not.toContain("board-instruction");
    const header = out.slice(
      out.indexOf("<header"),
      out.indexOf("</header>") + "</header>".length,
    );
    expect(header).not.toContain("pill");
    expect(header).not.toMatch(/<span[^>]*rounded-full/);

    const text = visibleText(out);
    expect(text).not.toMatch(
      /Drill ·|You play|Move \d+ of \d+|Line \d+ of \d+|tap a piece|from memory|Watching the line|Missed move|Evaluation/,
    );

    const black = renderDrill({ line: blackLine });
    expect(black).toContain("Opponent played e4.");
    expect(black.match(/data-status-line="muted"/g)).toHaveLength(1);
  });

  it("keeps the bar and shows the empty-line status for a line with no moves", () => {
    const out = renderDrill({ line: emptyLine });
    expect(progressBars(out)).toBe(1);
    expect(out).toContain('aria-label="Drill progress"');
    expect(out).toContain('aria-valuemax="1"');
    expect(out).toContain("This line has no moves.");
  });

  it("shows warning states for illegal moves, replay and retry", () => {
    const illegal = renderDrill({
      message: "That move isn't legal — try again.",
    });
    expect(illegal.match(/data-status-line="warning"/g)).toHaveLength(1);
    expect(illegal).toContain("That move isn&#x27;t legal — try again.");

    const replay = renderDrill({
      flow: {
        ...startDrill(),
        phase: "replay",
        replayPly: 1,
        replayTo: 5,
        replayReturn: "retry",
      },
    });
    expect(replay.match(/data-status-line="muted"/g)).toHaveLength(1);
    expect(replay).toContain("Replaying… 2 of 5");
    expect(progressBars(replay)).toBe(1);

    const retry = renderDrill({
      flow: {
        ...startDrill(),
        phase: "retry",
        retryExpected: { san: "Nc3", from: "b1", to: "c3" },
      },
    });
    expect(retry.match(/data-status-line="warning"/g)).toHaveLength(1);
    expect(retry).toContain("Play Nc3 (b1 → c3)");
    expect(progressBars(retry)).toBe(1);
  });

  it("renders review session progress in both drilling and result phases", () => {
    const session = { index: 1, total: 3 };
    const drilling = renderDrill({ session });
    expect(progressBars(drilling)).toBe(1);
    expect(drilling).toContain(
      'aria-label="Review session progress, line 2 of 3, move 0 of 2"',
    );
    expect(drilling).toContain('aria-valuemax="3"');
    expect(drilling).toContain('aria-valuenow="1"');

    const result = renderDrill({
      session: { index: 0, total: 3 },
      drill: completedDrill(whiteLine),
      flow: { ...startDrill(), phase: "result" },
      result: { passed: true, mistakes: 0, missPly: null },
    });
    expect(progressBars(result)).toBe(1);
    expect(result).toContain(
      'aria-label="Review session progress, line 1 of 3, move 2 of 2"',
    );
    expect(result).toContain('aria-valuemax="3"');
    expect(result).toContain('aria-valuenow="1"');
  });

  it("renders the passed result copy and both actions, with no status line", () => {
    const solo = renderDrill({
      drill: completedDrill(whiteLine),
      flow: { ...startDrill(), phase: "result" },
      result: { passed: true, mistakes: 0, missPly: null },
    });
    expect(progressBars(solo)).toBe(1);
    expect(solo).not.toContain("data-status-line");
    expect(solo).toContain("Clean line. Next review further out.");
    expect(solo).not.toContain("You recalled every move");
    expect(solo).toContain(">Done</button>");
    expect(solo).toContain(">Drill again</button>");

    const session = renderDrill({
      session: { index: 0, total: 3 },
      drill: completedDrill(whiteLine),
      flow: { ...startDrill(), phase: "result" },
      result: { passed: true, mistakes: 0, missPly: null },
    });
    expect(session).not.toContain("data-status-line");
    expect(session).toContain("Clean line. Next review further out.");
    expect(session).toContain(">Next line</button>");
    expect(session).toContain(">End session</button>");

    const missed = renderDrill({
      drill: completedDrill(whiteLine),
      flow: { ...startDrill(), phase: "result" },
      result: { passed: false, mistakes: 1, missPly: 1 },
    });
    expect(missed).not.toContain("data-status-line");
    expect(missed).toContain(">Drill this line again</button>");
    expect(missed).toContain(">Walk through again</button>");
  });
});
