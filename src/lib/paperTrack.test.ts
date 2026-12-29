import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import {
  PAPER_TRACK_BASKET,
  PAPER_TRACK_RULES,
  buildIndexSeries,
  buildMonthlyRows,
  buildTrackMonthlyRows,
  buildTrackSeries,
  deriveFreshness,
  deriveStats,
  formatPct,
  formatUsd,
  parsePaperTrackFile,
  shortMonth,
  type PaperTrackPoint,
} from "@/lib/paperTrack";
import { labelIndices } from "@/components/paper-track/PaperTrackChart";

function point(month = "2027-01", over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    month,
    asOf: `${month}-29`,
    source: "Muse paper track — month-end closes",
    nav: { M2: 10100, M4: 10050, SPY: 10020 },
    holdings: {
      M2: [
        { symbol: "AAPL", return6mPct: 12.3 },
        { symbol: "MSFT", return6mPct: 9.1 },
        { symbol: "NVDA", return6mPct: 25.4 },
      ],
      M4: PAPER_TRACK_BASKET.map((symbol, i) => ({ symbol, return6mPct: 5 + i })),
    },
    switches: { M2: 0, M4: 0 },
    ...over,
  };
}

function fileWith(points: unknown[]): Record<string, unknown> {
  return {
    schemaVersion: 1,
    updated: "2027-02-01T03:00:00Z",
    staleAfterDays: 45,
    points,
  };
}

function parsed(points: unknown[]) {
  return parsePaperTrackFile(fileWith(points));
}

describe("parsePaperTrackFile — committed file is schema-valid (contents-agnostic)", () => {
  it("the committed momentum_paper_track.json parses with zero issues and no dropped or invented points", () => {
    const file = path.join(process.cwd(), "momentum_paper_track.json");
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    const res = parsePaperTrackFile(raw);
    expect(res.issues).toEqual([]);
    expect(res.file.schemaVersion).toBe(1);
    expect(res.file.staleAfterDays).toBe(45);
    // Muse-supplied data: the file may hold live and/or historical points at any
    // time. Zero issues above means nothing was dropped or repaired, so every
    // committed entry must survive validation and nothing extra may appear.
    expect(res.file.points).toHaveLength(Array.isArray(raw.points) ? raw.points.length : 0);
    expect(res.file.historicalPoints).toHaveLength(
      Array.isArray(raw.historicalPoints) ? raw.historicalPoints.length : 0,
    );
  });

  it("empty-state freshness is covered on a synthetic empty fixture", () => {
    const res = parsePaperTrackFile(fileWith([]));
    expect(res.issues).toEqual([]);
    expect(res.file.points).toEqual([]);
    expect(res.file.historicalPoints).toEqual([]);
    const fresh = deriveFreshness(res.file.points, {
      updated: res.file.updated,
      staleAfterDays: res.file.staleAfterDays,
      now: new Date("2026-12-28T03:00:00Z"),
    });
    expect(fresh.status).toBe("empty");
  });
});

