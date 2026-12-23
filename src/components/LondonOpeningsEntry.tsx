import { useEffect, useState, type ReactNode } from "react";
import { ChevronRightIcon } from "./Icons";
import { Alert, Button, Disclosure, Eyebrow } from "./ui";
import { MasteryBar } from "./MasteryBar";
import {
  LONDON_UNAVAILABLE_MESSAGE,
  loadLondonContent,
  type LondonContent,
} from "../lib/londonContent";
import {
  legacyReferenceLines,
  orderedFamilies,
} from "../lib/londonTree";
import {
  normalizeOpeningSearch,
  openingFamilyNameMatches,
} from "./openingsGroups";

export interface LondonOpeningsEntryProps {
  query: string;
  onOpenNode: (nodeId: string) => void;
  onLearn: (lineId: string) => void;
  initialContent?: LondonContent;
}

/** One London entry for Openings: families in teaching order + legacy reference disclosure. */
export function LondonOpeningsEntry({
  query,
  onOpenNode,
  onLearn,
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
    loadLondonContent()
      .then((result) => {
        if (!active) return;
        if (result.ok) setContent(result.content);
        else setError(true);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [initialContent, retryNonce]);

  const header = (
    <div className="px-4 py-3">
      <span className="min-w-0">
        <Eyebrow as="span" tone="accent" className="block">
          White repertoire
        </Eyebrow>
        <span className="mt-0.5 block font-display text-xl font-semibold leading-tight text-ink">
          London System · one setup
        </span>
        <span className="mt-1 block text-sm leading-snug text-ink-soft">
          {content
            ? `Answer Black from one setup · ${content.tree.counts.nodes ?? Object.keys(content.tree.nodes).length} positions`
            : "Answer Black from one setup"}
        </span>
      </span>
    </div>
  );

  const shell = (body: ReactNode) => (
    <section className="overflow-hidden rounded-3xl border border-paper-deep bg-card shadow-sm">
      {header}
      {body}
    </section>
  );

  if (!content) {
    if (error) {
      return shell(
        <div className="border-t border-paper-deep p-4">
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
            {LONDON_UNAVAILABLE_MESSAGE}
          </Alert>
        </div>,
      );
    }
    return shell(
      <p role="status" className="border-t border-paper-deep px-4 py-3 text-sm text-ink-soft">
        Loading London…
      </p>,
    );
  }

  const { tree } = content;
  const trimmed = query.trim();
  const isSearching = trimmed.length > 0;
  const normalized = normalizeOpeningSearch(trimmed);
  const nameMatches =
    !isSearching || openingFamilyNameMatches("London System one setup", trimmed);
  const allFamilies = orderedFamilies(tree);
  const families = allFamilies.filter(
    (family) =>
      !isSearching ||
      nameMatches ||
      openingFamilyNameMatches(
        `1...${family.firstMove} ${family.label} ${family.firstMove}`,
        trimmed,
      ),
  );
  const allLegacy = legacyReferenceLines(tree);
  const legacy = allLegacy.filter(
    (line) =>
      !isSearching ||
      nameMatches ||
      openingFamilyNameMatches(line.name, trimmed) ||
      normalizeOpeningSearch(line.eco).includes(normalized),
  );
  if (isSearching && families.length === 0 && legacy.length === 0) return null;

  const referenceList = legacy.map((line) => (
    <li key={line.lineId} data-line-id={line.lineId}>
      <button
        type="button"
        onClick={() => onLearn(line.lineId)}
        className="flex min-h-11 w-full items-start gap-2 px-4 py-2 text-left transition-colors hover:bg-paper/60"
      >
        <span className="mt-0.5 shrink-0 rounded bg-sand px-1.5 py-0.5 text-sm font-bold leading-tight tracking-wide text-ink-soft">
          {line.eco}
        </span>
        <span className="min-w-0 flex-1 text-base leading-snug text-ink">
          {line.name}
        </span>
      </button>
    </li>
  ));

  return shell(
    <>
      <div className="border-t border-paper-deep">
        <ul className="divide-y divide-paper-deep">
          {families.map((family) => (
            <li key={family.id} data-london-family={family.id}>
              <button
                type="button"
                onClick={() => onOpenNode(family.rootNode)}
                aria-label={`1...${family.firstMove}, ${family.nodeCount} positions${family.ownCount > 0 ? `, ${family.ownCount} of your games` : ""}`}
                className="flex min-h-11 w-full items-start gap-2 px-4 py-2 text-left transition-colors hover:bg-paper/60"
              >
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-base font-semibold leading-snug text-ink">
                      1...{family.firstMove}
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
                    {family.label}
                  </span>
                  <span className="mt-1 block">
                    <MasteryBar
                      label={`1...${family.firstMove}`}
                      mastered={0}
                      total={family.nodeCount}
                    />
                    <span className="mt-0.5 block text-sm text-ink-soft">
                      0/{family.nodeCount} mastered
                    </span>
                  </span>
                </span>
                <ChevronRightIcon className="mt-1 h-5 w-5 shrink-0 text-ink-soft" />
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="border-t border-paper-deep">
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
                {allLegacy.length} legacy lines
              </span>
            </span>
          }
        >
          <ul className="divide-y divide-paper-deep border-t border-paper-deep">
            {referenceList}
          </ul>
        </Disclosure>
      </div>
    </>,
  );
}
