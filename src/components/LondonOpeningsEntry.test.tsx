import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { parseLondonContent } from "../lib/londonContent";
import { orderedFamilies } from "../lib/londonTree";
import {
  LondonOpeningsEntry,
  type LondonOpeningsEntryProps,
} from "./LondonOpeningsEntry";

const content = parseLondonContent(
  JSON.parse(
    readFileSync(
      new URL("../../content/london/tree.json", import.meta.url),
      "utf8",
    ),
  ),
  JSON.parse(
    readFileSync(
      new URL("../../content/london/patterns.json", import.meta.url),
      "utf8",
    ),
  ),
)!;

const noop = () => {};

function render(query = "") {
  return renderToStaticMarkup(
    <LondonOpeningsEntry
      query={query}
      onOpenNode={noop}
      initialContent={content}
    />,
  );
}

describe("LondonOpeningsEntry", () => {
  it("renders one London entry with all 10 families in teaching order", () => {
    const out = render();
    expect(out).toContain("London System · one setup");
    expect(out).toContain("153 positions");
    const expectedOrder = orderedFamilies(content.tree).map(
      (family) => family.id,
    );
    const actualOrder = [...out.matchAll(/data-london-family="([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(actualOrder).toEqual(expectedOrder);
    expect(actualOrder[0]).toBe("d5");
    expect(out).toContain("1...d5");
    expect(out).toContain("78 positions");
    expect(out).toContain("6 of your games");
    expect(out).toContain("1...Nf6");
    expect(out).toContain("17 positions");
    expect(out).toContain("1 of your games");
    expect(out).not.toContain("0 of your games");
    expect((out.match(/role="progressbar"/g) ?? []).length).toBe(10);
  });

  it("lists the 22 legacy London lines read-only inside Reference variations", () => {
    const out = render();
    expect(out).toContain("Reference variations");
    expect(out).toContain("22 legacy lines");
    const legacy = content.tree.legacyLines;
    expect(legacy).toHaveLength(22);
    const props: LondonOpeningsEntryProps = { query: "", onOpenNode: noop };
    expect("onLearn" in props).toBe(false);
    for (const line of legacy) {
      expect(out).toContain(`data-line-id="${line.lineId}"`);
      expect(out).toContain(
        line.name.replace(/&/g, "&amp;").replace(/'/g, "&#x27;"),
      );
    }
    expect(out).toContain("1. d4");
    const referencePanel = out.slice(
      out.indexOf('id="london-reference-variations"'),
    );
    expect(referencePanel).not.toContain("<button");
    expect(referencePanel).not.toContain("<a ");
    expect(referencePanel).not.toContain("onclick");
    expect(referencePanel).not.toContain('role="button"');
    expect(referencePanel).not.toContain("tabindex");
    expect(out).not.toContain(">Drill</button>");
  });

  it("filters families, matches first-move labels and finds legacy names", () => {
    const d5 = render("d5");
    expect(d5).toContain("1...d5");
    expect(d5).not.toContain("1...Nf6");

    const london = render("london");
    expect(london).toContain("1...d5");
    expect(london).toContain("1...e5");

    const legacy = render("Pterodactyl");
    expect(legacy).toContain("Reference variations");
    expect(legacy).toContain(
      content.tree.legacyLines
        .find((line) => line.name.includes("Pterodactyl"))!
        .name.replace(/'/g, "&#x27;"),
    );
    expect(legacy).not.toContain("1...d5");

    expect(render("no-such-variation-xyz")).toBe("");
  });

  it("shows a loading line until the lazy content resolves", () => {
    const out = renderToStaticMarkup(
      <LondonOpeningsEntry query="" onOpenNode={vi.fn()} />,
    );
    expect(out).toContain("London System · one setup");
    expect(out).toContain("Loading London…");
  });
});
