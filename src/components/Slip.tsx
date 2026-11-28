import { SPLIT } from "../lib/config.ts";
import { LEAGUES } from "../lib/leagues.ts";
import { when } from "../lib/format.ts";
import { MAX_GAMES, clearSlip, removeGame, staleGames, useSlip } from "../lib/slip.ts";

/** The persistent selection builder: an aside on wide screens, the body of a sheet on phones. */
export function SlipBody({ onCheckout }: { onCheckout: () => void }) {
  const slip = useSlip();
  const stale = new Set(staleGames(slip).map((g) => g.key));
  return (
    <div className="slip">
      <div className="slip-head">
        <h2>Your slip</h2>
        <span className="slip-count">{slip.length} of {MAX_GAMES}</span>
      </div>
      <div className="meter" aria-hidden="true"><span style={{ width: `${(slip.length / MAX_GAMES) * 100}%` }} /></div>
      {slip.length === 0 ? (
        <p className="muted">Add upcoming games from any sport. You choose games only. The Swarm decides what, if anything, is worth betting.</p>
      ) : (
        <ol className="slip-list">
          {slip.map((g) => (
            <li key={g.key} className={stale.has(g.key) ? "stale" : undefined}>
              <span className="slip-game">
                <span className="tname">{g.label}</span>
                <span className="fine">{LEAGUES[g.league].name} · {when(g.start)}{stale.has(g.key) ? " · starts too soon, remove it" : ""}</span>
              </span>
              <button className="x" aria-label={`Remove ${g.label}`} onClick={() => removeGame(g.key)}>×</button>
            </li>
          ))}
        </ol>
      )}
      <dl className="price">
        <div><dt>Swarm research · 50%</dt><dd>{SPLIT.swarm}</dd></div>
        <div><dt>Developer · 25%</dt><dd>{SPLIT.developer}</dd></div>
        <div><dt>Burned for good · 25%</dt><dd>{SPLIT.burn}</dd></div>
        <div className="total"><dt>Total for the whole slip</dt><dd>1 IMD</dd></div>
      </dl>
      <button className="btn primary block" disabled={slip.length === 0 || stale.size > 0} onClick={onCheckout}>
        {slip.length === 0 ? "Add a game to start" : `Review and pay for ${slip.length} game${slip.length > 1 ? "s" : ""}`}
      </button>
      {slip.length > 0 && <button className="btn ghost block" onClick={clearSlip}>Clear slip</button>}
      <p className="fine">Limits: 1 to {MAX_GAMES} games per slip, each starting at least 3 hours after payment. The slip is saved in this browser.</p>
    </div>
  );
}
