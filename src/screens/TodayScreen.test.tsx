import { readFileSync } from "node:fs";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { repertoire } from "../data";
import { parseLondonContent } from "../lib/londonContent";
import { syncLondon } from "../lib/londonSync";
import type { DailyPlan } from "../lib/plan";
import { emptyProgress } from "../lib/progress";
import { newCard } from "../lib/srs";
import type { ProgressData } from "../lib/types";
import { initialTodayUi, TodayScreen } from "./TodayScreen";

const londonContent = parseLondonContent(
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
      onShowLine={noop}
      onReviewGame={noop}
      newLineLimit={5}
      onCheckpointAttempt={noop}
      onStartReview={noop}
      onOpenFocusFlow={noop}
      focusSummary={null}
      {...overrides}
    />,
  );
}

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
    expect(stale).toContain("One London position at a time");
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
    expect(mixed).not.toContain("One London position at a time");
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
    expect(london).toContain("One London position at a time");
    expect(london).toContain("Every repertoire line is already in your rotation.");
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
    expect(noAllowance).toContain("Every repertoire line is already in your rotation.");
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
    expect(due).not.toContain("One London position at a time");

    const mixedDue = dueOnlyProgress();
    mixedDue.cards["london:root"] = {
      ...newCard("london:root", TODAY),
      due: TODAY,
    };
    expect(
      renderScreen({ progress: mixedDue, london: null }),
    ).toContain("One line at a time");
  });

  it("derives Today hero/sticky London sentinels end to end from syncLondon and App state", async () => {
    const nonLondon = repertoire.openings.filter(
      (opening) => opening.group !== "London System",
    );
    const base = () => {
      const progress = emptyProgress();
      for (const opening of nonLondon) {
        progress.cards[opening.id] = {
          ...newCard(opening.id, TODAY),
          due: "2099-01-01",
        };
      }
      return progress;
    };
    const farLondon = Object.keys(londonContent.tree.nodes).find(
      (id) => id !== londonContent.tree.root,
    )!;
    const withLondon = () => {
      const progress = base();
      progress.cards[`london:${farLondon}`] = {
        ...newCard(`london:${farLondon}`, TODAY),
        due: "2099-01-01",
      };
      return progress;
    };
    const run = async (progress: ProgressData) => {
      const result = await syncLondon(progress, TODAY, {
        load: async () => ({ ok: true as const, content: londonContent }),
        save: async () => {},
      });
      // App stores result.info.l directly as londonToday and passes it as TodayScreen london.
      const londonToday = result.info.l;
      return {
        info: result.info,
        out: renderScreen({
          progress: result.progress,
          london: londonToday,
          newLineLimit: 5,
          onStartLearning: noop,
          onStartReview: noop,
          onLearnMoreNewLines: noop,
          onOpenFocusFlow: undefined,
        }),
      };
    };

    const newResult = await run(withLondon());
    expect(newResult.info).toMatchObject({
      t: londonContent.tree.root,
      a: false,
      l: londonContent.tree.root,
    });
    expect(newResult.out.match(/>Next position<\/button>/g)?.length).toBe(2);
    expect(newResult.out.slice(newResult.out.indexOf('aria-label="Today next step"'))).toContain(
      "Next position",
    );

    const dueProgress = withLondon();
    dueProgress.cards["london:root"] = {
      ...newCard("london:root", TODAY),
      due: TODAY,
    };
    const dueResult = await run(dueProgress);
    expect(dueResult.info).toMatchObject({ t: null, a: true, l: "" });
    expect(dueResult.out.match(/>Review due positions<\/button>/g)?.length).toBe(2);
    expect(dueResult.out.slice(dueResult.out.indexOf('aria-label="Today next step"'))).toContain(
      "Review due positions",
    );

    const mixedProgress = withLondon();
    mixedProgress.cards["london:root"] = {
      ...newCard("london:root", TODAY),
      due: TODAY,
    };
    mixedProgress.cards[nonLondon[0].id].due = TODAY;
    const mixedResult = await run(mixedProgress);
    expect(mixedResult.info).toMatchObject({ t: null, a: false, l: null });
    expect(mixedResult.out.match(/>Review due lines<\/button>/g)?.length).toBe(2);
    expect(mixedResult.out.slice(mixedResult.out.indexOf('aria-label="Today next step"'))).toContain(
      "Review due lines",
    );
    expect(mixedResult.out).not.toContain("Review due positions");

    const nothingProgress = base();
    for (const id of Object.keys(londonContent.tree.nodes)) {
      nothingProgress.cards[`london:${id}`] = {
        ...newCard(`london:${id}`, TODAY),
        due: "2099-01-01",
      };
    }
    const nothingResult = await run(nothingProgress);
    expect(nothingResult.info).toMatchObject({ t: null, a: false, l: null });
    expect(nothingResult.out).toContain("All caught up");
    expect(nothingResult.out).not.toContain("Next position");
    expect(nothingResult.out).not.toContain("Review due positions");
  });
});
