// Middlegame entry cards for the London "next" tree (original text, CC0).
// Every terminal (leaf) node links one card via `middlegamePlan`; cards link
// back to patterns. Plans describe what White does once the London setup is
// complete and the first middlegame plan is clear (stop rule: after White's
// 11th move, or when the required variation continues further).

export const MIDDLEGAME_SOURCE =
  "Original text (CC0 dedication) authored by curriculum-designer; linked to the note ids in app/content/london/next/tree.json. Chess facts checkable from the London setup and engine-verified lines; no third-party text copied.";

export const MIDDLEGAME_PLANS = [
  {
    id: "mg-main-triangle",
    name: "Standard London middlegame: triangle built, castle, improve, then Ne5 or e4",
    structure:
      "White: pawns d4/c3/e3, knights f3 and d2, bishops f4 (or g3) and d3, king castled; Black: a solid centre (usually ...e6 ...d5 or ...d6 ...c5) and a developed knight on c6/f6.",
    pieceTargets:
      "Knight to e5 supported by the bishop on g3; queen to c2/e2 behind the c-file; rook to e1 or d1 on the half-open file; bishop d3 stays aimed at h7.",
    pawnBreaks:
      "e4 (when d5 is defended only once and e4 is supported), c4 (to fix the centre), d5 only when Black's ...c5 and ...d5 block each other; h3 prevents ...Ng4/...Bg4.",
    plans:
      "1) Jump Ne5 and trade off Black's c6 knight to leave a protected outpost. 2) Push e4 to gain space and open the d3 bishop. 3) If Black castles long or leaves the king in the centre, swing the queen to c2/a4 and open the c- or d-file. 4) With the centre locked, use the half-open file with a rook lift or Re1.",
    blackCounterplay:
      "Black usually attacks the d4 pawn with ...c5/...Nc6/...Qb6, plays ...Bd6 to offer a trade of bishops, or breaks with ...e5/...c4. Answer by defending d4 with the c/e pawns, retreating Bg3 when hit, trading on c5 only when the c-pawn is loose, and castling before the centre opens.",
    patternIds: ["pat-pawn-triangle", "pat-bishop-f4", "pat-bishop-retreat", "pat-bishop-d3", "pat-castling", "pat-c5-break", "pat-loose-piece", "pat-minor-harassment"],
  },
  {
    id: "mg-slav-c4",
    name: "London-Slav middlegame: active c-pawn, Nc3, Qb3/Qc2 and Rc1",
    structure:
      "White has pushed c4 against Black's ...c6 ...d5, with Nc3, e3, Bf4/Bg3, Bd3/Bg2-style and Qb3 or Qc2; Black's bishop is on f5 or g4 and the c-file is half-open.",
    pieceTargets:
      "Queen on b3/c2/c1 aiming at b7 or the c-file; rook on c1; bishop g3 when ...Bd6 attacks; knight to e5 or e2 to challenge ...Bf5/...Bg4.",
    pawnBreaks:
      "cxd5 to open the c-file when the c-file rook is ready; e4 when Black's king is still in the centre; c5 to gain space if Black plays ...e6 and ...Nbd7; h3 against ...Bg4/...Nh5.",
    plans:
      "1) Open the c-file with cxd5 and double rooks on c1/c2. 2) Trade Black's good bishop with Bd3/Ne2 or Bg3. 3) Ne5 aiming at c6/f7 and the d7 hole. 4) Qa4/Qb1 against ...Qa5/...Qb6 to keep the queenside loose.",
    blackCounterplay:
      "...Bf5 hitting c2 or ...Bg4 pinning, ...Bb4+ check, ...dxc4 followed by ...b5, or ...e5 opening the centre. Answer by meeting ...Bg4 with Bd3/Ne2, blocking checks with c3/Nbd2, recapturing on c4, and castling before the centre opens.",
    patternIds: ["pat-slav-c4", "pat-knights", "pat-bishop-retreat", "pat-castling", "pat-c5-break", "pat-loose-piece", "pat-minor-harassment"],
  },
  {
    id: "mg-fianchetto-g6",
    name: "Fianchetto middlegame: ...g6/...Bg7, Bh2, Qb3/Qb1/Qc2 and the centre break",
    structure:
      "Black's bishop sits on g7 with pawns on g6 and (usually) d6 or d5; White has the London shell, often with Be2/Bd3, h3, Bh2 and Qb3/Qb1/Qc2.",
    pieceTargets:
      "Bishop to h2 on the long diagonal; queen to b3/b1/c2; knight to e5 or b5 (after a4/Bb5) to hit c6/d6; rooks to e1/c1.",
    pawnBreaks:
      "e4 (supported by Nc3 or after ...c5 and ...d5 face each other), d5 against ...c5 when Black's c-pawn is held, c4 to block the diagonal and fix d5, b4/a4 to gain queenside space with Bb5/Qa4.",
    plans:
      "1) Bh2 keeps the bishop on the h2-b8 diagonal while h3 stops ...Ng4. 2) Qb3 hits b7; Qb1 supports b4-b5. 3) Qa4/Bb5 pins or trades Black's c6 knight. 4) e4 (or d5) creates the big centre once Black's pieces are tied to the kingside.",
    blackCounterplay:
      "Black plays ...c5, ...e5, ...b6/...Bb7, ...Nbd7/...Nh5 or ...dxc4 to open the c-file, and aims the fianchetto bishop at the queenside. Answer by keeping the triangle, meeting ...c5 with c3 or d5, taking on c5 when loose, and not playing e4 until it is defended.",
    patternIds: ["pat-fianchetto-g6", "pat-pawn-triangle", "pat-bishop-f4", "pat-bishop-d3", "pat-castling", "pat-c5-break", "pat-open-centre", "pat-loose-piece"],
  },
  {
    id: "mg-open-centre",
    name: "Open-centre middlegame: space with d5/e4, loose pieces and king safety",
    structure:
      "White has pushed a centre pawn (d5 past ...c5, or e4 against ...c5/...d5 or ...e5 gambits); the centre is more open and lines matter more than the shell.",
    pieceTargets:
      "Queen to a4/b3/c2 after the centre opens; bishop b5/c4 pointing at c6/f7; knight e5/f3; rook on the open c/d/e-file.",
    pawnBreaks:
      "d5 to cramp the ...c5 pawn; e4 to attack d5; c4 to support d5; dxc5 or exd5 when a pawn is loose; h3 and castling before the centre opens.",
    plans:
      "1) Fix Black's weakened pawn and pile on it with Qa4/Bb5. 2) Trade pieces to reach a favourable endgame with more space. 3) Attack the king before Black finishes castling. 4) Open the c-file for the rook and use the outpost e5.",
    blackCounterplay:
      "Black hits the advanced centre pawn with ...e6/...d6, ...c5, ...Na6/...Nb4, or sacrifices a pawn for activity. Answer by defending the pawn with c4/Nc3, trading when the extra pawn is safe, and checking the engine's line before grabbing material.",
    patternIds: ["pat-open-centre", "pat-loose-piece", "pat-c5-break", "pat-knights", "pat-castling", "pat-engine-deviation"],
  },
];

export const MIDDLEGAME_PLAN_IDS = new Set(MIDDLEGAME_PLANS.map((p) => p.id));

/** Choose the middlegame entry card for a leaf node (deterministic). */
export function assignMiddlegamePlan(n) {
  const path = n.path;
  const whiteMoves = path.filter((_, i) => i % 2 === 0);
  if (path.includes("c6") && (whiteMoves.includes("c4") || whiteMoves.includes("Nc3") || whiteMoves.includes("Qb3") || whiteMoves.includes("Qc2") || whiteMoves.includes("Rc1"))) {
    return "mg-slav-c4";
  }
  if (path.includes("g6") && (path.includes("Bg7") || path.includes("O-O"))) return "mg-fianchetto-g6";
  if (whiteMoves.includes("e4") || whiteMoves.includes("d5")) return "mg-open-centre";
  return "mg-main-triangle";
}

