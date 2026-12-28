// Pure view-model helpers for the Today tab. Kept separate from the React
// components so the layout decisions can be unit tested.

import type { Tab } from "./BottomTabs";
import type { DrillPhase } from "../lib/drillSession";
import type { PuzzleFocusFilter } from "../lib/puzzleContent";
import type { BandId } from "../lib/types";

/** Training-player layout signal reported to App: solver keeps `.puzzle-player`, one-screen drops pb-6. */
export type BoardPlayerMode = "none" | "solver" | "oneScreen";

export interface PendingScroll {
  tab: Tab;
  sourceLineId?: string;
  scrollY?: number;
  rowId?: string;
}

export interface OpeningsUiState {
  query: string;
  selectedColor: "white" | "black";
  expandedFamilies: Record<string, boolean>;
}

export const initialOpeningsUi: OpeningsUiState = {
  query: "",
  selectedColor: "white",
  expandedFamilies: {},
};

export interface PuzzlesUiState {
  mode: "puzzles" | "my-games";
  band: BandId | null;
  focus: PuzzleFocusFilter | null;
  visibleCount: number;
}

export const INITIAL_PUZZLES_VISIBLE = 10;

export const initialPuzzlesUi: PuzzlesUiState = {
  mode: "puzzles",
  band: null,
  focus: null,
  visibleCount: INITIAL_PUZZLES_VISIBLE,
};

export type ViewTabInput =
  | { kind: "tabs"; tab: Tab }
  | { kind: "learn"; returnTo: LearnReturnTo }
  | { kind: "drill"; returnTo: LearnReturnTo }
  | { kind: "london"; returnTo: Tab }
  | { kind: "review" }
  | { kind: "plan"; returnTab: Tab }
  | { kind: "focus"; returnTab: Tab };

export function tabForView(view: ViewTabInput): Tab {
  if (view.kind === "tabs") return view.tab;
  if (view.kind === "review") return "today";
  if (view.kind === "learn" || view.kind === "drill") {
    return view.returnTo === "path" ? "today" : view.returnTo;
  }
  if (view.kind === "london") return view.returnTo;
  return view.returnTab;
}

/** Shared navigation labels (single copy across entry and lazy screens). */
export const BACK_TO_PATH = "Back to path";
export const CONTINUE_NEXT_STEP = "Continue to next step";

export type DrillResultRole =
  | "done"
  | "retry"
  | "exit"
  | "continue"
  | "finish"
  | "walkthrough";

export interface DrillResultAction {
  label: string;
  role: DrillResultRole;
}

export interface DrillResultLabels {
  primary: DrillResultAction;
  secondary?: DrillResultAction;
}

export interface DrillResultInput {
  session: boolean;
  passed: boolean;
  hasNext: boolean;
  doneLabel?: string;
  exitLabel?: string;
}

/**
 * Result-row actions after a drill line. A miss (passed=false) never offers
 * Next line/Finish review: it offers Drill this line again + Walk through again.
 * A clean session continues/finishes, a clean Focus drill continues or exits,
 * and a clean solo drill keeps Done + Drill again.
 */
export function drillResultLabels({
  session,
  passed,
  hasNext,
  doneLabel,
  exitLabel,
}: DrillResultInput): DrillResultLabels {
  const pair = (
    primary: DrillResultAction,
    secondary?: DrillResultAction,
  ): DrillResultLabels =>
    secondary && secondary.label !== primary.label
      ? { primary, secondary }
      : { primary };
  if (!passed) {
    return pair(
      { label: "Drill this line again", role: "retry" },
      { label: "Walk through again", role: "walkthrough" },
    );
  }
  if (session) {
    return pair(
      hasNext
        ? { label: "Next line", role: "continue" }
        : { label: "Finish review", role: "finish" },
      { label: exitLabel ?? "End session", role: "exit" },
    );
  }
  if (exitLabel === undefined) {
    return pair(
      { label: doneLabel ?? "Done", role: "done" },
      { label: "Drill again", role: "retry" },
    );
  }
  if (hasNext) {
    return pair(
      { label: doneLabel ?? CONTINUE_NEXT_STEP, role: "continue" },
      { label: exitLabel, role: "exit" },
    );
  }
  return { primary: { label: exitLabel, role: "exit" } };
}

