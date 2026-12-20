import type { ReviewEntry } from "./types";

// Browser port of the compact binary codecs in work/size/FORMATS.md and
// tools/size/lib/codec.mjs. All inputs/outputs are plain Uint8Array / objects.

class Writer {
  private buf: Uint8Array;
  private len = 0;
  private view: DataView;

  constructor(initial = 1024) {
    this.buf = new Uint8Array(initial);
    this.view = new DataView(this.buf.buffer);
  }

  private ensure(n: number): void {
    if (this.len + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.len + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.len));
    this.buf = next;
    this.view = new DataView(this.buf.buffer);
  }

  u8(v: number): void {
    this.ensure(1);
    this.buf[this.len++] = v & 0xff;
  }

  bytes(b: Uint8Array): void {
    this.ensure(b.length);
    this.buf.set(b, this.len);
    this.len += b.length;
  }

  u16(v: number): void {
    this.ensure(2);
    this.view.setUint16(this.len, v, true);
    this.len += 2;
  }

  u32(v: number): void {
    this.ensure(4);
    this.view.setUint32(this.len, v >>> 0, true);
    this.len += 4;
  }

  f64(v: number): void {
    this.ensure(8);
    this.view.setFloat64(this.len, v, true);
    this.len += 8;
  }

  varint(v: number): void {
    if (!Number.isInteger(v) || v < 0 || !Number.isSafeInteger(v)) {
      throw new Error(`varint requires non-negative safe integer, got ${v}`);
    }
    let n = v;
    if (n < 0x80) {
      this.u8(n);
      return;
    }
    const groups: number[] = [];
    while (n > 0) {
      groups.push(n % 128);
      n = Math.floor(n / 128);
    }
    for (let i = 0; i < groups.length; i += 1) {
      const last = i === groups.length - 1;
      this.u8(last ? groups[i] : groups[i] | 0x80);
    }
  }

  svarint(v: number): void {
    if (!Number.isInteger(v) || !Number.isSafeInteger(v)) {
      throw new Error(`svarint requires safe integer, got ${v}`);
    }
    const z = v >= 0 ? v * 2 : -v * 2 - 1;
    this.varint(z);
  }

  str(s: string): void {
    const b = textEncoder.encode(s);
    this.varint(b.length);
    this.bytes(b);
  }

  finish(): Uint8Array {
    return this.buf.slice(0, this.len);
  }
}

class Reader {
  private buf: Uint8Array;
  private pos = 0;
  private view: DataView;

