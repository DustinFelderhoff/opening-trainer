import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { repertoire } from "../data";
import type { DailyPlan } from "../lib/plan";
import { emptyProgress } from "../lib/progress";
import { emptyRewards } from "../lib/rewards";
import { newCard } from "../lib/srs";
import type { ProgressData } from "../lib/types";
import { initialTodayUi, TodayScreen } from "./TodayScreen";

afterEach(() => {
  // These tests cover the line-list Today flow, so only the London lines are retired here.
  repertoire.l = repertoire.openings.filter((o) => o.group === "London System").map((o) => o.id);
});

const { buttons } = vi.hoisted(() => ({
  buttons: [] as { label: unknown; onClick?: () => void }[],
}));

vi.mock("../components/ChessBoard", () => ({
  ChessBoard: () => null,
}));

vi.mock("../components/InstallRow", () => ({
  InstallRow: () => null,
}));

vi.mock("../components/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../components/ui")>();
  return {
    ...actual,
    Button: (props: ComponentProps<typeof actual.Button>) => {
      buttons.push({
        label: props.children,
        onClick: props.onClick
          ? () => (props.onClick as unknown as () => void)()
          : undefined,
      });
      return (
        <button type="button" onClick={props.onClick}>
          {props.children}
        </button>
      );
    },
  };
});

const noop = () => {};
const TODAY = "2026-12-22";
type Props = ComponentProps<typeof TodayScreen>;

const TREE_COMPLETION: Props["treeCompletion"] = [
  { id: "london", title: "London", side: "white", learned: 4, solid: 2, total: 10 },
  { id: "caro-kann", title: "Caro-Kann", side: "black", learned: 1, solid: 1, total: 4 },
];

function dueOnlyProgress(): ProgressData {
  const progress = emptyProgress();
  for (const opening of repertoire.openings) {
    progress.cards[opening.id] = {
      ...newCard(opening.id, TODAY),
      due: "2099-01-01",
    };
  }
  const first = repertoire.openings.find(
    (opening) => opening.group !== "London System",
  )!;
  progress.cards[first.id].due = TODAY;
  return progress;
}

function allIntroducedNothingDue(): ProgressData {
  const progress = emptyProgress();
  for (const opening of repertoire.openings) {
    progress.cards[opening.id] = {
      ...newCard(opening.id, TODAY),
      due: "2099-01-01",
    };
  }
  return progress;
}

function renderScreen(overrides: Partial<Props> = {}) {
  return renderToStaticMarkup(
    <TodayScreen
      progress={dueOnlyProgress()}
      repertoire={repertoire}
      today={TODAY}
      lastSummary={null}
      lastSet={null}
      notice={null}
      onClearNotice={noop}
      todayUi={initialTodayUi}
      onTodayUiChange={noop}
      corePack={null}
      coreError={null}
      onRetryCore={noop}
      onPuzzleAttempt={noop as unknown as Props["onPuzzleAttempt"]}
      onOpeningCardAttempt={noop}
      onShowPosition={noop}
      onReviewGame={noop}
      newLineLimit={5}
      onCheckpointAttempt={noop}
      onStartReview={noop}
      onOpenFocusFlow={noop}
      focusSummary={null}
      treeCompletion={TREE_COMPLETION}
      {...overrides}
    />,
  );
}

describe("TodayScreen tree-based progress", () => {
  it("shows learned/solid/total per opening instead of retired line counts", () => {
    const out = renderScreen({
      todayUi: { ...initialTodayUi, moreOpen: true },
    });
    expect(out).toContain("5 learned · 3 solid of 14 positions");
    expect(out).toContain("4 learned · 2 solid of 10");
    expect(out).toContain("1 learned · 1 solid of 4");
    expect(out).toContain("London");
    expect(out).toContain("Caro-Kann");
    expect(out).not.toContain("lines mastered");
    expect(out).not.toContain("mastered");
  });

  it("shows a loading line and never the retired counts while trees load", () => {
    const out = renderScreen({
      treeCompletion: null,
      todayUi: { ...initialTodayUi, moreOpen: true },
    });
    expect(out).toContain("Counting your positions…");
    expect(out).not.toContain("lines mastered");
    expect(out).not.toContain("mastered");
  });
});

describe("TodayScreen updated line", () => {
  it("shows the one-time Updated line when provided and nothing otherwise", () => {
    expect(renderScreen({ updatedTo: "Updated to v0.41" })).toContain(
      ">Updated to v0.41</p>",
    );
    expect(renderScreen({ updatedTo: null })).not.toContain("Updated to v");
  });
});

