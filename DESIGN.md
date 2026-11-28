# IMD Picks design system

Taken from the final source: `src/styles.css`, `src/App.tsx` and `src/components/`. Premium dark sports
intelligence with emerald, cyan and gold accents. One page, hash routes.

## Color tokens (`src/styles.css` `:root`)

| Token | Value | Use |
| --- | --- | --- |
| `--bg` | `#070b10` | Page. Two faint radial glows, cyan top right and emerald top left |
| `--surface` | `#0d141b` | Cards, aside, sheets, report panels |
| `--surface-2` | `#131d26` | Hover, notes, secondary buttons |
| `--surface-3` | `#1a2833` | Pressed, bar tracks, empty logo dots |
| `--line` / `--line-2` | `#233340` / `#33495a` | Borders at rest / hover |
| `--text` | `#e9f1f3` | Body text, focus ring, selected chip fill |
| `--muted` | `#9db0ba` | Secondary text |
| `--emerald` | `#2ee6a0` | Primary action, selected game, Bet, positive EV, done stage |
| `--emerald-ink` | `#03140d` | Text on emerald |
| `--cyan` | `#46cdf2` | Links, league names, active stage, sport line art |
| `--gold` | `#f2c14e` | Slip count, "On your slip", No bet, market-implied tick |
| `--bad` | `#ff8a80` | Errors, failures, losses |

Declared contrast (computed from the hex pairs, not measured in a browser): text on bg about 17:1, muted on
surface about 8.5:1, emerald-ink on emerald about 13:1, cyan on bg about 10:1, gold on its badge fill about 9:1.
Only a dark theme exists (`color-scheme: dark`), by design.

## Typography

- Family: `Inter, ui-sans-serif, system-ui, …` (no web font is downloaded; Inter is used when installed).
- One scale of five sizes per width: `--t-xs` 13, `--t-s` 15 (body), `--t-m` 17, `--t-l` 22, `--t-xl` 30 at
  phone width and 44 from 900px.
- Weights: 400 body, 600 controls and labels, 700 headings and figures.
- Line height 1.5 body, 1.2 headings. `letter-spacing: -0.02em` on h1 only. No tracked capitals, no eyebrows.
- Numbers use `font-variant-numeric: tabular-nums`. Text measure is capped at 70ch (lede 56ch).
- Headline: "You select the games. The Swarm does the thinking." The second sentence is emerald. It's set in
  sentence case, not the brief's capitals, so it passes the casing check and stays readable.

## Spacing, radius, motion

- Spacing steps `--s1`…`--s7`: 4, 8, 12, 16, 24, 32, 48px.
- Radius `--radius` 14px (cards, sheets), `--radius-s` 10px (buttons, inputs), pills 999px.
- Transitions name their properties (background-color, border-color, color, transform, width) at 0.12 to 0.25s
  with `--ease: cubic-bezier(.2,.7,.2,1)`. Never `transition: all`.
- Continuous motion runs only where something real is happening. The skeleton shimmer plays while games load.
  The active research stage pulses. The agent lanes scan only while the contract says the job is pending.
  `prefers-reduced-motion: reduce` turns off every animation and transition.

## Components

| Component | Source | Notes |
| --- | --- | --- |
| Header | `App.tsx` `.top` | Sticky, blurred. Brand, desktop nav (≥900px), Slip button with gold count (<1100px), Connect |
| Section nav | `App.tsx` `.mnav` | Phones only: a scrollable pill row under the header |
| Hero | `App.tsx` `.hero` | Headline and one line. From 900px, a 2x2 panel of sport line art |
| Sport art | `SportArt.tsx` | Original SVG line drawings of a court, rink, field, diamond, pitch, tennis court and octagon. Decorative |
| Sport filters | `Games.tsx` `.chips` | All plus 7 sports with live counts, `aria-pressed`. Scrolls sideways on phones, wraps on desktop |
| Search | `Games.tsx` `.search` | Visually hidden label, 44px tall |
| Game card | `Games.tsx` `.game` | One `<button aria-pressed>`. League and time, both sides with logos, venue or card and line, then "Add to slip", "On your slip" or "Starts too soon". The selected card gets an emerald border and art. Hover lifts 1px |
| Selection builder | `Slip.tsx` | Count and meter, removable games, price split (0.5 + 0.5 = 1 IMD), limits text, Review button. Sticky aside from 1100px; bottom sheet from the Slip button below that. Saved in `localStorage` |
| Checkout sheet | `Checkout.tsx` | Disclosures (price, live budget check, what the Swarm does, limits, refunds, gas), two confirmations, then "Step 1 of 2: approve" and "Step 2 of 2: pay" |
| Connect sheet | `ConnectSheet.tsx` | Kept from the earlier build. EIP-6963 wallets by name, "Open in" rows on phones, Coinbase Smart Wallet, 48px rows, "Switch to Ethereum" |
| Research center | `Research.tsx` | Five stages driven by real signals (`.stage.done/active/failed`), an agent roster, and the poll status line |
| Report | `Report.tsx` | Whole-slip panel (Swarm combined probability, the independent product computed here, correlation, risk). Game tabs. Each game has a Bet or No bet badge, a market table whose rows expand, probability bars with an uncertainty band and an implied-odds tick, and collapsible factors, agents and sources |
| History | `Dashboard.tsx` | Wallet-linked rows from `purchasesOf`, each with a status badge, linking to `#/research/<id>` |
| Badges | `.badge` | Cyan working, emerald ready/Bet/win, red failed/loss, gold No bet/refunded |
| Buttons | `.btn`, `.btn.primary`, `.btn.ghost` | 44px min height. Rest, hover, pressed, `:focus-visible` (2px text-color ring, 2px offset) and disabled (55%) states |

## Responsive behavior

- **320 to 359px:** the header row tightens (12px side padding, 8px gaps, 12px button padding) so brand, Slip
  and Connect fit whole at 320 with no sideways scroll.
- **320 to 639px:** one game column. Header holds brand, Slip and Connect, with section pills under it. Sport chips
  scroll sideways, edge to edge. The slip opens as a bottom sheet, and so do the dialogs. The hero has no art,
  so game cards start on the first screen.
- **640px:** two game columns. Sheets center as dialogs.
- **900px:** desktop nav. h1 grows to 44px. Hero art appears. Filters sit on one row. The research center has two
  columns. Report market rows go to one line.
- **1100px:** the selection builder becomes a sticky 340px aside, and the header Slip button hides
  (`.btn.slip-btn { display: none }`, declared after `.btn` so it wins).
- **1440px:** three game columns. Content is capped at 1320px.
