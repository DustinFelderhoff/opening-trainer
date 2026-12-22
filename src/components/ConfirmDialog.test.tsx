import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConfirmDialog } from "./ConfirmDialog";

const html = (node: ReactNode) => renderToStaticMarkup(node);
const noop = () => {};

describe("ConfirmDialog", () => {
  it("renders nothing when closed", () => {
    expect(
      html(
        <ConfirmDialog
          open={false}
          title="Reset all progress?"
          body="Gone."
          confirmLabel="Reset progress"
          onConfirm={noop}
          onCancel={noop}
        />,
      ),
    ).toBe("");
  });

  it("renders the dialog contract with token type sizes", () => {
    const out = html(
      <ConfirmDialog
        open
        title="Replace progress on this device?"
        body="The selected file replaces current progress."
        confirmLabel="Import progress"
        onConfirm={noop}
        onCancel={noop}
      />,
    );
    expect(out).toContain('role="dialog"');
    expect(out).toContain('aria-modal="true"');
    expect(out).toContain('aria-labelledby="confirm-dialog-title"');
    expect(out).toContain('aria-describedby="confirm-dialog-body"');
    expect(out).toContain('id="confirm-dialog-title"');
    expect(out).toContain('id="confirm-dialog-body"');
    expect(out).toContain("Replace progress on this device?");
    expect(out).toContain("The selected file replaces current progress.");
    expect(out).toContain("font-display text-section font-semibold");
    expect(out).not.toContain("text-2xl");
    expect(out).toContain("mt-2 text-body leading-relaxed");
    expect(out).not.toContain("text-[15px]");
  });

  it("renders cancel and primary confirm buttons with their labels", () => {
    const out = html(
      <ConfirmDialog
        open
        title="Replace progress on this device?"
        body="Body"
        confirmLabel="Import progress"
        onConfirm={noop}
        onCancel={noop}
      />,
    );
    const cancelIdx = out.indexOf(">Cancel</button>");
    const confirmIdx = out.indexOf(">Import progress</button>");
    expect(cancelIdx).toBeGreaterThan(-1);
    expect(confirmIdx).toBeGreaterThan(cancelIdx);
    expect(out.match(/type="button"/g)?.length).toBe(2);
    // Default tone uses the primary Button variant on the confirm action.
    expect(out).toContain("bg-pine");
    // Both actions use the Button md primitive (48px), not hand-written classes.
    expect(out.match(/min-h-12/g)?.length).toBe(2);
    expect(out.match(/rounded-panel/g)?.length).toBe(2);
    expect(out).not.toContain("min-h-14");
    expect(out).not.toContain("text-[15px]");
  });

  it("uses the danger Button variant and custom cancel label", () => {
    const out = html(
      <ConfirmDialog
        open
        title="Reset all progress?"
        body="Cannot be undone."
        confirmLabel="Reset progress"
        cancelLabel="Keep progress"
        tone="danger"
        onConfirm={noop}
        onCancel={noop}
      />,
    );
    expect(out).toContain(">Keep progress</button>");
    expect(out).toContain(">Reset progress</button>");
    expect(out).toContain("bg-brick text-white");
    expect(out).not.toContain("bg-pine");
  });

  it("disables both buttons and shows Working… while busy", () => {
    const out = html(
      <ConfirmDialog
        open
        title="Reset all progress?"
        body="Cannot be undone."
        confirmLabel="Reset progress"
        tone="danger"
        busy
        onConfirm={noop}
        onCancel={noop}
      />,
    );
    expect(out.match(/disabled=""/g)?.length).toBe(2);
    expect(out).toContain("Working…");
    expect(out).not.toContain(">Reset progress</button>");
    expect(out).toContain(">Cancel</button>");
  });
});
