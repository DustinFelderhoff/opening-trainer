import { useEffect, useState } from "react";

export interface CrushPunishProps {
  /** Position after the opponent's mistake, you to move. */
  fen: string;
  /** The mistake, UCI. */
  playedUci: string;
  /** Your winning line, UCI. */
  line: string[];
}

/** One plain line on how a Crush puzzle's mistake is punished; loads its logic on demand. */
export function CrushPunish({ fen, playedUci, line }: CrushPunishProps) {
  const [text, setText] = useState<string | null>(null);
  const key = line.join(",");
  useEffect(() => {
    let alive = true;
    import("../lib/punish")
      .then((module) => {
        if (!alive) return;
        const facts = module.explainPunish({
          fenAfter: fen,
          opponentMove: playedUci,
          line: key ? key.split(",") : [],
        });
        setText(facts.after.length > 0 ? facts.after.join(" ") : null);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [fen, playedUci, key]);
  return text ? (
    <p data-crush-punish className="break-words text-ink">
      {text}
    </p>
  ) : null;
}
