import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ValuationView from "@/components/fundamental/ValuationView";
import {
  deriveFreshness,
  parseValuationFile,
  type SourcedFigure,
  type ValuationResponse,
} from "@/lib/valuation";

const fig = (over: Partial<SourcedFigure> = {}): SourcedFigure => ({
  value: 12.3,
  unit: "pct",
  source: "Annual Report 2025 p. 10",
  asOf: "2026-03-24",
  ...over,
});

const rawAnalysis = (): Record<string, any> => ({
  symbol: "TEST.HK",
  name: "Test Co",
  analyst: "Muse",
  status: "complete",
  analysedAt: "2026-12-20",
  basedOnPeriod: { label: "Q3 2026", endDate: "2026-09-30" },
  staleAfterDays: 120,
  steps: {
    history: {
      asOf: "2026-12-20",
      years: ["FY2022", "FY2023", "FY2024", "FY2025", "FY2026E"].map((fy) => ({
        fiscalYear: fy,
        endDate: `${fy.slice(2, 6)}-12-31`,
        figures: {
          revenue: fig({ value: 457.3e9, unit: "RMB", source: `${fy} annual report` }),
          grossMargin: fig({ value: 22.3, source: `${fy} annual report` }),
          operatingMargin: fig({ value: 7.1, source: `${fy} annual report` }),
          fcf: fig({ value: 21.4e9, unit: "RMB", source: `${fy} cash flow` }),
          roe: fig({ value: 15.6, source: `${fy} balance sheet` }),
        },
      })),
    },
    drivers: {
      asOf: "2026-12-20",
      items: [
        { name: "Driver A", detail: "First driver", figure: fig({ value: 10.1, source: "Q3 deck" }), source: "Q3 deck", asOf: "2026-11-18" },
        { name: "Driver B", detail: "Second driver", source: "Q3 deck", asOf: "2026-11-18" },
        { name: "Driver C", detail: "Third driver", source: "Q3 deck", asOf: "2026-11-18" },
      ],
    },
    cases: {
      asOf: "2026-12-20",
      bear: { valuePerShare: fig({ value: 18, unit: "HKD", source: "Muse model" }), assumptions: [{ label: "Growth", figure: fig({ value: 5, source: "Muse model" }) }] },
      base: { valuePerShare: fig({ value: 28, unit: "HKD", source: "Muse model" }), assumptions: [] },
      bull: { valuePerShare: fig({ value: 42, unit: "HKD", source: "Muse model" }), assumptions: [] },
    },
    impliedGrowth: {
      asOf: "2026-12-20",
      price: fig({ value: 25.22, unit: "HKD", source: "Yahoo Finance close", asOf: "2026-12-24" }),
      impliedGrowth: fig({ value: 14.2, source: "Reverse DCF" }),
      historical: [{ label: "5-yr revenue CAGR", figure: fig({ value: 13.0, source: "History table" }) }],
      method: "Reverse DCF, 10% discount rate",
      source: "Muse model",
    },
    requiredReturn: {
      asOf: "2026-12-20",
      targetReturn: fig({ value: 15, source: "Framework target (approved 2026-12-25)" }),
      horizonYears: fig({ value: 5, unit: "yrs", source: "Framework target (approved 2026-12-25)" }),
      requiredGrowth: fig({ value: 18.4, source: "Muse model" }),
      requiredExitMultiple: fig({ value: 22.5, unit: "x", source: "Muse model" }),
      currentMultiple: fig({ value: 19.8, unit: "x", source: "Yahoo Finance" }),
      method: "5-year IRR",
      source: "Muse model",
    },
    postEarnings: {
      period: { label: "Q3 2026", endDate: "2026-09-30" },
      updatedAt: "2026-12-20",
      broke: [{ text: "Smartphone margin slipped", source: "Q3 results", asOf: "2026-11-18" }],
      holds: [{ text: "EV deliveries on track", source: "Q3 results", asOf: "2026-11-18" }],
    },
  },
});

