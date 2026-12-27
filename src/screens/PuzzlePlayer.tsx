import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ChessBoard,
  type AttemptOutcome,
  type BoardArrow,
  type BoardMarker,
} from "../components/ChessBoard";
import { CrushPunish } from "../components/CrushPunish";
import { Button, Eyebrow, PlayerHeader } from "../components/ui";
import type { PuzzleRecord } from "../lib/codec";
import type { CoachPuzzle } from "../lib/coachPack";
import { puzzleFocusLabel } from "../lib/puzzleContent";
import {
  advancePuzzleReply,
  attemptPuzzleMove,
  createPuzzleState,
  getPuzzleExpectedHint,
  isFirstTryPuzzle,
  isPuzzleUserTurn,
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
  sessionDone?: ReactNode;
  sessionInfo?: { index: number; total: number } | null;
}

interface PuzzleResultView {
  s: boolean;
  f: boolean;
  x: number;
  p: boolean;
  u: string[];
}

interface ExplainUi {
  a: typeof import("../components/BoardThreat").attachThreatOverlayFor;
  c: typeof import("../components/BoardThreat").ThreatCaption;
  i: typeof import("../components/PuzzleIdea").PuzzleIdeaLine;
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
  sessionDone,
  sessionInfo = null,
}: PuzzlePlayerProps) {
  const [player, setPlayer] = useState<PuzzlePlayerState>(() =>
    createPuzzleState(puzzle),
  );
  const playerRef = useRef(player);
  const [feedback, setFeedback] = useState(player.message);
  const [hintVisible, setHintVisible] = useState(false);
  const [showFailure, setShowFailure] = useState(false);
  const [result, setResult] = useState<PuzzleResultView | null>(null);
  const [explainOn, setExplainOn] = useState(false);
  const [explainUi, setExplainUi] = useState<ExplainUi | null>(null);
  const [evalOn, setEvalOn] = useState(false);
  const [EvalLive, setEvalLive] = useState<
    typeof import("../components/EvalBar").EvalBarLive | null
  >(null);

  useEffect(() => {
    const fresh = createPuzzleState(puzzle);
    playerRef.current = fresh;
    setPlayer(fresh);
    setFeedback(fresh.message);
    setHintVisible(false);
    setShowFailure(false);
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
        attempts: puzzleAttemptCount(state, reveal),
        gradeCard,
      },
      isPotd,
      potdDate,
      fromToday,
    );
  };

  const finishSolved = (state: PuzzlePlayerState) => {
    const firstTry = isFirstTryPuzzle(state);
    const reward = onRecordAttempt(
      puzzle,
      {
        solved: true,
        firstTrySolved: firstTry,
        attempts: firstTry ? 1 : puzzleAttemptCount(state),
        gradeCard: firstTry,
      },
      isPotd,
      potdDate,
      fromToday,
    );
    setResult({
      s: true,
      f: firstTry,
      x: reward.xpGained,
      p: Boolean(reward.potdBonus),
      u: reward.unlockedBadgeIds,
    });
    setFeedback(
      reward.xpGained > 0
        ? `Solved! +${reward.xpGained} XP${reward.potdBonus ? " · POTD" : ""}.`
        : "Solved — no XP.",
    );
    onSolved?.(firstTry);
  };

  // Opponent replies play automatically, one ply at a time, after each user move.
  useEffect(() => {
    if (player.solved || player.revealed || isPuzzleUserTurn(player)) return;
    const timer = window.setTimeout(() => {
      const current = playerRef.current;
      const next = advancePuzzleReply(puzzle, current);
      if (next === current) return;
      updatePlayer(next);
      setFeedback(next.message);
      if (next.solved) finishSolved(next);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [player, puzzle.id, puzzle.fen]);

  useEffect(() => {
    const read = () =>
      import("../lib/explainPrefs")
        .then((m) => m.readExplainPref("explainPuzzlesCrush"))
        .then(setExplainOn)
        .catch(() => {});
    const changed = (e: Event) => {
      const d = (e as CustomEvent<{ key: string; value: boolean }>).detail;
      if (d?.key === "explainPuzzlesCrush") setExplainOn(d.value);
      if (d?.key === "showEvalBar") setEvalOn(d.value);
    };
    void read();
    import("../lib/explainPrefs")
      .then((m) => m.readExplainPref("showEvalBar"))
      .then(setEvalOn)
      .catch(() => {});
    window.addEventListener("explain-prefs-changed", changed);
    import("../components/explainFeatures")
      .then((m) => Promise.all([m.loadBoardThreat(), m.loadPuzzleIdea()]))
      .then(([b, i]) => {
        b &&
          i &&
          setExplainUi({
            a: b.attachThreatOverlayFor,
            c: b.ThreatCaption,
            i: i.PuzzleIdeaLine,
          });
      })
      .catch(() => {});
    return () => window.removeEventListener("explain-prefs-changed", changed);
  }, []);

  // The "who is ahead" bar is only fetched once, and only for a Crush result with the switch on.
  const wantEval = evalOn && Boolean(result) && coachPuzzle?.type === "crush_puzzle";
  useEffect(() => {
    if (!wantEval || EvalLive) return;
    let active = true;
    import("../components/EvalBar")
      .then((m) => active && setEvalLive(() => m.EvalBarLive))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [wantEval, EvalLive]);

  const attemptMove = (from: string, to: string): AttemptOutcome => {
    const current = playerRef.current;
    if (result || !isPuzzleUserTurn(current)) return "ignored";
    const attempt = attemptPuzzleMove(puzzle, current, from, to);
    if (attempt.outcome === "illegal") {
      setFeedback(attempt.message);
      return "ignored";
    }
    if (attempt.outcome === "wrong") {
      updatePlayer(attempt.state);
      setHintVisible(true);
      setShowFailure(true);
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
      finishSolved(attempt.state);
    }
    return "correct";
  };

  const handleReveal = () => {
    if (result || !isPuzzleUserTurn(playerRef.current)) return;
    const current = playerRef.current;
    const revealed = revealPuzzleSolution(puzzle, current);
    updatePlayer(revealed.state);
    setHintVisible(false);
    if (revealed.failedNow) {
      recordFailure(revealed.state, true, true);
    }
    setResult({ s: false, f: false, x: 0, p: false, u: [] });
    setFeedback(revealed.message);
    onSolved?.(false);
  };

  const handleRetry = () => {
    const next = retryPuzzleMove(playerRef.current);
    updatePlayer(next);
    setHintVisible(false);
    setShowFailure(false);
    setFeedback(next.message);
  };

  const handleHint = () => {
    if (result || !isPuzzleUserTurn(playerRef.current)) return;
    setHintVisible(true);
    const hint = getPuzzleExpectedHint(puzzle, playerRef.current);
    if (hint) setFeedback(`Hint: ${hint.san} (${hint.from} → ${hint.to}).`);
  };

  const solverColor = puzzleSolverColor(puzzle.fen);
  const terminal = Boolean(result);
  const waitingReply = !terminal && !isPuzzleUserTurn(player);
  const lastUci = puzzle.moves[player.nextMoveIndex - 1];
  const lm = lastUci
    ? { from: lastUci.slice(0, 2), to: lastUci.slice(2, 4) }
    : null;
  const ui = explainOn ? explainUi : null;
  const Idea = ui?.i;
  const Caption = ui?.c;
  const attachOverlay = ui?.a;
  const threat = {
    fen: player.fen,
    lastMove: lm,
    enabled: true,
    visible: terminal,
  };
  const activeFailed = showFailure && !terminal;
  const hint = hintVisible && !waitingReply ? getPuzzleExpectedHint(puzzle, player) : null;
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
  const focus = puzzleFocusLabel(puzzle.focus);
  const boardLabel = coachPuzzle
    ? `${isCrush ? "Crush puzzle" : "Personal puzzle"} from your game, ${focus}. You play ${sideName}.`
    : `Puzzle ${puzzle.rating ?? ""} ${puzzle.band ?? ""}, ${focus}. You play ${sideName}.`;
  const boardDescription = `Puzzle mode. You play ${sideName}. ${feedback}`;
  const resultTitle = result
    ? result.s
      ? coachPuzzle
        ? result.f
          ? "Correct — first try"
          : "Correct — solved"
        : result.f
          ? "Solved on the first try"
          : "Solved — no XP for this retry"
      : "Solution shown — no XP"
    : "";

  return (
    <div className="puzzle-player">
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {activeFailed
          ? `${feedback} Expected move ${hint?.san ?? "shown"}.`
          : feedback}
      </p>
      <PlayerHeader
        layout="stacked"
        hideTitle
        back={{ label: exitLabel, onClick: onExit }}
        right={
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Eyebrow tone="accent" className="min-w-0 truncate">
              {isPotd ? "Puzzle of the day" : isCrush ? "Crush" : "Puzzle"}
            </Eyebrow>
            <div className="ml-auto flex shrink-0 items-center gap-2 text-body text-ink-soft">
              {sessionInfo && (
                <span className="rounded-full bg-sand px-2.5 py-1 text-sm font-semibold tabular-nums text-ink-soft">
                  {sessionInfo.index + 1}/{sessionInfo.total}
                </span>
              )}
              {puzzle.rating != null && (
                <span className="rounded-lg bg-sand px-2 py-1 font-bold tracking-wide text-ink-soft">
                  {puzzle.rating}
                </span>
              )}
              <span>{sideName} to move</span>
            </div>
          </div>
        }
        title={
          isPotd ? "Daily tactic" : isCrush ? "Punish the mistake" : "Find the best move"
        }
      />

      <div className="puzzle-board-area">
        <ChessBoard
          fen={player.fen}
          orientation={solverColor}
          interactiveColor={terminal || waitingReply ? undefined : solverColor}
          markers={markers}
          arrows={arrows}
          onAttempt={attemptMove}
          ariaLabel={boardLabel}
          ariaDescription={boardDescription}
          overlayExtension={
            attachOverlay
              ? (board) => {
                  const controller = attachOverlay(board, () => threat);
                  return () => controller.destroy();
                }
              : undefined
          }
        />
      </div>

      <div className="puzzle-panel">
        {result ? (
          <section
            className={`rounded-panel border px-3 py-1 shadow-sm ${
              result.s && result.f
                ? "border-sage-deep bg-sage/70"
                : "border-amber/25 bg-amber-soft/75"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="min-w-0 truncate font-display text-section font-semibold leading-none text-ink">
                {resultTitle}
              </h2>
              {result.x > 0 && (
                <span className="shrink-0 text-sm font-bold leading-none text-pine">
                  +{result.x} XP{result.p ? " · POTD" : ""}
                </span>
              )}
            </div>
            <div className="mt-0.5 text-sm leading-none text-ink-soft">
              {coachPuzzle && (
                <p className="break-words text-ink">
                  Solution:{" "}
                  <strong className="font-bold">
                    {coachPuzzle.solutionSan.join(" ")}
                  </strong>
                </p>
              )}
              {coachPuzzle && !sessionDone && (
                <p className="break-words">
                  vs {coachPuzzle.source.opponent} · move{" "}
                  {coachPuzzle.source.moveNumber} · {coachPuzzle.source.playedSan}
                </p>
              )}
              {isCrush && coachPuzzle && (
                <CrushPunish
                  fen={coachPuzzle.fen}
                  playedUci={coachPuzzle.source.playedUci}
                  line={coachPuzzle.solutionUci}
                />
              )}
              {wantEval && EvalLive ? <EvalLive fen={player.fen} /> : null}
              {result.x === 0 && (
                <p>
                  {result.s
                    ? "No XP — this retry does not pay."
                    : "No XP — solution was shown."}
                </p>
              )}
              {result.u.length > 0 && (
                <p role="status" className="break-words">
                  Badge unlocked:{" "}
                  {result.u
                    .map(
                      (id) =>
                        BADGE_DEFINITIONS.find((badge) => badge.id === id)?.name ??
                        id,
                    )
                    .join(", ")}
                </p>
              )}
              {sessionDone && (
                <p className="break-words font-semibold text-ink-soft">
                  {sessionDone}
                </p>
              )}
              {Caption && (
                <Caption fen={player.fen} lastMove={lm} enabled visible />
              )}
            </div>
            <div className="mt-1 grid grid-cols-2 gap-2">
              {onNext ? (
                <>
                  <Button variant="primary" className="px-1!" onClick={onNext}>
                    {nextLabel}
                  </Button>
                  <Button variant="secondary" className="px-1!" onClick={onExit}>
                    {exitLabel}
                  </Button>
                </>
              ) : (
                <Button variant="secondary" className="col-span-2" onClick={onExit}>
                  {exitLabel}
                </Button>
              )}
            </div>
          </section>
        ) : (
          <div className="flex h-full flex-col gap-2">
            <div
              className={`rounded-panel border px-3 py-1.5 text-sm leading-snug ${
                activeFailed
                  ? "border-brick/20 bg-brick-soft text-brick"
                  : "border-paper-deep bg-card text-ink-soft"
              }`}
            >
              <p>{feedback}</p>
              {activeFailed && coachPuzzle && (
                <p className="mt-0.5 text-ink">
                  {isCrush
                    ? `Opponent played ${coachPuzzle.source.playedSan} (move ${coachPuzzle.source.moveNumber}).`
                    : `You played ${coachPuzzle.source.playedSan} (move ${coachPuzzle.source.moveNumber}).`}
                </p>
              )}
              {activeFailed && hint && (
                <p className="mt-0.5 text-ink">
                  Expected move: <strong className="font-bold">{hint.san}</strong>{" "}
                  ({hint.from} → {hint.to})
                </p>
              )}
              {activeFailed && coachPuzzle && (
                <p className="mt-0.5 text-ink">
                  Solution:{" "}
                  <strong className="font-bold">
                    {coachPuzzle.solutionSan.join(" ")}
                  </strong>
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              {activeFailed ? (
                <Button variant="secondary" onClick={handleRetry}>
                  Retry
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  onClick={handleHint}
                  disabled={waitingReply}
                >
                  Show hint (free)
                </Button>
              )}
              <Button
                variant="secondary"
                className={activeFailed ? undefined : "col-start-2"}
                onClick={handleReveal}
                disabled={waitingReply}
              >
                Show solution
              </Button>
            </div>

            {Idea && !terminal && !waitingReply ? (
              <Idea
                fen={puzzle.fen}
                solverColor={solverColor}
                solution={puzzle.moves}
                enabled
              />
            ) : (
              !activeFailed && (
                <p className="text-center text-sm leading-snug text-ink-soft">
                  Tap a piece, then a square.
                </p>
              )
            )}
          </div>
        )}
      </div>
    </div>
  );
}