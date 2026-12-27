import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Card } from "./Card";
import {
  Alert,
  BackButton,
  Button,
  CoachBubble,
  Disclosure,
  Eyebrow,
  IconButton,
  Pill,
  PlayerHeader,
  PracticeActionBar,
  PracticeShell,
  ProgressBar,
  ScreenHeader,
  SegmentedControl,
  StatusLine,
  Toggle,
} from "./ui";

const html = (node: ReactNode) => renderToStaticMarkup(node);

describe("Disclosure", () => {
  it("owns aria-expanded/aria-controls and always mounts the hidden panel", () => {
    const closed = html(
      <Disclosure id="panel-x" open={false} onToggle={() => {}} trigger="London">
        <p>Variants</p>
      </Disclosure>,
    );
    expect(closed).toContain('type="button"');
    expect(closed).toContain('aria-expanded="false"');
    expect(closed).toContain('aria-controls="panel-x"');
    expect(closed).toContain('id="panel-x"');
    expect(closed).toContain("hidden");
    expect(closed).toContain("Variants");
    expect(closed).toContain("-rotate-90");
    expect(closed).toContain("min-h-11");
    const open = html(
      <Disclosure id="panel-y" open onToggle={() => {}} trigger="London">
        <p>Variants</p>
      </Disclosure>,
    );
    expect(open).toContain('aria-expanded="true"');
    expect(open).toContain("rotate-180");
    expect(open).not.toContain('aria-expanded="false"');
    expect(open).not.toMatch(/id="panel-y"[^>]*hidden/);
  });

  it("defaults a generated panel id and supports the button variant", () => {
    const out = html(
      <Disclosure open={false} onToggle={() => {}} trigger="Toggle" variant="button">
        Body
      </Disclosure>,
    );
    expect(out).toMatch(/aria-controls="[^"]+"/);
    expect(out).toContain("rounded-panel");
    expect(out).toContain("border-paper-deep");
  });

  it("suppresses hover and adds an accessible hint when disabled", () => {
    const enabled = html(
      <Disclosure id="p1" open onToggle={() => {}} trigger="London">
        Body
      </Disclosure>,
    );
    expect(enabled).toContain("hover:bg-paper/60");
    expect(enabled).not.toContain("aria-describedby");
    expect(enabled).not.toContain("Expanded while searching");

    const disabled = html(
      <Disclosure
        id="p2"
        open
        disabled
        disabledHint="Expanded while searching"
        onToggle={() => {}}
        trigger="London"
      >
        Body
      </Disclosure>,
    );
    expect(disabled).toContain('aria-disabled="true"');
    expect(disabled).toContain('aria-describedby="p2-hint"');
    expect(disabled).toContain("Expanded while searching");
    expect(disabled).not.toContain("hover:bg-paper/60");

    const noHint = html(
      <Disclosure id="p3" open disabled onToggle={() => {}} trigger="London">
        Body
      </Disclosure>,
    );
    expect(noHint).toContain('aria-disabled="true"');
    expect(noHint).not.toContain("aria-describedby");
    expect(noHint).not.toContain("Expanded while searching");
  });
});

describe("Pill", () => {
  it("renders 14px text with each tone and optional uppercase", () => {
    for (const tone of ["neutral", "success", "accent", "danger"] as const) {
      const out = html(<Pill tone={tone}>Tag</Pill>);
      expect(out).toContain("rounded-full");
      expect(out).toContain("text-sm");
      expect(out).not.toContain("text-xs");
      expect(out).toContain("Tag");
    }
    expect(html(<Pill tone="neutral">N</Pill>)).toContain("bg-sand");
    const long = html(<Pill tone="danger">A very long badge label that must wrap</Pill>);
    expect(long).toContain("max-w-full");
    expect(long).toContain("min-w-0");
    expect(long).toContain("text-center");
    expect(long).toContain("break-words");
    expect(long).toContain("[overflow-wrap:anywhere]");
    expect(html(<Pill tone="success">S</Pill>)).toContain("bg-sage");
    expect(html(<Pill tone="accent">A</Pill>)).toContain("bg-amber");
    expect(html(<Pill tone="danger">D</Pill>)).toContain("bg-brick-soft");
    const upper = html(<Pill tone="accent" uppercase>Main line</Pill>);
    expect(upper).toContain("uppercase");
    expect(upper).toContain("tracking-[0.12em]");
    expect(upper).toContain("Main line");
  });
});