export interface DrillStatusLine {
  text: string;
  tone: "muted" | "warning";
}

/** One-line status under the drill board; null leaves the slot calm/empty. */
export function drillStatusLine(input: {
  phase: DrillPhase;
  cursor: number;
  complete: boolean;
  lastOpponentMove?: string | null;
  replayMove?: number;
  replayTo?: number;
  retryExpected?: { san: string; from: string; to: string } | null;
  retryFeedback?: string | null;
  notice?: string | null;
}): DrillStatusLine | null {
  const {
    phase,
    complete,
    lastOpponentMove,
    replayMove,
    replayTo,
    retryExpected,
    retryFeedback,
    notice,
  } = input;
  if (phase === "result") return null;
  if (phase === "replay") {
    const to = Math.max(1, replayTo ?? 1);
    const from = Math.min(Math.max(1, replayMove ?? 1), to);
    return { text: `Replaying… ${from} of ${to}`, tone: "muted" };
  }
  if (phase === "retry") {
    if (!retryExpected) return null;
    return {
      text:
        retryFeedback ??
        `Play ${retryExpected.san} (${retryExpected.from} → ${retryExpected.to})`,
      tone: "warning",
    };
  }
  if (notice) return { text: notice, tone: "warning" };
  if (complete) return { text: "This line has no moves.", tone: "muted" };
  if (lastOpponentMove) {
    return { text: `Opponent played ${lastOpponentMove}.`, tone: "muted" };
  }
  return null;
}

export interface DrillProgressBar {
  value: number;
  max: number;
  label: string;
}

/** Header progress bar values for solo drill (user moves) and review sessions (line index). */
export function drillProgressBar(input: {
  session?: { index: number; total: number } | null;
  played: number;
  total: number;
  completed?: boolean;
}): DrillProgressBar {
  const { session, played, total, completed = false } = input;
  if (session && session.total > 0) {
    return {
      value: Math.min(session.index + (completed ? 1 : 0), session.total),
      max: session.total,
      label: `Review session progress, line ${session.index + 1} of ${
        session.total
      }, move ${played} of ${Math.max(1, total)}`,
    };
  }
  return {
    value: played,
    max: Math.max(1, total),
    label:
      total > 0
        ? `Drill progress, move ${played} of ${total}`
        : "Drill progress",
  };
}

export type OpeningCardActionName = "onNext" | "onExit" | "onShowLine";

export interface OpeningCardAction {
  label: string;
  variant: "primary" | "secondary";
  action: OpeningCardActionName;
}

export interface OpeningCardActionsInput {
  passed: boolean;
  isLast: boolean;
  hasLine: boolean;
  hasNext: boolean;
  exitLabel?: string;
  nextLabel?: string;
}

/**
 * Actions for an opening-card result: passed cards advance (with exit when it
 * differs), a failed last card exits plus the line link, and a failed card
 * with a next card advances plus the line link.
 */
export function openingCardActions({
  passed,
  isLast,
  hasLine,
  hasNext,
  exitLabel = "Back",
  nextLabel = "Next card",
}: OpeningCardActionsInput): OpeningCardAction[] {
  const exitAction: OpeningCardAction = {
    label: exitLabel,
    variant: "primary",
    action: "onExit",
  };
  const showLineAction: OpeningCardAction = {
    label: "Show me this line",
    variant: "secondary",
    action: "onShowLine",
  };
  const nextAction: OpeningCardAction = {
    label: nextLabel,
    variant: "primary",
    action: "onNext",
  };
  if (passed) {
    if (!hasNext) return [exitAction];
    return nextLabel === exitLabel
      ? [nextAction]
      : [nextAction, { label: exitLabel, variant: "secondary", action: "onExit" }];
  }
  if (!isLast && hasNext) {
    return hasLine ? [nextAction, showLineAction] : [nextAction];
  }
  return hasLine ? [exitAction, showLineAction] : [exitAction];
}

