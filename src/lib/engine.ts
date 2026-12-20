import { GATE_DEPTH, type EngineScore } from "./checkpointGate";
export type { EngineScore };

const ENGINE_CACHE = "opening-trainer-engine-v1";
const ENGINE_JS_PATH = "assets/engine/engine.js";
const ENGINE_WASM_PATH = "assets/engine/engine.bin";

function assetUrl(path: string): string {
  const base =
    typeof document !== "undefined" ? document.baseURI : "http://localhost/";
  return new URL(path, base).href;
}

async function cachedBytes(url: string): Promise<Uint8Array> {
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

export interface EngineLine {
  multipv: number;
  score: EngineScore;
  pvUci: string[];
  depth: number;
}

export interface EngineAnalysis {
  lines: EngineLine[];
  bestMoveUci: string | null;
}

export class UciEngine {
  private worker: Worker;
  private lines: string[] = [];
  private waiters: Array<(line: string) => void> = [];
  private objectUrls: string[] = [];
  private disposed = false;

  constructor(worker: Worker, objectUrls: string[]) {
    this.worker = worker;
    this.objectUrls = objectUrls;
    this.worker.onmessage = (event: MessageEvent) => {
      const line =
        typeof event.data === "string" ? event.data : String(event.data ?? "");
      const waiter = this.waiters.shift();
      if (waiter) waiter(line);
      else this.lines.push(line);
    };
    this.worker.onerror = () => {
      for (const waiter of this.waiters.splice(0)) waiter("__ENGINE_ERROR__");
    };
  }

  private nextLine(timeoutMs: number): Promise<string> {
    if (this.lines.length > 0) {
      return Promise.resolve(this.lines.shift()!);
    }
    return new Promise((resolve, reject) => {
      const waiter = (line: string) => {
        clearTimeout(timer);
        resolve(line);
      };
      const timer = setTimeout(() => {
        const index = this.waiters.indexOf(waiter);
        if (index >= 0) this.waiters.splice(index, 1);
        reject(new Error("Engine timed out."));
      }, timeoutMs);
      this.waiters.push(waiter);
    });
  }

  private async waitFor(
    predicate: (line: string) => boolean,
    timeoutMs: number,
  ): Promise<string> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const line = await this.nextLine(Math.max(1, deadline - Date.now()));
      if (line === "__ENGINE_ERROR__") throw new Error("Engine worker error.");
      if (predicate(line)) return line;
      if (Date.now() > deadline) throw new Error("Engine timed out.");
    }
  }

  private send(command: string): void {
    this.worker.postMessage(command);
  }

  async init(): Promise<void> {
    this.send("uci");
    await this.waitFor((line) => line.trim() === "uciok", 10_000);
    this.send("setoption name Threads value 1");
    this.send("setoption name Hash value 64");
    this.send("setoption name MultiPV value 1");
    this.send("isready");
    await this.waitFor((line) => line.trim() === "readyok", 10_000);
  }

  async evaluate(fen: string): Promise<EngineScore> {
    const result = await this.analyse(fen, { depth: GATE_DEPTH, multipv: 1 });
    return result.lines[0]?.score ?? { type: "cp", value: 0 };
  }

  async analyse(
    fen: string,
    { depth = 14, multipv = 1, timeoutMs = 30000 }: { depth?: number; multipv?: number; timeoutMs?: number } = {},
  ): Promise<EngineAnalysis> {
    if (this.disposed) throw new Error("Engine disposed.");
    this.send(`setoption name MultiPV value ${multipv}`);
    this.send("ucinewgame");
    this.send(`position fen ${fen}`);
    this.send(`go depth ${depth}`);
    const lines = new Map<number, EngineLine>();
    let bestMoveUci: string | null = null;
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const line = await this.nextLine(Math.max(1, deadline - Date.now()));
      if (line === "__ENGINE_ERROR__") throw new Error("Engine worker error.");
      if (line.startsWith("bestmove")) {
        const token = line.split(/\s+/)[1];
        bestMoveUci = token && token !== "(none)" ? token : null;
        break;
      }
      if (!line.startsWith("info ") || !line.includes(" pv ")) continue;
      const tokens = line.split(/\s+/);
      let scoreAt = -1;
      for (let i = 0; i < tokens.length - 1; i += 1) {
        if (tokens[i] === "score") {
          scoreAt = i;
          break;
        }
      }
      const pvAt = tokens.indexOf("pv");
      if (scoreAt === -1 || pvAt === -1) continue;
      const type = tokens[scoreAt + 1];
      const value = Number(tokens[scoreAt + 2]);
      if ((type !== "cp" && type !== "mate") || !Number.isFinite(value)) continue;
      const mpvAt = tokens.indexOf("multipv");
      const mpvIndex = mpvAt !== -1 ? Number(tokens[mpvAt + 1]) : 1;
      const depthAt = tokens.indexOf("depth");
      const depthValue = depthAt !== -1 ? Number(tokens[depthAt + 1]) : depth;
      const pvUci = tokens.slice(pvAt + 1).filter(Boolean);
      if (pvUci.length === 0) continue;
      lines.set(mpvIndex, {
        multipv: mpvIndex,
        score: { type, value },
        pvUci,
        depth: depthValue,
      });
      if (Date.now() > deadline) throw new Error("Engine timed out.");
    }
    return {
      lines: [...lines.values()].sort((a, b) => a.multipv - b.multipv),
      bestMoveUci,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const waiter of this.waiters.splice(0)) waiter("__ENGINE_ERROR__");
    try {
      this.worker.postMessage("quit");
    } catch {
      // ignore
    }
    this.worker.terminate();
    for (const url of this.objectUrls) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
    }
  }
}