describe("Button", () => {
  it("defaults to type=button and secondary/md classes", () => {
    const out = html(<Button>Save</Button>);
    expect(out).toContain('type="button"');
    expect(out).toContain("min-h-12");
    expect(out).toContain("rounded-panel");
    expect(out).toContain("text-row");
    expect(out).toContain("bg-paper");
    expect(out).toContain("Save");
  });

  it("applies primary and small size classes", () => {
    const out = html(
      <Button variant="primary" size="sm">
        Go
      </Button>,
    );
    expect(out).toContain("bg-pine");
    expect(out).toContain("min-h-11");
    expect(out).toContain("rounded-control");
    expect(out).toContain("text-body");
  });

  it("passes disabled, block and custom type through", () => {
    const out = html(
      <Button disabled block type="submit">
        Send
      </Button>,
    );
    expect(out).toContain("disabled");
    expect(out).toContain("w-full");
    expect(out).toContain('type="submit"');
  });

  it("renders icons and layout className", () => {
    const out = html(
      <Button icon={<span>L</span>} iconRight={<span>R</span>} className="mt-3">
        Mid
      </Button>,
    );
    expect(out).toContain(">L<");
    expect(out).toContain("Mid");
    expect(out).toContain(">R<");
    expect(out).toContain("mt-3");
  });

  it("supports danger and danger-outline variants", () => {
    expect(html(<Button variant="danger">Del</Button>)).toContain("bg-brick");
    expect(html(<Button variant="danger-outline">Del</Button>)).toContain(
      "text-brick-text",
    );
  });

  it("stacks icon above label when stacked", () => {
    const out = html(
      <Button size="sm" stacked>
        Forward
      </Button>,
    );
    expect(out).toContain("flex-col");
    expect(out).toContain("gap-0.5");
    expect(out).not.toContain("gap-2");
    expect(html(<Button>Row</Button>)).toContain("gap-2");
  });
});

describe("IconButton", () => {
  it("renders a labelled icon button with type=button", () => {
    const out = html(
      <IconButton aria-label="Clear search" variant="secondary">
        <span>X</span>
      </IconButton>,
    );
    expect(out).toContain('type="button"');
    expect(out).toContain('aria-label="Clear search"');
    expect(out).toContain("h-11 w-11");
    expect(out).toContain("bg-card");
  });
});

describe("BackButton", () => {
  it("renders a button with hidden icon and label text", () => {
    const out = html(<BackButton label="Back to Today" onClick={() => {}} />);
    expect(out).toContain("<button");
    expect(out).toContain('type="button"');
    expect(out).toContain('aria-hidden="true"');
    expect(out).toContain("Back to Today");
    expect(out).toContain("-ml-2");
    expect(out).toContain("min-h-11");
  });
});

describe("ProgressBar", () => {
  it("renders progressbar aria attributes and percent width", () => {
    const out = html(<ProgressBar value={2} max={5} label="x" />);
    expect(out).toContain('role="progressbar"');
    expect(out).toContain('aria-label="x"');
    expect(out).toContain('aria-valuemin="0"');
    expect(out).toContain('aria-valuemax="5"');
    expect(out).toContain('aria-valuenow="2"');
    expect(out).toContain("width:40%");
    expect(out).toContain("h-2");
    expect(out).toContain("bg-amber");
  });

  it("renders nothing when max <= 0", () => {
    expect(html(<ProgressBar value={0} max={0} label="x" />)).toBe("");
    expect(html(<ProgressBar value={2} max={-1} label="x" />)).toBe("");
  });

  it("clamps value above max and below zero", () => {
    const over = html(<ProgressBar value={9} max={5} label="x" />);
    expect(over).toContain('aria-valuenow="5"');
    expect(over).toContain("width:100%");
    const under = html(<ProgressBar value={-3} max={5} label="x" />);
    expect(under).toContain('aria-valuenow="0"');
    expect(under).toContain("width:0%");
  });

  it("supports success tone and sm size", () => {
    const out = html(
      <ProgressBar value={1} max={2} label="y" tone="success" size="sm" />,
    );
    expect(out).toContain("bg-pine");
    expect(out).toContain("h-1.5");
  });
});

