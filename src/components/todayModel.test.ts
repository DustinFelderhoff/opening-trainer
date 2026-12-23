import { describe, expect, it } from "vitest";
import {
  drillLabels,
  drillResultLabels,
  focusFlowLabel,
  initialOpeningsUi,
  formatSessionSummary,
  fromGamesSummary,
  gamesSummaryLine,
  learnBackLabel,
  moreSummary,
  openingCardActions,
  pickPrimaryAction,
  sessionDoneLine,
  tabForView,
  upNextStatusLine,
} from "./todayModel";

describe("openings UI state", () => {
  it("starts with no opening families expanded, query empty and White selected", () => {
    expect(initialOpeningsUi).toEqual({
      query: "",
      selectedColor: "white",
      expandedFamilies: {},
    });
  });
});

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
    ).toBe("1 line ready · 1 due + 0 new · daily new-line goal reached");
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

describe("session and set summaries", () => {
  it("formats finished and ended-early review sessions", () => {
    expect(
      formatSessionSummary({
        total: 2,
        passed: 1,
        failed: 0,
        processed: 1,
        endedEarly: true,
        xp: 15,
      }),
    ).toBe("Last session: 1 passed, 0 to revisit (ended after 1 of 2) · +15 XP");
    expect(
      formatSessionSummary({
        total: 2,
        passed: 1,
        failed: 1,
        processed: 2,
        endedEarly: false,
        xp: 15,
      }),
    ).toBe("Last session: 1 passed, 1 to revisit (2 lines) · +15 XP");
    expect(
      formatSessionSummary({
        total: 1,
        passed: 1,
        failed: 0,
        processed: 1,
        endedEarly: false,
        xp: 0,
      }),
    ).toBe("Last session: 1 passed, 0 to revisit (1 line)");
  });

  it("formats from-your-games session done lines", () => {
    expect(sessionDoneLine("puzzle", 2, 2, 26, true)).toBe(
      "2 of 2 due personal puzzles solved · +26 XP",
    );
    expect(sessionDoneLine("card", 1, 1, 15, true)).toBe(
      "1 of 1 due opening cards done · +15 XP",
    );
    expect(sessionDoneLine("card", 1, 1, 0, true)).toBe(
      "1 of 1 due opening cards done",
    );
    expect(sessionDoneLine("puzzle", 2, 2, 26, false)).toBe(
      "2 of 2 due personal puzzles attempted · +26 XP",
    );
    expect(sessionDoneLine("card", 1, 1, 0, false)).toBe(
      "1 of 1 due opening cards attempted",
    );
    expect(sessionDoneLine("puzzle", 2, 2, 26, true, true)).toBe(
      "2 of 2 due personal puzzles completed · +26 XP",
    );
    expect(sessionDoneLine("card", 1, 1, 0, true, true)).toBe(
      "1 of 1 due opening cards completed",
    );
  });

  it("maps learn return destinations to back labels", () => {
    expect(learnBackLabel("today")).toBe("Back to Today");
    expect(learnBackLabel("puzzles")).toBe("Back to puzzles");
    expect(learnBackLabel("path")).toBe("Back to path");
    expect(learnBackLabel("openings")).toBe("Openings");
  });

  it("resolves the active tab for every view shape", () => {
    expect(tabForView({ kind: "tabs", tab: "puzzles" })).toBe("puzzles");
    expect(tabForView({ kind: "review" })).toBe("today");
    expect(tabForView({ kind: "learn", returnTo: "openings" })).toBe("openings");
    expect(tabForView({ kind: "drill", returnTo: "today" })).toBe("today");
    expect(tabForView({ kind: "learn", returnTo: "path" })).toBe("today");
    expect(tabForView({ kind: "focus", returnTab: "openings" })).toBe("openings");
  });

  it("resolves drill back/done/exit labels for solo, review and Focus", () => {
    expect(drillLabels({ session: false })).toEqual({
      headerBack: "Openings",
      donePrimary: "Done",
      secondary: "Drill again",
      secondaryExits: false,
    });
    expect(drillLabels({ session: true })).toEqual({
      headerBack: "End session",
      donePrimary: "Done",
      secondary: "End session",
      secondaryExits: true,
    });
    expect(
      drillLabels({
        session: false,
        backLabel: "Back to path",
        doneLabel: "Continue to next step",
        exitLabel: "Back to path",
      }),
    ).toEqual({
      headerBack: "Back to path",
      donePrimary: "Continue to next step",
      secondary: "Back to path",
      secondaryExits: true,
    });
    expect(
      drillLabels({
        session: false,
        backLabel: "Back to path",
        doneLabel: "Back to path",
        exitLabel: "Back to path",
      }).donePrimary,
    ).toBe("Back to path");
  });

  it("prefers focus flow over review on a fresh profile and review once cards exist", () => {
    const fresh = pickPrimaryAction({
      queueLength: 5,
      hasFocusFlow: true,
      hasFocusSummary: false,
      hasCards: false,
    });
    expect(fresh).toEqual({ kind: "focus", label: "Start focus flow" });
    expect(
      pickPrimaryAction({
        queueLength: 5,
        hasFocusFlow: true,
        hasFocusSummary: false,
        hasCards: true,
      }).kind,
    ).toBe("review");
  });
});

