import { describe, it, expect, vi, afterEach } from "vitest";
import { NextRequest } from "next/server";

const fig = (over: Record<string, unknown> = {}) => ({
  value: 12.3,
  unit: "pct",
  source: "Annual Report 2025 p. 10",
  asOf: "2026-03-24",
  ...over,
});

const analysis = (basedOnEnd: string) => ({
  symbol: "1810.HK",
  name: "Xiaomi",
  analyst: "Muse",
  status: "complete",
  analysedAt: "2026-12-20",
  basedOnPeriod: { label: "Q2 2026", endDate: basedOnEnd },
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
  },
});

function mockFetch(files: Record<string, unknown>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const hit = Object.keys(files).find((name) => url.includes(name));
      if (!hit) return new Response("not found", { status: 404 });
      return new Response(JSON.stringify(files[hit]), { status: 200 });
    }),
  );
}

const req = (qs: string) => new NextRequest(`http://localhost/api/valuation${qs}`);

afterEach(() => vi.restoreAllMocks());

describe("/api/valuation GET", () => {
  it("400 when symbol is missing", async () => {
    vi.resetModules();
    const { GET } = await import("./route");
    const res = await GET(req(""));
    expect(res.status).toBe(400);
  });

  it("503 when valuation_analyses.json is unavailable", async () => {
    vi.resetModules();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 500 })));
    const { GET } = await import("./route");
    const res = await GET(req("?symbol=1810.HK"));
    expect(res.status).toBe(503);
  });

  it("returns analysis + stale freshness when the fundamentals cache has a newer period", async () => {
    vi.resetModules();
    mockFetch({
      "valuation_analyses.json": { schemaVersion: 1, analyses: { "1810.HK": analysis("2026-06-30") } },
      "fundamentals_cache.json": {
        updated: "2026-12-20T10:35:21Z",
        data: { "1810.HK": { periods: [{ endDate: "2026-09-30" }, { endDate: "2026-06-30" }] } },
      },
      "av_earnings_cache.json": { updated: "2026-12-20T10:34:41Z", data: {} },
    });
    const { GET } = await import("./route");
    const res = await GET(req("?symbol=1810.hk"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.symbol).toBe("1810.HK");
    expect(body.analysis.symbol).toBe("1810.HK");
    expect(body.freshness.status).toBe("stale");
    expect(body.freshness.staleSince).toBe("2026-09-30");
    expect(body.cache.latestCachedPeriodEnd).toBe("2026-09-30");
    expect(body.cache.fundamentalsUpdated).toBe("2026-12-20T10:35:21Z");
    expect(body.cache.fundamentalsPeriodCount).toBe(2);
    expect(body.issues).toEqual([]);
  });

  it("returns not_analysed for a symbol with no entry and does not leak other symbols' issues", async () => {
    vi.resetModules();
    const bad = analysis("2026-09-30");
    (bad.steps.history.years[0].figures as any).revenue = { value: 1, unit: "RMB", source: "", asOf: "2026-03-24" };
    mockFetch({
      "valuation_analyses.json": { schemaVersion: 1, analyses: { "1810.HK": bad } },
      "fundamentals_cache.json": {
        updated: "2026-12-20T10:35:21Z",
        data: { "0700.HK": { periods: [{ endDate: "2026-09-30" }] } },
      },
      "av_earnings_cache.json": { updated: "2026-12-20T10:34:41Z", data: {} },
    });
    const { GET } = await import("./route");
    const res = await GET(req("?symbol=0700.HK"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.analysis).toBeNull();
    expect(body.freshness.status).toBe("not_analysed");
    expect(body.cache.latestCachedPeriodEnd).toBe("2026-09-30");
    expect(body.issues).toEqual([]);
  });

  it("surfaces an unsourced figure as an issue and hides it in the response", async () => {
    vi.resetModules();
    const bad = analysis("2026-09-30");
    (bad.steps.history.years[0].figures as any).revenue = { value: 987654, unit: "RMB", source: "", asOf: "2026-03-24" };
    mockFetch({
      "valuation_analyses.json": { schemaVersion: 1, analyses: { "1810.HK": bad } },
      "fundamentals_cache.json": {
        updated: "2026-12-20T10:35:21Z",
        data: { "1810.HK": { periods: [{ endDate: "2026-09-30" }] } },
      },
      "av_earnings_cache.json": { updated: "2026-12-20T10:34:41Z", data: {} },
    });
    const { GET } = await import("./route");
    const body = await (await GET(req("?symbol=1810.HK"))).json();
    expect(body.analysis.steps.history.years[0].figures.revenue).toBeNull();
    expect(body.issues.some((i: string) => i.includes("figure hidden"))).toBe(true);
  });
});
