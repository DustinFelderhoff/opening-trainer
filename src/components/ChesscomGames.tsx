import { useState } from "react";
import { coachPackStatusLine, type CoachPack } from "../lib/coachPack";
import { ChevronDownIcon } from "./Icons";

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
  const [expanded, setExpanded] = useState(true);
  const games = coachPack?.games ?? [];
  const visibleGames = showAll ? games : games.slice(0, 5);
  const running = Boolean(coachRun?.running);
  const anyReview = games.some((game) => Boolean(game.review));
  const bodyId = "chesscom-games-body";

  return (
    <section
      aria-labelledby="chesscom-games-heading"
      className="rounded-3xl border border-paper-deep bg-card p-4 shadow-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <h2
          id="chesscom-games-heading"
          className="font-display text-xl font-semibold text-ink"
        >
          Your Chess.com games
        </h2>
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          aria-controls={bodyId}
          aria-label={expanded ? "Collapse Chess.com games" : "Expand Chess.com games"}
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-paper-deep bg-paper text-ink-soft hover:bg-paper-deep hover:text-ink"
        >
          <ChevronDownIcon
            className={`h-5 w-5 transition-transform ${expanded ? "" : "-rotate-90"}`}
          />
        </button>
      </div>
      <div id={bodyId} hidden={!expanded}>
      <p className="mt-1 text-sm leading-relaxed text-ink-soft">
        Evaluations of your latest public Chess.com games, analysed on this device.
      </p>

      {!username && (
        <p className="mt-3 rounded-2xl bg-paper px-3 py-2 text-sm leading-relaxed text-ink-soft">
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
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={running}
            onClick={onAnalyseGames}
            className="min-h-12 rounded-2xl bg-pine px-4 text-sm font-semibold text-white hover:bg-pine-light disabled:opacity-50"
          >
            {running ? "Analysing latest games…" : "Get latest games"}
          </button>
          {running && onCancelAnalysis && (
            <button
              type="button"
              onClick={onCancelAnalysis}
              className="min-h-12 rounded-2xl border border-paper-deep bg-paper px-4 text-sm font-semibold text-ink hover:bg-paper-deep"
            >
              Cancel
            </button>
          )}
          {crushCount > 0 && onOpenCrush && (
            <button
              type="button"
              onClick={onOpenCrush}
              className="min-h-12 rounded-2xl border border-paper-deep bg-paper px-4 text-sm font-semibold text-ink hover:bg-paper-deep"
            >
              Practise crushing moves ({crushCount})
            </button>
          )}
        </div>
      )}

      {running && coachRun && (
        <p role="status" aria-live="polite" className="mt-2 text-sm text-ink-soft">
          {coachRun.text} ({Math.round(coachRun.percent)}%)
        </p>
      )}
      {coachRun?.error && !running && (
        <p role="alert" className="mt-2 text-sm text-brick">
          {coachRun.error}
        </p>
      )}

      {coachPack && games.length > 0 ? (
        <>
          <p className="mt-3 rounded-xl bg-paper px-3 py-2 text-sm leading-relaxed text-ink-soft">
            {coachPackStatusLine(coachPack)}
          </p>
          {!anyReview && (
            <p className="mt-2 text-sm leading-relaxed text-ink-soft">
              Run Get latest games to enable reviews.
            </p>
          )}
          <ul className="mt-3 space-y-2">
            {visibleGames.map((game) => {
              const opening =
                game.opening.ecoName ?? game.opening.ecoCode ?? "Opening";
              return (
                <li
                  key={game.id}
                  className="rounded-2xl border border-paper-deep bg-paper p-3 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-ink">
                      <span
                        className={`mr-2 inline-flex rounded-full px-2 py-0.5 text-xs font-bold uppercase ${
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
                      className="font-semibold text-pine underline decoration-sage-deep underline-offset-2"
                    >
                      View game on Chess.com
                    </a>
                  </p>
                  {game.review && onReviewGame && (
                    <button
                      type="button"
                      onClick={() => onReviewGame(game.id)}
                      aria-label={`Review game vs ${game.opponent.username}`}
                      className="mt-2 min-h-11 rounded-xl bg-pine px-4 text-sm font-semibold text-white hover:bg-pine-light"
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
              className="mt-3 min-h-11 w-full rounded-xl border border-paper-deep bg-paper px-4 text-sm font-semibold text-ink hover:bg-paper-deep"
            >
              {showAll ? "Show fewer games" : `Show all ${games.length} games`}
            </button>
          )}
        </>
      ) : (
        <p className="mt-3 rounded-2xl bg-paper p-4 text-sm leading-relaxed text-ink-soft">
          {username
            ? "No games evaluated yet. Tap Get latest games to fetch and evaluate your latest 20 Chess.com games."
            : "Your saved Chess.com username is needed before games can be fetched."}
        </p>
      )}
      </div>
    </section>
  );
}
