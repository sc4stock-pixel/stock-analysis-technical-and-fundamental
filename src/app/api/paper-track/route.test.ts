import { describe, it, expect, vi, afterEach } from "vitest";

const fixturePoint = {
  month: "2027-01",
  asOf: "2027-01-29",
  source: "Muse paper track — month-end closes",
  nav: { M2: 10100, M4: 10050, SPY: 10020 },
  holdings: {
    M2: [
      { symbol: "AAPL", return6mPct: 12.3 },
      { symbol: "MSFT", return6mPct: 9.1 },
      { symbol: "NVDA", return6mPct: 25.4 },
    ],
    M4: ["AAPL", "MSFT", "GOOGL", "META", "AMD", "NVDA", "TSM"].map((symbol, i) => ({
      symbol,
      return6mPct: 5 + i,
    })),
  },
  switches: { M2: 0, M4: 0 },
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.doUnmock("../../../../momentum_paper_track.json");
});

describe("GET /api/paper-track", () => {
  it("falls back to the bundled file when raw main is unreachable (contents-agnostic, zero issues)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-28T03:00:00Z"));
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    const { GET } = await import("@/app/api/paper-track/route");
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.track.schemaVersion).toBe(1);
    expect(body.issues).toEqual([]);
    // Live points stay empty until the first point after Jan 2027 month-end;
    // historical (simulated) points are Muse-supplied and may be non-empty.
    expect(body.points).toEqual([]);
    expect(Array.isArray(body.historicalPoints)).toBe(true);
    expect(body.stats.months).toBe(0);
    expect(body.stats.historicalMonths).toBe(body.historicalPoints.length);
    expect(body.stats.liveMonths).toBe(0);
    expect(body.stats.byStrategy.M2.cumulativeReturnPct).toBeNull();
    expect(body.stats.sinceLiveStart.months).toBe(0);
    const historicalInScope = body.historicalPoints.filter(
      (p: { month: string }) => p.month >= "2024-12",
    ).length;
    expect(body.stats.sinceDec2024.months).toBe(historicalInScope);
    // Freshness tracks live points only, so the empty live state still shows empty.
    expect(body.freshness.status).toBe("empty");
  });

  it("falls back to an empty bundled seed as the explicit empty state (synthetic empty fixture)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-28T03:00:00Z"));
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    vi.doMock("../../../../momentum_paper_track.json", () => ({
      default: {
        schemaVersion: 1,
        updated: null,
        staleAfterDays: 45,
        points: [],
        historicalPoints: [],
      },
    }));
    const { GET } = await import("@/app/api/paper-track/route");
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.track.schemaVersion).toBe(1);
    expect(body.points).toEqual([]);
    expect(body.historicalPoints).toEqual([]);
    expect(body.issues).toEqual([]);
    expect(body.freshness.status).toBe("empty");
    expect(body.stats.months).toBe(0);
    expect(body.stats.historicalMonths).toBe(0);
    expect(body.stats.byStrategy.M2.cumulativeReturnPct).toBeNull();
    expect(body.stats.sinceDec2024.months).toBe(0);
    expect(body.stats.sinceLiveStart.months).toBe(0);
  });

  it("serves a cited point from raw main with derived stats and freshness", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-30T00:00:00Z"));
    const raw = {
      schemaVersion: 1,
      updated: "2027-01-30T03:00:00Z",
      staleAfterDays: 45,
      points: [fixturePoint],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => raw }),
    );
    const { GET } = await import("@/app/api/paper-track/route");
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.points).toHaveLength(1);
    expect(body.issues).toEqual([]);
    expect(body.freshness.status).toBe("fresh");
    expect(body.freshness.asOf).toBe("2027-01-29");
    expect(body.stats.byStrategy.M2.cumulativeReturnPct).toBeCloseTo(1, 6);
    expect(body.stats.byStrategy.M2.winMonths).toBe(1);
    expect(body.stats.switches).toEqual({ M2: 0, M4: 0 });
    expect(body.stats.historicalMonths).toBe(0);
    expect(body.stats.sinceLiveStart.months).toBe(1);
  });

  it("serves historical backtest points alongside live points with both stat scopes (issue #99)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-30T00:00:00Z"));
    const raw = {
      schemaVersion: 1,
      updated: "2027-01-30T03:00:00Z",
      staleAfterDays: 45,
      points: [fixturePoint],
      historicalPoints: [
        {
          month: "2026-11",
          asOf: "2026-11-28",
          source: "Muse backtest — Yahoo adjusted monthly closes",
          nav: { M2: 12000, M4: 10500, SPY: 10200 },
        },
        {
          month: "2026-12",
          asOf: "2026-12-28",
          source: "Muse backtest — Yahoo adjusted monthly closes",
          nav: { M2: 9000, M4: 10000, SPY: 10100 },
        },
      ],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => raw }),
    );
    const { GET } = await import("@/app/api/paper-track/route");
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.issues).toEqual([]);
    expect(body.historicalPoints).toHaveLength(2);
    expect(body.points).toHaveLength(1);
    expect(body.stats.historicalMonths).toBe(2);
    expect(body.stats.liveMonths).toBe(1);
    // since Dec 2024: 3 months (2 simulated + 1 live), chained: 90 × 1.01 = 90.9 → -9.1%
    expect(body.stats.sinceDec2024.months).toBe(3);
    expect(body.stats.sinceDec2024.byStrategy.M2.cumulativeReturnPct).toBeCloseTo(-9.1, 6);
    expect(body.stats.sinceDec2024.byStrategy.M2.winMonths).toBe(2); // Nov +20%, Jan +1%
    // since live start: 1 month, live baseline: +1%
    expect(body.stats.sinceLiveStart.months).toBe(1);
    expect(body.stats.sinceLiveStart.byStrategy.M2.cumulativeReturnPct).toBeCloseTo(1, 6);
    expect(body.freshness.status).toBe("fresh");
  });
});