describe("parsePaperTrackFile — validation and sourcing", () => {
  it("accepts a fully sourced point and keeps it", () => {
    const res = parsed([point("2027-01")]);
    expect(res.issues).toEqual([]);
    expect(res.file.points).toHaveLength(1);
    expect(res.file.points[0].month).toBe("2027-01");
    expect(res.file.points[0].nav.M2).toBe(10100);
    expect(res.file.points[0].holdings.M2.map((h) => h.symbol)).toEqual(["AAPL", "MSFT", "NVDA"]);
    expect(res.file.points[0].holdings.M4).toHaveLength(7);
  });

  it("drops a point with no source citation and reports it", () => {
    const res = parsed([point("2027-01", { source: "" })]);
    expect(res.file.points).toHaveLength(0);
    expect(res.issues.join(" ")).toContain("missing source citation");
  });

  it("drops a point with missing or invalid asOf", () => {
    const res = parsed([point("2027-01", { asOf: "not-a-date" })]);
    expect(res.file.points).toHaveLength(0);
    expect(res.issues.join(" ")).toContain("missing or invalid asOf");
  });

  it("drops a point when any NAV series is missing, non-finite or <= 0", () => {
    for (const bad of [{ M2: 10100, M4: 10050 }, { M2: 10100, M4: 10050, SPY: 0 }, { M2: null, M4: 1, SPY: 1 }]) {
      const res = parsed([point("2027-01", { nav: bad })]);
      expect(res.file.points).toHaveLength(0);
      expect(res.issues.length).toBeGreaterThan(0);
    }
  });

  it("drops a point when M2 holdings are not exactly 3 sourced basket names", () => {
    const short = point("2027-01", {
      holdings: {
        M2: [{ symbol: "AAPL", return6mPct: 1 }, { symbol: "MSFT", return6mPct: 2 }],
        M4: PAPER_TRACK_BASKET.map((s) => ({ symbol: s, return6mPct: 1 })),
      },
    });
    const r1 = parsed([short]);
    expect(r1.file.points).toHaveLength(0);
    expect(r1.issues.join(" ")).toContain("holdings.M2 must list 3 names");

    const nonBasket = point("2027-01", {
      holdings: {
        M2: [
          { symbol: "AAPL", return6mPct: 1 },
          { symbol: "MSFT", return6mPct: 2 },
          { symbol: "TSLA", return6mPct: 3 },
        ],
        M4: PAPER_TRACK_BASKET.map((s) => ({ symbol: s, return6mPct: 1 })),
      },
    });
    const r2 = parsed([nonBasket]);
    expect(r2.file.points).toHaveLength(0);
    expect(r2.issues.join(" ")).toContain("non-basket symbol TSLA");
  });

  it("drops a point when M4 holdings omit a basket name or a return is unsourced", () => {
    const missing = point("2027-01", {
      holdings: {
        M2: point().holdings && (point().holdings as any).M2,
        M4: PAPER_TRACK_BASKET.slice(0, 6).map((s) => ({ symbol: s, return6mPct: 1 })),
      },
    });
    const r1 = parsed([missing]);
    expect(r1.file.points).toHaveLength(0);

    const badReturn = point("2027-01", {
      holdings: {
        M2: [
          { symbol: "AAPL", return6mPct: 1 },
          { symbol: "MSFT", return6mPct: 2 },
          { symbol: "NVDA", return6mPct: null },
        ],
        M4: PAPER_TRACK_BASKET.map((s) => ({ symbol: s, return6mPct: 1 })),
      },
    });
    const r2 = parsed([badReturn]);
    expect(r2.file.points).toHaveLength(0);
    expect(r2.issues.join(" ")).toContain("return6mPct");
  });

  it("drops a point with missing or invalid switches", () => {
    const res = parsed([point("2027-01", { switches: { M2: -1, M4: 0 } })]);
    expect(res.file.points).toHaveLength(0);
    expect(res.issues.join(" ")).toContain("switches.M2/M4");
  });

  it("rejects a month before the Jan 2027 start", () => {
    const res = parsed([point("2026-12")]);
    expect(res.file.points).toHaveLength(0);
    expect(res.issues.join(" ")).toContain("predates the 2027-01 start");
  });

  it("drops a duplicate month and keeps the first", () => {
    const res = parsed([
      point("2027-01"),
      point("2027-01", { nav: { M2: 99999, M4: 99999, SPY: 99999 } }),
    ]);
    expect(res.file.points).toHaveLength(1);
    expect(res.file.points[0].nav.M2).toBe(10100);
    expect(res.issues.join(" ")).toContain("duplicate month");
  });

  it("sorts points ascending by month", () => {
    const res = parsed([point("2027-03"), point("2027-01"), point("2027-02")]);
    expect(res.file.points.map((p) => p.month)).toEqual(["2027-01", "2027-02", "2027-03"]);
    expect(res.issues).toEqual([]);
  });

  it("renders nothing when schemaVersion is wrong", () => {
    const res = parsePaperTrackFile({ ...fileWith([point("2027-01")]), schemaVersion: 2 });
    expect(res.file.points).toHaveLength(0);
    expect(res.issues.join(" ")).toContain("schemaVersion must be 1");
  });

  it("falls back to default staleAfterDays when invalid", () => {
    const res = parsePaperTrackFile({ ...fileWith([]), staleAfterDays: "soon" });
    expect(res.file.staleAfterDays).toBe(45);
    expect(res.issues.join(" ")).toContain("staleAfterDays");
  });
});

