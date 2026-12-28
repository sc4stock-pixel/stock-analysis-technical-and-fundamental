import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import PaperTrackView from "@/components/paper-track/PaperTrackView";
import {
  PAPER_TRACK_BASKET,
  deriveFreshness,
  deriveStats,
  parsePaperTrackFile,
  type PaperTrackResponse,
} from "@/lib/paperTrack";

function monthAt(i: number): string {
  const y = 2027 + Math.floor(i / 12);
  const m = String((i % 12) + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function pointAt(i: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  const month = monthAt(i);
  return {
    month,
    asOf: `${month}-28`,
    source: `Muse paper track — month-end closes ${month}`,
    nav: {
      M2: 10000 + (i + 1) * 100,
      M4: 10000 + (i + 1) * 60,
      SPY: 10000 + (i + 1) * 40,
    },
    holdings: {
      M2: [
        { symbol: "AAPL", return6mPct: 12.3 },
        { symbol: "MSFT", return6mPct: 9.1 },
        { symbol: "NVDA", return6mPct: 25.4 },
      ],
      M4: PAPER_TRACK_BASKET.map((symbol, k) => ({ symbol, return6mPct: 5 + k })),
    },
    switches: { M2: i === 0 ? 0 : 1, M4: 0 },
    ...over,
  };
}

function responseFor(
  rawPoints: unknown[],
  now = new Date("2027-01-30T00:00:00Z"),
  updated = "2027-01-30T03:00:00Z",
  rawHistorical: unknown[] = [],
): PaperTrackResponse {
  const raw = { schemaVersion: 1, updated, staleAfterDays: 45, points: rawPoints, historicalPoints: rawHistorical };
  const parsed = parsePaperTrackFile(raw);
  return {
    track: parsed.file,
    points: parsed.file.points,
    historicalPoints: parsed.file.historicalPoints,
    stats: deriveStats(parsed.file.points, parsed.file.historicalPoints),
    freshness: deriveFreshness(parsed.file.points, {
      updated: parsed.file.updated,
      staleAfterDays: parsed.file.staleAfterDays,
      now,
    }),
    issues: parsed.issues,
  };
}

/** A simulated backtest month (no holdings/switches — as Muse's backfill is expected). */
function histPointAt(month: string, nav: { M2: number; M4: number; SPY: number }, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    month,
    asOf: `${month}-28`,
    source: `Muse backtest — Yahoo adjusted monthly closes ${month}`,
    nav,
    ...over,
  };
}

/** Three simulated months Oct–Dec 2026: 10,000 → 12,000 → 9,000 (M2). */
const HIST_3 = [
  histPointAt("2026-10", { M2: 10000, M4: 10000, SPY: 10000 }),
  histPointAt("2026-11", { M2: 12000, M4: 10500, SPY: 10200 }),
  histPointAt("2026-12", { M2: 9000, M4: 10000, SPY: 10100 }),
];

/** Segment polylines: `${segment}` → per-strategy vertex arrays. */
function segmentPolylines(html: string): Record<string, Record<string, string[]>> {
  const out: Record<string, Record<string, string[]>> = { historical: {}, live: {} };
  const re = /<polyline points="([^"]+)" data-segment="(historical|live)" data-series-line="(M2|M4|SPY)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    out[m[2]][m[3]] = m[1].trim().split(/\s+/);
  }
  return out;
}

function render(data: PaperTrackResponse): string {
  return renderToStaticMarkup(React.createElement(PaperTrackView, { data }));
}

function polylinePointsFor(html: string, series: "M2" | "M4" | "SPY"): string[] {
  const re = new RegExp(`data-series="${series}"[^>]*>\\s*<polyline points="([^"]+)"`);
  const m = re.exec(html);
  if (!m) return [];
  return m[1].trim().split(/\s+/);
}

