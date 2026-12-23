import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Chess, type Square } from "chess.js";
import {
  ChessBoard,
  type AttemptOutcome,
  type BoardArrow,
  type BoardMarker,
} from "./ChessBoard";
import { ReviewMeter, type ReviewMeterPoint } from "./ReviewMeter";
import {
  Button,
  Pill,
  PracticeShell,
  type CoachBubbleProps,
  type PracticeShellProps,
} from "./ui";
import { ChevronLeftIcon, ChevronRightIcon, HintIcon } from "./Icons";
import type {
  CoachGame,
  CoachGameReviewMove,
  CoachPuzzle,
  CoachVerdict,
} from "../lib/coachPack";
import {
  accuracyText,
  clearMoveLine,
  deriveLegacyMoves,
  explainReviewMove,
  formatEvalText,
  keyMomentsOf,
  moveHeading,
  replaySanPrefix,
  resultLabel,
  REVIEW_SETTINGS,
  verdictLabel,
  verdictTone,
} from "../lib/gameReviewFormat";

export interface GameReviewProps {
  game: CoachGame;
  /** Pack puzzles for this game (source.gameUrl === game.url). */
  puzzles: CoachPuzzle[];
  nextGame?: { id: string; opponent: string } | null;
  onOpenGame: (gameId: string) => void;
  onExit: () => void;
}

export interface ReviewKeyEventLike {
  key: string;
  defaultPrevented?: boolean;
  target?: { tagName?: string; isContentEditable?: boolean } | null;
}

interface RetryState {
  index: number;
  start: number;
  revealed: boolean;
  wrongSan: string | null;
  solved: boolean;
  replayPly: number;
}

type Promotion = "q" | "r" | "b" | "n";

function parseUci(
  uci: string,
): { from: Square; to: Square; promotion?: Promotion } | null {
  if (uci.length < 4) return null;
  const from = uci.slice(0, 2) as Square;
  const to = uci.slice(2, 4) as Square;
  const raw = uci[4];
  const promotion =
    raw === "q" || raw === "r" || raw === "b" || raw === "n"
      ? raw
      : undefined;
  return promotion ? { from, to, promotion } : { from, to };
}

/** Maps a window keydown to the next review step, or null when ignored. */
export function reviewKeyStep(
  event: ReviewKeyEventLike,
  step: number,
  max: number,
): number | null {
  if (event.defaultPrevented) return null;
  const target = event.target;
  if (
    target &&
    (target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.isContentEditable)
  ) {
    return null;
  }
  if (event.key === "ArrowLeft") return Math.max(0, step - 1);
  if (event.key === "ArrowRight") return Math.min(max, step + 1);
  if (event.key === "Home") return 0;
  if (event.key === "End") return max;
  return null;
}

function moverColor(move: Pick<CoachGameReviewMove, "ply">): "white" | "black" {
  return move.ply % 2 === 1 ? "white" : "black";
}

function isFlagged(grade: CoachVerdict | null): boolean {
  return grade === "inaccuracy" || grade === "mistake" || grade === "blunder";
}

function finitePct(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, value));
}

function accuracyNumber(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value)
    ? value.toFixed(1)
    : "—";
}

function resultTone(result: string): "success" | "danger" | "neutral" {
  if (result === "win") return "success";
  if (result === "loss") return "danger";
  return "neutral";
}

