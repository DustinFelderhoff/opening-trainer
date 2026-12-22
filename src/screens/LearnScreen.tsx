import { useEffect, useRef, useState } from "react";
import { BoardInstruction } from "../components/BoardInstruction";
import { ChessBoard } from "../components/ChessBoard";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PlayIcon,
} from "../components/Icons";
import { repertoire } from "../data";
import { sideToMoveName } from "../lib/chessText";
import { fenAfterMoves, moveColorAt } from "../lib/drill";
import {
  branchAlternatives,
  buildLessonTree,
  extendToLeaf,
  nodeAtPath,
  walkedLines,
  type LessonNode,
} from "../lib/lessonTree";
import { formatMoveLabel, formatMoveSequence } from "../lib/moveText";
import type { Color, OpeningLine } from "../lib/types";

const INITIAL_LESSON_PLIES = 8;

const LINES_BY_COLOR: Record<Color, OpeningLine[]> = {
  white: repertoire.openings.filter((opening) => opening.color === "white"),
  black: repertoire.openings.filter((opening) => opening.color === "black"),
};

const LESSON_TREES: Record<Color, LessonNode> = {
  white: buildLessonTree(LINES_BY_COLOR.white),
  black: buildLessonTree(LINES_BY_COLOR.black),
};

interface LearnScreenProps {
  line: OpeningLine;
  guideTitle?: string;
  onExit: () => void;
  onDrill: (lineId?: string) => void;
  onLearned: (lineId: string) => void;
}

interface MoveCell {
  index: number;
  san: string;
  isUserMove: boolean;
}

interface MoveRow {
  number: number;
  white: MoveCell | null;
  black: MoveCell | null;
}

function buildRows(moves: string[], userColor: Color): MoveRow[] {
  const rows: MoveRow[] = [];
  for (let index = 0; index < moves.length; index += 2) {
    const white: MoveCell = {
      index,
      san: moves[index],
      isUserMove: moveColorAt(index) === userColor,
    };
    const blackIndex = index + 1;
    const black: MoveCell | null =
      blackIndex < moves.length
        ? {
            index: blackIndex,
            san: moves[blackIndex],
            isUserMove: moveColorAt(blackIndex) === userColor,
          }
        : null;
    rows.push({ number: index / 2 + 1, white, black });
  }
  return rows;
}

