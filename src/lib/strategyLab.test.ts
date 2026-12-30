import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import {
  MOMENTUM_TRACK_ID,
  momentumTrackDefinition,
  parseStrategyLabFile,
  resolveStrategyLab,
} from "@/lib/strategyLab";
import {
  buildTrackMonthlyRows,
  buildTrackSeries,
  deriveTrackStats,
} from "@/lib/strategyTrack";
import {
  buildTrackMonthlyRows as paperMonthlyRows,
  buildTrackSeries as paperSeries,
  deriveStats as paperDeriveStats,
  parsePaperTrackFile,
  type PaperTrackPoint,
} from "@/lib/paperTrack";

// ── fixtures (synthetic — never committed JSON) ──────────────────────────────

function candidate(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "momentum-top3",
    name: "Momentum top-3",
    proposedDate: "2026-12-20",
    mechanism: "Equal-weight the top 3 of a 7-name basket by trailing 6-month return.",
    evidence: "Backtest 2013–2022 selection window; locked-period check in PR #94.",
    status: "paper",
    verdict: "Approved by Steven 28 Dec 2026 — paper track only.",
    trackId: MOMENTUM_TRACK_ID,
    backtestRef: "docs/momentum-rotation-backtest.md",
    source: "Muse strategy scout — Dec 2026",
    asOf: "2026-12-28",
    ...over,
  };
}

function labTrack(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "breakout-demo",
    name: "Breakout demo",
    summary: "Buy 20-day highs, exit on 10-day lows.",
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
    historical: null,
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
    ...over,
  };
}

function lab(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    updated: "2026-12-30T01:00:00Z",
    staleAfterDays: 45,
    candidates: [],
    tracks: [],
    ...over,
  };
}

function momentumFixture(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    updated: "2027-01-30T03:00:00Z",
    staleAfterDays: 45,
    points: [
      {
        month: "2027-01",
        asOf: "2027-01-29",
        source: "Muse paper track — Jan 2027 closes",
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
        switches: { M2: 1, M4: 0 },
      },
    ],
    historicalPoints: [],
    ...over,
  };
}

// ── scout candidates ─────────────────────────────────────────────────────────

