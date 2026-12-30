import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import {
  DEFAULT_TRACK_STALE_AFTER_DAYS,
  buildTrackMonthlyRows,
  buildTrackSeries,
  deriveTrackFreshness,
  deriveTrackStats,
  formatMoney,
  formatPct,
  longMonth,
  parseTrackDefinition,
  shortMonth,
  type TrackDefinition,
} from "@/lib/strategyTrack";
import { MOMENTUM_TRACK_ID, parseStrategyLabFile } from "@/lib/strategyLab";

// ── fixtures (synthetic — never committed JSON) ──────────────────────────────

function trackDef(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "demo-strat",
    name: "Demo strategy",
    summary: "Buy when X, sell when Y.",
    series: [
      { key: "A", label: "A · strategy", role: "strategy" },
      { key: "B", label: "B · reference", role: "reference" },
    ],
    rules: {
      lines: ["A: rule one", "B: reference only"],
      baselineDate: "2026-12-31",
      baselineAmount: 10000,
      currency: "USD",
      indexLevel: 100,
      liveStartMonth: "2027-01",
    },
    historical: {
      baselineDate: "2024-12-31",
      baselineMonth: "2024-12",
      startMonth: "2025-01",
      endMonth: "2026-12",
      baselineAmount: 10000,
      indexLevel: 100,
    },
    points: [],
    historicalPoints: [],
    ...over,
  };
}

function livePoint(month: string, nav: Record<string, number>, over: Record<string, unknown> = {}) {
  return {
    month,
    asOf: `${month}-28`,
    source: `Muse — ${month} month-end closes`,
    nav,
    holdings: { A: [{ symbol: "xom", weightPct: 60, return6mPct: 12.3 }] },
    switches: { A: 1 },
    ...over,
  };
}

function histPoint(month: string, nav: Record<string, number>, over: Record<string, unknown> = {}) {
  return {
    month,
    asOf: `${month}-28`,
    source: `Muse backtest — ${month} month-end closes`,
    nav,
    ...over,
  };
}

function parse(raw: Record<string, unknown>): TrackDefinition {
  const { track, issues } = parseTrackDefinition(raw);
  expect(issues).toEqual([]);
  expect(track).not.toBeNull();
  return track!;
}

// ── parseTrackDefinition ─────────────────────────────────────────────────────

describe("parseTrackDefinition — definition validation", () => {
  it("accepts a valid minimal definition (no points)", () => {
    const { track, issues } = parseTrackDefinition(trackDef());
    expect(issues).toEqual([]);
    expect(track).not.toBeNull();
    expect(track!.id).toBe("demo-strat");
    expect(track!.name).toBe("Demo strategy");
    expect(track!.series.map((s) => s.key)).toEqual(["A", "B"]);
    expect(track!.rules.baselineAmount).toBe(10000);
    expect(track!.historical?.endMonth).toBe("2026-12");
    expect(track!.points).toEqual([]);
    expect(track!.historicalPoints).toEqual([]);
    expect(track!.staleAfterDays).toBe(DEFAULT_TRACK_STALE_AFTER_DAYS);
    expect(track!.updated).toBeNull();
    expect(track!.note).toBeNull();
  });

  it("hides the whole track on definition-level errors", () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ id: "Bad ID" }, "invalid id"],
      [{ name: "" }, "name must be a non-empty string"],
      [{ series: [] }, "series must be a non-empty array"],
      [{ series: [{ key: "A", label: "A", role: "strategy" }, { key: "A", label: "dup", role: "reference" }] }, "duplicated"],
      [{ series: [{ key: "R", label: "R", role: "reference" }] }, 'at least one "strategy"'],
      [{ rules: undefined }, "rules missing"],
      [{ rules: { lines: [], baselineDate: "2026-12-31", baselineAmount: 0, currency: "USD", indexLevel: 100, liveStartMonth: "2027-01" } }, "baselineAmount must be a positive number"],
      [{ rules: { lines: [], baselineDate: "2027-01-31", baselineAmount: 10000, currency: "USD", indexLevel: 100, liveStartMonth: "2027-01" } }, "must precede rules.liveStartMonth"],
      [{ historical: { baselineDate: "2024-12-31", baselineMonth: "2024-11", startMonth: "2025-01", endMonth: "2026-12", baselineAmount: 10000, indexLevel: 100 } }, "baselineDate month must equal"],
      [{ historical: { baselineDate: "2024-12-31", baselineMonth: "2024-12", startMonth: "2025-01", endMonth: "2027-01", baselineAmount: 10000, indexLevel: 100 } }, "endMonth must precede"],
      [{ historical: { baselineDate: "2024-12-31", baselineMonth: "2024-12", startMonth: "2026-01", endMonth: "2025-01", baselineAmount: 10000, indexLevel: 100 } }, "startMonth must not be after"],
    ];
    for (const [over, needle] of cases) {
      const { track, issues } = parseTrackDefinition(trackDef(over));
      expect(track).toBeNull();
      expect(issues.join(" | ")).toContain(needle);
      expect(issues.join(" | ")).toContain("track hidden");
    }
  });

  it("rejects a non-object definition", () => {
    const { track, issues } = parseTrackDefinition("nope");
    expect(track).toBeNull();
    expect(issues[0]).toContain("not an object");
  });

  it("accepts a track with no historical segment", () => {
    const { track, issues } = parseTrackDefinition(trackDef({ historical: null }));
    expect(issues).toEqual([]);
    expect(track!.historical).toBeNull();
  });
});

