import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createDrill, type ExpectedMove } from "../lib/drill";
import {
  startDrill,
  type DrillResultSummary,
  type DrillSessionView,
} from "../lib/drillSession";
import type { OpeningLine } from "../lib/types";
import { DrillScreen, type GradeOutcome } from "./DrillScreen";

const { stateQueue, boardProps, buttons } = vi.hoisted(() => ({
  stateQueue: {
    values: [] as unknown[],
    index: 0,
    updates: [] as [number, unknown][],
  },
  boardProps: { current: null as Record<string, unknown> | null },
  buttons: [] as Record<string, unknown>[],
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
      const slot = stateQueue.index++;
      return [
        stateQueue.values[slot],
        (next: unknown) => {
          stateQueue.updates.push([slot, next]);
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
  };
});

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
  notice?: string | null;
  retryFeedback?: { text: string; announcement: string } | null;
  result?: DrillResultSummary | null;
  gradeOutcome?: GradeOutcome | null;
  browsePly?: number | null;
  hint?: ExpectedMove | null;
}) {
  const line = options.line ?? whiteLine;
  const drill = options.drill ?? createDrill(line, line.color);
  // Slot order mirrors DrillScreen.tsx useState calls:
  // 1 drill, 2 flow, 3 notice, 4 retryFeedback, 5 result, 6 gradeOutcome,
  // 7 browsePly, 8 hint.
  stateQueue.values = [
    drill,
    options.flow ?? startDrill(),
    options.notice ?? null,
    options.retryFeedback ?? null,
    options.result ?? null,
    options.gradeOutcome ?? null,
    options.browsePly ?? null,
    options.hint ?? null,
  ];
  stateQueue.index = 0;
  stateQueue.updates = [];
  boardProps.current = null;
  buttons.length = 0;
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
const actionButton = (name: string) =>
  buttons.find((button) => button.children === name)!;

describe("DrillScreen practice shell", () => {
  it("renders one progress bar, the coach heading and no status line at a calm start", () => {
    const out = renderDrill({});
    expect(progressBars(out)).toBe(1);
    expect(out).toContain('aria-label="Drill progress, move 0 of 2"');
    expect(out).toContain('aria-valuemax="2"');
    expect(out).toContain('aria-valuenow="0"');
    expect(out).not.toContain("data-status-line");
    expect(out).toContain("data-coach-heading");
    expect(out).toContain("White to move");
    expect(out).toContain("data-coach-bubble=\"muted\"");
    expect(out).toContain("puzzle-board-area");
    expect(out).toContain("data-practice-meter");
    expect(out).toContain('aria-label="Practice actions"');
    expect(out).not.toContain("board-instruction");
    expect(out).not.toContain("player-slot");
    expect(out.match(/role="status"/g)).toHaveLength(1);
    expect(out.match(/<h1/g)).toHaveLength(1);

    const headerStart = out.indexOf("<header");
    const headerEnd = out.indexOf("</header>", headerStart);
    expect(headerStart).toBeGreaterThan(-1);
    expect(headerEnd).toBeGreaterThan(headerStart);
    const header = out.slice(headerStart, headerEnd + "</header>".length);
    expect(header).toContain("London System");
    expect(header).not.toContain("pill");
    expect(header).not.toMatch(/<span[^>]*class="[^"]*\brounded-full\b[^"]*"/);

    expect(buttons.map((button) => button.children)).toEqual([
      "Hint",
      "Back",
      "Forward",
    ]);
    expect(actionButton("Hint").disabled).toBe(false);
    expect(actionButton("Back").disabled).toBe(true);
    expect(actionButton("Forward").disabled).toBe(true);

    const text = visibleText(out);
    expect(text).not.toMatch(
      /Drill ·|You play|Move \d+ of \d+|Line \d+ of \d+|tap a piece|from memory|Watching the line|Missed move|Evaluation/,
    );

    const black = renderDrill({ line: blackLine });
    expect(black).toContain("Opponent played e4.");
    expect(black).toContain("Black to move");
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
      notice: "That move isn't legal — try again.",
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
    expect(buttons.every((button) => button.disabled === true)).toBe(true);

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
    expect(boardProps.current?.markers).toEqual([
      { square: "b1", kind: "danger" },
      { square: "c3", kind: "target" },
    ]);
    expect(boardProps.current?.arrows).toEqual([
      { from: "b1", to: "c3", kind: "warning" },
    ]);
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

  it("renders the passed result in the success bubble with result actions in the bar", () => {
    const solo = renderDrill({
      drill: completedDrill(whiteLine),
      flow: { ...startDrill(), phase: "result" },
      result: { passed: true, mistakes: 0, missPly: null },
    });
    expect(progressBars(solo)).toBe(1);
    expect(solo.match(/data-coach-bubble="success"/g)).toHaveLength(1);
    expect(solo.match(/data-status-line="success"/g)).toHaveLength(1);
    expect(solo).toContain("Passed — clean line!");
    expect(solo).toContain("Next review further out.");
    expect(solo).not.toContain("Clean line. Next review");
    expect(solo).not.toContain("You recalled every move");
    expect(solo).toContain(">Done</button>");
    expect(solo).toContain(">Drill again</button>");
    expect(buttons.map((button) => button.children)).toEqual([
      "Done",
      "Drill again",
    ]);
    expect(actionButton("Done").className).toBe("px-2!");
    expect(solo.match(/role="status"/g)).toHaveLength(1);

    const xp = renderDrill({
      drill: completedDrill(whiteLine),
      flow: { ...startDrill(), phase: "result" },
      result: { passed: true, mistakes: 0, missPly: null },
      gradeOutcome: {
        xpGained: 10,
        masteryBonus: true,
        bestInterval: 2,
        intervalAfterDays: 5,
        unlockedBadgeIds: [],
      },
    });
    expect(xp).toContain("+10 XP · Mastered");
    expect(xp).not.toContain("Mastery bonus");

    const session = renderDrill({
      session: { index: 0, total: 3 },
      drill: completedDrill(whiteLine),
      flow: { ...startDrill(), phase: "result" },
      result: { passed: true, mistakes: 0, missPly: null },
      gradeOutcome: {
        xpGained: 0,
        masteryBonus: false,
        bestInterval: 3,
        intervalAfterDays: 7,
        unlockedBadgeIds: [],
      },
    });
    expect(session).toContain("Next review further out.");
    expect(session).toContain("Best 3d · next 7d");
    expect(session).not.toContain("Retention best");
    expect(session).toContain(">Next line</button>");
    expect(session).toContain(">End session</button>");
  });

  it("renders a miss in the warning bubble with retry actions", () => {
    const missed = renderDrill({
      drill: completedDrill(whiteLine),
      flow: { ...startDrill(), phase: "result" },
      result: { passed: false, mistakes: 1, missPly: 1 },
    });
    expect(missed.match(/data-coach-bubble="warning"/g)).toHaveLength(1);
    expect(missed.match(/data-status-line="warning"/g)).toHaveLength(1);
    expect(missed).toContain("Missed on move 2");
    expect(missed).toContain(
      "You made 1 mistake. Drill this line again to lock it in.",
    );
    expect(missed).toContain(">Drill this line again</button>");
    expect(missed).toContain(">Walk through again</button>");
    expect(buttons.map((button) => button.children)).toEqual([
      "Drill this line again",
      "Walk through again",
    ]);
  });

  it("renders the hint line, markers and arrow and disables Hint after use", () => {
    const out = renderDrill({
      hint: { san: "d4", from: "d2", to: "d4" },
    });
    expect(out.match(/data-status-line="warning"/g)).toHaveLength(1);
    expect(out).toContain("Play d4 (d2 → d4)");
    expect(boardProps.current?.markers).toEqual([
      { square: "d2", kind: "danger" },
      { square: "d4", kind: "target" },
    ]);
    expect(boardProps.current?.arrows).toEqual([
      { from: "d2", to: "d4", kind: "warning" },
    ]);
    expect(boardProps.current?.interactiveColor).toBe("white");
    expect(actionButton("Hint").disabled).toBe(true);
    const description = String(boardProps.current?.ariaDescription);
    expect(description).toContain("Hint shown: play d4 (d2 to d4).");
  });

  it("records Hint as a miss once on the hinted ply and clears it on the next move", () => {
    renderDrill({});
    expect(actionButton("Hint").onClick).toBeTypeOf("function");
    (actionButton("Hint").onClick as () => void)();

    expect(stateQueue.updates).toContainEqual([
      7,
      { san: "d4", from: "d2", to: "d4" },
    ]);
    const drillUpdate = stateQueue.updates.find(([slot]) => slot === 0)?.[1] as {
      mistakes: number;
      cursor: number;
    };
    expect(drillUpdate.mistakes).toBe(1);
    expect(drillUpdate.cursor).toBe(0);
    expect(stateQueue.updates.some(([slot]) => slot === 4)).toBe(false);

    const onAttempt = boardProps.current?.onAttempt as (
      from: string,
      to: string,
    ) => string;
    expect(onAttempt("d2", "d4")).toBe("correct");
    expect(stateQueue.updates).toContainEqual([7, null]);
    expect(onAttempt("g1", "f3")).toBe("correct");
    const resultUpdate = stateQueue.updates.find(([slot]) => slot === 4)?.[1];
    expect(resultUpdate).toEqual({ passed: false, mistakes: 1, missPly: 0 });
  });

  it("browses Back and Forward read-only without touching progress or grading", () => {
    const liveDrill = {
      ...createDrill(whiteLine, "white"),
      cursor: 2,
      lastOpponentMove: "Nf6",
    };
    const browsing = renderDrill({
      drill: liveDrill,
      browsePly: 1,
    });
    expect(browsing).toContain("Reviewing 1. d4.");
    expect(browsing.match(/data-status-line="muted"/g)).toHaveLength(1);
    expect(browsing).toContain("Black to move");
    expect(boardProps.current?.interactiveColor).toBeUndefined();
    expect(boardProps.current?.markers).toEqual([]);
    expect(boardProps.current?.arrows).toEqual([]);
    expect(String(boardProps.current?.ariaDescription)).toContain(
      "Reviewing move 1 of 2.",
    );
    expect(actionButton("Hint").disabled).toBe(true);
    expect(actionButton("Back").disabled).toBe(false);
    expect(actionButton("Forward").disabled).toBe(false);

    const starting = renderDrill({ drill: liveDrill, browsePly: 0 });
    expect(starting).toContain("Starting position.");
    expect(starting).toContain("White to move");

    renderDrill({
      notice: "That move isn't legal — try again.",
      drill: completedDrill(whiteLine),
      flow: { ...startDrill(), phase: "result" },
      result: { passed: false, mistakes: 1, missPly: 1 },
    });
    (actionButton("Drill this line again").onClick as () => void)();
    expect(stateQueue.updates).toContainEqual([2, null]);

    renderDrill({ drill: liveDrill });
    (actionButton("Back").onClick as () => void)();
    expect(stateQueue.updates).toEqual([
      [2, null],
      [7, null],
      [6, 1],
    ]);
    expect(stateQueue.updates.some(([slot]) => slot === 0)).toBe(false);
    expect(stateQueue.updates.some(([slot]) => slot === 4)).toBe(false);
    expect(stateQueue.updates.some(([slot]) => slot === 5)).toBe(false);

    renderDrill({ drill: liveDrill, browsePly: 1 });
    (actionButton("Forward").onClick as () => void)();
    expect(stateQueue.updates).toEqual([
      [2, null],
      [6, null],
    ]);

    renderDrill({ drill: liveDrill, browsePly: 0 });
    (actionButton("Forward").onClick as () => void)();
    expect(stateQueue.updates).toEqual([
      [2, null],
      [6, 1],
    ]);
  });

  it("clears a stale illegal notice when browsing Back", () => {
    renderDrill({
      notice: "That move isn't legal — try again.",
      drill: {
        ...createDrill(whiteLine, "white"),
        cursor: 2,
        lastOpponentMove: "Nf6",
      },
    });
    (actionButton("Back").onClick as () => void)();
    expect(stateQueue.updates).toContainEqual([2, null]);
  });

  it("records exactly one mistake when a hinted ply still gets a wrong move", () => {
    renderDrill({});
    (actionButton("Hint").onClick as () => void)();
    const onAttempt = boardProps.current?.onAttempt as (
      from: string,
      to: string,
    ) => string;
    expect(onAttempt("g1", "f3")).toBe("wrong");
    const drillUpdates = stateQueue.updates.filter(([slot]) => slot === 0);
    const wrongUpdate = drillUpdates[drillUpdates.length - 1]?.[1] as {
      mistakes: number;
      cursor: number;
    };
    expect(wrongUpdate.mistakes).toBe(1);
    expect(wrongUpdate.cursor).toBe(0);
  });

  it("blocks board attempts while browsing", () => {
    renderDrill({
      drill: {
        ...createDrill(whiteLine, "white"),
        cursor: 2,
        lastOpponentMove: "Nf6",
      },
      browsePly: 1,
    });
    const onAttempt = boardProps.current?.onAttempt as (
      from: string,
      to: string,
    ) => string;
    expect(onAttempt("d2", "d4")).toBe("ignored");
    expect(stateQueue.updates).toEqual([]);
  });
});
