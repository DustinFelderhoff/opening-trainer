import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { findLine } from "../data";
import { CHECKPOINTS } from "./checkpoints";

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

describe("compact checkpoints", () => {
  it("derives lineName, eco and color from repertoire for all 10 checkpoints", () => {
    expect(CHECKPOINTS).toHaveLength(10);
    for (const checkpoint of CHECKPOINTS) {
      const line = findLine(checkpoint.lineId);
      expect(line, checkpoint.id).toBeDefined();
      expect(checkpoint.lineName).toBe(line!.name);
      expect(checkpoint.eco).toBe(line!.eco);
      expect(checkpoint.color).toBe(line!.color);
      expect("ply" in checkpoint).toBe(false);
      expect("movesPrefix" in checkpoint).toBe(false);
    }
  });

  it("has no runtime fetch of the redundant content/plans/checkpoints.json URL", () => {
    const srcRoot = fileURLToPath(new URL("..", import.meta.url));
    const files = walk(srcRoot).filter(
      (file) =>
        file.endsWith(".ts") || file.endsWith(".tsx"),
    ).filter((file) => !file.endsWith(".test.ts") && !file.endsWith(".test.tsx"));
    const runtimeHits = files.filter((file) =>
      /(?:fetch|import)\s*\([^)]*content\/plans\/checkpoints/.test(
        readFileSync(file, "utf8"),
      ),
    );
    expect(runtimeHits.map((file) => relative(srcRoot, file))).toEqual([]);

    const staticImports = files
      .filter((file) =>
        /from\s+["'][^"']*content\/plans\/checkpoints\.json["']/.test(
          readFileSync(file, "utf8"),
        ),
      )
      .map((file) => relative(srcRoot, file).replace(/\\/g, "/"))
      .sort();
    expect(staticImports).toEqual(["lib/checkpoints.ts", "lib/rewards.ts"]);
  });
});
