import { useLayoutEffect, useRef, type MutableRefObject } from "react";
import { OPENING_GROUPS, linesForGroup } from "../data";
import type { PendingScroll } from "../components/todayModel";
import { distinguishingMovesByLine, lineButtonLabel } from "../lib/moveText";
import { lineStatus, todayISO, type LineStatus } from "../lib/progress";
import type { Color, ProgressData } from "../lib/types";
import {
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  SearchIcon,
} from "../components/Icons";
import { MasteryBar } from "../components/MasteryBar";
import {
  Button,
  IconButton,
  ScreenHeader,
  SegmentedControl,
  StickyNext,
} from "../components/ui";
import {
  LONDON_GUIDE_TITLE,
  filterOpeningLines,
  pickGroupDrillLineId,
  pickStudyGuideRoot,
  showsStudyGuide,
  summarizeOpeningGroup,
} from "../components/openingsGroups";

interface OpeningsScreenProps {
  progress: ProgressData;
  expanded: Record<Color, boolean>;
  onToggleGroup: (color: Color) => void;
  onOpenGuide: (lineId: string) => void;
  onLearn: (lineId: string) => void;
  onDrill: (lineId: string) => void;
  query: string;
  onQueryChange: (query: string) => void;
  selectedColor: Color;
  onSelectedColorChange: (color: Color) => void;
  pendingScrollRef?: MutableRefObject<PendingScroll | null>;
}

function StatusBadge({ status, id }: { status: LineStatus; id?: string }) {
  if (status === "mastered") {
    return (
      <span
        id={id}
        className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-pine"
      >
        <CheckIcon className="h-4 w-4" />
        Mastered
      </span>
    );
  }
  if (status === "learning") {
    return (
      <span
        id={id}
        className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-amber"
      >
        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-amber" />
        Learning
      </span>
    );
  }
  return (
    <span
      id={id}
      className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-ink-soft"
    >
      <span aria-hidden="true" className="h-2 w-2 rounded-full bg-ink-soft" />
      New
    </span>
  );
}

