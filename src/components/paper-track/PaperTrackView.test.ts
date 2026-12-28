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
): PaperTrackResponse {
  const raw = { schemaVersion: 1, updated, staleAfterDays: 45, points: rawPoints };
  const parsed = parsePaperTrackFile(raw);
  return {
    track: parsed.file,
    points: parsed.file.points,
    stats: deriveStats(parsed.file.points),
    freshness: deriveFreshness(parsed.file.points, {
      updated: parsed.file.updated,
      staleAfterDays: parsed.file.staleAfterDays,
      now,
    }),
    issues: parsed.issues,
  };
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