describe("Eyebrow", () => {
  it("renders a <p> by default, never a heading", () => {
    const out = html(<Eyebrow>Opening Trainer</Eyebrow>);
    expect(out.startsWith("<p")).toBe(true);
    expect(out).toContain("text-body font-bold uppercase");
    expect(out).toContain("text-ink-soft");
    expect(out).not.toContain("<h1");
    expect(out).not.toContain("<h2");
    expect(out).not.toContain("<h3");
  });

  it("supports accent tone, span tag, id and layout className", () => {
    const out = html(
      <Eyebrow as="span" tone="accent" id="x-heading" className="mb-3">
        Label
      </Eyebrow>,
    );
    expect(out.startsWith("<span")).toBe(true);
    expect(out).toContain('id="x-heading"');
    expect(out).toContain("text-amber-text");
    expect(out).toContain("tracking-[0.14em]");
    expect(out).toContain("mb-3");
  });
});

describe("ScreenHeader", () => {
  it("renders one h1 with title, token size and eyebrow", () => {
    const out = html(
      <ScreenHeader eyebrow="Repertoire" title="Openings" subtitle="Tap a line" />,
    );
    expect(out.match(/<h1/g)?.length).toBe(1);
    expect(out).toContain(">Openings</h1>");
    expect(out).toContain("text-title");
    expect(out).toContain("Repertoire");
    expect(out).toContain("Tap a line");
    expect(out).toContain("mt-0.5");
  });

  it("renders a back button with the given label and top-right slot", () => {
    const out = html(
      <ScreenHeader
        title="Choose a focus"
        back={{ label: "Back", onClick: () => {} }}
        topRight={<button type="button">Change focus</button>}
      />,
    );
    expect(out).toContain(">Back<");
    expect(out).toContain("Change focus");
    expect(out).toContain("mt-1");
    expect(out.match(/<h1/g)?.length).toBe(1);
  });
});