function primaryLabels(markup: string) {
  const buttonLabels = (html: string) =>
    [...html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)].map((match) =>
      match[1].replace(/<[^>]*>/g, "").trim(),
    );
  const heroStart = markup.indexOf('aria-labelledby="up-next-heading"');
  expect(heroStart).toBeGreaterThan(-1);
  const heroEnd = markup.indexOf("</section>", heroStart);
  expect(heroEnd).toBeGreaterThan(heroStart);
  const hero = buttonLabels(markup.slice(heroStart, heroEnd));
  const stickyStart = markup.indexOf('aria-label="Today next step"');
  expect(stickyStart).toBeGreaterThan(-1);
  const sticky = buttonLabels(markup.slice(stickyStart));
  return { hero, sticky };
}

describe("TodayScreen checkpoint wording", () => {
  it("describes checkpoint checking without engine wording", () => {
    const plan = {
      puzzles: { band: "800-999", focus: "all" },
      puzzleOfTheDay: null,
      lineReview: { due: [], newLines: [], queue: [] },
      checkpoints: { visibleIds: [], suggestedIds: [] },
      personal: { duePuzzleIds: [], dueOpeningCardIds: [], packId: null },
      reasons: [],
    } as unknown as DailyPlan;
    const running = renderScreen({ plan, gateRunning: true });
    expect(running).toContain("Checking your checkpoints…");
    expect(running).not.toMatch(/\bengine\b/i);

    const idle = renderScreen({ plan, gateRunning: false });
    expect(idle).toContain(
      "Checked checkpoints will appear here once the check finishes.",
    );
    expect(idle).not.toMatch(/\bengine\b/i);
  });
});

