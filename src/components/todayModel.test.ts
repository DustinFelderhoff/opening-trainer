import { describe, expect, it } from "vitest";
import {
  drillProgressBar,
  drillResultLabels,
  drillStatusLine,
  focusFlowLabel,
  initialOpeningsUi,
  formatSessionSummary,
  fromGamesSummary,
  gamesSummaryLine,
  learnBackLabel,
  moreSummary,
  openingCardActions,
  pickPrimaryAction,
  pendingQueue,
  recordSessionGrade,
  sessionDoneLine,
  sessionExitOutcome,
  summarizeSession,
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
  it("picks focus flow when available and Learn next line without focus flow", () => {
    expect(
      pickPrimaryAction({
        hasFocusFlow: true,
        hasFocusSummary: false,
        hasUnintroduced: true,
        hasDue: true,
      }),
    ).toEqual({ kind: "focus", label: "Start focus flow" });
    expect(
      pickPrimaryAction({
        hasFocusFlow: true,
        hasFocusSummary: true,
        hasUnintroduced: false,
        hasDue: true,
      }),
    ).toEqual({ kind: "focus", label: "Continue learning" });
    expect(
      pickPrimaryAction({
        hasFocusFlow: false,
        hasFocusSummary: false,
        hasUnintroduced: true,
        hasDue: true,
      }),
    ).toEqual({ kind: "learn", label: "Learn next line" });
  });

  it("falls back to Review due lines for a due-only learner, even when focus flow is available", () => {
    expect(
      pickPrimaryAction({
        hasFocusFlow: false,
        hasFocusSummary: false,
        hasUnintroduced: false,
        hasDue: true,
      }),
    ).toEqual({ kind: "review", label: "Review due lines" });
    expect(
      pickPrimaryAction({
        hasFocusFlow: true,
        hasFocusSummary: false,
        hasUnintroduced: false,
        hasDue: true,
      }),
    ).toEqual({ kind: "review", label: "Review due lines" });
  });

  it("returns no action only when there is no focus flow and nothing to start", () => {
    expect(
      pickPrimaryAction({
        hasFocusFlow: false,
        hasFocusSummary: false,
        hasUnintroduced: false,
        hasDue: false,
      }),
    ).toEqual({ kind: "none", label: "" });
  });
});

describe("upNextStatusLine reviewed today", () => {
  it("adds reviewed-today only when something was reviewed", () => {
    const base = { nextLineName: null, nextLondon: true, dueCount: 3, learnedToday: 0, goal: 5 };
    expect(upNextStatusLine(base)).toBe("Next position · 3 due to review · 0 learned today (goal 5)");
    expect(upNextStatusLine({ ...base, reviewedToday: 0 })).toBe(upNextStatusLine(base));
    expect(upNextStatusLine({ ...base, reviewedToday: 8 })).toBe(
      "Next position · 3 due to review · 8 reviewed today · 0 learned today (goal 5)",
    );
  });
});

describe("upNextStatusLine", () => {
  it("shows the next line, due reviews and learned-today goal progress", () => {
    expect(
      upNextStatusLine({
        nextLineName: "London System",
        dueCount: 2,
        learnedToday: 1,
        goal: 5,
      }),
    ).toBe(
      "Next line: London System · 2 due to review · 1 learned today (goal 5)",
    );
  });

  it("reports no new line left and zero due reviews", () => {
    expect(
      upNextStatusLine({
        nextLineName: null,
        dueCount: 0,
        learnedToday: 5,
        goal: 5,
      }),
    ).toBe("No new line left · 0 due to review · 5 learned today (goal 5)");
  });

  it("does not repeat the generic Next line placeholder", () => {
    expect(
      upNextStatusLine({
        nextLineName: null,
        nextLineIsGeneric: true,
        dueCount: 1,
        learnedToday: 0,
        goal: 5,
      }),
    ).toBe("Next line · 1 due to review · 0 learned today (goal 5)");
    expect(
      upNextStatusLine({
        nextLineName: "Next line",
        dueCount: 1,
        learnedToday: 0,
        goal: 5,
      }),
    ).toBe("Next line: Next line · 1 due to review · 0 learned today (goal 5)");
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
    ).toBe("Reviewed 1 of 2: 1 clean, 0 to retry today · +15 XP");
    expect(
      formatSessionSummary({
        total: 2,
        passed: 1,
        failed: 1,
        processed: 2,
        endedEarly: false,
        xp: 15,
      }),
    ).toBe("Reviewed 2 positions: 1 clean, 1 to retry today · +15 XP");
    expect(
      formatSessionSummary({
        total: 1,
        passed: 1,
        failed: 0,
        processed: 1,
        endedEarly: false,
        xp: 0,
      }),
    ).toBe("Reviewed 1 position: 1 clean, 0 to retry today");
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
    expect(tabForView({ kind: "london", returnTo: "openings" })).toBe(
      "openings",
    );
    expect(tabForView({ kind: "focus", returnTab: "openings" })).toBe("openings");
  });


  it("keeps focus flow as the final fallback when there is no other work", () => {
    expect(
      pickPrimaryAction({
        hasFocusFlow: true,
        hasFocusSummary: false,
        hasUnintroduced: false,
        hasDue: false,
      }),
    ).toEqual({ kind: "focus", label: "Start focus flow" });
    expect(
      pickPrimaryAction({
        hasFocusFlow: true,
        hasFocusSummary: true,
        hasUnintroduced: false,
        hasDue: false,
      }),
    ).toEqual({ kind: "focus", label: "Continue learning" });
  });
});

