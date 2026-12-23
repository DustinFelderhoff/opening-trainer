import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChessBoard } from "../components/ChessBoard";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PlayIcon,
} from "../components/Icons";
import { Button, Eyebrow, PlayerHeader } from "../components/ui";
import { sideToMoveName } from "../lib/chessText";
import { fenAfterMoves, moveColorAt } from "../lib/drill";
import { exactLessonIdentity, hasMoreBelow } from "../lib/lessonTree";
import {
  explainEnabled,
  loadExplanations,
  reasonForMove,
  type ExplanationsContent,
} from "../lib/lessonContent";
import { formatMoveLabel, formatMoveSequence } from "../lib/moveText";
import { getMetaValue, setMetaValue } from "../lib/storage";
import type { Color, OpeningLine } from "../lib/types";

const LEARN_EXPLAIN_KEY = "learnExplain";

interface LearnScreenProps {
  line: OpeningLine;
  lineIntroduced: boolean;
  backLabel?: string;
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
  lineIntroduced,
  backLabel = "Openings",
  onExit,
  onDrill,
  onLearned,
}: LearnScreenProps) {
  const guide = line.moves;
  const [step, setStep] = useState(0);
  const [explain, setExplain] = useState(() =>
    explainEnabled(lineIntroduced, undefined),
  );
  const explainTouchedRef = useRef(false);
  const notifiedRef = useRef(false);
  const [explanations, setExplanations] = useState<ExplanationsContent>(() => ({
    lines: {},
  }));
  const total = guide.length;
  const final = step >= total;
  const identity = exactLessonIdentity(line);
  const { title, caption } = identity;

  useEffect(() => {
    let active = true;
    void loadExplanations()
      .then((content) => {
        if (active) setExplanations(content);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void getMetaValue(LEARN_EXPLAIN_KEY)
      .then((value) => {
        if (active && !explainTouchedRef.current) {
          setExplain(explainEnabled(lineIntroduced, value));
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [lineIntroduced]);

  const toggleExplain = () => {
    explainTouchedRef.current = true;
    const next = !explain;
    setExplain(next);
    void setMetaValue(LEARN_EXPLAIN_KEY, next).catch(() => undefined);
  };

  useEffect(() => {
    if (!final || notifiedRef.current) return;
    notifiedRef.current = true;
    onLearned(identity.learnedId);
  }, [final, identity.learnedId, onLearned]);

  const regionRef = useRef<HTMLDivElement | null>(null);
  const [moreBelow, setMoreBelow] = useState(false);
  const syncMoreBelow = () => {
    const element = regionRef.current;
    if (!element) return;
    setMoreBelow(
      hasMoreBelow(
        element.scrollTop,
        element.scrollHeight,
        element.clientHeight,
      ),
    );
  };
  useLayoutEffect(() => {
    syncMoreBelow();
  }, [step]);

  const rows = buildRows(guide, line.color);
  const fen = fenAfterMoves(guide, step);
  const lastMoveLabel =
    step > 0 ? formatMoveLabel(step - 1, guide[step - 1]) : null;
  const nextMoveLabel = !final ? formatMoveLabel(step, guide[step]) : null;

  const statusMessage = final
    ? "Line complete. Tap Drill this line."
    : step === 0
      ? `Tap Next to play ${nextMoveLabel}.`
      : `Just played ${lastMoveLabel}. Next: ${nextMoveLabel}.`;

  const explanationPly = final ? Math.max(0, total - 1) : step;
  const reason = useMemo(
    () =>
      explain ? reasonForMove(explanations, line.id, guide, explanationPly) : null,
    [explain, explanations, line.id, guide, explanationPly],
  );
  const compactStatus = final
    ? statusMessage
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
      <PlayerHeader
        layout="compact"
        back={{ label: backLabel, onClick: onExit }}
        title={title}
        caption={caption}
        meta={
          <>
            Learn · Step {step} of {total} · {line.eco} ·{" "}
            {line.color === "white" ? "White" : "Black"}
          </>
        }
      />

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
              {explain && reason ? (
                <>
                  <p className="font-semibold text-ink">{reason}</p>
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
          <Button
            variant="secondary"
            size="sm"
            block
            disabled={step === 0}
            onClick={() => setStep((current) => Math.max(0, current - 1))}
            icon={<ChevronLeftIcon className="h-5 w-5" />}
          >
            Back
          </Button>
          {final ? (
            <Button
              variant="primary"
              size="sm"
              block
              onClick={() => onDrill(identity.drillId)}
              icon={<PlayIcon className="h-5 w-5 shrink-0" />}
            >
              Drill this line
            </Button>
          ) : (
            <Button
              variant="primary"
              size="sm"
              block
              onClick={() => setStep((current) => Math.min(total, current + 1))}
              iconRight={<ChevronRightIcon className="h-5 w-5 shrink-0" />}
            >
              {nextMoveLabel ? `Next: ${nextMoveLabel}` : "Next"}
            </Button>
          )}
        </div>

        <div
          ref={regionRef}
          role="region"
          aria-label="Other moves and move list"
          tabIndex={0}
          onScroll={syncMoreBelow}
          className="h-[5.5rem] min-h-0 shrink-0 overflow-y-auto rounded-2xl border border-paper-deep bg-card p-2 shadow-sm"
        >
          <section aria-labelledby="move-list-heading">
            <div className="flex items-baseline justify-between gap-2">
              <Eyebrow as="p" id="move-list-heading">
                Move list
              </Eyebrow>
              <p className="text-sm text-ink-soft">
                <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-amber align-middle" />
                your moves
              </p>
            </div>
            <p className="mt-0.5 text-sm text-ink-soft">
              Tap a move to jump there.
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
          {moreBelow && (
            <p
              aria-hidden="true"
              className="pointer-events-none sticky bottom-0 ml-auto w-fit rounded-full bg-card/95 px-2 text-sm font-semibold text-ink-soft"
            >
              More below
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
