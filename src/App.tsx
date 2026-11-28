import { useEffect, useState } from "react";
import type { Hex } from "viem";
import { Checkout } from "./components/Checkout.tsx";
import { ConnectSheet } from "./components/ConnectSheet.tsx";
import { Dashboard } from "./components/Dashboard.tsx";
import { Games } from "./components/Games.tsx";
import { PlaySafe } from "./components/PlaySafe.tsx";
import { Research } from "./components/Research.tsx";
import { SlipBody } from "./components/Slip.tsx";
import { SportArt } from "./components/SportArt.tsx";
import { TrackRecord } from "./components/TrackRecord.tsx";
import { CREATOR_WALLET, IMD_TOKEN, loadDeployment, type Deployment } from "./lib/config.ts";
import { short } from "./lib/format.ts";
import { Logo } from "./components/Logo.tsx";
import { MAX_GAMES, useSlip } from "./lib/slip.ts";
import { startDiscovery } from "./lib/wallet.ts";

const ROUTES = [
  { hash: "#/", label: "Games" },
  { hash: "#/history", label: "History" },
  { hash: "#/record", label: "Track record" },
  { hash: "#/safe", label: "Play safe" },
] as const;

const useHash = () => {
  const [h, setH] = useState(location.hash || "#/");
  useEffect(() => { const f = () => { setH(location.hash || "#/"); scrollTo(0, 0); }; addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  return h;
};

export function App() {
  const hash = useHash();
  const slip = useSlip();
  const [deployment, setDeployment] = useState<Deployment>({ address: null, deployBlock: null });
  const [sheet, setSheet] = useState(false);
  const [checkout, setCheckout] = useState(false);
  useEffect(() => { startDiscovery(); void loadDeployment().then(setDeployment); }, []);
  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setSheet(false); };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [sheet]);
  const research = /^#\/research\/(0x[0-9a-fA-F]{64})$/.exec(hash)?.[1] as Hex | undefined;
  const legacy = hash === "#/picks" ? "#/history" : hash; // the old My picks route still lands somewhere useful
  const route = research ? "research" : ROUTES.find((r) => r.hash === legacy)?.hash ?? "#/";
  const openCheckout = () => { setSheet(false); setCheckout(true); };

  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <a className="brand" href="#/" aria-label="IMD PICKS home">
          <Logo />
        </a>
        <nav aria-label="Main" className="nav">
          {ROUTES.map((r) => <a key={r.hash} href={r.hash} aria-current={route === r.hash ? "page" : undefined}>{r.label}</a>)}
        </nav>
        <button className="btn ghost slip-btn" aria-label={`Slip, ${slip.length} of ${MAX_GAMES} games`} onClick={() => setSheet(true)}>
          Slip <span className="pill-n">{slip.length}</span>
        </button>
        <ConnectSheet />
      </header>
      <nav aria-label="Sections" className="mnav">
        {ROUTES.map((r) => <a key={r.hash} href={r.hash} aria-current={route === r.hash ? "page" : undefined}>{r.label}</a>)}
      </nav>
      <main id="main" className="wrap">
        {route === "#/" && (
          <div className="layout">
            <div>
              <div className="hero">
                <div className="hero-copy">
                  <h1>You select the games. <span className="accent">The Swarm does the thinking.</span></h1>
                  <p className="lede">The IMD Swarm researches every game on your slip and tells you where the value is, or that there is none.</p>
                </div>
                <div className="hero-art" aria-hidden="true">
                  <SportArt sport="NBA" /><SportArt sport="Soccer" /><SportArt sport="NHL" /><SportArt sport="Tennis" />
                </div>
              </div>
              <Games />
            </div>
            <aside className="aside" aria-label="Selection builder"><SlipBody onCheckout={openCheckout} /></aside>
          </div>
        )}
        {route === "#/history" && <><h1 className="page-h">History</h1><p className="muted">Slips paid from the connected wallet, read from Ethereum.</p><Dashboard deployment={deployment} /></>}
        {route === "#/record" && <TrackRecord deployment={deployment} />}
        {route === "#/safe" && <PlaySafe deployment={deployment} />}
        {route === "research" && research && <Research id={research} contract={deployment.address} />}
      </main>
      <footer className="foot wrap">
        <p>Research only. No result is guaranteed and No bet is often the right call. 18+ or the legal age where you live. Help: 1-800-GAMBLER.</p>
        <p>Payments in the original <a href={`https://etherscan.io/token/${IMD_TOKEN}`} target="_blank" rel="noreferrer">IMD token</a> on Ethereum, split 50% Swarm, 25% developer, 25% burned. Developer wallet <a href={`https://etherscan.io/address/${CREATOR_WALLET}`} target="_blank" rel="noreferrer">{short(CREATOR_WALLET)}</a>.{deployment.address ? <> Contract <a href={`https://etherscan.io/address/${deployment.address}`} target="_blank" rel="noreferrer">{short(deployment.address)}</a>.</> : " Contract not deployed yet."}</p>
        <p className="fine">© IMD PICKS · imd-picks.imd.site</p>
      </footer>
      {sheet && (
        <div className="sheet-bg" onClick={() => setSheet(false)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label="Your slip" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head"><span className="fine">Saved in this browser</span><button className="x" aria-label="Close" autoFocus onClick={() => setSheet(false)}>×</button></div>
            <SlipBody onCheckout={openCheckout} />
          </div>
        </div>
      )}
      {checkout && <Checkout deployment={deployment} onClose={() => setCheckout(false)} onPaid={(id) => { setCheckout(false); location.hash = `#/research/${id}`; }} />}
    </>
  );
}
