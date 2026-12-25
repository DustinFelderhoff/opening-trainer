// Token-free content check for user-visible explanations (Track D, Release 1).
// Fails (exit 1) when any user-visible content field:
//   - mentions internal/engine wording: [CONFIRM, engine, Stockfish, centipawn,
//     cp, depth, book or evaluation wording, or
//   - exceeds its plain-language length cap:
//       160 chars: node why / prompt / idea / lesson reason
//       220 chars: pattern fields, plan card fields, side lesson text, checkpoint text
//
// Internal fields (source, licence, engine.* evidence other than the displayed
// label, coverage[].confirmInternal, count tables) are NOT user-visible and are
// not scanned; the internal notes stay in those fields.
//
// Usage: node scripts/check-readable.mjs   (from app/content)

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");

const CAP_SHORT = 160; // node why / prompt / idea / lesson reason
const CAP_LONG = 220; // pattern fields, plan cards, side lesson text, checkpoints

const BANNED = [
  ["[CONFIRM", /\[CONFIRM/i],
  ["engine", /engine/i],
  ["Stockfish", /stockfish/i],
  ["centipawn", /centipawn/i],
  ["cp", /\bcp\b/i],
  [" cp", / cp\b/i],
  ["depth", /depth/i],
  ["book", /\bbook\b/i],
  ["evaluation", /\beval/i],
];

const errors = [];
let checked = 0;
const maxByKind = new Map();

function check(value, where, cap) {
  if (typeof value !== "string" || !value.trim()) {
    errors.push(`${where}: missing/empty user-visible text`);
    return;
  }
  checked += 1;
  maxByKind.set(cap, Math.max(maxByKind.get(cap) ?? 0, value.length));
  for (const [name, re] of BANNED) {
    if (re.test(value)) errors.push(`${where}: contains banned wording "${name}": ${JSON.stringify(value)}`);
  }
  if (value.length > cap) errors.push(`${where}: ${value.length} chars > ${cap} cap: ${JSON.stringify(value)}`);
  if (/[\r\n]/.test(value)) errors.push(`${where}: must be a single line`);
}

function checkTree(tree, label) {
  for (const [id, node] of Object.entries(tree.nodes ?? {})) {
    const why = node.why ?? node.w;
    const prompt = node.prompt ?? node.pr;
    const badge = node.engine?.label ?? node.e?.lb;
    check(why, `${label}.nodes.${id}.why`, CAP_SHORT);
    if (typeof prompt === "string" && prompt) check(prompt, `${label}.nodes.${id}.prompt`, CAP_SHORT);
    if (typeof badge === "string") check(badge, `${label}.nodes.${id}.engine.label`, CAP_SHORT);
    if (node.e && typeof node.e.il === "string" && !/^(\[CONFIRM|London choice)/.test(node.e.il)) {
      errors.push(`${label}.nodes.${id}.engine.internalLabel: expected internal [CONFIRM]/London choice note`);
    }
    if (node.engine && typeof node.engine.internalLabel === "string" && !/^(\[CONFIRM|London choice)/.test(node.engine.internalLabel)) {
      errors.push(`${label}.nodes.${id}.engine.internalLabel: expected internal [CONFIRM]/London choice note`);
    }
  }
  for (const f of tree.families ?? []) {
    check(f.label, `${label}.families.${f.id}.label`, CAP_LONG);
    check(f.note, `${label}.families.${f.id}.note`, CAP_LONG);
  }
  for (const piece of tree.system?.targetPieces ?? []) {
    check(piece.note, `${label}.system.${piece.piece}.note`, CAP_LONG);
  }
  if (typeof tree.system?.fallback === "string") check(tree.system.fallback, `${label}.system.fallback`, CAP_LONG);
  for (const plan of tree.middlegameEntry?.plans ?? []) {
    for (const field of ["name", "structure", "pieceTargets", "pawnBreaks", "plans", "blackCounterplay"]) {
      if (typeof plan[field] === "string") check(plan[field], `${label}.middlegame.plans.${plan.id}.${field}`, CAP_LONG);
    }
  }
  for (const s of tree.sideLessons ?? []) {
    check(s.title, `${label}.sideLessons.${s.id}.title`, CAP_LONG);
    check(s.why, `${label}.sideLessons.${s.id}.why`, CAP_LONG);
    if (s.engine && typeof s.engine.label === "string") check(s.engine.label, `${label}.sideLessons.${s.id}.engine.label`, CAP_SHORT);
    if (s.engine && typeof s.engine.internalLabel === "string" && !/^(within 15 cp|London choice|\[CONFIRM\])/.test(s.engine.internalLabel)) {
      errors.push(`${label}.sideLessons.${s.id}.engine.internalLabel: expected internal engine note`);
    }
  }
  for (const f of tree.sideFamilies ?? []) {
    check(f.name, `${label}.sideFamilies.${f.id}.name`, CAP_LONG);
    check(f.plan, `${label}.sideFamilies.${f.id}.plan`, CAP_LONG);
    check(f.entryWhy, `${label}.sideFamilies.${f.id}.entryWhy`, CAP_LONG);
    for (const [sid, sn] of Object.entries(f.nodes ?? {})) {
      check(sn.prompt, `${label}.sideFamilies.${f.id}.nodes.${sid}.prompt`, CAP_SHORT);
      check(sn.why, `${label}.sideFamilies.${f.id}.nodes.${sid}.why`, CAP_SHORT);
    }
  }
}

function checkPatterns(doc, label) {
  for (const p of doc.patterns ?? []) {
    check(p.name, `${label}.${p.id}.name`, CAP_LONG);
    check(p.trigger, `${label}.${p.id}.trigger`, CAP_LONG);
    check(p.cue, `${label}.${p.id}.cue`, CAP_SHORT);
    check(p.response, `${label}.${p.id}.response`, CAP_LONG);
    check(p.strategy, `${label}.${p.id}.strategy`, CAP_LONG);
    if (!label.startsWith("compact") && typeof p.idea === "string") {
      // live promoted patterns also carry idea; compact source does not
      check(p.idea, `${label}.${p.id}.idea`, CAP_SHORT);
    } else if (label === "patterns" && typeof p.idea === "string") {
      check(p.idea, `${label}.${p.id}.idea`, CAP_SHORT);
    }
  }
}

async function load(rel) {
  return JSON.parse(await readFile(path.join(ROOT, rel), "utf8"));
}

const files = [
  ["london/tree.json", "tree", "tree.json (live)"],
  ["london/patterns.json", "patterns", "patterns.json (live)"],
  ["london/next/tree.json", "tree", "next/tree.json"],
  ["london/next/patterns.json", "patterns", "next/patterns.json"],
  ["london/next/compact/tree.json", "tree", "compact/tree.json"],
  ["london/next/compact/patterns.json", "patterns", "compact/patterns.json"],
];

const docs = {};
for (const [rel, kind, label] of files) {
  docs[rel] = await load(rel);
  if (kind === "tree") checkTree(docs[rel], label);
  else checkPatterns(docs[rel], label);
}

// Lesson explanations (7 main lines, per-ply reasons)
const explanations = await load("lessons/explanations.json");
for (const [lineId, entry] of Object.entries(explanations.explanations ?? {})) {
  entry.reasons.forEach((r, i) => check(r, `explanations.${lineId}.reasons[${i}]`, CAP_SHORT));
}

// Find-the-plan checkpoints
const checkpoints = await load("plans/checkpoints.json");
for (const cp of checkpoints.checkpoints ?? []) {
  check(cp.prompt, `checkpoints.${cp.id}.prompt`, CAP_LONG);
  check(cp.explanation, `checkpoints.${cp.id}.explanation`, CAP_LONG);
}

if (errors.length > 0) {
  console.error(`check-readable: FAIL (${errors.length} problem(s), ${checked} texts checked)`);
  for (const e of errors.slice(0, 60)) console.error(`  - ${e}`);
  if (errors.length > 60) console.error(`  ... and ${errors.length - 60} more`);
  process.exit(1);
}

const maxShort = maxByKind.get(CAP_SHORT) ?? 0;
const maxLong = maxByKind.get(CAP_LONG) ?? 0;
console.log(`check-readable: PASS (${checked} user-visible texts; max ${maxShort}/${CAP_SHORT} short, ${maxLong}/${CAP_LONG} long; no banned wording)`);
