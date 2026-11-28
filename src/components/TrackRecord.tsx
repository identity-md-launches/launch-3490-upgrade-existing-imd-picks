import { useEffect, useState } from "react";
import { formatUnits } from "viem";
import { picksAbi } from "../lib/abi.ts";
import { publicClient, readGames, readPurchase } from "../lib/chain.ts";
import type { Deployment } from "../lib/config.ts";
import { fetchFinal } from "../lib/espn.ts";
import { errText, pct, signed } from "../lib/format.ts";
import { LEAGUES } from "../lib/leagues.ts";
import { bestMarket, fetchDelivered, grade, summarize, type Outcome } from "../lib/results.ts";

type Row = { id: string; label: string; selection: string; outcome: Outcome; profit: number; verified: boolean };

export function TrackRecord({ deployment }: { deployment: Deployment }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [burned, setBurned] = useState<bigint | null>(null);
  const contract = deployment.address;

  useEffect(() => {
    if (!contract) return;
    publicClient.readContract({ address: contract, abi: picksAbi, functionName: "totalBurned" }).then(setBurned, () => setBurned(null));
    (async () => {
      const n = await publicClient.readContract({ address: contract, abi: picksAbi, functionName: "purchaseCount" });
      const ids = await publicClient.readContract({ address: contract, abi: picksAbi, functionName: "purchaseIds", args: [n > 200n ? n - 200n : 0n, 200n] });
      const delivered = (await Promise.all(ids.map((id) => readPurchase(contract, id)))).filter((p) => p.status === 2);
      const out: Row[] = [];
      for (const p of delivered) {
        try {
          const d = await fetchDelivered(p.uri, p.resultHash);
          if (!d.report?.games) continue;
          const refs = await readGames(contract, p.id);
          for (const [i, g] of d.report.games.entries()) {
            const ref = refs[i];
            if (!ref) continue;
            const league = LEAGUES[ref.league];
            const final = await fetchFinal(league, ref.eventId, ref.competitionId, g.start ?? new Date(p.paidAt * 1000).toISOString()).catch(() => null);
            const m = bestMarket(g);
            const r = grade(m, final);
            if (r.outcome === "open") continue; // never reveal a call before its game is over; non-winner markets are not graded
            out.push({ id: `${p.id}-${i}`, label: final?.label ?? g.matchup ?? `ESPN event ${ref.eventId}`, selection: m?.selection ?? "No bet", ...r, verified: d.verified });
          }
        } catch { /* unreadable result: left out, not counted */ }
      }
      setRows(out);
    })().catch((e) => setError(errText(e)));
  }, [contract]);

  const s = summarize(rows ?? []);
  return (
    <section className="stack">
      <div className="card">
        <h1 className="page-h">Track record</h1>
        <p className="muted">Every winner-market call in a delivered report is graded against ESPN's final result once the game ends. Spread, total and prop calls are not graded yet. Only reports whose result hash matches the one written onchain by the IMD Intake are counted. Nothing is edited or removed by hand.</p>
        <dl className="nums big">
          <div><dt>Graded calls</dt><dd>{rows ? s.graded : "…"}</dd></div>
          <div><dt>Hit rate</dt><dd>{s.hitRate === null ? "n/a" : pct(s.hitRate)}</dd></div>
          <div><dt>Return per unit</dt><dd>{s.roi === null ? "n/a" : signed(s.roi)}</dd></div>
          <div><dt>IMD burned</dt><dd>{burned === null ? (contract ? "…" : "0") : formatUnits(burned, 18)}</dd></div>
        </dl>
        {!contract && <p className="note">No contract is deployed yet, so there are no graded calls. This page fills in from Ethereum as games settle.</p>}
        {error && <p className="note err">{error}</p>}
        <p className="fine">Past results do not predict future ones. Small samples mean little.</p>
      </div>
      {rows && rows.length > 0 && (
        <ol className="ledger">
          {rows.map((r) => (
            <li key={r.id}><span>{r.label}</span><span>{r.selection}</span><span className={`badge ${r.outcome}`}>{r.outcome === "no-bet" ? "No bet" : r.outcome === "win" ? `Won ${signed(r.profit)}` : "Lost -1.00"}</span></li>
          ))}
        </ol>
      )}
    </section>
  );
}