describe("PaperTrackView — empty state (baseline pending)", () => {
  const data = responseFor([], new Date("2026-12-28T03:00:00Z"), "2026-12-28T03:00:00Z");

  it("shows 'Paper track starts Jan 2027' and no invented numbers or chart", () => {
    const html = render(data);
    expect(data.freshness.status).toBe("empty");
    expect(html).toContain("Paper track starts Jan 2027");
    expect(html).toContain("data-empty-state");
    expect(html).toContain("awaiting first point");
    expect(html).toContain("No monthly points yet");
    // no chart, no stats cards, no holdings, no monthly table
    expect(html).not.toContain("data-paper-track-chart");
    expect(html).not.toContain("data-strategy-card");
    expect(html).not.toContain("data-holdings");
    expect(html).not.toContain("data-monthly-table");
    expect(html).not.toContain("Cumulative");
    // rules are stated, baseline amount is the only dollar figure
    expect(html).toContain("Costs 0.10% per name changed; no initial entry cost");
    expect(html).toContain("US$10,000");
  });
});

describe("PaperTrackView — populated states", () => {
  it("1 monthly point: chart has baseline + 1 point, all required figures render", () => {
    const data = responseFor([pointAt(0)]);
    const html = render(data);

    expect(html).toContain('data-status="fresh"');
    expect(html).toContain('data-points="2"');
    expect(polylinePointsFor(html, "M2")).toHaveLength(2);
    expect(polylinePointsFor(html, "M4")).toHaveLength(2);
    expect(polylinePointsFor(html, "SPY")).toHaveLength(2);
    // 4 y ticks + 2 x labels (Dec 26 baseline, Jan 27)
    expect((html.match(/<text/g) ?? []).length).toBe(6);
    expect(html).toContain("Dec 26");
    expect(html).toContain("Jan 27");

    // stats: M2 +1.00%, max drawdown 0.00%, win months 1/1, switches 0
    expect(html).toContain("+1.00%");
    expect(html).toContain("Win months");
    expect(html).toContain("1/1");
    expect(html).toContain("Switches");

    // holdings: M2 top 3 with 6m returns, M4 all 7
    expect(html).toContain("CURRENT HOLDINGS — 2027-01 (as of 2027-01-28)");
    expect(html).toContain("M2 · TOP 3 BY TRAILING 6-MONTH RETURN");
    expect(html).toContain("M4 · ALL 7, EQUAL WEIGHT");
    expect(html).toContain("+12.3%");
    expect(html).toContain("+25.4%");
    for (const s of PAPER_TRACK_BASKET) expect(html).toContain(`>${s}<`);

    // monthly + cumulative row and citation
    expect(html).toContain("MONTHLY &amp; CUMULATIVE RETURNS");
    expect(html).toContain("2027-01");
    expect(html).toContain("as of 2027-01-28");
    expect(html).toContain("cum +1.00%");
    expect(html).toContain("Muse paper track — month-end closes 2027-01");
    expect(html).toContain("Data file updated 2027-01-30");
    expect(html).toContain("latest point 2027-01-28");
  });

  it("6 monthly points: chart has 7 vertices and 5 x labels", () => {
    const data = responseFor(Array.from({ length: 6 }, (_, i) => pointAt(i)), new Date("2027-07-01T00:00:00Z"));
    const html = render(data);
    expect(data.freshness.status).toBe("fresh");
    expect(html).toContain('data-points="7"');
    for (const s of ["M2", "M4", "SPY"] as const) {
      expect(polylinePointsFor(html, s)).toHaveLength(7);
    }
    // 4 y ticks + 5 thinned x labels
    expect((html.match(/<text/g) ?? []).length).toBe(9);
    expect(html).toContain("2027-06");
    expect(html).toContain("6/6");
  });

  it("24 monthly points: chart has 25 vertices, still 5 x labels, no dot clutter", () => {
    const data = responseFor(Array.from({ length: 24 }, (_, i) => pointAt(i)), new Date("2028-12-30T00:00:00Z"));
    const html = render(data);
    expect(data.freshness.status).toBe("fresh");
    expect(html).toContain('data-points="25"');
    for (const s of ["M2", "M4", "SPY"] as const) {
      expect(polylinePointsFor(html, s)).toHaveLength(25);
    }
    expect((html.match(/<text/g) ?? []).length).toBe(9);
    expect((html.match(/<circle/g) ?? []).length).toBe(0);
    // latest month is 2028-12
    expect(html).toContain("CURRENT HOLDINGS — 2028-12");
    expect(html).toContain("2028-12");
  });

  it("shows switches total and max drawdown from a dip", () => {
    const pts = [
      pointAt(0, { nav: { M2: 10200, M4: 10100, SPY: 10050 }, switches: { M2: 0, M4: 0 } }),
      pointAt(1, { nav: { M2: 9690, M4: 9999, SPY: 9949.5 }, switches: { M2: 2, M4: 0 } }),
      pointAt(2, { nav: { M2: 10659, M4: 10200, SPY: 10100 }, switches: { M2: 1, M4: 0 } }),
    ];
    const data = responseFor(pts, new Date("2027-04-01T00:00:00Z"));
    const html = render(data);
    expect(html).toContain("-5.00%");
    expect(html).toContain("2/3");
    const m2Card = html.slice(html.indexOf('data-strategy-card="M2"'), html.indexOf('data-strategy-card="M4"'));
    expect(m2Card).toContain("Switches");
    expect(m2Card).toContain(">3<");
    // newest month first in the table
    const table = html.slice(html.indexOf("data-monthly-table"));
    expect(table.indexOf("2027-03")).toBeLessThan(table.indexOf("2027-01"));
  });

  it("stale state is explicit when the latest point is older than 45 days", () => {
    const data = responseFor([pointAt(0)], new Date("2027-04-01T00:00:00Z"));
    expect(data.freshness.status).toBe("stale");
    const html = render(data);
    expect(html).toContain('data-status="stale"');
    expect(html).toContain("STALE since 2027-03-14");
    expect(html).toContain("Stale since 2027-03-14 — not current.");
    expect(html).toContain("older than 45 days");
  });

  it("drops an unsourced point and hides its numbers, reporting the issue", () => {
    const bad = pointAt(1, {
      source: "",
      nav: { M2: 77777, M4: 77777, SPY: 77777 },
    });
    const data = responseFor([pointAt(0), bad]);
    expect(data.points).toHaveLength(1);
    expect(data.issues.join(" ")).toContain("missing source citation");
    const html = render(data);
    expect(html).not.toContain("77777");
    expect(html).toContain("1 data issue(s) — invalid points hidden");
    expect(html).toContain('data-points="2"');
  });
});

