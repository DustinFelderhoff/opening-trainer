import { useEffect, useState, type ReactNode } from "react";
import { Chess } from "chess.js";
import {
  ChessBoard,
  type AttemptOutcome,
  type BoardArrow,
} from "../components/ChessBoard";
import type { BoardThreatModule } from "../components/explainFeatures";
import { Button, PlayerHeader } from "../components/ui";
import { openingCardActions, type OpeningCardAction } from "../components/todayModel";
import type { CoachOpeningCard } from "../lib/coachPack";
import {
  evaluateOpeningCardMove,
  moveGeometry,
  repertoireLineNameForCard,
} from "../lib/openingCard";
import type { OpeningPositionRef } from "../lib/londonOpeningPosition";

export interface OpeningCardPlayerProps {
  card: CoachOpeningCard;
  fromToday?: boolean;
  onAttempt: (card: CoachOpeningCard, passed: boolean, fromToday: boolean) => void;
  /** Opens the opening trainer on this card's position when one of the trees reaches it. */
  onShowPosition: (position: OpeningPositionRef) => void;
  onExit: () => void;
  exitLabel?: string;
  onNext?: () => void;
  nextLabel?: string;
  isLast?: boolean;
  sessionDone?: ReactNode;
  sessionInfo?: { index: number; total: number } | null;
}

interface CardResult {
  passed: boolean;
  playedSan: string | null;
  bookMoveSan: string;
  alternative: boolean;
}

