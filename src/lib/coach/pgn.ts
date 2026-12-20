// @ts-nocheck
// Minimal PGN reader: headers + mainline SAN tokens + optional [%clk] comments.
// Only what Chess.com published PGNs need; no variations or annotations besides comments.

export function parsePgn(pgn) {
  const headers = {};
  let text = pgn.replace(/\r\n?/g, "\n");
  // Strip header lines from the front of the text.
  let rest = text;
  const headerRe = /^\s*\[([A-Za-z0-9_]+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/;
  const lines = rest.split("\n");
  let i = 0;
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === "") continue;
    const m = headerRe.exec(line);
    if (!m) break;
    headers[m[1]] = m[2].replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  }
  rest = lines.slice(i).join("\n");

  const moves = [];
  const tokenRe = /\{([^}]*)\}|(\S+)/g;
  let pendingClock = null;
  const clockRe = /\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/;
  let m;
  while ((m = tokenRe.exec(rest)) !== null) {
    if (m[1] !== undefined) {
      const clockMatch = clockRe.exec(m[1]);
      if (clockMatch) {
        pendingClock =
          Number(clockMatch[1]) * 3600 + Number(clockMatch[2]) * 60 + Number(clockMatch[3]);
      }
      continue;
    }
    const token = m[2];
    if (!token) continue;
    if (
      token === "1-0" ||
      token === "0-1" ||
      token === "1/2-1/2" ||
      token === "*" ||
      /^\d+\.+$/.test(token)
    ) {
      continue;
    }
    // Move number attached to a move, e.g. "1.e4" or "1...e5".
    let san = token;
    if (/^\d+\.+/.test(san)) san = san.replace(/^\d+\.+/, "");
    if (!san) continue;
    // Strip NAGs like $1 or !? annotations if present.
    san = san.replace(/^\$\d+$/, "");
    if (!san || san.startsWith("$")) continue;
    moves.push({ san, clockSeconds: pendingClock });
    pendingClock = null;
  }
  return { headers, moves };
}

/** Parse initial time control "180" or "180+2" or "180+0.5" into {initialSeconds, incrementSeconds}. */
export function parseTimeControl(tc) {
  if (tc === undefined || tc === null) return { initialSeconds: null, incrementSeconds: 0 };
  const text = String(tc).trim();
  if (text === "" || text === "-") return { initialSeconds: null, incrementSeconds: 0 };
  if (text === "1/10") return { initialSeconds: 36, incrementSeconds: 0 };
  // Chess.com daily games look like "1/259200" or "1/86400".
  const slash = /^(\d+)\/(\d+)$/.exec(text);
  if (slash) return { initialSeconds: Number(slash[2]) * Number(slash[1]), incrementSeconds: 0 };
  const parts = text.split("+");
  const initial = Number(parts[0]);
  const inc = parts.length > 1 ? Number(parts[1]) : 0;
  if (!Number.isFinite(initial)) return { initialSeconds: null, incrementSeconds: 0 };
  return { initialSeconds: initial, incrementSeconds: Number.isFinite(inc) ? inc : 0 };
}
