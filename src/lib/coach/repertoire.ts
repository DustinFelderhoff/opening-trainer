// @ts-nocheck
// Repertoire check against app/src/data/repertoire.json (read-only) and opening cards.
// The app's repertoire is CC0 line data (London System as White, Caro-Kann as Black).
function buildTrie(lines) {
  const root = { children: new Map(), lineIds: new Set() };
  for (const line of lines) {
    let node = root;
    for (const san of line.moves) {
      let child = node.children.get(san);
      if (!child) {
        child = { children: new Map(), lineIds: new Set() };
        node.children.set(san, child);
      }
      // Every node along a line records the lines passing through it, so an edge's
      // child.lineIds is the number of repertoire lines endorsing that continuation.
      child.lineIds.add(line.id);
      node = child;
    }
  }
  return root;
}

export function buildRepertoireTries(repertoire) {
  const whiteLines = repertoire.openings.filter((o) => o.color === "white");
  const blackLines = repertoire.openings.filter((o) => o.color === "black");
  return {
    white: {
      root: buildTrie(whiteLines),
      lineById: new Map(whiteLines.map((l) => [l.id, l])),
    },
    black: {
      root: buildTrie(blackLines),
      lineById: new Map(blackLines.map((l) => [l.id, l])),
    },
  };
}

export function openingFamily(userColor, moves) {
  const first = moves.filter((m) => m.byUser).slice(0, 5).map((m) => m.san);
  if (userColor === "white") {
    if (first[0] === "d4" && first.includes("Bf4")) return "London System";
    if (first[0] === "d4") return "White 1.d4 (no Bf4 in first 5 moves)";
    if (first[0] === "e4") return "White 1.e4 (outside London repertoire)";
    if (first[0] === "c4") return "White 1.c4 (outside London repertoire)";
    return `White other first move (${first[0] || "none"})`;
  }
  if (first[0] === "c6") return "Caro-Kann Defense";
  if (first[0] === "e5") return "Black 1...e5 (outside Caro-Kann repertoire)";
  if (first[0] === "c5") return "Black 1...c5 (outside Caro-Kann repertoire)";
  if (first[0] === "d5") return "Black 1...d5 (outside Caro-Kann repertoire)";
  if (first[0] === "Nf6") return "Black 1...Nf6 (outside Caro-Kann repertoire)";
  return `Black other first move (${first[0] || "none"})`;
}

function candidatesFromNode(node, trie) {
  const list = [];
  for (const [san, child] of node.children.entries()) {
    list.push({
      san,
      lineIds: [...child.lineIds],
      endorsement: child.lineIds.size,
      lineName: child.lineIds.size > 0 ? trie.lineById.get([...child.lineIds][0])?.name ?? null : null,
    });
  }
  list.sort((a, b) => b.endorsement - a.endorsement || a.san.localeCompare(b.san));
  return list;
}

/**
 * Walk one analysed game along the repertoire trie for the user's colour.
 * Reports the first user move outside the repertoire and the first opponent move
 * outside the lines, plus how the game went (from the analysis record).
 */
export function checkRepertoire(analysis, tries) {
  const trie = tries[analysis.userColor];
  const moveByPly = new Map(analysis.moves.map((m) => [m.ply, m]));
  const prefixSan = [];
  let node = trie.root;
  let active = true;
  let lastInBookPly = 0;
  let userLastInBookPly = null;
  let userInBookMoves = 0;
  let userMovesTotal = 0;
  let userDeviation = null;
  let opponentDeviation = null;
  for (const m of analysis.moves) {
    if (m.byUser) userMovesTotal += 1;
    if (!active) continue;
    const child = node.children.get(m.san);
    if (child) {
      prefixSan.push(m.san);
      node = child;
      lastInBookPly = m.ply;
      if (m.byUser) {
        userLastInBookPly = m.ply;
        userInBookMoves += 1;
      }
      continue;
    }
    const candidates = candidatesFromNode(node, trie);
    const fenBefore = m.fenBefore || moveByPly.get(m.ply)?.fenBefore || analysis.positions[m.ply - 1].fen;
    if (m.byUser) {
      userDeviation = {
        ply: m.ply,
        moveNumber: m.moveNumber,
        san: m.san,
        uci: m.uci,
        fen: fenBefore,
        fenAfter: m.fenAfter,
        prefixSan: [...prefixSan],
        candidates: candidates.map(({ san }) => san),
        candidateDetails: candidates,
        classification: m.classification,
        winPctLoss: m.winPctLoss,
        cpLoss: m.cpLoss,
        bestMove: m.bestMove,
        inBookUntilPly: userLastInBookPly,
      };
    } else {
      opponentDeviation = {
        ply: m.ply,
        moveNumber: m.moveNumber,
        san: m.san,
        uci: m.uci,
        fen: fenBefore,
        fenAfter: m.fenAfter,
        prefixSan: [...prefixSan],
        inBookUntilPly: lastInBookPly,
      };
    }
    active = false;
  }
  const family = openingFamily(analysis.userColor, analysis.moves);
  return {
    family,
    color: analysis.userColor,
    repertoireLines: trie.lineById.size,
    lastInBookPly,
    userLastInBookPly,
    userInBookMoves,
    userMovesTotal,
    userDeviation,
    opponentDeviation,
    result: analysis.result,
  };
}

