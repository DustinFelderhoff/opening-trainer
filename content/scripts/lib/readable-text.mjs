// Plain-language user-facing text for London content (Track D, Release 1).
// Original wording (CC0). Every string here is short, plain and testable from
// the position; internal engine/confirm provenance stays in internal fields
// (engine.* / coverage[].confirmInternal) and never in these fields.
//
// Applied by scripts/apply-readable-text.mjs to the London next + compact
// payloads, then promote-london-next.mjs promotes the compact payload live.

export const LIMITS = {
  why: 160,
  prompt: 160,
  idea: 160,
  patternField: 220,
  planField: 220,
  sideLessonText: 220,
};

// Plain pattern cards (ids and ids' membership stay unchanged).
export const PATTERN_TEXT = {
  "pat-london-setup": {
    name: "The London setup and quiet improvements",
    trigger: "A quiet position with no direct threat: White is still building or improving the London setup.",
    cue: "Quiet position: play the next London setup or improvement move.",
    response: "d4, then Nf3/Bf4/e3/Nbd2/c3/Bd3/O-O, or a small improvement like Be2, Qb3, Qc2, Bb5, Rc1 or Bh2.",
    idea: "it keeps the London setup and improves the pieces",
    strategy: "White builds the same shell every game: pawns on d4, c3 and e3, bishop on f4, knights on f3 and d2, bishop on d3 and the king castled. Small moves like Qb3 or Rc1 improve the pieces without changing it.",
  },
  "pat-bishop-f4": {
    name: "Bishop outside the chain: Bf4",
    trigger: "The c1 bishop is still home and White's e-pawn has not gone to e3 yet.",
    cue: "Bring the bishop to f4 before you play e3.",
    response: "Bf4, before the pawn on e3 blocks the c1-f4 diagonal.",
    idea: "it develops the bishop outside the pawn chain and aims at c7 and d6",
    strategy: "Once White plays e3, the pawn blocks the bishop's diagonal from c1 to f4. So play Bf4 first. From f4 the bishop attacks c7 and d6 and is safe as soon as e3 arrives.",
  },
  "pat-pawn-triangle": {
    name: "The d4-c3-e3 triangle",
    trigger: "Black's ...c5 or ...Nc6 attacks d4 again, or a pawn trade on d4 needs a recapture.",
    cue: "Add a second defender to d4: build the pawn triangle.",
    response: "Play e3 and c3 in the order that fits; after ...cxd4 recapture toward the centre.",
    idea: "it adds a defender to d4 and keeps the pawn triangle solid",
    strategy: "A lone pawn on d4 is a target. Pawns on d4, c3 and e3 protect each other. When Black plays ...c5 or ...Nc6, answer with c3 or e3; if Black trades on d4, recapture with the c- or e-pawn.",
  },
  "pat-knights": {
    name: "Knights to f3 and d2",
    trigger: "The knights are still on their home squares and White needs cover for d4, e5 and c4.",
    cue: "Bring a knight out to cover the centre without blocking the c-pawn.",
    response: "Nf3 first, then Nb1-d2, or Nc3 when the position asks for it.",
    idea: "it brings the knight to a good square and covers the centre",
    strategy: "Nf3 defends d4 and covers e5 so Black cannot jump a knight there. Nb1-d2 keeps c2 free for the c-pawn, covers c4 and e4 and supports a later Ne5. The c3 square is usually kept for the c-pawn.",
  },
  "pat-bishop-retreat": {
    name: "Bishop attacked by ...Bd6: step back to g3",
    trigger: "Black's bishop arrives on d6 after ...e6 and attacks the London bishop on f4.",
    cue: "Your bishop on f4 is attacked: step back to g3 instead of trading it.",
    response: "Bg3: save the bishop on the a1-h8 diagonal, where it still supports e5.",
    idea: "it saves the bishop on g3 and keeps it on the long diagonal",
    strategy: "After ...e6 and ...Bd6, Black attacks f4. Step back to g3 instead of trading. From g3 the bishop stays on the long diagonal and supports a later Ne5.",
  },
  "pat-bishop-d3": {
    name: "Bd3 and the b1-h7 diagonal",
    trigger: "White's e-pawn has left e2, the c1 bishop is developed and f1 is free.",
    cue: "Put the f1 bishop on d3 and get ready to castle.",
    response: "Bd3: aim at h7 and clear f1 for castling.",
    idea: "it puts the bishop on d3 aiming at h7 and clears f1 for castling",
    strategy: "On d3 the f1 bishop looks at h7 next to a castled Black king and lines up with the queen later. Moving it also frees f1 so White can castle short.",
  },
  "pat-castling": {
    name: "Castle short and connect the rooks",
    trigger: "White's pieces are out of the king's way and the centre is stable.",
    cue: "Get the king to safety: castle short.",
    response: "O-O: tuck the king on g1 and bring the h1 rook toward the centre.",
    idea: "it castles short, keeps the king safe and brings the rook into play",
    strategy: "Castling short puts the king on g1 and brings the h1 rook into play. Do it as soon as the f1 bishop has moved and the centre is not about to open with check.",
  },
  "pat-c5-break": {
    name: "Answering Black's ...c5 break",
    trigger: "Black pushes ...c5, or ...c5xd4, trying to trade off the pawn on d4.",
    cue: "Black's c-pawn is hitting d4: support d4 or take on c5 when the pawn is loose.",
    response: "c3 or e3 to support d4, recapture on d4 after a trade, and dxc5 when the c5 pawn is undefended.",
    idea: "it meets Black's ...c5 by supporting d4 or taking a loose pawn on c5",
    strategy: "Black often attacks d4 with ...c5. Add a defender with c3 or e3 and keep the triangle. If Black trades on d4, recapture toward the centre. If the c5 pawn is undefended, dxc5 wins it.",
  },
  "pat-loose-piece": {
    name: "Take what hangs",
    trigger: "A piece or pawn is left undefended, or a capture is offered.",
    cue: "Look for a capture: is a piece or pawn really undefended?",
    response: "Take it: Bxd6, dxc5, Bxh6, Bxc6 or Nxe5 when the target is loose.",
    idea: "it takes the loose piece or pawn before it escapes",
    strategy: "Check Black's last move for loose pieces. If a piece or pawn is undefended, take it. Count the defenders first so you do not give material back.",
  },
  "pat-open-centre": {
    name: "Push the centre: d5 and e4",
    trigger: "Black's centre is cramped or its pawns on c5 and d5 block each other, and White can push a centre pawn safely.",
    cue: "Look for a safe centre push: d5 or e4 gains space.",
    response: "d5 past ...c5, or e4 when Black's c5 and d5 pawns stand side by side.",
    idea: "it pushes a centre pawn to gain space and cramp Black",
    strategy: "When Black's pawns on c5 and d5 block each other, d5 or e4 changes the structure in White's favour. Push only when the pawn is defended and the centre stays safe for your king.",
  },
  "pat-minor-harassment": {
    name: "Answer Black's piece attacks",
    trigger: "Black puts a bishop on f5, g4 or h6, or a knight on h5, to attack your pieces.",
    cue: "Black's piece is attacking you: answer the threat or take the piece if it is loose.",
    response: "Bf4 before e3 against ...Bf5, e3 or h3 against ...Bg4, and Bxh6 when ...Bh6 offers the bishop.",
    idea: "it answers Black's attacking piece and keeps your pieces safe",
    strategy: "When Black attacks a piece, respond right away. Against ...Bf5 bring the bishop to f4 before e3. Against ...Bg4 play e3 or h3. If ...Bh6 offers the bishop, Bxh6 takes it when it is not defended.",
  },
  "pat-engine-deviation": {
    name: "Keep the London plan",
    trigger: "Another move also looks tempting, but a routine London move fits the position.",
    cue: "Play the London move for this position and keep your setup.",
    response: "Choose the London move the position calls for and stay with the setup.",
    idea: "it keeps the London plan with the move that fits this position",
    strategy: "You need one answer per position. When another move looks tempting, keep the London move that fits your setup. Play the move the plan asks for and do not chase a second idea.",
  },
  "pat-slav-c4": {
    name: "London against the Slav (...c6 and ...d5)",
    trigger: "Black plays ...c6 with ...d5, so the c-pawn supports d5 and the light-squared bishop can come to f5 or g4.",
    cue: "Black's pawn is on c6 to hold d5: use c4 and Nc3, with Qb3/Qc2 and Rc1.",
    response: "e3, c4, Nc3, Qb3 or Qc2 and Rc1 against ...Bf5; Bd3 and Ne2 against ...Bg4; Bg3 when ...Bd6 attacks.",
    idea: "it builds the London-Slav plan with c4 and Nc3 and hits d5",
    strategy: "Against ...c6 and ...d5, use the c-pawn: c4 strikes at d5 and Nc3 defends e4. Qb3 aims at b7, Qc2 steps away from ...Na5, and Rc1 takes the c-file. Against ...Bg4, unpin with Bd3 and Ne2.",
  },
  "pat-fianchetto-g6": {
    name: "London against ...g6 and ...Bg7",
    trigger: "Black fianchettoes with ...g6 and ...Bg7, with a pawn on d6 or d5.",
    cue: "Keep the London shell against ...g6 and ...Bg7, and choose Bh2, Qb3 or the centre push.",
    response: "Be2 or Bd3, h3, c3, Nbd2, O-O and Bh2/Qb3/Qb1/Qc2, or e4/d5 when the centre allows.",
    idea: "it keeps building the London shell against ...g6 and ...Bg7",
    strategy: "The bishop on g7 eyes d4, but the London triangle holds. Keep the bishop on f4 and put the other on e2 or d3. Add h3 to stop ...Ng4, play Bh2 on the long diagonal and choose Qb3 or a safe e4/d5 push.",
  },
};