describe("deriveFreshness — empty before baseline, stale after 45 days", () => {
  const ok = () => parsed([point("2027-01")]).file.points;

  it("empty before the baseline deadline", () => {
    const f = deriveFreshness([], { updated: "2026-12-28T03:00:00Z", now: new Date("2026-12-28T03:00:00Z") });
    expect(f.status).toBe("empty");
    expect(f.staleSince).toBeNull();
    expect(f.asOf).toBeNull();
  });

  it("stale when still no point after baseline + staleAfterDays", () => {
    // baseline 2026-12-31 + 45 days = 2027-02-14
    const f = deriveFreshness([], { now: new Date("2027-02-15T00:00:00Z") });
    expect(f.status).toBe("stale");
    expect(f.staleSince).toBe("2027-02-14");
    expect(f.reasons.join(" ")).toContain("no monthly point received");
  });

  it("fresh on the 45th day after the latest point and stale on day 46", () => {
    const pts = ok(); // asOf 2027-01-29 + 45 = 2027-03-15
    const onDay45 = deriveFreshness(pts, { now: new Date("2027-03-15T12:00:00Z") });
    expect(onDay45.status).toBe("fresh");
    expect(onDay45.asOf).toBe("2027-01-29");

    const day46 = deriveFreshness(pts, { now: new Date("2027-03-16T00:00:00Z") });
    expect(day46.status).toBe("stale");
    expect(day46.staleSince).toBe("2027-03-15");
    expect(day46.reasons.join(" ")).toContain("older than 45 days");
  });
});