describe("drillResultLabels", () => {
  it("keeps review-session clean labels and uses the miss pair on a miss", () => {
    expect(drillResultLabels({ session: true, passed: true, hasNext: true })).toEqual({
      primary: { label: "Next line", role: "continue" },
      secondary: { label: "End session", role: "exit" },
    });
    expect(drillResultLabels({ session: true, passed: true, hasNext: false })).toEqual({
      primary: { label: "Finish review", role: "finish" },
      secondary: { label: "End session", role: "exit" },
    });
    for (const hasNext of [true, false]) {
      const result = drillResultLabels({ session: true, passed: false, hasNext });
      expect(result).toEqual({
        primary: { label: "Drill this line again", role: "retry" },
        secondary: { label: "Walk through again", role: "walkthrough" },
      });
      expect(result.primary.label).not.toBe("Next line");
    }
  });

  it("keeps clean solo Opening labels and uses the miss pair on a miss", () => {
    expect(
      drillResultLabels({
        session: false,
        passed: true,
        hasNext: false,
      }),
    ).toEqual({
      primary: { label: "Done", role: "done" },
      secondary: { label: "Drill again", role: "retry" },
    });
    expect(
      drillResultLabels({
        session: false,
        passed: false,
        hasNext: false,
        doneLabel: "Done",
      }),
    ).toEqual({
      primary: { label: "Drill this line again", role: "retry" },
      secondary: { label: "Walk through again", role: "walkthrough" },
    });
  });

  it("uses Drill this line again + Walk through again on a Focus miss, never Back to path in the panel", () => {
    for (const hasNext of [true, false]) {
      const result = drillResultLabels({
        session: false,
        passed: false,
        hasNext,
        doneLabel: hasNext ? "Continue to next step" : "Back to path",
        exitLabel: "Back to path",
      });
      expect(result).toEqual({
        primary: { label: "Drill this line again", role: "retry" },
        secondary: { label: "Walk through again", role: "walkthrough" },
      });
    }
  });

  it("continues after a Focus pass with steps left and exits alone on the last pass", () => {
    expect(
      drillResultLabels({
        session: false,
        passed: true,
        hasNext: true,
        doneLabel: "Continue to next step",
        exitLabel: "Back to path",
      }),
    ).toEqual({
      primary: { label: "Continue to next step", role: "continue" },
      secondary: { label: "Back to path", role: "exit" },
    });
    expect(
      drillResultLabels({
        session: false,
        passed: true,
        hasNext: false,
        doneLabel: "Back to path",
        exitLabel: "Back to path",
      }),
    ).toEqual({ primary: { label: "Back to path", role: "exit" } });
  });

  it("omits a secondary with the same label as the primary", () => {
    expect(
      drillResultLabels({
        session: false,
        passed: true,
        hasNext: true,
        doneLabel: "Back to path",
        exitLabel: "Back to path",
      }),
    ).toEqual({
      primary: { label: "Back to path", role: "continue" },
    });
  });

  it("never offers Next line or Finish review after a miss, and solo clean labels stay Done", () => {
    for (const session of [false, true]) {
      for (const hasNext of [false, true]) {
        const miss = drillResultLabels({ session, passed: false, hasNext });
        expect(miss.primary.label).toBe("Drill this line again");
        expect(miss.secondary?.label).toBe("Walk through again");
        const clean = drillResultLabels({ session, passed: true, hasNext });
        if (session) {
          expect(clean.primary.label).toBe(hasNext ? "Next line" : "Finish review");
        } else {
          expect(clean.primary.label).toBe("Done");
          expect(clean.secondary?.label).toBe("Drill again");
        }
      }
    }
  });
});

