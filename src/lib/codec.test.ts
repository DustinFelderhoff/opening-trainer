import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ATTEMPT_EVENT_CAP,
  decodeAttemptRolling,
  decodeCompactJson,
  decodeMistakeRolling,
  decodePuzzlePack,
  decodeReviewRolling,
  encodeAttemptRolling,
  encodeCompactJson,
  encodeMistakeRolling,
  encodePuzzlePack,
  encodeReviewRolling,
  MISTAKE_EVENT_CAP,
  positionKey,
  reassembleChunks,
  REVIEW_EVENT_CAP,
  tryPackUci,
  unpackUci,
  type AttemptEvent,
  type MistakeEvent,
} from "./codec";
import type { ReviewEntry } from "./types";

function hex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const REVIEWS: ReviewEntry[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    lineId: "l1",
    date: "2026-12-19",
    passed: true,
    mode: "session",
    timestamp: "2026-12-19T09:00:00.000Z",
  },
  {
    id: "r2",
    lineId: "l2",
    date: "2026-12-20",
    passed: false,
    mode: "practice",
    timestamp: "2026-12-20T10:00:00.000Z",
  },
];

const MISTAKES: MistakeEvent[] = [
  { t: 1766144400000, k: "0123456789abcdef01234567", m: "illegal_move", f: 12, u: 28, l: 0, p: null },
  { t: 1766144460000, k: "nothex", m: "hanging_piece", f: 0, u: 63, l: 1, p: "li-abc" },
];

const ATTEMPTS: AttemptEvent[] = [
  { t: 1766144400000, id: "li-1", rating: 1000, focus: "london", solved: true, firstTry: true, attempts: 1, xp: 8 },
];

