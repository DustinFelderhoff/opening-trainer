// Plain-language user-facing text for London content (Release 1, Track D).
// Original wording (CC0). Sized to the design-system plan
// work/design-system/plans/readable-explanations-20261225.md (S3 numbers):
//   - 110 characters per bubble text slot: node why/prompt, pattern cue/idea,
//     plan card body, side lesson why/entryWhy/prompt/why, side tail
//   - plan.name and family name <= 22 characters
//   - no unbroken token over 22 characters (and no banned wording: engine,
//     Stockfish, depth, centipawn, cp, book, [CONFIRM], evaluation)
// Internal provenance stays in internal-only fields (engine.*,
// engine.internalLabel, compact e.il / e.pv, coverage[].confirmInternal).
//
// Applied by scripts/apply-readable-text.mjs to the London next + compact
// payloads, then promote-london-next.mjs promotes the compact payload live.

export const LIMITS = {
  why: 110,
  prompt: 110,
  idea: 110,
  patternField: 110,
  planField: 110,
  planName: 22,
  familyName: 22,
  planBody: 110,
  sideLessonText: 110,
  engineLabel: 16,
  token: 22,
};

// Plain pattern cards (ids and node membership stay unchanged).
export const PATTERN_TEXT = {
  "pat-london-setup": {
    name: "The London setup and quiet improvements",
    trigger: "Quiet position: White is still building or improving the London setup.",
    cue: "Quiet position: play the next London setup or improvement move.",
    response: "d4, then Nf3, Bf4, e3, Nbd2, c3, Bd3 and O-O, plus small improvements.",
    idea: "it keeps the London setup and improves the pieces",
    strategy: "Build the same shell each game. Pawns d4 c3 e3, bishop f4, knights f3 d2, bishop d3, castled king.",
  },
  "pat-bishop-f4": {
    name: "Bishop outside the chain: Bf4",
    trigger: "The c1 bishop is home and White has not played e3 yet.",
    cue: "Bring the bishop to f4 before you play e3.",
    response: "Bf4, before the pawn on e3 blocks the c1-f4 diagonal.",
    idea: "it develops the bishop outside the pawn chain",
    strategy: "Play Bf4 before e3, or the e3 pawn blocks the c1-f4 diagonal. On f4 the bishop attacks c7 and d6.",
  },
  "pat-pawn-triangle": {
    name: "The d4-c3-e3 triangle",
    trigger: "Black attacks d4 with ...c5 or ...Nc6, or trades on d4.",
    cue: "Add a second defender to d4: build the pawn triangle.",
    response: "Play e3 and c3; after ...cxd4 recapture toward the centre.",
    idea: "it adds a defender to d4 and keeps the triangle solid",
    strategy: "A lone d4 pawn is a target. Pawns on d4, c3 and e3 protect each other. Answer ...c5 with c3 or e3.",
  },
  "pat-knights": {
    name: "Knights to f3 and d2",
    trigger: "The knights are home and White needs cover for d4, e5 and c4.",
    cue: "Bring a knight out to cover the centre without blocking c2.",
    response: "Nf3 first, then Nb1-d2, or Nc3 when the position asks.",
    idea: "it brings a knight out to cover the centre",
    strategy: "Nf3 defends d4 and covers e5. Nb1-d2 keeps c2 free for the c-pawn and covers c4 and e4.",
  },
  "pat-bishop-retreat": {
    name: "Bishop attacked by ...Bd6: step back to g3",
    trigger: "Black's bishop on d6 attacks your bishop on f4.",
    cue: "Your bishop on f4 is attacked: step back to g3.",
    response: "Bg3: save the bishop on the a1-h8 diagonal, still supporting e5.",
    idea: "it saves the bishop on g3 and keeps the long diagonal",
    strategy: "After ...e6 and ...Bd6, step back to g3 instead of trading. From g3 the bishop still supports a later Ne5.",
  },
  "pat-bishop-d3": {
    name: "Bd3 and the b1-h7 diagonal",
    trigger: "White has played e3, the c1 bishop is out and f1 is free.",
    cue: "Put the f1 bishop on d3 and get ready to castle.",
    response: "Bd3: aim at h7 and clear f1 for castling.",
    idea: "it puts the bishop on d3 aiming at h7 and frees f1",
    strategy: "On d3 the bishop looks at h7 next to a castled Black king. Moving it also frees f1 for castling short.",
  },
  "pat-castling": {
    name: "Castle short and connect the rooks",
    trigger: "White's pieces are out of the king's way and the centre is stable.",
    cue: "Get the king to safety: castle short.",
    response: "O-O: tuck the king on g1 and bring the h1 rook toward the centre.",
    idea: "it castles short, keeps the king safe and frees the rook",
    strategy: "Castling short puts the king on g1 and brings the h1 rook into play. Do it once the f1 bishop has moved.",
  },
  "pat-c5-break": {
    name: "Answering Black's ...c5 break",
    trigger: "Black pushes ...c5 and hits d4, or trades ...cxd4.",
    cue: "Black's c-pawn hits d4: support d4 or take on c5 if loose.",
    response: "c3 or e3 to support d4, recapture after a trade, dxc5 if loose.",
    idea: "it meets ...c5 by supporting d4 or taking on c5",
    strategy: "Against ...c5 add c3 or e3 to defend d4. After ...cxd4 recapture toward the centre; dxc5 if the pawn is loose.",
  },
  "pat-loose-piece": {
    name: "Take what hangs",
    trigger: "A piece or pawn is left undefended, or a capture is offered.",
    cue: "Look for a capture: is a piece or pawn really undefended?",
    response: "Take it: Bxd6, dxc5, Bxh6, Bxc6 or Nxe5 when loose.",
    idea: "it takes the loose piece or pawn before it escapes",
    strategy: "Check Black's last move for loose pieces. If a piece or pawn is undefended, take it. Count defenders first.",
  },
  "pat-open-centre": {
    name: "Push the centre: d5 and e4",
    trigger: "Black's centre is cramped or its c5 and d5 pawns block each other.",
    cue: "Look for a safe centre push: d5 or e4 gains space.",
    response: "d5 past ...c5, or e4 when Black's c5 and d5 pawns block.",
    idea: "it pushes a centre pawn to gain space and cramp Black",
    strategy: "When Black's c5 and d5 pawns block each other, d5 or e4 helps White. Push only when the pawn is safe.",
  },
  "pat-minor-harassment": {
    name: "Answer Black's piece attacks",
    trigger: "Black puts a bishop or knight on f5, g4, h6 or h5 to attack.",
    cue: "Black's piece attacks you: answer the threat or take a loose piece.",
    response: "Bf4 before e3 vs ...Bf5; e3 or h3 vs ...Bg4; Bxh6 if loose.",
    idea: "it answers Black's attacking piece and keeps your pieces safe",
    strategy: "When Black attacks a piece, respond at once. Meet ...Bf5 with Bf4, ...Bg4 with e3 or h3; take h6 if loose.",
  },
  "pat-engine-deviation": {
    name: "Keep the London plan",
    trigger: "Another move looks tempting, but a London move fits the position.",
    cue: "Play the London move for this position and keep your setup.",
    response: "Choose the London move the position asks for and keep the setup.",
    idea: "it keeps the London plan with the move that fits the position",
    strategy: "You need one answer per position. When another move looks tempting, keep the London move and your setup.",
  },
  "pat-slav-c4": {
    name: "London against the Slav (...c6)",
    trigger: "Black plays ...c6 and ...d5, with the bishop heading to f5 or g4.",
    cue: "Black holds d5 with c6: use c4 and Nc3, then Qb3 and Rc1.",
    response: "e3, c4, Nc3, Qb3 or Qc2 and Rc1; Bd3 and Ne2 vs ...Bg4.",
    idea: "it builds the London-Slav plan with c4 and Nc3 and hits d5",
    strategy: "Against ...c6 and ...d5, play c4 to strike d5 and Nc3 to defend e4. Qb3 aims at b7 and Rc1 takes the c-file.",
  },
  "pat-fianchetto-g6": {
    name: "London against ...g6 and ...Bg7",
    trigger: "Black fianchettoes with ...g6 and ...Bg7, with a pawn on d6 or d5.",
    cue: "Keep the London shell vs ...g6 and ...Bg7; pick Bh2, Qb3 or the centre push.",
    response: "Be2 or Bd3, h3, c3, Nbd2, O-O and Bh2 or Qb3; e4 or d5 when safe.",
    idea: "it keeps building the London shell against ...g6 and ...Bg7",
    strategy: "The g7 bishop eyes d4, but the triangle holds. Keep pieces on f4 and e2 or d3, add h3 and play Bh2 or Qb3.",
  },
};

