// src/app/api/paper-track/route.ts
// Serves the Muse-supplied momentum paper track (M2 vs M4 vs SPY) plus derived
// statistics and a freshness verdict. See docs/momentum-paper-track-data.md
// (issue #97).
import { NextResponse } from "next/server";
import {
  deriveFreshness,
  deriveStats,
  parsePaperTrackFile,
  type PaperTrackResponse,
} from "@/lib/paperTrack";
// Bundled copy of the seeded file: lets a branch/preview deploy (where raw main
// does not have the file yet) and a transient raw fetch failure still render the
// real state instead of a 503. Freshness is always computed from the points, so
// an old bundled copy still shows as stale.
import seededTrack from "../../../../momentum_paper_track.json";

export const maxDuration = 30;
export const dynamic = "force-dynamic";

const RAW =
  "https://raw.githubusercontent.com/sc4stock-pixel/stock-analysis-technical-and-fundamental/main";
const TRACK_URL = `${RAW}/momentum_paper_track.json`;

// 10 min TTL — same bound as /api/valuation so a data commit on main is visible
// within one TTL window on a warm serverless instance.
const TTL_MS = 10 * 60 * 1000;

let snapshot: { raw: unknown; fetchedAt: number } | null = null;

async function getRaw(): Promise<unknown | null> {
  const now = Date.now();
  if (snapshot && now - snapshot.fetchedAt < TTL_MS) return snapshot.raw;
  try {
    const res = await fetch(TRACK_URL, { cache: "no-store" });
    if (!res.ok) return seededTrack as unknown;
    const raw = await res.json();
    snapshot = { raw, fetchedAt: now };
    return raw;
  } catch {
    return seededTrack as unknown;
  }
}

export async function GET() {
  const raw = await getRaw();
  if (raw === null) {
    return NextResponse.json(
      { error: "momentum_paper_track.json unavailable" },
      { status: 503 },
    );
  }

  const { file, issues } = parsePaperTrackFile(raw);
  const stats = deriveStats(file.points, file.historicalPoints);
  const freshness = deriveFreshness(file.points, {
    updated: file.updated,
    staleAfterDays: file.staleAfterDays,
  });

  const body: PaperTrackResponse = {
    track: file,
    points: file.points,
    historicalPoints: file.historicalPoints,
    stats,
    freshness,
    issues,
  };
  return NextResponse.json(body);
}
