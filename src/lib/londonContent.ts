import { LEGACY_LONDON_CACHE_NAMES, LONDON_CACHE_NAME } from "./londonCache";
import { LONDON_SPEC, contentBase, type OpeningSpec } from "./openingSpec";
import {
  LONDON_COMPACT_FORMAT,
  LONDON_PAYLOAD_SCHEMA,
  decodeLondonCompact,
} from "./londonCompact";

export interface LondonEngineLine {
  engine: string;
  depth: number;
  multiPv?: number;
  toleranceCp?: number;
  hardCapCp?: number;
  bestMove: string;
  bestMoveUci?: string;
  bestCp: number;
  playedCp: number;
  lossCp: number;
  pass?: boolean;
  withinHardCap?: boolean;
  chosenIsEngineBest?: boolean;
  chosenBy?: string;
  londonChoice?: boolean;
  exception?: boolean;
  label?: string | null;
  rootCommitment?: boolean;
  londonMove?: string;
  londonMoveCp?: number;
  londonMoveLossCp?: number;
}

export interface LondonAlternative {
  san: string;
  uci: string;
  evalCp: number;
  lossCp: number;
}

export interface LondonReply {
  san: string;
  child: string;
}

export interface LondonAlias {
  path?: string[];
  lastBlackMove?: string | null;
  fromId?: string;
}

/** Replies after another Lichess line move; each leads to a position in its own subtree. */
export interface LondonAlternateBranch {
  san: string;
  replies: LondonReply[];
}

export interface LondonNode {
  id: string;
  family: string | null;
  families: string[];
  parent: string | null;
  path: string[];
  lastBlackMove: string | null;
  positionKey: string;
  fen: string;
  correct: string;
  correctUci: string;
  plan: string;
  pattern: string;
  prompt: string;
  why: string;
  textSource: "authored" | "engine";
  chosenBy:
    | "engine"
    | "london-book"
    | "repertoire-root"
    | "london-choice"
    | "confirm-exception"
    | "side-lesson";
  engine: LondonEngineLine;
  alternatives: LondonAlternative[];
  /** Other moves the Lichess lines make here; accepted as correct. */
  lineAlternatives?: string[];
  /** Expanded continuations for qualifying alternatives; absent when the lines stop here. */
  alternateBranches?: LondonAlternateBranch[];
  /** True for positions reached only through an alternative line move ("Other lines"). */
  alt?: boolean;
  replies: LondonReply[];
  terminal: boolean;
  middlegamePlan?: string;
  aliases: LondonAlias[];
}

export interface LondonFamily {
  id: string;
  firstMove: string;
  label: string;
  note: string;
  rootNode: string;
  teachingOrder: number;
  ownCount: number;
  nodeCount: number;
  nodes: string[];
}

export interface LondonTeachingOrderEntry {
  id: string;
  firstMove: string;
  ownCount: number;
  genericWeight: number;
  authoredIndex: number;
  order: number;
}

export interface LondonLegacyLine {
  lineId: string;
  name: string;
  eco?: string;
  moves: string[];
  mappedTo: string;
  matchedPlies: number;
  legacyPlies: number;
  relation: string;
  referenceOnly: boolean;
}

export interface LondonSideLesson {
  id: string;
  variationId: string;
  title?: string;
  attachNode: string;
  sharedPosition?: string;
  sharedMainMove?: string;
  alternativeMove: string;
  alternativeUci?: string;
  moves?: string[];
  tailAfterAlternative?: string[];
  why?: string;
  engine?: Record<string, unknown>;
  sideLessonOnly?: boolean;
}

export interface LondonSideNode {
  id: string;
  parent: string | null;
  path: string[];
  correct: string;
  correctUci?: string;
  prompt?: string;
  why?: string;
  fen?: string;
  engine?: Record<string, unknown>;
  replies?: Array<{ san: string; child: string }>;
}

export interface LondonSideFamily {
  id: string;
  name?: string;
  parentNode: string;
  entryMove: string;
  entryWhy?: string;
  rootSideNode: string;
  nodes: Record<string, LondonSideNode>;
}

export interface LondonMiddlegamePlan {
  id: string;
  name: string;
  structure: string;
  pieceTargets: string;
  pawnBreaks: string;
  plans: string;
  blackCounterplay: string;
  patternIds: string[];
}