function sha1Hex(text) {
  const bytes = new TextEncoder().encode(String(text));
  const ml = bytes.length * 8;
  const withPad = new Uint8Array((((bytes.length + 9 + 63) >> 6) << 6));
  withPad.set(bytes);
  withPad[bytes.length] = 0x80;
  const dv = new DataView(withPad.buffer);
  dv.setUint32(withPad.length - 8, Math.floor(ml / 0x100000000), false);
  dv.setUint32(withPad.length - 4, ml >>> 0, false);
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  const rol = (n, s) => ((n << s) | (n >>> (32 - s))) >>> 0;
  for (let off = 0; off < withPad.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 80; i++) w[i] = rol(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1) >>> 0;
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      let f, k;
      if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
      else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
      else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
      else { f = b ^ c ^ d; k = 0xca62c1d6; }
      const t = (rol(a, 5) + (f >>> 0) + e + k + w[i]) >>> 0;
      e = d; d = c; c = rol(b, 30); b = a; a = t;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
  }
  const out = new Uint8Array(20);
  const odv = new DataView(out.buffer);
  odv.setUint32(0, h0, false); odv.setUint32(4, h1, false); odv.setUint32(8, h2, false); odv.setUint32(12, h3, false); odv.setUint32(16, h4, false);
  return [...out].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function shortHash(text) {
  return sha1Hex(text).slice(0, 10);
}
/**
 * Groups user deviations by position (FEN + side to move) into drillable opening cards:
 * position + the repertoire move(s) the user should play there.
 */
export function buildOpeningDeviationCards(analyses, checks) {
  const groups = new Map();
  for (let i = 0; i < analyses.length; i++) {
    const analysis = analyses[i];
    const dev = checks[i]?.userDeviation;
    if (!dev) continue;
    if (!dev.candidates || dev.candidates.length === 0) continue;
    const key = `${dev.fen}|${analysis.userColor}`;
    if (!groups.has(key)) {
      groups.set(key, {
        fen: dev.fen,
        sideToMove: analysis.userColor,
        family: checks[i].family,
        moveNumber: dev.moveNumber,
        prefixSan: dev.prefixSan,
        candidateDetails: dev.candidateDetails,
        sources: [],
      });
    }
    groups.get(key).sources.push({
      gameUrl: analysis.url,
      gameDate: analysis.date,
      ply: dev.ply,
      playedSan: dev.san,
      playedUci: dev.uci,
      classification: dev.classification,
      winPctLoss: dev.winPctLoss,
      cpLoss: dev.cpLoss,
      bestMoveSan: dev.bestMove?.san ?? null,
      result: analysis.result,
    });
  }
  const cards = [];
  for (const [, g] of groups) {
    const acceptableMoves = g.candidateDetails.map((c) => c.san);
    const bookMove = acceptableMoves[0];
    const prefix = g.prefixSan.length > 0 ? g.prefixSan.join(" ") : "(start)";
    const sideLabel = g.sideToMove === "white" ? "White" : "Black";
    let classified = 0;
    let mistakes = 0;
    let blunders = 0;
    for (const s of g.sources) {
      if (s.classification && s.classification !== "ok") {
        classified += 1;
        if (s.classification === "mistake") mistakes += 1;
        if (s.classification === "blunder") blunders += 1;
      }
    }
    cards.push({
      id: `od-${shortHash(`${g.fen}|${g.sideToMove}`)}`,
      type: "opening_deviation",
      title: `${g.family} (${sideLabel}) — move ${g.moveNumber}: find the repertoire move`,
      opening: { family: g.family, color: g.sideToMove },
      fen: g.fen,
      sideToMove: g.sideToMove,
      moveNumber: g.moveNumber,
      prefixSan: g.prefixSan,
      acceptableMoves,
      bookMove,
      candidateLines: g.candidateDetails,
      sources: g.sources,
      sourceCount: g.sources.length,
      deviationStats: {
        games: g.sources.length,
        classified,
        inaccuracies: g.sources.filter((s) => s.classification === "inaccuracy").length,
        mistakes,
        blunders,
        results: countResults(g.sources.map((s) => s.result)),
      },
    });
  }
  cards.sort((a, b) => b.sourceCount - a.sourceCount || a.moveNumber - b.moveNumber);
  return cards;
}

export function countResults(results) {
  const out = { win: 0, draw: 0, loss: 0 };
  for (const r of results) {
    if (out[r] !== undefined) out[r] += 1;
  }
  return out;
}