export const MIDDLEGAME_TEXT = {
  "mg-main-triangle": {
    name: "Standard London middlegame",
    structure: "White: pawns on d4, c3 and e3; knights on f3 and d2; bishops on f4 (or g3) and d3; king castled. Black: a solid centre and a developed knight.",
    pieceTargets: "Knight to e5 supported by the bishop on g3; queen to c2 or e2; rook to e1 or d1 on the half-open file; bishop on d3 aimed at h7.",
    pawnBreaks: "e4 when d5 is defended only once and e4 is supported; c4 to fix the centre; d5 when Black's ...c5 and ...d5 pawns block each other; h3 against ...Ng4.",
    plans: "1) Jump Ne5 and trade off the c6 knight. 2) Push e4 to gain space and open the d3 bishop. 3) If Black's king stays in the centre, swing the queen to c2 or a4 and open a file. 4) Use the half-open file with Re1.",
    blackCounterplay: "Black hits d4 with ...c5, ...Nc6 or ...Qb6, offers trades with ...Bd6 and breaks with ...e5 or ...c4. Defend d4 with the c- and e-pawns, step back to g3 when attacked and castle early.",
  },
  "mg-slav-c4": {
    name: "London-Slav middlegame",
    structure: "White has played c4 against Black's ...c6 and ...d5, with Nc3, e3 and Bf4 or Bg3. Black's bishop is on f5 or g4 and the c-file is half-open.",
    pieceTargets: "Queen to b3, c2 or c1 looking at b7 or the c-file; rook to c1; bishop to g3 when ...Bd6 attacks; knight to e5 or e2 to challenge ...Bf5 or ...Bg4.",
    pawnBreaks: "cxd5 to open the c-file when the rook is ready; e4 while Black's king is in the centre; c5 for space; h3 against ...Bg4 or ...Nh5.",
    plans: "1) Open the c-file with cxd5 and double rooks on c1 and c2. 2) Trade Black's good bishop with Bd3, Ne2 or Bg3. 3) Jump Ne5 aiming at c6 and f7. 4) Use Qa4 or Qb1 against ...Qa5 or ...Qb6.",
    blackCounterplay: "Black plays ...Bf5 or ...Bg4 to hit c2, ...Bb4+ with check, ...dxc4 and ...b5, or ...e5. Meet ...Bg4 with Bd3 and Ne2, block checks with c3, recapture on c4 and castle before the centre opens.",
  },
  "mg-fianchetto-g6": {
    name: "Fianchetto middlegame",
    structure: "Black's bishop sits on g7 with pawns on g6 and d6 or d5. White has the London shell, often with Be2 or Bd3, h3, Bh2 and Qb3, Qb1 or Qc2.",
    pieceTargets: "Bishop to h2 on the long diagonal; queen to b3, b1 or c2; knight to e5 or b5 to hit c6 or d6; rooks to e1 or c1.",
    pawnBreaks: "e4 when Nc3 supports it or after ...c5 and ...d5 face each other; d5 against ...c5; c4 to block the diagonal and fix d5; b4 and a4 for queenside space.",
    plans: "1) Bh2 keeps the bishop on the long diagonal while h3 stops ...Ng4. 2) Qb3 hits b7 and Qb1 supports b4. 3) Qa4 or Bb5 pins or trades Black's c6 knight. 4) Play e4 or d5 once Black's pieces are tied to the kingside.",
    blackCounterplay: "Black plays ...c5, ...e5, ...b6 with ...Bb7, ...Nbd7 or ...Nh5, and aims the bishop at the queenside. Keep the triangle, meet ...c5 with c3 or d5, take on c5 when loose and push e4 only when it is defended.",
  },
  "mg-open-centre": {
    name: "Open-centre middlegame",
    structure: "White has pushed a centre pawn: d5 past ...c5, or e4 against ...c5 and ...d5. The centre is more open and lines matter more than the shell.",
    pieceTargets: "Queen to a4, b3 or c2 once the centre opens; bishop to b5 or c4 aiming at c6 or f7; knight to e5 or f3; rook on the open c-, d- or e-file.",
    pawnBreaks: "d5 to cramp the c5 pawn; e4 to attack d5; c4 to support d5; dxc5 or exd5 when a pawn is loose; h3 and castling before the centre opens.",
    plans: "1) Fix Black's weakened pawn and attack it with Qa4 or Bb5. 2) Trade pieces to reach an endgame with more space. 3) Attack the king before Black castles. 4) Open the c-file for the rook and use the e5 outpost.",
    blackCounterplay: "Black attacks the advanced pawn with ...e6, ...d6, ...c5 or ...Na6, or gives a pawn for activity. Defend the pawn with c4 or Nc3 and trade when the extra pawn is safe.",
  },
};

