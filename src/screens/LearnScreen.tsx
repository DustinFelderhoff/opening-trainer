import { useEffect, useMemo, useRef, useState } from "react";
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
import { explainMove } from "../lib/moveExplain";
import { formatMoveLabel, formatMoveSequence } from "../lib/moveText";
import { getMetaValue, setMetaValue } from "../lib/storage";
import type { Color, OpeningLine } from "../lib/types";

const INITIAL_LESSON_PLIES = 8;
const LEARN_EXPLAIN_KEY = "learnExplain";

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
  const [explain, setExplain] = useState(false);
  const explainTouchedRef = useRef(false);
  const notifiedRef = useRef<Set<string>>(new Set());
  const total = guide.length;
  const final = step >= total;
  const walked = walkedLines(colorLines, guide);
  const walkedKey = walked.map((opening) => opening.id).join("|");

  useEffect(() => {
    let active = true;
    void getMetaValue(LEARN_EXPLAIN_KEY)
      .then((value) => {
        if (active && !explainTouchedRef.current) {
          setExplain(value === true);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const toggleExplain = () => {
    explainTouchedRef.current = true;
    const next = !explain;
    setExplain(next);
    void setMetaValue(LEARN_EXPLAIN_KEY, next).catch(() => undefined);
  };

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

  const explanationPly = final ? Math.max(0, total - 1) : step;
  const explanation = useMemo(
    () => (explain ? explainMove(guide, explanationPly) : null),
    [explain, guide, explanationPly],
  );
  const compactStatus = final
    ? "Variation complete."
    : step === 0
      ? `Next: ${nextMoveLabel}`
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
    <div className="puzzle-player puzzle-player--learn">
      <header className="flex h-12 shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={onExit}
          className="-ml-2 inline-flex h-11 shrink-0 items-center gap-1 rounded-xl px-2 pr-2 text-sm font-semibold text-ink-soft hover:text-ink"
        >
          <ChevronLeftIcon className="h-5 w-5" />
          Openings
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-display text-base font-semibold leading-tight text-ink">
            {title}
          </h1>
          <p className="truncate text-sm leading-tight text-ink-soft">
            Learn · Step {step} of {total} · {line.eco} ·{" "}
            {line.color === "white" ? "White" : "Black"}
          </p>
        </div>
      </header>

      <div className="puzzle-board-area puzzle-board-area--learn -mx-4">
        <ChessBoard
          fen={fen}
          orientation={line.color}
          animatePosition
          ariaLabel={boardLabel}
          ariaDescription={boardDescription}
        />
      </div>

      <div className="flex h-[15.25rem] min-h-0 shrink-0 flex-col gap-2">
        <p role="status" aria-live="polite" className="sr-only">
          {statusMessage}
        </p>
        <div className="flex h-[5.75rem] min-h-0 shrink-0 items-stretch gap-2">
          <div className="flex h-full min-h-0 min-w-0 flex-1 items-start gap-2 rounded-2xl border border-paper-deep bg-card px-3 py-2 text-sm leading-snug text-ink-soft shadow-sm">
            <span
              aria-hidden="true"
              className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-amber"
            />
            <div
              role="region"
              aria-label="Lesson instructions"
              tabIndex={0}
              className="h-full min-h-0 min-w-0 flex-1 overflow-y-auto"
            >
              {explain && explanation ? (
                <>
                  <p className="font-semibold text-ink">{explanation}</p>
                  <p className="mt-0.5">{compactStatus}</p>
                </>
              ) : (
                <p>{statusMessage}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={explain}
            onClick={toggleExplain}
            className="flex h-full min-h-11 w-[5.5rem] shrink-0 flex-col items-center justify-center gap-1 rounded-2xl border border-paper-deep bg-card px-1 py-1 text-sm font-semibold leading-tight text-ink shadow-sm transition-colors hover:bg-paper"
          >
            <span>Explain moves</span>
            <span
              aria-hidden="true"
              className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                explain ? "bg-pine-light" : "bg-sand"
              }`}
            >
              <span
                className={`absolute top-0.5 h-4 w-4 rounded-full bg-ink transition-transform ${
                  explain ? "translate-x-4" : "translate-x-0.5"
                }`}
              />
            </span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={step === 0}
            onClick={() => setStep((current) => Math.max(0, current - 1))}
            className="flex min-h-12 items-center justify-center gap-1.5 rounded-2xl border border-paper-deep bg-card px-4 text-sm font-semibold text-ink transition-colors hover:bg-paper disabled:cursor-not-allowed disabled:opacity-45"
          >
            <ChevronLeftIcon className="h-5 w-5" />
            Back
          </button>
          {final ? (
            <button
              type="button"
              onClick={() => onDrill(drillLineId)}
              className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-amber px-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-amber/90"
            >
              <PlayIcon className="h-5 w-5 shrink-0" />
              Drill this line
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setStep((current) => Math.min(total, current + 1))}
              className="flex min-h-12 items-center justify-center gap-1.5 rounded-2xl bg-pine px-4 text-sm font-semibold text-white transition-colors hover:bg-pine-light"
            >
              {nextMoveLabel ? `Next: ${nextMoveLabel}` : "Next"}
              <ChevronRightIcon className="h-5 w-5 shrink-0" />
            </button>
          )}
        </div>

        <div
          role="region"
          aria-label="Other moves and move list"
          tabIndex={0}
          className="h-[5.5rem] min-h-0 shrink-0 overflow-y-auto rounded-2xl border border-paper-deep bg-card p-2 shadow-sm"
        >
          {!final && midAlternatives.length > 0 && (
            <section aria-labelledby="other-moves-heading">
              <h2
                id="other-moves-heading"
                className="text-sm font-bold uppercase tracking-[0.12em] text-ink-soft"
              >
                {moveColorAt(step) !== line.color
                  ? "Other opponent replies"
                  : "Other moves in this opening"}
              </h2>
              <div className="mt-1 flex flex-wrap gap-2">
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

          {final && (continuationOptions.length > 0 || firstBranchOptions.length > 0) && (
            <section aria-labelledby="variations-heading">
              <h2
                id="variations-heading"
                className="font-display text-base font-semibold leading-tight text-ink"
              >
                Keep learning this opening
              </h2>
              {continuationOptions.length > 0 && (
                <>
                  <p className="mt-0.5 text-sm text-ink-soft">Continue this variation:</p>
                  <div className="mt-1 flex flex-wrap gap-2">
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
                  <p className="mt-1 text-sm text-ink-soft">
                    {moveColorAt(firstBranchOptions[0].ply) !== line.color
                      ? "Try another opponent reply:"
                      : "Try another move:"}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-2">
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

          <section
            aria-labelledby="move-list-heading"
            className={
              (final &&
                (continuationOptions.length > 0 || firstBranchOptions.length > 0)) ||
              (!final && midAlternatives.length > 0)
                ? "mt-2"
                : undefined
            }
          >
            <div className="flex items-baseline justify-between gap-2">
              <h2
                id="move-list-heading"
                className="font-display text-base font-semibold leading-tight text-ink"
              >
                Move list
              </h2>
              <p className="text-sm text-ink-soft">
                <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-amber align-middle" />
                your moves
              </p>
            </div>
            <p className="mt-0.5 text-sm text-ink-soft">
              Tap any move to jump to that position.
            </p>
            <div className="mt-1 rounded-xl border border-paper-deep bg-paper/60">
              <ol className="divide-y divide-paper-deep/70">
                {rows.map((row) => (
                  <li
                    key={row.number}
                    className="grid grid-cols-[2.25rem_1fr_1fr] items-center gap-1 px-2 py-0.5"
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
      </div>
    </div>
  );
}