  constructor(buf: Uint8Array) {
    this.buf = buf;
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  get remaining(): number {
    return this.buf.length - this.pos;
  }

  u8(): number {
    if (this.pos + 1 > this.buf.length) throw new Error("read past end (u8)");
    return this.buf[this.pos++];
  }

  bytes(n: number): Uint8Array {
    if (this.pos + n > this.buf.length) throw new Error("read past end (bytes)");
    const out = this.buf.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }

  u16(): number {
    if (this.pos + 2 > this.buf.length) throw new Error("read past end (u16)");
    const v = this.view.getUint16(this.pos, true);
    this.pos += 2;
    return v;
  }

  u32(): number {
    if (this.pos + 4 > this.buf.length) throw new Error("read past end (u32)");
    const v = this.view.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }

  f64(): number {
    if (this.pos + 8 > this.buf.length) throw new Error("read past end (f64)");
    const v = this.view.getFloat64(this.pos, true);
    this.pos += 8;
    return v;
  }

  varint(): number {
    let result = 0;
    let mul = 1;
    for (;;) {
      const b = this.u8();
      result += (b & 0x7f) * mul;
      if (!(b & 0x80)) break;
      mul *= 128;
      if (mul > Number.MAX_SAFE_INTEGER) throw new Error("varint too large");
    }
    return result;
  }

  svarint(): number {
    const z = this.varint();
    return z % 2 === 0 ? z / 2 : -(z + 1) / 2;
  }

  str(): string {
    const len = this.varint();
    return textDecoder.decode(this.bytes(len));
  }

  expectMagic(magic: string): void {
    const got = asciiText(this.bytes(magic.length));
    if (got !== magic) throw new Error(`bad magic: expected ${magic}, got ${got}`);
  }
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function asciiBytes(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i += 1) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

function asciiText(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return s;
}

function bytesToHex(bytes: Uint8Array): string {
  let result = "";
  for (const b of bytes) result += b.toString(16).padStart(2, "0");
  return result;
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function writeStringTable(w: Writer, list: string[]): void {
  w.varint(list.length);
  for (const s of list) w.str(s);
}

function readStringTable(r: Reader): string[] {
  const count = r.varint();
  const out: string[] = [];
  for (let i = 0; i < count; i += 1) out.push(r.str());
  return out;
}

// --- FEN packing -----------------------------------------------------------

const PIECES = " PNBRQKpnbrqk";
const PIECE_INDEX = new Map([...PIECES].map((c, i) => [c, i] as const));
const CASTLE_CHARS = ["K", "Q", "k", "q"];
const PROMO_CHARS = ["", "n", "b", "r", "q"];
const PROMO_INDEX = new Map(PROMO_CHARS.map((c, i) => [c, i] as const));

function boardFromFen(
  fen: string,
): { squares: Uint8Array; parts: string[] } | null {
  const parts = fen.split(" ");
  if (parts.length < 4) return null;
  const rows = parts[0].split("/");
  if (rows.length !== 8) return null;
  const squares = new Uint8Array(64);
  let sq = 0;
  for (const row of rows) {
    for (const ch of row) {
      if (ch >= "1" && ch <= "8") {
        sq += Number(ch);
      } else {
        const idx = PIECE_INDEX.get(ch);
        if (idx === undefined || idx === 0 || sq >= 64) return null;
        squares[sq++] = idx;
      }
    }
    if (sq % 8 !== 0) return null;
  }
  if (sq !== 64) return null;
  return { squares, parts };
}

function writeFenRaw(w: Writer, fen: string): void {
  const parsed = boardFromFen(fen);
  if (!parsed) throw new Error(`cannot pack FEN: ${fen}`);
  const { squares, parts } = parsed;
  let flags = parts[1] === "b" ? 1 : 0;
  const castle = parts[2];
  if (castle !== "-") {
    for (let i = 0; i < 4; i += 1) {
      if (castle.includes(CASTLE_CHARS[i])) flags |= 1 << (i + 1);
    }
  }
  let epCode = 0;
  if (parts[3] !== "-") {
    const m = /^([a-h])([1-8])$/.exec(parts[3]);
    if (!m) throw new Error(`cannot pack ep square: ${parts[3]}`);
    epCode = 1 + (m[1].charCodeAt(0) - 97) + (Number(m[2]) - 1) * 8;
  }
  const half = Number(parts[4] ?? "0");
  const full = Number(parts[5] ?? "1");
  if (!Number.isInteger(half) || half < 0) throw new Error(`bad halfmove in FEN: ${fen}`);
  if (!Number.isInteger(full) || full < 0) throw new Error(`bad fullmove in FEN: ${fen}`);
  for (let i = 0; i < 64; i += 2) {
    w.u8(squares[i] | (squares[i + 1] << 4));
  }
  w.u8(flags);
  w.u8(epCode);
  w.varint(half);
  w.varint(full);
}

function readFenRaw(r: Reader): string {
  const squares = new Uint8Array(64);
  for (let i = 0; i < 64; i += 2) {
    const b = r.u8();
    squares[i] = b & 0x0f;
    squares[i + 1] = (b >> 4) & 0x0f;
  }
  const flags = r.u8();
  const turn = flags & 1 ? "b" : "w";
  let castle = "";
  for (let i = 0; i < 4; i += 1) {
    if (flags & (1 << (i + 1))) castle += CASTLE_CHARS[i];
  }
  if (!castle) castle = "-";
  const epCode = r.u8();
  let ep = "-";
  if (epCode > 0) {
    const idx = epCode - 1;
    ep = String.fromCharCode(97 + (idx % 8)) + (Math.floor(idx / 8) + 1);
  }
  const half = r.varint();
  const full = r.varint();
  let placement = "";
  for (let rank = 7; rank >= 0; rank -= 1) {
    let empty = 0;
    for (let file = 0; file < 8; file += 1) {
      const p = squares[rank * 8 + file];
      if (p === 0) {
        empty += 1;
      } else {
        if (empty) {
          placement += String(empty);
          empty = 0;
        }
        placement += PIECES[p];
      }
    }
    if (empty) placement += String(empty);
    if (rank > 0) placement += "/";
  }
  return `${placement} ${turn} ${castle} ${ep} ${half} ${full}`;
}

function tryPackFen(fen: string): Uint8Array | null {
  if (typeof fen !== "string" || !fen.includes("/") || !fen.includes(" ")) return null;
  try {
    const tw = new Writer(64);
    writeFenRaw(tw, fen);
    const buf = tw.finish();
    const back = readFenRaw(new Reader(buf));
    return back === fen ? buf : null;
  } catch {
    return null;
  }
}

function squareIndex(sq: string): number {
  return sq.charCodeAt(0) - 97 + (Number(sq[1]) - 1) * 8;
}

function squareName(i: number): string {
  return String.fromCharCode(97 + (i % 8)) + (Math.floor(i / 8) + 1);
}

export function tryPackUci(uci: string): number | null {
  const m = /^([a-h][1-8])([a-h][1-8])([nbrq])?$/.exec(uci);
  if (!m) return null;
  const from = squareIndex(m[1]);
  const to = squareIndex(m[2]);
  const promo = PROMO_INDEX.get(m[3] ?? "");
  if (promo === undefined) return null;
  return from | (to << 6) | (promo << 12);
}

export function unpackUci(code: number): string {
  const from = code & 63;
  const to = (code >> 6) & 63;
  const promo = (code >> 12) & 7;
  return squareName(from) + squareName(to) + (PROMO_CHARS[promo] ?? "");
}

// --- LCJ1 compact JSON -----------------------------------------------------

export const JSON_MAGIC = "LCJ1";

class JsonPacker {
  private w = new Writer(4096);
  private strings = new Map<string, number>();

  private writeString(s: string): void {
    const existing = this.strings.get(s);
    if (existing !== undefined) {
      this.w.u8(6);
      this.w.varint(existing + 1);
      return;
    }
    const fenBuf = tryPackFen(s);
    if (fenBuf) {
      this.w.u8(10);
      this.w.bytes(fenBuf);
      return;
    }
    const uci = tryPackUci(s);
    if (uci !== null) {
      this.w.u8(11);
      this.w.u16(uci);
      return;
    }
    const url = /^https:\/\/www\.chess\.com\/game\/live\/(\d+)$/.exec(s);
    if (url) {
      this.w.u8(12);
      this.w.varint(Number(url[1]));
      return;
    }
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s)) {
      const ms = Date.parse(s);
      if (Number.isFinite(ms) && new Date(ms).toISOString() === s) {
        this.w.u8(13);
        this.w.varint(ms);
        return;
      }
    }
    this.w.u8(6);
    this.w.varint(0);
    this.w.str(s);
    this.strings.set(s, this.strings.size);
  }

  value(v: unknown): void {
    if (v === null) return this.w.u8(0);
    if (v === false) return this.w.u8(1);
    if (v === true) return this.w.u8(2);
    if (typeof v === "number") {
      if (!Number.isFinite(v)) throw new Error("non-finite number in JSON");
      if (Number.isSafeInteger(v)) {
        this.w.u8(3);
        this.w.svarint(v);
        return;
      }
      if (Math.round(v * 10) / 10 === v) {
        this.w.u8(4);
        this.w.svarint(Math.round(v * 10));
        return;
      }
      this.w.u8(5);
      this.w.f64(v);
      return;
    }
    if (typeof v === "string") return this.writeString(v);
    if (Array.isArray(v)) {
      this.w.u8(7);
      this.w.varint(v.length);
      for (const item of v) this.value(item);
      return;
    }
    if (typeof v === "object") {
      const keys = Object.keys(v as Record<string, unknown>);
      this.w.u8(8);
      this.w.varint(keys.length);
      for (const key of keys) {
        this.writeString(key);
        this.value((v as Record<string, unknown>)[key]);
      }
      return;
    }
    throw new Error(`unsupported JSON value type: ${typeof v}`);
  }

  finish(): Uint8Array {
    const body = this.w.finish();
    const out = new Uint8Array(4 + body.length);
    out.set(asciiBytes(JSON_MAGIC), 0);
    out.set(body, 4);
    return out;
  }
}

class JsonUnpacker {
  private r: Reader;
  private strings: string[] = [];

