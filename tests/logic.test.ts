// Run: npm test  (node --test with built-in TypeScript type stripping)
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeScoreboard, safeLabel, fetchUpcoming } from "../src/lib/espn.ts";
import { LEAGUES } from "../src/lib/leagues.ts";
import { grade, summarize, resolveUri, parseReport, bestMarket, independentCombined, impliedFromAmerican } from "../src/lib/results.ts";
import { eventKeyOf, orderSlip } from "../src/lib/chain.ts";

const nba = LEAGUES[3], ufc = LEAGUES[0], atp = LEAGUES[9];
const team = (n: string, ha: string, extra = {}) => ({ homeAway: ha, team: { displayName: n, abbreviation: n.slice(0, 3).toUpperCase(), logo: "x.png" }, ...extra });

test("league table matches the contract order", () => {
  assert.deepEqual(LEAGUES.map((l) => l.path), ["mma/ufc", "hockey/nhl", "football/nfl", "basketball/nba", "baseball/mlb", "soccer/eng.1", "soccer/esp.1", "soccer/uefa.champions", "soccer/usa.1", "tennis/atp", "tennis/wta"]);
});

test("team game becomes one 'away at home' matchup", () => {
  const m = normalizeScoreboard({ events: [{ id: "401", date: "2030-01-01T00:00Z", status: { type: { state: "pre" } }, competitions: [{ id: "401", competitors: [team("New York Knicks", "home"), team("Boston Celtics", "away")], odds: [{ details: "NY -3.5" }] }] }] }, nba);
  assert.equal(m.length, 1);
  assert.equal(m[0].label, "Boston Celtics at New York Knicks");
  assert.equal(m[0].odds, "NY -3.5");
});

test("a UFC card yields one matchup per bout; tennis groupings are read", () => {
  const ath = (n: string) => ({ athlete: { displayName: n } });
  const card = normalizeScoreboard({ events: [{ id: "600", name: "UFC 330", date: "2030-01-01T00:00Z", competitions: [{ id: "1", competitors: [ath("José Aldo"), ath("B Fighter")] }, { id: "2", competitors: [ath("C"), ath("D")] }] }] }, ufc);
  assert.equal(card.length, 2);
  assert.equal(card[0].label, "Jose Aldo vs B Fighter");
  assert.equal(card[0].title, "UFC 330");
  const t = normalizeScoreboard({ events: [{ id: "9", groupings: [{ competitions: [{ id: "77", date: "2030-01-01T00:00Z", competitors: [ath("A"), ath("B")] }] }] }] }, atp);
  assert.equal(t[0].competitionId, "77");
  // ESPN tennis tournaments use ids like "867-2026", which the contract's uint64 cannot take: the match id is used.
  const live = normalizeScoreboard({ events: [{ id: "867-2026", groupings: [{ competitions: [{ id: "193640", date: "2030-01-01T00:00Z", competitors: [ath("A"), ath("B")] }, { id: "x-1", date: "2030-01-01T00:00Z", competitors: [ath("C"), ath("D")] }] }] }] }, atp);
  assert.equal(live.length, 1, "a game with no numeric id is left out");
  assert.equal(live[0].eventId, "193640");
  assert.equal(live[0].key, `${atp.id}:193640:193640`);
  assert.doesNotThrow(() => eventKeyOf(atp.id, live[0].eventId, live[0].competitionId));
});