describe("openingCardActions", () => {
  it("advances a passed card and adds exit only when the labels differ", () => {
    expect(
      openingCardActions({
        passed: true,
        isLast: false,
        hasLine: true,
        hasNext: true,
        exitLabel: "Back to Today",
        nextLabel: "Next due card",
      }),
    ).toEqual([
      { label: "Next due card", variant: "primary", action: "onNext" },
      { label: "Back to Today", variant: "secondary", action: "onExit" },
    ]);
    expect(
      openingCardActions({
        passed: true,
        isLast: true,
        hasLine: true,
        hasNext: true,
        exitLabel: "Back to Today",
        nextLabel: "Finish — back to Today",
      }),
    ).toEqual([
      {
        label: "Finish — back to Today",
        variant: "primary",
        action: "onNext",
      },
      { label: "Back to Today", variant: "secondary", action: "onExit" },
    ]);
    expect(
      openingCardActions({
        passed: true,
        isLast: true,
        hasLine: true,
        hasNext: true,
        exitLabel: "Back to Today",
        nextLabel: "Back to Today",
      }),
    ).toEqual([
      { label: "Back to Today", variant: "primary", action: "onNext" },
    ]);
    expect(
      openingCardActions({
        passed: true,
        isLast: true,
        hasLine: true,
        hasNext: false,
        exitLabel: "Back to puzzles",
        nextLabel: "Next card",
      }),
    ).toEqual([
      { label: "Back to puzzles", variant: "primary", action: "onExit" },
    ]);
  });

  it("shows exit plus the line link on a failed last card and never Finish", () => {
    const actions = openingCardActions({
      passed: false,
      isLast: true,
      hasLine: true,
      hasNext: true,
      exitLabel: "Back to Today",
      nextLabel: "Finish — back to Today",
    });
    expect(actions).toEqual([
      { label: "Back to Today", variant: "primary", action: "onExit" },
      {
        label: "Show me this line",
        variant: "secondary",
        action: "onShowLine",
      },
    ]);
    expect(
      openingCardActions({
        passed: false,
        isLast: true,
        hasLine: false,
        hasNext: true,
        exitLabel: "Back to Today",
        nextLabel: "Finish — back to Today",
      }),
    ).toEqual([
      { label: "Back to Today", variant: "primary", action: "onExit" },
    ]);
  });

  it("advances a failed non-last card with the line link when available", () => {
    expect(
      openingCardActions({
        passed: false,
        isLast: false,
        hasLine: true,
        hasNext: true,
        exitLabel: "Back to Today",
        nextLabel: "Next due card",
      }),
    ).toEqual([
      { label: "Next due card", variant: "primary", action: "onNext" },
      {
        label: "Show me this line",
        variant: "secondary",
        action: "onShowLine",
      },
    ]);
    expect(
      openingCardActions({
        passed: false,
        isLast: false,
        hasLine: false,
        hasNext: true,
        exitLabel: "Back to Today",
        nextLabel: "Next due card",
      }),
    ).toEqual([
      { label: "Next due card", variant: "primary", action: "onNext" },
    ]);
    expect(
      openingCardActions({
        passed: false,
        isLast: false,
        hasLine: true,
        hasNext: false,
      }),
    ).toEqual([
      { label: "Back", variant: "primary", action: "onExit" },
      {
        label: "Show me this line",
        variant: "secondary",
        action: "onShowLine",
      },
    ]);
  });
});