export function LearnScreen({
  line,
  guideTitle,
  onExit,
  onDrill,
  onLearned,
}: LearnScreenProps) {
  const tree = LESSON_TREES[line.color];
  const colorLines = LINES_BY_COLOR[line.color];
  const title = guideTitle ?? line.name;
  const [guide, setGuide] = useState<string[]>(() =>
    guideTitle
      ? extendToLeaf(tree, [])
      : extendToLeaf(
          tree,
          line.moves,
          Math.max(line.moves.length, INITIAL_LESSON_PLIES),
        ),
  );
  const [step, setStep] = useState(0);
  const notifiedRef = useRef<Set<string>>(new Set());
  const total = guide.length;
  const final = step >= total;
  const walked = walkedLines(colorLines, guide);
  const walkedKey = walked.map((opening) => opening.id).join("|");

  useEffect(() => {
    if (!final) {
      return;
    }
    const targetIds = guideTitle
      ? walkedKey
        ? walkedKey.split("|")
        : []
      : [line.id];
    const fresh = targetIds.filter((id) => !notifiedRef.current.has(id));
    for (const id of fresh) {
      notifiedRef.current.add(id);
      onLearned(id);
    }
  }, [final, guideTitle, line.id, walkedKey, onLearned]);

  const path = guide.slice(0, step);
  const node = nodeAtPath(tree, path);
  const nextInGuide = final ? null : guide[step];
  const midAlternatives = final
    ? []
    : (node?.children ?? []).filter((child) => child.move !== nextInGuide);
  const continuationOptions = final ? (node?.children ?? []) : [];
  const finalAlternatives = final ? branchAlternatives(tree, guide) : [];
  const firstBranchPly =
    finalAlternatives.length > 0 ? finalAlternatives[0].ply : -1;
  const firstBranchOptions = finalAlternatives.filter(
    (option) => option.ply === firstBranchPly,
  );
  const drillLineId =
    [...walked].sort((a, b) => b.moves.length - a.moves.length)[0]?.id ?? line.id;

  const goTo = (moves: string[]) => {
    setGuide(extendToLeaf(tree, moves));
    setStep(moves.length);
  };

  const rows = buildRows(guide, line.color);
  const fen = fenAfterMoves(guide, step);
  const lastMoveLabel =
    step > 0 ? formatMoveLabel(step - 1, guide[step - 1]) : null;
  const nextMoveLabel = !final ? formatMoveLabel(step, guide[step]) : null;

  const statusMessage =
    step === 0
      ? `Tap Next to play ${nextMoveLabel} — step through at your own pace.`
      : final
        ? continuationOptions.length > 0
          ? "Step complete. Pick a continuation or another variation below."
          : "Variation complete. Pick another variation below or tap Drill this line."
        : `Just played ${lastMoveLabel}. Next: ${nextMoveLabel}.`;

  const sideToMove = sideToMoveName(fen);
  const playedMoves =
    step > 0 ? formatMoveSequence(guide.slice(0, step)) : "none";
  const boardLabel = `Chessboard for ${title}. ${sideToMove} to move. ${
    lastMoveLabel ? `Last move ${lastMoveLabel}.` : "Starting position."
  }`;
  const boardDescription = `Learn mode. You play ${
    line.color === "white" ? "White" : "Black"
  }. Side to move: ${sideToMove}. Step ${step} of ${total}. Moves played: ${playedMoves}.`;

  return (
    <div className="space-y-4">
      <header>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <button
            type="button"
            onClick={onExit}
            className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-xl px-2 pr-3 text-sm font-semibold text-ink-soft hover:text-ink"
          >
            <ChevronLeftIcon className="h-5 w-5" />
            Openings
          </button>
          <p className="text-sm font-bold uppercase tracking-[0.18em] text-amber">
            Learn · {line.color === "white" ? "You play White" : "You play Black"}
          </p>
        </div>
        <h1 className="mt-1 font-display text-2xl font-semibold leading-tight text-ink">
          {title}
        </h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-soft">
          <span className="rounded-lg bg-sand px-2 py-1 font-bold tracking-wide text-ink-soft">
            {line.eco}
          </span>
          <span>{total} plies</span>
          <span aria-hidden="true">·</span>
          <span>
            Step {step} of {total}
          </span>
        </div>
      </header>

      <div className="-mx-4">
        <BoardInstruction>{statusMessage}</BoardInstruction>
        <ChessBoard
          fen={fen}
          orientation={line.color}
          animatePosition
          ariaLabel={boardLabel}
          ariaDescription={boardDescription}
        />
      </div>

      {!final && midAlternatives.length > 0 && (
        <section
          aria-labelledby="other-moves-heading"
          className="rounded-2xl border border-paper-deep bg-card p-3 shadow-sm"
        >
          <h2
            id="other-moves-heading"
            className="text-sm font-bold uppercase tracking-[0.14em] text-ink-soft"
          >
            {moveColorAt(step) !== line.color
              ? "Other opponent replies"
              : "Other moves in this opening"}
          </h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {midAlternatives.map((child) => (
              <button
                key={child.move}
                type="button"
                onClick={() => goTo([...path, child.move])}
                className="min-h-11 rounded-xl border border-paper-deep bg-paper px-3 text-sm font-semibold text-ink hover:bg-paper-deep"
              >
                {formatMoveLabel(step, child.move)}
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={step === 0}
          onClick={() => setStep((current) => Math.max(0, current - 1))}
          className="flex min-h-13 items-center justify-center gap-1.5 rounded-2xl border border-paper-deep bg-card px-4 text-sm font-semibold text-ink transition-colors hover:bg-paper disabled:cursor-not-allowed disabled:opacity-45"
        >
          <ChevronLeftIcon className="h-5 w-5" />
          Back
        </button>
        <button
          type="button"
          disabled={final}
          onClick={() => setStep((current) => Math.min(total, current + 1))}
          className="flex min-h-13 items-center justify-center gap-1.5 rounded-2xl bg-pine px-4 text-sm font-semibold text-white transition-colors hover:bg-pine-light disabled:cursor-not-allowed disabled:opacity-45"
        >
          {nextMoveLabel ? `Next: ${nextMoveLabel}` : "Next"}
          <ChevronRightIcon className="h-5 w-5 shrink-0" />
        </button>
      </div>

      {final && (
        <button
          type="button"
          onClick={() => onDrill(drillLineId)}
          className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-amber px-5 text-base font-semibold text-white shadow-sm transition-colors hover:bg-amber/90"
        >
          <PlayIcon className="h-5 w-5" />
          Drill this line
        </button>
      )}

      {final && (continuationOptions.length > 0 || firstBranchOptions.length > 0) && (
        <section
          aria-labelledby="variations-heading"
          className="rounded-2xl border border-paper-deep bg-card p-4 shadow-sm"
        >
          <h2
            id="variations-heading"
            className="font-display text-lg font-semibold text-ink"
          >
            Keep learning this opening
          </h2>
          {continuationOptions.length > 0 && (
            <>
              <p className="mt-1 text-sm text-ink-soft">Continue this variation:</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {continuationOptions.map((child) => (
                  <button
                    key={child.move}
                    type="button"
                    onClick={() => goTo([...path, child.move])}
                    className="min-h-11 rounded-xl border border-paper-deep bg-paper px-3 text-sm font-semibold text-ink hover:bg-paper-deep"
                  >
                    {formatMoveLabel(guide.length, child.move)}
                  </button>
                ))}
              </div>
            </>
          )}
          {firstBranchOptions.length > 0 && (
            <>
              <p className="mt-3 text-sm text-ink-soft">
                {moveColorAt(firstBranchOptions[0].ply) !== line.color
                  ? "Try another opponent reply:"
                  : "Try another move:"}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {firstBranchOptions.map((option) => (
                  <button
                    key={`${option.ply}-${option.move}`}
                    type="button"
                    onClick={() => goTo([...option.prefix, option.move])}
                    className="min-h-11 rounded-xl border border-paper-deep bg-paper px-3 text-sm font-semibold text-ink hover:bg-paper-deep"
                  >
                    {formatMoveLabel(option.ply, option.move)}
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      <section className="rounded-3xl border border-paper-deep bg-card p-4 shadow-sm">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-display text-lg font-semibold text-ink">Move list</h2>
          <p className="text-sm text-ink-soft">
            <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-amber align-middle" />
            your moves
          </p>
        </div>
        <p className="mt-1 text-sm text-ink-soft">
          Tap any move to jump to that position.
        </p>
        <div className="mt-3 rounded-2xl border border-paper-deep bg-paper/60">
          <ol className="divide-y divide-paper-deep/70">
            {rows.map((row) => (
              <li
                key={row.number}
                className="grid grid-cols-[2.25rem_1fr_1fr] items-center gap-1 px-2.5 py-1"
              >
                <span className="text-sm font-semibold tabular-nums text-ink-soft">
                  {row.number}.
                </span>
                {[row.white, row.black].map((cell, column) =>
                  cell ? (
                    <button
                      key={cell.index}
                      type="button"
                      onClick={() => setStep(cell.index + 1)}
                      aria-label={`Jump to move ${formatMoveLabel(cell.index, cell.san)}`}
                      className={`flex min-h-11 items-center rounded-lg px-2 text-left text-sm font-semibold tabular-nums transition-colors ${
                        cell.index === step - 1
                          ? "bg-amber-soft text-ink ring-1 ring-amber/50"
                          : cell.index < step
                            ? cell.isUserMove
                              ? "text-pine"
                              : "text-ink"
                            : "text-ink-soft hover:bg-card hover:text-ink"
                      }`}
                    >
                      {cell.san}
                      {cell.isUserMove && (
                        <span
                          className="ml-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  ) : (
                    <span key={`empty-${column}`} aria-hidden="true" />
                  ),
                )}
              </li>
            ))}
          </ol>
        </div>
      </section>
    </div>
  );
}
