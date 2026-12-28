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
});

describe("GET /api/paper-track", () => {
  it("falls back to the bundled seeded file when raw main is unreachable (empty state, zero issues)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-28T03:00:00Z"));
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    const { GET } = await import("@/app/api/paper-track/route");
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.track.schemaVersion).toBe(1);
    expect(body.points).toEqual([]);
    expect(body.issues).toEqual([]);
    expect(body.freshness.status).toBe("empty");
    expect(body.stats.months).toBe(0);
    expect(body.stats.byStrategy.M2.cumulativeReturnPct).toBeNull();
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
  });
});