export interface GamesSummaryInput {
  gameCount: number;
  reviewCount: number;
  running: boolean;
  percent: number;
  hasUsername: boolean;
}

/** One-line summary shown on the collapsed "Your Chess.com games" row. */
export function gamesSummaryLine({
  gameCount,
  reviewCount,
  running,
  percent,
  hasUsername,
}: GamesSummaryInput): string {
  if (running) {
    return `Analysing… ${Math.round(percent)}%`;
  }
  if (gameCount > 0) {
    return `${gameCount} analysed · ${reviewCount} ${
      reviewCount === 1 ? "review" : "reviews"
    }`;
  }
  return hasUsername ? "No games evaluated yet" : "No username saved yet";
}

export type FocusFlowLabel = "Start focus flow" | "Continue learning";

/** Label for the guided Focus flow action, shared by the hero and its secondary row. */
export function focusFlowLabel(hasFocusSummary: boolean): FocusFlowLabel {
  return hasFocusSummary ? "Continue learning" : "Start focus flow";
}

export type LearnReturnTo = "openings" | "today" | "puzzles" | "path";

const LEARN_BACK_LABELS: Record<LearnReturnTo, string> = {
  openings: "Openings",
  today: "Back to Today",
  puzzles: "Back to puzzles",
  path: BACK_TO_PATH,
};

export function learnBackLabel(returnTo: LearnReturnTo): string {
  return LEARN_BACK_LABELS[returnTo];
}

export interface ShowLineContext {
  returnTo?: LearnReturnTo;
  openingSession?: { ids: string[]; index: number } | null;
  cardId?: string | null;
}

export interface SessionSummary {
  total: number;
  passed: number;
  failed: number;
  processed: number;
  endedEarly: boolean;
  xp: number;
}

export interface ReviewSessionState {
  kind: "learn" | "review";
  queue: string[];
  /** How many queued positions are done (kept equal to `done.length`). */
  index: number;
  /** Queued positions already graded. Positions are practised in branch order, not queue order. */
  done?: string[];
  passed: number;
  failed: number;
  xp: number;
}

export function recordSessionGrade<T extends ReviewSessionState>(
  session: T,
  lineId: string,
  passed: boolean,
  xpGained: number,
  advance = false,
): T {
  const done = session.done ?? [];
  // A queued position counts once, in whatever order it is practised.
  if (advance && (!session.queue.includes(lineId) || done.includes(lineId))) return session;
  return {
    ...session,
    passed: session.passed + +passed,
    failed: session.failed + +!passed,
    xp: session.xp + xpGained,
    ...(advance ? { done: [...done, lineId], index: done.length + 1 } : {}),
  };
}

export function summarizeSession(
  session: Pick<ReviewSessionState, "queue" | "passed" | "failed" | "xp">,
  endedEarly: boolean,
): SessionSummary {
  return {
    total: session.queue.length,
    passed: session.passed,
    failed: session.failed,
    processed: session.passed + session.failed,
    endedEarly,
    xp: session.xp,
  };
}

/** Queued positions not graded yet, in queue order. */
export function pendingQueue(session: Pick<ReviewSessionState, "queue" | "done">): string[] {
  const done = new Set(session.done ?? []);
  return session.queue.filter((id) => !done.has(id));
}

export type SessionExitOutcome =
  | { nextLineId: string }
  | { endedEarly: boolean };

/** London review items advance to the next queued line; drill keeps ended-early. */
export function sessionExitOutcome(
  session: Pick<ReviewSessionState, "queue" | "index" | "done">,
  viewKind: string,
  londonNodeId?: string,
  cardPrefix = "london",
): SessionExitOutcome {
  if (viewKind !== "london") return { endedEarly: true };
  const next = pendingQueue(session)[0];
  if (next && next !== `${cardPrefix}:${londonNodeId}`) return { nextLineId: next };
  return { endedEarly: Boolean(next) };
}

export function formatSessionSummary(summary: SessionSummary): string {
  const scope = summary.endedEarly
    ? `${summary.processed} of ${summary.total}`
    : `${summary.total} ${summary.total === 1 ? "position" : "positions"}`;
  const xp = summary.xp > 0 ? ` · +${summary.xp} XP` : "";
  return `Reviewed ${scope}: ${summary.passed} clean, ${summary.failed} to retry today${xp}`;
}