describe("PlayerHeader", () => {
  it("compact layout renders h1 with text-section and meta", () => {
    const out = html(
      <PlayerHeader
        layout="compact"
        back={{ label: "Openings", onClick: () => {} }}
        title="London System"
        meta="Learn · Step 1 of 4"
      />,
    );
    expect(out).toContain("<h1");
    expect(out).toContain("text-section");
    expect(out).toContain("London System");
    expect(out).toContain("Learn · Step 1 of 4");
    expect(out).toContain("h-12");
    expect(out).toContain(">Openings<");
  });

  it("stacked hideTitle renders sr-only h1 and keeps eyebrow", () => {
    const out = html(
      <PlayerHeader
        layout="stacked"
        hideTitle
        eyebrow="Puzzle"
        title="Find the best move"
        right={<span>3 / 10</span>}
      />,
    );
    expect(out).toContain("sr-only");
    expect(out).toContain(">Find the best move</h1>");
    expect(out).toContain("text-section");
    expect(out).toContain("Puzzle");
    expect(out).toContain("3 / 10");
  });

  it("centers the compact title only when centerTitle is set", () => {
    const centered = html(
      <PlayerHeader
        layout="compact"
        centerTitle
        back={{ label: "Openings", onClick: () => {} }}
        title="London"
        right={<span data-slot="right">1/5</span>}
      />,
    );
    expect(centered).toContain("text-center");
    expect(centered).toMatch(
      /<h1 class="truncate font-display text-section font-semibold leading-tight text-ink pointer-events-none">London<\/h1>/,
    );
    expect(centered).toContain(
      "grid-cols-[max-content_minmax(0,1fr)_max-content]",
    );
    expect(centered).toContain("min-h-12");
    expect(centered).toMatch(
      /<header class="grid min-h-12[^"]*items-center gap-2">/,
    );
    expect(centered.match(/<h1/g)).toHaveLength(1);
    expect(centered).toContain(">Openings<");
    expect(centered).toContain('data-slot="right"');
    // max-content side tracks keep Back intact while the 1fr middle track
    // gives the centred title the remaining width (0 px offset; ±1 px rounding).
    const longTitle = html(
      <PlayerHeader
        layout="compact"
        centerTitle
        back={{ label: "Openings", onClick: () => {} }}
        title="Queen's Pawn Game: London System, with Be2"
        caption="One setup, one move per position."
        right={<span>1/5</span>}
      />,
    );
    expect(longTitle).toContain("min-h-12");
    expect(longTitle.match(/<h1/g)).toHaveLength(1);
    expect(longTitle).toContain("truncate font-display text-section");
    // pointer-events-none is scoped to the h1; the body cell and its meta
    // stay interactive. Back keeps its own max-content column and 44px target.
    const bodyCellStart = longTitle.indexOf(
      'class="min-w-0 max-w-full text-center"',
    );
    const titleTagStart = longTitle.indexOf('<h1 class="truncate');
    expect(bodyCellStart).toBeGreaterThan(-1);
    expect(titleTagStart).toBeGreaterThan(bodyCellStart);
    const titleOpenTag = longTitle.slice(
      titleTagStart,
      longTitle.indexOf(">", titleTagStart) + 1,
    );
    expect(titleOpenTag).toContain("pointer-events-none");
    expect(longTitle.slice(bodyCellStart, titleTagStart)).not.toContain(
      "pointer-events-none",
    );
    expect(longTitle).toContain(
      "grid-cols-[max-content_minmax(0,1fr)_max-content]",
    );
    expect(longTitle.slice(0, bodyCellStart)).toContain("min-h-11");
    const normal = html(
      <PlayerHeader
        layout="compact"
        back={{ label: "Openings", onClick: () => {} }}
        title="London"
      />,
    );
    expect(normal).not.toContain("text-center");
    expect(normal).not.toContain("grid-cols-");
    expect(normal).not.toContain("pointer-events-none");
  });

  it("keeps the centred title in its own shrinkable track so it cannot cover Back", () => {
    const out = html(
      <PlayerHeader
        layout="compact"
        centerTitle
        back={{ label: "End session", onClick: () => {} }}
        title="Italian Game: Classical Variation, Giuoco Pianissimo"
      />,
    );
    expect(out).toContain(
      "grid-cols-[max-content_minmax(0,1fr)_max-content]",
    );
    const bodyStart = out.indexOf('class="min-w-0 max-w-full text-center"');
    const titleStart = out.indexOf('<h1 class="truncate');
    const backCell = out.indexOf('class="flex min-w-0 items-center"');
    expect(backCell).toBeGreaterThan(-1);
    expect(bodyStart).toBeGreaterThan(backCell);
    expect(titleStart).toBeGreaterThan(bodyStart);
    expect(out.slice(titleStart, out.indexOf(">", titleStart))).toContain(
      "pointer-events-none",
    );
    expect(out.slice(backCell, bodyStart)).toContain("min-h-11");
    expect(out.slice(titleStart)).toContain("truncate font-display text-section");
    expect(out.match(/<h1/g)).toHaveLength(1);
  });

  it("stacked renders belowBack between the back row and eyebrow", () => {
    const out = html(
      <PlayerHeader
        layout="stacked"
        back={{ label: "End session", onClick: () => {} }}
        belowBack={<div data-testid="bar">bar</div>}
        eyebrow="Drill"
        title="Caro-Kann"
        meta="Your move 1 of 5"
      />,
    );
    const backIdx = out.indexOf("End session");
    const barIdx = out.indexOf('data-testid="bar"');
    const eyebrowIdx = out.indexOf("Drill");
    expect(backIdx).toBeGreaterThan(-1);
    expect(barIdx).toBeGreaterThan(backIdx);
    expect(eyebrowIdx).toBeGreaterThan(barIdx);
    expect(out).toContain("mt-3");
    expect(out).toContain("mt-2");
    expect(out).toContain("Your move 1 of 5");
    expect(out.match(/<h1/g)?.length).toBe(1);
  });
});

