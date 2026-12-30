import {
  MAIA_CACHE_NAME,
  MAIA_DOWNLOAD_BYTES,
  MAIA_INIT_TIMEOUT_MS,
  MAIA_MODEL_BYTES,
  MAIA_MODEL_URL,
  MAIA_MOVE_TIMEOUT_MS,
  MAIA_WASM_PATH,
  MAIA_WORKER_PATH,
  PLAY_ON_ELO,
  isMaiaDownloaded,
  maiaAssetUrl,
  readPlayOnHumanDownloaded,
  writePlayOnHumanDownloaded,
} from "./playOnPrefs";
import type { MaiaMoveApi } from "./playOnOpponent";

/**
 * Lazy opt-in Maia-2 session. Nothing here is imported or fetched until the
 * user downloads the opponent or plays with it. The model and ORT wasm live in
 * Cache Storage (outside the precache); the worker is emitted under
 * assets/maia/ and runs inference on one wasm thread.
 */

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

type ProgressHandler = (loaded: number, total: number) => void;

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

let worker: Worker | null = null;
let readyPromise: Promise<void> | null = null;
let nextId = 1;
const pending = new Map<number, PendingRequest>();

function makeAbortError(): Error {
  const error = new Error("Human-like opponent request aborted.");
  error.name = "AbortError";
  return error;
}

function makeTimeoutError(): Error {
  const error = new Error("Human-like opponent timed out.");
  error.name = "TimeoutError";
  return error;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const out = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(out).set(bytes);
  return out;
}

function failAllPending(error: Error): void {
  const entries = [...pending.values()];
  pending.clear();
  for (const entry of entries) entry.reject(error);
}

function disposeWorker(): void {
  const current = worker;
  worker = null;
  readyPromise = null;
  if (current) {
    try {
      current.terminate();
    } catch {
      // ignore
    }
  }
  failAllPending(new Error("Human-like opponent stopped."));
}

function spawnWorker(): Worker {
  const created = new Worker(maiaAssetUrl(MAIA_WORKER_PATH), { type: "module" });
  created.onmessage = (event: MessageEvent) => {
    const msg = event.data as { id?: number; type?: string; message?: string } | null;
    const id = typeof msg?.id === "number" ? msg.id : -1;
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    if (msg?.type === "error") {
      entry.reject(new Error(msg.message || "Human-like opponent error."));
    } else {
      entry.resolve(msg);
    }
  };
  created.onerror = () => {
    const current = worker;
    disposeWorker();
    if (current) {
      try {
        current.terminate();
      } catch {
        // ignore
      }
    }
  };
  return created;
}