export const FAMILY_TEXT = {
  d5: { label: "...d5 (closed centre)", note: "Black mirrors in the centre: build the London setup." },
  nf6: { label: "...Nf6 (Indian move order)", note: "A knight first: play Nf3 and let Black show the setup." },
  e6: { label: "...e6 (French/Slav-style centre)", note: "Black keeps the centre flexible: play Nf3 and Bf4." },
  c5: { label: "...c5 (side attack on d4)", note: "Black hits d4 from the side: support the centre with c3." },
  g6: { label: "...g6 (fianchetto)", note: "Black puts the bishop on g7: build the setup and watch ...Bh6." },
  f5: { label: "...f5 (Dutch/Stonewall idea)", note: "Black grabs kingside space: develop normally and castle." },
  d6: { label: "...d6 (Pirc/Modern move order)", note: "A waiting move: play Nf3 and Bf4." },
  c6: { label: "...c6 (Slav/Caro-style)", note: "Black prepares ...d5 with the c-pawn: play Nf3 and Bf4." },
  nc6: { label: "...Nc6 (knight before pawns)", note: "The knight comes first: play Nf3 and take the centre if ...e5." },
  e5: { label: "...e5 (gambit try)", note: "Black offers the e5 pawn: take it." },
};

export const SYSTEM_TEXT = {
  targetPieces: {
    pawns: "The triangle on d4, c3 and e3; Slav lines use c4 and Nc3 instead of c3.",
    knights: "Nf3, then Nb1-d2 (Nc3 in Slav or Jobava lines).",
    bishops: "Bf4 outside the pawn chain before e3; Bd3 or Be2.",
    king: "Castle short once f1 is free.",
  },
  fallback: "If Black plays a move not in the tree, keep the London move list going or follow the pattern cue.",
};