describe("derived series and statistics", () => {
  // 3 monthly points with a known dip so drawdown and win months are checkable.
  const pts: PaperTrackPoint[] = parsed([
    point("2027-01", {
      asOf: "2027-01-29",
      nav: { M2: 10200, M4: 10100, SPY: 10050 },
      switches: { M2: 0, M4: 0 },
    }),
    point("2027-02", {
      asOf: "2027-02-26",
      nav: { M2: 9690, M4: 9999, SPY: 9949.5 }, // M2 -5%, M4 -1%, SPY -1%
      switches: { M2: 2, M4: 0 },
    }),
    point("2027-03", {
      asOf: "2027-03-31",
      nav: { M2: 10659, M4: 10200, SPY: 10100 },
      switches: { M2: 1, M4: 0 },
    }),
  ]).file.points;

  it("buildIndexSeries starts at baseline 100 and indexes each point", () => {
    const series = buildIndexSeries(pts);
    expect(series).toHaveLength(4);
    expect(series[0]).toEqual({ month: "2026-12", asOf: "2026-12-31", M2: 100, M4: 100, SPY: 100 });
    expect(series[1].M2).toBeCloseTo(102, 6);
    expect(series[2].M4).toBeCloseTo(99.99, 6);
    expect(series[3].SPY).toBeCloseTo(101, 6);
  });

  it("buildMonthlyRows computes monthly vs prior month-end and cumulative vs baseline", () => {
    const rows = buildMonthlyRows(pts);
    expect(rows).toHaveLength(3);
    expect(rows[0].monthlyPct.M2).toBeCloseTo(2, 6);
    expect(rows[1].monthlyPct.M2).toBeCloseTo(-5, 6);
    expect(rows[2].monthlyPct.M2).toBeCloseTo(10, 6);
    expect(rows[2].cumulativePct.M2).toBeCloseTo(6.59, 6);
    expect(rows[1].monthlyPct.SPY).toBeCloseTo(-1, 6);
    expect(rows[2].asOf).toBe("2027-03-31");
    expect(rows[0].source).toContain("Muse paper track");
  });

  it("deriveStats: cumulative, max drawdown (from baseline peak), win months n/N, switches", () => {
    const st = deriveStats(pts);
    expect(st.months).toBe(3);
    expect(st.latestMonth).toBe("2027-03");
    expect(st.latestAsOf).toBe("2027-03-31");

    // M2: +2%, -5%, +10% → 2 win months of 3; peak 10200 → trough 9690 = -5.0%
    expect(st.byStrategy.M2.cumulativeReturnPct).toBeCloseTo(6.59, 6);
    expect(st.byStrategy.M2.maxDrawdownPct).toBeCloseTo(-5, 6);
    expect(st.byStrategy.M2.winMonths).toBe(2);
    expect(st.byStrategy.M2.totalMonths).toBe(3);

    // M4: +1%, -1%, +2.01% → 2 win months; peak 10100 → 9999 = -1.0%
    expect(st.byStrategy.M4.cumulativeReturnPct).toBeCloseTo(2, 6);
    expect(st.byStrategy.M4.maxDrawdownPct).toBeCloseTo(-1, 6);
    expect(st.byStrategy.M4.winMonths).toBe(2);

    // SPY: +0.5%, -1%, +1.512% → 2 win months
    expect(st.byStrategy.SPY.winMonths).toBe(2);
    expect(st.byStrategy.SPY.totalMonths).toBe(3);

    expect(st.switches).toEqual({ M2: 3, M4: 0 });
    expect(st.latestHoldings.M2).toHaveLength(3);
    expect(st.latestHoldings.M4).toHaveLength(7);
  });

  it("deriveStats on empty points yields nulls and zeros (no invented numbers)", () => {
    const st = deriveStats([]);
    expect(st.months).toBe(0);
    expect(st.latestMonth).toBeNull();
    expect(st.byStrategy.M2.cumulativeReturnPct).toBeNull();
    expect(st.byStrategy.M2.maxDrawdownPct).toBeNull();
    expect(st.byStrategy.M2.winMonths).toBe(0);
    expect(st.switches).toEqual({ M2: 0, M4: 0 });
    expect(st.latestHoldings).toEqual({ M2: [], M4: [] });
  });
});

describe("chart label thinning and formatting", () => {
  it("labelIndices keeps first and last and caps at 5 labels", () => {
    expect(labelIndices(0)).toEqual([]);
    expect(labelIndices(1)).toEqual([0]);
    expect(labelIndices(2)).toEqual([0, 1]);
    expect(labelIndices(7)).toEqual([0, 2, 3, 5, 6]);
    expect(labelIndices(25)).toEqual([0, 6, 12, 18, 24]);
    expect(labelIndices(25).length).toBeLessThanOrEqual(5);
  });

  it("formatPct, formatUsd, shortMonth", () => {
    expect(formatPct(1.234)).toBe("+1.23%");
    expect(formatPct(-5)).toBe("-5.00%");
    expect(formatPct(0)).toBe("0.00%");
    expect(formatPct(null)).toBe("—");
    expect(formatUsd(PAPER_TRACK_RULES.baselineAmount)).toBe("US$10,000");
    expect(shortMonth("2027-01")).toBe("Jan 27");
    expect(shortMonth("2026-12")).toBe("Dec 26");
    expect(shortMonth("bogus")).toBe("bogus");
  });
});

// ── issue #99: historical backtest segment ────────────────────────────────────

function histPoint(month: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    month,
    asOf: `${month}-28`,
    source: "Muse backtest — Yahoo adjusted monthly closes",
    nav: { M2: 10000, M4: 10000, SPY: 10000 },
    ...over,
  };
}

function fileWithHistory(historicalPoints: unknown[], points: unknown[] = []): Record<string, unknown> {
  return {
    schemaVersion: 1,
    updated: "2026-12-28T03:00:00Z",
    staleAfterDays: 45,
    points,
    historicalPoints,
  };
}

