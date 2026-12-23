// London "next" pattern set: the 14 base cards from london-patterns.mjs, minus
// pat-h3-prophylaxis (folded into pat-minor-harassment), plus two cards for the
// new 365chess branches (Slav ...c6 structures and ...g6 fianchetto structures).
// Total 15 (10-15 allowed). Original text (CC0 dedication).

import { PATTERNS, PATTERNS_SOURCE } from "./london-patterns.mjs";

const byId = new Map(PATTERNS.map((p) => [p.id, { ...p }]));

// Expand the setup card to cover the quiet improvements in the new lines.
byId.set("pat-london-setup", {
  ...byId.get("pat-london-setup"),
  name: "The London setup and its quiet improvements",
  trigger:
    "A quiet position with no direct threat: White is assembling or improving the system - developing a piece, or making a small improving move such as Be2, Qb3, Qc2, Bb5, Rc1, Bh2 or a rook lift.",
  cue: "Quiet position - play the next London setup or improvement move; keep the same piece placement and only choose a move from the London plan.",
  response:
    "1.d4, then Nf3/Bf4/e3/Nbd2/c3/Bd3/O-O as Black allows, plus the small improvements Be2, Qb3, Qc2, Bb5, Rc1, Bh2 when the position asks for them.",
  idea: "it follows the single London setup or one of its small improvements (Be2/Qb3/Qc2/Bb5/Rc1/Bh2) without breaking the structure",
  strategy:
    "White wants the same healthy shell every game: a pawn on d4 with c3 and e3 behind it, the c1 bishop outside the pawn chain on f4, knights on f3 and d2, the f1 bishop on d3 and the king castled. When the setup is done the improving moves are small and reversible: Be2 keeps the bishop on the b1-h7 diagonal's other end, Qb3/Qc2 put the queen where it eyes the black king or defends the queenside, Bb5 exchanges a defender, Rc1 contests the c-file and Bh2 keeps the bishop on the long diagonal. The target placement never changes, so Black's move order only changes the order of White's moves.",
});

// The old engine-deviation card now also covers London choices kept over the
// engine's first move (15-35 cp) and flagged exception nodes.
byId.set("pat-engine-deviation", {
  ...byId.get("pat-engine-deviation"),
  name: "London choice: book move vs engine preference",
  trigger:
    "The engine's first move is not the routine London move, or the book/365chess move is a little less accurate than the engine's first choice; the tree keeps the London move and labels the cost.",
  cue: "The London book move is not the engine's first choice here - the tree keeps the London move and shows the engine's preference and the cost in centipawns.",
  response:
    "Play the London move the tree gives; when the node label says 'London choice (engine prefers X, +N cp)' it is kept inside the 35 cp hard cap, and an exception node is flagged [CONFIRM].",
  idea: "the London move is kept even though the engine prefers another move, and the node records that engine preference and its cost",
  strategy:
    "A repertoire is a starting point, not a straitjacket, but a learner needs one answer per position. When the engine's first choice is not a London-system move, this tree keeps the London move if it is close enough (inside the 15 cp normal allowance, or inside the 35 cp hard cap with the engine preference printed on the node) and marks anything beyond the cap as an explicit [CONFIRM] exception. The evaluation gap is always shown, so the learner knows when the book move costs something.",
});

byId.set("pat-slav-c4", {
  id: "pat-slav-c4",
  name: "London vs the Slav (:...c6 and ...Bf5 / ...Bg4)",
  trigger:
    "Black plays ...c6 with ...d5 (Slav/Caro-style): the c-pawn supports d5, the light-squared bishop often comes to f5 or g4, and White's c-pawn can go to c4 to challenge d5.",
  cue: "Black has put the pawn on c6 to hold d5 - the London-Slav plan uses c4 and Nc3, with Qb3/Qc2 or Bd3/Bg3 and Rc1.",
  response:
    "e3, c4, Nc3, Qb3 (or Qc2) and Rc1 against ...Bf5; Bd3 and Ne2 against ...Bg4; Bg3 saving the bishop when ...Bd6 attacks it.",
  idea: "it builds the London-Slav structure with c4 and Nc3, meeting ...Bf5 with Qb3/Qc2/Rc1 and ...Bg4 with Bd3/Ne2",
  strategy:
    "Against the Slav ...c6 ...d5 White uses the c-pawn actively instead of the c3 triangle: c4 strikes at d5 and gains room, Nc3 defends e4, Qb3 aims at b7 and c2/Qc1 step away from ...Na5 or ...Bb4, and Rc1 takes the open c-file. If Black plays ...Bf5 the bishop belongs on g3 after ...Bd6 or stays on f4; if Black gives the pin with ...Bg4, Bd3 and Ne2 unpin and challenge the bishop without loosening the king.",
  strategyShort: "Slav structure: c4/Nc3/Qb3/Rc1 vs ...Bf5; Bd3/Ne2 vs ...Bg4",
});

