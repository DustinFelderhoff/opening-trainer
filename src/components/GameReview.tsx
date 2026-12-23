import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChessBoard, type BoardArrow, type BoardMarker } from "./ChessBoard";
import { ReviewMeter, type ReviewMeterPoint } from "./ReviewMeter";
import {
  Button,
  Pill,
  PracticeShell,
  type CoachBubbleProps,
  type PracticeShellProps,
} from "./ui";
import { ChevronLeftIcon, ChevronRightIcon } from "./Icons";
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
  verdictLabel,
  verdictTone,
} from "../lib/gameReviewFormat";

export interface GameReviewProps {
  game: CoachGame;
  /** Pack puzzles for this game (source.gameUrl === game.url); used by retry in B-R3. */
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
  nextGame,
  onOpenGame,
  onExit,
}: GameReviewProps) {
  const review = game.review!;
  const [step, setStep] = useState(0);

  useEffect(() => {
    setStep(0);
  }, [game.id]);

  const derived = useMemo(() => deriveLegacyMoves(review), [review]);
  const replay = useMemo(() => replaySanPrefix(derived), [derived]);
  const moves = replay.moves;
  const fens = replay.fens;
  const maxStep = moves.length;
  const current = Math.max(0, Math.min(maxStep, step));

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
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
  }, [current, maxStep]);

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
      moveBadge = (
        <Pill tone={verdictTone(grade, missed)}>{label}</Pill>
      );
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

  let announcement: string;
  if (moves.length === 0) {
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

  const valueText = (target: number): string => {
    if (moves.length === 0) return "Review unavailable";
    if (target <= 0) return "Starting position";
    if (target >= maxStep) return "Final position";
    const entry = moves[target - 1];
    if (!entry) return "Starting position";
    const label = (
      verdictLabel(entry.grade ?? null, entry.missed ?? null) ?? "no verdict"
    ).toLowerCase();
    return `After ${moveHeading(entry)}, ${label}, evaluation ${formatEvalText(
      entry.evalAfter,
    )}`;
  };

  const seek = (target: number) => {
    setStep(Math.max(0, Math.min(maxStep, target)));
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
  } else if (isSummary) {
    coach = {
      heading: "Game summary",
      badge: <Pill tone={resultTone(game.result)}>{resultLabel(game.result)}</Pill>,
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
      >
        <ChessBoard
          fen={fens[current] ?? fens[0]}
          orientation={game.userColor}
          markers={markers}
          arrows={arrows}
          animatePosition
          ariaLabel={`Game review board, you played ${game.userColor}, ${moveText}.`}
          ariaDescription={`Game review. ${announcement}`}
        />
      </PracticeShell>
    </div>
  );
}