export const SIDE_LESSON_WHY = {
  "side-365-setup-order-alt":
    "Another good move: Nf3 develops the knight first, and Bf4 can follow. It reaches the same London setup with the moves in a different order.",
  "side-365-slav-qb3":
    "Another good move: c4 pushes the c-pawn to c4 and challenges d5. It builds the London-Slav plan with Nc3, Qb3 and Rc1.",
  "side-365-kid-b6-qb3":
    "Another good move: Qb3 puts the queen on b3 to build the London shell against ...g6 and ...Bg7.",
  "side-365-kid-b6-qb1":
    "Another good move: Qb1 puts the queen on b1 to defend b2 and support b4 in the London shell against ...g6 and ...Bg7.",
  "side-365-grunfeld-h3":
    "Another good move: h3 pushes the h-pawn to h3 and stops ...Ng4 or ...Bg4 before you choose a square for the bishop.",
  "side-d02-queen-s-pawn-game-london-system-pterodactyl-variation":
    "Another good move: Bf4 brings the bishop outside the pawn chain to f4, where it eyes c7 and d6.",
};

export const SIDE_LESSON_TITLE = "Another way players handle this";

export const JOBOVA = {
  name: "Jobava London (2.Nc3) side line",
  plan: "Jobava idea: 2.Nc3 and 3.Bf4 with a quick e4 or Nb5 hitting c7. It is a separate opening, so it is offered only as an alternative side line; the main London answer stays 2.Bf4.",
  entryWhy:
    "Move the knight to c3: this is the Jobava move, preparing Bf4 and e4. Accepted only in this side line, never at the main 2.Bf4 position.",
  prompt: "Jobava London side line: find the Jobava move (2.Nc3 or Nb5). Accepted only here.",
  nodeWhy: {
    "sj-root":
      "Move the knight to c3: the Jobava move, preparing Bf4 and e4. Accepted only in this side line, never at the main 2.Bf4 position.",
    "sj-6149b4fe": "Move the bishop to f4: bring it outside the pawn chain; the knight on c3 supports a later e4 push.",
    "sj-3f5e4545": "Move the knight to b5: jump to b5 hitting c7 and d6 and force Black to answer on the queenside.",
    "sj-15be13a7": "Move the pawn to e3: support the centre and open the diagonal for the f1 bishop.",
    "sj-7bf6f06a": "Move the knight to c3: develop it and prepare Bf4 with e4.",
    "sj-3931da1e": "Move the bishop to d3: keep developing and watch the c7 and e4 squares.",
    "sj-4f59e147": "Move the queen to d2: keep developing and watch the c7 and e4 squares.",
    "sj-bf638bf3": "Move the pawn to e3: support the centre and open the diagonal for the f1 bishop.",
    "sj-c0638d86": "Move the pawn to e4: take space in the centre and keep developing.",
    "sj-cf682251": "Move the pawn to e3: support the centre and open the diagonal for the f1 bishop.",
  },
};