describe("parseStrategyLabFile — scout log", () => {
  it("accepts an empty lab file (seeded awaiting-content state)", () => {
    const { file, issues, trackIssues } = parseStrategyLabFile(lab());
    expect(issues).toEqual([]);
    expect(trackIssues).toEqual({});
    expect(file.candidates).toEqual([]);
    expect(file.tracks).toEqual([]);
    expect(file.updated).toBe("2026-12-30T01:00:00Z");
    expect(file.staleAfterDays).toBe(45);
  });

  it("parses a fully sourced candidate; verdict/links optional", () => {
    const { file, issues } = parseStrategyLabFile(
      lab({ candidates: [candidate(), candidate({ id: "no-links", verdict: undefined, trackId: undefined, backtestRef: undefined })] }),
      { knownTrackIds: [MOMENTUM_TRACK_ID] },
    );
    expect(issues).toEqual([]);
    expect(file.candidates).toHaveLength(2);
    const c = file.candidates.find((x) => x.id === "momentum-top3")!;
    expect(c.name).toBe("Momentum top-3");
    expect(c.status).toBe("paper");
    expect(c.proposedDate).toBe("2026-12-20");
    expect(c.trackId).toBe(MOMENTUM_TRACK_ID);
    expect(c.backtestRef).toBe("docs/momentum-rotation-backtest.md");
    expect(c.verdict).toBe("Approved by Steven 28 Dec 2026 — paper track only.");
    const bare = file.candidates.find((x) => x.id === "no-links")!;
    expect(bare.verdict).toBeNull();
    expect(bare.trackId).toBeNull();
    expect(bare.backtestRef).toBeNull();
  });

  it("drops an unsourced candidate and hides its content", () => {
    const bad = candidate({ id: "unsourced", source: "", name: "Secret strategy 99999" });
    const { file, issues } = parseStrategyLabFile(lab({ candidates: [candidate(), bad] }), {
      knownTrackIds: [MOMENTUM_TRACK_ID],
    });
    expect(file.candidates).toHaveLength(1);
    expect(issues.join(" | ")).toContain("missing source citation");
    expect(JSON.stringify(file)).not.toContain("99999");
  });

  it("drops candidates with missing asOf, unknown status, bad date, missing mechanism/evidence", () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ id: "a", asOf: "nope" }, "missing or invalid asOf"],
      [{ id: "b", status: "maybe" }, "status must be one of proposed / testing / paper / rejected / parked"],
      [{ id: "c", proposedDate: "20 Dec 2026" }, "proposedDate must be an ISO date"],
      [{ id: "d", mechanism: "" }, "mechanism summary missing"],
      [{ id: "e", evidence: "  " }, "evidence summary missing"],
      [{ id: "Bad Id" }, "invalid id"],
    ];
    for (const [over, needle] of cases) {
      const { file, issues } = parseStrategyLabFile(lab({ candidates: [candidate(over)] }), {
        knownTrackIds: [MOMENTUM_TRACK_ID],
      });
      expect(file.candidates).toHaveLength(0);
      expect(issues.join(" | ")).toContain(needle);
    }
  });

  it("drops a duplicate candidate id (first kept) and sorts newest proposal first", () => {
    const { file, issues } = parseStrategyLabFile(
      lab({
        candidates: [
          candidate({ id: "old", proposedDate: "2026-10-01" }),
          candidate({ id: "new", proposedDate: "2026-12-20" }),
          candidate({ id: "old", proposedDate: "2026-11-01", name: "duplicate" }),
        ],
      }),
      { knownTrackIds: [MOMENTUM_TRACK_ID] },
    );
    expect(file.candidates.map((c) => c.id)).toEqual(["new", "old"]);
    expect(file.candidates[1].name).toBe("Momentum top-3");
    expect(issues.join(" | ")).toContain("duplicate id");
  });

  it("hides an unknown track reference but keeps the candidate", () => {
    const { file, issues } = parseStrategyLabFile(
      lab({ candidates: [candidate({ id: "linked", trackId: "ghost-track" })] }),
      { knownTrackIds: [MOMENTUM_TRACK_ID] },
    );
    expect(file.candidates).toHaveLength(1);
    expect(file.candidates[0].trackId).toBeNull();
    expect(issues.join(" | ")).toContain('track reference "ghost-track" not found');
  });

  it("rejects wrong schemaVersion and non-array candidates/tracks", () => {
    const wrong = parseStrategyLabFile(lab({ schemaVersion: 2 }));
    expect(wrong.file.candidates).toEqual([]);
    expect(wrong.issues.join(" | ")).toContain("schemaVersion must be 1");

    const noArrays = parseStrategyLabFile(lab({ candidates: undefined, tracks: undefined }));
    expect(noArrays.issues.join(" | ")).toContain("candidates must be an array");
    expect(noArrays.issues.join(" | ")).toContain("tracks must be an array");
  });
});

// ── lab tracks ───────────────────────────────────────────────────────────────

describe("parseStrategyLabFile — lab tracks", () => {
  it("parses a lab track and reports its point-level issues per track", () => {
    const t = labTrack();
    (t.points as Record<string, unknown>[]).push({
      month: "2027-02",
      asOf: "2027-02-26",
      source: "",
      nav: { S: 55555, REF: 55555 },
    });
    const { file, issues, trackIssues } = parseStrategyLabFile(lab({ tracks: [t] }));
    expect(file.tracks).toHaveLength(1);
    expect(file.tracks[0].id).toBe("breakout-demo");
    expect(file.tracks[0].points).toHaveLength(1);
    expect(issues).toEqual([]); // point issues live on the track card
    expect(trackIssues["breakout-demo"].join(" | ")).toContain("missing source citation");
    expect(JSON.stringify(file)).not.toContain("55555");
  });

  it("surfaces a dropped track definition at lab level and hides duplicate track ids", () => {
    const bad = labTrack({ id: "bad-track", series: [] });
    const dup = labTrack({ id: "breakout-demo", name: "Duplicate" });
    const { file, issues } = parseStrategyLabFile(lab({ tracks: [labTrack(), dup, bad] }));
    expect(file.tracks.map((t) => t.id)).toEqual(["breakout-demo"]);
    expect(file.tracks[0].name).toBe("Breakout demo");
    expect(issues.join(" | ")).toContain("series must be a non-empty array");
    expect(issues.join(" | ")).toContain("duplicate track id");
  });
});

// ── momentum adapter ─────────────────────────────────────────────────────────

