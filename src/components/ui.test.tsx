import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MasteryBar } from "./MasteryBar";
import {
  Alert,
  BackButton,
  Button,
  Disclosure,
  Eyebrow,
  IconButton,
  Pill,
  PlayerHeader,
  ProgressBar,
  ScreenHeader,
  SegmentedControl,
  StatusLine,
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

describe("MasteryBar", () => {
  it("returns empty string for total=0", () => {
    expect(html(<MasteryBar label="Group" mastered={0} total={0} />)).toBe("");
  });

  it("wraps ProgressBar with mastery label and success tone", () => {
    const out = html(<MasteryBar label="Group" mastered={3} total={4} />);
    expect(out).toContain('aria-label="Group mastery"');
    expect(out).toContain('aria-valuemax="4"');
    expect(out).toContain('aria-valuenow="3"');
    expect(out).toContain("h-1.5");
    expect(out).toContain("bg-pine");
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
      />,
    );
    expect(centered).toContain("text-center");
    const normal = html(
      <PlayerHeader
        layout="compact"
        back={{ label: "Openings", onClick: () => {} }}
        title="London"
      />,
    );
    expect(normal).not.toContain("text-center");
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

    const warning = html(<StatusLine tone="warning">Illegal</StatusLine>);
    expect(warning).toContain('data-status-line="warning"');
    expect(warning).toContain("font-semibold");
    expect(warning).toContain("text-brick-text");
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
