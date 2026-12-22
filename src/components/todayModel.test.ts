import { describe, expect, it } from "vitest";
import {
  focusFlowLabel,
  fromGamesSummary,
  gamesSummaryLine,
  moreSummary,
  pickPrimaryAction,
  upNextStatusLine,
} from "./todayModel";

describe("focusFlowLabel", () => {
  it("switches label once the focus flow has started", () => {
    expect(focusFlowLabel(false)).toBe("Start focus flow");
    expect(focusFlowLabel(true)).toBe("Continue learning");
  });
});

describe("gamesSummaryLine", () => {
  it("summarises analysed games and reviews", () => {
    expect(
      gamesSummaryLine({
        gameCount: 6,
        reviewCount: 3,
        running: false,
        percent: 0,
        hasUsername: true,
      }),
    ).toBe("6 analysed · 3 reviews");
  });

  it("uses the singular for one review", () => {
    expect(
      gamesSummaryLine({
        gameCount: 1,
        reviewCount: 1,
        running: false,
        percent: 0,
        hasUsername: true,
      }),
    ).toBe("1 analysed · 1 review");
  });

  it("reports progress while analysis is running", () => {
    expect(
      gamesSummaryLine({
        gameCount: 6,
        reviewCount: 3,
        running: true,
        percent: 42.4,
        hasUsername: true,
      }),
    ).toBe("Analysing… 42%");
  });

  it("explains the empty states", () => {
    expect(
      gamesSummaryLine({
        gameCount: 0,
        reviewCount: 0,
        running: false,
        percent: 0,
        hasUsername: true,
      }),
    ).toBe("No games evaluated yet");
    expect(
      gamesSummaryLine({
        gameCount: 0,
        reviewCount: 0,
        running: false,
        percent: 0,
        hasUsername: false,
      }),
    ).toBe("No username saved yet");
  });
});

describe("pickPrimaryAction", () => {
  it("prefers the review queue when it has lines", () => {
    expect(
      pickPrimaryAction({
        queueLength: 5,
        hasFocusFlow: true,
        hasFocusSummary: true,
      }),
    ).toEqual({ kind: "review", label: "Start review" });
  });

  it("falls back to the focus flow when the queue is empty", () => {
    expect(
      pickPrimaryAction({
        queueLength: 0,
        hasFocusFlow: true,
        hasFocusSummary: false,
      }),
    ).toEqual({ kind: "focus", label: "Start focus flow" });
    expect(
      pickPrimaryAction({
        queueLength: 0,
        hasFocusFlow: true,
        hasFocusSummary: true,
      }),
    ).toEqual({ kind: "focus", label: "Continue learning" });
  });

  it("returns no action when there is nothing to start", () => {
    expect(
      pickPrimaryAction({
        queueLength: 0,
        hasFocusFlow: false,
        hasFocusSummary: false,
      }),
    ).toEqual({ kind: "none", label: "" });
  });
});

describe("upNextStatusLine", () => {
  it("shows queue, due/new split and remaining new-line slots", () => {
    expect(
      upNextStatusLine({
        queueLength: 5,
        dueCount: 0,
        newPlanned: 5,
        remainingNew: 5,
        newLinesPerDay: 5,
      }),
    ).toBe("5 lines ready · 0 due + 5 new · 5/5 new slots left");
  });

  it("handles a single line and a used-up allowance", () => {
    expect(
      upNextStatusLine({
        queueLength: 1,
        dueCount: 1,
        newPlanned: 0,
        remainingNew: 0,
        newLinesPerDay: 5,
      }),
    ).toBe("1 line ready · 1 due + 0 new · daily new-line limit reached");
  });

  it("reports an empty queue", () => {
    expect(
      upNextStatusLine({
        queueLength: 0,
        dueCount: 0,
        newPlanned: 0,
        remainingNew: 5,
        newLinesPerDay: 5,
      }),
    ).toBe("Nothing scheduled right now");
  });
});

describe("fromGamesSummary", () => {
  it("pluralises puzzles and cards", () => {
    expect(fromGamesSummary(3, 2)).toBe(
      "3 personal puzzles due · 2 opening cards due",
    );
    expect(fromGamesSummary(1, 0)).toBe(
      "1 personal puzzle due · 0 opening cards due",
    );
  });
});

describe("moreSummary", () => {
  it("lists everything reachable inside More", () => {
    expect(
      moreSummary({
        hasPlan: true,
        checkpointCount: 10,
        hasMyPlan: true,
        hasPlanNotes: true,
      }),
    ).toBe("Checkpoints (10) · My plan · Plan notes · Repertoire");
  });

  it("omits plan-only rows when there is no plan", () => {
    expect(
      moreSummary({
        hasPlan: false,
        checkpointCount: 0,
        hasMyPlan: false,
        hasPlanNotes: false,
      }),
    ).toBe("Repertoire");
  });
});