describe("momentumTrackDefinition — existing M2 vs M4 track as the first entry", () => {
  it("adapts a synthetic momentum file 1:1 (points, holdings, switches, rules)", () => {
    const { track, issues } = momentumTrackDefinition(momentumFixture());
    expect(issues).toEqual([]);
    expect(track).not.toBeNull();
    expect(track!.id).toBe(MOMENTUM_TRACK_ID);
    expect(track!.name).toBe("Momentum M2 vs M4");
    expect(track!.series.map((s) => [s.key, s.role])).toEqual([
      ["M2", "strategy"],
      ["M4", "strategy"],
      ["SPY", "reference"],
    ]);
    expect(track!.rules.baselineDate).toBe("2026-12-31");
    expect(track!.rules.liveStartMonth).toBe("2027-01");
    expect(track!.historical?.baselineMonth).toBe("2024-12");
    expect(track!.points).toHaveLength(1);
    expect(track!.points[0].nav).toEqual({ M2: 10100, M4: 10050, SPY: 10020 });
    expect(track!.points[0].holdings?.M2).toHaveLength(3);
    expect(track!.points[0].holdings?.M4).toHaveLength(7);
    expect(track!.points[0].switches).toEqual({ M2: 1, M4: 0 });
  });

  it("accepts a schema-valid empty momentum file (explicit empty track)", () => {
    const { track, issues } = momentumTrackDefinition(momentumFixture({ points: [], historicalPoints: [] }));
    expect(issues).toEqual([]);
    expect(track).not.toBeNull();
    expect(track!.points).toEqual([]);
    expect(track!.historicalPoints).toEqual([]);
  });

  it("hides the adapted track when the momentum file fails schema validation", () => {
    const { track, issues } = momentumTrackDefinition(momentumFixture({ schemaVersion: 99 }));
    expect(track).toBeNull();
    expect(issues.join(" | ")).toContain("schemaVersion must be 1");
  });

  it("reproduces the momentum paper-track engine on the committed momentum_paper_track.json", () => {
    const raw = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "momentum_paper_track.json"), "utf8"),
    );
    const paper = parsePaperTrackFile(raw);
    const { track, issues } = momentumTrackDefinition(raw);
    expect(issues).toEqual([]);
    expect(track).not.toBeNull();
    expect(track!.points.length).toBe(paper.file.points.length);
    expect(track!.historicalPoints.length).toBe(paper.file.historicalPoints.length);

    // Same chained series as the existing /paper-track chart (issue #97/#99).
    const pSeries = paperSeries(paper.file.historicalPoints, paper.file.points);
    const gSeries = buildTrackSeries(track!);
    expect(gSeries.points.length).toBe(pSeries.points.length);
    expect(gSeries.hasHistorical).toBe(pSeries.hasHistorical);
    expect(gSeries.hasLive).toBe(pSeries.hasLive);
    expect(gSeries.indexedFrom).toBe(pSeries.indexedFrom);
    for (let i = 0; i < pSeries.points.length; i++) {
      const p = pSeries.points[i];
      const g = gSeries.points[i];
      expect(g.month).toBe(p.month);
      expect(g.asOf).toBe(p.asOf);
      expect(g.segment).toBe(p.segment);
      expect(g.baseline).toBe(p.baseline);
      expect(g.anchor).toBe(p.anchor);
      for (const k of ["M2", "M4", "SPY"] as const) {
        expect(g.values[k]).toBeCloseTo(p[k], 9);
      }
    }

    // Same monthly rows.
    const pRows = paperMonthlyRows(paper.file.historicalPoints, paper.file.points);
    const gRows = buildTrackMonthlyRows(track!);
    expect(gRows.length).toBe(pRows.length);
    for (let i = 0; i < pRows.length; i++) {
      for (const k of ["M2", "M4", "SPY"] as const) {
        expect(gRows[i].monthlyPct[k]).toBeCloseTo(pRows[i].monthlyPct[k], 9);
        expect(gRows[i].cumulativePct[k]).toBeCloseTo(pRows[i].cumulativePct[k], 9);
      }
    }

    // Same statistics for both scopes (denominators, cumulative, win months, drawdown).
    const pStats = paperDeriveStats(paper.file.points, paper.file.historicalPoints);
    const gStats = deriveTrackStats(track!);
    expect(gStats.months).toBe(pStats.months);
    expect(gStats.historicalMonths).toBe(pStats.historicalMonths);
    expect(gStats.liveMonths).toBe(pStats.liveMonths);
    expect(gStats.sinceStart.months).toBe(pStats.sinceDec2024.months);
    expect(gStats.sinceLiveStart.months).toBe(pStats.sinceLiveStart.months);
    expect(gStats.sinceStart.switches).toEqual(pStats.sinceDec2024.switches);
    if (pStats.sinceLiveStart.months > 0) {
      expect(gStats.sinceLiveStart.switches).toEqual(pStats.sinceLiveStart.switches);
      expect(gStats.switches).toEqual(pStats.switches);
    }
    for (const k of ["M2", "M4", "SPY"] as const) {
      const ps = pStats.sinceDec2024.byStrategy[k];
      const gs = gStats.sinceStart.bySeries[k];
      expect(gs.winMonths).toBe(ps.winMonths);
      expect(gs.totalMonths).toBe(ps.totalMonths);
      if (ps.cumulativeReturnPct === null) expect(gs.cumulativeReturnPct).toBeNull();
      else expect(gs.cumulativeReturnPct).toBeCloseTo(ps.cumulativeReturnPct, 9);
      if (ps.maxDrawdownPct === null) expect(gs.maxDrawdownPct).toBeNull();
      else expect(gs.maxDrawdownPct).toBeCloseTo(ps.maxDrawdownPct, 9);

      const pl = pStats.sinceLiveStart.byStrategy[k];
      const gl = gStats.sinceLiveStart.bySeries[k];
      expect(gl.winMonths).toBe(pl.winMonths);
      expect(gl.totalMonths).toBe(pl.totalMonths);
      if (pl.cumulativeReturnPct === null) expect(gl.cumulativeReturnPct).toBeNull();
      else expect(gl.cumulativeReturnPct).toBeCloseTo(pl.cumulativeReturnPct, 9);
    }
  });
});

