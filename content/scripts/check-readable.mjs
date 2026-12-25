// Token-free content check for user-visible explanations (Release 1 Track D,
// final numbers from work/design-system/plans/readable-explanations-20261225.md).
//
// Fails (exit 1) when any user-visible content field:
//   - mentions internal/engine wording: [CONFIRM, engine, Stockfish, centipawn,
//     cp, depth, book or evaluation wording
//   - exceeds the London bubble caps (110 chars per text slot; plan rendered
//     body "Middlegame plan: <name>. <fields joined>" <= 110; plan.name and
//     side-family name <= 22; engine badge label <= 16; side tail <= 110)
//   - has an unbroken token longer than 22 chars (hard cap 40)
//   - lesson reasons <= 160, checkpoint prompt/explanation <= 220 (out of scope
//     for the London 110 rewrite)
//
// Internal fields (source, licence, engine.* evidence other than `label`,
// engine.internalLabel, compact e.il / e.pv, coverage[].confirmInternal, count
// tables) are not user-visible and are not scanned; internal notes stay there.
//
// Usage: node scripts/check-readable.mjs   (from app/content)

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");

const CAP_LONDON = 110; // node why/prompt, pattern fields, plan/ side text, family text
const CAP_NAME = 22; // plan.name + side-family name
const CAP_LABEL = 16; // engine badge labels
const CAP_TAIL = 110; // "After <alt>: <tail>"
const CAP_TOKEN = 22; // unbroken token
const CAP_REASON = 160; // lesson per-ply reason
const CAP_CHECKPOINT = 220; // checkpoint prompt/explanation (unchanged scope)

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
const worst = [];
const maxByKind = new Map();

function check(value, where, cap, { token = true } = {}) {
  if (typeof value !== "string" || !value.trim()) {
    errors.push(`${where}: missing/empty user-visible text`);
    return;
  }
  checked += 1;
  maxByKind.set(cap, Math.max(maxByKind.get(cap) ?? 0, value.length));
  worst.push([value.length, cap, where]);
  for (const [name, re] of BANNED) {
    if (re.test(value)) errors.push(`${where}: contains banned wording "${name}": ${JSON.stringify(value)}`);
  }
  if (value.length > cap) errors.push(`${where}: ${value.length} chars > ${cap} cap: ${JSON.stringify(value)}`);
  if (/[\r\n]/.test(value)) errors.push(`${where}: must be a single line`);
  if (token) {
    const long = value.split(/\s+/).find((t) => t.length > CAP_TOKEN);
    if (long) errors.push(`${where}: token "${long}" is ${long.length} chars > ${CAP_TOKEN}: ${JSON.stringify(value)}`);
  }
}

