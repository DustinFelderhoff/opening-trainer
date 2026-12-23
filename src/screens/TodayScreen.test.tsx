import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { repertoire } from "../data";
import { emptyProgress } from "../lib/progress";
import { newCard } from "../lib/srs";
import type { ProgressData } from "../lib/types";
import { initialTodayUi, TodayScreen } from "./TodayScreen";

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

  it("does not render the generic Next line placeholder twice in the status line", () => {
    const out = renderScreen({
      progress: emptyProgress(),
      onStartLearning: noop,
    });
    expect(out).toContain("Next line · 0 due to review");
    expect(out).not.toContain("Next line: Next line");
  });

  it("uses London hero labels for next position and due positions only when London is the step", () => {
    buttons.length = 0;
    const progress = emptyProgress();
    progress.cards["london:root"] = {
      ...newCard("london:root", TODAY),
      due: TODAY,
    };
    progress.introduced["london:root"] = TODAY;
    const out = renderScreen({
      progress,
      londonNext: true,
      newLineLimit: 1,
      onStartLearning: noop,
      onStartReview: noop,
      onLearnMoreNewLines: noop,
    });
    expect(out).toContain("Next London position");
    expect(out).toContain("Review due positions");
    expect(out).not.toContain("Learn next line");
    expect(out).not.toContain("Review due lines");
    expect(out).toContain("Learn 5 more");
  });
});
