import { useEffect, useRef, useState } from "react";
import { BoardInstruction } from "../components/BoardInstruction";
import {
  ChessBoard,
  type AttemptOutcome,
  type BoardArrow,
  type BoardMarker,
} from "../components/ChessBoard";
import { Button, PlayerHeader, ProgressBar } from "../components/ui";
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
  backLabel?: string;
  doneLabel?: string;
  exitLabel?: string;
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
    return `Opponent played ${state.lastOpponentMove}. Your move — tap a piece, then its target square.`;
  }
  return "Your move. Tap a piece, then its target square to play the line from memory.";
}

export function DrillScreen({
  line,
  session = null,
  backLabel = "Openings",
  doneLabel = "Done",
  exitLabel,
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

  const boardInstruction = hint
    ? `Not in the line — play ${hint.san} (${hint.from} → ${hint.to}). Try again.`
    : message;
  const sessionExitLabel = exitLabel ?? "End session";
  const headerBackLabel = session ? sessionExitLabel : backLabel;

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
        <PlayerHeader
          back={{ label: headerBackLabel, onClick: onExit }}
          right={
            <span className="rounded-full bg-sand px-3 py-1 text-body font-semibold tabular-nums text-ink-soft">
              Line {session.index + 1} of {session.total}
            </span>
          }
          belowBack={
            <ProgressBar
              value={session.index + (result ? 1 : 0)}
              max={session.total}
              label="Review session progress"
              className="mt-2"
            />
          }
          eyebrow={`Drill · ${line.color === "white" ? "You play White" : "You play Black"}`}
          title={line.name}
          meta={
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg bg-sand px-2 py-1 font-bold tracking-wide text-ink-soft">
                {line.eco}
              </span>
              <span>
                Your move {Math.min(progress.played + 1, progress.total)} of{" "}
                {progress.total}
              </span>
            </div>
          }
        />
      ) : (
        <PlayerHeader
          layout="compact"
          back={{ label: headerBackLabel, onClick: onExit }}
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
          interactiveColor={result ? undefined : line.color}
          markers={markers}
          arrows={arrows}
          animatePosition
          onAttempt={attemptMove}
          ariaLabel={boardLabel}
          ariaDescription={boardDescription}
        />
      </div>

      <div className="flex min-h-44 shrink-0 flex-col">
        {result ? (
          <section
            className={`flex flex-1 flex-col rounded-panel border p-3 shadow-sm ${
              result.passed
                ? "border-sage-deep bg-sage/70"
                : "border-amber/25 bg-amber-soft/75"
            }`}
          >
            <h2 className="font-display text-section font-semibold leading-tight text-ink">
              {result.passed ? "Passed — clean line!" : "Completed with a slip"}
            </h2>
            <p className="mt-1 text-sm leading-snug text-ink-soft">
              {result.passed
                ? "You recalled every move. The next review is scheduled further out."
                : `You made ${result.mistakes} ${
                    result.mistakes === 1 ? "mistake" : "mistakes"
                  }. Interval reset to today — due again for extra practice.`}
            </p>
            {result.passed && gradeOutcome && gradeOutcome.xpGained > 0 && (
              <p className="mt-1 text-sm font-bold text-pine">
                +{gradeOutcome.xpGained} XP
                {gradeOutcome.masteryBonus ? " · Mastered" : ""}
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
              {session ? (
                <>
                  <Button
                    variant="primary"
                    className="px-2!"
                    onClick={onContinue}
                  >
                    {session.index + 1 < session.total
                      ? "Next line"
                      : "Finish review"}
                  </Button>
                  <Button
                    variant="secondary"
                    className="px-2!"
                    onClick={onExit}
                  >
                    {sessionExitLabel}
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="primary" className="px-2!" onClick={onDone}>
                    {doneLabel}
                  </Button>
                  {exitLabel !== undefined ? (
                    <Button
                      variant="secondary"
                      className="px-2!"
                      onClick={onExit}
                    >
                      {exitLabel}
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      className="px-2!"
                      onClick={resetDrill}
                    >
                      Drill again
                    </Button>
                  )}
                </>
              )}
            </div>
          </section>
        ) : (
          <BoardInstruction tone={hint ? "warning" : "calm"} announce={false}>
            {boardInstruction}
          </BoardInstruction>
        )}
      </div>
    </div>
  );
}