function checkTree(tree, label) {
  for (const [id, node] of Object.entries(tree.nodes ?? {})) {
    const why = node.why ?? node.w;
    const prompt = node.prompt ?? node.pr;
    const badge = node.engine?.label ?? node.e?.lb;
    check(why, `${label}.nodes.${id}.why`, CAP_LONDON);
    if (typeof prompt === "string" && prompt) check(prompt, `${label}.nodes.${id}.prompt`, CAP_LONDON);
    if (typeof badge === "string") check(badge, `${label}.nodes.${id}.engine.label`, CAP_LABEL, { token: false });
    if (node.e && typeof node.e.il === "string" && !/^(\[CONFIRM|London choice)/.test(node.e.il)) {
      errors.push(`${label}.nodes.${id}.engine.internalLabel: expected internal [CONFIRM]/London choice note`);
    }
    if (node.engine && typeof node.engine.internalLabel === "string" && !/^(\[CONFIRM|London choice)/.test(node.engine.internalLabel)) {
      errors.push(`${label}.nodes.${id}.engine.internalLabel: expected internal [CONFIRM]/London choice note`);
    }
  }
  for (const f of tree.families ?? []) {
    check(f.label, `${label}.families.${f.id}.label`, CAP_LONDON);
    check(f.note, `${label}.families.${f.id}.note`, CAP_LONDON);
  }
  for (const piece of tree.system?.targetPieces ?? []) {
    check(piece.note, `${label}.system.${piece.piece}.note`, CAP_LONDON);
  }
  if (typeof tree.system?.fallback === "string") check(tree.system.fallback, `${label}.system.fallback`, CAP_LONDON);
  for (const plan of tree.middlegameEntry?.plans ?? []) {
    check(plan.name, `${label}.middlegame.plans.${plan.id}.name`, CAP_NAME, { token: false });
    for (const field of ["structure", "pieceTargets", "pawnBreaks", "plans", "blackCounterplay"]) {
      if (typeof plan[field] === "string") check(plan[field], `${label}.middlegame.plans.${plan.id}.${field}`, CAP_LONDON);
    }
    const body = `Middlegame plan: ${plan.name}. ${[plan.structure, plan.pieceTargets, plan.pawnBreaks, plan.plans, plan.blackCounterplay].join(" ")}`;
    check(body, `${label}.middlegame.plans.${plan.id}.renderedBody`, CAP_LONDON);
  }
  for (const s of tree.sideLessons ?? []) {
    check(s.title, `${label}.sideLessons.${s.id}.title`, CAP_LONDON);
    check(s.why, `${label}.sideLessons.${s.id}.why`, CAP_LONDON);
    if (s.engine && typeof s.engine.label === "string") check(s.engine.label, `${label}.sideLessons.${s.id}.engine.label`, CAP_LABEL, { token: false });
    if (s.engine && typeof s.engine.internalLabel === "string" && !/^(within 15 cp|London choice|\[CONFIRM\])/.test(s.engine.internalLabel)) {
      errors.push(`${label}.sideLessons.${s.id}.engine.internalLabel: expected internal engine note`);
    }
    if (Array.isArray(s.tailAfterAlternative)) {
      const tail = `After ${s.alternativeMove}: ${s.tailAfterAlternative.join(" ")}`;
      check(tail, `${label}.sideLessons.${s.id}.tail`, CAP_TAIL);
    }
  }
  for (const f of tree.sideFamilies ?? []) {
    check(f.name, `${label}.sideFamilies.${f.id}.name`, CAP_NAME, { token: false });
    check(f.plan, `${label}.sideFamilies.${f.id}.plan`, CAP_LONDON);
    check(f.entryWhy, `${label}.sideFamilies.${f.id}.entryWhy`, CAP_LONDON);
    for (const [sid, sn] of Object.entries(f.nodes ?? {})) {
      check(sn.prompt, `${label}.sideFamilies.${f.id}.nodes.${sid}.prompt`, CAP_LONDON);
      check(sn.why, `${label}.sideFamilies.${f.id}.nodes.${sid}.why`, CAP_LONDON);
    }
  }
}

function checkPatterns(doc, label, compact) {
  for (const p of doc.patterns ?? []) {
    check(p.name, `${label}.${p.id}.name`, CAP_LONDON);
    check(p.trigger, `${label}.${p.id}.trigger`, CAP_LONDON);
    check(p.cue, `${label}.${p.id}.cue`, CAP_LONDON);
    check(p.response, `${label}.${p.id}.response`, CAP_LONDON);
    check(p.strategy, `${label}.${p.id}.strategy`, CAP_LONDON);
    if (!compact && typeof p.idea === "string") check(p.idea, `${label}.${p.id}.idea`, CAP_LONDON);
  }
}

async function load(rel) {
  return JSON.parse(await readFile(path.join(ROOT, rel), "utf8"));
}

const files = [
  ["london/tree.json", "tree", "tree.json (live)", true],
  ["london/patterns.json", "patterns", "patterns.json (live)", false],
  ["london/next/tree.json", "tree", "next/tree.json", false],
  ["london/next/patterns.json", "patterns", "next/patterns.json", false],
  ["london/next/compact/tree.json", "tree", "compact/tree.json", true],
  ["london/next/compact/patterns.json", "patterns", "compact/patterns.json", true],
];

for (const [rel, kind, label, isCompact] of files) {
  const doc = await load(rel);
  if (kind === "tree") checkTree(doc, label);
  else checkPatterns(doc, label, isCompact);
}

// Lesson explanations (7 main lines, per-ply reasons; cap unchanged in this slice)
const explanations = await load("lessons/explanations.json");
for (const [lineId, entry] of Object.entries(explanations.explanations ?? {})) {
  entry.reasons.forEach((r, i) => check(r, `explanations.${lineId}.reasons[${i}]`, CAP_REASON));
}

// Find-the-plan checkpoints (cap unchanged in this slice)
const checkpoints = await load("plans/checkpoints.json");
for (const cp of checkpoints.checkpoints ?? []) {
  check(cp.prompt, `checkpoints.${cp.id}.prompt`, CAP_CHECKPOINT);
  check(cp.explanation, `checkpoints.${cp.id}.explanation`, CAP_CHECKPOINT);
}

if (errors.length > 0) {
  console.error(`check-readable: FAIL (${errors.length} problem(s), ${checked} texts checked)`);
  for (const e of errors.slice(0, 60)) console.error(`  - ${e}`);
  if (errors.length > 60) console.error(`  ... and ${errors.length - 60} more`);
  process.exit(1);
}

worst.sort((a, b) => b[0] - a[0]);
const top = worst.slice(0, 5).map(([len, cap, where]) => `${where} ${len}/${cap}`).join("; ");
const maxLondon = maxByKind.get(CAP_LONDON) ?? 0;
const maxReason = maxByKind.get(CAP_REASON) ?? 0;
const maxCheckpoint = maxByKind.get(CAP_CHECKPOINT) ?? 0;
console.log(
  `check-readable: PASS (${checked} user-visible texts; London max ${maxLondon}/${CAP_LONDON}; ` +
    `lesson reason max ${maxReason}/${CAP_REASON}; checkpoint max ${maxCheckpoint}/${CAP_CHECKPOINT}; ` +
    `no banned wording, no token > ${CAP_TOKEN})`,
);
console.log(`worst: ${top}`);