function request(
  target: Worker,
  message: Record<string, unknown>,
  transfer: Transferable[] | undefined,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(makeAbortError());
      return;
    }
    const id = nextId++;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = () => {
      if (timer) clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
      pending.delete(id);
    };
    const onAbort = () => {
      finish();
      reject(makeAbortError());
    };
    timer = setTimeout(() => {
      finish();
      reject(makeTimeoutError());
    }, Math.max(1, timeoutMs));
    if (signal) signal.addEventListener("abort", onAbort, { once: true });
    pending.set(id, {
      resolve: (value) => {
        finish();
        resolve(value);
      },
      reject: (error) => {
        finish();
        reject(error);
      },
    });
    try {
      target.postMessage({ ...message, id }, transfer ?? []);
    } catch (error) {
      finish();
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

async function openCache(): Promise<Cache | null> {
  try {
    if (typeof caches !== "undefined") return await caches.open(MAIA_CACHE_NAME);
  } catch {
    // Cache Storage may be unavailable (private mode); the session still runs online.
  }
  return null;
}

async function readCached(url: string, cache: Cache | null): Promise<Uint8Array | null> {
  if (!cache) return null;
  try {
    const hit = await cache.match(url);
    if (hit) return new Uint8Array(await hit.arrayBuffer());
  } catch {
    // treat as a cache miss
  }
  return null;
}

async function fetchAsset(
  url: string,
  cache: Cache | null,
  onBytes: (loaded: number) => void,
): Promise<Uint8Array> {
  const cached = await readCached(url, cache);
  if (cached) {
    onBytes(cached.byteLength);
    return cached;
  }
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Download failed (${response.status}).`);
  }
  let bytes: Uint8Array;
  const reader = response.body && typeof response.body.getReader === "function"
    ? response.body.getReader()
    : null;
  if (reader) {
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        loaded += value.byteLength;
        onBytes(loaded);
      }
    }
    bytes = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } else {
    bytes = new Uint8Array(await response.arrayBuffer());
    onBytes(bytes.byteLength);
  }
  if (bytes.byteLength === 0) throw new Error("Download was empty.");
  if (cache) {
    try {
      const copy = bytes.slice();
      await cache.put(
        url,
        new Response(toArrayBuffer(copy), {
          status: 200,
          headers: {
            "content-type": url.endsWith(".wasm")
              ? "application/wasm"
              : "application/octet-stream",
            "content-length": String(copy.byteLength),
          },
        }),
      );
    } catch {
      // Cache Storage may be full or unavailable; the session still runs online.
    }
  }
  return bytes;
}

/**
 * Downloads (or reuses) the model and wasm into Cache Storage, starts the
 * worker and waits until it is ready. Reports bytes downloaded so the Settings
 * card can show progress. Rejects on download or init failure (Retry).
 */
export function ensureMaiaReady(onProgress?: ProgressHandler): Promise<void> {
  if (worker && readyPromise) return readyPromise;
  if (readyPromise) return readyPromise;
  const run = (async () => {
    if (
      typeof WebAssembly === "undefined" ||
      typeof Worker === "undefined" ||
      typeof fetch !== "function"
    ) {
      throw new Error("This browser cannot run the human-like opponent.");
    }
    const total = MAIA_DOWNLOAD_BYTES;
    let base = 0;
    const report = (within: number) => {
      onProgress?.(Math.min(total, base + within), total);
    };
    const cache = await openCache();
    const model = await fetchAsset(MAIA_MODEL_URL, cache, report);
    base = Math.min(MAIA_MODEL_BYTES, model.byteLength);
    const wasm = await fetchAsset(maiaAssetUrl(MAIA_WASM_PATH), cache, report);
    report(wasm.byteLength);

    disposeWorker();
    const created = spawnWorker();
    worker = created;
    try {
      const modelBuffer = toArrayBuffer(model);
      const wasmBuffer = toArrayBuffer(wasm);
      await request(
        created,
        {
          type: "init",
          model: modelBuffer,
          wasm: wasmBuffer,
          fen: START_FEN,
          elo: PLAY_ON_ELO.human,
        },
        [modelBuffer, wasmBuffer],
        MAIA_INIT_TIMEOUT_MS,
      );
    } catch (error) {
      disposeWorker();
      throw error;
    }
    await writePlayOnHumanDownloaded(true).catch(() => undefined);
    onProgress?.(total, total);
  })();
  const tracked = run.catch((error) => {
    if (readyPromise === tracked) readyPromise = null;
    disposeWorker();
    throw error;
  });
  readyPromise = tracked;
  return tracked;
}

/** True when the download flag is set and both files exist in Cache Storage. */
export function maiaCached(): Promise<boolean> {
  return isMaiaDownloaded();
}

/** Samples one Maia-2 move for the position; caller handles fallback on failure. */
export async function maiaPlayMove(
  fen: string,
  elo: number,
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<string> {
  if (options.signal?.aborted) throw makeAbortError();
  if (!worker) {
    if (!(await readPlayOnHumanDownloaded())) {
      throw new Error("Human-like opponent is not downloaded.");
    }
    await ensureMaiaReady();
  }
  const active = worker;
  if (!active) throw new Error("Human-like opponent is not ready.");
  const response = (await request(
    active,
    { type: "predict", fen, elo },
    undefined,
    options.timeoutMs ?? MAIA_MOVE_TIMEOUT_MS,
    options.signal,
  )) as { uci?: unknown } | null;
  const uci = typeof response?.uci === "string" ? response.uci.trim() : "";
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) {
    throw new Error("Human-like opponent returned no move.");
  }
  return uci;
}

/** Removes the cached model/runtime and clears the downloaded flag. */
export async function removeMaiaDownload(): Promise<void> {
  disposeWorker();
  try {
    if (typeof caches !== "undefined") await caches.delete(MAIA_CACHE_NAME);
  } catch {
    // nothing else to clear
  }
  await writePlayOnHumanDownloaded(false);
}

/** Stops the worker (e.g. leaving the board); cached files stay for next time. */
export function disposeMaia(): void {
  disposeWorker();
}

export const maiaApi: MaiaMoveApi = { maiaPlayMove };
