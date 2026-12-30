// src/app/api/strategy-lab/route.ts
// Serves the Strategy Lab: the Muse-supplied scout log + generalized paper
// tracks from strategy_lab.json, with the existing momentum M2 vs M4 track
// (momentum_paper_track.json) adapted in as the first track entry.
// See docs/strategy-lab-data.md (issue #103).
import { NextResponse } from "next/server";
import { resolveStrategyLab, type StrategyLabResponse } from "@/lib/strategyLab";
// Bundled copies of the seeded files: lets a branch/preview deploy (where raw
// main does not have the file yet) and a transient raw fetch failure still
// render the real state instead of an error. Freshness is always computed from
// the points, so an old bundled copy still shows as stale.
import seededLab from "../../../../strategy_lab.json";
import seededMomentum from "../../../../momentum_paper_track.json";

export const maxDuration = 30;
export const dynamic = "force-dynamic";

const RAW =
  "https://raw.githubusercontent.com/sc4stock-pixel/stock-analysis-technical-and-fundamental/main";
const LAB_URL = `${RAW}/strategy_lab.json`;
const MOMENTUM_URL = `${RAW}/momentum_paper_track.json`;

// 10 min TTL — same bound as /api/valuation and /api/paper-track so a data
// commit on main is visible within one TTL window on a warm serverless instance.
const TTL_MS = 10 * 60 * 1000;

let labSnapshot: { raw: unknown; fetchedAt: number } | null = null;
let momentumSnapshot: { raw: unknown; fetchedAt: number } | null = null;

async function fetchRaw(url: string, fallback: unknown): Promise<{ raw: unknown; ok: boolean }> {
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return { raw: fallback, ok: false };
    return { raw: await res.json(), ok: true };
  } catch {
    return { raw: fallback, ok: false };
  }
}

async function getLabRaw(): Promise<unknown> {
  const now = Date.now();
  if (labSnapshot && now - labSnapshot.fetchedAt < TTL_MS) return labSnapshot.raw;
  const { raw, ok } = await fetchRaw(LAB_URL, seededLab as unknown);
  if (ok) labSnapshot = { raw, fetchedAt: now };
  return raw;
}

async function getMomentumRaw(): Promise<unknown> {
  const now = Date.now();
  if (momentumSnapshot && now - momentumSnapshot.fetchedAt < TTL_MS) return momentumSnapshot.raw;
  const { raw, ok } = await fetchRaw(MOMENTUM_URL, seededMomentum as unknown);
  if (ok) momentumSnapshot = { raw, fetchedAt: now };
  return raw;
}

export async function GET() {
  const [labRaw, momentumRaw] = await Promise.all([getLabRaw(), getMomentumRaw()]);
  const body: StrategyLabResponse = resolveStrategyLab(labRaw, momentumRaw);
  return NextResponse.json(body);
}
