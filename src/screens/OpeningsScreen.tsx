import { useState } from "react";
import { OPENING_GROUPS, linesForGroup } from "../data";
import { distinguishingMovesByLine, lineButtonLabel } from "../lib/moveText";
import { lineStatus, type LineStatus } from "../lib/progress";
import type { Color, ProgressData } from "../lib/types";
import {
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  SearchIcon,
} from "../components/Icons";

interface OpeningsScreenProps {
  progress: ProgressData;
  expanded: Record<Color, boolean>;
  onToggleGroup: (color: Color) => void;
  onLearn: (lineId: string) => void;
  onDrill: (lineId: string) => void;
}

function StatusBadge({ status }: { status: LineStatus }) {
  if (status === "mastered") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-pine px-2.5 py-1 text-sm font-semibold text-white">
        <CheckIcon className="h-4 w-4" />
        Mastered
      </span>
    );
  }
  if (status === "learning") {
    return (
      <span className="inline-flex shrink-0 items-center rounded-full bg-amber-soft px-2.5 py-1 text-sm font-semibold text-amber">
        Learning
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center rounded-full bg-sand px-2.5 py-1 text-sm font-semibold text-ink-soft">
      New
    </span>
  );
}

export function OpeningsScreen({
  progress,
  expanded,
  onToggleGroup,
  onLearn,
  onDrill,
}: OpeningsScreenProps) {
  const [query, setQuery] = useState("");
  const trimmedQuery = query.trim();
  const normalizedQuery = trimmedQuery.toLowerCase();
  const isSearching = normalizedQuery.length > 0;

  return (
    <div className="space-y-5">
      <header>
        <p className="text-sm font-bold uppercase tracking-[0.2em] text-amber">
          Repertoire
        </p>
        <h1 className="mt-1 font-display text-3xl font-semibold leading-tight text-ink">
          Openings
        </h1>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          Tap a line name or <strong>Learn</strong> to step through it. Choose{" "}
          <strong>Drill</strong> to play your side from memory.
        </p>
      </header>

      <label className="relative block">
        <span className="sr-only">Search lines</span>
        <SearchIcon className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-soft" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by name or ECO code…"
          className="min-h-12 w-full rounded-2xl border border-paper-deep bg-card py-2.5 pl-11 pr-12 text-[15px] text-ink shadow-sm placeholder:text-ink-soft focus:border-amber"
        />
        {query.length > 0 && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => setQuery("")}
            className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-xl text-ink-soft hover:bg-paper hover:text-ink"
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        )}
      </label>

      <div className="space-y-4">
        {OPENING_GROUPS.map((group) => {
          const allLines = linesForGroup(group.color);
          const distinguishingMoves = distinguishingMovesByLine(allLines);
          const visibleLines = isSearching
            ? allLines.filter(
                (line) =>
                  line.name.toLowerCase().includes(normalizedQuery) ||
                  line.eco.toLowerCase().includes(normalizedQuery),
              )
            : allLines;
          const open = expanded[group.color] || isSearching;
          const mastered = allLines.filter(
            (line) => lineStatus(progress, line.id) === "mastered",
          ).length;
          const learning = allLines.filter(
            (line) => lineStatus(progress, line.id) === "learning",
          ).length;
          const fresh = allLines.length - mastered - learning;

          return (
            <section
              key={group.color}
              className="overflow-hidden rounded-3xl border border-paper-deep bg-card shadow-sm"
            >
              <button
                type="button"
                aria-expanded={open}
                aria-controls={`opening-group-${group.color}`}
                onClick={() => onToggleGroup(group.color)}
                className="flex w-full items-center gap-3 p-4 text-left transition-colors hover:bg-paper/60"
              >
                <span
                  aria-hidden="true"
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                    group.color === "white" ? "bg-pine" : "bg-amber"
                  }`}
                >
                  <span
                    className={`block h-5 w-5 rounded-full border-2 ${
                      group.color === "white"
                        ? "border-paper bg-paper"
                        : "border-paper bg-pine"
                    }`}
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold uppercase tracking-[0.16em] text-amber">
                    {group.sideLabel} repertoire
                  </span>
                  <span className="mt-0.5 block font-display text-xl font-semibold leading-tight text-ink">
                    {group.title}
                  </span>
                  <span className="mt-1 block text-sm leading-snug text-ink-soft">
                    {allLines.length} lines · {mastered} mastered · {learning} learning ·{" "}
                    {fresh} new
                  </span>
                </span>
                <ChevronDownIcon
                  className={`h-5 w-5 shrink-0 text-ink-soft transition-transform ${
                    open ? "rotate-180" : ""
                  }`}
                />
              </button>

              {open && (
                <div id={`opening-group-${group.color}`} className="border-t border-paper-deep">
                  {isSearching && (
                    <p className="px-4 pt-3 text-sm text-ink-soft">
                      {visibleLines.length} of {allLines.length} lines match “{trimmedQuery}”
                    </p>
                  )}

                  {visibleLines.length === 0 ? (
                    <p className="px-4 py-6 text-center text-sm leading-relaxed text-ink-soft">
                      No lines match “{trimmedQuery}”. Try another variation name or ECO
                      code.
                    </p>
                  ) : (
                    <ul className="divide-y divide-paper-deep">
                      {visibleLines.map((line) => {
                        const status = lineStatus(progress, line.id);
                        const movesHint = distinguishingMoves[line.id];
                        return (
                          <li key={line.id} className="p-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="shrink-0 rounded-lg bg-sand px-2 py-1 text-sm font-bold tracking-wide text-ink-soft">
                                {line.eco}
                              </span>
                              <StatusBadge status={status} />
                            </div>
                            <button
                              type="button"
                              onClick={() => onLearn(line.id)}
                              aria-label={lineButtonLabel(line.name, movesHint)}
                              className="mt-1 flex min-h-11 w-full flex-wrap items-baseline gap-x-2 py-1 text-left text-[15px] font-semibold leading-snug text-ink hover:text-pine"
                            >
                              <span>{line.name}</span>
                              {movesHint && (
                                <span
                                  aria-hidden="true"
                                  className="text-sm font-normal text-ink-soft"
                                >
                                  — {movesHint}
                                </span>
                              )}
                            </button>
                            <div className="mt-3 grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => onLearn(line.id)}
                                className="min-h-11 rounded-xl border border-paper-deep bg-paper px-3 text-sm font-semibold text-ink transition-colors hover:bg-paper-deep"
                              >
                                Learn
                              </button>
                              <button
                                type="button"
                                onClick={() => onDrill(line.id)}
                                className="min-h-11 rounded-xl bg-pine px-3 text-sm font-semibold text-white transition-colors hover:bg-pine-light"
                              >
                                Drill
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