describe("StatusLine", () => {
  it("renders tone-driven non-live text with token classes only", () => {
    const muted = html(<StatusLine>Your move.</StatusLine>);
    expect(muted).toContain('data-status-line="muted"');
    expect(muted).toContain("text-body");
    expect(muted).toContain("leading-snug");
    expect(muted).toContain("text-ink-soft");
    expect(muted).not.toContain('role="status"');
    expect(muted).not.toContain("aria-live");
    expect(muted).toContain("min-w-0");
    expect(muted).toContain("break-words");
    expect(muted).toContain("[overflow-wrap:anywhere]");

    const warning = html(<StatusLine tone="warning">Illegal</StatusLine>);
    expect(warning).toContain('data-status-line="warning"');
    expect(warning).toContain("font-semibold");
    expect(warning).toContain("text-brick-text");

    const success = html(<StatusLine tone="success">Passed</StatusLine>);
    expect(success).toContain('data-status-line="success"');
    expect(success).toContain("font-semibold");
    expect(success).toContain("text-pine-text");
  });
});

describe("Card", () => {
  it("owns the card shell and padding tokens", () => {
    const plain = html(<Card>Body</Card>);
    expect(plain).toContain("<section");
    expect(plain).toContain("overflow-hidden");
    expect(plain).toContain("rounded-3xl");
    expect(plain).toContain("border-paper-deep");
    expect(plain).toContain("bg-card");
    expect(plain).toContain("shadow-sm");
    expect(html(<Card padding="sm">Small</Card>)).toContain("p-4");
    expect(html(<Card padding="md" className="mt-2">Medium</Card>)).toContain(
      "p-6 mt-2",
    );
  });
});

