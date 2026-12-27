import type { EngineScore } from "./engine";

export type { EngineScore };

/**
 * Lazy Stockfish session wrapper around the bundled worker assets used by
 * `engine.ts`. Unlike `UciEngine`, this session speaks the UCI commands needed
 * by interactive play and eval display: `go movetime`, `stop` + `isready`
 * resynchronisation, and `UCI_LimitStrength` / `UCI_Elo`.
 *
 * Nothing here runs at import time; the worker is created on the first
 * `analyse` / `playMove` call and can be released again with `dispose()`.
 */

export const DEFAULT_MOVETIME_MS = 300;
export const DEFAULT_ELO = 1500;
export const MIN_ELO = 1320;
export const MAX_ELO = 3190;
export const SCORE_CLAMP_CP = 1000;
const WIN_PCT_SLOPE = 0.00368208;

export interface AnalysisOptions {
  movetimeMs?: number;
  signal?: AbortSignal;
}

export interface PlayMoveOptions {
  elo?: number;
  movetimeMs?: number;
  signal?: AbortSignal;
}

export interface AnalysisResult {
  /** Score from White's point of view (UCI reports relative to the side to move). */
  score: EngineScore;
  bestMoveUci: string;
  depth: number;
}

export interface LinesOptions {
  /** Number of candidate lines (UCI MultiPV). */
  multiPv?: number;
  /** Fixed search depth; gives the same answer on slow and fast phones. */
  depth?: number;
  signal?: AbortSignal;
}

export interface EngineLineResult {
  uci: string;
  /** White's point of view. */
  score: EngineScore;
  /** The whole principal variation, UCI, starting with `uci`. */
  pv: string[];
}

export interface LinesResult {
  /** Best line first. */
  lines: EngineLineResult[];
  depth: number;
}

export interface EngineTransport {
  send(command: string): void;
  onLine: ((line: string) => void) | null;
  onError: ((error: Error) => void) | null;
  terminate(): void;
}

export type EngineTransportFactory = () => Promise<EngineTransport>;

function makeAbortError(message = "Engine request aborted."): Error {
  const error = new Error(message);
  error.name = "AbortError";
  return error;
}

/** Active colour field from a FEN; anything unexpected is treated as White. */
export function sideToMoveFromFen(fen: string): "w" | "b" {
  const field = fen.trim().split(/\s+/)[1];
  return field === "b" ? "b" : "w";
}

/** Convert a side-to-move score (UCI) into White's point of view. */
export function toWhitePerspective(
  score: EngineScore,
  sideToMove: "w" | "b",
): EngineScore {
  if (sideToMove === "w") return { type: score.type, value: score.value };
  const value = score.value === 0 ? 0 : -score.value;
  return { type: score.type, value };
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.max(0, Math.min(1, value));
}

/**
 * White's share of an evaluation bar as 0..1 (0 = Black winning, 1 = White
 * winning, 0.5 = equal). Expects a White-perspective score.
 */
export function scoreToBarFraction(score: EngineScore): number {
  if (score.type === "mate") {
    if (!Number.isFinite(score.value) || score.value === 0) return 0.5;
    return score.value > 0 ? 1 : 0;
  }
  if (!Number.isFinite(score.value)) return 0.5;
  const clamped = Math.max(
    -SCORE_CLAMP_CP,
    Math.min(SCORE_CLAMP_CP, score.value),
  );
  const winPct =
    50 + 50 * (2 / (1 + Math.exp(-WIN_PCT_SLOPE * clamped)) - 1);
  return clamp01(winPct / 100);
}

/**
 * Short label for a White-perspective score: "+0.4", "-0.3", "0.0", "M3", "-M2".
 */
export function formatScore(score: EngineScore): string {
  if (score.type === "mate") {
    if (!Number.isFinite(score.value)) return "M0";
    const moves = Math.trunc(score.value);
    if (moves === 0) return "M0";
    return moves > 0 ? `M${moves}` : `-M${-moves}`;
  }
  if (!Number.isFinite(score.value)) return "0.0";
  const pawns = Math.round((score.value / 100) * 10) / 10;
  if (pawns === 0) return "0.0";
  return `${pawns > 0 ? "+" : ""}${pawns.toFixed(1)}`;
}

function normaliseMovetime(movetimeMs: number | undefined): number {
  if (typeof movetimeMs !== "number" || !Number.isFinite(movetimeMs)) {
    return DEFAULT_MOVETIME_MS;
  }
  return Math.max(1, Math.round(movetimeMs));
}