describe("TodayScreen review primary", () => {
  it("mirrors Review due lines in the hero and sticky with focus flow available, suppresses the secondary, and calls onStartReview", () => {
    buttons.length = 0;
    const onStartReview = vi.fn();
    const out = renderScreen({
      onStartReview,
      onOpenFocusFlow: noop,
      focusSummary: null,
    });
    expect(out).not.toContain("Start focus flow");
    expect(out).toContain("Review due lines");
    expect(out.match(/>Review due lines<\/button>/g)?.length).toBe(2);
    const stickyStart = out.indexOf('aria-label="Today next step"');
    expect(stickyStart).toBeGreaterThan(-1);
    expect(out.slice(stickyStart)).toContain("Review due lines");
    expect(out).not.toContain("Learn next line");
    const reviewButtons = buttons.filter(
      (button) => button.label === "Review due lines",
    );
    expect(reviewButtons).toHaveLength(2);
    for (const button of reviewButtons) button.onClick?.();
    expect(onStartReview).toHaveBeenCalledTimes(2);
  });

  it("keeps Start focus flow in the hero and sticky when all lines are introduced and nothing is due", () => {
    buttons.length = 0;
    const onOpenFocusFlow = vi.fn();
    const out = renderScreen({
      progress: allIntroducedNothingDue(),
      onOpenFocusFlow,
    });
    expect(out.match(/>Start focus flow<\/button>/g)?.length).toBe(2);
    const stickyStart = out.indexOf('aria-label="Today next step"');
    expect(stickyStart).toBeGreaterThan(-1);
    expect(out.slice(stickyStart)).toContain("Start focus flow");
    expect(out).not.toContain("Review due lines");
    const focusButtons = buttons.filter(
      (button) => button.label === "Start focus flow",
    );
    expect(focusButtons).toHaveLength(2);
    for (const button of focusButtons) button.onClick?.();
    expect(onOpenFocusFlow).toHaveBeenCalledTimes(2);
  });

  it("keeps hero and sticky on the same primary label and handler across due-only, mixed, new-only and nothing-due states", () => {
    const mixedProgress = () => {
      const progress = emptyProgress();
      const first = repertoire.openings.find(
        (opening) => opening.group !== "London System",
      )!;
      progress.cards[first.id] = { ...newCard(first.id, TODAY), due: TODAY };
      return progress;
    };
    const dueFive = () => {
      const progress = emptyProgress();
      const nonLondon = repertoire.openings.filter(
        (opening) => opening.group !== "London System",
      );
      for (const opening of repertoire.openings) {
        progress.cards[opening.id] = {
          ...newCard(opening.id, TODAY),
          due: "2099-01-01",
        };
      }
      for (const opening of nonLondon.slice(0, 5)) {
        progress.cards[opening.id].due = TODAY;
      }
      return progress;
    };
    const states = [
      { name: "due-only 1", progress: dueOnlyProgress() },
      { name: "due-only 5", progress: dueFive() },
      { name: "mixed", progress: mixedProgress() },
      { name: "new-only", progress: emptyProgress() },
      { name: "nothing-due", progress: allIntroducedNothingDue() },
    ];
    const focusSummaries = [
      null,
      { title: "Tactics", done: 1, total: 5 },
    ];
    const londonSentinels: Array<{ label: string; value: string | null }> = [
      { label: "none", value: null },
      { label: "all-due", value: "" },
      { label: "new-node", value: "root" },
    ];

    for (const state of states) {
      for (const focusSummary of focusSummaries) {
        for (const london of londonSentinels) {
          buttons.length = 0;
          const onOpenFocusFlow = vi.fn();
          const onStartReview = vi.fn();
          const onStartLearning = vi.fn();
          const out = renderScreen({
            progress: state.progress,
            focusSummary,
            london: london.value,
            onOpenFocusFlow,
            onStartReview,
            onStartLearning,
          });
          const labels = primaryLabels(out);
          expect(
            labels.hero.length,
            `${state.name}/${focusSummary ? "summary" : "no-summary"}/${london.label}`,
          ).toBeGreaterThan(0);
          expect(labels.sticky.length).toBe(1);
          const heroLabel = labels.hero[0];
          expect(heroLabel, `${state.name}/${focusSummary ? "summary" : "no-summary"}/${london.label}`).toBe(
            labels.sticky[0],
          );

          // A due-only learner always gets the due review as the primary,
          // even if a London sentinel is set; the sticky mirrors it.
          if (
            (state.name === "due-only 1" || state.name === "due-only 5") &&
            focusSummary === null
          ) {
            expect(heroLabel).toBe(
              london.value === "" ? "Review due positions" : "Review due lines",
            );
          }
          // Focus summary present always leads with the focus continuation
          // in these states.
          if (focusSummary !== null) {
            expect(heroLabel).toBe("Continue learning");
          }

          const matching = buttons.filter((button) => button.label === heroLabel);
          expect(matching).toHaveLength(2);
          for (const button of matching) button.onClick?.();
          if (heroLabel === "Review due lines" || heroLabel === "Review due positions") {
            expect(onStartReview).toHaveBeenCalledTimes(2);
            expect(onOpenFocusFlow).not.toHaveBeenCalled();
            expect(onStartLearning).not.toHaveBeenCalled();
          } else if (heroLabel === "Start focus flow" || heroLabel === "Continue learning") {
            expect(onOpenFocusFlow).toHaveBeenCalledTimes(2);
            expect(onStartReview).not.toHaveBeenCalled();
            expect(onStartLearning).not.toHaveBeenCalled();
          } else {
            throw new Error(`unexpected primary label ${heroLabel}`);
          }
        }
      }
    }
  });

  it("keeps hero and sticky on Review due lines when a stale London sentinel meets a newly due review", () => {
    const reachableNew = renderScreen({
      progress: allIntroducedNothingDue(),
      london: "root",
      focusSummary: null,
      onOpenFocusFlow: noop,
    });
    expect(reachableNew).toContain("Start focus flow");
    expect(reachableNew).not.toContain("Review due lines");

    buttons.length = 0;
    const staleProgress = allIntroducedNothingDue();
    const firstNonLondon = repertoire.openings.find(
      (opening) => opening.group !== "London System",
    )!;
    staleProgress.cards[firstNonLondon.id].due = TODAY;
    const onOpenFocusFlow = vi.fn();
    const onStartReview = vi.fn();
    const onStartLearning = vi.fn();
    const stale = renderScreen({
      progress: staleProgress,
      london: "root",
      focusSummary: null,
      onOpenFocusFlow,
      onStartReview,
      onStartLearning,
    });
    const labels = primaryLabels(stale);
    expect(labels.hero[0]).toBe("Review due lines");
    expect(labels.sticky).toEqual(["Review due lines"]);
    expect(labels.hero).toContain("Next position");
    expect(stale).toContain(
      "Next position · 1 due to review · 0 learned today (goal 5)",
    );
    expect(stale).toContain("One position at a time");
    expect(stale).not.toContain("Start focus flow");

    const reviewButtons = buttons.filter(
      (button) => button.label === "Review due lines",
    );
    expect(reviewButtons).toHaveLength(2);
    for (const button of reviewButtons) button.onClick?.();
    expect(onStartReview).toHaveBeenCalledTimes(2);
    const londonButtons = buttons.filter(
      (button) => button.label === "Next position",
    );
    expect(londonButtons).toHaveLength(1);
    londonButtons[0].onClick?.();
    expect(onStartLearning).toHaveBeenCalledTimes(1);
    expect(onOpenFocusFlow).not.toHaveBeenCalled();
  });

  it("does not render the generic Next line placeholder twice in the status line", () => {
    const out = renderScreen({
      progress: emptyProgress(),
      onStartLearning: noop,
    });
    expect(out).toContain("Next line · 0 due to review");
    expect(out).not.toContain("Next line: Next line");
  });

  it("uses London review labels only when every due item is a London position", () => {
    buttons.length = 0;
    const allIntroduced = allIntroducedNothingDue();
    allIntroduced.cards["london:root"] = {
      ...newCard("london:root", TODAY),
      due: TODAY,
    };
    const onStartReview = vi.fn();
    const londonOnly = renderScreen({
      progress: allIntroduced,
      london: "",
      onStartReview,
      onOpenFocusFlow: undefined,
    });
    expect(londonOnly.match(/>Review due positions<\/button>/g)?.length).toBe(2);
    const stickyStart = londonOnly.indexOf('aria-label="Today next step"');
    expect(stickyStart).toBeGreaterThan(-1);
    expect(londonOnly.slice(stickyStart)).toContain("Review due positions");
    expect(londonOnly).not.toContain("Review due lines");
    const reviewButtons = buttons.filter(
      (button) => button.label === "Review due positions",
    );
    expect(reviewButtons).toHaveLength(2);
    for (const button of reviewButtons) button.onClick?.();
    expect(onStartReview).toHaveBeenCalledTimes(2);

    buttons.length = 0;
    const mixedProgress = dueOnlyProgress();
    mixedProgress.cards["london:root"] = {
      ...newCard("london:root", TODAY),
      due: TODAY,
    };
    const onMixedReview = vi.fn();
    const mixed = renderScreen({
      progress: mixedProgress,
      london: null,
      onStartReview: onMixedReview,
      onOpenFocusFlow: undefined,
    });
    expect(mixed.match(/>Review due lines<\/button>/g)?.length).toBe(2);
    expect(mixed.slice(mixed.indexOf('aria-label="Today next step"'))).toContain(
      "Review due lines",
    );
    expect(mixed).not.toContain("Review due positions");
    expect(mixed).toContain("One line at a time");
    expect(mixed).not.toContain("One position at a time");
    for (const button of buttons.filter((b) => b.label === "Review due lines")) {
      button.onClick?.();
    }
    expect(onMixedReview).toHaveBeenCalledTimes(2);
  });

  it("shows Next position only for today's London new item and uses London copy", () => {
    buttons.length = 0;
    const onStartLearning = vi.fn();
    const progress = allIntroducedNothingDue();
    const london = renderScreen({
      progress,
      london: "root",
      newLineLimit: 1,
      onStartLearning,
      onOpenFocusFlow: undefined,
    });
    expect(london.match(/>Next position<\/button>/g)?.length).toBe(2);
    expect(london.slice(london.indexOf('aria-label="Today next step"'))).toContain(
      "Next position",
    );
    expect(london).toContain("One position at a time");
    expect(london).not.toContain("already in your rotation");
    expect(london).not.toContain("One line at a time");
    expect(london).not.toContain("Learn next line");
    const learnButtons = buttons.filter(
      (button) => button.label === "Next position",
    );
    expect(learnButtons).toHaveLength(2);
    for (const button of learnButtons) button.onClick?.();
    expect(onStartLearning).toHaveBeenCalledTimes(2);

    const noAllowance = renderScreen({
      progress,
      london: "root",
      newLineLimit: 0,
      onLearnMoreNewLines: noop,
      onOpenFocusFlow: undefined,
    });
    expect(noAllowance).toContain("Learn 5 more");
    expect(noAllowance).not.toContain("already in your rotation");
  });

  it("keeps repertoire labels when mixed learning or non-London due reviews are active", () => {
    const withNewLine = renderScreen({
      progress: emptyProgress(),
      london: null,
      onStartLearning: noop,
      onStartReview: noop,
    });
    expect(withNewLine).toContain("Learn next line");
    expect(withNewLine).not.toContain("Next position");
    expect(withNewLine).toContain(
      "Next line · 0 due to review · 0 learned today (goal 5)",
    );

    const due = renderScreen({
      progress: dueOnlyProgress(),
      london: null,
      onStartLearning: noop,
      onStartReview: noop,
    });
    expect(due).toContain("Review due lines");
    expect(due).not.toContain("Review due positions");
    expect(due).toContain("One line at a time");
    expect(due).not.toContain("One position at a time");

    const mixedDue = dueOnlyProgress();
    mixedDue.cards["london:root"] = {
      ...newCard("london:root", TODAY),
      due: TODAY,
    };
    expect(
      renderScreen({ progress: mixedDue, london: null }),
    ).toContain("One line at a time");
  });
});