describe("parseTrackDefinition — point validation (sourcing invariant)", () => {
  it("drops a point without source or asOf and hides its numbers", () => {
    const raw = trackDef({
      points: [
        livePoint("2027-01", { A: 10100, B: 10050 }),
        livePoint("2027-02", { A: 77777, B: 77777 }, { source: "" }),
        livePoint("2027-03", { A: 88888, B: 88888 }, { asOf: "not-a-date" }),
      ],
    });
    const { track, issues } = parseTrackDefinition(raw);
    expect(track!.points).toHaveLength(1);
    expect(track!.points[0].month).toBe("2027-01");
    expect(issues.join(" | ")).toContain("missing source citation");
    expect(issues.join(" | ")).toContain("missing or invalid asOf");
    expect(JSON.stringify(track)).not.toContain("77777");
    expect(JSON.stringify(track)).not.toContain("88888");
  });

  it("drops a point with a missing or non-positive NAV for any series", () => {
    const raw = trackDef({
      points: [
        livePoint("2027-01", { A: 10100, B: 10050 }),
        livePoint("2027-02", { A: 10200 } as Record<string, number>),
        livePoint("2027-03", { A: 0, B: 10050 }),
      ],
    });
    const { track, issues } = parseTrackDefinition(raw);
    expect(track!.points).toHaveLength(1);
    expect(issues.join(" | ")).toContain("nav.B missing or invalid");
    expect(issues.join(" | ")).toContain("nav.A missing or invalid");
  });

  it("drops a live point that predates the live start month and a historical point outside range", () => {
    const raw = trackDef({
      points: [livePoint("2026-12", { A: 10100, B: 10050 }), livePoint("2027-01", { A: 10100, B: 10050 })],
      historicalPoints: [histPoint("2024-12", { A: 10000, B: 10000 }), histPoint("2025-01", { A: 10100, B: 10050 })],
    });
    const { track, issues } = parseTrackDefinition(raw);
    expect(track!.points.map((p) => p.month)).toEqual(["2027-01"]);
    expect(track!.historicalPoints.map((p) => p.month)).toEqual(["2025-01"]);
    expect(issues.join(" | ")).toContain("predates the 2027-01 live start");
    expect(issues.join(" | ")).toContain("outside the 2025-01..2026-12 historical range");
  });

  it("drops duplicate months (first occurrence kept) and sorts ascending", () => {
    const raw = trackDef({
      points: [
        livePoint("2027-03", { A: 10300, B: 10050 }),
        livePoint("2027-01", { A: 10100, B: 10050 }),
        livePoint("2027-03", { A: 99999, B: 10050 }),
      ],
    });
    const { track, issues } = parseTrackDefinition(raw);
    expect(track!.points.map((p) => p.month)).toEqual(["2027-01", "2027-03"]);
    expect(track!.points[1].nav.A).toBe(10300);
    expect(issues.join(" | ")).toContain("duplicate month");
  });

  it("validates optional holdings when supplied", () => {
    const ok = trackDef({
      points: [livePoint("2027-01", { A: 10100, B: 10050 })],
      historicalPoints: [histPoint("2025-01", { A: 10100, B: 10050 }, { holdings: { A: [{ symbol: "nvda" }] } })],
    });
    const parsed = parseTrackDefinition(ok);
    expect(parsed.issues).toEqual([]);
    expect(parsed.track!.points[0].holdings?.A[0]).toEqual({ symbol: "XOM", weightPct: 60, return6mPct: 12.3 });
    expect(parsed.track!.historicalPoints[0].holdings?.A[0]).toEqual({ symbol: "NVDA" });

    const bad = [
      [livePoint("2027-01", { A: 1, B: 1 }, { holdings: { Z: [{ symbol: "X" }] } }), "is not a series key"],
      [livePoint("2027-01", { A: 1, B: 1 }, { holdings: { A: [] } }), "non-empty array"],
      [livePoint("2027-01", { A: 1, B: 1 }, { holdings: { A: [{ symbol: "X" }, { symbol: "x" }] } }), "repeats X"],
      [livePoint("2027-01", { A: 1, B: 1 }, { holdings: { A: [{ symbol: "X", weightPct: "60" }] } }), "weightPct must be a finite number"],
      [livePoint("2027-01", { A: 1, B: 1 }, { holdings: {} }), "at least one series key"],
    ] as Array<[Record<string, unknown>, string]>;
    for (const [pt, needle] of bad) {
      const res = parseTrackDefinition(trackDef({ points: [pt] }));
      expect(res.track!.points).toHaveLength(0);
      expect(res.issues.join(" | ")).toContain(needle);
    }
  });

  it("validates optional switches when supplied (strategy keys required, non-negative integers)", () => {
    const ok = trackDef({
      points: [livePoint("2027-01", { A: 10100, B: 10050 }, { switches: { A: 2, B: 0 } })],
    });
    const parsed = parseTrackDefinition(ok);
    expect(parsed.issues).toEqual([]);
    // reference-role keys are not stored as switches
    expect(parsed.track!.points[0].switches).toEqual({ A: 2 });

    const bad = [
      [livePoint("2027-01", { A: 1, B: 1 }, { switches: { B: 0 } }), "switches.A must be a non-negative integer"],
      [livePoint("2027-01", { A: 1, B: 1 }, { switches: { A: -1 } }), "switches.A must be a non-negative integer"],
      [livePoint("2027-01", { A: 1, B: 1 }, { switches: { A: 1.5 } }), "switches.A must be a non-negative integer"],
      [livePoint("2027-01", { A: 1, B: 1 }, { switches: { A: 1, Z: 0 } }), "switches.Z is not a series key"],
    ] as Array<[Record<string, unknown>, string]>;
    for (const [pt, needle] of bad) {
      const res = parseTrackDefinition(trackDef({ points: [pt] }));
      expect(res.track!.points).toHaveLength(0);
      expect(res.issues.join(" | ")).toContain(needle);
    }
  });

  it("reports non-array points / historicalPoints without hiding the track", () => {
    const a = parseTrackDefinition(trackDef({ points: undefined }));
    expect(a.track).not.toBeNull();
    expect(a.issues.join(" | ")).toContain("points must be an array");

    const b = parseTrackDefinition(
      trackDef({ historical: null, historicalPoints: [histPoint("2025-01", { A: 1, B: 1 })] }),
    );
    expect(b.track).not.toBeNull();
    expect(b.track!.historicalPoints).toEqual([]);
    expect(b.issues.join(" | ")).toContain("without a historical definition");
  });

  it("ignores an invalid updated date and falls back on an invalid staleAfterDays", () => {
    const { track, issues } = parseTrackDefinition(trackDef({ updated: "soon", staleAfterDays: -3 }));
    expect(track!.updated).toBeNull();
    expect(track!.staleAfterDays).toBe(DEFAULT_TRACK_STALE_AFTER_DAYS);
    expect(issues.join(" | ")).toContain("updated is not a valid ISO date");
    expect(issues.join(" | ")).toContain("staleAfterDays must be a positive number");
  });
});

