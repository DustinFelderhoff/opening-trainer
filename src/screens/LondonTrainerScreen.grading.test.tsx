import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { parseLondonContent } from "../lib/londonContent";
import { commitGrade, emptyProgress } from "../lib/progress";
import { LondonTrainerScreen, initialTrainerState } from "./LondonTrainerScreen";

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
      const slot = stateQueue.index++;
      return [stateQueue.values[slot], () => {}];
    },
  } as unknown as typeof actual;
});

vi.mock("../components/ChessBoard", () => ({
  ChessBoard: (props: Record<string, unknown>) => {
    boardProps.current = props;
    return null;
  },
}));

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

function renderScreen(scheduled?: boolean) {
  const progress = emptyProgress();
  stateQueue.values = [
    { status: "ready", content },
    0,
    { ...initialTrainerState(content.tree, "root", progress), mode: "recall" },
    true,
    null,
  ];
  stateQueue.index = 0;
  boardProps.current = null;
  const onGrade = vi.fn();
  const onExit = vi.fn();
  renderToStaticMarkup(
    <LondonTrainerScreen
      nodeId="root"
      progress={progress}
      {...(scheduled === undefined ? {} : { scheduled })}
      onGrade={onGrade}
      onExit={onExit}
    />,
  );
  expect(stateQueue.index).toBe(5);
  return {
    onGrade,
    onExit,
    attempt: (boardProps.current as Record<string, unknown> | null)
      ?.onAttempt as (from: string, to: string) => string,
  };
}

describe("LondonTrainerScreen scheduling default", () => {
  it("grades an omitted scheduled prop as practice (Openings solo entry)", () => {
    const { attempt, onGrade } = renderScreen();
    expect(attempt("d2", "d4")).toBe("correct");
    expect(onGrade).toHaveBeenCalledTimes(1);
    expect(onGrade).toHaveBeenCalledWith("london:root", true, "practice", true);
  });

  it("grades a wrong or hinted solo attempt as practice", () => {
    const wrong = renderScreen();
    expect(wrong.attempt("e2", "e4")).toBe("wrong");
    expect(wrong.onGrade).toHaveBeenCalledWith(
      "london:root",
      false,
      "practice",
      true,
    );
  });

  it("grades a scheduled queue pass as session", () => {
    const { attempt, onGrade } = renderScreen(true);
    expect(attempt("d2", "d4")).toBe("correct");
    expect(onGrade).toHaveBeenCalledWith("london:root", true, "session", true);
  });

  it("seeds the London card on a first-attempt walkthrough miss via onGrade", () => {
    const progress = emptyProgress();
    stateQueue.values = [
      { status: "ready", content },
      0,
      initialTrainerState(content.tree, "root", progress),
      true,
      null,
    ];
    stateQueue.index = 0;
    boardProps.current = null;
    const onGrade = vi.fn();
    const onIntroduce = vi.fn();
    renderToStaticMarkup(
      <LondonTrainerScreen
        nodeId="root"
        progress={progress}
        onIntroduce={onIntroduce}
        onGrade={onGrade}
        onExit={() => {}}
      />,
    );
    expect(stateQueue.index).toBe(5);
    const attempt = (boardProps.current as Record<string, unknown> | null)
      ?.onAttempt as (from: string, to: string) => string;
    expect(attempt("e2", "e4")).toBe("wrong");
    expect(onGrade).toHaveBeenCalledTimes(1);
    expect(onGrade).toHaveBeenCalledWith("london:root", false, "practice", true);
    const graded = commitGrade(
      progress,
      "london:root",
      false,
      "2026-12-25",
      "practice",
    );
    expect(graded.progress.cards["london:root"]).toBeDefined();
    expect(graded.progress.introduced["london:root"]).toBe("2026-12-25");
  });
});
