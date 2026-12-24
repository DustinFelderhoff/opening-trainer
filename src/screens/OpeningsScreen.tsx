import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type MutableRefObject,
} from "react";
import { linesForGroup, repertoire } from "../data";
import type { PendingScroll } from "../components/todayModel";
import type { MainLinesContent } from "../lib/lessonContent";
import { distinguishingMovesByLine, lineButtonLabel } from "../lib/moveText";
import { knownLineIds, lineStatus, todayISO, type LineStatus } from "../lib/progress";
import type { Color, ProgressData } from "../lib/types";
import { CheckIcon, CloseIcon, SearchIcon } from "../components/Icons";
import {
  Alert,
  Button,
  Disclosure,
  Eyebrow,
  IconButton,
  Pill,
  ProgressBar,
  ScreenHeader,
  SegmentedControl,
  StickyNext,
} from "../components/ui";
import {
  filterOpeningFamilies,
  openingFamilies,
  openingFamilyNameMatches,
  pickContinueLine,
  summarizeOpeningGroup,
} from "../components/openingsGroups";

interface LondonEntryComponentProps {
  query: string;
  progress: ProgressData;
  onOpenNode: (nodeId: string) => void;
  onMatchesChange?: (matches: boolean) => void;
  onContentLoaded?: () => void;
}

const loadLondonEntry = () =>
  import("../components/LondonOpeningsEntry").then(
    (module) => module.LondonOpeningsEntry,
  );

interface OpeningsScreenProps {
  progress: ProgressData;
  mainLines?: MainLinesContent | null;
  expandedFamilies: Record<string, boolean>;
  onToggleFamily: (familyId: string, nextOpen: boolean) => void;
  onLearn: (lineId: string) => void;
  onDrill: (lineId: string) => void;
  onOpenLondon?: (nodeId?: string) => void;
  onLondonContent?: () => void;
  query: string;
  onQueryChange: (query: string) => void;
  selectedColor: Color;
  onSelectedColorChange: (color: Color) => void;
  pendingScrollRef?: MutableRefObject<PendingScroll | null>;
}