describe("drillStatusLine", () => {
  const base = {
    phase: "drilling" as const,
    cursor: 0,
    complete: false,
  };

  it("returns null at a calm start, cursor>0 without a reply and in result phase", () => {
    expect(drillStatusLine({ ...base, phase: "result" })).toBeNull();
    expect(drillStatusLine({ ...base, cursor: 2 })).toBeNull();
    expect(drillStatusLine(base)).toBeNull();
  });

  it("shows opponent reply, empty line and illegal notice", () => {
    expect(
      drillStatusLine({ ...base, cursor: 1, lastOpponentMove: "Nf6" }),
    ).toEqual({ text: "Opponent played Nf6.", tone: "muted" });
    expect(drillStatusLine({ ...base, complete: true })).toEqual({
      text: "This line has no moves.",
      tone: "muted",
    });
    expect(
      drillStatusLine({
        ...base,
        notice: "That move isn't legal — try again.",
      }),
    ).toEqual({
      text: "That move isn't legal — try again.",
      tone: "warning",
    });
  });

  it("shows replay progress and retry prompt/feedback", () => {
    expect(
      drillStatusLine({
        ...base,
        phase: "replay",
        replayMove: 2,
        replayTo: 5,
      }),
    ).toEqual({ text: "Replaying… 2 of 5", tone: "muted" });
    expect(drillStatusLine({ ...base, phase: "replay" })).toEqual({
      text: "Replaying… 1 of 1",
      tone: "muted",
    });
    expect(
      drillStatusLine({ ...base, phase: "replay", replayMove: 0, replayTo: 5 }),
    ).toEqual({ text: "Replaying… 1 of 5", tone: "muted" });
    expect(
      drillStatusLine({ ...base, phase: "replay", replayMove: 9, replayTo: 5 }),
    ).toEqual({ text: "Replaying… 5 of 5", tone: "muted" });
    expect(
      drillStatusLine({
        ...base,
        phase: "retry",
        retryExpected: { san: "Nc3", from: "b1", to: "c3" },
      }),
    ).toEqual({ text: "Play Nc3 (b1 → c3)", tone: "warning" });
    expect(
      drillStatusLine({
        ...base,
        phase: "retry",
        retryExpected: { san: "Nc3", from: "b1", to: "c3" },
        retryFeedback: "Not quite — play Nc3.",
      }),
    ).toEqual({ text: "Not quite — play Nc3.", tone: "warning" });
    expect(drillStatusLine({ ...base, phase: "retry" })).toBeNull();
  });
});