export interface LondonTree {
  schema: 2;
  format?: string;
  contentId: string;
  title: string;
  source: string;
  licence: string;
  generator: string;
  generatedAt: string;
  engine: {
    engine: string;
    depthEarly: number;
    depthLate: number;
    multiPv: number;
    toleranceCp: number;
    [key: string]: unknown;
  };
  counts: Record<string, number>;
  rootDecision: Record<string, unknown>;
  system: Record<string, unknown>;
  teachingOrder: {
    families: LondonTeachingOrderEntry[];
    [key: string]: unknown;
  };
  legacyPolicy: string;
  root: string;
  patternsFile: string;
  families: LondonFamily[];
  nodes: Record<string, LondonNode>;
  legacyLines: LondonLegacyLine[];
  sideLessons?: LondonSideLesson[];
  sideFamilies?: LondonSideFamily[];
  coverage?: Array<Record<string, unknown>>;
  idDiff?: Record<string, unknown>;
  middlegameEntry?: {
    plans?: LondonMiddlegamePlan[];
    [key: string]: unknown;
  };
}

export interface LondonPattern {
  id: string;
  name: string;
  trigger: string;
  cue: string;
  response: string;
  idea?: string | null;
  strategy: string;
  exampleNode: string;
  miniFen: string;
  nodeCount: number;
  nodeIds: string[];
}

export interface LondonPatterns {
  schema: 2;
  contentId: string;
  title: string;
  source: string;
  licence: string;
  generator: string;
  generatedAt: string;
  treeFile: string;
  counts: Record<string, number>;
  patterns: LondonPattern[];
}

export interface LondonContent {
  tree: LondonTree;
  patterns: LondonPatterns;
}

export interface LondonContentSuccess {
  ok: true;
  content: LondonContent;
}

export interface LondonContentFailure {
  ok: false;
  offline: boolean;
  message: string;
}

export type LondonContentResult = LondonContentSuccess | LondonContentFailure;

export { LONDON_CACHE_NAME } from "./londonCache";
export const LONDON_BASE_PATH = "content/london/";
export const LONDON_OFFLINE_MESSAGE =
  "London needs one online visit first — connect and tap Retry.";
export const LONDON_INVALID_MESSAGE =
  "London content is unavailable or invalid. Tap Retry.";
export const LONDON_UNAVAILABLE_MESSAGE =
  "London content needs one online visit first.";

interface LoadMessages {
  offline: string;
  invalid: string;
  unavailable: string;
}

