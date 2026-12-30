import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import StrategyLabView from "@/components/strategy-lab/StrategyLabView";
import { MOMENTUM_TRACK_ID, resolveStrategyLab } from "@/lib/strategyLab";

// ── synthetic fixtures (never committed JSON) ────────────────────────────────

const BASKET = ["AAPL", "MSFT", "GOOGL", "META", "AMD", "NVDA", "TSM"];

function monthAt(i: number): string {
  const y = 2027 + Math.floor(i / 12);
  const m = String((i % 12) + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function momentumPointAt(i: number, over: Record<string, unknown> = {}): Record<string, unknown> {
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
      M4: BASKET.map((symbol, k) => ({ symbol, return6mPct: 5 + k })),
    },
    switches: { M2: i === 0 ? 0 : 1, M4: 0 },
    ...over,
  };
}

function momentumRaw(points: unknown[] = [], historicalPoints: unknown[] = [], over: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    updated: "2027-01-30T03:00:00Z",
    staleAfterDays: 45,
    points,
    historicalPoints,
    ...over,
  };
}

function labRaw(over: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    updated: "2026-12-30T01:00:00Z",
    staleAfterDays: 45,
    candidates: [],
    tracks: [],
    ...over,
  };
}

const DEMO_TRACK = {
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
  historical: {
    baselineDate: "2024-12-31",
    baselineMonth: "2024-12",
    startMonth: "2025-01",
    endMonth: "2026-12",
    baselineAmount: 10000,
    indexLevel: 100,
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
    {
      month: "2027-02",
      asOf: "2027-02-26",
      source: "Muse — Feb 2027 closes",
      nav: { S: 10200, REF: 10100 },
      holdings: { S: [{ symbol: "NVDA", weightPct: 100 }] },
      switches: { S: 2 },
    },
  ],
  historicalPoints: [
    { month: "2026-10", asOf: "2026-10-30", source: "Muse backtest — Oct 2026", nav: { S: 10000, REF: 10000 } },
    { month: "2026-11", asOf: "2026-11-27", source: "Muse backtest — Nov 2026", nav: { S: 12000, REF: 10500 } },
    { month: "2026-12", asOf: "2026-12-31", source: "Muse backtest — Dec 2026", nav: { S: 9000, REF: 10000 } },
  ],
};

function candidate(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "momentum-top3",
    name: "Momentum top-3",
    proposedDate: "2026-12-20",
    mechanism: "Equal-weight the top 3 of a 7-name basket by trailing 6-month return.",
    evidence: "Selection 2013–2022; locked-period check in PR #94.",
    status: "paper",
    verdict: "Approved by Steven 28 Dec 2026 — paper track only.",
    trackId: MOMENTUM_TRACK_ID,
    backtestRef: "docs/momentum-rotation-backtest.md",
    source: "Muse strategy scout — Dec 2026",
    asOf: "2026-12-28",
    ...over,
  };
}

function render(lab: Record<string, unknown>, momentum: Record<string, unknown>, now: Date): string {
  const data = resolveStrategyLab(lab, momentum, { now });
  return renderToStaticMarkup(React.createElement(StrategyLabView, { data }));
}

/** Segment polylines: `${segment}` → per-series vertex arrays. */
function segmentPolylines(html: string): Record<string, Record<string, string[]>> {
  const out: Record<string, Record<string, string[]>> = { historical: {}, live: {} };
  const re = /<polyline points="([^"]+)" data-segment="(historical|live)" data-series-line="([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    out[m[2]][m[3]] = m[1].trim().split(/\s+/);
  }
  return out;
}

function trackSlice(html: string, id: string): string {
  const start = html.indexOf(`data-track="${id}"`);
  expect(start).toBeGreaterThan(-1);
  const next = html.indexOf("data-track=", start + 10);
  return next === -1 ? html.slice(start) : html.slice(start, next);
}

// ── empty states ─────────────────────────────────────────────────────────────

