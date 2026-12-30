import { useEffect, useState, type ReactNode } from "react";
import { ChevronRightIcon } from "./Icons";
import { Card } from "./Card";
import { Alert, Button, Disclosure, Eyebrow, ProgressBar } from "./ui";
import {
  LONDON_UNAVAILABLE_MESSAGE,
  loadLondonContent,
  type LondonContent,
} from "../lib/londonContent";
import { legacyReferenceLines, orderedFamilies } from "../lib/londonTree";
import { LONDON_SPEC, cardIdFor, colorName, type OpeningSpec } from "../lib/openingSpec";
import { formatMoveSequence } from "../lib/moveText";
import {
  normalizeOpeningSearch,
  openingFamilyNameMatches,
} from "./openingsGroups";
import type { ProgressData } from "../lib/types";

export interface LondonOpeningsEntryProps {
  /** Which opening this card is for. Defaults to London. */
  spec?: OpeningSpec;
  query: string;
  progress?: ProgressData;
  onOpenNode: (nodeId: string) => void;
  onMatchesChange?: (matches: boolean) => void;
  onContentLoaded?: () => void;
  initialContent?: LondonContent;
}

/** How a family's first reply reads: `1...d5` for a White opening, `2.d4` for a Black one. */
function familyMoveLabel(
  spec: OpeningSpec,
  family: { id?: string; firstMove: string; label: string },
): string {
  if (family.id === "other-lines") return family.label;
  return spec.id === LONDON_SPEC.id ? `1...${family.firstMove}` : family.label;
}

function nameFor(spec: OpeningSpec): string {
  return spec.id === LONDON_SPEC.id ? "London System one setup" : spec.title;
}

function londonEntryMatches(
  content: LondonContent,
  query: string,
  spec: OpeningSpec = LONDON_SPEC,
): boolean {
  const trimmed = query.trim();
  if (!trimmed) return true;
  if (openingFamilyNameMatches(nameFor(spec), trimmed)) return true;
  const normalized = normalizeOpeningSearch(trimmed);
  if (
    orderedFamilies(content.tree).some((family) =>
      openingFamilyNameMatches(
        `${familyMoveLabel(spec, family)} ${family.label} ${family.firstMove} ${family.note}`,
        trimmed,
      ),
    )
  ) {
    return true;
  }
  if (spec.id !== LONDON_SPEC.id) {
    return (content.tree.coverage ?? []).some(
      (line) =>
        typeof line.id === "string" &&
        (openingFamilyNameMatches(line.id, trimmed) ||
          normalizeOpeningSearch(String(line.section ?? "")).includes(normalized)),
    );
  }
  if (
    legacyReferenceLines(content.tree).some(
      (line) =>
        openingFamilyNameMatches(line.name, trimmed) ||
        normalizeOpeningSearch(line.eco ?? "").includes(normalized),
    )
  ) {
    return true;
  }
  return /^(?:1)?(?:d5|nf6|g6|d6|c6|e6|c5|f5|nc6|e5)$/i.test(normalized);
}

