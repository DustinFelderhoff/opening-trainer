// Applies the plain-language explanations (scripts/lib/readable-text.mjs) to
// the London next tree/patterns and its compact copy. Deterministic and
// idempotent. Keeps node ids, move lists, replies and structure unchanged, and
// moves internal notes (engine/confirm labels) into internal-only fields
// (engine.internalLabel, compact engine `il`, coverage[].confirmInternal).
//
// Pipeline: node scripts/apply-readable-text.mjs && node scripts/promote-london-next.mjs
// Usage:   node scripts/apply-readable-text.mjs [--check]

import { readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Chess } from "chess.js";
import {
  LIMITS,
  PATTERN_TEXT,
  MIDDLEGAME_TEXT,
  FAMILY_TEXT,
  SYSTEM_TEXT,
  SIDE_LESSON_WHY,
  SIDE_LESSON_TITLE,
  JOBOVA,
  POSITION_OVERRIDE,
  EXCEPTION_WHY,
  MOVE_CLAUSE_OVERRIDE,
  PATTERN_CLAUSE,
  ENGINE_LABEL_TEXT,
} from "./lib/readable-text.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LONDON = path.resolve(HERE, "../london");
const NEXT = path.join(LONDON, "next");
const COMPACT = path.join(NEXT, "compact");
const CHECK = process.argv.includes("--check");

const PIECE = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

const ALIGNED = {
  "pat-london-setup": null, // any setup/improvement move
  "pat-bishop-f4": new Set(["Bf4"]),
  "pat-pawn-triangle": new Set(["c3", "e3"]),
  "pat-knights": new Set(["Nf3", "Nc3", "Nd2", "Nbd2", "Nce2", "Ng5"]),
  "pat-bishop-retreat": new Set(["Bg3"]),
  "pat-bishop-d3": new Set(["Bd3"]),
  "pat-castling": new Set(["O-O"]),
  "pat-c5-break": new Set(["c3", "e4"]),
  "pat-loose-piece": null, // captures
  "pat-open-centre": new Set(["c4", "d5", "e4"]),
  "pat-minor-harassment": null,
  "pat-engine-deviation": null,
  "pat-slav-c4": new Set(["c4", "Nc3", "Nd2", "Qa3", "Qb3", "Qc2", "a4", "cxd5"]),
  "pat-fianchetto-g6": null,
};

function plainMovePhrase(fen, san) {
  const c = new Chess(fen);
  const mv = c.move(san);
  if (mv.flags.includes("k")) return "Castle short";
  if (mv.flags.includes("q")) return "Castle long";
  if (mv.captured) return `Take the ${PIECE[mv.captured]} on ${mv.to} with the ${PIECE[mv.piece]}`;
  if (mv.piece === "p") return `Move the pawn to ${mv.to}`;
  return `Move the ${PIECE[mv.piece]} to ${mv.to}`;
}

function plainWhy(node) {
  const key = node.positionKey;
  const over = POSITION_OVERRIDE[key];
  if (over?.why) return over.why;
  if (node.engine?.exception) {
    const fix = EXCEPTION_WHY[node.correct];
    if (!fix) throw new Error(`missing exception why for ${node.id} (${node.correct})`);
    return fix;
  }
  const pattern = node.pattern;
  const text = PATTERN_TEXT[pattern];
  if (!text) throw new Error(`missing pattern text for ${pattern}`);
  const c = new Chess(node.fen);
  const mv = c.move(node.correct);
  const phrase = plainMovePhrase(node.fen, node.correct);
  const isCapture = Boolean(mv.captured);
  const moveClause = MOVE_CLAUSE_OVERRIDE[`${pattern.replace(/^pat-/, "")}|${node.correct}`];
  let clause;
  if (moveClause) clause = moveClause;
  else if (isCapture) {
    clause = pattern === "pat-loose-piece"
      ? PATTERN_CLAUSE[pattern]
      : "take the offered piece or pawn and stay in the London plan.";
  } else if (pattern === "pat-loose-piece") {
    clause = PATTERN_CLAUSE[pattern];
  } else {
    const aligned = ALIGNED[pattern];
    clause = aligned === null || aligned?.has(node.correct)
      ? PATTERN_CLAUSE[pattern]
      : "keep your pieces safe and stay in the London plan.";
  }
  return `${phrase}: ${clause}`;
}