function normaliseElo(elo: number | undefined): number {
  if (typeof elo !== "number" || !Number.isFinite(elo)) return DEFAULT_ELO;
  return Math.max(MIN_ELO, Math.min(MAX_ELO, Math.round(elo)));
}

function searchTimeoutMs(movetimeMs: number): number {
  return Math.max(5_000, movetimeMs * 4 + 2_000);
}

type JobKind = "analyse" | "play" | "lines";

interface Job {
  id: number;
  kind: JobKind;
  fen: string;
  movetimeMs: number;
  multiPv: number;
  /** null = use movetimeMs. */
  goDepth: number | null;
  pvLines: Map<number, EngineLineResult>;
  /** null = full strength; a number enables UCI_LimitStrength at that Elo. */
  elo: number | null;
  signal?: AbortSignal;
  started: boolean;
  settled: boolean;
  depth: number;
  score: EngineScore;
  bestMoveUci: string | null;
  timer: ReturnType<typeof setTimeout> | null;
  abortListener: (() => void) | null;
  resolve: (value: AnalysisResult | string | LinesResult) => void;
  reject: (error: Error) => void;
}

interface LineWaiter {
  predicate: (line: string) => boolean;
  resolve: (line: string) => void;
  reject: (error: Error) => void;
}

export class EngineSession {
  private transport: EngineTransport | null = null;
  private starting: Promise<EngineTransport> | null = null;
  private startGeneration = 0;
  private current: Job | null = null;
  private searching: Job | null = null;
  private nextId = 1;
  private lineWaiter: LineWaiter | null = null;
  private needsSync = false;
  private syncPromise: Promise<void> | null = null;
  private strengthLimited = false;
  private limitedElo: number | null = null;
  private multiPvSet = 1;

  constructor(
    private readonly transportFactory: EngineTransportFactory = createWorkerTransport,
  ) {}

  /** True once a worker is initialised and ready for requests. */
  get isStarted(): boolean {
    return this.transport !== null;
  }

  analyse(fen: string, options: AnalysisOptions = {}): Promise<AnalysisResult> {
    return this.request("analyse", fen, {
      movetimeMs: normaliseMovetime(options.movetimeMs),
      elo: null,
      signal: options.signal,
    }) as Promise<AnalysisResult>;
  }

  playMove(fen: string, options: PlayMoveOptions = {}): Promise<string> {
    return this.request("play", fen, {
      movetimeMs: normaliseMovetime(options.movetimeMs),
      elo: normaliseElo(options.elo),
      signal: options.signal,
    }) as Promise<string>;
  }

  /** Top candidate lines at a fixed depth, full strength, White's point of view. */
  analyseLines(fen: string, options: LinesOptions = {}): Promise<LinesResult> {
    const depth = Number.isFinite(options.depth) ? Math.max(1, Math.round(options.depth as number)) : 12;
    const multiPv = Number.isFinite(options.multiPv)
      ? Math.max(1, Math.min(10, Math.round(options.multiPv as number)))
      : 6;
    return this.request("lines", fen, {
      movetimeMs: DEFAULT_MOVETIME_MS,
      elo: null,
      multiPv,
      goDepth: depth,
      signal: options.signal,
    }) as Promise<LinesResult>;
  }

  /** Terminates the worker (if one was ever started) and cancels pending work. */
  dispose(): void {
    this.startGeneration += 1;
    this.cancelCurrent(new Error("Engine disposed."));
    const waiter = this.lineWaiter;
    this.lineWaiter = null;
    if (waiter) waiter.reject(new Error("Engine disposed."));
    this.needsSync = false;
    this.syncPromise = null;
    this.searching = null;
    this.starting = null;
    const transport = this.transport;
    this.transport = null;
    this.strengthLimited = false;
    this.limitedElo = null;
    this.multiPvSet = 1;
    if (transport) {
      try {
        transport.send("quit");
      } catch {
        // ignore
      }
      try {
        transport.terminate();
      } catch {
        // ignore
      }
    }
  }