describe("CoachBubble", () => {
  it("renders a fixed 80px non-live coach row with avatar, heading and side mark", () => {
    const out = html(
      <CoachBubble heading="White to move" side="white">
        Play d4.
      </CoachBubble>,
    );
    expect(out).toContain('data-coach-bubble="muted"');
    expect(out).toContain("h-20");
    expect(out).toContain("shrink-0");
    expect(out).toContain('aria-hidden="true"');
    expect(out).toContain("bg-paper-deep");
    expect(out).toContain("text-pine-text");
    expect(out).toContain("data-coach-heading");
    expect(out).toContain("border-ink bg-ink");
    expect(out).toContain("White to move");
    expect(out).toContain('role="region"');
    expect(out).toContain('aria-label="Coach"');
    expect(out).toContain("tabindex=\"0\"");
    expect(out).toContain("overflow-y-auto");
    expect(out).toContain("overflow-x-hidden");
    expect(out).toContain("[overflow-wrap:anywhere]");
    expect(out).toContain("min-w-0 max-w-full shrink-0");
    expect(out).toContain("max-w-full flex-1 flex-col overflow-x-clip");
    expect(out).toContain('data-status-line="muted"');
    expect(out).toContain("Play d4.");
    expect(out).not.toContain('role="status"');
    expect(out).not.toContain("aria-live");
    expect(out).not.toContain("<h2");
  });

  it("supports warning/success tones, black side mark and a note", () => {
    const warning = html(
      <CoachBubble
        heading="Missed on move 2"
        tone="warning"
        note={{ text: "Try again", tone: "muted" }}
      >
        You missed.
      </CoachBubble>,
    );
    expect(warning).toContain('data-coach-bubble="warning"');
    expect(warning).toContain("border-brick/30");
    expect(warning).toContain('data-status-line="warning"');
    expect(warning).toContain("text-ink-soft");
    expect(warning).toContain("Try again");
    expect(warning).not.toContain("h-3.5 w-3.5");

    const success = html(
      <CoachBubble
        heading="Passed — clean line!"
        tone="success"
        note={{ text: "+10 XP", tone: "success" }}
      >
        Next review further out.
      </CoachBubble>,
    );
    expect(success).toContain('data-coach-bubble="success"');
    expect(success).toContain("border-sage-deep");
    expect(success).toContain("bg-sage/70");
    expect(success).toContain('data-status-line="success"');
    expect(success).toContain("font-semibold text-pine-text");
    expect(success).toContain("+10 XP");

    const black = html(
      <CoachBubble heading="Black to move" side="black">
        Line
      </CoachBubble>,
    );
    expect(black).toContain("border-ink-soft bg-card");
    expect(black).not.toContain("ml-auto shrink-0");
  });

  it("renders an optional heading-row badge without changing the fixed row", () => {
    const out = html(
      <CoachBubble
        heading="Black played d5"
        side="white"
        badge={<Pill tone="accent" uppercase>Engine says</Pill>}
      >
        Prompt.
      </CoachBubble>,
    );
    expect(out).toContain("ml-auto min-w-0 max-w-[45%] shrink");
    expect(out).not.toContain("ml-auto shrink-0");
    expect(out).toContain("Engine says");
    expect(out).toContain('data-coach-heading');
    expect(out).toContain("h-20");
    expect(out).not.toContain("h-24");
    expect(out).not.toContain("h-28");
    expect(out).not.toContain("mt-1 shrink-0");
  });

  it("supports tall (112px) and an action inside the scroll region", () => {
    const out = html(
      <CoachBubble
        heading="12. Qd4"
        side="white"
        tone="warning"
        badge={<Pill tone="danger">Blunder</Pill>}
        note={{ text: "Eval -5.0" }}
        tall
        action={<button type="button">Retry this move</button>}
      >
        You played Qd4.
      </CoachBubble>,
    );
    expect(out.match(/h-28/g)).toHaveLength(2);
    expect(out).not.toContain("h-20");
    expect(out).toContain('data-coach-bubble="warning"');
    expect(out).toContain("Blunder");
    expect(out).toContain("Retry this move");
    const regionStart = out.indexOf('role="region"');
    const regionEnd = out.indexOf("</div>", regionStart);
    const actionIndex = out.indexOf("Retry this move");
    expect(regionStart).toBeGreaterThan(-1);
    expect(actionIndex).toBeGreaterThan(regionStart);
    expect(actionIndex).toBeLessThan(regionEnd);
    expect(out).toContain("mt-1 shrink-0");
    expect(out).not.toContain('role="status"');
    expect(out).not.toContain("aria-live");
  });

  it("hardens the heading row and body against horizontal overflow", () => {
    const out = html(
      <CoachBubble
        heading="Black played d5"
        side="white"
        badge={<Pill tone="danger">Exception</Pill>}
      >
        A long unbroken token like (Be2/Qb3/Qc2/Bb5/Rc1/Bh2) wraps.
      </CoachBubble>,
    );
    expect(out).toContain("h-20 min-w-0 max-w-full shrink-0");
    expect(out).toContain(
      "h-20 min-h-0 min-w-0 max-w-full flex-1 flex-col overflow-x-clip rounded-panel",
    );
    const heading = out.slice(
      out.indexOf("data-coach-heading"),
      out.indexOf("</p>", out.indexOf("data-coach-heading")),
    );
    expect(heading).toContain("flex min-w-0");
    expect(heading).toContain("ml-auto min-w-0 max-w-[45%] shrink");
    const body = out.slice(out.indexOf('role="region"'));
    expect(body).toContain("min-h-0 flex-1");
    expect(body).toContain("overflow-y-auto");
    expect(body).toContain("overflow-x-hidden");
    expect(body).toContain("break-words");
    expect(body).toContain("[overflow-wrap:anywhere]");
  });
});

