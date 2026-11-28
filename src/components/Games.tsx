import { useEffect, useMemo, useState } from "react";
import { fetchAllUpcoming, type Matchup } from "../lib/espn.ts";
import { SPORTS, type Sport } from "../lib/leagues.ts";
import { dayKey } from "../lib/format.ts";
import { MAX_GAMES, MIN_LEAD_MS, toggleGame, useSlip } from "../lib/slip.ts";
import { SportArt } from "./SportArt.tsx";

const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

export function Games() {
  const [events, setEvents] = useState<Matchup[] | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sport, setSport] = useState<Sport | "All">("All");
  const [q, setQ] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const slip = useSlip();
  const chosen = useMemo(() => new Set(slip.map((g) => g.key)), [slip]);

  useEffect(() => {
    const ac = new AbortController();
    fetchAllUpcoming(ac.signal).then((r) => { setEvents(r.events); setFailed(r.failed); }).catch((e) => !ac.signal.aborted && setError(String(e)));
    return () => ac.abort();
  }, []);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (events ?? []).filter((m) => (sport === "All" || m.league.sport === sport) && (!needle || `${m.label} ${m.title} ${m.league.name}`.toLowerCase().includes(needle))).slice(0, 120);
  }, [events, sport, q]);
  const counts = useMemo(() => Object.fromEntries(SPORTS.map((s) => [s, (events ?? []).filter((m) => m.league.sport === s).length])), [events]);

  const toggle = (m: Matchup) => {
    const r = toggleGame(m);
    setNote(r === "full" ? `A slip holds at most ${MAX_GAMES} games. Remove one to add this game.` : r === "too-soon" ? "This game starts in under 3 hours, too soon for the Swarm to research it." : null);
  };

  let lastDay = "";
  return (
    <section aria-labelledby="games-h" className="games">
      <h2 id="games-h" className="sr">Upcoming games</h2>
      <div className="filters">
        <div className="chips" role="group" aria-label="Filter by sport">
          {(["All", ...SPORTS] as const).map((s) => (
            <button key={s} className="chip" aria-pressed={sport === s} onClick={() => setSport(s)}>
              {s}{events && s !== "All" ? <span className="count">{counts[s]}</span> : null}
            </button>
          ))}
        </div>
        <label className="search">
          <span className="sr">Search teams, fighters or players</span>
          <input type="search" placeholder="Search teams, fighters, players" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      <p className="hint" role="status">{note ?? `Tap a game to add it to your slip. Up to ${MAX_GAMES} games, 1 IMD in total.`}</p>
      {error && <p className="note err">Games could not load: {error}</p>}
      {!events && !error && (
        <ul className="grid" aria-hidden="true">{[0, 1, 2, 3].map((i) => <li key={i} className="game skeleton" />)}</ul>
      )}
      {events && events.length === 0 && failed.length > 0 && <p className="note err">Schedules did not load from ESPN for: {failed.join(", ")}. Reload the page to try again.</p>}
      {events && shown.length === 0 && !(events.length === 0 && failed.length > 0) && <p className="muted pad">No upcoming {sport === "All" ? "" : `${sport} `}games{q ? " match that search" : " on the schedule right now"}. Team sports show the next 7 days, UFC and tennis the next 30.</p>}
      <ul className="grid">
        {shown.map((m) => {
          const d = dayKey(m.start);
          const head = d !== lastDay ? ((lastDay = d), <li key={`d-${d}`} className="day"><h3>{d}</h3></li>) : null;
          const on = chosen.has(m.key);
          const soon = new Date(m.start).getTime() - Date.now() < MIN_LEAD_MS;
          return [
            head,
            <li key={m.key}>
              <button className="game" aria-pressed={on} onClick={() => toggle(m)} disabled={soon && !on}>
                <SportArt sport={m.league.sport} className="game-art" />
                <span className="game-meta">
                  <span className="league">{m.league.name}</span>
                  <span>{time(m.start)}</span>
                </span>
                <span className="teams">
                  {m.competitors.map((c) => (
                    <span key={c.name} className="team">
                      {c.logo ? <img src={c.logo} alt="" width={28} height={28} loading="lazy" /> : <span className="dot" aria-hidden="true" />}
                      <span className="tname">{c.name}</span>
                    </span>
                  ))}
                </span>
                <span className="game-foot">
                  <span className="fine">{m.league.teams ? m.venue ?? "" : m.title}{m.odds ? ` · Line ${m.odds}` : ""}</span>
                  <span className="add">{soon && !on ? "Starts too soon" : on ? "On your slip" : "Add to slip"}</span>
                </span>
              </button>
            </li>,
          ];
        })}
      </ul>
      {failed.length > 0 && (events?.length ?? 0) > 0 && <p className="fine pad">Not loaded right now: {failed.join(", ")}.</p>}
      <p className="fine pad">Schedules and lines from ESPN's public scoreboard. Browsing and building a slip are free.</p>
    </section>
  );
}