describe("StrategyLabView — empty / awaiting-content states", () => {
  const html = render(labRaw(), momentumRaw(), new Date("2026-12-28T03:00:00Z"));

  it("shows the explicit scout-log empty state and invents no candidates", () => {
    expect(html).toContain('data-candidates="0"');
    expect(html).toContain("data-scout-empty");
    expect(html).toContain("No scout candidates recorded yet");
    expect(html).toContain("SCOUT LOG — STRATEGY CANDIDATES (0)");
    expect(html).not.toContain("data-candidate=");
  });

  it("keeps the momentum M2 vs M4 track as the first entry with its empty state", () => {
    expect(html).toContain('data-tracks="1"');
    expect(html).toContain(`data-track="${MOMENTUM_TRACK_ID}"`);
    expect(html).toContain('data-track-status="empty"');
    expect(html).toContain("Track starts Jan 2027");
    expect(html).toContain("data-empty-state");
    expect(html).toContain("awaiting first point");
    expect(html).toContain("No monthly points yet");
    expect(html).toContain("MOMENTUM M2 VS M4");
    expect(html).toContain("from momentum_paper_track.json");
    // rules stated, baseline amount is the only dollar figure
    expect(html).toContain("Costs 0.10% per name changed; no initial entry cost");
    expect(html).toContain("US$10,000");
    // no chart, no stats, no holdings, no monthly table
    expect(html).not.toContain("data-strategy-track-chart");
    expect(html).not.toContain("data-stat-card");
    expect(html).not.toContain("data-holdings");
    expect(html).not.toContain("data-monthly-table");
  });

  it("shows an explicit no-tracks state when no track can be resolved", () => {
    const none = render(labRaw(), null, new Date("2026-12-28T03:00:00Z"));
    expect(none).toContain('data-tracks="0"');
    expect(none).toContain("data-tracks-empty");
    expect(none).toContain("No paper tracks yet");
    expect(none).toContain("data-lab-issues"); // broken momentum file reported
  });
});

// ── scout log ────────────────────────────────────────────────────────────────

describe("StrategyLabView — scout log", () => {
  const lab = labRaw({
    candidates: [
      candidate(),
      candidate({
        id: "parked-idea",
        name: "Parked mean-reversion idea",
        status: "parked",
        proposedDate: "2026-11-02",
        verdict: undefined,
        trackId: undefined,
        backtestRef: undefined,
      }),
      candidate({ id: "ghost-link", name: "Ghost link idea", trackId: "does-not-exist", proposedDate: "2026-10-01" }),
    ],
  });
  const html = render(lab, momentumRaw(), new Date("2026-12-28T03:00:00Z"));

  it("renders every sourced candidate with its mechanism, evidence, status and verdict", () => {
    expect(html).toContain('data-candidates="3"');
    expect(html).toContain("SCOUT LOG — STRATEGY CANDIDATES (3)");
    expect(html).toContain('data-candidate="momentum-top3"');
    expect(html).toContain('data-candidate-status="paper"');
    expect(html).toContain('data-status-chip="paper"');
    expect(html).toContain("Momentum top-3");
    expect(html).toContain("proposed 2026-12-20");
    expect(html).toContain("Equal-weight the top 3 of a 7-name basket by trailing 6-month return.");
    expect(html).toContain("Selection 2013–2022; locked-period check in PR #94.");
    expect(html).toContain("Approved by Steven 28 Dec 2026 — paper track only.");
    expect(html).toContain("Source: Muse strategy scout — Dec 2026 · as of 2026-12-28");
    expect(html).toContain('data-status-chip="parked"');
    expect(html).toContain("No decision recorded yet.");
    expect(html).not.toContain("data-scout-empty");
  });

  it("links a candidate to its paper track and shows the backtest reference", () => {
    const card = html.slice(html.indexOf('data-candidate="momentum-top3"'), html.indexOf('data-candidate="parked-idea"'));
    expect(card).toContain(`data-track-link="${MOMENTUM_TRACK_ID}"`);
    expect(card).toContain(`href="#track-${MOMENTUM_TRACK_ID}"`);
    expect(card).toContain("data-backtest-ref");
    expect(card).toContain("docs/momentum-rotation-backtest.md");
    // parked idea has no links
    const parked = html.slice(html.indexOf('data-candidate="parked-idea"'), html.indexOf('data-candidate="ghost-link"'));
    expect(parked).not.toContain("data-track-link");
    expect(parked).not.toContain("data-backtest-ref");
  });

  it("hides an unknown track reference (no dead link) and reports the lab issue", () => {
    const ghost = html.slice(html.indexOf('data-candidate="ghost-link"'));
    expect(ghost).toContain("Ghost link idea");
    expect(ghost).not.toContain("data-track-link");
    expect(html).toContain("data-lab-issues");
    expect(html).toContain("track reference &quot;does-not-exist&quot; not found — link hidden");
  });

  it("never renders a candidate dropped by the parser for missing source", () => {
    const bad = candidate({ id: "unsourced", name: "Secret strategy 99999", source: "" });
    const h = render(labRaw({ candidates: [candidate(), bad] }), momentumRaw(), new Date("2026-12-28T03:00:00Z"));
    expect(h).not.toContain("99999");
    expect(h).not.toContain('data-candidate="unsourced"');
    expect(h).toContain("1 lab data issue(s) — invalid entries hidden");
    expect(h).toContain("missing source citation");
  });
});