// ── series building ──────────────────────────────────────────────────────────

describe("buildTrackSeries — generic chained series", () => {
  it("live only: baseline month at index level, each month = nav / baseline × level", () => {
    const track = parse(
      trackDef({
        points: [livePoint("2027-01", { A: 10100, B: 10050 }), livePoint("2027-02", { A: 10200, B: 10100 })],
      }),
    );
    const s = buildTrackSeries(track);
    expect(s.hasHistorical).toBe(false);
    expect(s.hasLive).toBe(true);
    expect(s.indexedFrom).toBe("2026-12-31");
    expect(s.points).toHaveLength(3);
    expect(s.points[0]).toMatchObject({ month: "2026-12", baseline: true, segment: "live" });
    expect(s.points[0].values).toEqual({ A: 100, B: 100 });
    expect(s.points[1].values.A).toBeCloseTo(101, 10);
    expect(s.points[2].values.B).toBeCloseTo(101, 10);
    expect(s.handoffIndex).toBe(0);
  });

  it("historical + live: continuous, chained onto the handoff — no reset", () => {
    const track = parse(
      trackDef({
        historicalPoints: [
          histPoint("2026-11", { A: 12000, B: 10500 }),
          histPoint("2026-12", { A: 9000, B: 10000 }),
        ],
        points: [livePoint("2027-01", { A: 10100, B: 10050 })],
      }),
    );
    const s = buildTrackSeries(track);
    expect(s.hasHistorical).toBe(true);
    expect(s.hasLive).toBe(true);
    expect(s.indexedFrom).toBe("2024-12-31");
    // Dec 24 baseline + Nov 26 + Dec 26 + Jan 27
    expect(s.points.map((p) => p.month)).toEqual(["2024-12", "2026-11", "2026-12", "2027-01"]);
    expect(s.points[0].values).toEqual({ A: 100, B: 100 });
    expect(s.points[1].values.A).toBeCloseTo(120, 10);
    expect(s.points[2].values.A).toBeCloseTo(90, 10);
    // live chained: 90 × 10100/10000 = 90.9 (no reset to 100)
    expect(s.points[3].values.A).toBeCloseTo(90.9, 10);
    expect(s.points[3].segment).toBe("live");
    expect(s.handoffIndex).toBe(2);
    expect(s.handoffLevel?.A).toBeCloseTo(90, 10);
  });

  it("carries a handoff anchor forward when the last historical month is before endMonth", () => {
    const track = parse(
      trackDef({
        historicalPoints: [histPoint("2026-10", { A: 10000, B: 10000 }), histPoint("2026-11", { A: 12000, B: 10500 })],
        points: [livePoint("2027-01", { A: 10100, B: 10050 })],
      }),
    );
    const s = buildTrackSeries(track);
    expect(s.points.map((p) => p.month)).toEqual(["2024-12", "2026-10", "2026-11", "2026-12", "2027-01"]);
    const anchor = s.points[3];
    expect(anchor.anchor).toBe(true);
    expect(anchor.asOf).toBeNull();
    expect(anchor.values).toEqual(s.points[2].values);
    expect(s.handoffIndex).toBe(3);
    expect(s.points[4].values.A).toBeCloseTo(120 * 1.01, 10);
  });

  it("historical only: no anchor, no live points", () => {
    const track = parse(trackDef({ historicalPoints: [histPoint("2026-12", { A: 9000, B: 10000 })] }));
    const s = buildTrackSeries(track);
    expect(s.hasHistorical).toBe(true);
    expect(s.hasLive).toBe(false);
    expect(s.points.map((p) => p.month)).toEqual(["2024-12", "2026-12"]);
    expect(s.points[1].values.A).toBeCloseTo(90, 10);
  });
});