// Authored prompts for the 6 nodes that carry an authored prompt override.
// Position key prefix (first 2 fields) is enough to disambiguate; matched on
// the node's positionKey (board + turn + castling + ep).
export const AUTHORED_PROMPT = {
  "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -":
    "White to move: take the centre and open the c1 bishop's path.",
};

// Per-position overrides (key = positionKey). Used for authored nodes, the
// taught exceptions and the ...c5->d5 centre push.
export const POSITION_OVERRIDE = {
  // root (authored)
  "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -": {
    prompt: "White to move: take the centre and open the c1 bishop's path.",
    why: "Move the pawn to d4: claim the centre and open the diagonal for the bishop on f4.",
  },
  // ...d5 ...Nc6 Bf4 ...Bg4 (authored)
  "r2qkbnr/ppp1pppp/2n5/3p4/3P1Bb1/5N2/PPP1PPPP/RN1QKB1R w KQkq -": {
    prompt: "The bishop on g4 eyes your knight on f3. Play e3 to close the centre and let the queen defend f3.",
    why: "Move the pawn to e3: defend d4 and f4, free the f1 bishop and let the queen on d1 guard f3.",
  },
  // ...e5 gambit offered (authored)
  "rnbqkbnr/pppp1ppp/8/4p3/3P4/8/PPP1PPPP/RNBQKBNR w KQkq -": {
    prompt: "Black offered the e5 pawn. Take it.",
    why: "Take the pawn on e5 with the pawn: win a central pawn and leave Black without a centre.",
  },
  // ...e5 ...Bb4+ (authored)
  "rnbqk1nr/pppp1ppp/8/4P3/1b6/8/PPP1PPPP/RNBQKBNR w KQkq -": {
    prompt: "Black checks from b4. Block with c3, a London move that also supports d4.",
    why: "Move the pawn to c3: block the check and support d4 with a useful London move.",
  },
  // ...e5 ...Nc6 (authored)
  "r1bqkbnr/pppp1ppp/2n5/4P3/8/8/PPP1PPPP/RNBQKBNR w KQkq -": {
    prompt: "Black's knight is on c6 after the gambit. Develop the knight to f3.",
    why: "Move the knight to f3: develop it, protect the extra e5 pawn and get ready for Bf4 and e3.",
  },
  // ...e5 ...d6 (authored)
  "rnbqkbnr/ppp2ppp/3p4/4P3/8/8/PPP1PPPP/RNBQKBNR w KQkq -": {
    prompt: "Black's d6 pawn attacks the extra e5 pawn. Develop the knight to f3 and defend e5.",
    why: "Move the knight to f3: develop it and defend e5. If Black plays ...dxe5, the knight takes back on e5 and you stay a pawn up.",
  },
  // Teach exception nodes (taught move differs from the usual London move).
  // The usual London move is named in plain words, with no engine wording.
};