// ── momentum track as first entry (1, 6, 24 monthly points) ──────────────────

describe("StrategyLabView — momentum track as first entry", () => {
  it("1 live monthly point: chart baseline + 1 point, stats, holdings, table, citation", () => {
    const html = render(labRaw(), momentumRaw([momentumPointAt(0)]), new Date("2027-01-30T00:00:00Z"));
    const t = trackSlice(html, MOMENTUM_TRACK_ID);
    expect(t).toContain('data-track-status="fresh"');
    expect(t).toContain("data-points=\"2\"");
    const seg = segmentPolylines(t);
    for (const s of ["M2", "M4", "SPY"]) expect(seg.live[s]).toHaveLength(2);
    expect(seg.historical.M2).toBeUndefined();
    expect(t).toContain("Dec 26");
    expect(t).toContain("Jan 27");
    expect(t).toContain("fresh");
    expect(t).toContain("LIVE PAPER — SINCE LIVE START, JAN 2027 (1 month)");
    expect(t).toContain('data-scope-block="live"');
    expect(t).toContain('data-scope-months="1"');
    // M2 cumulative +1.00%, win 1/1, switches 0
    expect(t).toContain("+1.00%");
    expect(t).toContain("Win months");
    expect(t).toContain("1/1");
    expect(t).toContain("Switches");
    // holdings: latest live point only
    expect(t).toContain("CURRENT HOLDINGS — 2027-01 (as of 2027-01-28)");
    expect(t).toContain("M2 · top-3 momentum");
    expect(t).toContain("+12.3%");
    expect(t).toContain("+25.4%");
    for (const s of BASKET) expect(t).toContain(`>${s}<`);
    // monthly + cumulative row and citation
    expect(t).toContain("MONTHLY &amp; CUMULATIVE RETURNS");
    expect(t).toContain("as of 2027-01-28");
    expect(t).toContain("cum +1.00%");
    expect(t).toContain("Muse paper track — month-end closes 2027-01");
    expect(t).toContain("Data file updated 2027-01-30");
    // no since-start block without a historical segment
    expect(t).not.toContain('data-scope-block="since-start"');
    // mobile-readable: scrollable table wrapper + fluid chart
    expect(t).toContain('class="overflow-x-auto"');
    expect(t).toContain('class="w-full h-auto"');
  });

  it("6 monthly points: 7 vertices, thinned to 5 x labels, still fresh", () => {
    const html = render(
      labRaw(),
      momentumRaw(Array.from({ length: 6 }, (_, i) => momentumPointAt(i))),
      new Date("2027-07-01T00:00:00Z"),
    );
    const t = trackSlice(html, MOMENTUM_TRACK_ID);
    expect(t).toContain('data-track-status="fresh"');
    expect(t).toContain('data-points="7"');
    const seg = segmentPolylines(t);
    for (const s of ["M2", "M4", "SPY"]) expect(seg.live[s]).toHaveLength(7);
    // 4 y ticks + 5 thinned x labels
    expect((t.match(/<text/g) ?? []).length).toBe(9);
    expect(t).toContain("2027-06");
    expect(t).toContain("6/6");
  });

  it("24 monthly points: 25 vertices, still 5 x labels, no dot clutter", () => {
    const html = render(
      labRaw(),
      momentumRaw(Array.from({ length: 24 }, (_, i) => momentumPointAt(i))),
      new Date("2028-12-30T00:00:00Z"),
    );
    const t = trackSlice(html, MOMENTUM_TRACK_ID);
    expect(t).toContain('data-track-status="fresh"');
    expect(t).toContain('data-points="25"');
    const seg = segmentPolylines(t);
    for (const s of ["M2", "M4", "SPY"]) expect(seg.live[s]).toHaveLength(25);
    expect((t.match(/<text/g) ?? []).length).toBe(9);
    expect((t.match(/<circle/g) ?? []).length).toBe(0);
    expect(t).toContain("CURRENT HOLDINGS — 2028-12");
  });

  it("stale live track: explicit chip + banner with reason", () => {
    const html = render(labRaw(), momentumRaw([momentumPointAt(0)]), new Date("2027-04-01T00:00:00Z"));
    const t = trackSlice(html, MOMENTUM_TRACK_ID);
    expect(t).toContain('data-track-status="stale"');
    expect(t).toContain("STALE since 2027-03-14");
    expect(t).toContain("Stale since 2027-03-14 — not current.");
    expect(t).toContain("older than 45 days");
    expect(t).toContain("data-stale-banner");
  });

  it("drops an unsourced point and hides its numbers, reporting the issue on the card", () => {
    const bad = momentumPointAt(1, {
      source: "",
      nav: { M2: 77777, M4: 77777, SPY: 77777 },
    });
    const html = render(labRaw(), momentumRaw([momentumPointAt(0), bad]), new Date("2027-02-28T00:00:00Z"));
    const t = trackSlice(html, MOMENTUM_TRACK_ID);
    expect(t).not.toContain("77777");
    expect(t).toContain("1 data issue(s) — invalid points hidden");
    expect(t).toContain("missing source citation");
    expect(t).toContain('data-points="2"');
  });
});