describe("PaperTrackView — historical backtest segment (issue #99)", () => {
  it("historical only: labelled simulated, chart dashed/shaded, no holdings, live pending", () => {
    const data = responseFor([], new Date("2026-12-28T03:00:00Z"), "2026-12-28T03:00:00Z", HIST_3);
    expect(data.freshness.status).toBe("empty");
    const html = render(data);

    // never presented as live paper
    expect(html).toContain("SIMULATED BACKTEST — not live paper results");
    expect(html).toContain('data-segment-chip="historical"');
    expect(html).toContain("simulated backtest · live paper starts Jan 2027");
    expect(html).toContain("live paper awaiting first point");
    expect(html).not.toContain("data-empty-state");

    // simulated stats block: 3 months, M2 -10.00% cumulative, win 1/3, maxDD -25.00%
    const simBlock = html.slice(html.indexOf('data-scope-block="since-dec-2024"'));
    expect(simBlock).toContain("SIMULATED + LIVE — SINCE DEC 2024 (3 months: 3 simulated + 0 live)");
    expect(simBlock).toContain('data-scope-months="3"');
    expect(simBlock).toContain("-10.00%");
    expect(simBlock).toContain("-25.00%");
    expect(simBlock).toContain("1/3");
    // switches not supplied for historical months → dash, not a fabricated 0
    const simM2 = simBlock.slice(simBlock.indexOf('data-strategy-card="M2"'), simBlock.indexOf('data-strategy-card="M4"'));
    expect(simM2).toContain("Switches");
    expect(simM2).toContain(">—<");
    // no live scope block, explicit live-pending notice instead
    expect(html).not.toContain('data-scope-block="live"');
    expect(html).toContain("data-live-pending");
    expect(html).toContain("LIVE PAPER — STARTS JAN 2027 (0 live months)");

    // chart: Dec 2024 baseline + 3 simulated months, dashed historical only, shaded
    expect(html).toContain('data-points="4"');
    expect(html).toContain('data-has-historical="true"');
    expect(html).toContain('data-has-live="false"');
    expect(html).toContain('data-indexed-from="2024-12-31"');
    expect(html).toContain("data-simulated-shading");
    expect(html).toContain("data-simulated-label");
    expect(html).toContain("SIMULATED BACKTEST");
    expect(html).not.toContain("data-segment-divider");
    const seg = segmentPolylines(html);
    for (const s of ["M2", "M4", "SPY"] as const) {
      expect(seg.historical[s]).toHaveLength(4);
      expect(seg.live[s]).toBeUndefined();
    }
    expect(html).toContain("Dec 24");
    expect(html).toContain("SIMULATED BACKTEST, INDEXED 100 AT 31 DEC 2024");

    // no holdings panel (holdings are live-paper only), table is all SIM
    expect(html).not.toContain("data-holdings");
    const table = html.slice(html.indexOf("data-monthly-table"));
    expect((table.match(/data-row-segment="historical"/g) ?? []).length).toBe(3);
    expect((table.match(/data-row-segment="live"/g) ?? []).length).toBe(0);
    expect(table).toContain("SIM");
    expect(table).not.toContain("LIVE</span>");
    // chained cumulative: Dec 2026 M2 = 9000/10000 - 1 = -10.00%
    expect(table).toContain("cum -10.00%");
    expect(html).toContain("0 monthly points (live) · 3 simulated months (Dec 2024 → 2026-12)");
  });

  it("historical + live: continuous series, two stat scopes with own denominators, SIM/LIVE table", () => {
    const livePts = [pointAt(0), pointAt(1)]; // 2027-01, 2027-02
    const data = responseFor(livePts, new Date("2027-02-28T00:00:00Z"), "2027-02-28T03:00:00Z", HIST_3);
    expect(data.freshness.status).toBe("fresh");
    const html = render(data);

    expect(html).toContain("SIMULATED BACKTEST — not live paper results");
    expect(html).toContain('data-segment-chip="historical+live"');
    expect(html).toContain("simulated backtest → live paper");

    // scope 1: since Dec 2024 — 5 months (3 simulated + 2 live)
    const simBlock = html.slice(html.indexOf('data-scope-block="since-dec-2024"'), html.indexOf('data-scope-block="live"'));
    expect(simBlock).toContain("SIMULATED + LIVE — SINCE DEC 2024 (5 months: 3 simulated + 2 live)");
    expect(simBlock).toContain('data-scope-months="5"');
    expect(simBlock).toContain("-8.20%"); // chained M2: 91.8 / 100 - 1
    expect(simBlock).toContain("-25.00%");
    expect(simBlock).toContain("3/5");

    // scope 2: live only — 2 months, from the 31 Dec 2026 baseline, no reset
    const liveBlock = html.slice(html.indexOf('data-scope-block="live"'));
    expect(liveBlock).toContain("LIVE PAPER — SINCE LIVE START, JAN 2027 (2 months)");
    expect(liveBlock).toContain('data-scope-months="2"');
    expect(liveBlock).toContain("+2.00%"); // live M2 10200/10000 - 1
    expect(liveBlock).toContain("2/2");
    expect(liveBlock).toContain(">1<"); // live switches 0 (Jan) + 1 (Feb)
    expect(html).not.toContain("data-live-pending");

    // chart: continuous across the handoff — last historical vertex == first live vertex
    expect(html).toContain('data-points="6"');
    expect(html).toContain('data-has-historical="true"');
    expect(html).toContain('data-has-live="true"');
    expect(html).toContain("data-simulated-shading");
    expect(html).toContain("data-segment-divider");
    expect(html).toContain("LIVE PAPER →");
    expect(html).toContain("NAV GROWTH — INDEXED 100 AT 31 DEC 2024 (SIMULATED BACKTEST → LIVE PAPER)");
    const seg = segmentPolylines(html);
    for (const s of ["M2", "M4", "SPY"] as const) {
      expect(seg.historical[s]).toHaveLength(4); // Dec 24 + Oct/Nov/Dec 26
      expect(seg.live[s]).toHaveLength(3); // Dec 26 handoff + Jan 27 + Feb 27
      expect(seg.live[s][0]).toBe(seg.historical[s][3]);
    }
    expect(html).toContain('data-legend-segment="historical"');
    expect(html).toContain('data-legend-segment="live"');

    // holdings panel is the latest LIVE point only
    expect(html).toContain("CURRENT HOLDINGS — 2027-02 (as of 2027-02-28)");

    // table: 5 rows, 3 SIM + 2 LIVE, newest first, chained cumulative on the first live row
    const table = html.slice(html.indexOf("data-monthly-table"));
    expect((table.match(/data-row-segment="historical"/g) ?? []).length).toBe(3);
    expect((table.match(/data-row-segment="live"/g) ?? []).length).toBe(2);
    expect(table).toContain("SIM");
    expect(table).toContain("LIVE");
    expect(table.indexOf("2027-02")).toBeLessThan(table.indexOf("2026-12"));
    // 2027-01 live row: monthly +1.00% (live return), cum -9.10% (chained from Dec 2024)
    expect(table).toContain("cum -9.10%");
    expect(table).toContain("cum +2.00%");
  });

  it("historical ending Nov 2026: carries forward a Dec 2026 handoff anchor (no invented row)", () => {
    const hist = HIST_3.slice(0, 2); // 2026-10, 2026-11
    const data = responseFor([pointAt(0)], new Date("2027-01-30T00:00:00Z"), "2027-01-30T03:00:00Z", hist);
    const html = render(data);
    // series: Dec 24, Oct 26, Nov 26, Dec 26 anchor, Jan 27 = 5 points
    expect(html).toContain('data-points="5"');
    const seg = segmentPolylines(html);
    for (const s of ["M2", "M4", "SPY"] as const) {
      expect(seg.historical[s]).toHaveLength(4); // baseline + 2 hist + anchor
      expect(seg.live[s]).toHaveLength(2); // anchor + Jan 27
      expect(seg.live[s][0]).toBe(seg.historical[s][3]);
    }
    // table has only the 3 supplied months (2 simulated + 1 live), not the anchor
    const table = html.slice(html.indexOf("data-monthly-table"));
    expect((table.match(/data-row-segment="historical"/g) ?? []).length).toBe(2);
    expect((table.match(/data-row-segment="live"/g) ?? []).length).toBe(1);
    expect(table).not.toContain("2026-12");
  });

  it("historical + stale live: live blocks dim, simulated banner and stats still labelled simulated", () => {
    // live point 2027-01-28 viewed on 2027-04-01 → stale; historical is still labelled simulated
    const data = responseFor([pointAt(0)], new Date("2027-04-01T00:00:00Z"), "2027-04-01T03:00:00Z", HIST_3);
    expect(data.freshness.status).toBe("stale");
    const html = render(data);
    expect(html).toContain('data-status="stale"');
    expect(html).toContain("STALE since 2027-03-14");
    expect(html).toContain("SIMULATED BACKTEST — not live paper results");
  });
});
