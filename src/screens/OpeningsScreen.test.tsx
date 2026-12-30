import type { ComponentProps, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { repertoire } from "../data";
import { mainLines } from "../lib/lessonContent";
import { emptyProgress, todayISO } from "../lib/progress";
import { newCard } from "../lib/srs";
import {
  filterOpeningFamilies,
  openingFamilies,
  pickContinueLine,
  summarizeOpeningGroup,
} from "../components/openingsGroups";
import {
  OpeningsScreen,
  applyOpeningsPendingScroll,
} from "./OpeningsScreen";

const html = (node: ReactNode) => renderToStaticMarkup(node);
const noop = () => {};
type Props = ComponentProps<typeof OpeningsScreen>;

// The shipped app retires the whole line list (every opening has a tree); these tests exercise
// the line-family list itself, so they keep the old lines visible.
repertoire.l = repertoire.openings.filter((o) => o.group === "London System").map((o) => o.id);
const openingLines = repertoire.openings.filter(
  (line) => line.group !== "London System",
);
// Openings with a generated tree replace their old line-based family on the screen, so these tests
// use the real lines under renamed families that never match a generated opening.
const fixtureMainLines = {
  ...mainLines,
  openings: mainLines.openings.map((opening) => ({ ...opening, name: `Fixture ${opening.name}` })),
};
const families = openingFamilies(openingLines, fixtureMainLines);
const whiteFamilies = families.filter((family) => family.color === "white");
const blackFamilies = families.filter((family) => family.color === "black");

function renderScreen(overrides: Partial<Props> = {}) {
  return html(
    <OpeningsScreen
      progress={emptyProgress()}
      mainLines={fixtureMainLines}
      expandedFamilies={{}}
      onToggleFamily={noop}
      onLearn={noop}
      onDrill={noop}
      query=""
      onQueryChange={noop}
      selectedColor="white"
      onSelectedColorChange={noop}
      {...overrides}
    />,
  );
}

function familyButton(markup: string, id: string): string {
  const match = markup.match(
    new RegExp(`<button[^>]*aria-controls="opening-family-${id}"[^>]*>`),
  );
  return match?.[0] ?? "";
}

function familyPanel(markup: string, id: string): string {
  const match = markup.match(
    new RegExp(`<div id="opening-family-${id}"[^>]*>`),
  );
  return match?.[0] ?? "";
}

describe("OpeningsScreen", () => {
  it("derives the first family of the selected colour open and others closed", () => {
    const out = renderScreen();
    const first = whiteFamilies[0];
    const second = whiteFamilies[1];
    expect(familyButton(out, first.id)).toContain('aria-expanded="true"');
    expect(familyPanel(out, first.id)).not.toContain("hidden");
    expect(familyButton(out, second.id)).toContain('aria-expanded="false"');
    expect(familyPanel(out, second.id)).toContain("hidden");

    const blackOut = renderScreen({ selectedColor: "black" });
    const firstBlack = families.find((family) => family.color === "black");
    expect(firstBlack).toBeTruthy();
    expect(familyButton(blackOut, firstBlack!.id)).toContain('aria-expanded="true"');
  });

  it("forces matching families open and non-interactive while searching, restoring default open on clear", () => {
    const query = "defense";
    const filtered = filterOpeningFamilies(families, query);
    expect(filtered.length).toBeGreaterThan(0);
    const out = renderScreen({ query, expandedFamilies: {} });
    for (const family of filtered) {
      const button = familyButton(out, family.id);
      expect(button).toContain('aria-expanded="true"');
      expect(button).toContain('aria-disabled="true"');
      expect(familyPanel(out, family.id)).not.toContain("hidden");
    }
    expect(out).not.toContain('aria-expanded="false"');
    const cleared = renderScreen({ query: "", expandedFamilies: {} });
    expect(familyButton(cleared, whiteFamilies[0].id)).toContain(
      'aria-expanded="true"',
    );
    expect(familyButton(cleared, whiteFamilies[0].id)).not.toContain(
      'aria-disabled="true"',
    );
  });

  it("renders the Main line pill only on each family's pinned row", () => {
    const out = renderScreen();
    const first = whiteFamilies[0];
    const mainId = first.mainLineId;
    const variantId = first.lines[1].id;
    const mainRow = out.slice(
      out.indexOf(`data-line-id="${mainId}"`),
      out.indexOf("</li>", out.indexOf(`data-line-id="${mainId}"`)),
    );
    const variantRow = out.slice(
      out.indexOf(`data-line-id="${variantId}"`),
      out.indexOf("</li>", out.indexOf(`data-line-id="${variantId}"`)),
    );
    expect(mainRow).toContain("Main line");
    expect(mainRow).not.toContain(">Drill</button>");
    expect(variantRow).not.toContain("Main line");
    expect(out.indexOf(`data-line-id="${mainId}"`)).toBeLessThan(
      out.indexOf(`data-line-id="${variantId}"`),
    );
    expect(out.match(/Main line/g)?.length).toBe(whiteFamilies.length);
  });

  it("renders Drill only for rows with a saved card", () => {
    expect(renderScreen()).not.toContain(">Drill</button>");
    const progress = emptyProgress();
    const first = whiteFamilies[0];
    const second = whiteFamilies[1];
    const ids = [first.mainLineId, second.mainLineId];
    for (const id of ids) {
      progress.cards[id] = newCard(id, "2026-12-21");
      progress.introduced[id] = "2026-12-21";
    }
    const out = renderScreen({ progress });
    expect(out.match(/>Drill<\/button>/g)?.length).toBe(2);
  });

  it("hides the sticky while searching and shows the London continue and family fallback", () => {
    const searchOut = renderScreen({ query: "london" });
    expect(searchOut).not.toContain("Openings next step");
    expect(searchOut).toContain("Loading London…");
    const blackSearch = renderScreen({
      selectedColor: "black",
      query: "london",
    });
    expect(blackSearch).toContain("Loading London…");

    const collapsed = Object.fromEntries(
      whiteFamilies.map((family) => [family.id, false]),
    );
    const collapsedOut = renderScreen({ expandedFamilies: collapsed });
    for (const family of whiteFamilies) {
      expect(familyButton(collapsedOut, family.id)).toContain(
        'aria-expanded="false"',
      );
    }
    expect(collapsedOut).toContain("Openings next step");
    expect(collapsedOut).toContain("Continue · London");

    const blackCollapsed = Object.fromEntries(
      blackFamilies.map((family) => [family.id, false]),
    );
    const blackOut = renderScreen({
      selectedColor: "black",
      expandedFamilies: blackCollapsed,
    });
    // The Black tab leads with its first generated opening (Caro-Kann).
    expect(blackOut).toContain("Openings next step");
    expect(blackOut).toContain("Continue · Caro-Kann");
    expect(blackOut).toContain("Loading Caro-Kann…");
    // A family that still has no generated tree keeps its old line-based continue row.
    const remaining = pickContinueLine(blackFamilies[0], emptyProgress(), todayISO());
    expect(remaining).toBeTruthy();
  });

  it("replaces the 22 London rows with one London entry and keeps legacy references out of the old family", () => {
    const out = renderScreen();
    expect(out).not.toContain("Opening-family-london");
    expect(out).not.toContain('data-line-id="a48-london-system"');
    expect(out).toContain("Loading London…");
    expect(out).toContain("Continue · London");
    expect(out.match(/Main line/g)?.length).toBe(whiteFamilies.length);
  });

  it("shows per-family match counts while keeping the full-family summary during search", () => {
    const query = "advance";
    const filtered = filterOpeningFamilies(families, query);
    const target = filtered.find((family) => {
      const full = families.find((item) => item.id === family.id);
      return Boolean(full && family.lines.length < full.lines.length);
    });
    expect(target).toBeTruthy();
    const full = families.find((family) => family.id === target!.id)!;
    const summary = summarizeOpeningGroup(full.lines, emptyProgress());
    const out = renderScreen({ query });
    expect(out).toContain(
      `${summary.total} variants · ${summary.mastered} mastered · ${summary.learning} learning · ${summary.fresh} new`,
    );
    expect(out).toContain(
      `${target!.lines.length} of ${full.lines.length} lines match “${query}”`,
    );
  });

  it("announces a family-name hit distinctly instead of claiming every line matched", () => {
    const first = openingLines[0];
    const mainLines = {
      openings: [
        {
          id: "alpha",
          name: "Alpha Family",
          color: first.color,
          mainLineId: first.id,
          lineIds: [first.id],
        },
      ],
    };
    const out = renderScreen({ query: "alpha", mainLines });
    expect(out).toContain("Family name matches “alpha” · 1 line");
    expect(out).not.toContain("1 of 1 lines match “alpha”");

    const twoLines = {
      openings: [
        {
          ...mainLines.openings[0],
          lineIds: [first.id, openingLines[1].id],
        },
      ],
    };
    const twoOut = renderScreen({ query: "alpha", mainLines: twoLines });
    expect(twoOut).toContain("Family name matches “alpha” · 2 lines");
    expect(twoOut).not.toContain("2 of 2 lines match “alpha”");
  });
});

describe("applyOpeningsPendingScroll", () => {
  function fakeRow(hidden: boolean, lineId = "row-1") {
    const scrollIntoView = vi.fn();
    return {
      scrollIntoView,
      row: {
        dataset: { lineId },
        closest: (selector: string) => (selector === "[hidden]" && hidden ? {} : null),
        scrollIntoView,
      },
    };
  }

  function fakeDoc(rows: unknown[]) {
    return {
      querySelectorAll: vi.fn().mockReturnValue(rows),
    } as unknown as Pick<Document, "querySelectorAll">;
  }

  it("scrolls to a visible row instead of restoring the raw scroll offset", () => {
    const { row, scrollIntoView } = fakeRow(false);
    const scrollTo = vi.fn();
    applyOpeningsPendingScroll(
      { tab: "openings", sourceLineId: "row-1", scrollY: 120 },
      fakeDoc([row]),
      { scrollTo } as unknown as Pick<Window, "scrollTo">,
    );
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center" });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("falls back to scrollY when the matching row is inside a hidden panel", () => {
    const { row, scrollIntoView } = fakeRow(true);
    const scrollTo = vi.fn();
    applyOpeningsPendingScroll(
      { tab: "openings", sourceLineId: "row-1", scrollY: 120 },
      fakeDoc([row]),
      { scrollTo } as unknown as Pick<Window, "scrollTo">,
    );
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(scrollTo).toHaveBeenCalledWith({ top: 120, left: 0, behavior: "auto" });
  });

  it("shows the chess-piece tier, level and XP above the list", () => {
    const progress = emptyProgress();
    progress.rewards = {
      ...progress.rewards!,
      xp: 11_627,
      xpBySource: { ...progress.rewards!.xpBySource, position: 11_627 },
    };
    const out = renderScreen({ progress });
    expect(out).toContain("Bishop · Level 10");
    expect(out).toContain("11627 XP");
    expect(out).toContain("Training progress, not a chess rating.");
  });

  it("falls back to scrollY when the row is absent or no line id was saved", () => {
    const scrollTo = vi.fn();
    applyOpeningsPendingScroll(
      { tab: "openings", sourceLineId: "missing", scrollY: 64 },
      fakeDoc([]),
      { scrollTo } as unknown as Pick<Window, "scrollTo">,
    );
    expect(scrollTo).toHaveBeenCalledWith({ top: 64, left: 0, behavior: "auto" });
    scrollTo.mockClear();
    applyOpeningsPendingScroll(
      { tab: "openings", scrollY: 32 },
      fakeDoc([]),
      { scrollTo } as unknown as Pick<Window, "scrollTo">,
    );
    expect(scrollTo).toHaveBeenCalledWith({ top: 32, left: 0, behavior: "auto" });
  });
});