describe("PracticeActionBar", () => {
  it("renders a labelled fixed-height 3-column group by default", () => {
    const out = html(
      <PracticeActionBar>
        <Button>A</Button>
      </PracticeActionBar>,
    );
    expect(out).toContain('role="group"');
    expect(out).toContain('aria-label="Practice actions"');
    expect(out).toContain("data-practice-actions");
    expect(out).toContain("h-12");
    expect(out).toContain("grid-cols-3");
    expect(out).toContain("gap-2");
  });

  it("supports two columns and layout className", () => {
    const out = html(
      <PracticeActionBar columns={2} className="mt-1">
        <Button>A</Button>
      </PracticeActionBar>,
    );
    expect(out).toContain("grid-cols-2");
    expect(out).not.toContain("grid-cols-3");
    expect(out).toContain("mt-1");
  });
});

describe("PracticeShell", () => {
  it("renders the five fixed regions in order with one progress bar", () => {
    const out = html(
      <PracticeShell
        back={{ label: "Openings", onClick: () => {} }}
        title="London System"
        coach={{ heading: "White to move", side: "white", children: "Go" }}
        meter={{ value: 1, max: 3, label: "Drill progress" }}
        actions={<Button>Next</Button>}
      >
        <div data-testid="board" />
      </PracticeShell>,
    );
    const indexes = [
      "<header",
      "data-coach-bubble",
      'data-testid="board"',
      "data-practice-meter",
      "data-practice-actions",
    ].map((token) => out.indexOf(token));
    expect(indexes.every((index) => index >= 0)).toBe(true);
    expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
    expect(out.match(/role="progressbar"/g)).toHaveLength(1);
    expect(out).toContain('aria-label="Drill progress"');
    expect(out).toContain("puzzle-board-area");
    expect(out).not.toContain("-mx-4");
    expect(out).toContain("min-h-12");
    expect(out).toContain("h-11");
    expect(out).toContain("h-12");
    expect(out).toContain("grid-cols-3");
    expect(out).toContain(">London System</h1>");
  });

  it("clamps max below 1 so the progress bar still renders with count and trailing", () => {
    const out = html(
      <PracticeShell
        back={{ label: "Back", onClick: () => {} }}
        title="Line"
        coach={{ heading: "White to move" }}
        meter={{
          value: 0,
          max: 0,
          label: "Learn progress",
          count: "Step 0 of 0",
          trailing: <button type="button">Explain</button>,
        }}
        actions={<Button>Back</Button>}
        actionColumns={2}
      >
        <span />
      </PracticeShell>,
    );
    expect(out.match(/role="progressbar"/g)).toHaveLength(1);
    expect(out).toContain('aria-valuemax="1"');
    expect(out).toContain("data-practice-count");
    expect(out).toContain("Step 0 of 0");
    expect(out).toContain("Explain");
    expect(out).toContain("grid-cols-2");
    expect(out).not.toContain('data-practice-meter role="group"');
  });

  it("renders a custom meter node in the same 44px grouped row", () => {
    const out = html(
      <PracticeShell
        back={{ label: "Back", onClick: () => {} }}
        title="Game review"
        coach={{ heading: "Game summary", tall: true }}
        meter={{
          node: <div data-testid="custom-meter">custom</div>,
          label: "Evaluation meter",
        }}
        actions={<Button>Back</Button>}
      >
        <span />
      </PracticeShell>,
    );
    expect(out).toContain(
      'data-practice-meter="true" role="group" aria-label="Evaluation meter"',
    );
    expect(out).toContain("h-11");
    expect(out).toContain('data-testid="custom-meter"');
    expect(out).not.toContain('role="progressbar"');
    expect(out).not.toContain("data-practice-count");
    expect(out.match(/data-practice-meter/g)).toHaveLength(1);
  });
});