// ── resolution ───────────────────────────────────────────────────────────────

describe("resolveStrategyLab — merged tracks and candidates", () => {
  const now = new Date("2027-01-30T00:00:00Z");

  it("lists momentum first, then lab tracks, with stats + freshness resolved", () => {
    const res = resolveStrategyLab(
      lab({ candidates: [candidate({ trackId: "breakout-demo" })], tracks: [labTrack()] }),
      momentumFixture(),
      { now },
    );
    expect(res.issues).toEqual([]);
    expect(res.tracks.map((t) => t.id)).toEqual([MOMENTUM_TRACK_ID, "breakout-demo"]);
    expect(res.tracks[0].sourceLabel).toBe("momentum_paper_track.json");
    expect(res.tracks[0].freshness.status).toBe("fresh");
    expect(res.tracks[0].stats.liveMonths).toBe(1);
    expect(res.tracks[1].sourceLabel).toBe("strategy_lab.json");
    expect(res.tracks[1].freshness.status).toBe("fresh");
    expect(res.tracks[1].stats.sinceStart.months).toBe(1);
    expect(res.tracks[1].stats.sinceStart.bySeries.S.cumulativeReturnPct).toBeCloseTo(1, 6);
    expect(res.candidates[0].trackId).toBe("breakout-demo");
  });

  it("lets a lab track with id momentum-m2-m4 replace the adapter entry (migration path)", () => {
    const replacement = labTrack({ id: MOMENTUM_TRACK_ID, name: "Momentum (re-supplied)" });
    const res = resolveStrategyLab(lab({ tracks: [replacement] }), momentumFixture(), { now });
    expect(res.tracks).toHaveLength(1);
    expect(res.tracks[0].id).toBe(MOMENTUM_TRACK_ID);
    expect(res.tracks[0].name).toBe("Momentum (re-supplied)");
    expect(res.tracks[0].sourceLabel).toBe("strategy_lab.json");
  });

  it("surfaces a broken momentum file at lab level and hides momentum links", () => {
    const res = resolveStrategyLab(
      lab({ candidates: [candidate({ trackId: MOMENTUM_TRACK_ID })] }),
      momentumFixture({ schemaVersion: 99 }),
      { now },
    );
    expect(res.tracks).toEqual([]);
    expect(res.issues.join(" | ")).toContain("momentum_paper_track.json");
    expect(res.issues.join(" | ")).toContain("schemaVersion must be 1");
    expect(res.candidates[0].trackId).toBeNull();
  });

  it("handles two invalid lab inputs as explicit empty states, not a crash", () => {
    const res = resolveStrategyLab(null, null, { now });
    expect(res.tracks).toEqual([]);
    expect(res.candidates).toEqual([]);
    expect(res.issues.length).toBeGreaterThan(0);
  });
});