describe("TodayScreen review feedback", () => {
  it("shows what a finished review did, and counts reviewed positions today", () => {
    const progress = dueOnlyProgress();
    const [first, second] = repertoire.openings.map((opening) => opening.id);
    progress.reviews = [
      { id: "a", lineId: first, date: TODAY, passed: true, mode: "session", timestamp: `${TODAY}T09:00:00.000Z` },
      { id: "b", lineId: first, date: TODAY, passed: false, mode: "session", timestamp: `${TODAY}T09:01:00.000Z` },
      { id: "c", lineId: second, date: TODAY, passed: true, mode: "session", timestamp: `${TODAY}T09:02:00.000Z` },
      { id: "d", lineId: second, date: TODAY, passed: true, mode: "practice", timestamp: `${TODAY}T09:03:00.000Z` },
      { id: "e", lineId: first, date: "2026-12-20", passed: true, mode: "session", timestamp: "2026-12-20T09:00:00.000Z" },
    ];
    const out = renderScreen({
      progress,
      lastSummary: { total: 3, passed: 2, failed: 1, processed: 3, endedEarly: false, xp: 0 },
    });
    expect(out).toContain("2 reviewed today");
    expect(out).toContain("Review done");
    expect(out).toContain("Reviewed 3 positions: 2 clean, 1 to retry today");
  });

  it("says Review paused when the session ended early and hides reviewed-today at zero", () => {
    const out = renderScreen({
      lastSummary: { total: 8, passed: 1, failed: 0, processed: 1, endedEarly: true, xp: 0 },
    });
    expect(out).toContain("Review paused");
    expect(out).toContain("Reviewed 1 of 8: 1 clean, 0 to retry today");
    expect(out).not.toContain("reviewed today");
  });
});
describe("TodayScreen next step card", () => {
  const step = {
    eyebrow: "Your next step",
    kind: "review" as const,
    headline: "Review 3 due positions",
    reason: "1 is a position you missed lately.",
    button: "Start review",
    action: { type: "review" as const },
  };

  it("shows the headline, reason and one primary button, and hides the duplicate review button", () => {
    const out = renderScreen({ nextStep: step, onNextStepAction: noop });
    expect(out).toContain('data-testid="next-step"');
    expect(out).toContain("Your next step");
    expect(out).toContain("Review 3 due positions");
    expect(out).toContain("1 is a position you missed lately.");
    // The reason has an id the button points at (the test's Button stub drops other attributes).
    expect(out).toContain('id="next-step-reason"');
    expect(out.split("Start review").length - 1).toBe(2); // hero + sticky bar, same action
    expect(out).not.toContain("Review due lines");
  });

  it("keeps today's primary button when there is no step yet (loading or offline)", () => {
    const out = renderScreen({ nextStep: null, onNextStepAction: noop });
    expect(out).not.toContain('data-testid="next-step"');
    expect(out).toContain("Review due lines");
  });

  it("keeps the other action reachable as a secondary button", () => {
    const out = renderScreen({
      london: "london:x-1",
      onStartLearning: noop,
      nextStep: { ...step },
      onNextStepAction: noop,
    });
    expect(out).toContain("Next position");
    expect(out).toContain("Review 3 due positions");
  });

  it("shows chess-piece tier, level, XP progress and daily goal target", () => {
    const fresh = renderScreen();
    expect(fresh).toContain("Pawn · Level 0");
    expect(fresh).toContain("0 XP");
    expect(fresh).toContain("120 XP to Level 1");
    expect(fresh).toContain("Training progress, not a chess rating.");

    const progress = dueOnlyProgress();
    const rewards = emptyRewards();
    rewards.xp = 2_616;
    rewards.xpBySource = { ...rewards.xpBySource, position: 2_616 };
    progress.rewards = rewards;
    const out = renderScreen({ progress });
    expect(out).toContain("Knight · Level 5");
    expect(out).toContain("2616 XP");
    expect(out).toContain("1232 XP to Level 6");
  });
});