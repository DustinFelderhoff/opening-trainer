import { useEffect, useRef, useState } from "react";
import {
  ChessBoard,
  type AttemptOutcome,
  type BoardArrow,
  type BoardMarker,
} from "../components/ChessBoard";
import type { PuzzleRecord } from "../lib/codec";
import type { CoachPuzzle } from "../lib/coachPack";
import {
  attemptPuzzleMove,
  createPuzzleState,
  failureAttempts,
  getPuzzleExpectedHint,
  isFirstTryPuzzle,
  puzzleAttemptCount,
  puzzleSolverColor,
  retryPuzzleMove,
  revealPuzzleSolution,
  type PuzzleAttemptPayload,
  type PuzzleAttemptReward,
  type PuzzlePlayerState,
} from "../lib/puzzle";
import { BADGE_DEFINITIONS } from "../lib/rewards";

export interface PuzzlePlayerProps {
  puzzle: PuzzleRecord;
  isPotd?: boolean;
  potdDate?: string;
  onRecordAttempt: (
    puzzle: PuzzleRecord,
    payload: PuzzleAttemptPayload,
    isPotd: boolean,
    potdDate?: string,
    fromToday?: boolean,
  ) => PuzzleAttemptReward;
  fromToday?: boolean;
  coachPuzzle?: CoachPuzzle | null;
  onExit: () => void;
  exitLabel?: string;
  onSolved?: (firstTry: boolean) => void;
  onNext?: () => void;
  nextLabel?: string;
  sessionInfo?: { index: number; total: number } | null;
}

interface PuzzleResultView {
  solved: boolean;
  firstTry: boolean;
  revealed: boolean;
  xpGained: number;
  potdBonus: boolean;
  unlockedBadgeIds: string[];
}

const FOCUS_LABELS: Record<string, string> = {
  london: "London",
  "caro-kann": "Caro-Kann",
  "middlegame-tactics": "Middlegame tactics",
  "own-game": "My games",
};

function focusLabel(value: string): string {
  return FOCUS_LABELS[value] ?? value.replace(/_/g, " ");
}

