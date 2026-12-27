import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { coachPackStatusLine, type CoachPack } from "../lib/coachPack";
import { coachOutcomeTone, type CoachOutcome } from "../lib/coachErrors";
import { normalizeStoredChesscomUsername } from "../lib/profile";
import { Alert, Button } from "./ui";
import { ChevronDownIcon } from "./Icons";
import { gamesSummaryLine } from "./todayModel";
import { shouldShowUsernamePrompt } from "../lib/usernamePrompt";
import { UsernamePrompt } from "./UsernamePrompt";

interface ChesscomGamesProps {
  coachPack: CoachPack | null;
  coachRun?: {
    kind?: CoachOutcome | null;
    running: boolean;
    text: string;
    percent: number;
    result: string | null;
    error: string | null;
  };
  username?: string | null;
  usernamePromptDismissed?: boolean;
  onSaveUsername?: (username: string) => Promise<void>;
  onDismissUsernamePrompt?: () => void;
  onAnalyseGames?: () => void;
  onCancelAnalysis?: () => void;
  onOpenSettings?: () => void;
  onOpenCrush?: () => void;
  crushCount?: number;
  onReviewGame?: (gameId: string) => void;
  expanded: boolean;
  showAll: boolean;
  onExpandedChange: (expanded: boolean) => void;
  onShowAllChange: (showAll: boolean) => void;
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

function accuracyPercent(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value)
    ? `${value.toFixed(1)}%`
    : "—";
}

export function ChesscomGames({
  coachPack,
  coachRun,
  username,
  usernamePromptDismissed = false,
  onSaveUsername,
  onDismissUsernamePrompt,
  onAnalyseGames,
  onCancelAnalysis,
  onOpenSettings,
  onOpenCrush,
  crushCount = 0,
  onReviewGame,
  expanded,
  showAll,
  onExpandedChange,
  onShowAllChange,
}: ChesscomGamesProps) {
  const [usernameAnnouncement, setUsernameAnnouncement] = useState<string | null>(
    null,
  );
  const games = coachPack?.games ?? [];
  const visibleGames = showAll ? games : games.slice(0, 5);
  const running = Boolean(coachRun?.running);
  const effectiveUsername =
    username ?? normalizeStoredChesscomUsername(coachPack?.username);
  const showUsernamePrompt =
    shouldShowUsernamePrompt(effectiveUsername, usernamePromptDismissed) &&
    Boolean(onSaveUsername && onDismissUsernamePrompt);
  const anyReview = games.some((game) => Boolean(game.review));
  const reviewCount = games.filter((game) => Boolean(game.review)).length;
  const summary = gamesSummaryLine({
    gameCount: games.length,
    reviewCount,
    running,
    percent: coachRun?.percent ?? 0,
    hasUsername: Boolean(effectiveUsername),
  });
  const outcomeText = coachRun ? (coachRun.error ?? coachRun.result) : null;
  const showOutcome = Boolean(outcomeText) && !running;
  const saveUsername = async (value: string) => {
    if (!onSaveUsername) return;
    await onSaveUsername(value);
    setUsernameAnnouncement("Chess.com username saved.");
  };
  // Surface an analysis that starts or finishes while the list is collapsed.
  useEffect(() => {
    if ((running || showOutcome) && !expanded) {
      onExpandedChange(true);
    }
  }, [running, showOutcome, expanded, onExpandedChange]);
  const outcomeRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!showOutcome) return;
    const element = outcomeRef.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const nav = document.querySelector('nav[aria-label="Primary"]');
    const navTop = nav
      ? nav.getBoundingClientRect().top
      : window.innerHeight;
    if (rect.top < 0 || rect.bottom > navTop) {
      element.scrollIntoView({ block: "nearest" });
    }
  }, [showOutcome, outcomeText]);
  const bodyId = "chesscom-games-body";

  return (
    <div role="group" aria-label="Your Chess.com games" className="space-y-2">
      <button
        type="button"
        onClick={() => onExpandedChange(!expanded)}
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
      <p
        role="status"
        aria-live="polite"
        className={
          usernameAnnouncement ? "text-sm leading-snug text-ink-soft" : "sr-only"
        }
      >
        {usernameAnnouncement ?? ""}
      </p>
      {showUsernamePrompt && onSaveUsername && onDismissUsernamePrompt && (
        <UsernamePrompt
          onSave={saveUsername}
          onDismiss={onDismissUsernamePrompt}
        />
      )}
      {/* Always visible outside the disclosure: live progress and failures must
          be announced and actionable even while the games list is collapsed. */}
      {running && coachRun && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-paper px-3 py-2">
          <p role="status" aria-live="polite" className="text-sm text-ink-soft">
            {coachRun.text} ({Math.round(coachRun.percent)}%)
          </p>
          {onCancelAnalysis && (
            <Button variant="secondary" size="sm" onClick={onCancelAnalysis}>
              Cancel
            </Button>
          )}
        </div>
      )}
      {showOutcome && coachRun && outcomeText && (
        <div ref={outcomeRef}>
          <Alert tone={coachOutcomeTone(coachRun.kind ?? null, coachRun.error)}>
            {outcomeText}
          </Alert>
        </div>
      )}
      <div id={bodyId} hidden={!expanded} className="space-y-2">
        <p className="text-sm leading-relaxed text-ink-soft">
          Evaluations of your latest public Chess.com games, analysed on this device.
        </p>

        {!effectiveUsername && !showUsernamePrompt && (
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

        {effectiveUsername && onAnalyseGames && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" disabled={running} onClick={onAnalyseGames}>
              {running
                ? "Analysing games…"
                : games.length > 0
                  ? "Get new games"
                  : "Get latest games"}
            </Button>
            {crushCount > 0 && onOpenCrush && (
              <Button variant="secondary" size="sm" onClick={onOpenCrush}>
                Practise crushing moves ({crushCount})
              </Button>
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
                      {game.review
                        ? null
                        : `${game.avgWinPctLossPerUserMove}% win chance lost per move · `}
                      {game.counts.inaccuracy} inaccuracies · {game.counts.mistake}{" "}
                      mistakes · {game.counts.blunder} blunders
                    </p>
                    {game.review ? (
                      <p className="mt-1 text-ink-soft">
                        Accuracy: you {accuracyPercent(game.review.accuracy.user)} · opp{" "}
                        {accuracyPercent(game.review.accuracy.opponent)}
                      </p>
                    ) : null}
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
                      <Button
                        variant="secondary"
                        size="sm"
                        className="mt-2"
                        onClick={() => onReviewGame(game.id)}
                        aria-label={`Review game vs ${game.opponent.username}`}
                      >
                        Review
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
            {games.length > 5 && (
              <Button
                variant="secondary"
                size="sm"
                block
                onClick={() => onShowAllChange(!showAll)}
              >
                {showAll ? "Show fewer games" : `Show all ${games.length} games`}
              </Button>
            )}
          </>
        ) : effectiveUsername ? (
          <p className="rounded-xl bg-paper p-3 text-sm leading-relaxed text-ink-soft">
            No games evaluated yet. Tap Get latest games to fetch and evaluate your
            latest 50 games on Chess.com. Tap again later to add more, up to 100.
          </p>
        ) : null}
      </div>
    </div>
  );
}
