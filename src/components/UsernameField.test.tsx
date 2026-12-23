import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { UsernameField, usernameFieldKeyDown } from "./UsernameField";

describe("UsernameField", () => {
  it("renders the shared input size, save button and role=alert error", () => {
    const out = renderToStaticMarkup(
      <UsernameField
        value="ab"
        onChange={() => {}}
        onSave={() => {}}
        error="Use 3–25 letters, digits, underscores or hyphens."
      />,
    );
    expect(out).toContain("min-h-12");
    expect(out).toContain("text-[15px]");
    expect(out).toContain("focus:border-amber");
    expect(out).toContain('placeholder="Chess.com username"');
    expect(out).toContain("Save username");
    expect(out).toContain('role="alert"');
    expect(out).toContain('id="chesscom-username-error"');
    expect(out).toContain('aria-describedby="chesscom-username-error"');
  });

  it("announces success with role=status and submits on Enter", () => {
    const out = renderToStaticMarkup(
      <UsernameField
        value="testplayer"
        onChange={() => {}}
        onSave={() => {}}
        status="Chess.com username saved."
      />,
    );
    expect(out).toContain('role="status"');
    expect(out).toContain('aria-live="polite"');
    expect(out).toContain("Chess.com username saved.");

    const submit = vi.fn();
    const preventDefault = vi.fn();
    usernameFieldKeyDown("Enter", preventDefault, submit);
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledTimes(1);
    usernameFieldKeyDown("a", preventDefault, submit);
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledTimes(1);
  });
});
