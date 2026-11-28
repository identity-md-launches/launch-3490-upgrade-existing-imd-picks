import { useEffect, useState } from "react";
import { picksAbi, RESULT_TIMEOUT_S } from "../lib/abi.ts";
import { publicClient, readPurchase, type Purchase } from "../lib/chain.ts";
import type { Deployment } from "../lib/config.ts";
import { errText } from "../lib/format.ts";
import { LEAGUES } from "../lib/leagues.ts";
import { slipMemo } from "../lib/limits.ts";
import { useWallet } from "../lib/wallet.ts";

const STATUS = ["", "Swarm working", "Report ready", "Failed: refund available", "Refunded"];

/** Wallet-linked history: read from the contract (purchasesOf), never from this browser alone. */
export function Dashboard({ deployment }: { deployment: Deployment }) {
  const { address } = useWallet();
  const [items, setItems] = useState<Purchase[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const contract = deployment.address;

  useEffect(() => {
    setItems(null);
    if (!contract || !address) return;
    publicClient.readContract({ address: contract, abi: picksAbi, functionName: "purchasesOf", args: [address] })
      .then((ids) => Promise.all([...ids].reverse().map((id) => readPurchase(contract, id))))
      .then(setItems).catch((e) => setError(errText(e)));
  }, [contract, address]);

  if (!contract) return <Empty title="No slips yet" text="The IMD PICKS contract is not deployed yet, so nothing can be bought. Your slips will be listed here, read from Ethereum, once it is." />;
  if (!address) return <Empty title="Connect to see your slips" text="History is tied to the wallet that paid. Connect it to read your slips from the contract." />;
  if (error) return <p className="note err">{error}</p>;
  if (!items) return <p className="muted pad" role="status">Reading your slips from Ethereum…</p>;
  if (!items.length) return <Empty title="No slips yet" text="Select games and pay 1 IMD. Every report is saved here, tied to this wallet." />;
  return (
    <ol className="history">
      {items.map((p) => {
        const memo = slipMemo(p.id);
        const late = p.status === 1 && Date.now() / 1000 > p.paidAt + RESULT_TIMEOUT_S;
        return (
          <li key={p.id}>
            <a className="hist-row" href={`#/research/${p.id}`}>
              <span className={`badge s${late ? 3 : p.status}`}>{late ? "Late: refund available" : STATUS[p.status]}</span>
              <span className="hist-main">
                <span className="tname">{memo ? memo.games.map((g) => g.label).join(" · ") : `${p.gameCount} game slip`}</span>
                <span className="fine">{p.gameCount} game{p.gameCount === 1 ? "" : "s"} · {memo ? [...new Set(memo.games.map((g) => LEAGUES[g.league]?.sport))].join(", ") + " · " : ""}paid {new Date(p.paidAt * 1000).toLocaleDateString()}</span>
              </span>
              <span className="add">Open</span>
            </a>
          </li>
        );
      })}
    </ol>
  );
}

function Empty({ title, text }: { title: string; text: string }) {
  return <div className="empty"><h2>{title}</h2><p className="muted">{text}</p><a className="btn primary" href="#/">Select games</a></div>;
}