// Plan cards: name <= 22 chars, fields short enough that the rendered card
// body "Middlegame plan: <name>. <fields joined>" is <= 110 chars.
export const MIDDLEGAME_TEXT = {
  "mg-main-triangle": {
    name: "Main London",
    structure: "pawns d4 c3 e3",
    pieceTargets: "knight to e5",
    pawnBreaks: "push e4 or c4",
    plans: "Ne5, e4, Re1",
    blackCounterplay: "...c5 and ...Bd6",
  },
  "mg-slav-c4": {
    name: "London-Slav",
    structure: "c4 against ...c6",
    pieceTargets: "rook to c1",
    pawnBreaks: "cxd5 opens c",
    plans: "Rc1, Qb3, Ne5",
    blackCounterplay: "...Bf5/...Bg4",
  },
  "mg-fianchetto-g6": {
    name: "Fianchetto",
    structure: "Black: g6, Bg7",
    pieceTargets: "Bh2, Qb3, e4",
    pawnBreaks: "e4 when safe",
    plans: "Bh2, Qb3, e4",
    blackCounterplay: "...c5, ...Nh5",
  },
  "mg-open-centre": {
    name: "Open centre",
    structure: "d5 or e4 pushed",
    pieceTargets: "queen a4 or b3",
    pawnBreaks: "dxc5, exd5",
    plans: "Qa4, Bb5, Ne5",
    blackCounterplay: "...e6, ...c5",
  },
};