describe("drillProgressBar", () => {
  it("reports solo user-move progress and empty lines", () => {
    expect(
      drillProgressBar({ session: null, played: 2, total: 5, completed: false }),
    ).toEqual({ value: 2, max: 5, label: "Drill progress, move 2 of 5" });
    expect(drillProgressBar({ played: 0, total: 0, completed: false })).toEqual({
      value: 0,
      max: 1,
      label: "Drill progress",
    });
  });

  it("reports review session position with a completion nudge", () => {
    expect(
      drillProgressBar({
        session: { index: 0, total: 3 },
        played: 2,
        total: 5,
        completed: false,
      }),
    ).toEqual({
      value: 0,
      max: 3,
      label: "Review session progress, line 1 of 3, move 2 of 5",
    });
    expect(
      drillProgressBar({
        session: { index: 0, total: 3 },
        played: 5,
        total: 5,
        completed: true,
      }),
    ).toEqual({
      value: 1,
      max: 3,
      label: "Review session progress, line 1 of 3, move 5 of 5",
    });
    expect(
      drillProgressBar({
        session: { index: 2, total: 3 },
        played: 5,
        total: 5,
        completed: true,
      }).value,
    ).toBe(3);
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
        expect(miss.primary).toEqual({
          label: "Drill this line again",
          role: "retry",
        });
        expect(miss.secondary).toEqual({
          label: "Walk through again",
          role: "walkthrough",
        });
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

describe("London Today labels", () => {
  it("swaps only the London hero and status labels and preserves non-London copy", () => {
    expect(
      pickPrimaryAction({
        hasFocusFlow: false,
        hasFocusSummary: false,
        hasUnintroduced: true,
        hasDue: true,
        londonNext: true,
        londonDue: true,
      }),
    ).toEqual({ kind: "learn", label: "Next position" });
    expect(
      pickPrimaryAction({
        hasFocusFlow: false,
        hasFocusSummary: false,
        hasUnintroduced: false,
        hasDue: true,
        londonDue: true,
      }),
    ).toEqual({ kind: "review", label: "Review due positions" });
    expect(
      pickPrimaryAction({
        hasFocusFlow: false,
        hasFocusSummary: false,
        hasUnintroduced: true,
        hasDue: true,
      }),
    ).toEqual({ kind: "learn", label: "Learn next line" });
    expect(
      pickPrimaryAction({
        hasFocusFlow: false,
        hasFocusSummary: false,
        hasUnintroduced: false,
        hasDue: true,
      }),
    ).toEqual({ kind: "review", label: "Review due lines" });
    expect(
      upNextStatusLine({
        nextLineName: null,
        nextLondon: true,
        dueCount: 2,
        learnedToday: 1,
        goal: 5,
      }),
    ).toBe(
      "Next position · 2 due to review · 1 learned today (goal 5)",
    );
    expect(
      upNextStatusLine({
        nextLineName: "London System",
        dueCount: 0,
        learnedToday: 0,
        goal: 5,
      }),
    ).toBe("Next line: London System · 0 due to review · 0 learned today (goal 5)");
  });
});

describe("review session bookkeeping", () => {
  const base = {
    kind: "review" as const,
    queue: ["london:root", "b10-caro-kann-defense"],
    index: 0,
    passed: 0,
    failed: 0,
    xp: 0,
  };

  it("advances London once per graded node and offers the next queued item", () => {
    const afterPass = recordSessionGrade(
      base,
      "london:root",
      true,
      6,
      true,
    );
    expect(afterPass).toMatchObject({
      index: 1,
      passed: 1,
      failed: 0,
      xp: 6,
    });
    expect(
      recordSessionGrade(afterPass, "london:root", true, 6, true),
    ).toBe(afterPass);
    expect(
      recordSessionGrade(afterPass, "other-line", false, 0, true),
    ).toBe(afterPass);
    expect(sessionExitOutcome(afterPass, "london", "root")).toEqual({
      nextLineId: "b10-caro-kann-defense",
    });
    const afterFail = recordSessionGrade(
      afterPass,
      "b10-caro-kann-defense",
      false,
      0,
      true,
    );
    expect(afterFail).toMatchObject({
      index: 2,
      passed: 1,
      failed: 1,
      xp: 6,
    });
    expect(sessionExitOutcome(afterFail, "london", "root")).toEqual({
      endedEarly: false,
    });
    expect(summarizeSession(afterFail, false)).toEqual({
      total: 2,
      passed: 1,
      failed: 1,
      processed: 2,
      endedEarly: false,
      xp: 6,
    });
    expect(
      formatSessionSummary(summarizeSession(afterFail, false)),
    ).toContain("2 positions");
  });

  it("summarises ungraded London exit early while Drill early exit stays ended early", () => {
    expect(sessionExitOutcome(base, "london", "root")).toEqual({
      endedEarly: true,
    });
    expect(sessionExitOutcome(base, "drill", undefined)).toEqual({
      endedEarly: true,
    });
    const drillSession = { ...base, index: 1, passed: 1, failed: 0, xp: 10 };
    const drillSummary = summarizeSession(drillSession, true);
    expect(drillSummary).toEqual({
      total: 2,
      passed: 1,
      failed: 0,
      processed: 1,
      endedEarly: true,
      xp: 10,
    });
    expect(formatSessionSummary(drillSummary)).toContain(
      "Reviewed 1 of 2",
    );
  });
});

describe("review session order", () => {
  const queue = ["london:a", "london:b", "london:c"];
  const fresh = { kind: "review" as const, queue, index: 0, passed: 0, failed: 0, xp: 0 };

  it("counts each queued position once, whatever order they are practised in", () => {
    let session = recordSessionGrade(fresh, "london:c", true, 0, true);
    session = recordSessionGrade(session, "london:a", false, 0, true);
    expect(session).toMatchObject({ passed: 1, failed: 1, index: 2, done: ["london:c", "london:a"] });
    expect(pendingQueue(session)).toEqual(["london:b"]);
    // A repeat or a position that was never queued changes nothing.
    expect(recordSessionGrade(session, "london:c", true, 0, true)).toBe(session);
    expect(recordSessionGrade(session, "london:z", true, 0, true)).toBe(session);
  });

  it("offers the first pending position next, and ends when none are left", () => {
    const session = recordSessionGrade(fresh, "london:a", true, 0, true);
    expect(sessionExitOutcome(session, "london", "a")).toEqual({ nextLineId: "london:b" });
    let finished = recordSessionGrade(session, "london:c", true, 0, true);
    finished = recordSessionGrade(finished, "london:b", true, 0, true);
    expect(pendingQueue(finished)).toEqual([]);
    expect(sessionExitOutcome(finished, "london", "b")).toEqual({ endedEarly: false });
    expect(summarizeSession(finished, false)).toMatchObject({ total: 3, passed: 3, failed: 0, processed: 3 });
  });
});