test("labels only keep characters the contract accepts", () => {
  assert.equal(safeLabel('Atlético "Madrid" vs Brøndby!'), "Atletico Madrid vs Br ndby");
  assert.ok(safeLabel("x".repeat(300)).length <= 120);
  assert.match(safeLabel("Saint-Étienne (W) / Paris: 1.0, O'Neil & Co"), /^[A-Za-z0-9 .,'&\-()/:]+$/);
});

test("event key equals IMDPicks.eventKeyOf", () => {
  assert.equal(eventKeyOf(3, "401810001", "401810001"), "0x9783dab66e75a440ba9ca777626c1e2d94316f9fce19ee7a122967c24c9fa8c7");
});

test("grading: winner calls at American odds, losses, no bet, open games", () => {
  const fin = { completed: true, competitors: [{ name: "A", winner: true }, { name: "B" }] };
  assert.deepEqual(grade({ market: "winner", selection: "A", americanOdds: 150 }, fin), { outcome: "win", profit: 1.5 });
  assert.deepEqual(grade({ market: "winner", selection: "A", americanOdds: -200 }, fin), { outcome: "win", profit: 0.5 });
  assert.deepEqual(grade({ market: "winner", selection: "B", americanOdds: 120 }, fin), { outcome: "loss", profit: -1 });
  assert.equal(grade(null, fin).outcome, "no-bet");
  assert.equal(grade({ market: "total", selection: "Over" }, fin).outcome, "open");
  assert.equal(grade({ market: "winner", selection: "A" }, { completed: false, competitors: [] }).outcome, "open");
  assert.equal(grade({ market: "winner", selection: "Draw", americanOdds: 250 }, { completed: true, competitors: [{ name: "A" }, { name: "B" }] }).outcome, "win");
  const s = summarize([{ outcome: "win", profit: 1.5 }, { outcome: "loss", profit: -1 }, { outcome: "no-bet", profit: 0 }]);
  assert.equal(s.graded, 2); assert.equal(s.hitRate, 0.5); assert.equal(s.roi, 0.25);
});

test("slip order and key match IMDPicks: ascending event keys, order-independent slip key", () => {
  const a = { league: 3, eventId: "401810001", competitionId: "401810001", label: "A at B" };
  const b = { league: 1, eventId: "401802001", competitionId: "401802001", label: "C at D" };
  const x = orderSlip([a, b]), y = orderSlip([b, a]);
  assert.equal(x.slipKey, y.slipKey);
  assert.ok(BigInt(x.sorted[0].key) < BigInt(x.sorted[1].key));
  assert.notEqual(orderSlip([a]).slipKey, x.slipKey);
});

test("reports: No bet games have no best market; combined probability multiplies bets only", () => {
  const r = parseReport(JSON.stringify({ games: [
    { recommendation: "bet", bestMarket: "winner", markets: [{ market: "winner", selection: "A", probability: 0.6, verdict: "bet" }, { market: "total", selection: "Over", probability: 0.5, verdict: "no bet" }] },
    { recommendation: "no bet", bestMarket: "none", markets: [{ market: "winner", selection: "C", probability: 0.52, verdict: "no bet" }] },
    { recommendation: "bet", bestMarket: "spread", markets: [{ market: "spread", selection: "D", line: -3.5, probability: 0.55, verdict: "bet" }] },
  ] }))!;
  assert.equal(bestMarket(r.games![1]), null);
  assert.equal(bestMarket(r.games![2])!.market, "spread");
  const c = independentCombined(r);
  assert.equal(c.legs, 2); assert.ok(Math.abs(c.probability! - 0.33) < 1e-9);
  assert.equal(parseReport("not json"), null);
  assert.equal(parseReport(JSON.stringify({ games: "x" })), null);
  assert.ok(Math.abs(impliedFromAmerican(-150)! - 0.6) < 1e-9);
  assert.ok(Math.abs(impliedFromAmerican(150)! - 0.4) < 1e-9);
});

test("result URIs resolve to gateways or the plane", () => {
  assert.equal(resolveUri("ipfs://bafy/result.json")[0], "https://ipfs.io/ipfs/bafy/result.json");
  assert.equal(resolveUri("/intake-results/1")[0], "https://api.imd.fun/intake-results/1");
});

test("live: ESPN returns upcoming NBA games in the next 7 days", { skip: !process.env.LIVE }, async () => {
  const m = await fetchUpcoming(nba);
  assert.ok(m.length > 0, "no NBA games found");
  assert.ok(m.every((x) => x.state === "pre" && /^[A-Za-z0-9 .,'&\-()/:]+$/.test(x.label)));
  console.log("NBA upcoming:", m.length, "first:", m[0].label, m[0].start);
});

test("slip builder: toggles, persists, enforces the 14-game cap and the 3-hour lead", async () => {
  const store = new Map<string, string>();
  (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) };
  const slip = await import("../src/lib/slip.ts");
  const now = Date.parse("2030-01-01T00:00:00Z");
  const game = (i: number, hoursAhead = 24) => normalizeScoreboard({ events: [{ id: String(500 + i), date: new Date(now + hoursAhead * 3_600_000).toISOString(), status: { type: { state: "pre" } }, competitions: [{ id: String(500 + i), competitors: [team(`Home ${i}`, "home"), team(`Away ${i}`, "away")] }] }] }, nba)[0];
  assert.equal(slip.toggleGame(game(0), now), "added");
  assert.equal(JSON.parse(store.get("imd-picks:slip")!).length, 1, "persisted to localStorage");
  assert.equal(slip.toggleGame(game(0), now), "removed");
  for (let i = 0; i < slip.MAX_GAMES; i++) assert.equal(slip.toggleGame(game(i), now), "added");
  assert.equal(slip.toggleGame(game(99), now), "full");
  slip.clearSlip();
  assert.equal(slip.toggleGame(game(1, 2), now), "too-soon");
  assert.equal(slip.toggleGame(game(1, 4), now), "added");
  assert.equal(slip.staleGames(JSON.parse(store.get("imd-picks:slip")!), now + 2 * 3_600_000).length, 1, "a game becomes stale as its start nears");
});