export interface LastSetSummary {
  total: number;
  solvedFirstTry: number;
  attempted: number;
  endedEarly: boolean;
}

export function sessionDoneLine(
  kind: "puzzle" | "card",
  done: number,
  total: number,
  xp: number,
  completed: boolean,
  hadFailure = false,
): string {
  const what = `due ${kind === "puzzle" ? "personal puzzles" : "opening cards"} ${
    !completed
      ? "attempted"
      : hadFailure
        ? "completed"
        : kind === "puzzle"
          ? "solved"
          : "done"
  }`;
  const xpSuffix = xp > 0 ? ` · +${xp} XP` : "";
  return `${done} of ${total} ${what}${xpSuffix}`;
}

export type PrimaryAction =
  | { kind: "focus"; label: FocusFlowLabel }
  | { kind: "learn"; label: "Learn next line" | "Next position" }
  | { kind: "review"; label: "Review due lines" | "Review due positions" }
  | { kind: "none"; label: "" };

/**
 * The single filled primary action for the Today hero: the guided Focus flow
 * wins, then the next new line, then due-only review so a pinned primary always
 * exists while there is work to do.
 */
export function pickPrimaryAction(input: {
  hasFocusFlow: boolean;
  hasFocusSummary: boolean;
  hasUnintroduced?: boolean;
  hasDue?: boolean;
  londonNext?: boolean;
  londonDue?: boolean;
}): PrimaryAction {
  if (input.hasFocusFlow && (input.hasUnintroduced || input.hasFocusSummary)) {
    return {
      kind: "focus",
      label: focusFlowLabel(input.hasFocusSummary),
    };
  }
  if (input.hasUnintroduced) {
    return {
      kind: "learn",
      label: input.londonNext ? "Next position" : "Learn next line",
    };
  }
  if (input.hasDue) {
    return {
      kind: "review",
      label: input.londonDue ? "Review due positions" : "Review due lines",
    };
  }
  if (input.hasFocusFlow) {
    return { kind: "focus", label: focusFlowLabel(false) };
  }
  return { kind: "none", label: "" };
}

/** Status line at the top of the "Up next" hero. */
export function upNextStatusLine(input: {
  nextLineName: string | null;
  nextLineIsGeneric?: boolean;
  nextLondon?: boolean;
  dueCount: number;
  learnedToday: number;
  goal: number;
  /** Positions reviewed today; shown only when above zero. */
  reviewedToday?: number;
}): string {
  const {
    nextLineName,
    nextLineIsGeneric = false,
    nextLondon = false,
    dueCount,
    learnedToday,
    goal,
    reviewedToday = 0,
  } = input;
  const next = nextLondon
    ? "Next position"
    : nextLineIsGeneric
      ? "Next line"
      : nextLineName
        ? `Next line: ${nextLineName}`
        : "No new line left";
  const reviewed = reviewedToday > 0 ? ` · ${reviewedToday} reviewed today` : "";
  return `${next} · ${dueCount} due to review${reviewed} · ${learnedToday} learned today (goal ${goal})`;
}

/** Summary line on the collapsed "From your games" row. */
export function fromGamesSummary(
  duePersonal: number,
  dueCards: number,
): string {
  return `${duePersonal} personal ${
    duePersonal === 1 ? "puzzle" : "puzzles"
  } due · ${dueCards} opening ${dueCards === 1 ? "card" : "cards"} due`;
}

/** Expectation-setting summary on the collapsed "More for today" row. */
export function moreSummary(input: {
  hasPlan: boolean;
  checkpointCount: number;
  hasMyPlan: boolean;
  hasPlanNotes: boolean;
}): string {
  const parts: string[] = [];
  if (input.hasPlan) {
    parts.push(`Checkpoints (${input.checkpointCount})`);
  }
  if (input.hasMyPlan) {
    parts.push("My plan");
  }
  if (input.hasPlanNotes) {
    parts.push("Plan notes");
  }
  parts.push("Repertoire");
  return parts.join(" · ");
}
