# IMD Picks

**You select the games. The Swarm does the thinking.**

This upgrades the existing IMD Picks project (source from
`identity-md-launches/launch-3488-build-deploy-imd-picks`) without rebuilding it. A visitor builds a slip of 1 to 8
upcoming UFC, NHL, NFL, NBA, MLB, soccer (Premier League, LaLiga, Champions League, MLS) and ATP/WTA tennis
games. They choose games only, never outcomes. They pay **exactly 1 IMD for the whole slip**: 0.5 IMD funds the
IMD Swarm job and 0.5 IMD goes to the creator wallet `0x83027AD9d0D5374335086c539dADD1db983441B0`. The Swarm
returns one report covering every game. Target domain: `imd-picks.imd.site`.

## Status

| Part | State |
| --- | --- |
| Website (`dist/`) | Built and committed. Games load live from ESPN. The selection builder, filters, search, research center, report view, history, track record and play-safe pages all work. |
| Contract `contracts/src/IMDPicks.sol` (v2, slips) | Written. 13 unit tests pass. The mainnet-fork test passes against the real IMD token and Intake. **Not deployed.** |
| Swarm integration | Real. The contract pays the IMD Intake v2 `job.open@job-1` 0.5 IMD with a fixed job body, and the Intake calls back with the result hash and URI. |
| Live payments | **Closed until the contract is deployed** and its address is in `dist/deployment.json`. |

**Blocker: mainnet deployment and a real paid run.** Deploying and paying need a funded Ethereum account. This
machine has none and must not borrow one. So no real payment or Swarm job was made from the site. The closest
real evidence is the mainnet-fork run: on a fork of Ethereum, a 2-game `buy` paid the real Intake and received a
request id. The Intake's own `/requests/check` accepted the exact 3-game and 8-game bodies the contract emits.
To go live:

```sh
cd contracts
forge script script/Deploy.s.sol --rpc-url https://ethereum-rpc.publicnode.com --account <your-keystore> --broadcast
# fund the refund reserve: approve the contract for N IMD, then call fundReserve(N * 1e18)
```

Then write `{ "chainId": 1, "address": "0x…", "deployBlock": … }` into `dist/deployment.json` (and
`public/deployment.json`). The site reads it at runtime, so no rebuild is needed.

## How it works

