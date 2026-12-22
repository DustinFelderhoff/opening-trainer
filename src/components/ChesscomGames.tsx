import { useEffect, useState } from "react";
import { coachPackStatusLine, type CoachPack } from "../lib/coachPack";
import { ChevronDownIcon } from "./Icons";
import { gamesSummaryLine } from "./todayModel";

interface ChesscomGamesProps {
  coachPack: CoachPack | null;
  coachRun?: {
    running: boolean;
    text: string;
    percent: number;
    result: string | null;
    error: string | null;
  };
  username?: string | null;
  onAnalyseGames?: () => void;
  onCancelAnalysis?: () => void;
  onOpenSettings?: () => void;
  onOpenCrush?: () => void;
  crushCount?: number;
  onReviewGame?: (gameId: string) => void;
}

function formatGameDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function resultLabel(result: string): string {
  if (result === "win") return "Win";
  if (result === "loss") return "Loss";
  return "Draw";
}

export function ChesscomGames({
  coachPack,
  coachRun,
  username,
  onAnalyseGames,
  onCancelAnalysis,
  onOpenSettings,
  onOpenCrush,
  crushCount = 0,
  onReviewGame,
}: ChesscomGamesProps) {
  const [showAll, setShowAll] = useState(false);
  // Secondary content: collapsed by default to a one-line summary row.
  const [expanded, setExpanded] = useState(false);
  const games = coachPack?.games ?? [];
  const visibleGames = showAll ? games : games.slice(0, 5);
  const running = Boolean(coachRun?.running);
  const anyReview = games.some((game) => Boolean(game.review));
  const reviewCount = games.filter((game) => Boolean(game.review)).length;
  const summary = gamesSummaryLine({
    gameCount: games.length,
    reviewCount,
    running,
    percent: coachRun?.percent ?? 0,
    hasUsername: Boolean(username),
  });
  const runError = !running && coachRun?.error ? coachRun.error : null;
  // Surface an analysis that starts or fails while the list is collapsed.
  useEffect(() => {
    if (running || runError) {
      setExpanded(true);
    }
  }, [running, runError]);
  const bodyId = "chesscom-games-body";

  return (
    <div role="group" aria-labelledby="chesscom-games-heading" className="space-y-2">
      <h2 id="chesscom-games-heading" className="sr-only">
        Your Chess.com games
      </h2>
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        aria-controls={bodyId}
        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-1 py-0.5 text-left hover:bg-paper"
      >
        <span className="min-w-0">
          <span className="block text-base font-semibold text-ink">
            Your Chess.com games
          </span>
          <span className="block text-sm text-ink-soft">{summary}</span>
        </span>
        <ChevronDownIcon
          className={`h-5 w-5 shrink-0 text-ink-soft transition-transform ${
            expanded ? "rotate-180" : "-rotate-90"
          }`}
        />
      </button>
      {/* Always visible outside the disclosure: live progress and failures must
          be announced and actionable even while the games list is collapsed. */}
      {running && coachRun && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-paper px-3 py-2">
          <p role="status" aria-live="polite" className="text-sm text-ink-soft">
            {coachRun.text} ({Math.round(coachRun.percent)}%)
          </p>
          {onCancelAnalysis && (
            <button
              type="button"
              onClick={onCancelAnalysis}
              className="min-h-11 rounded-xl border border-paper-deep bg-card px-4 text-sm font-semibold text-ink hover:bg-paper-deep"
            >
              Cancel
            </button>
          )}
        </div>
      )}
      {runError && (
        <p role="alert" className="rounded-xl bg-brick-soft px-3 py-2 text-sm text-brick">
          {runError}
        </p>
      )}
      <div id={bodyId} hidden={!expanded} className="space-y-2">
        <p className="text-sm leading-relaxed text-ink-soft">
          Evaluations of your latest public Chess.com games, analysed on this device.
        </p>

        {!username && (
          <p className="rounded-xl bg-paper px-3 py-2 text-sm leading-relaxed text-ink-soft">
            Save your Chess.com username in Settings to get your latest games.{" "}
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="min-h-11 rounded-lg px-1 font-semibold text-pine underline decoration-sage-deep underline-offset-2"
              >
                Open Settings
              </button>
            )}
          </p>
        )}

        {username && onAnalyseGames && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={running}
              onClick={onAnalyseGames}
              className="min-h-11 rounded-xl border border-paper-deep bg-paper px-4 text-sm font-semibold text-ink hover:bg-paper-deep disabled:opacity-50"
            >
              {running ? "Analysing latest games…" : "Get latest games"}
            </button>
            {crushCount > 0 && onOpenCrush && (
              <button
                type="button"
                onClick={onOpenCrush}
                className="min-h-11 rounded-xl border border-paper-deep bg-paper px-4 text-sm font-semibold text-ink hover:bg-paper-deep"
              >
                Practise crushing moves ({crushCount})
              </button>
            )}
          </div>
        )}

        {coachPack && games.length > 0 ? (
          <>
            <p className="rounded-xl bg-paper px-3 py-2 text-sm leading-relaxed text-ink-soft">
              {coachPackStatusLine(coachPack)}
            </p>
            {!anyReview && (
              <p className="text-sm leading-relaxed text-ink-soft">
                Run Get latest games to enable reviews.
              </p>
            )}
            <ul className="space-y-2">
              {visibleGames.map((game) => {
                const opening =
                  game.opening.ecoName ?? game.opening.ecoCode ?? "Opening";
                return (
                  <li
                    key={game.id}
                    className="rounded-xl border border-paper-deep bg-paper p-3 text-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-ink">
                        <span
                          className={`mr-2 inline-flex rounded-full px-2 py-0.5 text-sm font-bold uppercase ${
                            game.result === "win"
                              ? "bg-sage text-pine"
                              : game.result === "loss"
                                ? "bg-brick-soft text-brick"
                                : "bg-sand text-ink-soft"
                          }`}
                        >
                          {resultLabel(game.result)}
                        </span>
                        vs {game.opponent.username}
                        {game.opponent.rating ? ` (${game.opponent.rating})` : ""}
                      </p>
                      <span className="text-ink-soft">
                        {formatGameDate(game.date)}
                        {game.timeClass ? ` · ${game.timeClass}` : ""}
                      </span>
                    </div>
                    <p className="mt-1 text-ink-soft">
                      {opening} · you played {game.userColor} · {game.plyCount} plies
                    </p>
                    <p className="mt-1 text-ink-soft">
                      <strong className="font-semibold text-ink">Evaluation:</strong>{" "}
                      {game.avgWinPctLossPerUserMove}% win chance lost per move ·{" "}
                      {game.counts.inaccuracy} inaccuracies · {game.counts.mistake}{" "}
                      mistakes · {game.counts.blunder} blunders
                    </p>
                    <p className="mt-1">
                      <a
                        href={game.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-11 items-center font-semibold text-pine underline decoration-sage-deep underline-offset-2"
                      >
                        View game on Chess.com
                      </a>
                    </p>
                    {game.review && onReviewGame && (
                      <button
                        type="button"
                        onClick={() => onReviewGame(game.id)}
                        aria-label={`Review game vs ${game.opponent.username}`}
                        className="mt-2 min-h-11 rounded-xl border border-paper-deep bg-card px-4 text-sm font-semibold text-ink hover:bg-paper-deep"
                      >
                        Review
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            {games.length > 5 && (
              <button
                type="button"
                onClick={() => setShowAll((value) => !value)}
                className="min-h-11 w-full rounded-xl border border-paper-deep bg-paper px-4 text-sm font-semibold text-ink hover:bg-paper-deep"
              >
                {showAll ? "Show fewer games" : `Show all ${games.length} games`}
              </button>
            )}
          </>
        ) : (
          <p className="rounded-xl bg-paper p-3 text-sm leading-relaxed text-ink-soft">
            {username
              ? "No games evaluated yet. Tap Get latest games to fetch and evaluate your latest 50 games as White and 50 as Black on Chess.com."
              : "Your saved Chess.com username is needed before games can be fetched."}
          </p>
        )}
      </div>
    </div>
  );
}
