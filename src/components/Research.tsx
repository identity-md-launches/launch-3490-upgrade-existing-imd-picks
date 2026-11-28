import { useEffect, useState } from "react";
import type { Address, Hex } from "viem";
import { picksAbi, RESULT_TIMEOUT_S } from "../lib/abi.ts";
import { publicClient, readGames, readPurchase, walletClientFor, type GameRef, type Purchase } from "../lib/chain.ts";
import { errText } from "../lib/format.ts";
import { LEAGUES } from "../lib/leagues.ts";
import { slipMemo } from "../lib/limits.ts";
import { fetchDelivered, type Delivered } from "../lib/results.ts";
import { activeProvider, useWallet } from "../lib/wallet.ts";
import { ReportView } from "./Report.tsx";

const POLL_MS = 20_000;
const AGENTS = ["Winner analyst", "Spread analyst", "Totals analyst", "Props analyst", "Challenger", "Consensus"];
const ago = (s: number) => { const m = Math.floor(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

type Stage = { label: string; state: "done" | "active" | "todo" | "failed"; detail?: string };

/** Every stage lights up from a real signal: the contract's state, the Intake's callback, the fetched report and its hash. */
export function stagesFor(p: Purchase | null, d: Delivered | null, now: number): Stage[] {
  const s = p?.status ?? 0;
  const late = s === 1 && now / 1000 > (p?.paidAt ?? 0) + RESULT_TIMEOUT_S;
  return [
    { label: "Payment confirmed onchain", state: p && s > 0 ? "done" : "active", detail: p ? `Paid ${new Date(p.paidAt * 1000).toLocaleString()}` : undefined },
    { label: "Swarm job opened at the IMD Intake", state: p && s > 0 ? "done" : "todo", detail: p ? `Request ${p.id.slice(0, 10)}…` : undefined },
    { label: "Agents researching", state: s === 1 ? (late ? "failed" : "active") : s >= 2 ? (s === 2 ? "done" : "failed") : "todo", detail: s === 1 && p ? `${ago(now / 1000 - p.paidAt)} since payment` : s === 3 ? "The Swarm reported a failure" : s === 4 ? "Refunded" : undefined },
    { label: "Result written onchain", state: s === 2 ? "done" : "todo" },
    { label: "Report hash verified", state: d ? (d.verified ? "done" : "failed") : s === 2 ? "active" : "todo", detail: d ? (d.verified ? "keccak-256 matches the onchain hash" : "Hash mismatch: treat this report as untrusted") : undefined },
  ];
}

export function Research({ id, contract }: { id: Hex; contract: Address | null }) {
  const { address } = useWallet();
  const [p, setP] = useState<Purchase | null>(null);
  const [games, setGames] = useState<GameRef[]>([]);
  const [d, setD] = useState<Delivered | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [checked, setChecked] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const memo = slipMemo(id);

  const load = async () => {
    if (!contract) return;
    try {
      const x = await readPurchase(contract, id);
      setP(x); setChecked(Date.now()); setErr(null);
      if (!games.length) setGames(await readGames(contract, id));
      if (x.status === 2 && !d) setD(await fetchDelivered(x.uri, x.resultHash));
    } catch (e) { setErr(errText(e)); }
  };
  useEffect(() => { void load(); }, [contract, id]);
  useEffect(() => {
    if (p && p.status !== 1 && p.status !== 0) return;
    const t = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(t);
  }, [p?.status, contract, id]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  async function refund() {
    const prov = activeProvider();
    if (!prov || !address || !contract) return;
    setBusy(true);
    try {
      const hash = await walletClientFor(prov, address).writeContract({ address: contract, abi: picksAbi, functionName: "claimRefund", args: [id] });
      await publicClient.waitForTransactionReceipt({ hash });
      await load();
    } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }

  if (!contract) return <div className="empty"><h2>Research center</h2><p className="muted">No contract is deployed yet, so there is no paid research to follow.</p></div>;
  const stages = stagesFor(p, d, now);
  const working = p?.status === 1;
  const late = working && now / 1000 > (p?.paidAt ?? 0) + RESULT_TIMEOUT_S;
  const mine = p && address && p.buyer.toLowerCase() === address.toLowerCase();
  const labels = memo?.games.map((g) => `${LEAGUES[g.league]?.name ?? ""}: ${g.label}`) ?? games.map((g) => `${LEAGUES[g.league]?.name ?? "Game"} event ${g.eventId}`);

  return (
    <section className="research" aria-labelledby="rc-h">
      <div className="rc-head">
        <h1 id="rc-h">Research center</h1>
        <p className="muted">{labels.length} game{labels.length === 1 ? "" : "s"} · request {id.slice(0, 10)}…{memo?.tx ? <> · <a href={`https://etherscan.io/tx/${memo.tx}`} target="_blank" rel="noreferrer">payment</a></> : null}</p>
      </div>
      <div className="rc-grid">
        <ol className="stages" aria-label="Progress">
          {stages.map((s) => (
            <li key={s.label} className={`stage ${s.state}`}>
              <span className="pip" aria-hidden="true" />
              <span><b>{s.label}</b><span className="sr"> ({s.state === "done" ? "done" : s.state === "active" ? "in progress" : s.state === "failed" ? "failed" : "waiting"})</span>{s.detail ? <span className="fine block">{s.detail}</span> : null}</span>
            </li>
          ))}
        </ol>
        <div className={`agents ${working && !late ? "live" : ""}`}>
          <h2>Agents on this job</h2>
          <ul>
            {AGENTS.map((a) => {
              const done = d?.report?.games?.some((g) => g.agents?.some((x) => (x.role ?? "").toLowerCase().includes(a.split(" ")[0].toLowerCase())));
              return <li key={a}><span className="lane" aria-hidden="true" /><span>{a}</span><span className="fine">{d ? (done ? "Reported" : "Not in report") : working ? "Assigned" : "Waiting"}</span></li>;
            })}
          </ul>
          <p className="fine" role="status">{working ? `Checked Ethereum at ${checked ? new Date(checked).toLocaleTimeString() : "…"}. Next check in ${Math.max(0, Math.ceil(((checked ?? now) + POLL_MS - now) / 1000))} s. Reports usually take hours.` : p ? "No longer polling." : "Reading the contract…"}</p>
        </div>
      </div>
      <ul className="slip-list compact">{labels.map((l) => <li key={l}><span className="tname">{l}</span></li>)}</ul>
      {err && <p className="note err">{err}</p>}
      {(p?.status === 3 || late) && mine && (
        <div className="callout">
          <p>{late ? "No report after 14 days." : "The Swarm could not finish this report."} Claim the full 1 IMD back.</p>
          <button className="btn primary" disabled={busy} onClick={() => void refund()}>{busy ? "Refunding…" : "Claim 1 IMD refund"}</button>
        </div>
      )}
      {p?.status === 2 && !mine && <p className="note">Connect the wallet that paid for this slip to open its report.</p>}
      {d && mine && (
        <>
          <ReportView d={d} />
          {d.analysis && <details><summary>Full written analysis</summary><div className="prose">{d.analysis.split(/\n{2,}/).map((para, i) => <p key={i}>{para.replace(/^#+\s*/, "")}</p>)}</div></details>}
          {d.jobId && <p className="fine"><a href={`https://explorer.imd.fun/jobs/${d.jobId}`} target="_blank" rel="noreferrer">Swarm job on the IMD explorer</a></p>}
          <p className="fine">Analysis, not a guarantee. Bet only what you can afford to lose. Help: 1-800-GAMBLER.</p>
        </>
      )}
    </section>
  );
}