// ── statistics ───────────────────────────────────────────────────────────────

describe("deriveTrackStats — denominators and derived figures", () => {
  const track = parse(
    trackDef({
      historicalPoints: [
        histPoint("2026-10", { A: 10000, B: 10000 }),
        histPoint("2026-11", { A: 12000, B: 10500 }),
        histPoint("2026-12", { A: 9000, B: 10000 }),
      ],
      points: [
        livePoint("2027-01", { A: 10100, B: 10050 }, { switches: { A: 0 } }),
        livePoint("2027-02", { A: 10200, B: 10100 }, { switches: { A: 2 } }),
      ],
    }),
  );

  it("sinceStart: denominator = simulated + live months, chained cumulative and drawdown", () => {
    const stats = deriveTrackStats(track);
    expect(stats.historicalMonths).toBe(3);
    expect(stats.liveMonths).toBe(2);
    expect(stats.months).toBe(2);
    expect(stats.sinceStart.months).toBe(5);
    const a = stats.sinceStart.bySeries.A;
    expect(a.totalMonths).toBe(5);
    // chained: Dec 26 = 90, Jan 27 = 90 × 1.01 = 90.9, Feb 27 = 90 × 1.02 = 91.8
    expect(a.cumulativeReturnPct).toBeCloseTo(-8.2, 6);
    // win months: Nov +20%, Jan +1%, Feb +1% → 3/5
    expect(a.winMonths).toBe(3);
    // max drawdown from 100 → 120 → 90 = -25%
    expect(a.maxDrawdownPct).toBeCloseTo(-25, 6);
    // switches: historical months supplied none → null (not a partial sum)
    expect(stats.sinceStart.switches).toBeNull();
  });

  it("sinceLiveStart: live-only denominator, live-baseline cumulative, live switches sum", () => {
    const stats = deriveTrackStats(track);
    expect(stats.sinceLiveStart.months).toBe(2);
    expect(stats.bySeries.A.totalMonths).toBe(2);
    expect(stats.bySeries.A.cumulativeReturnPct).toBeCloseTo(2, 6);
    expect(stats.bySeries.A.winMonths).toBe(2);
    expect(stats.bySeries.A.maxDrawdownPct).toBeCloseTo(0, 6);
    expect(stats.sinceLiveStart.switches).toEqual({ A: 2 });
    expect(stats.switches).toEqual({ A: 2 });
    expect(stats.latestMonth).toBe("2027-02");
    expect(stats.latestAsOf).toBe("2027-02-28");
    expect(stats.latestHoldings.A).toEqual([{ symbol: "XOM", weightPct: 60, return6mPct: 12.3 }]);
    expect(stats.latestHoldings.B).toBeUndefined();
  });

  it("with no live points every live figure is empty, not zero", () => {
    const histOnly = parse(trackDef({ historicalPoints: [histPoint("2026-12", { A: 9000, B: 10000 })] }));
    const stats = deriveTrackStats(histOnly);
    expect(stats.months).toBe(0);
    expect(stats.latestMonth).toBeNull();
    expect(stats.bySeries.A.cumulativeReturnPct).toBeNull();
    expect(stats.bySeries.A.winMonths).toBe(0);
    expect(stats.bySeries.A.totalMonths).toBe(0);
    expect(stats.switches).toBeNull();
    expect(stats.latestHoldings).toEqual({});
    expect(stats.sinceLiveStart.months).toBe(0);
    expect(stats.sinceStart.months).toBe(1);
    expect(stats.sinceStart.bySeries.A.cumulativeReturnPct).toBeCloseTo(-10, 6);
  });

  it("buildTrackMonthlyRows: cumulative chained, anchor never a row", () => {
    const withAnchor = parse(
      trackDef({
        historicalPoints: [histPoint("2026-11", { A: 12000, B: 10500 })],
        points: [livePoint("2027-01", { A: 10100, B: 10050 })],
      }),
    );
    const rows = buildTrackMonthlyRows(withAnchor);
    expect(rows.map((r) => r.month)).toEqual(["2026-11", "2027-01"]);
    expect(rows[0].segment).toBe("historical");
    expect(rows[0].switches).toBeNull();
    expect(rows[0].monthlyPct.A).toBeCloseTo(20, 6);
    expect(rows[1].segment).toBe("live");
    expect(rows[1].monthlyPct.A).toBeCloseTo(1, 6);
    // chained: 120 (Nov) → anchor 120 (Dec) → 120 × 1.01 = 121.2 → +21.2%
    expect(rows[1].cumulativePct.A).toBeCloseTo(21.2, 6);
  });
});