// Exception nodes are matched by the taught move + London move pair (the
// London move is stored internally in engine.londonMove).
export const EXCEPTION_WHY = {
  Nh4: "Move the knight to h4: the usual Ne5 does not work well here, so this move keeps the position balanced.",
  f3: "Move the pawn to f3: the usual Bxg4 does not work well here, so this move keeps the position safe.",
  e4: "Move the pawn to e4: take the centre now; the usual Bf4 does not work as well here.",
  Bh4: "Move the bishop to h4: keep it safe after ...h6; the usual Bxf6 does not work well here.",
  Kd1: "Move the king to d1: step off the e-file; the usual Bg5+ does not work well here.",
};

// ...c5 node: push d5 instead of the ...c5 pattern default.
export const MOVE_CLAUSE_OVERRIDE = {
  "c5-break|d5": "grab space in the centre and block Black's ...c5 pawn.",
  "c5-break|e4": "gain space in the centre and meet Black's ...c5.",
  "engine-deviation|a4": "gain space on the queenside and keep the London plan.",
  "fianchetto-g6|Bb1": "tuck the bishop on b1 and keep the London shell solid.",
  "fianchetto-g6|e4": "push e4 to take the centre and keep building the London shell.",
  "fianchetto-g6|d5": "push d5 to cramp Black and keep the London shell solid.",
};

// Pattern-specific clause for the plain move (aligned moves only; anything
// else falls back to a safe generic clause).
export const PATTERN_CLAUSE = {
  "pat-london-setup": "keep the London setup and improve your pieces.",
  "pat-bishop-f4": "develop it outside the pawn chain so it eyes c7 and d6.",
  "pat-pawn-triangle": "support d4 and build the pawn triangle.",
  "pat-knights": "cover the centre and keep the knight active.",
  "pat-bishop-retreat": "save it on the long diagonal, where it still supports e5.",
  "pat-bishop-d3": "aim at h7 and free f1 for castling.",
  "pat-castling": "keep the king safe and bring the rook toward the centre.",
  "pat-c5-break": "support d4 and keep the centre solid.",
  "pat-loose-piece": "take the loose piece or pawn before it gets away.",
  "pat-open-centre": "push a centre pawn to gain space and cramp Black.",
  "pat-minor-harassment": "answer Black's attacking piece and keep your pieces safe.",
  "pat-engine-deviation": "keep the London plan with the move that fits this position.",
  "pat-slav-c4": "build the London-Slav plan with c4 and Nc3 and hit d5.",
  "pat-fianchetto-g6": "keep building the London shell against ...g6 and ...Bg7.",
};

export const ENGINE_LABEL_TEXT = {
  londonChoice: "Playable London move",
  exception: "Careful: unusual move",
  sideWithin: "Good alternative",
  sidePlayable: "Playable alternative",
  sideConfirm: "Different try",
};
