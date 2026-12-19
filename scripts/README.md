# Build scripts

## `build-repertoire.mjs` (`npm run repertoire`)

Downloads the five TSV files (`a.tsv` … `e.tsv`) from
[lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) and builds
`src/data/repertoire.json`, which is committed so the app works fully offline.

- **Source:** `https://raw.githubusercontent.com/lichess-org/chess-openings/master/{a,b,c,d,e}.tsv`
- **Licence of the source data:** CC0 1.0 Public Domain Dedication (the dataset's
  `README` dedicates the opening names and PGN move lists to the public domain).
- **Selection:** rows whose `name` contains `London System` (the user plays White), or
  whose `name` starts with `Caro-Kann Defense` (the user plays Black).
- **Validation:** every PGN is loaded with `chess.js` (`loadPgn`) and its SAN history is
  replayed on a fresh board. Rows that fail are skipped and reported.
- **Output shape:**

  ```json
  {
    "source": "lichess-org/chess-openings (CC0)",
    "generated": "2026-12-19T00:00:00.000Z",
    "openings": [
      {
        "id": "d02-london-system",
        "name": "London System",
        "eco": "D02",
        "color": "white",
        "moves": ["d4", "d5", "Bf4"]
      }
    ]
  }
  ```

  `moves` is the full SAN move list from the start position, starting with White's
  first move. `color` is the side the user plays for that line.

Re-run the script only when refreshing the repertoire; no other chess content is
invented or edited by hand.

## `generate-icons.mjs` (`npm run icons`)

Draws the original Opening Trainer artwork (a cream pawn on a pine roundel) from
scratch with a small built-in PNG encoder, writing:

- `public/icons/icon-192.png`
- `public/icons/icon-512.png`
- `public/icons/icon-maskable-512.png`
- `public/favicon.svg`

No third-party image assets are used for the app icon.