// ── freshness ────────────────────────────────────────────────────────────────

describe("deriveTrackFreshness — explicit empty / fresh / stale", () => {
  const emptyTrack = parse(trackDef());
  const liveTrack = parse(trackDef({ points: [livePoint("2027-01", { A: 10100, B: 10050 })] }));

  it("empty before baseline + staleAfterDays, stale after", () => {
    const before = deriveTrackFreshness(emptyTrack, emptyTrack.points, { now: new Date("2027-02-01T00:00:00Z") });
    expect(before.status).toBe("empty");
    expect(before.reasons).toEqual([]);
    const after = deriveTrackFreshness(emptyTrack, emptyTrack.points, { now: new Date("2027-02-20T00:00:00Z") });
    expect(after.status).toBe("stale");
    expect(after.staleSince).toBe("2027-02-14"); // 2026-12-31 + 45 days
    expect(after.reasons.join(" ")).toContain("no monthly point received");
  });

  it("fresh when the latest live point is within staleAfterDays, stale after", () => {
    const fresh = deriveTrackFreshness(liveTrack, liveTrack.points, { now: new Date("2027-02-28T00:00:00Z") });
    expect(fresh.status).toBe("fresh");
    expect(fresh.asOf).toBe("2027-01-28");
    const stale = deriveTrackFreshness(liveTrack, liveTrack.points, { now: new Date("2027-04-01T00:00:00Z") });
    expect(stale.status).toBe("stale");
    expect(stale.staleSince).toBe("2027-03-14");
    expect(stale.reasons.join(" ")).toContain("older than 45 days");
  });
});

