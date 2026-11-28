import { useEffect, useMemo, useRef, useState } from "react";
import { decodeEventLog, formatEther, type Address, type Hex } from "viem";
import { picksAbi, erc20Abi } from "../lib/abi.ts";
import { verifyBudget, type Budget } from "../lib/budget.ts";
import { orderSlip, publicClient, readBuyer, walletClientFor, ZERO32 } from "../lib/chain.ts";
import { CHAIN_ID, GAS, IMD_TOKEN, PRICE_WEI, type Deployment } from "../lib/config.ts";
import { errText, imd } from "../lib/format.ts";
import { LEAGUES } from "../lib/leagues.ts";
import { readLimits, readPending, recordPurchase, rememberSlip, usedToday, writeLimits, writePending } from "../lib/limits.ts";
import { MAX_GAMES, clearSlip, staleGames, useSlip } from "../lib/slip.ts";
import { activeProvider, useWallet } from "../lib/wallet.ts";

type Buyer = Awaited<ReturnType<typeof readBuyer>>;

export function Checkout({ deployment, onClose, onPaid }: { deployment: Deployment; onClose: () => void; onPaid: (requestId: Hex) => void }) {
  const { address, chainId } = useWallet();
  const slip = useSlip();
  const [buyer, setBuyer] = useState<Buyer | null>(null);
  const [budget, setBudget] = useState<Budget | null>(null);
  const [gasPrice, setGasPrice] = useState<bigint | null>(null);
  const [adult, setAdult] = useState(readLimits().adult);
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState<"approve" | "buy" | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const sending = useRef(false);
  const contract = deployment.address;
  const { sorted, slipKey } = useMemo(() => orderSlip(slip), [slip]);
  const pending = readPending();

  const refresh = async () => {
    if (!contract || !address) return setBuyer(null);
    try { setBuyer(await readBuyer(contract, address, slipKey)); } catch (e) { setMsg(errText(e)); }
  };
  useEffect(() => { void refresh(); }, [contract, address, slipKey]);
  useEffect(() => { void verifyBudget(contract).then(setBudget); publicClient.getGasPrice().then(setGasPrice).catch(() => setGasPrice(null)); }, [contract]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onClose]);

  const limits = readLimits();
  const overLimit = usedToday(limits) >= limits.dailyMax;
  const owned = !!buyer && buyer.prior !== ZERO32;
  const excluded = !!buyer && buyer.excludedUntil * 1000 > Date.now();
  const stale = staleGames(slip);
  const inFlight = pending && pending.slipKey === slipKey && Date.now() - pending.at < 3_600_000;
  const blocker = slip.length === 0 ? "Your slip is empty."
    : slip.length > MAX_GAMES ? `A slip holds at most ${MAX_GAMES} games.`
    : stale.length ? "Remove games that start in under 3 hours."
    : !contract ? "Payments open once the IMD PICKS contract is deployed on Ethereum. Building a slip stays free."
    : !budget ? "Verifying the Swarm execution budget…"
    : !budget.ok ? budget.note
    : !address ? "Connect a wallet to pay."
    : chainId !== CHAIN_ID ? "Switch your wallet to Ethereum."
    : !buyer ? "Reading your wallet…"
    : owned ? null
    : inFlight ? "A payment for this slip is already on its way. Wait for it to confirm."
    : excluded ? `Your wallet is self-excluded until ${new Date(buyer.excludedUntil * 1000).toLocaleDateString()}.`
    : buyer.slots === 0n ? "The refund reserve is fully committed right now, so new slips are paused until open reports finish."
    : buyer.balance < PRICE_WEI ? `You hold ${imd(buyer.balance)}. A slip costs 1 IMD.`
    : overLimit ? `You reached your limit of ${limits.dailyMax} slips in 24 hours. Change it under Play safe.`
    : !adult ? "Confirm you are of legal age where you live."
    : !understood ? "Confirm you understand the report is analysis, not a guarantee." : null;

  const buyGas = GAS.buyBase + GAS.buyPerGame * BigInt(slip.length);
  const eth = (g: bigint) => (gasPrice ? ` (about ${Number(formatEther(g * gasPrice)).toFixed(5)} ETH)` : "");
  const needsApprove = buyer ? buyer.allowance < PRICE_WEI : true;

  async function approve() {
    const p = activeProvider();
    if (!p || !address || !contract || sending.current) return;
    sending.current = true; setBusy("approve"); setMsg(null);
    try {
      const hash = await walletClientFor(p, address).writeContract({ address: IMD_TOKEN, abi: erc20Abi, functionName: "approve", args: [contract, PRICE_WEI] });
      await publicClient.waitForTransactionReceipt({ hash });
      await refresh();
    } catch (e) { setMsg(errText(e)); } finally { setBusy(null); sending.current = false; }
  }

  async function buy() {
    const p = activeProvider();
    if (!p || !address || !contract || sending.current || blocker) return;
    sending.current = true; setBusy("buy"); setMsg(null);
    try {
      // Last check right before signing: the same slip is never paid twice.
      const fresh = await readBuyer(contract, address, slipKey);
      if (fresh.prior !== ZERO32) { setBuyer(fresh); return; }
      const args = [sorted.map((g) => ({ league: g.league, eventId: BigInt(g.eventId), competitionId: BigInt(g.competitionId), label: g.label }))] as const;
      await publicClient.simulateContract({ address: contract as Address, abi: picksAbi, functionName: "buy", args, account: address });
      const hash = await walletClientFor(p, address).writeContract({ address: contract as Address, abi: picksAbi, functionName: "buy", args });
      writePending({ slipKey, hash, at: Date.now() });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      writePending(null);
      if (receipt.status !== "success") throw new Error("The payment transaction reverted. Nothing was charged.");
      let requestId: Hex | null = null;
      for (const log of receipt.logs) {
        try {
          const ev = decodeEventLog({ abi: picksAbi, data: log.data, topics: log.topics });
          if (ev.eventName === "Purchased") requestId = ev.args.requestId as Hex;
        } catch { /* other contracts' logs */ }
      }
      if (!requestId) throw new Error("Paid, but the request id was not found in the receipt. Open History.");
      rememberSlip(requestId, { games: slip.map((g) => ({ label: g.label, league: g.league, start: g.start })), tx: hash });
      recordPurchase();
      clearSlip();
      onPaid(requestId);
    } catch (e) { setMsg(errText(e)); } finally { setBusy(null); sending.current = false; }
  }

  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet wide" role="dialog" aria-modal="true" aria-labelledby="pay-title" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><h2 id="pay-title">Review your slip</h2><button className="x" aria-label="Close" autoFocus onClick={onClose}>×</button></div>
        <ol className="slip-list compact">
          {slip.map((g) => <li key={g.key}><span className="slip-game"><span className="tname">{g.label}</span><span className="fine">{LEAGUES[g.league].name}</span></span></li>)}
        </ol>
        <ul className="facts">
          <li><b>You pay 1 IMD for all {slip.length} game{slip.length === 1 ? "" : "s"}.</b> 0.5 IMD (50%) funds the Swarm job, 0.25 IMD (25%) goes to the developer wallet and 0.25 IMD (25%) is burned permanently, in the same transaction. No other fee, plus network gas.</li>
          <li><b>Budget check.</b> {budget ? budget.note : "Reading the IMD Intake's live price…"}</li>
          <li><b>What the Swarm does.</b> Researches stats, injuries, lineups, health, weather, fatigue, experience, tactics, news, odds and line moves. Winner, spread, totals and props agents work independently, a challenger tests each call, and a consensus agent signs off.</li>
          <li><b>What you get.</b> Per game: probabilities with ranges, odds, expected value, reasoning and sources. For the slip: combined probability, correlation and risk. No bet is a valid answer.</li>
          <li><b>Limits.</b> At most {MAX_GAMES} games, each starting 3 or more hours after payment. One payment per slip per wallet: buying the same games again is refused onchain.</li>
          <li><b>Refunds.</b> If the Swarm fails, or no report arrives within 14 days, claim the full 1 IMD back from the funded reserve in History.</li>
          <li><b>Gas.</b> Approve about {GAS.approve.toLocaleString()} gas{eth(GAS.approve)}, then pay about {buyGas.toLocaleString()} gas{eth(buyGas)}.</li>
        </ul>
        {owned ? (
          <>
            <div className="callout ok">You already paid for this exact slip. It will not be charged again.</div>
            <div className="actions"><button className="btn primary" onClick={() => onPaid(buyer!.prior)}>Open its research center</button></div>
          </>
        ) : (
          <>
            <label className="check">
              <input type="checkbox" checked={adult} onChange={(e) => { setAdult(e.target.checked); writeLimits({ ...readLimits(), adult: e.target.checked }); }} />
              <span>I am of legal age to bet where I live.</span>
            </label>
            <label className="check">
              <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
              <span>I understand this is research, not a guarantee, and I bet only what I can afford to lose.</span>
            </label>
            {blocker && <p className="note" role="status">{blocker}</p>}
            {msg && <p className="note err" role="alert">{msg}</p>}
            <div className="actions">
              {needsApprove ? (
                <button className="btn primary" disabled={!!blocker || busy !== null} onClick={() => void approve()}>{busy === "approve" ? "Approving 1 IMD…" : "Step 1 of 2: approve 1 IMD"}</button>
              ) : (
                <button className="btn primary" disabled={!!blocker || busy !== null} onClick={() => void buy()}>{busy === "buy" ? "Confirm in your wallet…" : "Step 2 of 2: pay 1 IMD"}</button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