/** Restores the pending Openings scroll target, falling back past hidden rows. */
export function applyOpeningsPendingScroll(
  pending: PendingScroll,
  doc: Pick<Document, "querySelectorAll">,
  win: Pick<Window, "scrollTo">,
): void {
  if (pending.sourceLineId) {
    const row = Array.from(
      doc.querySelectorAll<HTMLElement>("[data-line-id]"),
    ).find((element) => element.dataset.lineId === pending.sourceLineId);
    if (row && !row.closest("[hidden]")) {
      row.scrollIntoView({ block: "center" });
      return;
    }
  }
  if (typeof pending.scrollY === "number") {
    win.scrollTo({ top: pending.scrollY, left: 0, behavior: "auto" });
  }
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
  mainLines = null,
  expandedFamilies,
  onToggleFamily,
  onLearn,
  onDrill,
  onOpenLondon,
  onLondonContent,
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
  const [LondonEntry, setLondonEntry] =
    useState<ComponentType<LondonEntryComponentProps> | null>(null);
  const [londonLoadError, setLondonLoadError] = useState(false);
  const [londonRetryNonce, setLondonRetryNonce] = useState(0);
  const [londonMatches, setLondonMatches] = useState<boolean | null>(null);
  const handleLondonMatches = useCallback(
    (matches: boolean) => setLondonMatches(matches),
    [],
  );
  useEffect(() => {
    let active = true;
    setLondonLoadError(false);
    void loadLondonEntry()
      .then((component) => {
        if (active) setLondonEntry(() => component);
      })
      .catch(() => {
        if (active) setLondonLoadError(true);
      });
    return () => {
      active = false;
    };
  }, [londonRetryNonce]);
  const changeQuery = (next: string) => {
    setLondonMatches(null);
    onQueryChange(next);
  };
  const whiteCount = linesForGroup("white").length;
  const blackCount = linesForGroup("black").length;
  const known = knownLineIds(repertoire);
  const allFamilies = openingFamilies(
    repertoire.openings.filter((opening) => known.has(opening.id)),
    mainLines,
  );
  const visibleFamilies = isSearching
    ? filterOpeningFamilies(allFamilies, query)
    : allFamilies.filter((family) => family.color === selectedColor);
  const showLondonSlot = selectedColor === "white" || isSearching;
  const noMatches =
    isSearching && visibleFamilies.length === 0 && londonMatches === false;
  const defaultOpenId = allFamilies.find(
    (family) => family.color === selectedColor,
  )?.id;
  const stickyLondon = !isSearching && selectedColor === "white";
  const stickyFamily = isSearching
    ? undefined
    : (visibleFamilies.find(
        (family) =>
          expandedFamilies[family.id] ?? family.id === defaultOpenId,
      ) ?? visibleFamilies[0]);
  const stickyLine = stickyFamily
    ? pickContinueLine(stickyFamily, progress, today)
    : null;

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
    applyOpeningsPendingScroll(pending, document, window);
  }, [pendingScrollRef, query, expandedFamilies]);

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
            changeQuery(event.target.value);
          }}
          placeholder="Search by name or ECO code…"
          className="min-h-12 w-full rounded-2xl border border-paper-deep bg-card py-2.5 pl-11 pr-12 text-base text-ink shadow-sm placeholder:text-ink-soft focus:border-amber"
        />
        {query.length > 0 && !noMatches && (
          <IconButton
            aria-label="Clear search"
            onClick={() => changeQuery("")}
            className="absolute right-1 top-1/2 -translate-y-1/2"
          >
            <CloseIcon className="h-5 w-5" />
          </IconButton>
        )}
      </label>

      <div className="space-y-3">
        {showLondonSlot &&
          (LondonEntry ? (
            <LondonEntry
              query={query}
              progress={progress}
              onOpenNode={(nodeId) => onOpenLondon?.(nodeId)}
              onMatchesChange={handleLondonMatches}
              onContentLoaded={onLondonContent}
            />
          ) : londonLoadError ? (
            <Alert
              tone="info"
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setLondonRetryNonce((n) => n + 1)}
                >
                  Retry
                </Button>
              }
            >
              London content needs one online visit first.
            </Alert>
          ) : (
            <p role="status" className="text-sm text-ink-soft">
              Loading London…
            </p>
          ))}
        {noMatches && (
          <div className="rounded-panel border border-paper-deep bg-card p-4 text-center">
            <p className="text-sm leading-relaxed text-ink-soft">
              No lines match “{trimmedQuery}”. Try another variation name or ECO
              code.
            </p>
            <Button
              variant="secondary"
              size="sm"
              className="mt-3"
              onClick={() => changeQuery("")}
            >
              Clear search
            </Button>
          </div>
        )}
        {!noMatches &&
          visibleFamilies.map((family) => {
            const open =
              isSearching ||
              (expandedFamilies[family.id] ?? family.id === defaultOpenId);
            const fullFamily =
              allFamilies.find((item) => item.id === family.id) ?? family;
            const summary = summarizeOpeningGroup(fullFamily.lines, progress);
            const allTotal = fullFamily.lines.length;
            const distinguishingMoves = distinguishingMovesByLine(
              fullFamily.lines,
            );
            return (
              <section
                key={family.id}
                className="overflow-hidden rounded-3xl border border-paper-deep bg-card shadow-sm"
              >
                <Disclosure
                  id={`opening-family-${family.id}`}
                  open={open}
                  disabled={isSearching}
                  disabledHint="Expanded while searching"
                  onToggle={() => {
                    if (!isSearching) onToggleFamily(family.id, !open);
                  }}
                  trigger={
                    <span className="flex items-center gap-3 px-4 py-3">
                      <span
                        aria-hidden="true"
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                          family.color === "white" ? "bg-pine" : "bg-amber"
                        }`}
                      >
                        <span
                          className={`block h-5 w-5 rounded-full border-2 ${
                            family.color === "white"
                              ? "border-paper bg-paper"
                              : "border-paper bg-pine"
                          }`}
                        />
                      </span>
                      <span className="min-w-0 flex-1">
                        <Eyebrow as="span" tone="accent" className="block">
                          {family.color === "white" ? "White" : "Black"} repertoire
                        </Eyebrow>
                        <span className="mt-0.5 block font-display text-xl font-semibold leading-tight text-ink">
                          {family.name}
                        </span>
                        <span className="mt-1 block text-sm leading-snug text-ink-soft">
                          {summary.total} variants · {summary.mastered} mastered ·{" "}
                          {summary.learning} learning · {summary.fresh} new
                        </span>
                      </span>
                    </span>
                  }
                >
                  <div className="px-4 pb-3">
                    {summary.total > 0 && (
                      <ProgressBar
                        label={`${family.name} mastery`}
                        value={summary.mastered}
                        max={summary.total}
                        tone="success"
                        size="sm"
                      />
                    )}
                    <p className="mt-1 text-sm text-ink-soft">
                      {summary.mastered}/{summary.total} mastered
                    </p>
                  </div>
                  <div className="border-t border-paper-deep">
                    {isSearching && (
                      <p className="px-4 pt-3 text-sm text-ink-soft">
                        {openingFamilyNameMatches(family.name, query)
                          ? `Family name matches “${trimmedQuery}” · ${family.lines.length} ${family.lines.length === 1 ? "line" : "lines"}`
                          : `${family.lines.length} of ${allTotal} lines match “${trimmedQuery}”`}
                      </p>
                    )}
                    <ul className="divide-y divide-paper-deep">
                      {family.lines.map((line) => {
                        const status = lineStatus(progress, line.id);
                        const movesHint = distinguishingMoves[line.id];
                        const statusId = `line-status-${line.id}`;
                        const isMain = line.id === family.mainLineId;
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
                                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                                  <span className="line-clamp-2 min-w-0 text-base font-semibold leading-snug text-ink">
                                    {line.name}
                                  </span>
                                  {isMain && (
                                    <Pill tone="accent" uppercase>
                                      Main line
                                    </Pill>
                                  )}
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
                  </div>
                </Disclosure>
              </section>
            );
          })}
      </div>

      {(stickyLondon || stickyLine) && (
        <StickyNext label="Openings next step">
          {stickyLondon ? (
            <Button variant="primary" block onClick={() => onOpenLondon?.()}>
              Continue · London
            </Button>
          ) : (
            <Button
              variant="primary"
              block
              onClick={() => stickyLine && onLearn(stickyLine.id)}
            >
              Continue · {stickyLine?.name}
            </Button>
          )}
        </StickyNext>
      )}
    </div>
  );
}