function plainPrompt(node) {
  const over = POSITION_OVERRIDE[node.positionKey];
  if (over?.prompt) return over.prompt;
  if (node.textSource === "authored" && typeof node.prompt === "string" && node.prompt) return node.prompt;
  const text = PATTERN_TEXT[node.pattern];
  if (!text) throw new Error(`missing pattern cue for ${node.pattern}`);
  return text.cue;
}

function cap(value, limit, label) {
  if (typeof value !== "string") throw new Error(`${label}: not a string`);
  if (value.length > limit) throw new Error(`${label}: ${value.length} chars > ${limit}: ${value}`);
  return value;
}

function patchLabel(holder, kind) {
  const old = holder.label;
  if (typeof holder.internalLabel !== "string" && typeof old === "string" && !Object.values(ENGINE_LABEL_TEXT).includes(old)) {
    holder.internalLabel = old;
  }
  if (kind === "exception") holder.label = ENGINE_LABEL_TEXT.exception;
  else if (kind === "londonChoice") holder.label = ENGINE_LABEL_TEXT.londonChoice;
  else holder.label = null;
  if (typeof holder.label === "string") cap(holder.label, LIMITS.engineLabel, "engine label");
  return holder.label;
}

function sideLabel(lossCp) {
  const label = lossCp <= 15
    ? ENGINE_LABEL_TEXT.sideWithin
    : lossCp <= 35
      ? ENGINE_LABEL_TEXT.sidePlayable
      : ENGINE_LABEL_TEXT.sideConfirm;
  return cap(label, LIMITS.engineLabel, "side lesson engine label");
}

function patchPatterns(doc, compact) {
  for (const p of doc.patterns) {
    const t = PATTERN_TEXT[p.id];
    if (!t) continue;
    p.name = cap(t.name, LIMITS.patternField, `${p.id}.name`);
    p.trigger = cap(t.trigger, LIMITS.patternField, `${p.id}.trigger`);
    p.cue = cap(t.cue, LIMITS.prompt, `${p.id}.cue`);
    p.response = cap(t.response, LIMITS.patternField, `${p.id}.response`);
    p.strategy = cap(t.strategy, LIMITS.patternField, `${p.id}.strategy`);
    if (!compact) p.idea = cap(t.idea, LIMITS.idea, `${p.id}.idea`);
  }
}

function patchShared(tree) {
  // families
  for (const f of tree.families ?? []) {
    const t = FAMILY_TEXT[f.id];
    if (!t) continue;
    f.label = cap(t.label, LIMITS.patternField, `family ${f.id}.label`);
    f.note = cap(t.note, LIMITS.patternField, `family ${f.id}.note`);
  }
  // system
  if (tree.system) {
    for (const piece of tree.system.targetPieces ?? []) {
      const note = SYSTEM_TEXT.targetPieces[piece.piece];
      if (note) piece.note = cap(note, LIMITS.patternField, `system.${piece.piece}`);
    }
    if (typeof SYSTEM_TEXT.fallback === "string") tree.system.fallback = cap(SYSTEM_TEXT.fallback, LIMITS.planField, "system.fallback");
  }
  // middlegame plan cards
  for (const plan of tree.middlegameEntry?.plans ?? []) {
    const t = MIDDLEGAME_TEXT[plan.id];
    if (!t) continue;
    for (const field of ["name", "structure", "pieceTargets", "pawnBreaks", "plans", "blackCounterplay"]) {
      if (typeof t[field] === "string") plan[field] = cap(t[field], field === "name" ? LIMITS.planName : LIMITS.planField, `${plan.id}.${field}`);
    }
    const body = `Middlegame plan: ${plan.name}. ${[plan.structure, plan.pieceTargets, plan.pawnBreaks, plan.plans, plan.blackCounterplay].join(" ")}`;
    cap(body, LIMITS.planBody, `${plan.id} rendered body`);
  }
  // side lessons
  for (const s of tree.sideLessons ?? []) {
    if (SIDE_LESSON_TITLE) s.title = cap(SIDE_LESSON_TITLE, LIMITS.sideLessonText, `${s.id}.title`);
    const why = SIDE_LESSON_WHY[s.id];
    if (why) s.why = cap(why, LIMITS.sideLessonText, `${s.id}.why`);
    if (s.engine) patchLabel(s.engine, "side");
  }
  // side families
  for (const f of tree.sideFamilies ?? []) {
    if (f.id !== "jobava-london") continue;
    f.name = cap(JOBOVA.name, LIMITS.familyName, "jobava.name");
    f.plan = cap(JOBOVA.plan, LIMITS.planField, "jobava.plan");
    f.entryWhy = cap(JOBOVA.entryWhy, LIMITS.sideLessonText, "jobava.entryWhy");
    for (const [sid, sn] of Object.entries(f.nodes ?? {})) {
      sn.prompt = cap(JOBOVA.prompt, LIMITS.prompt, `${sid}.prompt`);
      const why = JOBOVA.nodeWhy[sid];
      if (!why) throw new Error(`missing jobava why for ${sid}`);
      sn.why = cap(why, LIMITS.why, `${sid}.why`);
    }
  }
  // coverage internal confirm note moves out of the user-visible confirm field
  for (const c of tree.coverage ?? []) {
    if (typeof c.confirm === "string" && typeof c.confirmInternal !== "string") {
      c.confirmInternal = c.confirm;
      delete c.confirm;
    }
  }
}