  private request(
    kind: JobKind,
    fen: string,
    options: {
      movetimeMs: number;
      elo: number | null;
      multiPv?: number;
      goDepth?: number;
      signal?: AbortSignal;
    },
  ): Promise<AnalysisResult | string | LinesResult> {
    return new Promise((resolve, reject) => {
      if (options.signal?.aborted) {
        reject(makeAbortError());
        return;
      }
      // A new request supersedes whatever was in flight (or queued).
      this.cancelCurrent(makeAbortError());
      const job: Job = {
        id: this.nextId++,
        kind,
        fen,
        movetimeMs: options.movetimeMs,
        multiPv: options.multiPv ?? 1,
        goDepth: options.goDepth ?? null,
        pvLines: new Map(),
        elo: options.elo,
        signal: options.signal,
        started: false,
        settled: false,
        depth: 0,
        score: { type: "cp", value: 0 },
        bestMoveUci: null,
        timer: null,
        abortListener: null,
        resolve,
        reject,
      };
      if (options.signal) {
        const listener = () => {
          if (this.current === job) this.cancelJob(job, makeAbortError());
        };
        job.abortListener = listener;
        options.signal.addEventListener("abort", listener, { once: true });
      }
      this.current = job;
      void this.runJob(job);
    });
  }

  private async runJob(job: Job): Promise<void> {
    try {
      const transport = await this.ensureTransport();
      if (job.settled || this.current !== job) return;
      await this.ensureSynced();
      if (job.settled || this.current !== job) return;
      this.configureStrength(transport, job.elo);
      if (this.multiPvSet !== job.multiPv) {
        transport.send(`setoption name MultiPV value ${job.multiPv}`);
        this.multiPvSet = job.multiPv;
      }
      transport.send(`position fen ${job.fen}`);
      job.started = true;
      this.searching = job;
      job.timer = setTimeout(
        () => {
          if (this.current === job) {
            this.cancelJob(job, new Error("Engine timed out."));
          }
        },
        job.goDepth !== null ? 20_000 : searchTimeoutMs(job.movetimeMs),
      );
      transport.send(
        job.goDepth !== null
          ? `go depth ${job.goDepth}`
          : `go movetime ${job.movetimeMs}`,
      );
    } catch (error) {
      if (!job.settled) {
        this.finishJob(
          job,
          error instanceof Error ? error : new Error(String(error)),
        );
      }
    }
  }

  private configureStrength(transport: EngineTransport, elo: number | null): void {
    if (elo === null) {
      if (this.strengthLimited) {
        transport.send("setoption name UCI_LimitStrength value false");
        this.strengthLimited = false;
        this.limitedElo = null;
      }
      return;
    }
    if (!this.strengthLimited) {
      transport.send("setoption name UCI_LimitStrength value true");
      this.strengthLimited = true;
    }
    if (this.limitedElo !== elo) {
      transport.send(`setoption name UCI_Elo value ${elo}`);
      this.limitedElo = elo;
    }
  }

  private handleLine(line: string): void {
    const waiter = this.lineWaiter;
    if (waiter) {
      if (waiter.predicate(line)) {
        this.lineWaiter = null;
        waiter.resolve(line);
      }
      return;
    }
    const job = this.searching;
    if (job) this.consumeSearchLine(job, line);
  }

