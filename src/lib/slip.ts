import { useSyncExternalStore } from "react";
import type { Matchup } from "./espn.ts";
import { LEAGUES } from "./leagues.ts";

/** Disclosed before payment and enforced by the contract (MAX_GAMES). */
export const MAX_GAMES = 14;
/** Games must start at least this long after payment so the Swarm has time to research. */
export const MIN_LEAD_MS = 3 * 3_600_000;

/** What the slip keeps per game: enough to show and to buy it after a reload. */
export type SlipGame = { key: string; league: number; eventId: string; competitionId: string; label: string; start: string; title: string; logos: (string | undefined)[] };

const KEY = "imd-picks:slip";
/** Slips saved before ids were checked may hold ids the contract cannot take (uint64 only): drop those. */
const validIds = (g: SlipGame) => [g.eventId, g.competitionId].every((v) => /^\d{1,20}$/.test(String(v)) && BigInt(String(v)) < 2n ** 64n);
const read = (): SlipGame[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]") as SlipGame[];
    return Array.isArray(v) ? v.filter((g) => g && LEAGUES[g.league] && validIds(g)) : [];
  } catch { return []; }
};

let games: SlipGame[] = typeof localStorage === "undefined" ? [] : read();
const listeners = new Set<() => void>();
const save = (next: SlipGame[]) => {
  games = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode: memory only */ }
  listeners.forEach((l) => l());
};
if (typeof window !== "undefined") addEventListener("storage", (e) => { if (e.key === KEY) { games = read(); listeners.forEach((l) => l()); } });

export const toSlipGame = (m: Matchup): SlipGame => ({ key: m.key, league: m.league.id, eventId: m.eventId, competitionId: m.competitionId, label: m.label, start: m.start, title: m.title, logos: m.competitors.map((c) => c.logo) });

export type AddResult = "added" | "removed" | "full" | "too-soon";
export function toggleGame(m: Matchup, now = Date.now()): AddResult {
  if (games.some((g) => g.key === m.key)) { save(games.filter((g) => g.key !== m.key)); return "removed"; }
  if (games.length >= MAX_GAMES) return "full";
  if (new Date(m.start).getTime() - now < MIN_LEAD_MS) return "too-soon";
  save([...games, toSlipGame(m)]);
  return "added";
}
export const removeGame = (key: string) => save(games.filter((g) => g.key !== key));
export const clearSlip = () => save([]);
/** Games that started, or start too soon, cannot be paid for. */
export const staleGames = (list: SlipGame[], now = Date.now()) => list.filter((g) => new Date(g.start).getTime() - now < MIN_LEAD_MS);

export function useSlip() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => games, () => games);
}