export function GameReview({
  game,
  puzzles,
  nextGame,
  onOpenGame,
  onExit,
}: GameReviewProps) {
  const review = game.review!;
  const [step, setStep] = useState(0);
  const [retry, setRetry] = useState<RetryState | null>(null);
  const inRetry = retry !== null;

  useEffect(() => {
    setStep(0);
    setRetry(null);
  }, [game.id]);

  const derived = useMemo(() => deriveLegacyMoves(review), [review]);
  const replay = useMemo(() => replaySanPrefix(derived), [derived]);
  const moves = replay.moves;
  const fens = replay.fens;
  const maxStep = moves.length;
  const current = Math.max(0, Math.min(maxStep, step));

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (inRetry) return;
      const target = event.target as {
        tagName?: string;
        isContentEditable?: boolean;
      } | null;
      const next = reviewKeyStep(
        {
          key: event.key,
          defaultPrevented: event.defaultPrevented,
          target,
        },
        current,
        maxStep,
      );
      if (next === null) return;
      event.preventDefault();
      setStep(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, maxStep, inRetry]);

  const keyMoments = useMemo(() => keyMomentsOf(moves), [moves]);
  const keyPlies = keyMoments.map((moment) => moment.ply);
  const dangerPlies = keyMoments
    .filter((moment) => moment.grade === "blunder" || moment.missed !== null)
    .map((moment) => moment.ply);

  const points = useMemo<ReviewMeterPoint[]>(() => {
    const startKnown = review.startEval != null;
    const list: ReviewMeterPoint[] = [
      {
        winPctWhite: startKnown ? finitePct(review.startWinPctWhite) : null,
      },
    ];
    for (const entry of moves) {
      list.push({
        winPctWhite:
          entry.evalAfter != null ? finitePct(entry.winPctWhiteAfter) : null,
      });
    }
    return list;
  }, [review, moves]);

  const allRetryable = useMemo(() => {
    const queue: Array<{ ply: number; puzzle: CoachPuzzle }> = [];
    for (const entry of moves) {
      if (
        !entry.byUser ||
        (entry.grade !== "mistake" && entry.grade !== "blunder")
      ) {
        continue;
      }
      const puzzle = puzzles.find(
        (candidate) =>
          candidate.source.gameUrl === game.url &&
          candidate.source.ply === entry.ply &&
          candidate.solutionUci.length > 0 &&
          candidate.solutionSan.length > 0,
      );
      if (puzzle) queue.push({ ply: entry.ply, puzzle });
    }
    return queue.sort((a, b) => a.ply - b.ply);
  }, [moves, puzzles, game.url]);

  const retryItem = retry ? allRetryable[retry.index] ?? null : null;
  const retryPuzzle = retryItem?.puzzle ?? null;
  const retryTotal = retry ? allRetryable.length - retry.start : 0;
  const retryPosition = retry ? retry.index - retry.start + 1 : 0;
  const retryHasNext = retry ? retry.index + 1 < allRetryable.length : false;
  const retryFen =
    retryItem && retryPuzzle
      ? fens[retryItem.ply - 1] ?? retryPuzzle.fen ?? fens[0] ?? ""
      : fens[0] ?? "";

  const retryLineFens = useMemo(() => {
    if (!retryPuzzle || !retryFen) return [];
    const list = [retryFen];
    const chess = new Chess(retryFen);
    for (const uci of retryPuzzle.solutionUci) {
      const move = parseUci(uci);
      if (!move) break;
      try {
        if (!chess.move(move)) break;
      } catch {
        break;
      }
      list.push(chess.fen());
    }
    return list;
  }, [retryPuzzle, retryFen]);

  const replayTotal = retryPuzzle
    ? Math.min(retryPuzzle.solutionSan.length, retryLineFens.length - 1)
    : 0;

  useEffect(() => {
    if (
      !retry ||
      !retry.solved ||
      !retryItem ||
      !retryPuzzle ||
      retry.replayPly >= replayTotal
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      setRetry((state) =>
        state && state.solved && state.index === retry.index
          ? {
              ...state,
              replayPly: Math.min(replayTotal, state.replayPly + 1),
            }
          : state,
      );
    }, REVIEW_SETTINGS.replayDelayMs);
    return () => window.clearTimeout(timer);
  }, [
    retry?.solved,
    retry?.replayPly,
    retry?.index,
    replayTotal,
    retryItem,
    retryPuzzle,
  ]);

  useEffect(() => {
    if (!retry) return;
    const id = retry.solved
      ? retryHasNext
        ? "review-retry-next"
        : "review-retry-back"
      : "review-retry-hint";
    if (typeof document !== "undefined") {
      const element = document.getElementById(id) as HTMLButtonElement | null;
      if (element && !element.disabled) element.focus();
    }
  }, [retry?.index, retry?.solved]);

  const opening = game.opening.ecoName ?? game.opening.ecoCode ?? "Opening";
  const isSummary = current === 0 || current === maxStep;
  const shownMove =
    current >= 1 && current <= maxStep - 1 ? moves[current - 1] ?? null : null;
  const moveText =
    current === 0
      ? "Starting position"
      : current === maxStep
        ? "Final position"
        : shownMove
          ? moveHeading(shownMove)
          : "Starting position";

  const countBands = (byUser: boolean) => {
    let inaccuracy = 0;
    let mistake = 0;
    let blunder = 0;
    for (const entry of moves) {
      if (entry.byUser !== byUser) continue;
      if (entry.grade === "inaccuracy") inaccuracy += 1;
      else if (entry.grade === "mistake") mistake += 1;
      else if (entry.grade === "blunder") blunder += 1;
    }
    return { inaccuracy, mistake, blunder };
  };
  const userCounts = countBands(true);
  const opponentCounts = countBands(false);

  const summaryLine1 = `${opening}. You played ${
    game.userColor === "white" ? "White" : "Black"
  }. Your accuracy ${accuracyText(review.accuracy.user)}, opponent ${accuracyText(
    review.accuracy.opponent,
  )}.${
    keyMoments.length > 0 ? ` Key moments: ${keyMoments.length}.` : ""
  }`;
  const summaryLine2 = `You: ${userCounts.inaccuracy} inaccuracies, ${userCounts.mistake} mistakes, ${userCounts.blunder} blunders · Opponent: ${opponentCounts.inaccuracy}, ${opponentCounts.mistake}, ${opponentCounts.blunder}.`;
  const summaryBody = (
    <>
      <span className="block">{summaryLine1}</span>
      <span className="block">{summaryLine2}</span>
    </>
  );
  const summaryNote = game.timeClass
    ? `${resultLabel(game.result)} · ${game.timeClass}`
    : undefined;

  let moveBody: string | null = null;
  let moveBadge: ReactNode = undefined;
  let bubbleTone: CoachBubbleProps["tone"] = "muted";
  let moveNote: CoachBubbleProps["note"] = undefined;

  const markers: BoardMarker[] = [];
  const arrows: BoardArrow[] = [];

  if (shownMove) {
    const grade = shownMove.grade ?? null;
    const missed = shownMove.missed ?? null;
    const label = verdictLabel(grade, missed);
    if (label) {
      moveBadge = <Pill tone={verdictTone(grade, missed)}>{label}</Pill>;
    }
    if (missed || grade === "mistake" || grade === "blunder") {
      bubbleTone = "warning";
    } else if (grade === "best" || grade === "excellent") {
      bubbleTone = "success";
    }
    if (!grade) {
      moveBody = "No evaluation is stored for this move.";
    } else if (isFlagged(grade)) {
      moveBody =
        typeof shownMove.why === "string" && shownMove.why
          ? shownMove.why
          : explainReviewMove(shownMove);
    } else {
      moveBody = clearMoveLine(shownMove);
    }
    const bestDiffers =
      Boolean(shownMove.bestMoveSan) &&
      (shownMove.bestMoveUci
        ? shownMove.bestMoveUci !== shownMove.uci
        : shownMove.bestMoveSan !== shownMove.san);
    const bestSan = bestDiffers ? shownMove.bestMoveSan : null;
    moveNote = {
      text: `Eval ${formatEvalText(shownMove.evalAfter)}${
        bestSan ? ` · Best ${bestSan}` : ""
      }`,
    };
    if (shownMove.uci.length >= 4) {
      markers.push(
        { square: shownMove.uci.slice(0, 2), kind: "danger" },
        { square: shownMove.uci.slice(2, 4), kind: "target" },
      );
    }
    if (
      isFlagged(grade) &&
      shownMove.bestMoveUci &&
      shownMove.bestMoveUci.length >= 4 &&
      shownMove.bestMoveUci !== shownMove.uci
    ) {
      arrows.push({
        from: shownMove.bestMoveUci.slice(0, 2),
        to: shownMove.bestMoveUci.slice(2, 4),
        kind: "warning",
      });
    }
  }

  const retryActive = Boolean(retry && retryItem && retryPuzzle);
  let retryHeading = "Find a better move";
  let retryBody = "";
  let retryNote = "";
  let retryTone: CoachBubbleProps["tone"] = "muted";
  let retryArrows: BoardArrow[] = [];
  let retryFenNow = retryFen;
  if (retry && retryItem && retryPuzzle) {
    const bestUci =
      retryPuzzle.solutionUci[0] ?? retryPuzzle.bestMove.uci ?? "";
    const bestSan =
      retryPuzzle.bestMove.san || retryPuzzle.solutionSan[0] || "";
    const playedSan = retryPuzzle.source.playedSan;
    const bestMove = parseUci(bestUci);
    const queueNote = `Puzzle ${retryPosition} of ${retryTotal} · ungraded`;
    const solvingBody = `In this game you played ${playedSan} (move ${retryPuzzle.source.moveNumber}). Find the move the engine preferred.`;
    let showArrow = false;
    if (retry.solved) {
      retryHeading = `Correct — ${bestSan}`;
      retryBody = `${bestSan} is the move. In the game you played ${playedSan}.`;
      retryNote = `Line: ${retryPuzzle.solutionSan.slice(0, 6).join(" ")}`;
      retryTone = "success";
      showArrow = true;
    } else if (retry.wrongSan !== null) {
      retryHeading = "Not quite";
      retryBody = `${retry.wrongSan} isn't the move. The engine preferred ${bestSan}.`;
      retryNote = queueNote;
      retryTone = "warning";
      showArrow = true;
    } else if (retry.revealed) {
      retryHeading = "Find a better move";
      retryBody = `${solvingBody} Play ${bestSan} (${bestMove?.from ?? ""} → ${bestMove?.to ?? ""}).`;
      retryNote = queueNote;
      showArrow = true;
    } else {
      retryBody = solvingBody;
      retryNote = queueNote;
    }
    if (showArrow && bestMove) {
      retryArrows = [
        { from: bestMove.from, to: bestMove.to, kind: "warning" },
      ];
    }
    if (retry.solved) {
      retryFenNow =
        retryLineFens[
          Math.min(retryLineFens.length - 1, Math.max(0, retry.replayPly))
        ] ?? retryFen;
    }
  }

  let announcement: string;
  if (retryActive) {
    announcement = `${retryHeading}. ${retryBody}${retryNote ? ` ${retryNote}` : ""}`;
  } else if (moves.length === 0) {
    announcement =
      "Moves unavailable. This game's stored moves could not be replayed.";
  } else if (isSummary) {
    announcement = `Game summary. Your accuracy ${accuracyNumber(
      review.accuracy.user,
    )} percent, opponent ${accuracyNumber(
      review.accuracy.opponent,
    )} percent. ${keyMoments.length} key moments.`;
  } else {
    const verdictWord = shownMove
      ? verdictLabel(shownMove.grade ?? null, shownMove.missed ?? null) ??
        "no verdict"
      : "no verdict";
    announcement = `${moveText}, ${
      shownMove?.byUser ? "your move" : "opponent move"
    }, ${verdictWord}. ${moveBody ?? ""} Evaluation ${formatEvalText(
      shownMove?.evalAfter,
    )}.`;
  }

  const passedKeys = keyPlies.filter((ply) => ply <= current).length;
  const keyCount = `${passedKeys}/${keyPlies.length}`;
  const previousKey = [...keyPlies].reverse().find((ply) => ply < current);
  const nextKey = keyPlies.find((ply) => ply > current);
  const nextKeyIndex = nextKey !== undefined ? keyPlies.indexOf(nextKey) + 1 : 0;
  const shownRetryIndex = shownMove
    ? allRetryable.findIndex((item) => item.ply === shownMove.ply)
    : -1;

  const valueText = (target: number): string => {
    if (moves.length === 0) return "Review unavailable";
    if (target <= 0) return "Starting position";
    if (target >= maxStep) return "Final position";
    const entry = moves[target - 1];
    if (!entry) return "Starting position";
    const label =
      verdictLabel(entry.grade ?? null, entry.missed ?? null) ?? "no verdict";
    return `After ${moveHeading(entry)}, ${label}, evaluation ${formatEvalText(
      entry.evalAfter,
    )}`;
  };

  const seek = (target: number) => {
    setStep(Math.max(0, Math.min(maxStep, target)));
  };

  const startRetry = (index: number) => {
    setRetry({
      index,
      start: index,
      revealed: false,
      wrongSan: null,
      solved: false,
      replayPly: 0,
    });
  };

  const exitRetry = () => setRetry(null);

  const advanceRetry = () => {
    if (!retry || !retryHasNext) return;
    setRetry({
      index: retry.index + 1,
      start: retry.start,
      revealed: false,
      wrongSan: null,
      solved: false,
      replayPly: 0,
    });
  };

  const handleHint = () => {
    if (!retry || retry.solved || retry.revealed || retry.wrongSan !== null) {
      return;
    }
    setRetry({ ...retry, revealed: true });
  };

  const skipRetry = () => {
    if (!retry || !retryItem) return;
    setStep(retryItem.ply);
    if (retryHasNext) advanceRetry();
    else setRetry(null);
  };

  const attemptRetry = (from: string, to: string): AttemptOutcome => {
    if (!retry || !retryItem || !retryPuzzle || retry.solved) {
      return "ignored";
    }
    const expectedUci = retryPuzzle.solutionUci[0];
    if (!expectedUci) return "ignored";
    const chess = new Chess(retryFen);
    try {
      const piece = chess.get(from as Square);
      let promotion: Promotion | undefined;
      if (
        piece?.type === "p" &&
        ((piece.color === "w" && to.endsWith("8")) ||
          (piece.color === "b" && to.endsWith("1")))
      ) {
        const parsed = parseUci(expectedUci);
        promotion =
          parsed && parsed.from === from && parsed.to === to
            ? parsed.promotion ?? "q"
            : "q";
      }
      const played = chess.move({
        from: from as Square,
        to: to as Square,
        ...(promotion ? { promotion } : {}),
      });
      if (!played) return "ignored";
      const playedUci = `${played.from}${played.to}${played.promotion ?? ""}`;
      if (
        playedUci === expectedUci ||
        played.san === retryPuzzle.solutionSan[0]
      ) {
        setStep(retryItem.ply);
        setRetry({ ...retry, wrongSan: null, solved: true, replayPly: 1 });
        return "correct";
      }
      setStep(retryItem.ply);
      setRetry({
        ...retry,
        wrongSan: played.san,
        solved: false,
        replayPly: 0,
      });
      return "wrong";
    } catch {
      return "ignored";
    }
  };

  const meterNode = (
    <ReviewMeter
      points={points}
      step={current}
      onSeek={seek}
      valueText={valueText}
      keyPlies={keyPlies}
      dangerPlies={dangerPlies}
      keyCount={keyCount}
      onPrevMistake={() => {
        if (previousKey !== undefined) seek(previousKey);
      }}
      prevDisabled={previousKey === undefined}
    />
  );

  let coach: CoachBubbleProps;
  let actions: ReactNode;
  let meter: PracticeShellProps["meter"];
  let actionColumns: 2 | 3 = 3;

  if (moves.length === 0) {
    coach = {
      heading: "Moves unavailable",
      children: "This game's stored moves could not be replayed.",
      tall: true,
    };
    meter = { value: 0, max: 1, label: "Review progress" };
    actions = (
      <Button
        variant="secondary"
        block
        className="col-span-3"
        onClick={onExit}
      >
        Back
      </Button>
    );
  } else if (retryActive && retry) {
    coach = {
      heading: retryHeading,
      side: game.userColor,
      tone: retryTone,
      badge: <Pill tone="neutral">Retry</Pill>,
      children: retryBody,
      note: { text: retryNote },
      tall: true,
    };
    meter = {
      value: retryPosition,
      max: retryTotal,
      label: `Retry progress, mistake ${retryPosition} of ${retryTotal}`,
      count: `${retryPosition}/${retryTotal}`,
    };
    actionColumns = retry.solved ? 2 : 3;
    actions = retry.solved ? (
      <>
        <Button
          id="review-retry-exit"
          variant="secondary"
          size="sm"
          block
          onClick={exitRetry}
        >
          Exit retry
        </Button>
        {retryHasNext ? (
          <Button
            id="review-retry-next"
            variant="primary"
            size="sm"
            block
            onClick={advanceRetry}
          >
            Next mistake
          </Button>
        ) : (
          <Button
            id="review-retry-back"
            variant="primary"
            size="sm"
            block
            onClick={exitRetry}
          >
            Back to review
          </Button>
        )}
      </>
    ) : (
      <>
        <Button
          id="review-retry-hint"
          variant="secondary"
          size="sm"
          stacked
          block
          icon={<HintIcon className="h-5 w-5" />}
          disabled={retry.revealed || retry.wrongSan !== null}
          onClick={handleHint}
        >
          Hint
        </Button>
        <Button
          id="review-retry-exit"
          variant="secondary"
          size="sm"
          stacked
          block
          icon={<ChevronLeftIcon className="h-5 w-5" />}
          onClick={exitRetry}
        >
          Exit retry
        </Button>
        <Button
          id="review-retry-skip"
          variant="secondary"
          size="sm"
          stacked
          block
          icon={<ChevronRightIcon className="h-5 w-5" />}
          onClick={skipRetry}
        >
          Skip
        </Button>
      </>
    );
  } else if (isSummary) {
    coach = {
      heading: "Game summary",
      badge: (
        <Pill tone={resultTone(game.result)}>{resultLabel(game.result)}</Pill>
      ),
      children: summaryBody,
      note: summaryNote ? { text: summaryNote } : undefined,
      tall: true,
    };
    meter = { node: meterNode, label: "Evaluation meter" };
    actions =
      current === maxStep ? (
        <>
          <Button
            variant="secondary"
            size="sm"
            block
            onClick={() => seek(current - 1)}
          >
            Back
          </Button>
          <Button
            variant="secondary"
            size="sm"
            block
            onClick={() => seek(0)}
          >
            Review again
          </Button>
          <Button
            variant="primary"
            size="sm"
            block
            disabled={!nextGame}
            aria-label={
              nextGame ? `Next game vs ${nextGame.opponent}` : undefined
            }
            onClick={() => {
              if (nextGame) onOpenGame(nextGame.id);
            }}
          >
            Next game
          </Button>
        </>
      ) : (
        <>
          <Button
            variant="secondary"
            size="sm"
            stacked
            block
            icon={<ChevronLeftIcon className="h-5 w-5" />}
            disabled
            onClick={() => seek(0)}
          >
            Back
          </Button>
          <Button
            variant="secondary"
            size="sm"
            stacked
            block
            icon={<ChevronRightIcon className="h-5 w-5" />}
            onClick={() => seek(current + 1)}
          >
            Forward
          </Button>
          <Button
            variant="secondary"
            size="sm"
            block
            disabled={nextKey === undefined}
            aria-label={
              nextKey !== undefined
                ? `Next mistake, key moment ${nextKeyIndex} of ${keyPlies.length}`
                : undefined
            }
            onClick={() => {
              if (nextKey !== undefined) seek(nextKey);
            }}
          >
            Next mistake
          </Button>
        </>
      );
  } else {
    coach = {
      heading: moveText,
      side: shownMove ? moverColor(shownMove) : undefined,
      tone: bubbleTone,
      badge: moveBadge,
      children: moveBody ?? undefined,
      note: moveNote,
      tall: true,
      action:
        shownRetryIndex >= 0 ? (
          <Button
            variant="primary"
            size="sm"
            block
            onClick={() => startRetry(shownRetryIndex)}
          >
            Retry this move
          </Button>
        ) : undefined,
    };
    meter = { node: meterNode, label: "Evaluation meter" };
    actions = (
      <>
        <Button
          variant="secondary"
          size="sm"
          stacked
          block
          icon={<ChevronLeftIcon className="h-5 w-5" />}
          disabled={current <= 0}
          onClick={() => seek(current - 1)}
        >
          Back
        </Button>
        <Button
          variant="secondary"
          size="sm"
          stacked
          block
          icon={<ChevronRightIcon className="h-5 w-5" />}
          disabled={current >= maxStep}
          onClick={() => seek(current + 1)}
        >
          Forward
        </Button>
        <Button
          variant="secondary"
          size="sm"
          block
          disabled={nextKey === undefined}
          aria-label={
            nextKey !== undefined
              ? `Next mistake, key moment ${nextKeyIndex} of ${keyPlies.length}`
              : undefined
          }
          onClick={() => {
            if (nextKey !== undefined) seek(nextKey);
          }}
        >
          Next mistake
        </Button>
      </>
    );
  }

  const boardFen = retryActive ? retryFenNow : fens[current] ?? fens[0];
  const boardMarkers = retryActive ? [] : markers;
  const boardArrows = retryActive ? retryArrows : arrows;
  const boardInteractive =
    retryActive && retry && !retry.solved ? game.userColor : undefined;
  const boardAttempt =
    retryActive && retry && !retry.solved ? attemptRetry : undefined;
  const boardLabel = retryActive
    ? `Game review board, you played ${game.userColor}, retry position.`
    : `Game review board, you played ${game.userColor}, ${moveText}.`;

  return (
    <div className="player-screen">
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </p>
      <PracticeShell
        back={{ label: "Back", onClick: onExit }}
        title="Game review"
        coach={coach}
        meter={meter}
        actions={actions}
        actionColumns={actionColumns}
      >
        <ChessBoard
          fen={boardFen}
          orientation={game.userColor}
          interactiveColor={boardInteractive}
          markers={boardMarkers}
          arrows={boardArrows}
          animatePosition
          onAttempt={boardAttempt}
          ariaLabel={boardLabel}
          ariaDescription={`Game review. ${announcement}`}
        />
      </PracticeShell>
    </div>
  );
}