  private consumeSearchLine(job: Job, line: string): void {
    const text = line.trim();
    if (text.startsWith("bestmove")) {
      this.searching = null;
      const token = text.split(/\s+/)[1];
      job.bestMoveUci = token && token !== "(none)" ? token : null;
      if (job.bestMoveUci) {
        this.finishJob(job);
      } else {
        this.finishJob(job, new Error("Engine returned no move."));
      }
      return;
    }
    if (!text.startsWith("info ")) return;
    const tokens = text.split(/\s+/);
    let lineIndex = 1;
    let lineScore: EngineScore | null = null;
    let pvFirst: string | null = null;
    let pvMoves: string[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i];
      if (token === "depth" && i + 1 < tokens.length) {
        const depth = Number(tokens[i + 1]);
        if (Number.isFinite(depth) && depth >= 0) job.depth = depth;
      } else if (token === "multipv" && i + 1 < tokens.length) {
        const index = Number(tokens[i + 1]);
        if (Number.isFinite(index) && index >= 1) lineIndex = index;
      } else if (token === "pv" && i + 1 < tokens.length && !pvFirst) {
        pvMoves = tokens.slice(i + 1).filter((move) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move));
        pvFirst = tokens[i + 1];
      } else if (token === "score" && i + 2 < tokens.length) {
        const type = tokens[i + 1];
        const value = Number(tokens[i + 2]);
        const bound = tokens[i + 3];
        if (
          (type === "cp" || type === "mate") &&
          Number.isFinite(value) &&
          bound !== "lowerbound" &&
          bound !== "upperbound"
        ) {
          lineScore = { type, value };
          if (lineIndex === 1) job.score = lineScore;
        }
      }
    }
    if (job.kind === "lines" && lineScore && pvFirst) {
      job.pvLines.set(lineIndex, {
        uci: pvFirst,
        score: lineScore,
        pv: pvMoves.length > 0 ? pvMoves : [pvFirst],
      });
    }
  }

  private finishJob(job: Job, error?: Error): void {
    if (job.settled) return;
    job.settled = true;
    if (job.timer) {
      clearTimeout(job.timer);
      job.timer = null;
    }
    if (job.signal && job.abortListener) {
      job.signal.removeEventListener("abort", job.abortListener);
    }
    job.abortListener = null;
    if (this.current === job) this.current = null;
    if (this.searching === job) this.searching = null;
    if (error) {
      job.reject(error);
      return;
    }
    if (job.kind === "lines") {
      const side = sideToMoveFromFen(job.fen);
      const lines = [...job.pvLines.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, line]) => ({
          uci: line.uci,
          score: toWhitePerspective(line.score, side),
          pv: line.pv,
        }));
      job.resolve({ lines, depth: job.depth });
      return;
    }
    if (job.kind === "analyse") {
      const result: AnalysisResult = {
        score: toWhitePerspective(job.score, sideToMoveFromFen(job.fen)),
        bestMoveUci: job.bestMoveUci ?? "",
        depth: job.depth,
      };
      job.resolve(result);
    } else {
      job.resolve(job.bestMoveUci ?? "");
    }
  }

  private cancelCurrent(error: Error): void {
    const job = this.current;
    if (job) this.cancelJob(job, error);
  }

  private cancelJob(job: Job, error: Error): void {
    if (job.settled) return;
    const wasSearching = this.searching === job;
    this.finishJob(job, error);
    if (wasSearching) {
      // The engine still owes us a `bestmove` for the stopped search; the next
      // request waits for an `isready`/`readyok` round trip before issuing `go`.
      this.needsSync = true;
      try {
        this.transport?.send("stop");
      } catch {
        // ignore
      }
    }
  }

  private async ensureTransport(): Promise<EngineTransport> {
    if (this.transport) return this.transport;
    if (!this.starting) {
      const generation = this.startGeneration;
      const starting = this.buildTransport(generation);
      this.starting = starting;
      const clear = () => {
        if (this.starting === starting) this.starting = null;
      };
      starting.then(clear, clear);
    }
    return this.starting;
  }

  private async buildTransport(generation: number): Promise<EngineTransport> {
    const transport = await this.transportFactory();
    if (generation !== this.startGeneration) {
      try {
        transport.terminate();
      } catch {
        // ignore
      }
      throw new Error("Engine disposed.");
    }
    transport.onLine = (line) => this.handleLine(line);
    transport.onError = () => this.handleTransportError();
    try {
      transport.send("uci");
      await this.waitForLine((line) => line.trim() === "uciok", 10_000);
      transport.send("setoption name Threads value 1");
      transport.send("setoption name Hash value 64");
      transport.send("setoption name MultiPV value 1");
      transport.send("isready");
      await this.waitForLine((line) => line.trim() === "readyok", 10_000);
    } catch (error) {
      try {
        transport.terminate();
      } catch {
        // ignore
      }
      throw error;
    }
    if (generation !== this.startGeneration) {
      try {
        transport.terminate();
      } catch {
        // ignore
      }
      throw new Error("Engine disposed.");
    }
    this.transport = transport;
    this.strengthLimited = false;
    this.limitedElo = null;
    this.multiPvSet = 1;
    return transport;
  }

  private async ensureSynced(): Promise<void> {
    if (!this.needsSync) return;
    if (!this.syncPromise) {
      this.needsSync = false;
      const transport = this.transport;
      if (!transport) return;
      transport.send("isready");
      const promise = this.waitForLine(
        (line) => line.trim() === "readyok",
        5_000,
      ).then(() => undefined);
      this.syncPromise = promise;
      const clear = () => {
        if (this.syncPromise === promise) this.syncPromise = null;
      };
      promise.then(clear, clear);
    }
    await this.syncPromise;
  }

  private waitForLine(
    predicate: (line: string) => boolean,
    timeoutMs: number,
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      const entry: LineWaiter = {
        predicate,
        resolve: () => undefined,
        reject: () => undefined,
      };
      const timer = setTimeout(() => {
        if (this.lineWaiter === entry) {
          this.lineWaiter = null;
          reject(new Error("Engine timed out."));
        }
      }, timeoutMs);
      entry.resolve = (line) => {
        clearTimeout(timer);
        resolve(line);
      };
      entry.reject = (error) => {
        clearTimeout(timer);
        reject(error);
      };
      this.lineWaiter = entry;
    });
  }

  private handleTransportError(): void {
    const error = new Error("Engine worker error.");
    const waiter = this.lineWaiter;
    this.lineWaiter = null;
    if (waiter) waiter.reject(error);
    const job = this.current;
    if (job) this.finishJob(job, error);
    this.searching = null;
    this.needsSync = false;
    this.syncPromise = null;
    const transport = this.transport;
    this.transport = null;
    this.starting = null;
    this.startGeneration += 1;
    this.strengthLimited = false;
    this.limitedElo = null;
    try {
      transport?.terminate();
    } catch {
      // ignore
    }
  }
}

