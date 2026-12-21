import { useState } from "react";
import { coachPackStatusLine, type CoachPack } from "../lib/coachPack";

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
}: ChesscomGamesProps) {
  const [showAll, setShowAll] = useState(false);
  const games = coachPack?.games ?? [];
  const visibleGames = showAll ? games : games.slice(0, 5);
  const running = Boolean(coachRun?.running);

  return (
    <section
      aria-labelledby="chesscom-games-heading"
      className="rounded-3xl border border-paper-deep bg-card p-4 shadow-sm"
    >
      <h2
        id="chesscom-games-heading"
        className="font-display text-xl font-semibold text-ink"
      >
        Your Chess.com games
      </h2>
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
    </section>
  );
}