export const FAMILY_TEXT = {
  d5: { label: "...d5 (closed centre)", note: "Black mirrors in the centre: build the London setup." },
  nf6: { label: "...Nf6 (Indian move order)", note: "A knight first: play Nf3 and let Black show the setup." },
  e6: { label: "...e6 (French/Slav-style centre)", note: "Black keeps the centre flexible: play Nf3 and Bf4." },
  c5: { label: "...c5 (side attack on d4)", note: "Black hits d4 from the side: support it with c3." },
  g6: { label: "...g6 (fianchetto)", note: "Black puts the bishop on g7: build the setup, watch ...Bh6." },
  f5: { label: "...f5 (Dutch/Stonewall idea)", note: "Black grabs kingside space: develop and castle." },
  d6: { label: "...d6 (Pirc/Modern move order)", note: "A waiting move: play Nf3 and Bf4." },
  c6: { label: "...c6 (Slav/Caro-style)", note: "Black prepares ...d5 with c6: play Nf3 and Bf4." },
  nc6: { label: "...Nc6 (knight before pawns)", note: "The knight comes first: play Nf3, take if ...e5." },
  e5: { label: "...e5 (gambit try)", note: "Black offers the e5 pawn: take it." },
};

export const SYSTEM_TEXT = {
  targetPieces: {
    pawns: "The d4-c3-e3 triangle; Slav lines use c4 and Nc3 instead of c3.",
    knights: "Nf3, then Nb1-d2 (Nc3 in Slav or Jobava lines).",
    bishops: "Bf4 outside the chain before e3; Bd3 or Be2.",
    king: "Castle short once f1 is free.",
  },
  fallback: "If Black leaves the tree, keep the London move list or pattern cue going.",
};

export const SIDE_LESSON_WHY = {
  "side-365-setup-order-alt":
    "Another good move: Nf3 develops the knight first; Bf4 follows. Same London setup, different order.",
  "side-365-slav-qb3":
    "Another good move: c4 hits d5 and builds the London-Slav plan with Nc3, Qb3 and Rc1.",
  "side-365-kid-b6-qb3":
    "Another good move: Qb3 builds the London shell against ...g6 and ...Bg7.",
  "side-365-kid-b6-qb1":
    "Another good move: Qb1 defends b2 and supports b4 against ...g6 and ...Bg7.",
  "side-365-grunfeld-h3":
    "Another good move: h3 stops ...Ng4 and ...Bg4 before you place the bishop.",
  "side-d02-queen-s-pawn-game-london-system-pterodactyl-variation":
    "Another good move: Bf4 puts the bishop outside the chain, eyeing c7 and d6.",
};

export const SIDE_LESSON_TITLE = "Another way players handle this";

