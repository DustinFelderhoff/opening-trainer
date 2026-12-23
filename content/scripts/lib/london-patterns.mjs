// Pattern cards for the London tree. Original text (CC0 dedication).
// A pattern is a recurring structure/motif the learner should recognise, not a
// variation name. Every tree node references exactly one pattern id; the builder
// lists member nodes in app/content/london/patterns.json (exampleNode + miniFen).
//
// Fields authored here:
//  - trigger:  what Black did / the position feature the learner should see
//  - cue:      one-line coach bubble hint shown before the answer (no SAN answer)
//  - response: the one reply/plan the pattern trains (one sentence)
//  - idea:     short clause reused in generated node "why" text
//  - strategy: 2-3 original sentences: the plan behind the pattern

export const PATTERNS_SOURCE =
  "Original text (CC0 dedication) authored by curriculum-designer; pattern member nodes and mini-diagram FENs are generated from app/content/london/tree.json by scripts/build-london-tree.mjs. Chess facts verified against chess.js and Stockfish 17.1 lite-single.";

export const PATTERNS = [
  {
    id: "pat-london-setup",
    name: "The London setup: one move order",
    trigger:
      "The start of the game or a quiet Black reply: White is assembling the system and there is no direct threat to answer.",
    cue: "Quiet position - play the next London setup move from the one move order, never a random developing move.",
    response: "1.d4, then Nf3, Bf4, e3, Nbd2, c3, Bd3 and O-O in the order Black allows; the pieces end on the same squares.",
    idea: "it follows the single London move order (d4, Nf3, Bf4, e3, Nbd2, c3, Bd3, O-O)",
    strategy:
      "White wants the same healthy shell every game: a pawn on d4 with c3 and e3 behind it, the c1 bishop outside the pawn chain on f4, knights on f3 and d2, the f1 bishop on d3 and the king castled. Because the target placement never changes, Black's move order only changes the order of White's moves, not the plan. Learn the order once and apply it whichever way Black develops.",
  },
  {
    id: "pat-bishop-f4",
    name: "Bishop outside the chain: Bf4",
    trigger: "The c1 bishop is still at home (or has been given a quiet moment) and White's e-pawn has not yet gone to e3.",
    cue: "The bishop is still home and the pawn chain is not closed - bring it outside the chain before playing e3.",
    response: "Bf4, before e3 blocks the c1-d2-e3-f4 diagonal.",
    idea: "Bf4 develops the bishop outside the pawn chain, where it eyes c7 and d6 and is not boxed in by White's own e-pawn",
    strategy:
      "The London bishop belongs outside the pawn chain. Once White plays e3, the pawn on e3 blocks the bishop's own diagonal from c1 to f4, so the bishop must come out first or not at all. On f4 it attacks the c7 pawn and the d6 square and is protected the moment e3 arrives.",
  },
  {
    id: "pat-pawn-triangle",
    name: "The d4-c3-e3 triangle",
    trigger: "Black's ...c5 or ...Nc6 puts a second attacker on d4, or a centre pawn is captured and needs to be recaptured.",
    cue: "Black is hitting d4 from the side or a pawn trade is on - build the triangle and recapture toward the centre.",
    response: "Support d4 with e3 and c3 in the order that fits; when Black trades on d4, recapture with the c- or e-pawn so a pawn still stands on d4.",
    idea: "it adds a second pawn defender to d4 (or restores the d4 pawn), keeping the London centre solid",
    strategy:
      "A single pawn on d4 is a target; a pawn triangle on d4, c3 and e3 is a fortress. When Black plays ...c5 or ...Nc6 the answer is not a pawn grab but another defender: c3 (or e3 first when the bishop is already out). If Black exchanges on d4, recapture with the c-pawn or e-pawn so the centre pawn returns and the structure stays healthy.",
  },
  {
    id: "pat-knights",
    name: "Knights to f3 and d2",
    trigger: "The knights are still on their starting squares and White needs cover for d4, e5, c4 and f3.",
    cue: "Time to bring a knight into play - choose the square that covers the centre and does not block the c-pawn.",
    response: "Nf3 first, then Nb1-d2 (or Nc3 only when the position demands it).",
    idea: "the knight moves to its London square, covering the central squares without blocking the c-pawn",
    strategy:
      "White's knights do quiet but essential work. Nf3 defends d4 and covers e5, so Black cannot jump a knight into e5 or win the centre freely. Nb1-d2 keeps the c2 square clear for the c-pawn, covers c4 and e4 and later supports the e5 outpost; c3 is the square the c-pawn needs, so the b1 knight usually belongs on d2.",
  },
  {
    id: "pat-bishop-retreat",
    name: "Bishop hit by ...Bd6: retreat to g3",
    trigger: "Black's bishop arrives on d6 (after ...e6) and attacks the London bishop on f4; Black still has the ...Qxd6 recapture available.",
    cue: "Your bishop on f4 is attacked - step back along the diagonal instead of trading it off.",
    response: "Bg3: save the bishop on the a1-h8 diagonal, where it still supports e5.",
    idea: "Bg3 saves the bishop, keeps it on the a1-h8 diagonal and leaves it supporting the e5 square",
    strategy:
      "When Black plays ...e6 and ...Bd6, the bishop attacks f4. White steps back to g3 rather than trading: from g3 the bishop stays on the long diagonal, supports a later Ne5 and cannot be pushed around by Black's pawns. The bishop is doing its job outside the chain; do not hand it over for free.",
  },
  {
    id: "pat-bishop-d3",
    name: "Bd3 and the b1-h7 diagonal",
    trigger: "White's e-pawn has left e2, the c1 bishop is already developed and f1 is free for the other bishop.",
    cue: "The f1 bishop is still home and the diagonal is open - put it on the b1-h7 diagonal and get ready to castle.",
    response: "Bd3, aiming at h7 and clearing f1 for castling.",
    idea: "Bd3 puts the f1 bishop on the b1-h7 diagonal aimed at the black king and clears f1 for castling",
    strategy:
      "The f1 bishop is White's attacking piece in the slow positions. On d3 it stares at h7, the pawn next to a castled Black king, and the bishop and queen can eventually line up against that diagonal. Moving it also vacates f1, so castling short becomes a legal move and the rook comes to f1 (or e1) with tempo on the centre.",
  },
  {
    id: "pat-castling",
    name: "Castle short, connect the rooks",
    trigger: "White's pieces are out of the king's way and Black has castled or is about to; the centre is stable.",
    cue: "The centre is stable and the pieces are out - get the king to safety and the rook into play.",
    response: "O-O: castle short, tuck the king on g1 and bring the h1 rook toward the centre.",
    idea: "O-O tucks the king away on g1 and brings the h1 rook toward the centre",
    strategy:
      "Castling is a developing move in the London: the king leaves the a5-e1 diagonal and the h1 rook joins the game. White usually castles as soon as the f1 bishop has moved and the centre is not about to open with check. The rook then supports the centre or uses the e-file once the position opens.",
  },
  {
    id: "pat-c5-break",
    name: "The ...c5 break against d4",
    trigger: "Black pushes ...c5 or ...c5xd4, trying to trade off the pawn on d4 from the side.",
    cue: "Black's c-pawn is the challenger to d4 - decide: support, trade or punish the pawn that just stepped away from home.",
    response: "c3 (or e3) to support d4, recapture on d4 when Black trades, and take on c5 with dxc5 when the c-pawn is loose.",
    idea: "it answers Black's ...c5 break: support d4 with c3, or capture on c5 when the pawn is undefended",
    strategy:
      "Black's main counter in the London is ...c5. If the c-pawn attacks d4, add a defender with c3 (or e3 if the bishop is already out) and keep the triangle. If Black exchanges on d4, recapture toward the centre. If the c-pawn advances without support - after the d-pawn has moved or when nothing guards c5 - then dxc5 wins the pawn; check whether the c5 pawn has a defender before choosing between c3 and dxc5.",
  },
  {
    id: "pat-loose-piece",
    name: "Take what hangs: the captures the engine demands",
    trigger: "A capture is available (a piece or pawn left undefended, or a trade the engine starts) - for example ...Bd6 after the c-pawn has left c7, ...Bh6 offering the bishop, or an undefended c5 pawn.",
    cue: "Look for a capture: is a piece or pawn actually defended, and does the engine's line start with taking it?",
    response: "Take it (Bxd6, dxc5, Bxh6, Bxc6, Nxe5 and similar) when it is the engine's first choice.",
    idea: "it takes material the position allows; the engine's first choice here is a capture",
    strategy:
      "Black's piece moves have to be checked for loose pieces. The same ...Bd6 is a good move when ...d5 allows the queen to recapture on d6, and a blunder when Black has not played ...d5 and the c-pawn has left c7: then Bxd6 simply wins the bishop. The c-pawn on c5 is loose in several lines; dxc5 takes it when it is undefended. Read the defenders before reciting the system.",
  },
  {
    id: "pat-h3-prophylaxis",
    name: "h3 prophylaxis",
    trigger: "Black has a knight on f6 and a bishop that wants g4 or g5; a pin or ...Ng4 idea is in the air and White is not in a hurry.",
    cue: "Black's bishop or knight is looking at g4 - make the little pawn move that takes the square away before the attack lands.",
    response: "h3: give the king air on h2 and deny g4 to Black's bishop and knight.",
    idea: "h3 gives the king a flight square on h2 and takes g4 away from Black's bishop and knight before the attack arrives",
    strategy:
      "h3 is the quiet British move of the London: it does not attack anything but removes the g4 square from Black's bishop and knight and gives the king a bolthole on h2. It is worth a tempo when Black still has both a bishop on c8 and a knight on f6, because the pin or the ...Ng4 jump is much stronger before White has castled safely.",
  },
  {
    id: "pat-ne5-outpost",
    name: "The Ne5 outpost",
    trigger: "White is castled, the bishop sits on g3 (supporting e5) and Black's knight on c6 is the natural defender of that square.",
    cue: "Your bishop on g3 and the centre are ready - look for the knight jump that lands on the strong outpost.",
    response: "Ne5: the knight jumps to e5, supported by the g3 bishop, hitting c6 and f7.",
    idea: "Ne5 puts the knight on its best London outpost, supported by the g3 bishop, and hits c6 and f7",
    strategy:
      "Once the setup is complete White often has no further obvious developing move, and that is when the position needs a plan: the knight jump to e5. The g3 bishop supports the knight on e5 along the g3-f4-e5 diagonal, and a knight on e5 attacks the c6 knight and the f7 pawn. If Black trades on e5, the bishop recaptures and keeps the tall pawn structure and the two bishops.",
  },
  {
    id: "pat-open-centre",
    name: "Push the centre: d5 and e4",
    trigger: "Black has not closed the centre or has blocked its own pawns on c5/d5; White has space to advance a centre pawn safely.",
    cue: "Black's centre pawns are in each other's way - look for the pawn push that gains space past them.",
    response: "d5 (past ...c5) or e4 (when Black's c5 and d5 pawns stand side by side).",
    idea: "it pushes a centre pawn past Black's blocked centre, gaining space and cramping Black's pieces",
    strategy:
      "The London is not always slow. When Black's pawns on c5 and d5 block each other, d5 or e4 changes the structure in White's favour: e4 attacks d5 and is defended by the knight on c3, while d5 stops Black from ever freeing the centre with ...c5. Push only when the pawn is safe and the centre does not open your own king to check.",
  },
  {
    id: "pat-minor-harassment",
    name: "When Black harasses with ...Bf5, ...Bg4, ...Bh6 or ...Nh5",
    trigger: "Black develops a bishop or knight to f5, g4 or h6, or sends a knight to h5, to hit your bishop, knight or queen.",
    cue: "Black's minor piece is poking at your setup - answer the threat or grab the bishop when it steps into range.",
    response: "Bf4 before e3 against ...Bf5, e3 or h3 against ...Bg4, and Bxh6 when ...Bh6 offers the bishop; keep pieces defended.",
    idea: "it answers Black's minor-piece harassment: keeps the bishop outside the chain, exchanges when Black offers it, or kicks it with h3",
    strategy:
      "Black sometimes develops a bishop or knight to a square that hits White's pieces. Against ...Bf5 the London bishop still comes to f4 before e3. Against ...Bg4 the e-pawn or h3 breaks the pin or the attack on the knight, and against ...Bh6 the bishop on h6 is offered for trade: Bxh6 takes it, and if the knight recaptures on h6 it lands on a poor square while White takes the centre with e4. Watch whether the attacking piece is defended before grabbing it.",
  },
  {
    id: "pat-engine-deviation",
    name: "Engine says: when the book move is not best",
    trigger: "The routine London move is clearly weaker here and the engine's first choice is a different piece move (a bishop check like Bb5, a queen sortie, a knight to c3, or another direct move).",
    cue: "Engine check: the routine London move is not the engine's first choice in this position - find the move Stockfish prefers.",
    response: "Play the engine's first choice; it replaces the routine London move in this specific position.",
    idea: "the engine's first choice replaces the routine London move in this position",
    strategy:
      "A repertoire is a starting point, not a straitjacket. In some positions the engine's first choice is not the routine London development move at all: a bishop check on b5, a queen move to a4, a knight to c3, or an immediate central push scores clearly better. Learn these positions as engine answers with their evaluations; the pattern is recognising the trigger (Black's last move made the routine plan too slow) and trusting the calculation over the habit.",
  },
];

export const PATTERN_IDS = new Set(PATTERNS.map((p) => p.id));
