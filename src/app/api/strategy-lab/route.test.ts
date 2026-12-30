import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "fs";
import path from "path";

function committed(name: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(process.cwd(), name), "utf8"));
}

const syntheticTrack = {
  id: "breakout-demo",
  name: "Breakout demo",
  series: [
    { key: "S", label: "S · breakout", role: "strategy" },
    { key: "REF", label: "REF · benchmark", role: "reference" },
  ],
  rules: {
    lines: ["S: 20-day high entry, 10-day low exit."],
    baselineDate: "2026-12-31",
    baselineAmount: 10000,
    currency: "USD",
    indexLevel: 100,
    liveStartMonth: "2027-01",
  },
  points: [
    {
      month: "2027-01",
      asOf: "2027-01-29",
      source: "Muse — Jan 2027 closes",
      nav: { S: 10100, REF: 10050 },
      holdings: { S: [{ symbol: "NVDA", weightPct: 100 }] },
      switches: { S: 0 },
    },
  ],
  historicalPoints: [],
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.doUnmock("../../../../strategy_lab.json");
  vi.doUnmock("../../../../momentum_paper_track.json");
});

describe("GET /api/strategy-lab", () => {
  it("falls back to the bundled files when raw main is unreachable (contents-agnostic, zero issues)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-28T03:00:00Z"));
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    const { GET } = await import("@/app/api/strategy-lab/route");
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();

    const labFile = committed("strategy_lab.json");
    const momentumFile = committed("momentum_paper_track.json");
    expect(body.schemaVersion).toBe(1);
    expect(body.issues).toEqual([]);
    expect(body.candidates.length).toBe((labFile.candidates as unknown[]).length);
    // momentum M2 vs M4 is always the first track entry; lab tracks follow.
    expect(body.tracks[0].id).toBe("momentum-m2-m4");
    expect(body.tracks[0].sourceLabel).toBe("momentum_paper_track.json");
    expect(body.tracks[0].issues).toEqual([]);
    expect(body.tracks[0].historicalPoints.length).toBe(
      (momentumFile.historicalPoints as unknown[]).length,
    );
    expect(body.tracks[0].points.length).toBe((momentumFile.points as unknown[]).length);
    expect(body.tracks[0].series.map((s: { key: string }) => s.key)).toEqual(["M2", "M4", "SPY"]);
    expect(body.tracks.length).toBe(1 + (labFile.tracks as unknown[]).length);
    // Freshness tracks live points only, so the empty live state still shows empty.
    expect(body.tracks[0].freshness.status).toBe("empty");
  }, 20000);

  it("falls back to synthetic empty bundled seeds as the explicit empty states", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-28T03:00:00Z"));
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    vi.doMock("../../../../strategy_lab.json", () => ({
      default: {
        schemaVersion: 1,
        updated: null,
        staleAfterDays: 45,
        candidates: [],
        tracks: [],
      },
    }));
    vi.doMock("../../../../momentum_paper_track.json", () => ({
      default: {
        schemaVersion: 1,
        updated: null,
        staleAfterDays: 45,
        points: [],
        historicalPoints: [],
      },
    }));
    const { GET } = await import("@/app/api/strategy-lab/route");
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.issues).toEqual([]);
    expect(body.candidates).toEqual([]);
    expect(body.tracks).toHaveLength(1);
    expect(body.tracks[0].id).toBe("momentum-m2-m4");
    expect(body.tracks[0].points).toEqual([]);
    expect(body.tracks[0].historicalPoints).toEqual([]);
    expect(body.tracks[0].freshness.status).toBe("empty");
    expect(body.tracks[0].stats.months).toBe(0);
    expect(body.tracks[0].stats.sinceStart.months).toBe(0);
  }, 20000);

  it("serves a cited candidate and a second track from raw main with derived stats", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-30T00:00:00Z"));
    const labRaw = {
      schemaVersion: 1,
      updated: "2027-01-30T03:00:00Z",
      staleAfterDays: 45,
      candidates: [
        {
          id: "breakout-demo-cand",
          name: "Breakout demo",
          proposedDate: "2026-12-20",
          mechanism: "Buy 20-day highs, exit on 10-day lows.",
          evidence: "In-sample check only; out-of-sample pending.",
          status: "testing",
          verdict: "Backtest approved 29 Dec 2026.",
          trackId: "breakout-demo",
          backtestRef: "docs/breakout-backtest.md",
          source: "Muse strategy scout — Jan 2027",
          asOf: "2027-01-30",
        },
      ],
      tracks: [syntheticTrack],
    };
    const momentumRaw = {
      schemaVersion: 1,
      updated: "2027-01-30T03:00:00Z",
      staleAfterDays: 45,
      points: [],
      historicalPoints: [],
    };
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      json: async () => (url.includes("strategy_lab.json") ? labRaw : momentumRaw),
    }));
    vi.stubGlobal("fetch", fetchMock);
    const { GET } = await import("@/app/api/strategy-lab/route");
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(body.issues).toEqual([]);
    expect(body.candidates).toHaveLength(1);
    expect(body.candidates[0].trackId).toBe("breakout-demo");
    expect(body.tracks.map((t: { id: string }) => t.id)).toEqual(["momentum-m2-m4", "breakout-demo"]);
    const t = body.tracks[1];
    expect(t.sourceLabel).toBe("strategy_lab.json");
    expect(t.freshness.status).toBe("fresh");
    expect(t.freshness.asOf).toBe("2027-01-29");
    expect(t.stats.months).toBe(1);
    expect(t.stats.sinceStart.bySeries.S.cumulativeReturnPct).toBeCloseTo(1, 6);
    expect(t.stats.sinceLiveStart.switches).toEqual({ S: 0 });
    expect(t.stats.latestHoldings.S).toEqual([{ symbol: "NVDA", weightPct: 100 }]);
  }, 20000);
});