function responseFor(raw: unknown, latestCachedPeriodEnd: string | null, symbol = "TEST.HK"): ValuationResponse {
  const parsed = parseValuationFile({ schemaVersion: 1, analyses: { [symbol]: raw } }, { onlySymbol: symbol });
  const analysis = parsed.analyses[symbol] ?? null;
  return {
    symbol,
    analysis,
    freshness: deriveFreshness(analysis, { latestCachedPeriodEnd, now: new Date("2026-12-27T04:00:00Z") }),
    cache: {
      source: "fundamentals_cache.json + av_earnings_cache.json (weekly GHA)",
      fundamentalsUpdated: "2026-12-20T10:35:21Z",
      earningsUpdated: "2026-12-20T10:34:41Z",
      latestCachedPeriodEnd,
      fundamentalsPeriodCount: 2,
    },
    issues: parsed.issues,
  };
}

describe("ValuationView rendering", () => {
  it("renders all 6 steps with source + as-of next to every figure", () => {
    const html = renderToStaticMarkup(React.createElement(ValuationView, { data: responseFor(rawAnalysis(), "2026-06-30") }));
    expect(html).toContain("1 · 5-year history");
    expect(html).toContain("2 · Value drivers");
    expect(html).toContain("3 · Bear / base / bull");
    expect(html).toContain("4 · Implied growth");
    expect(html).toContain("5 · Growth + exit multiple");
    expect(html).toContain("6 · Post-earnings update");
    expect(html).toContain("fresh");
    // a history figure + its citation
    expect(html).toContain("RMB 457.3B");
    expect(html).toContain("FY2022 annual report · as of 2026-03-24");
    // cases range, not a single number
    expect(html).toContain("Case range");
    expect(html).toContain("HK$18.00");
    expect(html).toContain("HK$42.00");
    // implied growth + required return
    expect(html).toContain("14.2%");
    expect(html).toContain("Yahoo Finance close · as of 2026-12-24");
    expect(html).toContain("22.5x");
    expect(html).toContain("15.0%");
    // post-earnings
    expect(html).toContain("What broke");
    expect(html).toContain("Smartphone margin slipped");
    expect(html).toContain("EV deliveries on track");
  });

  it("never renders an unsourced figure — shows an explicit hidden marker and the issue", () => {
    const raw = rawAnalysis();
    raw.steps.history.years[0].figures.revenue = { value: 987654, unit: "RMB", source: "", asOf: "2026-03-24" };
    const data = responseFor(raw, "2026-06-30");
    const html = renderToStaticMarkup(React.createElement(ValuationView, { data }));
    expect(html).not.toContain("987654");
    expect(html).toContain("unsourced (hidden)");
    expect(html).toContain("data issue(s) — unsourced figures hidden");
  });

  it("shows an explicit stale banner when the fundamentals cache has a newer period", () => {
    const raw = rawAnalysis();
    raw.basedOnPeriod = { label: "Q2 2026", endDate: "2026-06-30" };
    const data = responseFor(raw, "2026-09-30");
    expect(data.freshness.status).toBe("stale");
    const html = renderToStaticMarkup(React.createElement(ValuationView, { data }));
    expect(html).toContain("STALE since 2026-09-30");
    expect(html).toContain("Stale since 2026-09-30 — not current.");
    expect(html).toContain("newer period (2026-09-30)");
  });

  it("shows explicit 'not yet analysed' states when no analysis exists", () => {
    const data = responseFor(null, "2026-06-30", "1810.HK");
    data.analysis = null;
    data.freshness = deriveFreshness(null, { now: new Date("2026-12-27T04:00:00Z") });
    const html = renderToStaticMarkup(React.createElement(ValuationView, { data }));
    expect(html).toContain("Not yet analysed for 1810.HK");
    expect((html.match(/Not yet analysed — awaiting Muse analysis\./g) ?? []).length).toBe(6);
    expect(html).toContain("not yet analysed");
  });
});
