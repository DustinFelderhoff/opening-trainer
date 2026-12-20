import type { ReactNode } from "react";
import type { CoachPack } from "../lib/coachPack";

const MOTIF_LABELS: Record<string, string> = {
  hanging_piece: "Leaving a piece hanging",
  missed_capture: "Missing a capture",
  king_safety: "King safety",
  hanging_pawn: "Leaving a pawn hanging",
  missed_mate: "Missing a mate",
  allowed_fork: "Allowing a fork",
  allowed_pin: "Allowing a pin",
  opening_pawn_move: "Slow opening pawn moves",
};

function coachMotifLabel(motif: string): string {
  return MOTIF_LABELS[motif] ?? motif.replace(/_/g, " ");
}

interface PlanScreenProps {
  pack: CoachPack;
  onExit: () => void;
}

type Rec = Record<string, unknown>;

function asRec(value: unknown): Rec {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Rec)
    : {};
}

function asNum(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asStr(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function resultCounts(value: unknown): { win: number; draw: number; loss: number } | null {
  const rec = asRec(value);
  const win = asNum(rec.win);
  const draw = asNum(rec.draw);
  const loss = asNum(rec.loss);
  if (win === null || draw === null || loss === null) return null;
  return { win, draw, loss };
}

function formatExampleDate(value: string | null): string {
  if (!value) return "date unknown";
  return value.length >= 10 ? value.slice(0, 10) : value;
}

interface MotifRow {
  motif: string;
  count: number;
  games: number;
  examples: Rec[];
}

function motifRows(
  byMotif: unknown,
  threshold: { minEvents: number; minDistinctGames: number },
): { recurring: MotifRow[]; other: MotifRow[] } {
  const rows: MotifRow[] = [];
  for (const [motif, statValue] of Object.entries(asRec(byMotif))) {
    const stat = asRec(statValue);
    const count = asNum(stat.count);
    const games = asNum(stat.games);
    if (count === null || games === null) continue;
    const examples = Array.isArray(stat.examples)
      ? stat.examples.filter(
          (example): example is Rec =>
            typeof example === "object" && example !== null && !Array.isArray(example),
        )
      : [];
    rows.push({ motif, count, games, examples });
  }
  const byRecurrence = (a: MotifRow, b: MotifRow) =>
    b.count - a.count || b.games - a.games || a.motif.localeCompare(b.motif);
  const recurring = rows
    .filter(
      (row) =>
        row.count >= threshold.minEvents && row.games >= threshold.minDistinctGames,
    )
    .sort(byRecurrence);
  const other = rows
    .filter(
      (row) =>
        !(row.count >= threshold.minEvents && row.games >= threshold.minDistinctGames),
    )
    .sort(byRecurrence);
  return { recurring, other };
}

export function PlanScreen({ pack, onExit }: PlanScreenProps) {
  const patterns = asRec(pack.patterns);
  const totals = asRec(patterns.totals);
  const thresholdRec = asRec(patterns.recurringThreshold);
  const threshold = {
    minEvents: asNum(thresholdRec.minEvents) ?? 3,
    minDistinctGames: asNum(thresholdRec.minDistinctGames) ?? 2,
  };
  const gamesAnalysed =
    asNum(asRec(pack.source).gamesAnalysed) ??
    asNum(totals.games) ??
    (Array.isArray(pack.games) ? pack.games.length : 0);
  const record = resultCounts(totals.results) ?? { win: 0, draw: 0, loss: 0 };
  const classified = asNum(totals.classified) ?? 0;
  const settings = asRec(pack.analysisSettings);
  const engine = asStr(settings.engine) ?? "Stockfish 17.1 lite-single";
  const mainDepth = asNum(settings.mainPassDepth);
  const mainMultiPv = asNum(settings.mainPassMultiPv);
  const puzzleDepth = asNum(settings.puzzlePassDepth);
  const puzzleMultiPv = asNum(settings.puzzlePassMultiPv);
  const { recurring, other } = motifRows(patterns.byMotif, threshold);

  const timeClassRows = Array.isArray(patterns.byTimeClass)
    ? patterns.byTimeClass
        .map((entry) => {
          const rec = asRec(entry);
          const timeClass = asStr(rec.timeClass) ?? "unknown";
          const games = asNum(rec.games) ?? 0;
          const results = resultCounts(rec.results);
          return { timeClass, games, results };
        })
        .filter((row) => row.games > 0 || row.results !== null)
    : [];

  return (
    <div className="space-y-5">
      <header>
        <button
          type="button"
          onClick={onExit}
          className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-xl px-2 pr-3 text-sm font-semibold text-ink-soft hover:text-ink"
        >
          ← Back
        </button>
        <p className="mt-2 text-sm font-bold uppercase tracking-[0.2em] text-amber">
          Coach
        </p>
        <h1 className="mt-1 font-display text-3xl font-semibold leading-tight text-ink">
          My plan
        </h1>
        <p className="mt-2 rounded-2xl bg-paper px-3 py-2 text-sm leading-relaxed text-ink-soft">
          These counts describe only these {gamesAnalysed} analysed games — not your
          overall play.
        </p>
      </header>

      <section
        aria-labelledby="plan-summary-heading"
        className="rounded-3xl border border-paper-deep bg-card p-5 shadow-sm"
      >
        <h2
          id="plan-summary-heading"
          className="font-display text-xl font-semibold text-ink"
        >
          Games analysed
        </h2>
        <p className="mt-1 font-display text-4xl font-semibold leading-none tabular-nums text-ink">
          {gamesAnalysed}
        </p>
        <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-2xl bg-paper px-3 py-2.5">
            <dt className="text-ink-soft">Record (W-D-L)</dt>
            <dd className="mt-0.5 font-display text-xl font-semibold tabular-nums text-ink">
              {record.win}-{record.draw}-{record.loss}
            </dd>
          </div>
          <div className="rounded-2xl bg-paper px-3 py-2.5">
            <dt className="text-ink-soft">Moves classified</dt>
            <dd className="mt-0.5 font-display text-xl font-semibold tabular-nums text-ink">
              {classified}
            </dd>
          </div>
        </dl>
        <p className="mt-3 text-sm leading-relaxed text-ink-soft">
          Analysis settings: {engine}
          {mainDepth !== null ? ` · main pass depth ${mainDepth}` : ""}
          {mainMultiPv !== null ? ` (MultiPV ${mainMultiPv})` : ""}
          {puzzleDepth !== null ? ` · puzzle pass depth ${puzzleDepth}` : ""}
          {puzzleMultiPv !== null ? ` (MultiPV ${puzzleMultiPv})` : ""}
        </p>
      </section>

      <section
        aria-labelledby="weaknesses-heading"
        className="rounded-3xl border border-paper-deep bg-card p-5 shadow-sm"
      >
        <h2
          id="weaknesses-heading"
          className="font-display text-xl font-semibold text-ink"
        >
          Weaknesses
        </h2>
        {recurring.length > 0 ? (
          <ul className="mt-3 space-y-4">
            {recurring.map((row) => (
              <li key={row.motif} className="rounded-2xl bg-paper p-4">
                <h3 className="font-display text-lg font-semibold leading-snug text-ink">
                  {coachMotifLabel(row.motif)} — {row.count}{" "}
                  {row.count === 1 ? "move" : "moves"} in {row.games} of{" "}
                  {gamesAnalysed} games
                </h3>
                {row.examples.length > 0 && (
                  <ul className="mt-2 space-y-2 text-sm leading-relaxed text-ink-soft">
                    {row.examples.slice(0, 3).map((example, index) => (
                      <li
                        key={`${row.motif}-${asStr(example.gameUrl) ?? index}-${index}`}
                        className="rounded-xl bg-card px-3 py-2"
                      >
                        <PlanExample example={example} />
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 rounded-2xl bg-paper p-4 text-sm text-ink-soft">
            No recurring weaknesses yet.
          </p>
        )}

        {other.length > 0 && (
          <>
            <h3 className="mt-5 text-sm font-bold uppercase tracking-[0.14em] text-ink-soft">
              Also seen
            </h3>
            <ul className="mt-2 space-y-1.5 text-sm leading-relaxed text-ink-soft">
              {other.map((row) => (
                <li key={row.motif} className="rounded-xl bg-paper px-3 py-2">
                  <strong className="text-ink">{coachMotifLabel(row.motif)}</strong> —{" "}
                  {row.count} {row.count === 1 ? "move" : "moves"} in {row.games} of{" "}
                  {gamesAnalysed} games
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section
        aria-labelledby="time-controls-heading"
        className="rounded-3xl border border-paper-deep bg-card p-5 shadow-sm"
      >
        <h2
          id="time-controls-heading"
          className="font-display text-xl font-semibold text-ink"
        >
          Time-control mix
        </h2>
        {timeClassRows.length > 0 ? (
          <ul className="mt-3 space-y-2 text-sm leading-relaxed">
            {timeClassRows.map((row) => (
              <li
                key={row.timeClass}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper px-3 py-2"
              >
                <span className="font-semibold capitalize text-ink">
                  {row.timeClass}
                </span>
                <span className="text-ink-soft">
                  {row.games} {row.games === 1 ? "game" : "games"}
                  {row.results
                    ? ` · ${row.results.win}W ${row.results.draw}D ${row.results.loss}L`
                    : ""}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-ink-soft">
            No time-control mix recorded.
          </p>
        )}
      </section>
    </div>
  );
}

function PlanExample({ example }: { example: Rec }): ReactNode {
  const url = asStr(example.gameUrl);
  const date = formatExampleDate(asStr(example.gameDate));
  const opponent = asStr(example.opponent);
  const color = asStr(example.color);
  const moveNumber = asNum(example.moveNumber);
  const ply = asNum(example.ply);
  const played = asStr(example.san) ?? asStr(example.playedSan);
  const best = asStr(example.bestMoveSan);
  const pv = Array.isArray(example.pvSan)
    ? example.pvSan.filter((move): move is string => typeof move === "string")
    : [];
  return (
    <div>
      <p>
        {date} · {opponent ? `vs ${opponent}` : "opponent unknown"}
        {color ? ` · ${color}` : ""}
      </p>
      <p className="mt-0.5">
        Move {moveNumber ?? "?"} (ply {ply ?? "?"}) · Played{" "}
        <strong className="text-ink">{played ?? "?"}</strong>
        {best ? (
          <>
            {" "}
            · Best <strong className="text-ink">{best}</strong>
          </>
        ) : null}
        {pv.length > 0 ? ` · Line ${pv.join(" ")}` : ""}
      </p>
      {url && (
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="mt-1 inline-flex min-h-9 items-center font-semibold text-pine underline decoration-sage-deep underline-offset-2"
        >
          View game on Chess.com
        </a>
      )}
    </div>
  );
}