export function OpeningCardPlayer({
  card,
  fromToday = false,
  onAttempt,
  onShowPosition,
  onExit,
  exitLabel = "Back",
  onNext,
  nextLabel = "Next card",
  isLast = false,
  sessionDone,
  sessionInfo = null,
}: OpeningCardPlayerProps) {
  const [result, setResult] = useState<CardResult | null>(null);
  const [position, setPosition] = useState<OpeningPositionRef | null>(null);
  useEffect(() => {
    let live = true;
    setPosition(null);
    // Loaded on demand so the opening content code stays out of the main bundle.
    void import("../lib/londonOpeningPosition")
      .then(async (module) => {
        const trees = await module.loadAllOpeningTrees();
        if (live) setPosition(module.findOpeningPosition(card.fen, trees));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [card.fen]);
  const [feedback, setFeedback] = useState("Find the repertoire move.");
  const [resultFen, setResultFen] = useState(card.fen);
  const [openingThreat, setOpeningThreat] = useState<{
    module: BoardThreatModule;
    enabled: boolean;
  } | null>(null);

  useEffect(() => {
    let live = true;
    let unsubscribe: (() => void) | undefined;
    void import("../components/explainFeatures")
      .then((module) => {
        if (!live) return;
        unsubscribe = module.subscribeOpeningThreat((state) => {
          if (!live || !state.module) return;
          setOpeningThreat({
            module: state.module,
            enabled: state.enabled,
          });
        });
      })
      .catch(() => {});
    return () => {
      live = false;
      unsubscribe?.();
    };
  }, []);

  const side = card.sideToMove;
  const sideName = side === "white" ? "White" : "Black";
  const bookGeometry = moveGeometry(card.fen, card.bookMove);
  const arrows: BoardArrow[] =
    result && !result.passed && bookGeometry
      ? [{ from: bookGeometry.from, to: bookGeometry.to, kind: "warning" }]
      : [];
  const playedMove =
    result?.passed && result.playedSan
      ? moveGeometry(card.fen, result.playedSan)
      : null;
  const lastMove = playedMove
    ? {
        from: playedMove.from,
        to: playedMove.to,
        san: result?.playedSan ?? undefined,
      }
    : null;
  const threatEnabled = openingThreat?.enabled ?? true;
  const ThreatModule = openingThreat?.module ?? null;
  const attachOverlay = ThreatModule?.attachThreatOverlayFor;
  const threat = {
    fen: resultFen,
    lastMove,
    enabled: threatEnabled,
    visible: Boolean(result),
  };


  const handleAttempt = (from: string, to: string): AttemptOutcome => {
    if (result) return "ignored";
    const evaluated = evaluateOpeningCardMove(card, from, to);
    if (evaluated.outcome === "illegal") {
      setFeedback(evaluated.message);
      return "ignored";
    }
    const bookMoveSan = evaluated.bookMoveSan ?? card.bookMove;
    if (evaluated.outcome === "wrong") {
      setFeedback(evaluated.message);
      setResult({
        passed: false,
        playedSan: evaluated.san,
        bookMoveSan,
        alternative: false,
      });
      onAttempt(card, false, fromToday);
      return "wrong";
    }
    // Correct: advance the board to the position after the user's move.
    try {
      const chess = new Chess(card.fen);
      chess.move(evaluated.san ?? bookMoveSan);
      setResultFen(chess.fen());
    } catch {
      setResultFen(card.fen);
    }
    setFeedback(evaluated.message);
    setResult({
      passed: true,
      playedSan: evaluated.san,
      bookMoveSan,
      alternative: evaluated.isAlternative,
    });
    onAttempt(card, true, fromToday);
    return "correct";
  };

  const boardProps = {
    fen: resultFen,
    orientation: side,
    interactiveColor: result ? undefined : side,
    arrows,
    animatePosition: true,
    onAttempt: handleAttempt,
    ariaLabel: `Opening card: ${card.title}. You play ${sideName}.`,
    ariaDescription: `Opening card drill. You play ${sideName}. ${feedback}`,
  };

  const lineName = repertoireLineNameForCard(card);
  const actions: OpeningCardAction[] = result
    ? openingCardActions({
        passed: result.passed,
        isLast,
        hasLine: Boolean(position),
        hasNext: Boolean(onNext),
        exitLabel,
        nextLabel,
      })
    : [];
  const runAction = (action: OpeningCardAction) => {
    if (action.action === "onNext") {
      onNext?.();
    } else if (action.action === "onExit") {
      onExit();
    } else if (position) {
      onShowPosition(position);
    }
  };

  return (
    <div className="player-screen">
      <PlayerHeader
        layout="compact"
        back={{ label: exitLabel, onClick: onExit }}
        title={card.title}
        meta={`Find the repertoire move · ${sideName} to move`}
        right={
          sessionInfo ? (
            <span className="shrink-0 rounded-full bg-sand px-2.5 py-1 text-sm font-semibold tabular-nums text-ink-soft">
              Card {sessionInfo.index + 1} of {sessionInfo.total}
            </span>
          ) : undefined
        }
      />

      <div className="puzzle-board-area">
        <ChessBoard
          {...boardProps}
          overlayExtension={
            threatEnabled && attachOverlay
              ? (board) => {
                  const controller = attachOverlay(board, () => threat);
                  return () => controller.destroy();
                }
              : undefined
          }
        />
      </div>

      <div className="player-slot player-slot--cards">
        {result ? (
          <section
            className={`flex min-h-0 flex-1 flex-col overflow-y-auto rounded-2xl border p-3 shadow-sm ${
              result.passed
                ? "border-sage-deep bg-sage/70"
                : "border-amber/25 bg-amber-soft/75"
            }`}
          >
            <h2 className="font-display text-section font-semibold leading-tight text-ink">
              {result.passed ? "Correct" : "Not the repertoire move"}
            </h2>
            <div className="mt-1.5 space-y-0.5 text-sm leading-snug text-ink-soft">
              {result.passed ? (
                <>
                  {result.alternative && (
                    <p>
                      <strong className="text-ink">{result.playedSan}</strong> is an
                      alternative repertoire continuation.
                    </p>
                  )}
                  <p>
                    Book move: <strong className="text-ink">{result.bookMoveSan}</strong>
                    {lineName ? ` · ${lineName}` : ""}
                  </p>
                </>
              ) : (
                <>
                  <p>
                    The repertoire move here is{" "}
                    <strong className="text-ink">{result.bookMoveSan}</strong> (shown by
                    the arrow).
                  </p>
                  {result.playedSan && (
                    <p>
                      You played <strong className="text-ink">{result.playedSan}</strong>.
                    </p>
                  )}
                </>
              )}
            </div>
            {ThreatModule?.ThreatCaption &&
            result.passed &&
            result.playedSan &&
            lastMove &&
            threatEnabled ? (
              <ThreatModule.ThreatCaption
                fen={resultFen}
                lastMove={lastMove}
                enabled={threatEnabled}
                visible
                className="mt-1 min-w-0 max-w-full"
              />
            ) : null}
            {sessionDone && (
              <p className="mt-2 text-sm font-semibold leading-snug text-ink-soft">
                {sessionDone}
              </p>
            )}
            <div className="mt-2 grid grid-cols-2 gap-2">
              {actions.map((action) => (
                <Button
                  key={`${action.action}-${action.label}`}
                  variant={action.variant}
                  size="md"
                  className={actions.length === 1 ? "col-span-2" : undefined}
                  onClick={() => runAction(action)}
                >
                  {action.label}
                </Button>
              ))}
            </div>
          </section>
        ) : (
          <div className="rounded-2xl border border-paper-deep bg-card p-3 text-sm leading-relaxed text-ink-soft shadow-sm">
            <p>{feedback}</p>
          </div>
        )}
      </div>
    </div>
  );
}
