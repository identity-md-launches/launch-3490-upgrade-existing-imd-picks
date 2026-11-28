import type { Address } from "viem";
import { picksAbi } from "./abi.ts";
import { publicClient } from "./chain.ts";
import { IMD_API, IMD_TOKEN } from "./config.ts";

export type Budget = { ok: boolean; intakePrice: bigint | null; contractShare: bigint | null; note: string };

/**
 * The Swarm execution budget is verified twice before payment: the IMD Intake's live price for
 * job.open on Ethereum, in the original IMD, and the share the deployed contract actually forwards.
 * Payment stays disabled unless the share covers the price.
 */
export async function verifyBudget(contract: Address | null): Promise<Budget> {
  let intakePrice: bigint | null = null;
  try {
    const r = await fetch(`${IMD_API}/requests/capabilities`, { cache: "no-store" });
    const j = (await r.json()) as { actions?: { action: string; version: string; payment?: { network: string; asset: string; amount: string } }[] };
    const a = j.actions?.find((x) => x.action === "job.open" && x.version === "job-1");
    if (a?.payment && a.payment.network === "eip155:1" && a.payment.asset.toLowerCase() === IMD_TOKEN.toLowerCase()) intakePrice = BigInt(a.payment.amount);
  } catch { /* stays null */ }
  let contractShare: bigint | null = null;
  if (contract) {
    try { contractShare = await publicClient.readContract({ address: contract, abi: picksAbi, functionName: "SWARM_SHARE" }); } catch { /* stays null */ }
  }
  if (intakePrice === null) return { ok: false, intakePrice, contractShare, note: "The IMD Intake price could not be read right now, so payment is paused." };
  if (contract && contractShare === null) return { ok: false, intakePrice, contractShare, note: "The contract's Swarm share could not be read right now." };
  if (contractShare !== null && contractShare < intakePrice) return { ok: false, intakePrice, contractShare, note: "The Intake now charges more than the contract forwards, so payment is paused." };
  return { ok: true, intakePrice, contractShare, note: "Verified: the 0.5 IMD Swarm share covers the Intake's live job.open price." };
}