export const JOBOVA = {
  name: "Jobava London (2.Nc3)",
  plan: "Jobava idea: 2.Nc3 and 3.Bf4 with e4 or Nb5 hitting c7. A side line only; 2.Bf4 stays the main answer.",
  entryWhy:
    "Move the knight to c3: the Jobava move, preparing Bf4 and e4. Accepted only here, never at 2.Bf4.",
  prompt: "Jobava London side line: find the Jobava move (2.Nc3 or Nb5). Accepted only here.",
  nodeWhy: {
    "sj-root":
      "Move the knight to c3: the Jobava move, preparing Bf4 and e4. Accepted only here.",
    "sj-6149b4fe": "Move the bishop to f4: bring it outside the chain; the c3 knight supports e4.",
    "sj-3f5e4545": "Move the knight to b5: hit c7 and d6 and force Black to answer.",
    "sj-15be13a7": "Move the pawn to e3: support the centre and open the f1 bishop's diagonal.",
    "sj-7bf6f06a": "Move the knight to c3: develop it and prepare Bf4 with e4.",
    "sj-3931da1e": "Move the bishop to d3: keep developing and watch c7 and e4.",
    "sj-4f59e147": "Move the queen to d2: keep developing and watch c7 and e4.",
    "sj-bf638bf3": "Move the pawn to e3: support the centre and open the f1 bishop's diagonal.",
    "sj-c0638d86": "Move the pawn to e4: take space in the centre and keep developing.",
    "sj-cf682251": "Move the pawn to e3: support the centre and open the f1 bishop's diagonal.",
  },
};

// Per-position overrides (key = positionKey) for the 6 authored nodes and the
// taught exceptions (also keyed by taught move in EXCEPTION_WHY).
export const POSITION_OVERRIDE = {
  "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -": {
    prompt: "White to move: take the centre and open the c1 bishop's path.",
    why: "Move the pawn to d4: claim the centre and open the bishop's diagonal.",
  },
  "r2qkbnr/ppp1pppp/2n5/3p4/3P1Bb1/5N2/PPP1PPPP/RN1QKB1R w KQkq -": {
    prompt: "The bishop on g4 eyes f3. Play e3 to close the centre and guard f3.",
    why: "Move the pawn to e3: defend d4 and f4, free f1 and let the queen guard f3.",
  },
  "rnbqkbnr/pppp1ppp/8/4p3/3P4/8/PPP1PPPP/RNBQKBNR w KQkq -": {
    prompt: "Black offered the e5 pawn. Take it.",
    why: "Take the pawn on e5 with the pawn: win a central pawn and empty Black's centre.",
  },
  "rnbqk1nr/pppp1ppp/8/4P3/1b6/8/PPP1PPPP/RNBQKBNR w KQkq -": {
    prompt: "Black checks from b4. Block with c3, a London move that helps d4.",
    why: "Move the pawn to c3: block the check and support d4.",
  },
  "r1bqkbnr/pppp1ppp/2n5/4P3/8/8/PPP1PPPP/RNBQKBNR w KQkq -": {
    prompt: "Black's knight is on c6. Develop the knight to f3.",
    why: "Move the knight to f3: develop it, protect e5 and prepare Bf4 and e3.",
  },
  "rnbqkbnr/ppp2ppp/3p4/4P3/8/8/PPP1PPPP/RNBQKBNR w KQkq -": {
    prompt: "The d6 pawn attacks e5. Develop the knight to f3 and defend e5.",
    why: "Move the knight to f3: defend e5. If ...dxe5, the knight takes back and you stay a pawn up.",
  },
};

export const EXCEPTION_WHY = {
  Nh4: "Move the knight to h4: the usual Ne5 does not work well here, so this move is safer.",
  f3: "Move the pawn to f3: the usual Bxg4 does not work well here, so this move is safer.",
  e4: "Move the pawn to e4: take the centre; the usual Bf4 does not work as well here.",
  Bh4: "Move the bishop to h4: keep it safe after ...h6; the usual Bxf6 does not work well here.",
  Kd1: "Move the king to d1: step off the e-file; the usual Bg5+ does not work well here.",
};

export const MOVE_CLAUSE_OVERRIDE = {
  "c5-break|d5": "grab space in the centre and block ...c5.",
  "c5-break|e4": "gain space in the centre and meet ...c5.",
  "engine-deviation|a4": "gain space on the queenside and keep the London plan.",
  "fianchetto-g6|Bb1": "put the bishop on b1 and keep the London shell solid.",
  "fianchetto-g6|e4": "push e4 to take the centre and keep building the shell.",
  "fianchetto-g6|d5": "push d5 to cramp Black and keep the shell solid.",
};

export const PATTERN_CLAUSE = {
  "pat-london-setup": "keep the London setup and improve your pieces.",
  "pat-bishop-f4": "develop it outside the pawn chain to eye c7 and d6.",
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
  londonChoice: "London move",
  exception: "Unusual move",
  sideWithin: "Good alternative",
  sidePlayable: "Playable move",
  sideConfirm: "Different try",
};