export function OpeningsScreen({
  progress,
  expanded,
  onToggleGroup,
  onOpenGuide,
  onLearn,
  onDrill,
  query,
  onQueryChange,
  selectedColor,
  onSelectedColorChange,
  pendingScrollRef,
}: OpeningsScreenProps) {
  const trimmedQuery = query.trim();
  const isSearching = trimmedQuery.length > 0;
  const today = todayISO();
  const preSearchScrollRef = useRef(0);
  const wasSearchingRef = useRef(isSearching);
  const whiteCount = linesForGroup("white").length;
  const blackCount = linesForGroup("black").length;
  const groups = OPENING_GROUPS.map((group) => {
    const allLines = linesForGroup(group.color);
    return {
      group,
      allLines,
      visibleLines: filterOpeningLines(allLines, query),
    };
  });
  const noMatches = isSearching && groups.every((g) => g.visibleLines.length === 0);
  const stickyGroup =
    !isSearching && expanded[selectedColor]
      ? groups.find(({ group }) => group.color === selectedColor)
      : undefined;
  const stickyGuide = stickyGroup
    ? showsStudyGuide(selectedColor, query)
      ? pickStudyGuideRoot(stickyGroup.allLines)
      : null
    : null;
  const stickyLine =
    stickyGroup && !stickyGuide
      ? stickyGroup.allLines.find(
          (line) =>
            line.id ===
            (pickGroupDrillLineId(stickyGroup.allLines, progress, today) ??
              stickyGroup.allLines[0]?.id),
        )
      : undefined;

  useLayoutEffect(() => {
    if (!isSearching && wasSearchingRef.current) {
      window.scrollTo({ top: preSearchScrollRef.current, left: 0, behavior: "auto" });
    }
    wasSearchingRef.current = isSearching;
  }, [isSearching]);

  useLayoutEffect(() => {
    const pending = pendingScrollRef?.current;
    if (!pending || pending.tab !== "openings") return;
    pendingScrollRef!.current = null;
    if (pending.sourceLineId) {
      const row = Array.from(
        document.querySelectorAll<HTMLElement>("[data-line-id]"),
      ).find((element) => element.dataset.lineId === pending.sourceLineId);
      if (row) {
        row.scrollIntoView({ block: "center" });
        return;
      }
    }
    if (typeof pending.scrollY === "number") {
      window.scrollTo({ top: pending.scrollY, left: 0, behavior: "auto" });
    }
  }, [pendingScrollRef, query, expanded]);

  return (
    <div className="space-y-3 pb-20">
      <ScreenHeader
        eyebrow="Repertoire"
        title="Openings"
        subtitle="Tap a line to learn it · Drill tests memory"
      />

      <SegmentedControl
        label="Opening colour"
        value={selectedColor}
        onChange={(value) => onSelectedColorChange(value as Color)}
        options={[
          { id: "white", label: `White · ${whiteCount}` },
          { id: "black", label: `Black · ${blackCount}` },
        ]}
      />

      <label className="relative block">
        <span className="sr-only">Search lines</span>
        <SearchIcon className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-soft" />
        <input
          type="search"
          value={query}
          onChange={(event) => {
            if (!isSearching) preSearchScrollRef.current = window.scrollY;
            onQueryChange(event.target.value);
          }}
          placeholder="Search by name or ECO code…"
          className="min-h-12 w-full rounded-2xl border border-paper-deep bg-card py-2.5 pl-11 pr-12 text-base text-ink shadow-sm placeholder:text-ink-soft focus:border-amber"
        />
        {query.length > 0 && !noMatches && (
          <IconButton
            aria-label="Clear search"
            onClick={() => onQueryChange("")}
            className="absolute right-1 top-1/2 -translate-y-1/2"
          >
            <CloseIcon className="h-5 w-5" />
          </IconButton>
        )}
      </label>

      {noMatches ? (
        <div className="rounded-panel border border-paper-deep bg-card p-4 text-center">
          <p className="text-sm leading-relaxed text-ink-soft">
            No lines match “{trimmedQuery}”. Try another variation name or ECO code.
          </p>
          <Button
            variant="secondary"
            size="sm"
            className="mt-3"
            onClick={() => onQueryChange("")}
          >
            Clear search
          </Button>
        </div>
      ) : (
      <div className="space-y-3">
        {groups
          .filter(({ group, visibleLines }) =>
            isSearching ? visibleLines.length > 0 : group.color === selectedColor,
          )
          .map(({ group, allLines, visibleLines }) => {
          const distinguishingMoves = distinguishingMovesByLine(allLines);
          const open = expanded[group.color] || isSearching;
          const summary = summarizeOpeningGroup(allLines, progress);
          const guideRoot = showsStudyGuide(group.color, query)
            ? pickStudyGuideRoot(allLines)
            : null;
          const guideDrillLineId = guideRoot
            ? pickGroupDrillLineId(allLines, progress, today)
            : null;

          return (
            <section
              key={group.color}
              className="overflow-hidden rounded-3xl border border-paper-deep bg-card shadow-sm"
            >
              <div>
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={`opening-group-${group.color}`}
                  onClick={() => onToggleGroup(group.color)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-paper/60"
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
                      {summary.total} lines · {summary.mastered} mastered ·{" "}
                      {summary.learning} learning · {summary.fresh} new
                    </span>
                  </span>
                  <ChevronDownIcon
                    className={`h-5 w-5 shrink-0 text-ink-soft transition-transform ${
                      open ? "rotate-180" : ""
                    }`}
                  />
                </button>
                <div className="px-4 pb-3">
                  <MasteryBar
                    label={group.title}
                    mastered={summary.mastered}
                    total={summary.total}
                  />
                  <p className="mt-1 text-sm text-ink-soft">
                    {summary.mastered}/{summary.total} mastered
                  </p>
                </div>
              </div>

              {open && (
                <div id={`opening-group-${group.color}`} className="border-t border-paper-deep">
                  {isSearching && (
                    <p className="px-4 pt-3 text-sm text-ink-soft">
                      {visibleLines.length} of {allLines.length} lines match “{trimmedQuery}”
                    </p>
                  )}

                  {guideRoot ? (
                    <ul className="divide-y divide-paper-deep">
                      <li
                        data-line-id={guideRoot.id}
                        className="relative flex items-stretch gap-2 px-3 py-2"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenGuide(guideRoot.id)}
                          aria-label={LONDON_GUIDE_TITLE}
                          aria-describedby="london-guide-summary"
                          className="absolute inset-0 rounded-xl transition-colors hover:bg-paper/60"
                        />
                        <div className="pointer-events-none relative min-w-0 flex-1 px-1.5 py-1">
                          <span className="block text-base font-semibold leading-snug text-ink">
                            {LONDON_GUIDE_TITLE}
                          </span>
                          <span
                            id="london-guide-summary"
                            className="mt-0.5 block text-sm leading-snug text-ink-soft"
                          >
                            {summary.total} lines · {summary.mastered} mastered ·{" "}
                            {summary.learning} learning · {summary.fresh} new
                          </span>
                          <span className="mt-2 block">
                            <MasteryBar
                              label="London lines"
                              mastered={summary.mastered}
                              total={summary.total}
                            />
                          </span>
                          <span className="mt-1 block text-sm text-ink-soft">
                            {summary.mastered}/{summary.total} mastered
                          </span>
                        </div>
                        {guideDrillLineId && (
                          <button
                            type="button"
                            onClick={() => onDrill(guideDrillLineId)}
                            className="relative min-h-11 min-w-11 shrink-0 self-center rounded-xl border border-paper-deep bg-card px-3 text-sm font-semibold text-pine transition-colors hover:bg-paper"
                          >
                            Drill
                          </button>
                        )}
                      </li>
                    </ul>
                  ) : (
                    <ul className="divide-y divide-paper-deep">
                      {visibleLines.map((line) => {
                        const status = lineStatus(progress, line.id);
                        const movesHint = distinguishingMoves[line.id];
                        const statusId = `line-status-${line.id}`;
                        return (
                          <li
                            key={line.id}
                            data-line-id={line.id}
                            className="flex items-stretch gap-2 px-3 py-1"
                          >
                            <button
                              type="button"
                              onClick={() => onLearn(line.id)}
                              aria-label={lineButtonLabel(line.name, movesHint)}
                              aria-describedby={statusId}
                              className="flex min-h-11 min-w-0 flex-1 items-start gap-2 rounded-xl px-1.5 py-1 text-left transition-colors hover:bg-paper/60"
                            >
                              <span className="mt-0.5 shrink-0 rounded bg-sand px-1.5 py-0.5 text-sm font-bold leading-tight tracking-wide text-ink-soft">
                                {line.eco}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="line-clamp-2 text-base font-semibold leading-snug text-ink">
                                  {line.name}
                                </span>
                                <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm leading-snug text-ink-soft">
                                  <StatusBadge status={status} id={statusId} />
                                  {movesHint && (
                                    <span className="min-w-0 truncate">{movesHint}</span>
                                  )}
                                </span>
                              </span>
                            </button>
                            {progress.cards[line.id] && (
                              <button
                                type="button"
                                onClick={() => onDrill(line.id)}
                                className="min-h-11 min-w-11 shrink-0 self-center rounded-xl border border-paper-deep bg-card px-3 text-sm font-semibold text-pine transition-colors hover:bg-paper"
                              >
                                Drill
                              </button>
                            )}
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
      )}

      {(stickyGuide || stickyLine) && (
        <StickyNext label="Openings next step">
          <Button
            variant="primary"
            block
            onClick={() =>
              stickyGuide
                ? onOpenGuide(stickyGuide.id)
                : stickyLine && onLearn(stickyLine.id)
            }
          >
            Continue · {stickyGuide ? LONDON_GUIDE_TITLE : stickyLine?.name}
          </Button>
        </StickyNext>
      )}
    </div>
  );
}
