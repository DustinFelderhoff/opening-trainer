// Per-game analyses kept on the phone so the pattern totals can be rebuilt exactly
// after each update. Stored gzip-compressed (browser built-in) in the meta store;
// a plain copy is used where compression is unavailable. Read-only for the pack.
import { getMetaValue, setMetaValue } from "./storage";

const KEY = "coachAnalysesV1";

interface StoredAnalyses {
  v: 1;
  gz: boolean;
  data: Uint8Array;
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream) {
  const writer = stream.writable.getWriter();
  void writer.write(bytes as unknown as BufferSource);
  void writer.close();
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

/** Gzip-compresses text; returns the plain bytes when compression is unavailable. */
export async function packText(text: string): Promise<{ gz: boolean; data: Uint8Array }> {
  const raw = new TextEncoder().encode(text);
  if (typeof CompressionStream === "undefined") return { gz: false, data: raw };
  try {
    return { gz: true, data: await pipe(raw, new CompressionStream("gzip")) };
  } catch {
    return { gz: false, data: raw };
  }
}

export async function unpackText(gz: boolean, data: Uint8Array): Promise<string> {
  if (!gz) return new TextDecoder().decode(data);
  return new TextDecoder().decode(await pipe(data, new DecompressionStream("gzip")));
}

/** The saved per-game analyses; an empty list when none are stored or they cannot be read. */
export async function loadStoredAnalyses(): Promise<any[]> {
  try {
    const stored = (await getMetaValue(KEY)) as StoredAnalyses | undefined;
    if (!stored || stored.v !== 1 || !(stored.data instanceof Uint8Array)) return [];
    const parsed = JSON.parse(await unpackText(stored.gz, stored.data));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveStoredAnalyses(analyses: unknown[]): Promise<void> {
  const packed = await packText(JSON.stringify(analyses));
  const value: StoredAnalyses = { v: 1, gz: packed.gz, data: packed.data };
  await setMetaValue(KEY, value);
}
