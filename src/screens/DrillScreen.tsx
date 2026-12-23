import { useEffect, useRef, useState } from "react";
import {
  ChessBoard,
  type AttemptOutcome,
  type BoardArrow,
  type BoardMarker,
} from "../components/ChessBoard";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  HintIcon,
} from "../components/Icons";
import {
  Button,
  PracticeShell,
  type CoachBubbleProps,
} from "../components/ui";
import {
  drillProgressBar,
  drillResultLabels,
  drillStatusLine,
  type DrillResultAction,
} from "../components/todayModel";
import { sideToMoveName } from "../lib/chessText";
import {
  createDrill,
  expectedMove,
  fenAfterMoves,
  isOwnPieceAt,
  isUserTurn,
  playUserMove,
  retryMissedMove,
  userMoveProgress,
  type DrillState,
  type ExpectedMove,
} from "../lib/drill";
import {
  MISS_REPLAY_MS,
  advanceReplay,
  drillMissTitle,
  drillResultSummary,
  onWrongMove,
  replayFenIndex,
  shouldGradeDrillResult,
  startDrill,
  startRetry,
  startWalkthrough,
  type DrillResultSummary,
  type DrillSessionView,
} from "../lib/drillSession";
import { formatMoveLabel } from "../lib/moveText";
import type { OpeningLine } from "../lib/types";

export interface DrillSessionInfo {
  /** Zero-based position of this line in the session queue. */
  index: number;
  total: number;
  /** Overrides whether a clean result offers Next line (learn sessions). */
  hasNext?: boolean;
}

export interface GradeOutcome {
  xpGained: number;
  masteryBonus: boolean;
  bestInterval: number | null;
  intervalAfterDays: number;
  unlockedBadgeIds: string[];
}

interface DrillScreenProps {
  line: OpeningLine;
  session?: DrillSessionInfo | null;
  backLabel?: string;
  doneLabel?: string;
  exitLabel?: string;
  onExit: () => void;
  onGrade: (passed: boolean) => GradeOutcome | null | void;
  onContinue: () => void;
  onDone: () => void;
}

const ILLEGAL_MOVE = "That move isn't legal — try again.";

