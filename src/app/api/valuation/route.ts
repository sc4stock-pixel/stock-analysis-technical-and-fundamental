// src/app/api/valuation/route.ts
// Serves the Muse-supplied 6-step valuation analysis for one symbol, plus a
// freshness verdict computed against the existing fundamentals / earnings caches.
// See docs/valuation-framework-data.md (issue #95).
import { NextRequest, NextResponse } from "next/server";
import {
  deriveFreshness,
  parseValuationFile,
  type ValuationResponse,
} from "@/lib/valuation";

export const maxDuration = 30;

const RAW =
  "https://raw.githubusercontent.com/sc4stock-pixel/stock-analysis-technical-and-fundamental/main";
const VALUATION_URL = `${RAW}/valuation_analyses.json`;
const FUND_CACHE_URL = `${RAW}/fundamentals_cache.json`;
const EARNINGS_CACHE_URL = `${RAW}/av_earnings_cache.json`;

// 10 min TTL — same bound as /api/fundamentals so a cache commit on main is
// visible within one TTL window on a warm serverless instance.
const TTL_MS = 10 * 60 * 1000;

interface FundamentalsFile {
  updated?: string;
  data?: Record<string, { periods?: { endDate?: string }[] }>;
}

interface EarningsFile {
  updated?: string;
  data?: Record<string, { quarters?: { fiscalDateEnding?: string }[] }>;
}

interface Snapshot {
  valuation: unknown;
  fundamentals: FundamentalsFile | null;
  earnings: EarningsFile | null;
  fetchedAt: number;
}

let snapshot: Snapshot | null = null;

async function fetchJson(url: string): Promise<unknown | null> {
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function getSnapshot(): Promise<Snapshot> {
  const now = Date.now();
  if (snapshot && now - snapshot.fetchedAt < TTL_MS) return snapshot;
  const [valuation, fundamentals, earnings] = await Promise.all([
    fetchJson(VALUATION_URL),
    fetchJson(FUND_CACHE_URL),
    fetchJson(EARNINGS_CACHE_URL),
  ]);
  snapshot = {
    valuation,
    fundamentals: (fundamentals as FundamentalsFile | null) ?? null,
    earnings: (earnings as EarningsFile | null) ?? null,
    fetchedAt: now,
  };
  return snapshot;
}

function latestPeriodEnd(dates: (string | undefined)[]): string | null {
  const clean = dates.filter(
    (d): d is string => typeof d === "string" && d.length >= 10,
  );
  if (clean.length === 0) return null;
  return clean.sort()[clean.length - 1];
}

export async function GET(req: NextRequest) {
  const symbol = req.nextUrl.searchParams.get("symbol")?.toUpperCase();
  if (!symbol) {
    return NextResponse.json({ error: "symbol query param required" }, { status: 400 });
  }

  const { valuation, fundamentals, earnings } = await getSnapshot();
  if (valuation === null) {
    return NextResponse.json(
      { symbol, error: "valuation_analyses.json unavailable" },
      { status: 503 },
    );
  }

  const { analyses, issues } = parseValuationFile(valuation, { onlySymbol: symbol });
  const analysis = analyses[symbol] ?? null;

  const fundPeriods = fundamentals?.data?.[symbol]?.periods ?? [];
  const earnQuarters = earnings?.data?.[symbol]?.quarters ?? [];
  const latestCachedPeriodEnd = latestPeriodEnd([
    ...fundPeriods.map((p) => p.endDate),
    ...earnQuarters.map((q) => q.fiscalDateEnding),
  ]);

  const freshness = deriveFreshness(analysis, { latestCachedPeriodEnd });

  const body: ValuationResponse = {
    symbol,
    analysis,
    freshness,
    cache: {
      source: "fundamentals_cache.json + av_earnings_cache.json (weekly GHA)",
      fundamentalsUpdated: fundamentals?.updated ?? null,
      earningsUpdated: earnings?.updated ?? null,
      latestCachedPeriodEnd,
      fundamentalsPeriodCount: fundPeriods.length,
    },
    issues,
  };
  return NextResponse.json(body);
}