function messagesFor(spec: OpeningSpec): LoadMessages {
  if (spec.id === LONDON_SPEC.id) {
    return {
      offline: LONDON_OFFLINE_MESSAGE,
      invalid: LONDON_INVALID_MESSAGE,
      unavailable: LONDON_UNAVAILABLE_MESSAGE,
    };
  }
  return {
    offline: `${spec.title} needs one online visit first — connect and tap Retry.`,
    invalid: `${spec.title} content is unavailable or invalid. Tap Retry.`,
    unavailable: `${spec.title} content needs one online visit first.`,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isValidEngine(value: unknown): value is LondonEngineLine {
  return (
    isRecord(value) &&
    isString(value.engine) &&
    isFiniteNumber(value.depth) &&
    isString(value.bestMove) &&
    isFiniteNumber(value.bestCp) &&
    isFiniteNumber(value.playedCp) &&
    isFiniteNumber(value.lossCp)
  );
}

function isValidNode(
  id: string,
  value: unknown,
  nodes: Record<string, unknown>,
): value is LondonNode {
  if (!isRecord(value)) return false;
  if (value.id !== id) return false;
  if (!isStringArray(value.path)) return false;
  if (value.lastBlackMove !== null && !isString(value.lastBlackMove)) return false;
  if (!isString(value.positionKey) || !isString(value.fen)) return false;
  if (!isString(value.correct) || !isString(value.correctUci)) return false;
  if (!isString(value.plan) || !isString(value.pattern)) return false;
  if (!isString(value.prompt) || !isString(value.why)) return false;
  if (value.textSource !== "authored" && value.textSource !== "engine") return false;
  if (
    value.chosenBy !== "engine" &&
    value.chosenBy !== "london-book" &&
    value.chosenBy !== "repertoire-root" &&
    value.chosenBy !== "london-choice" &&
    value.chosenBy !== "confirm-exception" &&
    value.chosenBy !== "side-lesson"
  ) {
    return false;
  }
  if (!isValidEngine(value.engine)) return false;
  if (
    !Array.isArray(value.alternatives) ||
    !value.alternatives.every(
      (alt) =>
        isRecord(alt) &&
        isString(alt.san) &&
        isString(alt.uci) &&
        isFiniteNumber(alt.evalCp) &&
        isFiniteNumber(alt.lossCp),
    )
  ) {
    return false;
  }
  if (
    !Array.isArray(value.replies) ||
    !value.replies.every(
      (reply) =>
        isRecord(reply) &&
        isString(reply.san) &&
        isString(reply.child) &&
        isRecord(nodes[reply.child]),
    )
  ) {
    return false;
  }
  if (value.alt !== undefined && typeof value.alt !== "boolean") return false;
  if (value.alternateBranches !== undefined) {
    if (
      !Array.isArray(value.alternateBranches) ||
      !value.alternateBranches.every(
        (branch) =>
          isRecord(branch) &&
          isString(branch.san) &&
          Array.isArray(branch.replies) &&
          branch.replies.every(
            (reply) =>
              isRecord(reply) &&
              isString(reply.san) &&
              isString(reply.child) &&
              isRecord(nodes[reply.child]),
          ),
      )
    ) {
      return false;
    }
  }
  if (typeof value.terminal !== "boolean") return false;
  if (value.family !== null && !isString(value.family)) return false;
  if (!isStringArray(value.families)) return false;
  if (value.parent !== null && !isString(value.parent)) return false;
  return Array.isArray(value.aliases);
}

function isValidFamily(
  value: unknown,
  nodes: Record<string, unknown>,
): value is LondonFamily {
  if (!isRecord(value)) return false;
  if (!isString(value.id) || !isString(value.firstMove)) return false;
  if (!isString(value.label) || !isString(value.note)) return false;
  if (!isString(value.rootNode) || !isRecord(nodes[value.rootNode])) return false;
  if (!isFiniteNumber(value.teachingOrder)) return false;
  if (!isFiniteNumber(value.ownCount)) return false;
  if (!isFiniteNumber(value.nodeCount) || !isStringArray(value.nodes)) return false;
  return value.nodes.every((id) => isRecord(nodes[id]));
}

function isValidLegacyLine(value: unknown, nodes: Record<string, unknown>): boolean {
  if (!isRecord(value)) return false;
  if (!isString(value.lineId) || !isString(value.name)) return false;
  if (value.eco !== undefined && !isString(value.eco)) return false;
  if (!isStringArray(value.moves)) return false;
  if (!isString(value.mappedTo) || !isRecord(nodes[value.mappedTo])) return false;
  if (!isFiniteNumber(value.matchedPlies) || !isFiniteNumber(value.legacyPlies)) return false;
  return isString(value.relation);
}

function parseTree(raw: unknown): LondonTree | null {
  if (!isRecord(raw) || raw.schema !== LONDON_PAYLOAD_SCHEMA) return null;
  if (raw.patternsFile !== "patterns.json") return null;
  if (!isString(raw.root) || !isRecord(raw.nodes)) return null;
  const nodes = raw.nodes;
  if (!isRecord(nodes[raw.root])) return null;
  for (const [id, node] of Object.entries(nodes)) {
    if (!isValidNode(id, node, nodes)) return null;
  }
  if (!Array.isArray(raw.families) || !raw.families.every((f) => isValidFamily(f, nodes))) {
    return null;
  }
  if (
    !Array.isArray(raw.legacyLines) ||
    !raw.legacyLines.every((line) => isValidLegacyLine(line, nodes))
  ) {
    return null;
  }
  if (!isRecord(raw.teachingOrder) || !Array.isArray(raw.teachingOrder.families)) {
    return null;
  }
  if (
    !raw.teachingOrder.families.every(
      (entry) =>
        isRecord(entry) &&
        isString(entry.id) &&
        isString(entry.firstMove) &&
        isFiniteNumber(entry.ownCount) &&
        isFiniteNumber(entry.order),
    )
  ) {
    return null;
  }
  if (!isString(raw.source) || !isString(raw.generatedAt)) return null;
  return raw as unknown as LondonTree;
}

function parsePatterns(raw: unknown): LondonPatterns | null {
  if (!isRecord(raw) || raw.schema !== LONDON_PAYLOAD_SCHEMA) return null;
  if (raw.treeFile !== "tree.json") return null;
  if (!Array.isArray(raw.patterns) || raw.patterns.length === 0) return null;
  for (const pattern of raw.patterns) {
    if (!isRecord(pattern)) return null;
    if (
      !isString(pattern.id) ||
      !isString(pattern.name) ||
      !isString(pattern.trigger) ||
      !isString(pattern.cue) ||
      !isString(pattern.response) ||
      !isString(pattern.strategy) ||
      !isString(pattern.miniFen) ||
      !isString(pattern.exampleNode) ||
      !isFiniteNumber(pattern.nodeCount) ||
      !isStringArray(pattern.nodeIds)
    ) {
      return null;
    }
  }
  return raw as unknown as LondonPatterns;
}

/** Validates the tree + patterns pair (summary schema check) and returns null on failure. */
export function parseLondonContent(
  rawTree: unknown,
  rawPatterns: unknown,
): LondonContent | null {
  if (
    isRecord(rawTree) &&
    isRecord(rawPatterns) &&
    rawTree.format === LONDON_COMPACT_FORMAT &&
    rawPatterns.format === LONDON_COMPACT_FORMAT
  ) {
    const decoded = decodeLondonCompact(rawTree, rawPatterns);
    return decoded ? parseLondonContent(decoded.tree, decoded.patterns) : null;
  }
  const tree = parseTree(rawTree);
  const patterns = parsePatterns(rawPatterns);
  if (!tree || !patterns) return null;
  const patternIds = new Set(patterns.patterns.map((pattern) => pattern.id));
  if (patternIds.size !== patterns.patterns.length) return null;
  for (const pattern of patterns.patterns) {
    if (pattern.exampleNode && !tree.nodes[pattern.exampleNode]) return null;
    if (pattern.nodeIds.some((id) => !tree.nodes[id])) return null;
    if (pattern.nodeCount !== pattern.nodeIds.length) return null;
  }
  const used = new Set<string>();
  for (const node of Object.values(tree.nodes)) {
    if (!patternIds.has(node.pattern)) return null;
    used.add(node.pattern);
  }
  if (used.size !== patternIds.size) return null;
  return { tree, patterns };
}

function resolveUrl(path: string, baseHref?: string): string {
  return baseHref ? new URL(path, baseHref).href : path;
}

interface FetchResult {
  data?: unknown;
  cacheable?: { url: string; response: Response };
  hadResponse: boolean;
  fromCache?: boolean;
}

async function fetchJson(url: string, cache: Cache | null): Promise<FetchResult> {
  if (cache) {
    try {
      const hit = await cache.match(url);
      if (hit) {
        try {
          return { data: await hit.json(), hadResponse: true, fromCache: true };
        } catch {
          // Corrupt cache entry: fall through to fetch.
        }
      }
    } catch {
      // Cache read failure: fall through to fetch.
    }
  }
  let response: Response;
  try {
    response = await fetch(url);
  } catch {
    return { hadResponse: false };
  }
  if (!response.ok) {
    return { hadResponse: true };
  }
  let copy: Response | null = null;
  try {
    copy = response.clone();
  } catch {
    copy = null;
  }
  try {
    const data: unknown = await response.json();
    return {
      data,
      hadResponse: true,
      ...(copy ? { cacheable: { url, response: copy } } : {}),
    };
  } catch {
    return { hadResponse: true };
  }
}

interface LoadedFile {
  data: unknown;
  cacheable?: { url: string; response: Response };
  fromCache?: boolean;
}

async function loadFile(
  name: "tree" | "patterns",
  cache: Cache | null,
  base: string,
  baseHref?: string,
  skipCache = false,
): Promise<{ file: LoadedFile | null; hadResponse: boolean }> {
  const result = await fetchJson(
    resolveUrl(`${base}${name}`, baseHref),
    skipCache ? null : cache,
  );
  if (result.data === undefined) {
    return { file: null, hadResponse: result.hadResponse };
  }
  return {
    file: {
      data: result.data,
      ...(result.fromCache ? { fromCache: true } : {}),
      ...(result.cacheable ? { cacheable: result.cacheable } : {}),
    },
    hadResponse: result.hadResponse,
  };
}

let legacyCacheCleared = false;

async function openLondonCache(): Promise<Cache | null> {
  try {
    if (typeof caches === "undefined") return null;
    if (!legacyCacheCleared) {
      legacyCacheCleared = true;
      for (const name of LEGACY_LONDON_CACHE_NAMES) {
        try {
          await caches.delete(name);
        } catch {
          // Best-effort removal of the pre-promotion cache bucket.
        }
      }
    }
    return await caches.open(LONDON_CACHE_NAME);
  } catch {
    return null;
  }
}

const memory = new Map<string, Promise<LondonContentResult>>();
let warned = false;

function warnOnce(message: string): void {
  if (warned) return;
  warned = true;
  console.warn(`London content: ${message}`);
}

async function purgeLondonCache(cache: Cache | null, base: string, baseHref?: string) {
  if (!cache) return;
  for (const name of ["tree.json", "tree", "patterns.json", "patterns"]) {
    try {
      await cache.delete(resolveUrl(`${base}${name}`, baseHref));
    } catch {
      // Best-effort cleanup of a corrupted cache entry.
    }
  }
}

async function doLoad(baseHref: string | undefined, spec: OpeningSpec): Promise<LondonContentResult> {
  const base = contentBase(spec);
  const messages = messagesFor(spec);
  const cache = await openLondonCache();
  let [treeResult, patternsResult] = await Promise.all([
    loadFile("tree", cache, base, baseHref),
    loadFile("patterns", cache, base, baseHref),
  ]);
  if (!treeResult.file || !patternsResult.file) {
    const offline = !treeResult.hadResponse || !patternsResult.hadResponse;
    const message = offline ? messages.offline : messages.unavailable;
    warnOnce(message);
    return { ok: false, offline, message };
  }
  let content = parseLondonContent(treeResult.file.data, patternsResult.file.data);
  if (!content && (treeResult.file.fromCache || patternsResult.file.fromCache)) {
    await purgeLondonCache(cache, base, baseHref);
    [treeResult, patternsResult] = await Promise.all([
      loadFile("tree", cache, base, baseHref, true),
      loadFile("patterns", cache, base, baseHref, true),
    ]);
    if (treeResult.file && patternsResult.file) {
      content = parseLondonContent(treeResult.file.data, patternsResult.file.data);
    }
  }
  if (!content || !treeResult.file || !patternsResult.file) {
    await purgeLondonCache(cache, base, baseHref);
    warnOnce(messages.invalid);
    return { ok: false, offline: false, message: messages.invalid };
  }
  if (cache) {
    for (const file of [treeResult.file, patternsResult.file]) {
      if (!file.cacheable) continue;
      try {
        await cache.put(file.cacheable.url, file.cacheable.response);
      } catch {
        // Cache Storage may be unavailable; data is still valid in memory.
      }
    }
  }
  return { ok: true, content };
}

/** Loads and validates one opening's tree + patterns (London by default), cache-first and memoised per session. */
export function loadLondonContent(
  baseHref?: string,
  spec: OpeningSpec = LONDON_SPEC,
): Promise<LondonContentResult> {
  const key = spec.id === LONDON_SPEC.id ? (baseHref ?? "") : `${spec.id}|${baseHref ?? ""}`;
  const existing = memory.get(key);
  if (existing) return existing;
  const messages = messagesFor(spec);
  const promise = Promise.resolve()
    .then(() => doLoad(baseHref, spec))
    .catch(() => {
      warnOnce(messages.offline);
      return {
        ok: false,
        offline: true,
        message: messages.offline,
      } satisfies LondonContentResult;
    })
    .then((result) => {
      if (!result.ok) memory.delete(key);
      return result;
    });
  promise.catch(() => {
    memory.delete(key);
  });
  memory.set(key, promise);
  return promise;
}

export function clearLondonContentCacheForTests(): void {
  memory.clear();
  warned = false;
  legacyCacheCleared = false;
}