// ── generalized lab track (historical + live, custom series keys) ────────────

describe("StrategyLabView — generalized lab track", () => {
  const html = render(
    labRaw({ tracks: [DEMO_TRACK] }),
    momentumRaw(),
    new Date("2027-02-28T00:00:00Z"),
  );
  const t = trackSlice(html, "breakout-demo");

  it("lists the lab track after momentum with its own series keys and rules", () => {
    expect(html).toContain(`data-track="${MOMENTUM_TRACK_ID}"`);
    expect(t).toContain("BREAKOUT DEMO");
    expect(t).toContain("from strategy_lab.json");
    expect(t).toContain("Buy 20-day highs, exit on 10-day lows.");
    expect(t).toContain('data-track-status="fresh"');
    expect(t).toContain('data-segment-chip="historical+live"');
    expect(t).toContain("simulated backtest → live paper");
    // custom series keys appear in the table header and stat cards
    expect(t).toContain('data-stat-card="S"');
    expect(t).toContain('data-stat-card="REF"');
    expect(t).toContain(">S</th>");
    expect(t).toContain(">REF</th>");
    // reference series has no switches cell: only the strategy card per scope
    // carries a "Switches" label (2 scopes × 1 strategy = 2), never the REF card
    expect((t.match(/>Switches<\/div>/g) ?? []).length).toBe(2);
  });

  it("labels the historical segment simulated and shows both scopes with denominators", () => {
    expect(t).toContain("SIMULATED BACKTEST — not live paper results");
    expect(t).toContain("data-simulated-banner");
    const startBlock = t.slice(t.indexOf('data-scope-block="since-start"'), t.indexOf('data-scope-block="live"'));
    expect(startBlock).toContain("SIMULATED + LIVE — SINCE START (5 months: 3 simulated + 2 live)");
    expect(startBlock).toContain('data-scope-months="5"');
    expect(startBlock).toContain("-8.20%"); // chained: 91.8 / 100 - 1
    expect(startBlock).toContain("-25.00%");
    expect(startBlock).toContain("3/5");
    // switches not supplied for historical months → dash, not a fabricated 0
    const startS = startBlock.slice(startBlock.indexOf('data-stat-card="S"'), startBlock.indexOf('data-stat-card="REF"'));
    expect(startS).toContain("Switches");
    expect(startS).toContain(">—<");
    expect(startBlock).toContain("not supplied for every month in this scope");

    const liveBlock = t.slice(t.indexOf('data-scope-block="live"'));
    expect(liveBlock).toContain("LIVE PAPER — SINCE LIVE START, JAN 2027 (2 months)");
    expect(liveBlock).toContain('data-scope-months="2"');
    expect(liveBlock).toContain("+2.00%"); // live S: 10200 / 10000 - 1
    expect(liveBlock).toContain("2/2");
    expect(liveBlock).toContain(">2<"); // live switches 0 + 2
    expect(t).not.toContain("data-live-pending");
  });

  it("draws a continuous chained series: dashed simulated, solid live, divider at live start", () => {
    expect(t).toContain('data-points="6"');
    expect(t).toContain('data-has-historical="true"');
    expect(t).toContain('data-has-live="true"');
    expect(t).toContain('data-indexed-from="2024-12-31"');
    expect(t).toContain("data-simulated-shading");
    expect(t).toContain("data-simulated-label");
    expect(t).toContain("SIMULATED BACKTEST");
    expect(t).toContain("data-segment-divider");
    expect(t).toContain("LIVE PAPER →");
    expect(t).toContain("NAV GROWTH — INDEXED 100 AT 2024-12-31 (SIMULATED BACKTEST → LIVE PAPER)");
    const seg = segmentPolylines(t);
    for (const s of ["S", "REF"]) {
      expect(seg.historical[s]).toHaveLength(4); // Dec 24 baseline + Oct/Nov/Dec 26
      expect(seg.live[s]).toHaveLength(3); // Dec 26 handoff + Jan 27 + Feb 27
      // continuous across the handoff — no reset
      expect(seg.live[s][0]).toBe(seg.historical[s][3]);
    }
    expect(t).toContain('data-legend-segment="historical"');
    expect(t).toContain('data-legend-segment="live"');
  });

  it("shows holdings with weightPct when supplied, latest live point only, with source", () => {
    expect(t).toContain("CURRENT HOLDINGS — 2027-02 (as of 2027-02-26)");
    expect(t).toContain("NVDA");
    expect(t).toContain("100.0%");
    expect(t).toContain("Source: Muse — Feb 2027 closes · as of 2027-02-26");
    expect(t).not.toContain("CURRENT HOLDINGS — 2027-01");
  });

  it("monthly table: SIM and LIVE rows newest first with chained cumulative", () => {
    const table = t.slice(t.indexOf("data-monthly-table"));
    expect((table.match(/data-row-segment="historical"/g) ?? []).length).toBe(3);
    expect((table.match(/data-row-segment="live"/g) ?? []).length).toBe(2);
    expect(table).toContain("SIM");
    expect(table).toContain("LIVE");
    expect(table.indexOf("2027-02")).toBeLessThan(table.indexOf("2026-12"));
    expect(table).toContain("cum -9.10%"); // 2027-01 live row chained from Dec 2024
    expect(table).toContain("cum -8.20%"); // 2027-02 live row chained: 91.8 / 100 - 1
  });

  it("a stale historical+live track dims live blocks while keeping simulated labels", () => {
    const staleHtml = render(labRaw({ tracks: [DEMO_TRACK] }), momentumRaw(), new Date("2027-04-20T00:00:00Z"));
    const st = trackSlice(staleHtml, "breakout-demo");
    expect(st).toContain('data-track-status="stale"');
    expect(st).toContain("STALE since 2027-04-12"); // 2027-02-26 + 45 days
    expect(st).toContain("SIMULATED BACKTEST — not live paper results");
  });

  it("a track with no points shows the explicit starts-<month> empty state", () => {
    const emptyTrack = { ...DEMO_TRACK, points: [], historicalPoints: [] };
    const h = render(labRaw({ tracks: [emptyTrack] }), momentumRaw(), new Date("2026-12-28T03:00:00Z"));
    const et = trackSlice(h, "breakout-demo");
    expect(et).toContain('data-track-status="empty"');
    expect(et).toContain("Track starts Jan 2027");
    expect(et).toContain("data-empty-state");
    expect(et).toContain("US$10,000");
    expect(et).not.toContain("data-strategy-track-chart");
  });
});