  constructor(buf: Uint8Array) {
    this.r = new Reader(buf);
  }

  private readStringAfterTag(tag: number): string {
    switch (tag) {
      case 10:
        return readFenRaw(this.r);
      case 11:
        return unpackUci(this.r.u16());
      case 12:
        return `https://www.chess.com/game/live/${this.r.varint()}`;
      case 13:
        return new Date(this.r.varint()).toISOString();
      case 6: {
        const ref = this.r.varint();
        if (ref === 0) {
          const s = this.r.str();
          this.strings.push(s);
          return s;
        }
        if (ref - 1 >= this.strings.length) throw new Error("string dict ref out of range");
        return this.strings[ref - 1];
      }
      default:
        throw new Error(`bad string tag ${tag}`);
    }
  }

  value(): unknown {
    const tag = this.r.u8();
    switch (tag) {
      case 0:
        return null;
      case 1:
        return false;
      case 2:
        return true;
      case 3:
        return this.r.svarint();
      case 4:
        return this.r.svarint() / 10;
      case 5:
        return this.r.f64();
      case 6:
      case 10:
      case 11:
      case 12:
      case 13:
        return this.readStringAfterTag(tag);
      case 7: {
        const n = this.r.varint();
        const arr = new Array<unknown>(n);
        for (let i = 0; i < n; i += 1) arr[i] = this.value();
        return arr;
      }
      case 8: {
        const n = this.r.varint();
        const obj: Record<string, unknown> = {};
        for (let i = 0; i < n; i += 1) {
          const k = this.value();
          if (typeof k !== "string") throw new Error("non-string object key");
          obj[k] = this.value();
        }
        return obj;
      }
      default:
        throw new Error(`bad value tag ${tag}`);
    }
  }