describe("codec format compatibility (reference vectors)", () => {
  it("encodes LRV1/LMS1/LAT1/LCJ1 byte-identically to tools/size/lib/codec.mjs", () => {
    expect(hex(encodeReviewRolling(REVIEWS))).toBe(
      "4c52563101c80102026c31026c3202000101000100c6a201c6a20180959eeca834010100010001c7a201c7a20180aa9397a93402011111111111114111811111111111111100c6a2010380aabcd8d1680002723201c7a2010080aaea55",
    );
    expect(hex(encodeMistakeRolling(MISTAKES))).toBe(
      "4c4d53310164020d68616e67696e675f70696563650c696c6c6567616c5f6d6f7665020001e089a7b3b333010180b5a3b3b33302010123456789abcdef012345670180b5a3b3b33301010100066e6f7468657801e089a7b3b3330100010280eac6e6e666010123456789abcdef01234567010c1c00c0a90700066e6f7468657800003f03066c692d616263",
    );
    expect(hex(encodeAttemptRolling(ATTEMPTS))).toBe(
      "4c415431016401046c692d3101066c6f6e646f6e010001010180b5a3b3b333e80700080180eac6e6e66600e80700030108",
    );
    const obj = { a: 1, b: -2.5, c: "hello", d: [true, null, "1. d4 d8"], e: { x: "2026-12-19T09:00:00.000Z" } };
    expect(hex(encodeCompactJson(obj))).toBe(
      "4c434a3108050600016103020600016204310600016306000568656c6c6f0600016407030200060008312e206434206438060001650801060001780d80959eeca834",
    );
    expect(positionKey("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1")).toBe(
      "f4ea68dc42080550f6417656",
    );
  });

  it("round-trips rolling logs with exact aggregates and capped tails", () => {
    const manyReviews: ReviewEntry[] = Array.from({ length: 260 }, (_, i) => ({
      id: `r${i}`,
      lineId: i % 2 === 0 ? "l1" : "l2",
      date: new Date(Date.UTC(2026, 0, 1 + (i % 60))).toISOString().slice(0, 10),
      passed: i % 3 === 0,
      mode: i % 4 === 0 ? "practice" : "session",
      timestamp: new Date(Date.UTC(2026, 0, 1 + (i % 60), 12)).toISOString(),
    }));
    const decodedReviews = decodeReviewRolling(encodeReviewRolling(manyReviews));
    expect(decodedReviews.cap).toBe(REVIEW_EVENT_CAP);
    expect(decodedReviews.totals.count).toBe(260);
    expect(decodedReviews.totals.passed).toBe(manyReviews.filter((r) => r.passed).length);
    expect(decodedReviews.events).toEqual(manyReviews.slice(-REVIEW_EVENT_CAP));

    const manyMistakes: MistakeEvent[] = Array.from({ length: 130 }, (_, i) => ({
      ...MISTAKES[i % 2],
      t: 1766144400000 + i * 1000,
    }));
    const decodedMistakes = decodeMistakeRolling(encodeMistakeRolling(manyMistakes));
    expect(decodedMistakes.cap).toBe(MISTAKE_EVENT_CAP);
    expect(decodedMistakes.byMotif.illegal_move.n).toBe(65);
    expect(decodedMistakes.events).toEqual(manyMistakes.slice(-MISTAKE_EVENT_CAP));

    const manyAttempts: AttemptEvent[] = Array.from({ length: 120 }, (_, i) => ({
      ...ATTEMPTS[0],
      id: i % 2 === 0 ? "li-1" : "li-2",
      t: 1766144400000 + i * 1000,
      solved: i % 3 === 0,
      firstTry: i % 4 === 0,
      xp: i % 4 === 0 ? 8 : 0,
    }));
    const decodedAttempts = decodeAttemptRolling(encodeAttemptRolling(manyAttempts));
    expect(decodedAttempts.events).toEqual(manyAttempts.slice(-ATTEMPT_EVENT_CAP));
    expect(decodedAttempts.byPuzzle["li-1"].n).toBe(60);
    expect(decodedAttempts.byPuzzle["li-1"].xp).toBe(30 * 8);
  });

  it("decodes the real LPK2 core and a chunk and matches puzzles.json records", () => {
    const root = new URL("../../content/", import.meta.url);
    const source = JSON.parse(
      readFileSync(new URL("puzzles/puzzles.json", root), "utf8"),
    ) as { puzzles: Array<Record<string, unknown>> };
    const withoutDropped = (p: Record<string, unknown>) => {
      const { openingTags, popularity, nbPlays, ...rest } = p;
      void openingTags;
      void popularity;
      void nbPlays;
      return rest;
    };
    const coreBytes = new Uint8Array(
      readFileSync(new URL("packs/puzzles/core.lpk", root)),
    );
    const core = decodePuzzlePack(coreBytes);
    expect(core.packType).toBe("puzzle-core");
    expect(core.dailyCount).toBe(365);
    expect(core.dailyIndexes).toHaveLength(365);
    expect(core.puzzles).toHaveLength(365);
    const chunkFiles = readdirSync(new URL("packs/puzzles/", root)).filter(
      (name) => name.endsWith(".lpk") && name !== "core.lpk",
    );
    expect(core.manifest).toHaveLength(chunkFiles.length);
    expect(core.__indexes).toBeUndefined();
    core.puzzles.forEach((puzzle, i) => {
      const expected = source.puzzles[core.dailyIndexes![i] as number];
      // The core pack carries the same decoded fields as puzzles.json.
      expect(JSON.parse(JSON.stringify(puzzle))).toEqual(
        withoutDropped(source.puzzles[core.dailyIndexes![i] as number]),
      );
      expect(expected).toBeDefined();
    });
    // Byte-for-byte re-encode of the real core pack.
    const reencoded = encodePuzzlePack(core);
    expect(hex(reencoded)).toBe(hex(coreBytes));

    const chunkBytes = new Uint8Array(
      readFileSync(
        new URL("packs/puzzles/allowed_fork__1000-1199.lpk", root),
      ),
    );
    const chunk = decodePuzzlePack(chunkBytes);
    expect(chunk.packType).toBe("puzzle-chunk");
    expect(chunk.chunkKey).toBe("allowed_fork/1000-1199");
    expect(chunk.__indexes).toHaveLength(chunk.puzzles.length);
    expect(hex(encodePuzzlePack(chunk, { indexes: chunk.__indexes }))).toBe(
      hex(chunkBytes),
    );
    chunk.puzzles.forEach((puzzle, i) => {
      expect(JSON.parse(JSON.stringify(puzzle))).toEqual(
        withoutDropped(source.puzzles[chunk.__indexes![i] as number]),
      );
    });
    // Reassembled chunk ordering matches original indexes.
    expect(reassembleChunks([chunk])[0].id).toBe(
      (source.puzzles[chunk.__indexes![0] as number] as { id: string }).id,
    );
  });

  it("rejects bad LPK2 magic, magic length, version and trailing bytes", () => {
    const coreBytes = new Uint8Array(
      readFileSync(
        new URL("../../content/packs/puzzles/core.lpk", import.meta.url),
      ),
    );
    expect(() => decodePuzzlePack(new Uint8Array([0, 1, 2, 3]))).toThrow(
      /bad magic/,
    );
    const badMagic = coreBytes.slice();
    badMagic[0] = 0;
    expect(() => decodePuzzlePack(badMagic)).toThrow(/bad magic/);
    const badVersion = coreBytes.slice();
    badVersion[4] = 9;
    expect(() => decodePuzzlePack(badVersion)).toThrow(/version/);
    const trailing = new Uint8Array(coreBytes.length + 1);
    trailing.set(coreBytes);
    expect(() => decodePuzzlePack(trailing)).toThrow(/trailing/);
  });

  it("rejects bad magic/trailing bytes/out-of-range data", () => {
    const review = encodeReviewRolling(REVIEWS);
    expect(() => decodeReviewRolling(new Uint8Array([1, 2, 3, 4]))).toThrow(/bad magic/);
    const withTrailing = new Uint8Array(review.length + 1);
    withTrailing.set(review);
    expect(() => decodeReviewRolling(withTrailing)).toThrow(/trailing/);
    expect(() => encodeCompactJson({ x: Number.NaN })).toThrow(/non-finite/);
    expect(decodeCompactJson(encodeCompactJson({ ok: true, n: 1.5 }))).toEqual({ ok: true, n: 1.5 });
    expect(unpackUci(tryPackUci("e2e4")!)).toBe("e2e4");
    expect(() => positionKey("bad fen")).toThrow(/invalid FEN/);
  });
});
