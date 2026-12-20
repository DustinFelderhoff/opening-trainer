import { useEffect, useRef, useState } from "react";
import {
  ChessBoard,
  type AttemptOutcome,
  type BoardArrow,
  type BoardMarker,
} from "../components/ChessBoard";
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from "../components/Icons";
import { sideToMoveName } from "../lib/chessText";
import {
  createDrill,
  currentFen,
  expectedMove,
  isOwnPieceAt,
  isUserTurn,
  playUserMove,
  userMoveProgress,
  type DrillState,
  type ExpectedMove,
} from "../lib/drill";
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
  onExit: () => void;
  onGrade: (passed: boolean) => GradeOutcome | null | void;
  onContinue: () => void;
  onDone: () => void;
}

interface DrillResult {
  passed: boolean;
  mistakes: number;
}

function welcomeMessage(state: DrillState): string {
  if (state.complete) {
    return "This line has no moves.";
  }
  if (state.lastOpponentMove) {
    return `Opponent played ${state.lastOpponentMove}. Your move — play the line from memory.`;
  }
  return "Your move. Play the line from memory.";
}

export function DrillScreen({
  line,
  session = null,
  onExit,
  onGrade,
  onContinue,
  onDone,
}: DrillScreenProps) {
  const [drill, setDrill] = useState<DrillState>(() => createDrill(line, line.color));
  const drillRef = useRef(drill);
  const [fen, setFen] = useState(() => currentFen(drill));
  const [message, setMessage] = useState(() => welcomeMessage(drill));
  const [hint, setHint] = useState<ExpectedMove | null>(null);
  const [hintNonce, setHintNonce] = useState(0);
  const [result, setResult] = useState<DrillResult | null>(null);
  const resultRef = useRef<DrillResult | null>(null);
  const [gradeOutcome, setGradeOutcome] = useState<GradeOutcome | null>(null);
  const gradedRef = useRef(false);
  const onGradeRef = useRef(onGrade);
  onGradeRef.current = onGrade;

  // Grade exactly once when the line-complete panel appears.
  useEffect(() => {
    if (result && !gradedRef.current) {
      gradedRef.current = true;
      const outcome = onGradeRef.current(result.passed);
      if (outcome) {
        setGradeOutcome(outcome);
      }
    }
  }, [result]);

  const resetDrill = () => {
    const fresh = createDrill(line, line.color);
    drillRef.current = fresh;
    resultRef.current = null;
    gradedRef.current = false;
    setDrill(fresh);
    setFen(currentFen(fresh));
    setHint(null);
    setResult(null);
    setGradeOutcome(null);
    setMessage(welcomeMessage(fresh));
  };

  const attemptMove = (from: string, to: string): AttemptOutcome => {
    const state = drillRef.current;
    if (resultRef.current || !isUserTurn(state)) {
      return "ignored";
    }
    // Clicking/dropping onto another of the user's pieces only changes the selection.
    if (isOwnPieceAt(state, to)) {
      return "ignored";
    }

    const moveResult = playUserMove(state, { from, to });

    if (moveResult.correct) {
      drillRef.current = moveResult.state;
      setDrill(moveResult.state);
      setFen(currentFen(moveResult.state));
      setHint(null);

      if (moveResult.lineComplete) {
        const outcome: DrillResult = {
          passed: moveResult.passed,
          mistakes: moveResult.state.mistakes,
        };
        resultRef.current = outcome;
        setResult(outcome);
        setMessage(outcome.passed ? "Line complete — clean sheet." : "Line complete with a slip.");
      } else if (moveResult.opponentMove) {
        setMessage(`Correct. Opponent played ${moveResult.opponentMove}.`);
      } else {
        setMessage("Correct. Keep going.");
      }
      return "correct";
    }

    if (moveResult.illegal) {
      setHint(null);
      setMessage("That move isn't legal — try again.");
      return "ignored";
    }

    drillRef.current = moveResult.state;
    setDrill(moveResult.state);
    const expected = expectedMove(moveResult.state);
    setHint(expected);
    setHintNonce((nonce) => nonce + 1);
    setMessage(
      `Not in the line. The book move is ${moveResult.expectedSan ?? "the line move"}. Try again.`,
    );
    return "wrong";
  };

  const progress = userMoveProgress(drill);
  const markers: BoardMarker[] = hint
    ? [
        { square: hint.from, kind: "danger" },
        { square: hint.to, kind: "target" },
      ]
    : [];
  const arrows: BoardArrow[] = hint
    ? [{ from: hint.from, to: hint.to, kind: "warning" }]
    : [];

  const progressPercent = session
    ? Math.min(
        100,
        Math.round(((session.index + (result ? 1 : 0)) / Math.max(1, session.total)) * 100),
      )
    : 0;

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
  const boardDescription = `Drill mode. You play ${playerName}. Side to move: ${sideToMove}. ${
    lastMovePlayed ? `Last move ${lastMovePlayed}.` : "No moves played yet."
  }${
    drill.lastOpponentMove && !result
      ? ` Opponent auto-played ${drill.lastOpponentMove}.`
      : ""
  } ${result ? "Line complete." : "Your move — play the line from memory."} Moves played: ${playedMoves}.`;

  const announcement = result
    ? `${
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
      }`
    : hint
      ? `Not in the line (${drill.mistakes} ${
          drill.mistakes === 1 ? "mistake" : "mistakes"
        }). The line move is ${hint.san}. Try again.`
      : message;

  return (
    <div className="space-y-4">
      <p
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {announcement}
      </p>
      <header>
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onExit}
            className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-xl px-2 pr-3 text-sm font-semibold text-ink-soft hover:text-ink"
          >
            <ChevronLeftIcon className="h-5 w-5" />
            {session ? "End session" : "Openings"}
          </button>
          {session && (
            <span className="rounded-full bg-sand px-3 py-1 text-sm font-semibold tabular-nums text-ink-soft">
              Line {session.index + 1} of {session.total}
            </span>
          )}
        </div>
        {session && (
          <div
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-sand"
            role="progressbar"
            aria-label="Review session progress"
            aria-valuemin={0}
            aria-valuemax={session.total}
            aria-valuenow={session.index + (result ? 1 : 0)}
          >
            <div
              className="h-full rounded-full bg-amber transition-[width]"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        )}
        <p className="mt-3 text-sm font-bold uppercase tracking-[0.18em] text-amber">
          Drill · {line.color === "white" ? "You play White" : "You play Black"}
        </p>
        <h1 className="mt-1 font-display text-2xl font-semibold leading-tight text-ink">
          {line.name}
        </h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-soft">
          <span className="rounded-lg bg-sand px-2 py-1 font-bold tracking-wide text-ink-soft">
            {line.eco}
          </span>
          <span>
            Your move {Math.min(progress.played + 1, progress.total)} of {progress.total}
          </span>
        </div>
      </header>

      <div className="-mx-4">
        <ChessBoard
          fen={fen}
          orientation={line.color}
          interactiveColor={result ? undefined : line.color}
          markers={markers}
          arrows={arrows}
          animatePosition
          onAttempt={attemptMove}
          ariaLabel={boardLabel}
          ariaDescription={boardDescription}
        />
      </div>

      {result ? (
        <section
          className={`rounded-3xl border p-5 shadow-sm ${
            result.passed
              ? "border-sage-deep bg-sage/70"
              : "border-amber/25 bg-amber-soft/75"
          }`}
        >
          <div className="flex items-start gap-3">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-white ${
                result.passed ? "bg-pine" : "bg-amber"
              }`}
              aria-hidden="true"
            >
              {result.passed ? (
                <CheckIcon className="h-6 w-6" />
              ) : (
                <span className="font-display text-xl font-semibold">!</span>
              )}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold uppercase tracking-[0.18em] text-ink-soft">
                Line complete
              </p>
              <h2 className="mt-0.5 font-display text-2xl font-semibold leading-tight text-ink">
                {result.passed ? "Passed — clean line!" : "Completed with a slip"}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                {result.passed
                  ? "You recalled every move. The next review is scheduled further out."
                  : `You made ${result.mistakes} ${
                      result.mistakes === 1 ? "mistake" : "mistakes"
                    }. The interval resets to today, so this line is due again for extra practice.`}
              </p>
              {result.passed && gradeOutcome && gradeOutcome.xpGained > 0 && (
                <p className="mt-2 inline-flex rounded-full bg-sage px-3 py-1.5 text-sm font-bold text-pine">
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
                  <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                    Retention best: {gradeOutcome.bestInterval ?? 0} days · next{" "}
                    {gradeOutcome.intervalAfterDays} days
                  </p>
                )}
            </div>
          </div>

          {session ? (
            <div className="mt-4 grid gap-2">
              <button
                type="button"
                onClick={onContinue}
                className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-pine px-5 text-base font-semibold text-white shadow-sm transition-colors hover:bg-pine-light"
              >
                {session.index + 1 < session.total ? "Next line" : "Finish review"}
                <ChevronRightIcon className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={onExit}
                className="min-h-12 rounded-2xl border border-paper-deep bg-card px-4 text-sm font-semibold text-ink transition-colors hover:bg-paper"
              >
                End session
              </button>
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={resetDrill}
                className="min-h-13 rounded-2xl border border-paper-deep bg-card px-4 text-sm font-semibold text-ink transition-colors hover:bg-paper"
              >
                Drill again
              </button>
              <button
                type="button"
                onClick={onDone}
                className="min-h-13 rounded-2xl bg-pine px-4 text-sm font-semibold text-white transition-colors hover:bg-pine-light"
              >
                Done
              </button>
            </div>
          )}
        </section>
      ) : (
        <>
          <div
            key={hint ? `hint-${hintNonce}` : "calm"}
            className={`rounded-2xl border p-4 text-sm leading-relaxed ${
              hint
                ? "animate-nudge border-brick/20 bg-brick-soft text-brick"
                : "border-paper-deep bg-card text-ink-soft"
            }`}
          >
            {hint ? (
              <div>
                <p className="font-semibold text-brick">
                  Not in the line — the piece snapped back.
                </p>
                <p className="mt-1 text-ink">
                  The line move is <strong className="font-bold">{hint.san}</strong> (
                  {hint.from} → {hint.to}). Follow the arrow and try again.
                </p>
                <p className="mt-1 text-sm text-brick">
                  This attempt is marked as a mistake, so the line will come back today.
                </p>
              </div>
            ) : (
              <div className="flex items-start gap-2.5">
                <span
                  className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-amber"
                  aria-hidden="true"
                />
                <p>{message}</p>
              </div>
            )}
          </div>

          <p className="text-center text-sm leading-relaxed text-ink-soft">
            Drag a piece or tap its square, then tap the target square. You only move{" "}
            {line.color === "white" ? "White" : "Black"}; the app answers for your
            opponent.
          </p>
        </>
      )}
    </div>
  );
}