let enginePromise: Promise<{ engine: UciEngine; loadMs: number }> | null = null;

async function createWorkerEngine(): Promise<{ engine: UciEngine; loadMs: number }> {
  const started = performance.now();
  try {
    performance.mark("opening-trainer-engine-start");
  } catch {
    // performance API may be unavailable
  }
  const jsUrl = assetUrl(ENGINE_JS_PATH);
  const wasmUrl = assetUrl(ENGINE_WASM_PATH);
  const [jsBytes, wasmBytes] = await Promise.all([
    cachedBytes(jsUrl),
    cachedBytes(wasmUrl),
  ]);
  const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
    const out = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(out).set(bytes);
    return out;
  };
  const jsBlobUrl = URL.createObjectURL(
    new Blob([toArrayBuffer(jsBytes)], { type: "text/javascript" }),
  );
  const wasmBlobUrl = URL.createObjectURL(
    new Blob([toArrayBuffer(wasmBytes)], { type: "application/wasm" }),
  );
  const worker = new Worker(`${jsBlobUrl}#${encodeURIComponent(wasmBlobUrl)}`);
  const engine = new UciEngine(worker, [jsBlobUrl, wasmBlobUrl]);
  try {
    await engine.init();
  } catch (error) {
    engine.dispose();
    throw error;
  }
  const loadMs = Math.round(performance.now() - started);
  lastLoadMs = loadMs;
  try {
    performance.mark("opening-trainer-engine-loaded");
    performance.measure(
      "opening-trainer-engine-load",
      "opening-trainer-engine-start",
      "opening-trainer-engine-loaded",
    );
  } catch {
    // performance API may be unavailable
  }
  return { engine, loadMs };
}

/** Creates a dedicated worker engine for one bounded run (caller must dispose). */
export async function createEngineSession(): Promise<{
  engine: UciEngine;
  loadMs: number;
  dispose: () => void;
}> {
  const { engine, loadMs } = await createWorkerEngine();
  return { engine, loadMs, dispose: () => engine.dispose() };
}

export function getEngineLoadMsOrNull(): number | null {
  return lastLoadMs;
}

let lastLoadMs: number | null = null;

export function ensureEngine(): Promise<{ engine: UciEngine; loadMs: number }> {
  if (!enginePromise) {
    enginePromise = createWorkerEngine().catch((error) => {
      enginePromise = null;
      throw error;
    });
  }
  return enginePromise;
}

export async function evaluateWithEngine(fen: string): Promise<EngineScore> {
  const { engine } = await ensureEngine();
  return engine.evaluate(fen);
}

export function disposeEngine(): void {
  if (!enginePromise) return;
  void enginePromise
    .then(({ engine }) => engine.dispose())
    .catch(() => undefined);
  enginePromise = null;
  lastLoadMs = null;
}

export function resetEngineForTests(): void {
  enginePromise = null;
  lastLoadMs = null;
}