1. **Select.** Tap game cards to add them to the slip. The slip persists in `localStorage`, across reloads and
   tabs. Limits are shown before payment: 1 to 8 games (the contract's `MAX_GAMES`), each starting at least 3 hours
   after payment. Games that get too close to kick-off are flagged and block checkout.
2. **Review.** The checkout sheet discloses the price split, what the Swarm researches, the deliverables, the
   limits, refunds and gas (live ETH estimate). It also **verifies the execution budget**: it reads
   `GET https://api.imd.fun/requests/capabilities` (job.open on `eip155:1` in the original IMD) and the deployed
   contract's `SWARM_SHARE`. Payment stays disabled unless the share covers the live price.
3. **Pay.** Connect (MetaMask, Rabby and other EIP-6963 wallets by name; "Open in" links on phones; Coinbase Smart
   Wallet), switch to Ethereum mainnet, approve exactly 1 IMD, then `buy(games)`. The contract pulls 1 IMD, sends
   0.5 IMD to the creator, and pays the Intake 0.5 IMD in the same transaction.
4. **Duplicate payments are prevented** three ways. Onchain, the slip key is keccak-256 of the sorted event keys,
   and buying the same games again reverts with `AlreadyPurchased` until a refund. In the browser, `requestOf` is
   re-read right before signing and the call is simulated first. A pending-transaction lock plus an in-flight
   guard stop double clicks and reloads from sending a second payment.
5. **Research.** The job tells the Swarm to research statistics, injuries, lineups, health, weather, fatigue,
   experience, tactics, news, odds and market movements. Winner, spread, totals and props agents work
   independently, a challenger attacks their conclusions, and a consensus agent reconciles them. The job forbids
   fabricated figures (null instead), requires cited sources, forbids guarantees, and makes No bet the default
   without an edge.
6. **Research center** (`#/research/<requestId>`). Every stage lights up from a real signal: the payment, the
   request id, the contract status (polled every 20 s, with the time of the last check shown), the onchain result
   and the keccak-256 hash check of `result.json`.
7. **Report.** Per game: a Bet or No bet verdict; per-market selection, line, odds, bookmaker, probability with
   low/high range, implied probability, expected value and reasoning; research factors; agent conclusions,
   challenges and consensus; sources as links. For the slip: the Swarm's combined probability and range,
   correlation and correlated pairs, risk, plus a locally computed independent product as a cross-check.
8. **History** (`#/history`) is read from `purchasesOf(wallet)`, so it follows the wallet, not the browser.
9. **Refunds.** If the Intake reports failure, or no report arrives within 14 days, the buyer claims the full
   1 IMD from the refund reserve. `buy` only accepts a slip while the reserve covers every open slip plus the new
   one.

**Responsible gambling.** Two confirmations before paying (legal age; research, not a guarantee). A daily slip
limit in the browser (default 3 per 24 hours). Onchain self-exclusion that can never be shortened. Helplines
(1-800-GAMBLER, the UK National Gambling Helpline, gamblingtherapy.org). No bet is presented as a normal outcome,
and the footer says no result is guaranteed.

**Preserved from the earlier build:** live ESPN events across all 11 leagues, the wallet sheet, Ethereum-only
chain switching, the onchain hash check, the track record (now grading every winner-market call in each report),
Play safe, and the runtime `deployment.json`. The old `#/picks` route redirects to History. The contract keeps
the same fee split, refund reserve, timeout, self-exclusion and no-owner design. `buy` now takes a slip.

## Install, preview, rebuild

```sh
npm ci                 # Node 20+
npm run dev            # local dev server
npm run build          # tsc --noEmit, then vite build into dist/ (base ./, relative asset URLs)
npm run preview        # serve dist/ locally
npm test               # logic tests (node --test with built-in TypeScript type stripping)
npm run test:live      # same, plus a live ESPN request
cd contracts && forge test                                   # contract unit tests
FORK_RPC=https://ethereum-rpc.publicnode.com forge test      # adds the mainnet-fork test
```

`dist/` is committed and served as is. Routes are hash routes (`#/`, `#/history`, `#/record`, `#/safe`,
`#/research/<id>`), so the site works at any gateway subpath.

## Layout

- `src/lib/config.ts`: addresses, chain, RPCs, gas, runtime `deployment.json`
- `src/lib/slip.ts`: the persistent selection store and its limits
- `src/lib/budget.ts`: execution budget verification
- `src/lib/chain.ts`, `abi.ts`: slip ordering and key, contract reads and writes (viem)
- `src/lib/results.ts`: result fetch, hash check, report parsing, combined probability, grading
- `src/lib/limits.ts`: daily limit, slip labels, pending-payment lock
- `src/lib/wallet.ts`, `open-in.ts`, `wallet-icons.ts`, `components/ConnectSheet.tsx`: wallets
- `src/components/`: Games, Slip, Checkout, Research, Report, Dashboard (History), TrackRecord, PlaySafe, SportArt
- `contracts/`: Foundry project (`src/IMDPicks.sol`, `test/`, `script/Deploy.s.sol`, `AUDIT.md` for v1)

## Validation record (this upgrade, 2026-11-28)

| Check | Command | Result |
| --- | --- | --- |
| Typecheck | `npx tsc --noEmit` | Passed, 0 errors |
| Production build | `npm run build` | Passed (Vite 7): index.html 1.4 kB, JS 590 kB + 102 kB lazy Coinbase chunk, CSS 17.9 kB; `dist/` 812 KB. Asset URLs are relative (`./assets/…`, `./favicon.svg`) |
| Logic and interaction tests | `LIVE=1 node --test tests/*.test.ts` | 11 passed, 0 failed. Covers: league order; ESPN normalising; labels; event key equal to the contract's; slip ordering and an order-independent slip key; the slip builder (add, remove, persist, 8-game cap, 3-hour lead, stale games); report parsing; No bet handling; combined probability; implied odds; grading; URIs; live ESPN (44 upcoming NBA games) |
| Contract unit tests | `forge test` | 13 passed: one price for a 3-game slip with an exact split, slip size 0/9 refused and 8 accepted, unsorted or repeated games refused, duplicate slip refused in any order, reserve coverage, delivery and history, Intake-only callbacks, failure refund, timeout refund, surplus-only withdrawal, self-exclusion, label/league validation, largest body under the Intake limit |
| Mainnet-fork test | `FORK_RPC=https://ethereum-rpc.publicnode.com forge test --match-contract Fork --gas-report` | Passed against the real IMD token and Intake v2. Buyer -1 IMD, creator +0.5, Intake treasury +0.5, request id returned. `buy` for 2 games: 528,650 gas |
| Swarm job body | `POST https://api.imd.fun/requests/check` with `{action:"job.open", input:<bodyOf(...)>}` for 3- and 8-game slips (2,473 and 3,460 bytes) | `blockers: []`, `suggestions: []`, kind `report`, skill `research-report` |
| Budget source | `GET https://api.imd.fun/requests/capabilities` | job.open `eip155:1`, asset IMD `0xd34a…e263b7`, amount 0.5 IMD; `access-control-allow-origin: *`, so the browser check works |
| Design probe | `IMD_PLAYWRIGHT=… node .imd/reads/skills/design-critic/scripts/taste.mjs --out test/scratch/taste` | **Did not run.** Playwright installed outside the repo, but Chromium can't start on this machine: `libglib-2.0.so.0: cannot open shared object file`. No screenshots exist, and no rendered claim is made |
| Browser interaction | none | **Not performed** (no working browser). The 390px first screen, the wallet sheet, checkout, research center and report were not clicked in a browser. Their logic is covered only by the typecheck and the tests above |
| Real payment | none | **Not performed.** There is no deployed contract and no funded account (see Blocker) |

### Revision (2026-11-28, reviewer findings)

| Finding | Change | Check |
| --- | --- | --- |
| Header 9px past the screen at 320 | `src/styles.css`: `@media (max-width: 359px)` tightens `.top` padding to 12px, gaps to 8px, header button padding to 12px. Nothing is hidden | Arithmetic from the source: saves 8 + 8 + 16 = 32px, more than the 9px reported. Not measured in a browser |
| Slip button visible at ≥1100px | `src/styles.css`: rule is now `.btn.slip-btn { display: none }` placed after the `.btn` block | Source check: higher specificity and later order. Not measured in a browser |
| All ESPN feeds failing shown as an empty schedule | `src/components/Games.tsx`: when no events loaded and any league failed, one line: "Schedules did not load from ESPN for: …. Reload the page to try again." The empty-schedule sentence shows only when nothing failed, and the "Not loaded right now" line only when some games did load | Typecheck and build |
| Lede repeats the hint (8 games, 1 IMD) | `src/App.tsx`: lede is now "The IMD Swarm researches every game on your slip and tells you where the value is, or that there is none." The hint next to the filters keeps the limits | Build |

Commands this round: `npm ci`, then `npm run build` (tsc --noEmit + Vite 7, passed), then `npm test` (10 passed, 1 live test skipped, 0 failed).
The design probe did **not** run this round. This sandbox does not allow listening on a local port (`listen EPERM 127.0.0.1`).
A scratch copy that serves the export through Playwright request interception got further, but Chromium then
aborted at launch (`bootstrap_check_in … MachPortRendezvousServer: Permission denied`). No screenshots were made,
and the fixes above have not been measured in a browser.

### Better Interface review (pinned guide, without-a-browser checks)

Coverage: all six domains (accessibility, layout, writing, typography, colors, UI), reviewed in source. Every
"with a browser" check is **not verified**: tab order, the accessibility tree, 200% zoom, RTL, rendered contrast,
wrapping at real widths, and motion replay.

Findings and fixes:

- Accessibility, `src/components/Games.tsx`: game selection is one native `<button aria-pressed>` per card, so
  keyboard and screen readers get the toggle state. The visible text is its name (no `aria-label` override).
  Logos have `alt=""`.
- Accessibility, `src/App.tsx` and `src/components/Checkout.tsx`: the slip and checkout sheets are
  `role="dialog" aria-modal`, focus the close button on open, and close by Escape, the backdrop and ×. Still
  open: no focus trap.
- Accessibility, `src/components/Report.tsx`: the probability bars carry `role="img"` with a full text
  description. Market rows are buttons with `aria-expanded`. Game tabs use `role="tab"`/`aria-selected`. Still
  open: no arrow-key navigation between tabs.
- Accessibility, `src/components/Research.tsx`: stage state is spoken via visually hidden text, not only color,
  and the poll line is a `role="status"` region.
- Layout, `src/styles.css`: logical properties only (`inset-inline-*`, `margin-inline`, `padding-inline-start`,
  `border-block-*`). The fixed bottom slip bar was dropped in favor of a header Slip button and a sticky desktop
  aside, so no fixed control sits over content. Long names truncate with an ellipsis and `min-width: 0`.
- Layout: at 390, the hero has no art and the lede is one line, so the game cards and filters (the main action)
  start on the first screen. This is from the CSS, not from a screenshot.
- Typography: five sizes per width (13/15/17/22/30, or 44 for h1 from 900px). Headings run h1 > h2 > h3, with no
  skipped levels on each route (Track record and Play safe were promoted to h1). No tracked capitals or eyebrows.
- Colors: token pairs listed in DESIGN.md all clear WCAG AA by calculation. Selection shows a border change plus
  label text, never color alone.
- Writing: no em dashes or emoji in UI copy. Directions sit next to their controls ("Tap a game to add it…",
  "Step 1 of 2"). The headline is the brief's own (9 words), over the 6-word guideline: the brief wins, and it is
  set in sentence case.
- UI states: loading (skeleton cards), empty, error and disabled states exist for games, slip, checkout,
  history, research and the track record. Every control has rest, hover, pressed, focus-visible and disabled
  states. Motion is limited to real progress and disabled under reduced motion.

### Known limitations

- Contract not deployed, and no real payment or Swarm run. Payments, History, research tracking, the track
  record and self-exclusion activate once `deployment.json` has an address.
- The report renders only what the Swarm writes. Fields it leaves null show "n/a". Sources are shown as cited
  links. Verification covers the report's hash against the onchain hash; the site does not re-fetch each source.
- Track record grades winner-market calls only. Spread, total and prop calls are shown but not graded.
- The Swarm's intermediate agent progress is not published onchain, so the research center shows the job's real
  stages and its assigned agents, not per-agent percentages.
- The IMD plane publishes job results publicly, so the report is not secret, and a static site cannot hide data.
- wagmi is still not used (as in the earlier build). Rabby's phone row opens rabby.io. ESPN's public API is
  unofficial and may change.
- `og.png` was rendered from `public/og.svg` with sharp, using the DejaVu Sans font.