export function DrillScreen({
  line,
  session = null,
  backLabel,
  doneLabel,
  exitLabel,
  onExit,
  onGrade,
  onContinue,
  onDone,
}: DrillScreenProps) {
  const [drill, setDrill] = useState<DrillState>(() => createDrill(line, line.color));
  const drillRef = useRef(drill);
  const [flow, setFlow] = useState<DrillSessionView>(() => startDrill());
  const flowRef = useRef(flow);
  const [notice, setNotice] = useState<string | null>(null);
  const [retryFeedback, setRetryFeedback] = useState<{
    text: string;
    announcement: string;
  } | null>(null);
  const [result, setResult] = useState<DrillResultSummary | null>(null);
  const missPlyRef = useRef<number | null>(null);
  const [gradeOutcome, setGradeOutcome] = useState<GradeOutcome | null>(null);
  const gradedRef = useRef(false);
  const onGradeRef = useRef(onGrade);
  onGradeRef.current = onGrade;
  const [browsePly, setBrowsePly] = useState<number | null>(null);
  const [hint, setHint] = useState<ExpectedMove | null>(null);
  const hintPlyRef = useRef<number | null>(null);

  const updateFlow = (next: DrillSessionView) => {
    flowRef.current = next;
    setFlow(next);
  };

  // Grade exactly once when the first line-complete panel appears.
  useEffect(() => {
    if (result && shouldGradeDrillResult(gradedRef.current, result)) {
      gradedRef.current = true;
      const outcome = onGradeRef.current(result.passed);
      if (outcome) {
        setGradeOutcome(outcome);
      }
    }
  }, [result]);

  // Replay ticks (miss replay and full walkthrough) while in the replay phase.
  useEffect(() => {
    if (flow.phase !== "replay") return;
    const timer = window.setTimeout(() => {
      const next = advanceReplay(flowRef.current, drillRef.current);
      updateFlow(next);
      if (next.phase === "retry") setRetryFeedback(null);
    }, MISS_REPLAY_MS);
    return () => window.clearTimeout(timer);
  }, [flow]);

  const resetForRetry = () => {
    const retried = startRetry(drillRef.current);
    drillRef.current = retried.drill;
    setDrill(retried.drill);
    updateFlow(retried.view);
    setResult(null);
    missPlyRef.current = null;
    hintPlyRef.current = null;
    setGradeOutcome(null);
    setRetryFeedback(null);
    setHint(null);
    setBrowsePly(null);
    setNotice(null);
    // gradedRef stays true: retries are ungraded and earn no XP.
  };

  const completeLine = (state: DrillState, missPly: number | null) => {
    const outcome = drillResultSummary(state, missPly);
    setResult(outcome);
    updateFlow({ ...startDrill(), phase: "result" });
  };

  const startWalkthroughReplay = () => {
    updateFlow(startWalkthrough(flowRef.current, line, result));
    setRetryFeedback(null);
  };

  const attemptMove = (from: string, to: string): AttemptOutcome => {
    if (browsePly !== null) {
      return "ignored";
    }
    const currentFlow = flowRef.current;
    if (currentFlow.phase === "replay" || currentFlow.phase === "result") {
      return "ignored";
    }
    const state = drillRef.current;
    if (!isUserTurn(state)) {
      return "ignored";
    }
    // Clicking/dropping onto another of the user's pieces only changes the selection.
    if (isOwnPieceAt(state, to)) {
      return "ignored";
    }

    if (currentFlow.phase === "retry") {
      const moveResult = retryMissedMove(state, { from, to });
      if (moveResult.correct) {
        drillRef.current = moveResult.state;
        setDrill(moveResult.state);
        setRetryFeedback(null);
        setNotice(null);
        updateFlow(startDrill());
        if (moveResult.lineComplete) {
          completeLine(
            moveResult.state,
            currentFlow.missPly ?? missPlyRef.current,
          );
        }
        return "correct";
      }
      const san = currentFlow.retryExpected?.san ?? moveResult.expectedSan ?? "the line move";
      if (moveResult.illegal) {
        setRetryFeedback({ text: ILLEGAL_MOVE, announcement: ILLEGAL_MOVE });
        return "ignored";
      }
      setRetryFeedback({
        text: `Not quite — play ${san}.`,
        announcement: `Not quite. Play ${san}.`,
      });
      return "wrong";
    }

    const moveResult = playUserMove(state, { from, to });

    if (moveResult.correct) {
      drillRef.current = moveResult.state;
      setDrill(moveResult.state);
      setHint(null);
      setBrowsePly(null);
      setNotice(null);
      if (moveResult.lineComplete) {
        completeLine(moveResult.state, missPlyRef.current);
      }
      return "correct";
    }

    if (moveResult.illegal) {
      setNotice(ILLEGAL_MOVE);
      return "ignored";
    }

    // Legal wrong move: increment mistakes (playUserMove), then replay to the miss.
    // A ply that already paid its hint mistake keeps exactly one mistake.
    const wrongState =
      hintPlyRef.current === state.cursor
        ? { ...moveResult.state, mistakes: state.mistakes }
        : moveResult.state;
    drillRef.current = wrongState;
    setDrill(wrongState);
    setRetryFeedback(null);
    setHint(null);
    setBrowsePly(null);
    const missFlow = onWrongMove(currentFlow, wrongState);
    if (missFlow.missPly !== null) {
      missPlyRef.current = missPlyRef.current ?? missFlow.missPly;
    }
    updateFlow(missFlow);
    return "wrong";
  };

  const isBrowsing = browsePly !== null;
  const fen = fenAfterMoves(
    line.moves,
    isBrowsing ? browsePly : replayFenIndex(flow, drill),
  );
  const progress = userMoveProgress(drill);
  const bar = drillProgressBar({
    session,
    played: progress.played,
    total: progress.total,
    completed: Boolean(result),
  });
  const retryExpected = flow.phase === "retry" ? flow.retryExpected : null;
  const activeHint = isBrowsing ? null : hint;
  const guideMove = retryExpected ?? activeHint;
  const markers: BoardMarker[] = guideMove
    ? [
        { square: guideMove.from, kind: "danger" },
        { square: guideMove.to, kind: "target" },
      ]
    : [];
  const arrows: BoardArrow[] = guideMove
    ? [{ from: guideMove.from, to: guideMove.to, kind: "warning" }]
    : [];

  const playerName = line.color === "white" ? "White" : "Black";
  const sideToMove = sideToMoveName(fen);
  const lastMovePlayed =
    drill.cursor > 0
      ? formatMoveLabel(drill.cursor - 1, drill.moves[drill.cursor - 1])
      : null;
  const boardLabel = `Chessboard for ${line.name}. ${sideToMove} to move. ${
    lastMovePlayed ? `Last move ${lastMovePlayed}.` : "Starting position."
  }`;
  const boardPrefix = `Drill mode. You play ${playerName}. `;
  const boardDescription =
    flow.phase === "replay"
      ? `${boardPrefix}Replaying the line${
          flow.missPly !== null ? " to the missed move" : ""
        }.`
      : flow.phase === "retry" && flow.retryExpected
        ? `${boardPrefix}Your missed move: play ${flow.retryExpected.san}.`
        : `${boardPrefix}${
            isBrowsing
              ? `Reviewing move ${browsePly} of ${drill.cursor}. `
              : ""
          }${
            activeHint
              ? `Hint shown: play ${activeHint.san} (${activeHint.from} to ${activeHint.to}). `
              : ""
          }${sideToMove} to move.`;

  const browseLabel =
    isBrowsing && browsePly > 0
      ? formatMoveLabel(browsePly - 1, line.moves[browsePly - 1])
      : null;
  const browseText = isBrowsing
    ? browseLabel
      ? `Reviewing ${browseLabel}.`
      : "Starting position."
    : null;

  const drilling = flow.phase === "drilling";
  const resultPhase = flow.phase === "result" && result ? result : null;
  const mistakeWord = resultPhase?.mistakes === 1 ? "mistake" : "mistakes";

  const status = drillStatusLine({
    phase: flow.phase,
    cursor: drill.cursor,
    complete: drill.complete,
    lastOpponentMove: drill.lastOpponentMove,
    replayMove: Math.min(flow.replayPly + 1, Math.max(1, flow.replayTo)),
    replayTo: flow.replayTo,
    retryExpected,
    retryFeedback: retryFeedback?.text ?? null,
    notice,
  });

  let announcement = status?.text ?? "Your move.";
  if (resultPhase) {
    announcement = `${
      resultPhase.passed
        ? "Line complete — clean sheet."
        : `Line complete with ${resultPhase.mistakes} ${mistakeWord}.`
    }${
      gradeOutcome && gradeOutcome.xpGained > 0
        ? ` +${gradeOutcome.xpGained} XP${
            gradeOutcome.masteryBonus ? " · Mastered" : ""
          }.`
        : ""
    }`;
  } else if (flow.phase === "replay") {
    announcement =
      flow.replayReturn === "retry" && flow.missPly !== null
        ? `Missed move ${flow.missPly + 1}. Watching the line from move 1.`
        : "Watching the line from move 1.";
  } else if (flow.phase === "retry" && flow.retryExpected) {
    const expected = flow.retryExpected;
    announcement =
      retryFeedback?.announcement ??
      `Now play ${expected.san}. From ${expected.from} to ${expected.to}.`;
  } else if (isBrowsing) {
    announcement = `Reviewing ${browseLabel ?? "start"}.`;
  } else if (activeHint) {
    announcement = `Hint. Play ${activeHint.san}. From ${activeHint.from} to ${activeHint.to}.`;
  }

  const canHint =
    drilling &&
    !isBrowsing &&
    isUserTurn(drill) &&
    hint === null &&
    expectedMove(drill) !== null;
  const canBack = drilling && (browsePly ?? drill.cursor) > 0;
  const canForward = drilling && isBrowsing;

  const handleHint = () => {
    const state = drillRef.current;
    const exp = expectedMove(state);
    if (!canHint || !exp) return;
    setHint(exp);
    if (hintPlyRef.current !== state.cursor) {
      hintPlyRef.current = state.cursor;
      missPlyRef.current ??= state.cursor;
      const next = { ...state, mistakes: state.mistakes + 1 };
      drillRef.current = next;
      setDrill(next);
    }
  };

  const handleBack = () => {
    setNotice(null);
    setHint(null);
    setBrowsePly(Math.max(0, (browsePly ?? drill.cursor) - 1));
  };

  const handleForward = () => {
    setNotice(null);
    const next = (browsePly ?? 0) + 1;
    setBrowsePly(next >= drill.cursor ? null : next);
  };

  const isSession = Boolean(session);
  const headerBack = isSession
    ? (exitLabel ?? "End session")
    : (backLabel ?? "Openings");
  const hasNext = session
    ? (session.hasNext ?? session.index + 1 < session.total)
    : exitLabel !== undefined &&
      doneLabel !== undefined &&
      doneLabel !== exitLabel;
  const resultActions =
    resultPhase &&
    drillResultLabels({
      session: isSession,
      passed: resultPhase.passed,
      hasNext,
      doneLabel,
      exitLabel,
    });
  const runAction = (action: DrillResultAction) => {
    if (action.role === "retry") {
      resetForRetry();
    } else if (action.role === "walkthrough") {
      startWalkthroughReplay();
    } else if (action.role === "exit") {
      onExit();
    } else if (isSession) {
      onContinue();
    } else {
      onDone();
    }
  };

  const passed = resultPhase?.passed;
  const coach: CoachBubbleProps = resultPhase
    ? {
        heading: passed
          ? "Passed — clean line!"
          : drillMissTitle(resultPhase.missPly),
        tone: passed ? "success" : "warning",
        children: passed
          ? "Next review further out."
          : `You made ${resultPhase.mistakes} ${mistakeWord}. Drill this line again to lock it in.`,
        note:
          passed && gradeOutcome
            ? gradeOutcome.xpGained > 0
              ? {
                  text: `+${gradeOutcome.xpGained} XP${
                    gradeOutcome.masteryBonus ? " · Mastered" : ""
                  }`,
                  tone: "success",
                }
              : session
                ? {
                    text: `Best ${gradeOutcome.bestInterval ?? 0}d · next ${gradeOutcome.intervalAfterDays}d`,
                    tone: "muted",
                  }
                : undefined
            : undefined,
      }
    : {
        heading: `${sideToMove} to move`,
        side: sideToMove === "White" ? "white" : "black",
        tone: browseText
          ? "muted"
          : activeHint
            ? "warning"
            : (status?.tone ?? "muted"),
        children:
          browseText ??
          (activeHint
            ? `Play ${activeHint.san} (${activeHint.from} → ${activeHint.to})`
            : status?.text),
      };

  return (
    <div className="player-screen">
      <p
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {announcement}
      </p>
      <PracticeShell
        back={{ label: headerBack, onClick: onExit }}
        title={line.name}
        coach={coach}
        meter={bar}
        actionColumns={resultActions ? 2 : 3}
        actions={
          resultActions ? (
            [resultActions.primary, resultActions.secondary].map((action, index) =>
              action ? (
                <Button
                  key={action.role}
                  variant={index ? "secondary" : "primary"}
                  block
                  className={
                    !index && !resultActions.secondary ? "col-span-2" : "px-2!"
                  }
                  onClick={() => runAction(action)}
                >
                  {action.label}
                </Button>
              ) : null,
            )
          ) : (
            (
              [
                ["Hint", HintIcon, canHint, handleHint],
                ["Back", ChevronLeftIcon, canBack, handleBack],
                ["Forward", ChevronRightIcon, canForward, handleForward],
              ] as const
            ).map(([label, Icon, enabled, onClick]) => (
              <Button
                key={label}
                variant="secondary"
                size="sm"
                stacked
                block
                icon={<Icon className="h-5 w-5" />}
                disabled={!enabled}
                onClick={onClick}
              >
                {label}
              </Button>
            ))
          )
        }
      >
        <ChessBoard
          fen={fen}
          orientation={line.color}
          interactiveColor={
            isBrowsing
              ? undefined
              : flow.phase === "drilling" || flow.phase === "retry"
                ? line.color
                : undefined
          }
          markers={markers}
          arrows={arrows}
          animatePosition
          onAttempt={attemptMove}
          ariaLabel={boardLabel}
          ariaDescription={boardDescription}
        />
      </PracticeShell>
    </div>
  );
}