describe("parsePaperTrackFile — historicalPoints (issue #99)", () => {
  it("accepts cited historical months with nav only (holdings/switches optional)", () => {
    const res = parsePaperTrackFile(
      fileWithHistory([
        histPoint("2026-11", { nav: { M2: 12000, M4: 10500, SPY: 10200 } }),
        histPoint("2026-10", { nav: { M2: 10000, M4: 10000, SPY: 10000 } }),
      ]),
    );
    expect(res.issues).toEqual([]);
    expect(res.file.historicalPoints.map((p) => p.month)).toEqual(["2026-10", "2026-11"]);
    expect(res.file.historicalPoints[1].nav.M2).toBe(12000);
    expect(res.file.historicalPoints[1].holdings).toBeUndefined();
    expect(res.file.historicalPoints[1].switches).toBeUndefined();
  });

  it("validates holdings and switches when supplied on a historical month", () => {
    const withExtras = histPoint("2026-11", {
      holdings: {
        M2: [
          { symbol: "AAPL", return6mPct: 12.3 },
          { symbol: "MSFT", return6mPct: 9.1 },
          { symbol: "NVDA", return6mPct: 25.4 },
        ],
        M4: PAPER_TRACK_BASKET.map((symbol, i) => ({ symbol, return6mPct: 5 + i })),
      },
      switches: { M2: 2, M4: 0 },
    });
    const ok = parsePaperTrackFile(fileWithHistory([withExtras]));
    expect(ok.issues).toEqual([]);
    expect(ok.file.historicalPoints[0].holdings?.M2).toHaveLength(3);
    expect(ok.file.historicalPoints[0].switches).toEqual({ M2: 2, M4: 0 });

    const badHoldings = parsePaperTrackFile(
      fileWithHistory([
        histPoint("2026-11", {
          holdings: {
            M2: [{ symbol: "AAPL", return6mPct: 1 }],
            M4: PAPER_TRACK_BASKET.map((symbol) => ({ symbol, return6mPct: 1 })),
          },
        }),
      ]),
    );
    expect(badHoldings.file.historicalPoints).toHaveLength(0);
    expect(badHoldings.issues.join(" ")).toContain("holdings.M2 must list 3 names");

    const badSwitches = parsePaperTrackFile(
      fileWithHistory([histPoint("2026-11", { switches: { M2: -1, M4: 0 } })]),
    );
    expect(badSwitches.file.historicalPoints).toHaveLength(0);
    expect(badSwitches.issues.join(" ")).toContain("switches.M2/M4");
  });

  it("drops an unsourced historical point (missing source, asOf or nav)", () => {
    const noSource = parsePaperTrackFile(fileWithHistory([histPoint("2026-11", { source: "" })]));
    expect(noSource.file.historicalPoints).toHaveLength(0);
    expect(noSource.issues.join(" ")).toContain("missing source citation");

    const noAsOf = parsePaperTrackFile(fileWithHistory([histPoint("2026-11", { asOf: "nope" })]));
    expect(noAsOf.file.historicalPoints).toHaveLength(0);
    expect(noAsOf.issues.join(" ")).toContain("missing or invalid asOf");

    const noNav = parsePaperTrackFile(
      fileWithHistory([histPoint("2026-11", { nav: { M2: 10000, M4: 10000 } })]),
    );
    expect(noNav.file.historicalPoints).toHaveLength(0);
    expect(noNav.issues.join(" ")).toContain("nav.SPY missing or invalid");
  });

  it("rejects historical months outside Jan 2025 → Dec 2026 and drops duplicates", () => {
    const before = parsePaperTrackFile(fileWithHistory([histPoint("2024-12")]));
    expect(before.file.historicalPoints).toHaveLength(0);
    expect(before.issues.join(" ")).toContain("predates the 2025-01 historical start");

    const after = parsePaperTrackFile(fileWithHistory([histPoint("2027-01")]));
    expect(after.file.historicalPoints).toHaveLength(0);
    expect(after.issues.join(" ")).toContain("live months belong in points");

    const dup = parsePaperTrackFile(
      fileWithHistory([
        histPoint("2026-11", { nav: { M2: 12000, M4: 10500, SPY: 10200 } }),
        histPoint("2026-11", { nav: { M2: 99999, M4: 99999, SPY: 99999 } }),
      ]),
    );
    expect(dup.file.historicalPoints).toHaveLength(1);
    expect(dup.file.historicalPoints[0].nav.M2).toBe(12000);
    expect(dup.issues.join(" ")).toContain("duplicate month");
  });

  it("absent historicalPoints is valid (backwards compatible); non-array is reported", () => {
    const absent = parsePaperTrackFile({ schemaVersion: 1, updated: null, points: [] });
    expect(absent.issues).toEqual([]);
    expect(absent.file.historicalPoints).toEqual([]);

    const notArray = parsePaperTrackFile({ ...fileWithHistory([]), historicalPoints: "soon" });
    expect(notArray.file.historicalPoints).toEqual([]);
    expect(notArray.issues.join(" ")).toContain("historicalPoints must be an array");
  });
});

