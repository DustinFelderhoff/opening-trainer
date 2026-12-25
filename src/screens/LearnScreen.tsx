import { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { ChessBoard } from "../components/ChessBoard";
import {
  loadBoardThreat,
  useExplainPref,
  useLazyFeature,
} from "../components/explainFeatures";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PlayIcon,
} from "../components/Icons";
import { Button, PracticeShell, Toggle } from "../components/ui";
import { sideToMoveName } from "../lib/chessText";
import { fenAfterMoves } from "../lib/drill";
import { exactLessonIdentity } from "../lib/lessonTree";
import {
  explainEnabled,
  loadExplanations,
  reasonForMove,
  type ExplanationsContent,
} from "../lib/lessonContent";
import { formatMoveLabel, formatMoveSequence } from "../lib/moveText";
import { getMetaValue, setMetaValue } from "../lib/storage";
import type { OpeningLine } from "../lib/types";

const LEARN_EXPLAIN_KEY = "learnExplain";

type BoardLastMove = { from: string; to: string; san?: string };

function lastMoveOf(moves: string[], plies: number): BoardLastMove | null {
  if (plies <= 0 || plies > moves.length) return null;
  try {
    const chess = new Chess();
    for (let index = 0; index < plies - 1; index += 1) {
      chess.move(moves[index]);
    }
    const move = chess.move(moves[plies - 1]);
    return { from: move.from, to: move.to, san: move.san };
  } catch {
    return null;
  }
}

interface LearnScreenProps {
  line: OpeningLine;
  lineIntroduced: boolean;
  backLabel?: string;
  onExit: () => void;
  onDrill: (lineId?: string) => void;
  onLearned: (lineId: string) => void;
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
  const explainOpening = useExplainPref("explainOpeningLessons");
  const boardThreat = useLazyFeature(loadBoardThreat, explainOpening);
  const total = guide.length;
  const final = step >= total;
  const identity = exactLessonIdentity(line);
  const { title } = identity;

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

  const toggleExplain = (next: boolean) => {
    explainTouchedRef.current = true;
    setExplain(next);
    void setMetaValue(LEARN_EXPLAIN_KEY, next).catch(() => undefined);
  };

  useEffect(() => {
    if (!final || notifiedRef.current) return;
    notifiedRef.current = true;
    onLearned(identity.learnedId);
  }, [final, identity.learnedId, onLearned]);

  const fen = fenAfterMoves(guide, step);
  const lastMoveLabel =
    step > 0 ? formatMoveLabel(step - 1, guide[step - 1]) : null;
  const nextMoveLabel = !final ? formatMoveLabel(step, guide[step]) : null;
  const compactStatus = final
    ? "Line complete. Tap Drill this line."
    : step === 0
      ? `Next: ${nextMoveLabel}`
      : `Just played ${lastMoveLabel}. Next: ${nextMoveLabel}.`;

  const explanationPly = final ? Math.max(0, total - 1) : step;
  const reason = useMemo(
    () =>
      explain ? reasonForMove(explanations, line.id, guide, explanationPly) : null,
    [explain, explanations, line.id, guide, explanationPly],
  );

  const sideToMove = sideToMoveName(fen);
  const playedMoves =
    step > 0 ? formatMoveSequence(guide.slice(0, step)) : "none";
  const boardLabel = `Chessboard for ${title}. ${sideToMove} to move. ${
    lastMoveLabel ? `Last move ${lastMoveLabel}.` : "Starting position."
  }`;
  const boardDescription = `Learn mode. You play ${
    line.color === "white" ? "White" : "Black"
  }. Side to move: ${sideToMove}. Step ${step} of ${total}. Moves played: ${playedMoves}.`;

  const attachOverlay = boardThreat?.attachThreatOverlayFor;
  const ThreatCaption = boardThreat?.ThreatCaption;
  const lastMove = lastMoveOf(guide, step);
  const showThreat = explain;
  const threat = {
    fen,
    lastMove,
    enabled: explainOpening,
    visible: showThreat,
  };
  const threatRef = useRef(threat);
  threatRef.current = threat;
  const overlayRef = useRef<{ redraw(): void } | null>(null);
  const overlayExtension = useMemo(
    () =>
      explainOpening && attachOverlay
        ? (board: Parameters<typeof attachOverlay>[0]) => {
            const controller = attachOverlay(board, () => threatRef.current);
            overlayRef.current = controller;
            return () => {
              if (overlayRef.current === controller) overlayRef.current = null;
              controller.destroy();
            };
          }
        : undefined,
    [explainOpening, attachOverlay],
  );
  useEffect(() => {
    overlayRef.current?.redraw();
  }, [
    threat.fen,
    threat.enabled,
    threat.visible,
    lastMove?.from,
    lastMove?.to,
    lastMove?.san,
  ]);
  const threatCaption =
    ThreatCaption && explainOpening && showThreat && lastMove ? (
      <ThreatCaption
        fen={fen}
        lastMove={lastMove}
        enabled={explainOpening}
        visible={showThreat}
        className="min-w-0 max-w-full"
      />
    ) : null;
  const boardProps = {
    fen,
    orientation: line.color,
    animatePosition: true,
    ariaLabel: boardLabel,
    ariaDescription: boardDescription,
  };

  return (
    <div className="player-screen">
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {compactStatus}
      </p>
      <PracticeShell
        back={{ label: backLabel, onClick: onExit }}
        title={title}
        coach={{
          heading: `${sideToMove} to move`,
          side: sideToMove === "White" ? "white" : "black",
          tone: "muted",
          children: explain && reason ? reason : compactStatus,
          action: threatCaption ?? undefined,
        }}
        meter={{
          value: step,
          max: Math.max(1, total),
          label: `Learn progress, step ${step} of ${total}`,
          count: `Step ${step} of ${total}`,
          trailing: (
            <Toggle checked={explain} onChange={toggleExplain} label="Explain" />
          ),
        }}
        actionColumns={2}
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              stacked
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
                stacked
                block
                onClick={() => onDrill(identity.drillId)}
                icon={<PlayIcon className="h-5 w-5" />}
              >
                Drill this line
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                stacked
                block
                onClick={() => setStep((current) => Math.min(total, current + 1))}
                icon={<ChevronRightIcon className="h-5 w-5" />}
              >
                {nextMoveLabel ? `Next: ${nextMoveLabel}` : "Next"}
              </Button>
            )}
          </>
        }
      >
        <ChessBoard {...boardProps} overlayExtension={overlayExtension} />
      </PracticeShell>
    </div>
  );
}
