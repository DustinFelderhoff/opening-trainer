import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./index.css", import.meta.url), "utf8");
const viteConfig = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8");

describe("update banner layout tokens", () => {
  it("uses --update-banner-h for StickyNext and scrolling content clearance", () => {
    expect(css).toMatch(/--update-banner-h:\s*3rem/);
    const sticky = css.match(/\.has-update-banner \.sticky-next\s*\{[^}]*\}/)?.[0] ?? "";
    expect(sticky).toContain("var(--update-banner-h)");
    expect(sticky).not.toContain("+ 3rem");
    const main = css.match(/\.has-update-banner main\s*\{[^}]*\}/)?.[0] ?? "";
    expect(main).toContain("padding-bottom");
    expect(main).toContain("var(--update-banner-h)");
  });
});

describe("service worker build contract", () => {
  it("ignores the hashed importScripts asset in the precache glob and asserts it is JS", () => {
    expect(viteConfig).toMatch(/globIgnores:\s*\["sw-update\*"/);
    expect(viteConfig).toContain("importScripts asset must be a JavaScript file");
  });
});