describe("buildTrackSeries — continuous chained NAV across the Jan 2027 boundary (issue #99)", () => {
  const hist = [
    histPoint("2026-10", { nav: { M2: 10000, M4: 10000, SPY: 10000 } }),
    histPoint("2026-11", { nav: { M2: 12000, M4: 10500, SPY: 10200 } }),
    histPoint("2026-12", { nav: { M2: 9000, M4: 10000, SPY: 10100 } }),
  ];
  const live = [
    point("2027-01", { nav: { M2: 10200, M4: 10100, SPY: 10050 } }),
    point("2027-02", { nav: { M2: 9690, M4: 9999, SPY: 9949.5 } }),
  ];
  const parsedHist = parsePaperTrackFile(fileWithHistory(hist, live)).file.historicalPoints;
  const parsedLive = parsePaperTrackFile(fileWithHistory(hist, live)).file.points;

  it("starts at Dec 2024 = 100 and chains live onto the Dec 2026 handoff (no reset)", () => {
    const s = buildTrackSeries(parsedHist, parsedLive);
    expect(s.indexedFrom).toBe("2024-12-31");
    expect(s.points.map((p) => p.month)).toEqual([
      "2024-12",
      "2026-10",
      "2026-11",
      "2026-12",
      "2027-01",
      "2027-02",
    ]);
    expect(s.points[0]).toMatchObject({ month: "2024-12", segment: "historical", baseline: true, M2: 100, M4: 100, SPY: 100 });
    expect(s.points[1].M2).toBeCloseTo(100, 6);
    expect(s.points[2].M2).toBeCloseTo(120, 6);
    expect(s.points[3].M2).toBeCloseTo(90, 6); // handoff
    expect(s.handoffIndex).toBe(3);
    // live Jan 2027: 90 × 10200/10000 = 91.8 — continuous from 90, not a reset to 102
    expect(s.points[4].M2).toBeCloseTo(91.8, 6);
    expect(s.points[4].M4).toBeCloseTo(101, 6);
    expect(s.points[4].SPY).toBeCloseTo(101.505, 6);
    expect(s.points[5].M2).toBeCloseTo(87.21, 6);
    expect(s.points[5].segment).toBe("live");
  });

  it("carries the last historical level forward to a Dec 2026 anchor when Dec 2026 is absent", () => {
    const h = parsePaperTrackFile(
      fileWithHistory([
        histPoint("2026-10", { nav: { M2: 10000, M4: 10000, SPY: 10000 } }),
        histPoint("2026-11", { nav: { M2: 12000, M4: 10500, SPY: 10200 } }),
      ]),
    ).file.historicalPoints;
    const l = parsePaperTrackFile(
      fileWithHistory([], [point("2027-01", { nav: { M2: 10200, M4: 10100, SPY: 10050 } })]),
    ).file.points;
    const s = buildTrackSeries(h, l);
    expect(s.points.map((p) => p.month)).toEqual(["2024-12", "2026-10", "2026-11", "2026-12", "2027-01"]);
    const anchor = s.points[3];
    expect(anchor.anchor).toBe(true);
    expect(anchor.asOf).toBeNull();
    expect(anchor.M2).toBeCloseTo(120, 6); // carried forward, no return invented
    expect(s.handoffIndex).toBe(3);
    expect(s.points[4].M2).toBeCloseTo(122.4, 6); // 120 × 1.02
  });

  it("historical only: no live points, handoff is the last historical month", () => {
    const s = buildTrackSeries(parsedHist, []);
    expect(s.hasLive).toBe(false);
    expect(s.points).toHaveLength(4);
    expect(s.handoffIndex).toBe(3);
    expect(s.points.every((p) => p.segment === "historical")).toBe(true);
  });

  it("live only: identical to the issue #97 index series (Dec 2026 = 100)", () => {
    const s = buildTrackSeries([], parsedLive);
    expect(s.indexedFrom).toBe("2026-12-31");
    expect(s.points.map((p) => p.month)).toEqual(["2026-12", "2027-01", "2027-02"]);
    expect(s.points[0]).toMatchObject({ M2: 100, M4: 100, SPY: 100, baseline: true });
    expect(s.points[1].M2).toBeCloseTo(102, 6);
    expect(s.handoffIndex).toBe(0);
    const legacy = buildIndexSeries(parsedLive);
    expect(s.points.map((p) => p.M2)).toEqual(legacy.map((p) => p.M2));
  });
});