const ENGINE_CACHE = "opening-trainer-engine-v1";
const ENGINE_JS_PATH = "assets/engine/engine.js";
const ENGINE_WASM_PATH = "assets/engine/engine.bin";

function assetUrl(path: string): string {
  const base =
    typeof document !== "undefined" ? document.baseURI : "http://localhost/";
  return new URL(path, base).href;
}

async function engineAssetBytes(url: string): Promise<Uint8Array> {
  let cache: Cache | null = null;
  try {
    if (typeof caches !== "undefined") cache = await caches.open(ENGINE_CACHE);
  } catch {
    cache = null;
  }
  if (cache) {
    try {
      const hit = await cache.match(url);
      if (hit) return new Uint8Array(await hit.arrayBuffer());
    } catch {
      // fall through to network
    }
  }
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Engine asset fetch failed (${response.status}).`);
  }
  const copy = cache ? response.clone() : null;
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (cache && copy) {
    try {
      await cache.put(url, copy);
    } catch {
      // Cache Storage may be unavailable; engine still initialises online.
    }
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const out = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(out).set(bytes);
  return out;
}

/**
 * Loads the same bundled Stockfish worker assets that `engine.ts` uses and
 * exposes a raw UCI line transport. Only called lazily from `ensureTransport`.
 */
export async function createWorkerTransport(): Promise<EngineTransport> {
  const jsUrl = assetUrl(ENGINE_JS_PATH);
  const wasmUrl = assetUrl(ENGINE_WASM_PATH);
  const [jsBytes, wasmBytes] = await Promise.all([
    engineAssetBytes(jsUrl),
    engineAssetBytes(wasmUrl),
  ]);
  const jsBlobUrl = URL.createObjectURL(
    new Blob([toArrayBuffer(jsBytes)], { type: "text/javascript" }),
  );
  let wasmBlobUrl: string | null = null;
  const revokeUrls = () => {
    for (const url of [jsBlobUrl, wasmBlobUrl]) {
      if (!url) continue;
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
    }
  };
  let worker: Worker;
  try {
    wasmBlobUrl = URL.createObjectURL(
      new Blob([toArrayBuffer(wasmBytes)], { type: "application/wasm" }),
    );
    worker = new Worker(`${jsBlobUrl}#${encodeURIComponent(wasmBlobUrl)}`);
  } catch (error) {
    revokeUrls();
    throw error;
  }
  let lineHandler: ((line: string) => void) | null = null;
  let errorHandler: ((error: Error) => void) | null = null;
  let terminated = false;
  worker.onmessage = (event: MessageEvent) => {
    const line =
      typeof event.data === "string" ? event.data : String(event.data ?? "");
    lineHandler?.(line);
  };
  worker.onerror = () => {
    errorHandler?.(new Error("Engine worker error."));
  };
  return {
    get onLine() {
      return lineHandler;
    },
    set onLine(handler: ((line: string) => void) | null) {
      lineHandler = handler;
    },
    get onError() {
      return errorHandler;
    },
    set onError(handler: ((error: Error) => void) | null) {
      errorHandler = handler;
    },
    send(command: string) {
      if (terminated) return;
      worker.postMessage(command);
    },
    terminate() {
      if (terminated) return;
      terminated = true;
      try {
        worker.postMessage("quit");
      } catch {
        // ignore
      }
      worker.terminate();
      revokeUrls();
    },
  };
}

/** Shared lazy session used by the app; starts on first use, not at import. */
export const engineSession = new EngineSession();

export function analyse(
  fen: string,
  options: AnalysisOptions = {},
): Promise<AnalysisResult> {
  return engineSession.analyse(fen, options);
}

export function playMove(
  fen: string,
  options: PlayMoveOptions = {},
): Promise<string> {
  return engineSession.playMove(fen, options);
}

export function analyseLines(
  fen: string,
  options: LinesOptions = {},
): Promise<LinesResult> {
  return engineSession.analyseLines(fen, options);
}

export function dispose(): void {
  engineSession.dispose();
}
