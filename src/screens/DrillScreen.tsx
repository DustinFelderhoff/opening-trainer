import { useEffect, useRef, useState } from "react";
import { BoardInstruction } from "../components/BoardInstruction";
import {
  ChessBoard,
  type AttemptOutcome,
  type BoardArrow,
  type BoardMarker,
} from "../components/ChessBoard";
import { Button, Pill, PlayerHeader, ProgressBar } from "../components/ui";
import {
  drillLabels,
  drillResultLabels,
  type DrillResultAction,
} from "../components/todayModel";
import { sideToMoveName } from "../lib/chessText";
import {
  createDrill,
  fenAfterMoves,
  isOwnPieceAt,
  isUserTurn,
  playUserMove,
  retryMissedMove,
  userMoveProgress,
  type DrillState,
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
import { formatMoveLabel, formatMoveSequence } from "../lib/moveText";
import type { OpeningLine } from "../lib/types";

export interface DrillSessionInfo {
  /** Zero-based position of this line in the session queue. */
  index: number;
  total: number;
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

function welcomeMessage(state: DrillState): string {
  if (state.complete) {
    return "This line has no moves.";
  }
  if (state.lastOpponentMove) {
    return `Opponent played ${state.lastOpponentMove}. Your move — tap a piece, then its target square.`;
  }
  return "Your move. Tap a piece, then its target square to play the line from memory.";
}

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
  const [message, setMessage] = useState(() => welcomeMessage(drill));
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
    setGradeOutcome(null);
    setRetryFeedback(null);
    setMessage(welcomeMessage(retried.drill));
    // gradedRef stays true: retries are ungraded and earn no XP.
  };

  const completeLine = (state: DrillState, missPly: number | null) => {
    const outcome = drillResultSummary(state, missPly);
    setResult(outcome);
    updateFlow({ ...startDrill(), phase: "result" });
    setMessage(outcome.passed ? "Line complete — clean sheet." : "Line complete with a slip.");
  };

  const startWalkthroughReplay = () => {
    updateFlow(startWalkthrough(flowRef.current, line, result));
    setRetryFeedback(null);
  };

  const attemptMove = (from: string, to: string): AttemptOutcome => {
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
        updateFlow(startDrill());
        if (moveResult.lineComplete) {
          completeLine(
            moveResult.state,
            currentFlow.missPly ?? missPlyRef.current,
          );
        } else {
          setMessage("Correct. Continuing.");
        }
        return "correct";
      }
      const san = currentFlow.retryExpected?.san ?? moveResult.expectedSan ?? "the line move";
      if (moveResult.illegal) {
        setRetryFeedback({
          text: "That move isn't legal — try again.",
          announcement: "That move isn't legal — try again.",
        });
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
      if (moveResult.lineComplete) {
        completeLine(moveResult.state, missPlyRef.current);
      } else if (moveResult.opponentMove) {
        setMessage(`Correct. Opponent played ${moveResult.opponentMove}.`);
      } else {
        setMessage("Correct. Keep going.");
      }
      return "correct";
    }

    if (moveResult.illegal) {
      setMessage("That move isn't legal — try again.");
      return "ignored";
    }

    // Legal wrong move: increment mistakes (playUserMove), then replay to the miss.
    drillRef.current = moveResult.state;
    setDrill(moveResult.state);
    setRetryFeedback(null);
    const missFlow = onWrongMove(currentFlow, moveResult.state);
    if (missFlow.missPly !== null) {
      missPlyRef.current = missPlyRef.current ?? missFlow.missPly;
    }
    updateFlow(missFlow);
    return "wrong";
  };

  const fen = fenAfterMoves(line.moves, replayFenIndex(flow, drill));
  const progress = userMoveProgress(drill);
  const retryExpected = flow.phase === "retry" ? flow.retryExpected : null;
  const markers: BoardMarker[] = retryExpected
    ? [
        { square: retryExpected.from, kind: "danger" },
        { square: retryExpected.to, kind: "target" },
      ]
    : [];
  const arrows: BoardArrow[] = retryExpected
    ? [{ from: retryExpected.from, to: retryExpected.to, kind: "warning" }]
    : [];

  const playerName = line.color === "white" ? "White" : "Black";
  const sideToMove = sideToMoveName(fen);
  const lastMovePlayed =
    drill.cursor > 0
      ? formatMoveLabel(drill.cursor - 1, drill.moves[drill.cursor - 1])
      : null;
  const playedMoves =
    drill.cursor > 0
      ? formatMoveSequence(drill.moves.slice(0, drill.cursor))
      : "none";
  const boardLabel = `Chessboard for ${line.name}. ${sideToMove} to move. ${
    lastMovePlayed ? `Last move ${lastMovePlayed}.` : "Starting position."
  }`;
  const boardDescription =
    flow.phase === "replay"
      ? `Drill mode. You play ${playerName}. Replaying the line${
          flow.missPly !== null ? " to the missed move" : ""
        }.`
      : flow.phase === "retry" && flow.retryExpected
        ? `Drill mode. You play ${playerName}. Your missed move: play ${flow.retryExpected.san}.`
        : `Drill mode. You play ${playerName}. Side to move: ${sideToMove}. ${
            lastMovePlayed ? `Last move ${lastMovePlayed}.` : "No moves played yet."
          }${
            drill.lastOpponentMove && !result
              ? ` Opponent auto-played ${drill.lastOpponentMove}.`
              : ""
          } ${result ? "Line complete." : "Your move — play the line from memory."} Moves played: ${playedMoves}.`;

  let instruction = message;
  if (flow.phase === "replay") {
    const replayTo = Math.max(1, flow.replayTo);
    const moveIndex = Math.min(flow.replayPly + 1, replayTo);
    instruction = `Watching the line — move ${moveIndex} of ${replayTo}${
      flow.missSan ? `. The line move was ${flow.missSan}` : ""
    }.`;
  } else if (flow.phase === "retry" && flow.retryExpected) {
    const expected = flow.retryExpected;
    instruction =
      retryFeedback?.text ??
      `Missed move ${(flow.missPly ?? 0) + 1}. Play ${expected.san} (${expected.from} → ${expected.to}) to continue.`;
  }

  let announcement = message;
  if (flow.phase === "result" && result) {
    announcement = `${
      result.passed
        ? "Line complete — clean sheet."
        : `Line complete with ${result.mistakes} ${
            result.mistakes === 1 ? "mistake" : "mistakes"
          }.`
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
  }

  const isSession = Boolean(session);
  const labels = drillLabels({
    session: isSession,
    backLabel,
    doneLabel,
    exitLabel,
  });
  const hasNext = session
    ? session.index + 1 < session.total
    : exitLabel !== undefined &&
      doneLabel !== undefined &&
      doneLabel !== exitLabel;
  const resultActions =
    flow.phase === "result" && result
      ? drillResultLabels({
          session: isSession,
          passed: result.passed,
          hasNext,
          doneLabel,
          exitLabel,
        })
      : null;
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
      {session ? (
        <div className="shrink-0">
          <PlayerHeader
            layout="compact"
            back={{ label: labels.headerBack, onClick: onExit }}
            right={
              <Pill tone="neutral" className="shrink-0">
                Line {session.index + 1} of {session.total}
              </Pill>
            }
            title={line.name}
            meta={`Drill · You play ${playerName} · Move ${Math.min(
              progress.played + 1,
              progress.total,
            )} of ${progress.total}`}
          />
          <ProgressBar
            value={session.index + (result ? 1 : 0)}
            max={session.total}
            label="Review session progress"
            className="mt-1"
          />
        </div>
      ) : (
        <PlayerHeader
          layout="compact"
          back={{ label: labels.headerBack, onClick: onExit }}
          title={line.name}
          meta={`Drill · You play ${playerName} · ${line.eco} · Move ${Math.min(
            progress.played + 1,
            progress.total,
          )} of ${progress.total}`}
        />
      )}

      <div className="puzzle-board-area -mx-4">
        <ChessBoard
          fen={fen}
          orientation={line.color}
          interactiveColor={
            flow.phase === "drilling" || flow.phase === "retry"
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
      </div>

      <div className="player-slot">
        {result && resultActions ? (
          <section
            className={`flex min-h-0 flex-1 flex-col rounded-panel border p-3 shadow-sm ${
              result.passed
                ? "border-sage-deep bg-sage/70"
                : "border-amber/25 bg-amber-soft/75"
            }`}
          >
            <h2 className="font-display text-section font-semibold leading-tight text-ink">
              {result.passed
                ? "Passed — clean line!"
                : drillMissTitle(result.missPly)}
            </h2>
            <p className="mt-1 text-sm leading-snug text-ink-soft">
              {result.passed
                ? "You recalled every move. The next review is scheduled further out."
                : `You made ${result.mistakes} ${
                    result.mistakes === 1 ? "mistake" : "mistakes"
                  }. Drill this line again to lock it in.`}
            </p>
            {result.passed && gradeOutcome && gradeOutcome.xpGained > 0 && (
              <p className="mt-1 text-sm font-bold text-pine">
                +{gradeOutcome.xpGained} XP
                {gradeOutcome.masteryBonus
                  ? " · Mastery bonus: +50 XP · Mastered"
                  : ""}
              </p>
            )}
            {result.passed &&
              session &&
              gradeOutcome &&
              gradeOutcome.xpGained === 0 && (
                <p className="mt-1 text-sm leading-snug text-ink-soft">
                  Retention best: {gradeOutcome.bestInterval ?? 0} days · next{" "}
                  {gradeOutcome.intervalAfterDays} days
                </p>
              )}
            <div className="mt-auto grid grid-cols-2 gap-2 pt-2">
              <Button
                variant="primary"
                className={
                  resultActions.secondary ? "px-2!" : "col-span-2"
                }
                onClick={() => runAction(resultActions.primary)}
              >
                {resultActions.primary.label}
              </Button>
              {resultActions.secondary && (
                <Button
                  variant="secondary"
                  className="px-2!"
                  onClick={() => runAction(resultActions.secondary!)}
                >
                  {resultActions.secondary.label}
                </Button>
              )}
            </div>
          </section>
        ) : (
          <BoardInstruction
            tone={flow.phase === "drilling" ? "calm" : "warning"}
            announce={false}
          >
            {instruction}
          </BoardInstruction>
        )}
      </div>
    </div>
  );
}