describe("Toggle", () => {
  it("renders a switch with label, track and knob for both states", () => {
    const off = html(
      <Toggle checked={false} onChange={() => {}} label="Explain" description="Why each move" />,
    );
    expect(off).toContain('type="button"');
    expect(off).toContain('role="switch"');
    expect(off).toContain('aria-checked="false"');
    expect(off).toContain("min-h-12");
    expect(off).toContain("w-full");
    expect(off).toContain("justify-between");
    expect(off).toContain("min-w-0 flex-1");
    expect(off).not.toContain("shrink-0 items-center gap-2");
    expect(off).toContain("rounded-control");
    expect(off).toContain("text-body");
    expect(off).toContain("hover:bg-paper");
    expect(off).toContain("Explain");
    expect(off).toContain("Why each move");
    expect(off).toContain("bg-ink-soft/60");
    expect(off).toContain("translate-x-0");
    // Flex-centred thumb that only slides sideways: no absolute positioning to drift.
    expect(off).toContain("flex h-6 w-11 shrink-0 items-center");
    expect(off).toContain("block h-5 w-5");
    expect(off).not.toContain("absolute");
    expect(off).not.toContain("bg-pine-light");
    expect(off).toContain('aria-hidden="true"');

    const on = html(<Toggle checked onChange={() => {}} label="Explain" />);
    expect(on).toContain('aria-checked="true"');
    expect(on).toContain("bg-pine-light");
    expect(on).toContain("translate-x-5");
    expect(on).toContain("bg-ink");
    expect(on).not.toContain("bg-ink-soft/60");
    expect(on).not.toContain("transition-transform bg-ink");
    expect(on).not.toMatch(/#[0-9a-f]{3}/i);
  });

  it("inline variant sits in a small row: label next to the switch, never stretched", () => {
    const inline = html(<Toggle inline checked onChange={() => {}} label="Explain" />);
    expect(inline).toContain('data-toggle="inline"');
    expect(inline).toContain("shrink-0 items-center gap-2");
    expect(inline).toContain("h-11");
    expect(inline).not.toContain("w-full");
    expect(inline).not.toContain("justify-between");
    expect(inline).not.toContain("min-h-12");
    expect(inline).toContain('role="switch"');
    expect(inline).toContain('aria-checked="true"');
    expect(inline).toContain("Explain");
    // The default is still the full-width row used on the Settings screen.
    const row = html(<Toggle checked onChange={() => {}} label="Explain" />);
    expect(row).toContain('data-toggle="row"');
    expect(row).toContain("w-full");
  });
});

describe("Alert", () => {
  it("uses status for info/success and alert for danger/warning", () => {
    expect(html(<Alert tone="success">Saved</Alert>)).toContain('role="status"');
    expect(html(<Alert tone="info" title="Running">50%</Alert>)).toContain(
      'role="status"',
    );
    expect(html(<Alert tone="danger">Failed</Alert>)).toContain('role="alert"');
    expect(html(<Alert tone="warning">Careful</Alert>)).toContain(
      'role="alert"',
    );
  });

  it("renders actions inside the alert", () => {
    const out = html(
      <Alert tone="success" action={<Button size="sm">Open</Button>}>
        Imported
      </Alert>,
    );
    expect(out).toContain("Imported");
    expect(out).toContain(">Open</button>");
  });
});

describe("SegmentedControl", () => {
  it("renders a labelled radiogroup with roving tabIndex and selected styling", () => {
    const out = html(
      <SegmentedControl
        label="Opening colour"
        value="black"
        onChange={() => {}}
        options={[
          { id: "white", label: "White · 22" },
          { id: "black", label: "Black · 110" },
          { id: "disabled", label: "Disabled", disabled: true },
        ]}
      />,
    );
    expect(out).toContain('role="radiogroup"');
    expect(out).toContain('aria-label="Opening colour"');
    expect(out).toContain('role="radio"');
    expect(out).toContain('aria-checked="false"');
    expect(out).toContain('aria-checked="true"');
    expect(out).toContain('tabindex="-1"');
    expect(out).toContain('tabindex="0"');
    expect(out).toContain("bg-sage");
    expect(out).toContain("text-pine");
    expect(out).toContain("rounded-xl");
    expect(out).toContain("min-h-11");
    expect(out).toContain("White · 22");
    expect(out).toContain("Black · 110");
    expect(out).toContain("disabled");
  });
});