describe("buildTrackMonthlyRows & deriveStats — two scopes with month denominators (issue #99)", () => {
  const hist = [
    histPoint("2026-10", { nav: { M2: 10000, M4: 10000, SPY: 10000 } }),
    histPoint("2026-11", { nav: { M2: 12000, M4: 10500, SPY: 10200 } }),
    histPoint("2026-12", { nav: { M2: 9000, M4: 10000, SPY: 10100 } }),
  ];
  const live = [
    point("2027-01", { nav: { M2: 10200, M4: 10100, SPY: 10050 }, switches: { M2: 1, M4: 0 } }),
    point("2027-02", { nav: { M2: 9690, M4: 9999, SPY: 9949.5 }, switches: { M2: 2, M4: 0 } }),
  ];
  const parsedFile = parsePaperTrackFile(fileWithHistory(hist, live)).file;

  it("rows cover historical + live months with chained cumulative (no reset at Jan 2027)", () => {
    const rows = buildTrackMonthlyRows(parsedFile.historicalPoints, parsedFile.points);
    expect(rows.map((r) => r.month)).toEqual(["2026-10", "2026-11", "2026-12", "2027-01", "2027-02"]);
    expect(rows.map((r) => r.segment)).toEqual(["historical", "historical", "historical", "live", "live"]);
    // first historical month: +0% vs Dec 2024 baseline
    expect(rows[0].monthlyPct.M2).toBeCloseTo(0, 6);
    expect(rows[0].cumulativePct.M2).toBeCloseTo(0, 6);
    // historical: +20%, -25%
    expect(rows[1].monthlyPct.M2).toBeCloseTo(20, 6);
    expect(rows[2].monthlyPct.M2).toBeCloseTo(-25, 6);
    expect(rows[2].cumulativePct.M2).toBeCloseTo(-10, 6);
    // live Jan 2027: monthly is the live return (+2%), cumulative is chained from Dec 2024 (-8.2%)
    expect(rows[3].monthlyPct.M2).toBeCloseTo(2, 6);
    expect(rows[3].cumulativePct.M2).toBeCloseTo(-8.2, 6);
    expect(rows[4].cumulativePct.M2).toBeCloseTo(-12.79, 6);
    // switches carried through on live rows, null on historical rows without them
    expect(rows[0].switches).toBeNull();
    expect(rows[3].switches).toEqual({ M2: 1, M4: 0 });
  });

  it("deriveStats shows since-Dec-2024 and since-live-start scopes with their own denominators", () => {
    const st = deriveStats(parsedFile.points, parsedFile.historicalPoints);
    expect(st.historicalMonths).toBe(3);
    expect(st.liveMonths).toBe(2);

    // since Dec 2024: 5 months (3 simulated + 2 live), chained from 100
    expect(st.sinceDec2024.months).toBe(5);
    const m2 = st.sinceDec2024.byStrategy.M2;
    expect(m2.totalMonths).toBe(5);
    expect(m2.winMonths).toBe(2); // +20% (Nov 26), +2% (Jan 27)
    expect(m2.cumulativeReturnPct).toBeCloseTo(-12.79, 6);
    expect(m2.maxDrawdownPct).toBeCloseTo((87.21 / 120 - 1) * 100, 6); // peak 120 → 87.21
    expect(st.sinceDec2024.byStrategy.M4.cumulativeReturnPct).toBeCloseTo(-0.01, 6);
    expect(st.sinceDec2024.byStrategy.M4.maxDrawdownPct).toBeCloseTo((99.99 / 105 - 1) * 100, 6);
    expect(st.sinceDec2024.byStrategy.SPY.winMonths).toBe(2);
    expect(st.sinceDec2024.switches).toBeNull(); // historical months supplied no switches

    // since live start: 2 months, live baseline Dec 2026 = 10,000 — historical dip excluded
    expect(st.sinceLiveStart.months).toBe(2);
    const lm2 = st.sinceLiveStart.byStrategy.M2;
    expect(lm2.totalMonths).toBe(2);
    expect(lm2.winMonths).toBe(1); // +2%, -5%
    expect(lm2.cumulativeReturnPct).toBeCloseTo(-3.1, 6);
    expect(lm2.maxDrawdownPct).toBeCloseTo(-5, 6); // peak 10,200 (Jan) → 9,690 (Feb)
    expect(st.sinceLiveStart.byStrategy.M4.maxDrawdownPct).toBeCloseTo(-1, 6);
    expect(st.sinceLiveStart.switches).toEqual({ M2: 3, M4: 0 });

    // #97 live-only fields unchanged
    expect(st.months).toBe(2);
    expect(st.byStrategy.M2.cumulativeReturnPct).toBeCloseTo(-3.1, 6);
    expect(st.switches).toEqual({ M2: 3, M4: 0 });
  });

  it("switches aggregate in since-Dec-2024 when every month supplies them", () => {
    const h = hist.map((p) => ({
      ...(p as Record<string, unknown>),
      switches: { M2: 1, M4: 0 },
    }));
    const file = parsePaperTrackFile(fileWithHistory(h, live)).file;
    const st = deriveStats(file.points, file.historicalPoints);
    expect(st.sinceDec2024.switches).toEqual({ M2: 3 + 3, M4: 0 });
    expect(st.sinceDec2024.byStrategy.M2.totalMonths).toBe(5);
  });

  it("historical only: since-Dec-2024 has the historical denominator, live scope is empty", () => {
    const file = parsePaperTrackFile(fileWithHistory(hist)).file;
    const st = deriveStats(file.points, file.historicalPoints);
    expect(st.sinceDec2024.months).toBe(3);
    expect(st.sinceDec2024.byStrategy.M2.winMonths).toBe(1); // +20% only (Oct is 0%, Dec -25%)
    expect(st.sinceDec2024.byStrategy.M2.cumulativeReturnPct).toBeCloseTo(-10, 6);
    expect(st.sinceDec2024.byStrategy.M2.maxDrawdownPct).toBeCloseTo(-25, 6);
    expect(st.sinceLiveStart.months).toBe(0);
    expect(st.sinceLiveStart.byStrategy.M2.cumulativeReturnPct).toBeNull();
    expect(st.sinceLiveStart.switches).toEqual({ M2: 0, M4: 0 });
  });
});