async function readJson(file) {
  return JSON.parse(await readFile(file, "utf8"));
}

async function writeJsonAtomic(file, value, compact) {
  const text = `${compact ? JSON.stringify(value) : JSON.stringify(value, null, 2)}\n`;
  if (CHECK) {
    const old = await readFile(file, "utf8");
    if (old !== text) throw new Error(`stale: ${path.relative(LONDON, file)} (run apply-readable-text.mjs)`);
    return;
  }
  const tmp = `${file}.tmp`;
  await writeFile(tmp, text, "utf8");
  await rename(tmp, file);
}

// ---- patterns ----
const nextPatterns = await readJson(path.join(NEXT, "patterns.json"));
const compactPatterns = await readJson(path.join(COMPACT, "patterns.json"));
patchPatterns(nextPatterns, false);
patchPatterns(compactPatterns, true);

// ---- full next tree ----
const nextTree = await readJson(path.join(NEXT, "tree.json"));
patchShared(nextTree);
for (const node of Object.values(nextTree.nodes)) {
  const prompt = cap(plainPrompt(node), LIMITS.prompt, `${node.id}.prompt`);
  const why = cap(plainWhy(node), LIMITS.why, `${node.id}.why`);
  node.prompt = prompt;
  node.why = why;
  if (node.engine?.exception) patchLabel(node.engine, "exception");
  else if (node.engine?.londonChoice) patchLabel(node.engine, "londonChoice");
  else if (node.engine) node.engine.label = null;
}
for (const s of nextTree.sideLessons ?? []) {
  if (s.engine) s.engine.label = sideLabel(s.engine.lossCp ?? 0);
}

// ---- compact tree ----
const compactTree = await readJson(path.join(COMPACT, "tree.json"));
patchShared(compactTree);
for (const [id, cn] of Object.entries(compactTree.nodes)) {
  const full = nextTree.nodes[id];
  if (!full) throw new Error(`compact node ${id} missing in next tree`);
  const oldLabel = cn.e?.lb ?? null;
  if (typeof cn.e?.il !== "string" && typeof oldLabel === "string" && !Object.values(ENGINE_LABEL_TEXT).includes(oldLabel)) {
    cn.e.il = oldLabel;
  }
  if (full.engine?.exception) cn.e.lb = ENGINE_LABEL_TEXT.exception;
  else if (full.engine?.londonChoice) cn.e.lb = ENGINE_LABEL_TEXT.londonChoice;
  else cn.e.lb = null;
  cn.w = full.why;
  if (Object.prototype.hasOwnProperty.call(cn, "pr")) cn.pr = full.prompt;
}
// compact side lesson labels stay in the shared sideLessons array (patched above)
for (const s of compactTree.sideLessons ?? []) {
  if (s.engine) s.engine.label = sideLabel(s.engine.lossCp ?? 0);
}

await writeJsonAtomic(path.join(NEXT, "patterns.json"), nextPatterns, false);
await writeJsonAtomic(path.join(COMPACT, "patterns.json"), compactPatterns, true);
await writeJsonAtomic(path.join(NEXT, "tree.json"), nextTree, false);
await writeJsonAtomic(path.join(COMPACT, "tree.json"), compactTree, true);

console.log(
  CHECK
    ? "[readable] check ok: next + compact match readable-text.mjs"
    : "[readable] applied plain text to next + compact (run promote-london-next.mjs to update live)",
);