byId.set("pat-fianchetto-g6", {
  id: "pat-fianchetto-g6",
  name: "London vs the ...g6 fianchetto (King's Indian / Grunfeld setups)",
  trigger:
    "Black fianchettoes with ...g6 and ...Bg7, with ...d6 (King's Indian) or ...d5 and ...O-O (Grunfeld-style): the long diagonal and the kingside castled position shape White's plans.",
  cue: "Black's bishop is on g7 - keep the London shell (Be2/Bd3, h3, c3, Nbd2), take the h2-b8 diagonal with Bh2 if needed, and choose between Qb3/Qb1/Qc2 and the centre pushes e4 or d5.",
  response:
    "Be2 or Bd3, h3, c3, Nbd2/O-O and Bh2/Qb3/Qb1/Qc2; against ...c5 meet it with c3 and choose the queenside plan with a4/Bb5/Qa4, or the centre with e4/d5.",
  idea: "it builds the London shell against ...g6 ...Bg7, using Be2/Bd3, h3, c3, Nbd2, Bh2 and Qb3/Qb1/Qc2 or the centre break e4/d5",
  strategy:
    "The fianchetto bishop on g7 eyes d4 but the London triangle holds it. White keeps the bishop on f4 and puts the other bishop on e2 (keeping the h3-c8 diagonal covered) or d3, adds h3 to stop ...Ng4/...Bg4 and takes the long diagonal with Bh2 when Black plays ...Nh5 or ...b6/...Bb7. Qb3 targets b7, Qb1 defends b2 and supports b4, Qc2 covers c6/e4. The centre breaks e4 or d5 come when Black's ...c5 and ...d5 pawns stand in each other's way or when White has castled.",
});

export const NEXT_PATTERNS = [
  "pat-london-setup",
  "pat-bishop-f4",
  "pat-pawn-triangle",
  "pat-knights",
  "pat-bishop-retreat",
  "pat-bishop-d3",
  "pat-castling",
  "pat-c5-break",
  "pat-loose-piece",
  "pat-ne5-outpost",
  "pat-open-centre",
  "pat-minor-harassment",
  "pat-engine-deviation",
  "pat-slav-c4",
  "pat-fianchetto-g6",
].map((id) => {
  const p = byId.get(id);
  if (!p) throw new Error(`missing pattern ${id}`);
  return p;
});

export const NEXT_PATTERN_IDS = new Set(NEXT_PATTERNS.map((p) => p.id));
export const NEXT_PATTERNS_SOURCE =
  `${PATTERNS_SOURCE} Next set 2026-12-23: pat-h3-prophylaxis folded into pat-minor-harassment; pat-slav-c4 and pat-fianchetto-g6 added for the 365chess branches.`;

/** Deterministic one-pattern-per-node classification for the next tree. */
export function classifyNextPattern(n) {
  const mv = n.correct;
  const path = n.path;
  const last = n.lastBlackMove;
  if (n.id === "root" || (path.length === 0 && mv === "d4")) return "pat-london-setup";
  if (n.engine?.exception || n.chosenBy === "confirm-exception") return "pat-engine-deviation";
  if (mv === "Bg3" || n.plan === "retreat-bishop") return "pat-bishop-retreat";
  if (path.includes("Bh6") || ["Bf5", "Bg4", "Bh6", "Nh5"].includes(last)) return "pat-minor-harassment";
  if (mv === "h3" || n.plan === "prophylaxis") return "pat-minor-harassment";
  // Slav structure: Black's c-pawn is on c6 (Slav/Caro ...c6 ...d5 setups)
  if (
    path.includes("c6") &&
    (path.includes("c4") ||
      mv === "c4" ||
      mv === "Nc3" ||
      mv === "Qb3" ||
      mv === "Qc2" ||
      mv === "Qc1" ||
      mv === "Rc1" ||
      mv === "Ne2" ||
      mv === "Bg3" ||
      path.includes("Nc3"))
  ) {
    return "pat-slav-c4";
  }
  // Fianchetto structures: Black plays ...g6 and ...Bg7
  if (path.includes("g6") || last === "Bg7" || path.includes("Bg7")) return "pat-fianchetto-g6";
  if (last === "c5") return "pat-c5-break";
  if (mv.includes("x") || ["win-piece", "win-pawn", "capture"].includes(n.plan)) return "pat-loose-piece";
  if (n.plan === "retreat-bishop" || mv === "Bg3") return "pat-bishop-retreat";
  if (mv === "Ne5" || n.plan === "central-knight") return "pat-ne5-outpost";
  if (n.plan === "castle" || mv.startsWith("O-O")) return "pat-castling";
  if (mv === "Bf4") return "pat-bishop-f4";
  if (mv === "Bd3") return "pat-bishop-d3";
  if (["space", "centre"].includes(n.plan) || ["d5", "e4", "c4"].includes(mv)) return "pat-open-centre";
  if (["recapture", "pawn-triangle", "support-d4"].includes(n.plan) || ["e3", "c3"].includes(mv)) return "pat-pawn-triangle";
  if (
    n.plan === "develop-knight" ||
    (n.plan === "meet-check" && mv.startsWith("N")) ||
    ["Nf3", "Ngf3", "Nbd2", "Nd2", "Nc3", "Nb5", "Nb1"].includes(mv)
  ) {
    return "pat-knights";
  }
  if (n.plan === "meet-check") return "pat-pawn-triangle";
  if (["Qb3", "Qb1", "Qc2", "Qc1", "Qa4", "Bb5", "Be2", "Bh2", "Rc1", "Re1", "Bc4", "Bg5", "Ne2"].includes(mv)) {
    return "pat-london-setup";
  }
  if (n.engine?.londonChoice || n.engine?.exception || n.chosenBy === "london-choice" || n.chosenBy === "confirm-exception") {
    return "pat-engine-deviation";
  }
  if (mv.startsWith("B")) return "pat-bishop-f4";
  return "pat-london-setup";
}
