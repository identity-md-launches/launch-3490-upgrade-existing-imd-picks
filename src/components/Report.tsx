import { useState } from "react";
import { pct, signed } from "../lib/format.ts";
import { bestMarket, impliedFromAmerican, independentCombined, safeHref, sourceUrl, type Delivered, type GameReport, type Market } from "../lib/results.ts";

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const odds = (o: number | null | undefined) => (n(o) === null ? "n/a" : `${o! > 0 ? "+" : ""}${o}`);
const p = (v: unknown) => (n(v) === null ? "n/a" : pct(v as number));

/** Probability with its uncertainty range, and the market's implied probability as a tick. */
function ProbBar({ m }: { m: Market }) {
  const prob = n(m.probability), lo = n(m.low), hi = n(m.high), imp = n(m.impliedProbability) ?? impliedFromAmerican(m.americanOdds);
  if (prob === null) return <span className="fine">No probability given</span>;
  return (
    <span className="pbar" role="img" aria-label={`Swarm ${pct(prob)}${lo !== null && hi !== null ? `, range ${pct(lo)} to ${pct(hi)}` : ""}${imp !== null ? `, market implies ${pct(imp)}` : ""}`}>
      {lo !== null && hi !== null && <span className="band" style={{ insetInlineStart: pct(lo), width: pct(Math.max(0, hi - lo)) }} />}
      <span className="fill" style={{ width: pct(prob) }} />
      {imp !== null && <span className="tick" style={{ insetInlineStart: pct(imp) }} />}
    </span>
  );
}

function GameView({ g }: { g: GameReport }) {
  const [open, setOpen] = useState<number | null>(null);
  const best = bestMarket(g);
  const bet = best !== null;
  return (
    <div className="game-report">
      <div className="verdict">
        <span className={`badge ${bet ? "bet" : "nobet"}`}>{bet ? "Bet" : "No bet"}</span>
        <div>
          <h3>{g.matchup ?? "Game"}</h3>
          <p className="fine">{g.league ?? ""}{g.start ? ` · ${new Date(g.start).toLocaleString()}` : ""} · Uncertainty {g.uncertainty ?? "n/a"}</p>
        </div>
      </div>
      {best && <p className="best">{best.market}: <strong>{best.selection}</strong>{n(best.line) !== null ? ` ${best.line}` : ""} at {odds(best.americanOdds)} · EV {n(best.expectedValue) === null ? "n/a" : `${signed(best.expectedValue!)} per unit`}</p>}
      {g.summary && <p>{g.summary}</p>}
      <div className="markets" role="list">
        {(g.markets ?? []).map((m, i) => (
          <div key={i} role="listitem" className="market">
            <button className="market-row" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
              <span className="mk">{m.market ?? "market"}</span>
              <span className="tname">{m.selection ?? "n/a"}{n(m.line) !== null ? ` ${m.line}` : ""}</span>
              <ProbBar m={m} />
              <span className="num">{p(m.probability)}</span>
              <span className="num">{odds(m.americanOdds)}</span>
              <span className={`num ${n(m.expectedValue) !== null && m.expectedValue! > 0 ? "pos" : ""}`}>{n(m.expectedValue) === null ? "n/a" : signed(m.expectedValue!)}</span>
              <span className={`badge ${(m.verdict ?? "").toLowerCase() === "bet" ? "bet" : "nobet"}`}>{(m.verdict ?? "").toLowerCase() === "bet" ? "Bet" : "No bet"}</span>
            </button>
            {open === i && <p className="reason">{m.reasoning ?? "No reasoning given."}{m.bookmaker ? ` Odds from ${m.bookmaker}.` : ""}{n(m.low) !== null && n(m.high) !== null ? ` Range ${pct(m.low!)} to ${pct(m.high!)}.` : ""}</p>}
          </div>
        ))}
      </div>
      <p className="fine">Bar: Swarm probability, shaded range, tick at the market's implied probability. Tap a market for its reasoning.</p>
      {g.factors && (
        <details><summary>Research factors</summary>
          <dl className="factors">{Object.entries(g.factors).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v ?? "Not found. The Swarm leaves gaps empty rather than guess."}</dd></div>)}</dl>
        </details>
      )}
      {(g.agents?.length || g.challenges?.length || g.consensus) && (
        <details><summary>Agents, challenges and consensus</summary>
          <dl className="factors">{(g.agents ?? []).map((a, i) => <div key={i}><dt>{a.role}</dt><dd>{a.conclusion}</dd></div>)}</dl>
          {g.challenges?.length ? <ul className="facts">{g.challenges.map((c, i) => <li key={i}>{c}</li>)}</ul> : null}
          {g.consensus && <p><b>Consensus.</b> {g.consensus}</p>}
        </details>
      )}
      {g.sources?.length ? (
        <details><summary>Sources ({g.sources.length})</summary>
          <ul className="sources">{g.sources.map((s, i) => { const u = sourceUrl(s); const h = safeHref(u); const t = typeof s === "string" ? u : s.title ?? u; return <li key={i}>{h ? <a href={h} target="_blank" rel="noreferrer noopener">{t}</a> : t}{typeof s !== "string" && s.retrievedAt ? <span className="fine"> · read {s.retrievedAt}</span> : null}</li>; })}</ul>
        </details>
      ) : <p className="fine">No sources were cited for this game, so treat it with extra caution.</p>}
    </div>
  );
}

export function ReportView({ d }: { d: Delivered }) {
  const [tab, setTab] = useState(0);
  const r = d.report;
  if (!r) return <p className="muted">The Swarm delivered no structured report. Read the full analysis below.</p>;
  const games = r.games ?? [];
  const c = r.combined ?? {};
  const ind = independentCombined(r);
  const g = games[Math.min(tab, games.length - 1)];
  return (
    <div className="report">
      <section className="combined" aria-labelledby="comb-h">
        <h3 id="comb-h">Whole slip</h3>
        <dl className="nums">
          <div><dt>Combined probability</dt><dd>{p(c.probability)}{n(c.low) !== null && n(c.high) !== null ? <span className="fine"> {pct(c.low!)} to {pct(c.high!)}</span> : null}</dd></div>
          <div><dt>If independent</dt><dd>{ind.probability === null ? "n/a" : pct(ind.probability)}<span className="fine"> {ind.legs} bet{ind.legs === 1 ? "" : "s"}</span></dd></div>
          <div><dt>Risk</dt><dd>{c.risk ?? "n/a"}</dd></div>
        </dl>
        {c.correlation && <p><b>Correlation.</b> {c.correlation}</p>}
        {c.correlatedPairs?.length ? <ul className="facts">{c.correlatedPairs.map((x, i) => <li key={i}>{x.a} and {x.b}: {x.note}</li>)}</ul> : null}
        {c.riskNotes && <p><b>Risk.</b> {c.riskNotes}</p>}
        {c.recommendation && <p className="callout">{c.recommendation}</p>}
      </section>
      {games.length > 0 && (
        <>
          <div className="tabs" role="tablist" aria-label="Games in this report">
            {games.map((x, i) => (
              <button key={i} role="tab" id={`tab-${i}`} aria-selected={i === tab} aria-controls="game-panel" className="chip" onClick={() => setTab(i)}>
                {x.matchup ?? `Game ${i + 1}`}{bestMarket(x) ? "" : " · No bet"}
              </button>
            ))}
          </div>
          <div id="game-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>{g && <GameView g={g} />}</div>
        </>
      )}
    </div>
  );
}