describe("formatting helpers", () => {
  it("formats percent, money, months", () => {
    expect(formatPct(1.234)).toBe("+1.23%");
    expect(formatPct(-5)).toBe("-5.00%");
    expect(formatPct(null)).toBe("—");
    expect(formatMoney(10000, "USD")).toBe("US$10,000");
    expect(formatMoney(10000, "EUR")).toBe("EUR 10,000");
    expect(shortMonth("2027-01")).toBe("Jan 27");
    expect(longMonth("2027-01")).toBe("Jan 2027");
    expect(longMonth("bad")).toBe("bad");
  });
});

// ── committed strategy_lab.json guard (contents-agnostic) ────────────────────

describe("committed strategy_lab.json is schema-valid (contents-agnostic, issue #100)", () => {
  it("parses with zero issues and every supplied candidate/track survives", () => {
    const filePath = path.join(process.cwd(), "strategy_lab.json");
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
    const { file, issues } = parseStrategyLabFile(raw, { knownTrackIds: [MOMENTUM_TRACK_ID] });
    expect(issues).toEqual([]);
    expect(file.schemaVersion).toBe(1);
    // Contents-agnostic: whatever Muse has supplied must survive validation —
    // no silent drops, no invented entries. Never assert the file is empty.
    expect(file.candidates.length).toBe((raw.candidates ?? []).length);
    expect(file.tracks.length).toBe((raw.tracks ?? []).length);
  });
});