export function PuzzlePlayer({
  puzzle,
  isPotd = false,
  potdDate,
  onRecordAttempt,
  fromToday = false,
  coachPuzzle = null,
  onExit,
  exitLabel = "Back",
  onSolved,
  onNext,
  nextLabel = "Next puzzle",
  sessionInfo = null,
}: PuzzlePlayerProps) {
  const [player, setPlayer] = useState<PuzzlePlayerState>(() =>
    createPuzzleState(puzzle),
  );
  const playerRef = useRef(player);
  const [feedback, setFeedback] = useState(player.message);
  const [hintVisible, setHintVisible] = useState(false);
  const [result, setResult] = useState<PuzzleResultView | null>(null);

  useEffect(() => {
    const fresh = createPuzzleState(puzzle);
    playerRef.current = fresh;
    setPlayer(fresh);
    setFeedback(fresh.message);
    setHintVisible(false);
    setResult(null);
  }, [puzzle.id, puzzle.fen]);

  const updatePlayer = (next: PuzzlePlayerState) => {
    playerRef.current = next;
    setPlayer(next);
  };

  const recordFailure = (
    state: PuzzlePlayerState,
    reveal: boolean,
    gradeCard: boolean,
  ) => {
    onRecordAttempt(
      puzzle,
      {
        solved: false,
        firstTrySolved: false,
        attempts: failureAttempts(state, reveal),
        gradeCard,
      },
      isPotd,
      potdDate,
      fromToday,
    );
  };

  const attemptMove = (from: string, to: string): AttemptOutcome => {
    const current = playerRef.current;
    if (result) return "ignored";
    const attempt = attemptPuzzleMove(puzzle, current, from, to, {
      firstMoveOnly: Boolean(coachPuzzle),
    });
    if (attempt.outcome === "illegal") {
      setFeedback(attempt.message);
      return "ignored";
    }
    if (attempt.outcome === "wrong") {
      updatePlayer(attempt.state);
      setHintVisible(true);
      setFeedback(attempt.message);
      if (attempt.failedNow) {
        recordFailure(attempt.state, false, true);
      }
      return "wrong";
    }
    if (attempt.outcome === "ignored") {
      return "ignored";
    }
    updatePlayer(attempt.state);
    setHintVisible(false);
    setFeedback(attempt.message);
    if (attempt.state.solved) {
      const firstTry = isFirstTryPuzzle(attempt.state);
      const reward = onRecordAttempt(
        puzzle,
        {
          solved: true,
          firstTrySolved: firstTry,
          attempts: firstTry ? 1 : puzzleAttemptCount(attempt.state),
          gradeCard: firstTry,
        },
        isPotd,
        potdDate,
        fromToday,
      );
      setResult({
        solved: true,
        firstTry,
        revealed: false,
        xpGained: reward.xpGained,
        potdBonus: Boolean(reward.potdBonus),
        unlockedBadgeIds: reward.unlockedBadgeIds,
      });
      setFeedback(
        reward.xpGained > 0
          ? `Solved! +${reward.xpGained} XP${reward.potdBonus ? " · +5 XP puzzle of the day" : ""}.`
          : firstTry
            ? "Solved — no XP for this attempt."
            : "Solved — no XP because this puzzle was already attempted.",
      );
      onSolved?.(firstTry);
    }
    return "correct";
  };

  const handleReveal = () => {
    if (result) return;
    const current = playerRef.current;
    const revealed = revealPuzzleSolution(puzzle, current);
    updatePlayer(revealed.state);
    setHintVisible(false);
    if (revealed.failedNow) {
      recordFailure(revealed.state, true, true);
    }
    setResult({
      solved: false,
      firstTry: false,
      revealed: true,
      xpGained: 0,
      potdBonus: false,
      unlockedBadgeIds: [],
    });
    setFeedback(revealed.message);
    onSolved?.(false);
  };

  const handleRetry = () => {
    const next = retryPuzzleMove(playerRef.current);
    updatePlayer(next);
    setHintVisible(false);
    setFeedback(next.message);
  };

  const handleHint = () => {
    setHintVisible(true);
    const hint = getPuzzleExpectedHint(puzzle, playerRef.current);
    if (hint) setFeedback(`Hint: ${hint.san} (${hint.from} → ${hint.to}).`);
  };

  const solverColor = puzzleSolverColor(puzzle.fen);
  const terminal = Boolean(result);
  const activeFailed = player.failed && !terminal;
  const hint = hintVisible ? getPuzzleExpectedHint(puzzle, player) : null;
  const markers: BoardMarker[] = hint
    ? [
        { square: hint.from, kind: "danger" },
        { square: hint.to, kind: "target" },
      ]
    : [];
  const arrows: BoardArrow[] = hint
    ? [{ from: hint.from, to: hint.to, kind: "warning" }]
    : [];
  const sideName = solverColor === "white" ? "White" : "Black";
  const isCrush = coachPuzzle?.type === "crush_puzzle";
  const boardLabel = coachPuzzle
    ? `${isCrush ? "Crush puzzle" : "Personal puzzle"} from your game, ${focusLabel(puzzle.focus)}. You play ${sideName}.`
    : `Puzzle ${puzzle.rating ?? ""} ${puzzle.band ?? ""}, ${focusLabel(puzzle.focus)}. You play ${sideName}.`;
  const boardDescription = `Puzzle mode. You play ${sideName}. ${feedback}`;
  const announcement = terminal
    ? feedback
    : activeFailed
      ? `${feedback} Expected move ${hint?.san ?? "shown"}.`
      : feedback;

  return (
    <div className="space-y-4">
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </p>
      <header>
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onExit}
            className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-xl px-2 pr-3 text-sm font-semibold text-ink-soft hover:text-ink"
          >
            ← {exitLabel}
          </button>
          {sessionInfo && (
            <span className="rounded-full bg-sand px-3 py-1 text-sm font-semibold tabular-nums text-ink-soft">
              Puzzle {sessionInfo.index + 1} of {sessionInfo.total}
            </span>
          )}
        </div>
        <p className="mt-3 text-sm font-bold uppercase tracking-[0.18em] text-amber">
          {isPotd ? "Puzzle of the day" : isCrush ? "Crush" : "Puzzle"}
        </p>
        <h1 className="mt-1 font-display text-2xl font-semibold leading-tight text-ink">
          {isPotd ? "Daily tactic" : isCrush ? "Punish the mistake" : "Find the best move"}
        </h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-soft">
          {typeof puzzle.rating === "number" && (
            <span className="rounded-lg bg-sand px-2 py-1 font-bold tracking-wide text-ink-soft">
              {puzzle.rating}
            </span>
          )}
          {typeof puzzle.band === "string" && !!puzzle.band && (
            <span>{puzzle.band}</span>
          )}
          <span aria-hidden="true">·</span>
          <span>{focusLabel(puzzle.focus)}</span>
          <span>{sideName} to move</span>
        </div>
        {coachPuzzle && (
          <div className="mt-2 rounded-2xl bg-paper px-3 py-2 text-sm leading-relaxed text-ink-soft">
            <p>
              {isCrush ? (
                <>
                  From your game vs {coachPuzzle.source.opponent}, your opponent
                  played {coachPuzzle.source.playedSan} at move{" "}
                  {coachPuzzle.source.moveNumber}. Find the crushing reply.
                </>
              ) : (
                <>
                  From your game vs {coachPuzzle.source.opponent}, move{" "}
                  {coachPuzzle.source.moveNumber}, {coachPuzzle.source.playedSan} was
                  played.
                </>
              )}{" "}
              {coachPuzzle.source.gameUrl && (
                <a
                  href={coachPuzzle.source.gameUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-pine underline decoration-sage-deep underline-offset-2"
                >
                  View game on Chess.com
                </a>
              )}
            </p>
            {coachPuzzle.motifEvidence.length > 0 && (
              <p className="mt-1">{coachPuzzle.motifEvidence.join("; ")}</p>
            )}
          </div>
        )}
        {puzzle.themes.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Puzzle themes">
            {puzzle.themes.map((theme) => (
              <li
                key={theme}
                className="rounded-full bg-paper px-2.5 py-1 text-sm text-ink-soft"
              >
                {theme}
              </li>
            ))}
          </ul>
        )}
      </header>

      <div className="-mx-4">
        <ChessBoard
          fen={player.fen}
          orientation={solverColor}
          interactiveColor={terminal ? undefined : solverColor}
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
            result.solved && result.firstTry
              ? "border-sage-deep bg-sage/70"
              : "border-amber/25 bg-amber-soft/75"
          }`}
        >
          <h2 className="font-display text-2xl font-semibold leading-tight text-ink">
            {coachPuzzle
              ? result.solved
                ? result.firstTry
                  ? "Correct — solved on the first try"
                  : "Correct — solved"
                : "Solution shown — no XP"
              : result.solved
                ? result.firstTry
                  ? "Solved on the first try"
                  : "Solved — no XP for this retry"
                : "Solution shown — no XP"}
          </h2>
          <div className="mt-2 space-y-1 text-sm leading-relaxed text-ink-soft">
            {coachPuzzle && (
              <p className="text-ink">
                Solution line:{" "}
                <strong className="font-bold">
                  {coachPuzzle.solutionSan.join(" ")}
                </strong>
              </p>
            )}
            {coachPuzzle && coachPuzzle.motifEvidence.length > 0 && (
              <p>{coachPuzzle.motifEvidence.join("; ")}</p>
            )}
            {coachPuzzle && (
              <p>
                {isCrush
                  ? `From your game vs ${coachPuzzle.source.opponent}, your opponent played ${coachPuzzle.source.playedSan} at move ${coachPuzzle.source.moveNumber}.`
                  : `From your game vs ${coachPuzzle.source.opponent}, move ${coachPuzzle.source.moveNumber}, ${coachPuzzle.source.playedSan} was played.`}
              </p>
            )}
            {result.xpGained > 0 && (
              <p className="text-base font-bold text-pine">
                +{result.xpGained} XP
              </p>
            )}
            {result.potdBonus && (
              <p className="font-semibold text-pine">+5 XP puzzle of the day</p>
            )}
            {result.xpGained === 0 && (
              <p>
                {result.solved
                  ? "No XP for this attempt — only a first-try solve of a new puzzle pays XP."
                  : "This puzzle is marked as attempted. A later solve pays no XP."}
              </p>
            )}
            {result.unlockedBadgeIds.length > 0 && (
              <p role="status">
                Badge unlocked:{" "}
                {result.unlockedBadgeIds
                  .map(
                    (id) =>
                      BADGE_DEFINITIONS.find((badge) => badge.id === id)?.name ??
                      id,
                  )
                  .join(", ")}
              </p>
            )}
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {onNext && (
              <button
                type="button"
                onClick={onNext}
                className="min-h-12 rounded-2xl bg-pine px-4 text-sm font-semibold text-white hover:bg-pine-light"
              >
                {nextLabel}
              </button>
            )}
            <button
              type="button"
              onClick={onExit}
              className="min-h-12 rounded-2xl border border-paper-deep bg-card px-4 text-sm font-semibold text-ink hover:bg-paper"
            >
              {exitLabel}
            </button>
          </div>
        </section>
      ) : (
        <>
          <div
            className={`rounded-2xl border p-4 text-sm leading-relaxed ${
              activeFailed
                ? "border-brick/20 bg-brick-soft text-brick"
                : "border-paper-deep bg-card text-ink-soft"
            }`}
          >
            <p>{feedback}</p>
            {activeFailed && coachPuzzle && (
              <p className="mt-1 text-ink">
                {isCrush
                  ? `Your opponent played ${coachPuzzle.source.playedSan} at move ${coachPuzzle.source.moveNumber}.`
                  : `You played ${coachPuzzle.source.playedSan} in this game (move ${coachPuzzle.source.moveNumber}).`}
              </p>
            )}
            {activeFailed && hint && (
              <p className="mt-1 text-ink">
                Expected move: <strong className="font-bold">{hint.san}</strong>{" "}
                ({hint.from} → {hint.to})
              </p>
            )}
            {coachPuzzle && activeFailed && (
              <p className="mt-1 text-ink">
                Solution line:{" "}
                <strong className="font-bold">
                  {coachPuzzle.solutionSan.join(" ")}
                </strong>
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            {!activeFailed && (
              <button
                type="button"
                onClick={handleHint}
                className="min-h-12 rounded-2xl border border-paper-deep bg-paper px-4 text-sm font-semibold text-ink hover:bg-paper-deep"
              >
                Show hint
              </button>
            )}
            {activeFailed && (
              <button
                type="button"
                onClick={handleRetry}
                className="min-h-12 rounded-2xl border border-paper-deep bg-paper px-4 text-sm font-semibold text-ink hover:bg-paper-deep"
              >
                Retry
              </button>
            )}
            <button
              type="button"
              onClick={handleReveal}
              className={`min-h-12 rounded-2xl border border-paper-deep bg-card px-4 text-sm font-semibold text-ink hover:bg-paper ${
                activeFailed ? "" : "col-start-2"
              }`}
            >
              Show solution
            </button>
          </div>

          <p className="text-center text-sm leading-relaxed text-ink-soft">
            Drag a piece or tap its square, then tap the target square. The opponent
            replies automatically. A wrong legal move records this puzzle as
            attempted.
          </p>
        </>
      )}
    </div>
  );
}