/** One London entry for Openings: families in teaching order + legacy reference disclosure. */
export function LondonOpeningsEntry({
  spec = LONDON_SPEC,
  query,
  progress,
  onOpenNode,
  onMatchesChange,
  onContentLoaded,
  initialContent,
}: LondonOpeningsEntryProps) {
  const [content, setContent] = useState<LondonContent | null>(
    initialContent ?? null,
  );
  const [error, setError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [referenceOpen, setReferenceOpen] = useState(false);

  useEffect(() => {
    if (initialContent) return;
    let active = true;
    setError(false);
    loadLondonContent(undefined, spec)
      .then((result) => {
        if (!active) return;
        if (result.ok) {
          setContent(result.content);
          onContentLoaded?.();
        } else setError(true);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [initialContent, retryNonce, onContentLoaded, spec]);

  const matches = content ? londonEntryMatches(content, query, spec) : null;
  useEffect(() => {
    if (matches !== null) onMatchesChange?.(matches);
  }, [matches, onMatchesChange]);

  const cards = progress?.cards ?? {};
  const masteredIn = (nodeIds: string[]) => {
    const seen = new Set<string>();
    let count = 0;
    for (const id of nodeIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      const card = cards[cardIdFor(spec, id)];
      if (card && card.intervalDays >= 21) count += 1;
    }
    return count;
  };
  const headerSummary = content
    ? (() => {
        const all = Object.keys(content.tree.nodes);
        const lead =
          spec.id === LONDON_SPEC.id ? "Answer Black from one setup · " : "";
        return `${lead}${all.length} positions · ${masteredIn(all)}/${all.length} mastered`;
      })()
    : "";
  const isLondon = spec.id === LONDON_SPEC.id;

  const header = (
    <div className="px-4 py-3" data-opening={spec.id}>
      <span className="min-w-0">
        <Eyebrow as="span" tone="accent" className="block">
          {colorName(spec.side)} repertoire
        </Eyebrow>
        <span className="mt-0.5 block font-display text-xl font-semibold leading-tight text-ink">
          {isLondon ? "London System · one setup" : spec.title}
        </span>
        <span className="mt-1 block text-sm leading-snug text-ink-soft">
          {content ? headerSummary : isLondon ? "Answer Black from one setup" : "Loading positions"}
        </span>
      </span>
    </div>
  );

  const shell = (body: ReactNode) => (
    <Card>
      {header}
      {body}
    </Card>
  );

  if (!content) {
    if (error) {
      return shell(
        <div className="p-4">
          <Alert
            tone="info"
            action={
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setRetryNonce((n) => n + 1)}
              >
                Retry
              </Button>
            }
          >
            {isLondon ? LONDON_UNAVAILABLE_MESSAGE : `${spec.title} content needs one online visit first.`}
          </Alert>
        </div>,
      );
    }
    return shell(
      <p role="status" className="px-4 py-3 text-sm text-ink-soft">
        Loading {spec.title}…
      </p>,
    );
  }

  if (!matches) return null;

  const { tree } = content;
  const trimmed = query.trim();
  const isSearching = trimmed.length > 0;
  const normalized = normalizeOpeningSearch(trimmed);
  const nameMatches =
    !isSearching || openingFamilyNameMatches(nameFor(spec), trimmed);
  const families = orderedFamilies(tree).filter(
    (family) =>
      !isSearching ||
      nameMatches ||
      openingFamilyNameMatches(
        `${familyMoveLabel(spec, family)} ${family.label} ${family.firstMove} ${family.note}`,
        trimmed,
      ),
  );
  const legacy = legacyReferenceLines(tree).filter(
    (line) =>
      !isSearching ||
      nameMatches ||
      openingFamilyNameMatches(line.name, trimmed) ||
      normalizeOpeningSearch(line.eco ?? "").includes(normalized),
  );
  const coverage = tree.coverage ?? [];
  const coverageCount = (status: string) =>
    coverage.filter((entry) => entry.status === status).length;
  const missingReasons = coverage
    .filter(
      (entry) =>
        entry.status === "missing" &&
        (typeof entry.reason === "string" || typeof entry.confirm === "string"),
    )
    .map((entry) => String(entry.reason ?? entry.confirm));

  return shell(
    <>
      {coverage.length > 0 && (
        <div
          data-london-coverage
          className="border-t border-paper-deep px-4 py-2 text-sm leading-snug text-ink-soft"
        >
          {isLondon ? (
            <p>
              Coverage: {coverageCount("exact")} exact ·{" "}
              {coverageCount("transposition")} transposition ·{" "}
              {coverageCount("side-lesson")} side-lesson ·{" "}
              {coverageCount("missing")} missing
            </p>
          ) : (
            <p>
              {coverageCount("exact")} of {coverage.length} named lines match your moves
              {coverageCount("diverges") > 0
                ? ` · ${coverageCount("diverges")} use another move`
                : ""}
            </p>
          )}
          {missingReasons.length > 0 && (
            <p className="mt-1 text-ink-soft">
              {missingReasons.length} missing lines are not in the trainer yet.
            </p>
          )}
        </div>
      )}
      <div>
        {!isSearching && (
          <div className="px-4 py-2">
            <Button
              variant="secondary"
              size="sm"
              block
              onClick={() => onOpenNode("branch")}
            >
              Practice replies
            </Button>
          </div>
        )}
        <ul>
          {families.map((family) => {
            const mastered = masteredIn(family.nodes);
            return (
              <li key={family.id} data-london-family={family.id}>
                <button
                  type="button"
                  onClick={() => onOpenNode(family.rootNode)}
                  aria-label={`${familyMoveLabel(spec, family)}, ${family.nodeCount} positions${family.ownCount > 0 ? `, ${family.ownCount} of your games` : ""}`}
                  className="flex min-h-11 w-full items-start gap-2 px-4 py-2 text-left"
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-base font-semibold leading-snug text-ink">
                        {familyMoveLabel(spec, family)}
                      </span>
                      <span className="text-sm leading-snug text-ink-soft">
                        {family.nodeCount} positions
                      </span>
                      {family.ownCount > 0 ? (
                        <span className="text-sm leading-snug text-ink-soft">
                          · {family.ownCount} of your games
                        </span>
                      ) : null}
                    </span>
                    <span className="mt-1 block text-sm leading-snug text-ink-soft">
                      {isLondon ? family.label : family.note}
                    </span>
                    <span className="mt-1 block">
                      {family.nodeCount > 0 && (
                        <ProgressBar
                          label={`${familyMoveLabel(spec, family)} mastery`}
                          value={mastered}
                          max={family.nodeCount}
                          tone="success"
                          size="sm"
                        />
                      )}
                      <span className="mt-0.5 block text-sm text-ink-soft">
                        {mastered}/{family.nodeCount} mastered
                      </span>
                    </span>
                  </span>
                  <ChevronRightIcon className="mt-1 h-5 w-5 shrink-0 text-ink-soft" />
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      {legacyReferenceLines(tree).length > 0 && (!isSearching || legacy.length > 0) && (
        <div>
          <Disclosure
            id="london-reference-variations"
            open={isSearching ? legacy.length > 0 : referenceOpen}
            disabled={isSearching}
            disabledHint="Expanded while searching"
            onToggle={() => setReferenceOpen((open) => !open)}
            trigger={
              <span className="flex min-h-11 w-full items-center gap-2 px-4 py-2 text-left">
                <span className="min-w-0 flex-1 text-base font-semibold text-ink">
                  Reference variations
                </span>
                <span className="shrink-0 text-sm text-ink-soft">
                  {legacyReferenceLines(tree).length} legacy lines
                </span>
              </span>
            }
          >
            <ul>
              {legacy.map((line) => (
                <li
                  key={line.lineId}
                  data-line-id={line.lineId}
                  className="px-4 py-2"
                >
                  <p className="text-base leading-snug text-ink">{line.name}</p>
                  <p className="mt-0.5 text-sm leading-snug text-ink-soft">
                    {line.eco ? `${line.eco} · ` : ""}
                    {formatMoveSequence(line.moves)}
                  </p>
                </li>
              ))}
            </ul>
          </Disclosure>
        </div>
      )}
    </>,
  );
}
