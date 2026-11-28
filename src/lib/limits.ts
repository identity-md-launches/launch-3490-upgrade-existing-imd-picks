/** Browser-side spending limit, on top of the onchain self-exclusion. One slip counts once. */
const KEY = "imd-picks:limits";
type Limits = { dailyMax: number; log: number[]; adult: boolean };

export function readLimits(): Limits {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Limits>;
    return { dailyMax: v.dailyMax ?? 3, log: v.log ?? [], adult: v.adult ?? false };
  } catch {
    return { dailyMax: 3, log: [], adult: false };
  }
}
export const writeLimits = (l: Limits) => localStorage.setItem(KEY, JSON.stringify(l));
export const usedToday = (l: Limits, now = Date.now()) => l.log.filter((t) => now - t < 86_400_000).length;
export function recordPurchase() {
  const l = readLimits();
  writeLimits({ ...l, log: [...l.log.filter((t) => Date.now() - t < 86_400_000), Date.now()] });
}

/** Labels and start times the buyer saw, by request id, so history reads well. The contract keeps the ids. */
const LABELS = "imd-picks:slips";
export type SlipMemo = { games: { label: string; league: number; start: string }[]; tx?: string };
const memos = (): Record<string, SlipMemo> => { try { return JSON.parse(localStorage.getItem(LABELS) ?? "{}"); } catch { return {}; } };
export const rememberSlip = (id: string, memo: SlipMemo) => { const m = memos(); m[id.toLowerCase()] = memo; localStorage.setItem(LABELS, JSON.stringify(m)); };
export const slipMemo = (id: string): SlipMemo | undefined => memos()[id.toLowerCase()];

/** A payment in flight, so a reload or a second click never sends a second one. */
const PENDING = "imd-picks:pending";
export type Pending = { slipKey: string; hash: string; at: number };
export const readPending = (): Pending | null => { try { return JSON.parse(localStorage.getItem(PENDING) ?? "null"); } catch { return null; } };
export const writePending = (p: Pending | null) => (p ? localStorage.setItem(PENDING, JSON.stringify(p)) : localStorage.removeItem(PENDING));