  get remaining(): number {
    return this.r.remaining;
  }
}

export function encodeCompactJson(value: unknown): Uint8Array {
  const p = new JsonPacker();
  p.value(value);
  return p.finish();
}

export function decodeCompactJson(buf: Uint8Array): unknown {
  if (asciiText(buf.subarray(0, 4)) !== JSON_MAGIC) throw new Error("bad LCJ1 magic");
  const u = new JsonUnpacker(buf.subarray(4));
  const value = u.value();
  if (u.remaining !== 0) throw new Error(`trailing bytes in LCJ1: ${u.remaining}`);
  return value;
}

// --- Rolling log codecs ----------------------------------------------------

const DAY_MS = 86_400_000;

function dateToDay(s: string): number {
  const ms = Date.parse(`${s}T00:00:00.000Z`);
  if (!Number.isFinite(ms) || ms % DAY_MS !== 0) throw new Error(`bad date ${s}`);
  return ms / DAY_MS;
}

function dayToDate(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function writeUuid(w: Writer, id: string): void {
  if (UUID_RE.test(id)) {
    w.u8(1);
    w.bytes(hexToBytes(id.replace(/-/g, "")));
  } else {
    w.u8(0);
    w.str(id);
  }
}

function readUuid(r: Reader): string {
  const tag = r.u8();
  if (tag === 0) return r.str();
  const hex = bytesToHex(r.bytes(16));
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const REVIEW_MAGIC = "LRV1";
export const REVIEW_EVENT_CAP = 200;

export interface ReviewLineAggregate {
  n: number;
  pass: number;
  fail: number;
  session: number;
  practice: number;
  firstDate: string;
  lastDate: string;
  lastTs: number;
}

export interface ReviewRollingDecoded {
  cap: number;
  totals: {
    count: number;
    passed: number;
    failed: number;
    session: number;
    practice: number;
  };
  byLine: Record<string, ReviewLineAggregate>;
  events: ReviewEntry[];
}

export function encodeReviewRolling(
  reviews: ReviewEntry[],
  { cap = REVIEW_EVENT_CAP }: { cap?: number } = {},
): Uint8Array {
  const lineIds = [...new Set(reviews.map((r) => r.lineId))].sort();
  const lineIdx = new Map(lineIds.map((s, i) => [s, i] as const));
  const byLine = new Map<string, ReviewLineAggregate>();
  let passed = 0;
  let failed = 0;
  let session = 0;
  let practice = 0;
  for (const rv of reviews) {
    const idx = lineIdx.get(rv.lineId);
    if (idx === undefined) throw new Error(`unknown lineId ${rv.lineId}`);
    const day = dateToDay(rv.date);
    let agg = byLine.get(rv.lineId);
    if (!agg) {
      agg = {
        n: 0,
        pass: 0,
        fail: 0,
        session: 0,
        practice: 0,
        firstDate: rv.date,
        lastDate: rv.date,
        lastTs: 0,
      };
      byLine.set(rv.lineId, agg);
    }
    agg.n += 1;
    if (rv.passed) {
      agg.pass += 1;
      passed += 1;
    } else {
      agg.fail += 1;
      failed += 1;
    }
    if (rv.mode === "session") {
      agg.session += 1;
      session += 1;
    } else {
      agg.practice += 1;
      practice += 1;
    }
    if (day < dateToDay(agg.firstDate)) agg.firstDate = rv.date;
    if (day >= dateToDay(agg.lastDate)) {
      agg.lastDate = rv.date;
      const ms = Date.parse(rv.timestamp);
      if (Number.isFinite(ms)) agg.lastTs = ms;
    }
  }
  const events = reviews.slice(-cap);
  const w = new Writer(2048);
  w.bytes(asciiBytes(REVIEW_MAGIC));
  w.u8(1);
  w.varint(cap);
  writeStringTable(w, lineIds);
  const aggKeys = [...byLine.keys()].sort();
  w.varint(aggKeys.length);
  for (const lineId of aggKeys) {
    const a = byLine.get(lineId)!;
    w.varint(lineIdx.get(lineId)!);
    w.varint(a.n);
    w.varint(a.pass);
    w.varint(a.fail);
    w.varint(a.session);
    w.varint(a.practice);
    w.varint(dateToDay(a.firstDate));
    w.varint(dateToDay(a.lastDate));
    w.varint(a.lastTs);
  }
  w.varint(events.length);
  let prevMs = 0;
  for (const ev of events) {
    writeUuid(w, ev.id);
    w.varint(lineIdx.get(ev.lineId)!);
    w.varint(dateToDay(ev.date));
    const ms = Date.parse(ev.timestamp);
    const canonical =
      Number.isFinite(ms) && new Date(ms).toISOString() === ev.timestamp;
    let flags = ev.passed ? 1 : 0;
    if (ev.mode === "session") flags |= 2;
    if (!canonical) flags |= 4;
    w.u8(flags);
    if (canonical) {
      w.svarint(ms - prevMs);
      prevMs = ms;
    } else {
      w.str(ev.timestamp);
    }
  }
  return w.finish();
}

export function decodeReviewRolling(buf: Uint8Array): ReviewRollingDecoded {
  const r = new Reader(buf);
  r.expectMagic(REVIEW_MAGIC);
  const version = r.u8();
  if (version !== 1) throw new Error(`bad review log version ${version}`);
  const cap = r.varint();
  const lineIds = readStringTable(r);
  const aggCount = r.varint();
  const byLine: Record<string, ReviewLineAggregate> = {};
  let passed = 0;
  let failed = 0;
  let session = 0;
  let practice = 0;
  let total = 0;
  for (let i = 0; i < aggCount; i += 1) {
    const lineId = lineIds[r.varint()];
    const a: ReviewLineAggregate = {
      n: r.varint(),
      pass: r.varint(),
      fail: r.varint(),
      session: r.varint(),
      practice: r.varint(),
      firstDate: dayToDate(r.varint()),
      lastDate: dayToDate(r.varint()),
      lastTs: r.varint(),
    };
    byLine[lineId] = a;
    total += a.n;
    passed += a.pass;
    failed += a.fail;
    session += a.session;
    practice += a.practice;
  }
  const evCount = r.varint();
  const events: ReviewEntry[] = new Array(evCount);
  let prevMs = 0;
  for (let i = 0; i < evCount; i += 1) {
    const id = readUuid(r);
    const lineId = lineIds[r.varint()];
    const date = dayToDate(r.varint());
    const flags = r.u8();
    let timestamp: string;
    if (flags & 4) {
      timestamp = r.str();
    } else {
      const ms = prevMs + r.svarint();
      prevMs = ms;
      timestamp = new Date(ms).toISOString();
    }
    events[i] = {
      id,
      lineId,
      date,
      passed: Boolean(flags & 1),
      mode: flags & 2 ? "session" : "practice",
      timestamp,
    };
  }
  if (r.remaining !== 0) throw new Error(`trailing bytes in review log: ${r.remaining}`);
  return {
    cap,
    totals: { count: total, passed, failed, session, practice },
    byLine,
    events,
  };
}

const MISTAKE_MAGIC = "LMS1";
export const MISTAKE_EVENT_CAP = 100;

export interface MistakeEvent {
  t: number;
  k: string;
  m: string;
  f: number;
  u: number;
  l: 0 | 1;
  p: string | null;
}

export interface MistakeRollingDecoded {
  cap: number;
  byMotif: Record<string, { n: number; lastT: number }>;
  byPosition: Record<
    string,
    { n: number; lastT: number; motifs: Record<string, number> }
  >;
  events: MistakeEvent[];
}

function tryPackKey(key: string): Uint8Array | null {
  return typeof key === "string" && /^[0-9a-f]{24}$/.test(key)
    ? hexToBytes(key)
    : null;
}

function writeKey(w: Writer, key: string): void {
  const packed = tryPackKey(key);
  if (packed) {
    w.u8(1);
    w.bytes(packed);
  } else {
    w.u8(0);
    w.str(key);
  }
}

function readKey(r: Reader): string {
  const tag = r.u8();
  return tag === 1 ? bytesToHex(r.bytes(12)) : r.str();
}

export function encodeMistakeRolling(
  events: MistakeEvent[],
  { cap = MISTAKE_EVENT_CAP }: { cap?: number } = {},
): Uint8Array {
  const motifs = [...new Set(events.map((e) => e.m))].sort();
  const motifIdx = new Map(motifs.map((s, i) => [s, i] as const));
  const byMotif = new Map<string, { n: number; lastT: number }>();
  const byPosition = new Map<
    string,
    { n: number; lastT: number; motifs: Map<string, number> }
  >();
  for (const ev of events) {
    let m = byMotif.get(ev.m);
    if (!m) {
      m = { n: 0, lastT: 0 };
      byMotif.set(ev.m, m);
    }
    m.n += 1;
    if (ev.t > m.lastT) m.lastT = ev.t;
    let pos = byPosition.get(ev.k);
    if (!pos) {
      pos = { n: 0, lastT: 0, motifs: new Map() };
      byPosition.set(ev.k, pos);
    }
    pos.n += 1;
    if (ev.t > pos.lastT) pos.lastT = ev.t;
    pos.motifs.set(ev.m, (pos.motifs.get(ev.m) ?? 0) + 1);
  }
  const tail = events.slice(-cap);
  const w = new Writer(1024);
  w.bytes(asciiBytes(MISTAKE_MAGIC));
  w.u8(1);
  w.varint(cap);
  writeStringTable(w, motifs);
  w.varint(byMotif.size);
  for (const motif of [...byMotif.keys()].sort()) {
    const m = byMotif.get(motif)!;
    w.varint(motifIdx.get(motif)!);
    w.varint(m.n);
    w.varint(m.lastT);
  }
  const posKeys = [...byPosition.keys()].sort();
  w.varint(posKeys.length);
  for (const key of posKeys) {
    const p = byPosition.get(key)!;
    writeKey(w, key);
    w.varint(p.n);
    w.varint(p.lastT);
    const motifKeys = [...p.motifs.keys()].sort();
    w.varint(motifKeys.length);
    for (const m of motifKeys) {
      w.varint(motifIdx.get(m)!);
      w.varint(p.motifs.get(m)!);
    }
  }
  w.varint(tail.length);
  let prevT = 0;
  for (const ev of tail) {
    w.svarint(ev.t - prevT);
    prevT = ev.t;
    writeKey(w, ev.k);
    w.varint(motifIdx.get(ev.m)!);
    w.u8(ev.f);
    w.u8(ev.u);
    let flags = ev.l ? 1 : 0;
    if (ev.p != null) flags |= 2;
    w.u8(flags);
    if (ev.p != null) w.str(ev.p);
  }
  return w.finish();
}

export function decodeMistakeRolling(buf: Uint8Array): MistakeRollingDecoded {
  const r = new Reader(buf);
  r.expectMagic(MISTAKE_MAGIC);
  const version = r.u8();
  if (version !== 1) throw new Error(`bad mistake log version ${version}`);
  const cap = r.varint();
  const motifs = readStringTable(r);
  const byMotif: Record<string, { n: number; lastT: number }> = {};
  const motifCount = r.varint();
  for (let i = 0; i < motifCount; i += 1) {
    const motif = motifs[r.varint()];
    byMotif[motif] = { n: r.varint(), lastT: r.varint() };
  }
  const byPosition: MistakeRollingDecoded["byPosition"] = {};
  const posCount = r.varint();
  for (let i = 0; i < posCount; i += 1) {
    const key = readKey(r);
    const n = r.varint();
    const lastT = r.varint();
    const mc = r.varint();
    const motifCounts: Record<string, number> = {};
    for (let j = 0; j < mc; j += 1) {
      motifCounts[motifs[r.varint()]] = r.varint();
    }
    byPosition[key] = { n, lastT, motifs: motifCounts };
  }
  const evCount = r.varint();
  const events: MistakeEvent[] = new Array(evCount);
  let prevT = 0;
  for (let i = 0; i < evCount; i += 1) {
    const t = prevT + r.svarint();
    prevT = t;
    const k = readKey(r);
    const m = motifs[r.varint()];
    const f = r.u8();
    const u = r.u8();
    const flags = r.u8();
    const p = flags & 2 ? r.str() : null;
    events[i] = { t, k, m, f, u, l: flags & 1 ? 1 : 0, p };
  }
  if (r.remaining !== 0) throw new Error(`trailing bytes in mistake log: ${r.remaining}`);
  return { cap, byMotif, byPosition, events };
}

const ATTEMPT_MAGIC = "LAT1";
export const ATTEMPT_EVENT_CAP = 100;

export interface AttemptEvent {
  t: number;
  id: string;
  rating: number;
  focus: string;
  solved: boolean;
  firstTry: boolean;
  attempts: number;
  xp: number;
}

export interface AttemptRollingDecoded {
  cap: number;
  byPuzzle: Record<
    string,
    {
      n: number;
      solved: number;
      firstTry: number;
      lastT: number;
      rating: number;
      focus: string;
      xp: number;
    }
  >;
  events: AttemptEvent[];
}

export function encodeAttemptRolling(
  events: AttemptEvent[],
  { cap = ATTEMPT_EVENT_CAP }: { cap?: number } = {},
): Uint8Array {
  const ids = [...new Set(events.map((e) => e.id))].sort();
  const idIdx = new Map(ids.map((s, i) => [s, i] as const));
  const focusTable = [...new Set(events.map((e) => e.focus))].sort();
  const focusIdx = new Map(focusTable.map((s, i) => [s, i] as const));
  const byPuzzle = new Map<
    string,
    {
      n: number;
      solved: number;
      firstTry: number;
      lastT: number;
      rating: number;
      focus: string;
      xp: number;
    }
  >();
  for (const ev of events) {
    let a = byPuzzle.get(ev.id);
    if (!a) {
      a = {
        n: 0,
        solved: 0,
        firstTry: 0,
        lastT: 0,
        rating: ev.rating,
        focus: ev.focus,
        xp: 0,
      };
      byPuzzle.set(ev.id, a);
    }
    a.n += 1;
    if (ev.solved) a.solved += 1;
    if (ev.firstTry) a.firstTry += 1;
    if (ev.t > a.lastT) a.lastT = ev.t;
    a.rating = ev.rating;
    a.focus = ev.focus;
    a.xp += ev.xp ?? 0;
  }
  const tail = events.slice(-cap);
  const w = new Writer(1024);
  w.bytes(asciiBytes(ATTEMPT_MAGIC));
  w.u8(1);
  w.varint(cap);
  writeStringTable(w, ids);
  writeStringTable(w, focusTable);
  w.varint(byPuzzle.size);
  for (const id of [...byPuzzle.keys()].sort()) {
    const a = byPuzzle.get(id)!;
    w.varint(idIdx.get(id)!);
    w.varint(a.n);
    w.varint(a.solved);
    w.varint(a.firstTry);
    w.varint(a.lastT);
    w.varint(a.rating);
    w.varint(focusIdx.get(a.focus)!);
    w.varint(a.xp);
  }
  w.varint(tail.length);
  let prevT = 0;
  for (const ev of tail) {
    w.svarint(ev.t - prevT);
    prevT = ev.t;
    w.varint(idIdx.get(ev.id)!);
    w.varint(ev.rating);
    w.varint(focusIdx.get(ev.focus)!);
    let flags = 0;
    if (ev.solved) flags |= 1;
    if (ev.firstTry) flags |= 2;
    w.u8(flags);
    w.varint(ev.attempts);
    w.varint(ev.xp ?? 0);
  }
  return w.finish();
}

export function decodeAttemptRolling(buf: Uint8Array): AttemptRollingDecoded {
  const r = new Reader(buf);
  r.expectMagic(ATTEMPT_MAGIC);
  const version = r.u8();
  if (version !== 1) throw new Error(`bad attempt log version ${version}`);
  const cap = r.varint();
  const ids = readStringTable(r);
  const focusTable = readStringTable(r);
  const aggCount = r.varint();
  const byPuzzle: AttemptRollingDecoded["byPuzzle"] = {};
  for (let i = 0; i < aggCount; i += 1) {
    const id = ids[r.varint()];
    byPuzzle[id] = {
      n: r.varint(),
      solved: r.varint(),
      firstTry: r.varint(),
      lastT: r.varint(),
      rating: r.varint(),
      focus: focusTable[r.varint()],
      xp: r.varint(),
    };
  }
  const evCount = r.varint();
  const events: AttemptEvent[] = new Array(evCount);
  let prevT = 0;
  for (let i = 0; i < evCount; i += 1) {
    const t = prevT + r.svarint();
    prevT = t;
    const id = ids[r.varint()];
    const rating = r.varint();
    const focus = focusTable[r.varint()];
    const flags = r.u8();
    const attempts = r.varint();
    const xp = r.varint();
    events[i] = {
      t,
      id,
      rating,
      focus,
      solved: Boolean(flags & 1),
      firstTry: Boolean(flags & 2),
      attempts,
      xp,
    };
  }
  if (r.remaining !== 0) throw new Error(`trailing bytes in attempt log: ${r.remaining}`);
  return { cap, byPuzzle, events };
}

/** Deterministic 96-bit position key (24 lowercase hex chars) for a FEN. */
export function positionKey(fen: string): string {
  const parsed = boardFromFen(fen);
  if (!parsed) throw new Error(`invalid FEN for positionKey: ${fen}`);
  const tw = new Writer(64);
  writeFenRaw(tw, fen);
  const b = tw.finish();
  const out = new Uint8Array(12);
  const mask = 0xffffffffffffn;
  const prime = 0x100000001b3n;
  for (let pass = 0; pass < 2; pass += 1) {
    let h = pass === 0 ? 0xcbf29ce484222325n : 0x84222325cbf29ce4n;
    for (const byte of b) {
      h ^= BigInt(byte);
      h = (h * prime) & mask;
      h = (h ^ BigInt(pass + 1)) & mask;
    }
    let v = h;
    for (let i = 0; i < 6; i += 1) {
      out[pass * 6 + i] = Number(v & 0xffn);
      v >>= 8n;
    }
  }
  return bytesToHex(out);
}
