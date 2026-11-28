import { keccak256, type Hex } from "viem";
import { IMD_API } from "./config.ts";

/** One market the Swarm evaluated for one game. Any number may be null: the Swarm writes null rather than guess. */
export type Market = {
  market?: string; selection?: string; line?: number | null; americanOdds?: number | null; bookmaker?: string | null;
  probability?: number | null; low?: number | null; high?: number | null; impliedProbability?: number | null;
  expectedValue?: number | null; verdict?: string; reasoning?: string;
};
export type Source = { url?: string; title?: string; retrievedAt?: string } | string;
export type GameReport = {
  league?: string; eventId?: string | number; competitionId?: string | number; matchup?: string; start?: string;
  recommendation?: string; bestMarket?: string; uncertainty?: string; summary?: string;
  markets?: Market[]; factors?: Record<string, string | null>; agents?: { role?: string; conclusion?: string }[];
  challenges?: string[]; consensus?: string; sources?: Source[];
};
export type Combined = { probability?: number | null; low?: number | null; high?: number | null; correlation?: string; correlatedPairs?: { a?: string; b?: string; note?: string }[]; risk?: string; riskNotes?: string; recommendation?: string };
export type Report = { version?: number; games?: GameReport[]; combined?: Combined };
export type ResultFile = { name: string; path: string; url?: string; hash?: string; mediaType?: string };
export type Delivered = { verified: boolean; jobId?: string; report: Report | null; analysis: string | null; files: ResultFile[] };

/** ipfs://CID/result.json through public gateways; a plane path through api.imd.fun. */
export function resolveUri(uri: string): string[] {
  if (uri.startsWith("ipfs://")) {
    const rest = uri.slice(7);
    return [`https://ipfs.io/ipfs/${rest}`, `https://dweb.link/ipfs/${rest}`, `https://cloudflare-ipfs.com/ipfs/${rest}`];
  }
  if (uri.startsWith("/")) return [`${IMD_API}${uri}`];
  return [uri];
}

async function firstOk(urls: string[]): Promise<Uint8Array> {
  let last: unknown = new Error("no URL");
  for (const u of urls) {
    try {
      const r = await fetch(u);
      if (r.ok) return new Uint8Array(await r.arrayBuffer());
      last = new Error(`${u}: ${r.status}`);
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

/** Fetches result.json, checks its keccak-256 against the hash the Intake wrote onchain, then the named files. */
export async function fetchDelivered(uri: string, resultHash: Hex): Promise<Delivered> {
  const bytes = await firstOk(resolveUri(uri));
  const verified = keccak256(bytes).toLowerCase() === resultHash.toLowerCase();
  const result = JSON.parse(new TextDecoder().decode(bytes)) as { jobId?: string; files?: ResultFile[] };
  const files = result.files ?? [];
  const get = async (name: string, ext: string) => {
    const f = files.find((x) => x.name === name || x.path?.endsWith(`/report.${ext}`));
    const url = f?.url ?? (f && result.jobId ? `${IMD_API}/jobs/${result.jobId}/result` : null);
    if (!url) return null;
    return new TextDecoder().decode(await firstOk([url]));
  };
  const [reportText, analysis] = await Promise.all([get("report", "json").catch(() => null), get("analysis", "md").catch(() => null)]);
  return { verified, jobId: result.jobId, report: parseReport(reportText), analysis, files };
}

/** Accepts only an object with a games array; anything else is shown as "no structured report". */
export function parseReport(text: string | null): Report | null {
  if (!text) return null;
  try {
    const r = JSON.parse(text) as Report;
    return r && Array.isArray(r.games) ? r : null;
  } catch { return null; }
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The market the consensus chose, or null for a No bet game. */
export function bestMarket(g: GameReport): Market | null {
  if ((g.recommendation ?? "").toLowerCase() !== "bet") return null;
  const ms = g.markets ?? [];
  return ms.find((m) => (m.market ?? "").toLowerCase() === (g.bestMarket ?? "").toLowerCase() && (m.verdict ?? "").toLowerCase() === "bet")
    ?? ms.find((m) => (m.verdict ?? "").toLowerCase() === "bet") ?? null;
}

export const impliedFromAmerican = (o: number | null | undefined): number | null => {
  const v = num(o);
  if (v === null || v === 0) return null;
  return v > 0 ? 100 / (v + 100) : -v / (-v + 100);
};

/** Computed here from the Swarm's own numbers: the chance every bet wins if the games were independent. */
export function independentCombined(r: Report): { probability: number | null; legs: number } {
  const ps = (r.games ?? []).map(bestMarket).filter((m): m is Market => m !== null).map((m) => num(m.probability));
  if (!ps.length || ps.some((p) => p === null)) return { probability: null, legs: ps.length };
  return { probability: (ps as number[]).reduce((a, b) => a * b, 1), legs: ps.length };
}

export type Outcome = "win" | "loss" | "no-bet" | "open";

/** Winner-market grading against the final result. Profit is per 1 unit at the market's American odds. */
export function grade(m: Market | null, final: { completed: boolean; competitors: { name: string; winner?: boolean }[] } | null): { outcome: Outcome; profit: number } {
  if (!m) return { outcome: "no-bet", profit: 0 };
  if ((m.market ?? "winner").toLowerCase() !== "winner") return { outcome: "open", profit: 0 };
  const sel = (m.selection ?? "").trim().toLowerCase();
  if (!sel || sel === "no bet") return { outcome: "no-bet", profit: 0 };
  if (!final || !final.completed) return { outcome: "open", profit: 0 };
  const winner = final.competitors.find((c) => c.winner);
  const won = winner ? winner.name.toLowerCase() === sel : sel === "draw";
  const o = Number(m.americanOdds);
  const payout = Number.isFinite(o) && o !== 0 ? (o > 0 ? o / 100 : 100 / Math.abs(o)) : 1;
  return won ? { outcome: "win", profit: payout } : { outcome: "loss", profit: -1 };
}

export function summarize(outcomes: { outcome: Outcome; profit: number }[]) {
  const graded = outcomes.filter((o) => o.outcome === "win" || o.outcome === "loss");
  const wins = graded.filter((o) => o.outcome === "win").length;
  const profit = graded.reduce((s, o) => s + o.profit, 0);
  return { graded: graded.length, wins, losses: graded.length - wins, hitRate: graded.length ? wins / graded.length : null, roi: graded.length ? profit / graded.length : null, profit };
}

export const sourceUrl = (s: Source) => (typeof s === "string" ? s : s.url ?? "");
/** Only http(s) links are rendered as links. */
export const safeHref = (u: string) => (/^https?:\/\//i.test(u) ? u : undefined);
