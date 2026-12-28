// src/lib/paperTrack.ts
// Momentum paper track (M2 vs M4 vs SPY) — Muse-supplied data model, validation,
// derived statistics and freshness verdict (issue #97).
// See docs/momentum-paper-track-data.md.
//
// Sourcing invariant: every monthly point is an atomic cited unit. A point
// without an as-of date, a source citation, valid NAV for all three series,
// holdings (M2: 3 names, M4: all 7 basket names) and a switches count is
// dropped and reported in `issues` — its numbers never reach the view.

export const PAPER_TRACK_SCHEMA_VERSION = 1;

export const PAPER_TRACK_BASKET = [
  "AAPL",
  "MSFT",
  "GOOGL",
  "META",
  "AMD",
  "NVDA",
  "TSM",
] as const;

export const PAPER_TRACK_REFERENCE = "SPY";
export const PAPER_TRACK_STRATEGIES = ["M2", "M4", "SPY"] as const;
export type PaperTrackStrategy = (typeof PAPER_TRACK_STRATEGIES)[number];

export const DEFAULT_STALE_AFTER_DAYS = 45;

// Locked paper-track rules, exactly as validated in PR #94 (issue #93).
// These are fixed constants, not data — Muse supplies only the monthly points.
export const PAPER_TRACK_RULES = {
  basket: PAPER_TRACK_BASKET,
  reference: PAPER_TRACK_REFERENCE,
  baselineDate: "2026-12-31",
  baselineAmount: 10_000,
  currency: "USD",
  indexLevel: 100,
  startMonth: "2027-01",
  costPctPerNameChanged: 0.1,
  initialEntryCost: false,
  lines: [
    "M2: equal-weight top 3 of the 7-name basket by trailing 6-month return; signal at month-end close, hold the following month.",
    "M4: equal-weight all 7 names, monthly rebalance.",
    "Basket: AAPL, MSFT, GOOGL, META, AMD, NVDA, TSM. SPY is a reference series only (not held).",
    "Baseline US$10,000 each at the 31 Dec 2026 month-end close; first holdings month Jan 2027.",
    "Costs 0.10% per name changed; no initial entry cost. Paper track only — no money moved.",
  ],
} as const;

export interface PaperTrackHolding {
  symbol: string;
  return6mPct: number;
}

export interface PaperTrackPoint {
  month: string; // "YYYY-MM"
  asOf: string; // ISO date or timestamp
  source: string; // citation for every number in this point
  nav: Record<PaperTrackStrategy, number>; // USD NAV per US$10,000 baseline
  holdings: { M2: PaperTrackHolding[]; M4: PaperTrackHolding[] };
  switches: { M2: number; M4: number };
}

export interface PaperTrackFile {
  schemaVersion: 1;
  updated: string | null;
  staleAfterDays: number;
  points: PaperTrackPoint[];
  note?: string;
}

export type PaperTrackStatus = "empty" | "fresh" | "stale";

export interface PaperTrackFreshness {
  status: PaperTrackStatus;
  asOf: string | null; // latest point asOf (date part), null when no points
  updated: string | null;
  staleAfterDays: number;
  staleSince: string | null;
  reasons: string[];
}

export interface StrategyStats {
  cumulativeReturnPct: number | null;
  maxDrawdownPct: number | null; // percent, <= 0
  winMonths: number;
  totalMonths: number;
}

export interface PaperTrackStats {
  months: number;
  latestMonth: string | null;
  latestAsOf: string | null;
  latestSource: string | null;
  byStrategy: Record<PaperTrackStrategy, StrategyStats>;
  switches: { M2: number; M4: number };
  latestHoldings: { M2: PaperTrackHolding[]; M4: PaperTrackHolding[] };
}

export interface PaperTrackResponse {
  track: PaperTrackFile | null;
  points: PaperTrackPoint[];
  stats: PaperTrackStats;
  freshness: PaperTrackFreshness;
  issues: string[];
}

export interface IndexPoint {
  month: string;
  asOf: string | null;
  M2: number;
  M4: number;
  SPY: number;
}

export interface MonthlyRow {
  month: string;
  asOf: string;
  source: string;
  monthlyPct: Record<PaperTrackStrategy, number>;
  cumulativePct: Record<PaperTrackStrategy, number>;
}

// ── validation helpers ────────────────────────────────────────────────────────

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isNonNegInt(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0;
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

function isIsoDate(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const s = v.trim();
  if (!/^\d{4}-\d{2}-\d{2}(?:[T ].*)?$/.test(s)) return false;
  return Number.isFinite(Date.parse(s));
}

function isMonth(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
}

function parseHoldings(
  raw: unknown,
  kind: "M2" | "M4",
  label: string,
): { holdings?: PaperTrackHolding[]; issue?: string } {
  const expected = kind === "M2" ? 3 : PAPER_TRACK_BASKET.length;
  if (!Array.isArray(raw)) {
    return { issue: `${label}: holdings.${kind} missing — point hidden` };
  }
  if (raw.length !== expected) {
    return {
      issue: `${label}: holdings.${kind} must list ${expected} names (got ${raw.length}) — point hidden`,
    };
  }
  const basket: readonly string[] = PAPER_TRACK_BASKET;
  const out: PaperTrackHolding[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!isRecord(item) || !isNonEmptyString(item.symbol) || !isFiniteNumber(item.return6mPct)) {
      return {
        issue: `${label}: holdings.${kind} entry needs symbol + finite return6mPct — point hidden`,
      };
    }
    const symbol = item.symbol.trim().toUpperCase();
    if (!basket.includes(symbol)) {
      return { issue: `${label}: holdings.${kind} has non-basket symbol ${symbol} — point hidden` };
    }
    if (seen.has(symbol)) {
      return { issue: `${label}: holdings.${kind} repeats ${symbol} — point hidden` };
    }
    seen.add(symbol);
    out.push({ symbol, return6mPct: item.return6mPct });
  }
  if (kind === "M4" && PAPER_TRACK_BASKET.some((s) => !seen.has(s))) {
    return { issue: `${label}: holdings.M4 must contain all 7 basket names — point hidden` };
  }
  return { holdings: out };
}

function parsePoint(raw: unknown, index: number): { point?: PaperTrackPoint; issues: string[] } {
  const base = `points[${index}]`;
  if (!isRecord(raw)) {
    return { issues: [`${base}: not an object — point hidden`] };
  }
  if (!isMonth(raw.month)) {
    return { issues: [`${base}: invalid month ${JSON.stringify(raw.month)} — point hidden`] };
  }
  const label = `${base} (${raw.month})`;
  const issues: string[] = [];

  if (raw.month < PAPER_TRACK_RULES.startMonth) {
    issues.push(
      `${label}: month predates the ${PAPER_TRACK_RULES.startMonth} start — point hidden`,
    );
  }
  if (!isIsoDate(raw.asOf)) {
    issues.push(`${label}: missing or invalid asOf — point hidden`);
  }
  if (!isNonEmptyString(raw.source)) {
    issues.push(`${label}: missing source citation — point hidden`);
  }

  const nav: Partial<Record<PaperTrackStrategy, number>> = {};
  if (!isRecord(raw.nav)) {
    issues.push(`${label}: nav missing — point hidden`);
  } else {
    for (const s of PAPER_TRACK_STRATEGIES) {
      const v = raw.nav[s];
      if (!isFiniteNumber(v) || v <= 0) {
        issues.push(`${label}: nav.${s} missing or invalid — point hidden`);
      } else {
        nav[s] = v;
      }
    }
  }

  let holdings: { M2: PaperTrackHolding[]; M4: PaperTrackHolding[] } | null = null;
  if (!isRecord(raw.holdings)) {
    issues.push(`${label}: holdings missing — point hidden`);
  } else {
    const m2 = parseHoldings(raw.holdings.M2, "M2", label);
    const m4 = parseHoldings(raw.holdings.M4, "M4", label);
    if (m2.issue) issues.push(m2.issue);
    if (m4.issue) issues.push(m4.issue);
    if (m2.holdings && m4.holdings) holdings = { M2: m2.holdings, M4: m4.holdings };
  }

  let switches: { M2: number; M4: number } | null = null;
  if (!isRecord(raw.switches)) {
    issues.push(`${label}: switches missing — point hidden`);
  } else if (!isNonNegInt(raw.switches.M2) || !isNonNegInt(raw.switches.M4)) {
    issues.push(`${label}: switches.M2/M4 must be non-negative integers — point hidden`);
  } else {
    switches = { M2: raw.switches.M2, M4: raw.switches.M4 };
  }

  if (issues.length > 0 || !holdings || !switches) {
    return { issues };
  }

  return {
    issues: [],
    point: {
      month: raw.month,
      asOf: (raw.asOf as string).trim(),
      source: (raw.source as string).trim(),
      nav: { M2: nav.M2!, M4: nav.M4!, SPY: nav.SPY! },
      holdings,
      switches,
    },
  };
}

function emptyFile(staleAfterDays = DEFAULT_STALE_AFTER_DAYS, updated: string | null = null): PaperTrackFile {
  return { schemaVersion: 1, updated, staleAfterDays, points: [] };
}

export function parsePaperTrackFile(raw: unknown): { file: PaperTrackFile; issues: string[] } {
  const issues: string[] = [];
  if (!isRecord(raw)) {
    return { file: emptyFile(), issues: ["momentum_paper_track.json is not an object — no data rendered"] };
  }
  if (raw.schemaVersion !== PAPER_TRACK_SCHEMA_VERSION) {
    return {
      file: emptyFile(),
      issues: [
        `schemaVersion must be ${PAPER_TRACK_SCHEMA_VERSION} (got ${JSON.stringify(raw.schemaVersion)}) — no data rendered`,
      ],
    };
  }

  let updated: string | null = null;
  if (raw.updated !== undefined && raw.updated !== null) {
    if (isIsoDate(raw.updated)) updated = raw.updated.trim();
    else issues.push("updated is not a valid ISO date — ignored");
  }

  let staleAfterDays = DEFAULT_STALE_AFTER_DAYS;
  if (raw.staleAfterDays !== undefined) {
    if (isFiniteNumber(raw.staleAfterDays) && raw.staleAfterDays > 0) {
      staleAfterDays = raw.staleAfterDays;
    } else {
      issues.push(
        `staleAfterDays must be a positive number — using default ${DEFAULT_STALE_AFTER_DAYS}`,
      );
    }
  }

  const points: PaperTrackPoint[] = [];
  if (!Array.isArray(raw.points)) {
    issues.push("points must be an array — no data rendered");
  } else {
    const seenMonths = new Set<string>();
    raw.points.forEach((rp, i) => {
      const parsed = parsePoint(rp, i);
      issues.push(...parsed.issues);
      if (!parsed.point) return;
      if (seenMonths.has(parsed.point.month)) {
        issues.push(`points[${i}] (${parsed.point.month}): duplicate month — point hidden`);
        return;
      }
      seenMonths.add(parsed.point.month);
      points.push(parsed.point);
    });
  }
  points.sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));

  const file: PaperTrackFile = {
    schemaVersion: 1,
    updated,
    staleAfterDays,
    points,
  };
  if (isNonEmptyString(raw.note)) file.note = raw.note.trim();
  return { file, issues };
}

// ── derived series & statistics ───────────────────────────────────────────────

function baselineMonth(): string {
  return PAPER_TRACK_RULES.baselineDate.slice(0, 7);
}

/** Index series: baseline = 100, each monthly point = nav / baselineAmount * 100. */
export function buildIndexSeries(points: PaperTrackPoint[]): IndexPoint[] {
  const { baselineAmount, indexLevel, baselineDate } = PAPER_TRACK_RULES;
  const series: IndexPoint[] = [
    {
      month: baselineMonth(),
      asOf: baselineDate,
      M2: indexLevel,
      M4: indexLevel,
      SPY: indexLevel,
    },
  ];
  for (const p of points) {
    series.push({
      month: p.month,
      asOf: p.asOf.slice(0, 10),
      M2: (p.nav.M2 / baselineAmount) * indexLevel,
      M4: (p.nav.M4 / baselineAmount) * indexLevel,
      SPY: (p.nav.SPY / baselineAmount) * indexLevel,
    });
  }
  return series;
}

/** Monthly return (vs prior month-end; baseline for the first month) + cumulative. */
export function buildMonthlyRows(points: PaperTrackPoint[]): MonthlyRow[] {
  const amount = PAPER_TRACK_RULES.baselineAmount;
  const rows: MonthlyRow[] = [];
  let prev: Record<PaperTrackStrategy, number> = { M2: amount, M4: amount, SPY: amount };
  for (const p of points) {
    const monthlyPct = { M2: 0, M4: 0, SPY: 0 };
    const cumulativePct = { M2: 0, M4: 0, SPY: 0 };
    for (const s of PAPER_TRACK_STRATEGIES) {
      monthlyPct[s] = (p.nav[s] / prev[s] - 1) * 100;
      cumulativePct[s] = (p.nav[s] / amount - 1) * 100;
    }
    rows.push({
      month: p.month,
      asOf: p.asOf.slice(0, 10),
      source: p.source,
      monthlyPct,
      cumulativePct,
    });
    prev = { M2: p.nav.M2, M4: p.nav.M4, SPY: p.nav.SPY };
  }
  return rows;
}

function emptyStrategyStats(): StrategyStats {
  return { cumulativeReturnPct: null, maxDrawdownPct: null, winMonths: 0, totalMonths: 0 };
}

export function deriveStats(points: PaperTrackPoint[]): PaperTrackStats {
  const byStrategy: Record<PaperTrackStrategy, StrategyStats> = {
    M2: emptyStrategyStats(),
    M4: emptyStrategyStats(),
    SPY: emptyStrategyStats(),
  };
  const rows = buildMonthlyRows(points);
  const last = points[points.length - 1];

  for (const s of PAPER_TRACK_STRATEGIES) {
    const st = byStrategy[s];
    st.totalMonths = points.length;
    if (points.length === 0) continue;
    st.winMonths = rows.filter((r) => r.monthlyPct[s] > 0).length;
    st.cumulativeReturnPct = rows[rows.length - 1].cumulativePct[s];
    // Max drawdown on NAV, starting from the baseline as initial peak.
    let peak: number = PAPER_TRACK_RULES.baselineAmount;
    let mdd = 0;
    for (const p of points) {
      const nav = p.nav[s];
      if (nav > peak) peak = nav;
      const dd = nav / peak - 1;
      if (dd < mdd) mdd = dd;
    }
    st.maxDrawdownPct = mdd * 100;
  }

  return {
    months: points.length,
    latestMonth: last?.month ?? null,
    latestAsOf: last ? last.asOf.slice(0, 10) : null,
    latestSource: last?.source ?? null,
    byStrategy,
    switches: {
      M2: points.reduce((acc, p) => acc + p.switches.M2, 0),
      M4: points.reduce((acc, p) => acc + p.switches.M4, 0),
    },
    latestHoldings: last
      ? { M2: last.holdings.M2, M4: last.holdings.M4 }
      : { M2: [], M4: [] },
  };
}

// ── freshness ─────────────────────────────────────────────────────────────────

function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function deriveFreshness(
  points: PaperTrackPoint[],
  opts: { updated?: string | null; staleAfterDays?: number; now?: Date } = {},
): PaperTrackFreshness {
  const now = opts.now ?? new Date();
  const staleAfterDays = opts.staleAfterDays ?? DEFAULT_STALE_AFTER_DAYS;
  const updated = opts.updated ?? null;
  const today = now.toISOString().slice(0, 10);

  if (points.length === 0) {
    // Before the baseline the empty state is expected, not stale. Once
    // baseline + staleAfterDays passes with still no point, say so explicitly.
    const deadline = addDays(PAPER_TRACK_RULES.baselineDate, staleAfterDays);
    if (today > deadline) {
      return {
        status: "stale",
        asOf: null,
        updated,
        staleAfterDays,
        staleSince: deadline,
        reasons: [
          `no monthly point received since the ${PAPER_TRACK_RULES.baselineDate} baseline (expected the first point after Jan 2027 month-end)`,
        ],
      };
    }
    return {
      status: "empty",
      asOf: null,
      updated,
      staleAfterDays,
      staleSince: null,
      reasons: [],
    };
  }

  const latest = points[points.length - 1];
  const asOf = latest.asOf.slice(0, 10);
  const staleSince = addDays(asOf, staleAfterDays);
  if (today > staleSince) {
    return {
      status: "stale",
      asOf,
      updated,
      staleAfterDays,
      staleSince,
      reasons: [`latest monthly point is dated ${asOf} — older than ${staleAfterDays} days`],
    };
  }
  return {
    status: "fresh",
    asOf,
    updated,
    staleAfterDays,
    staleSince: null,
    reasons: [],
  };
}

// ── formatting ────────────────────────────────────────────────────────────────

export function formatPct(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return `${v > 0 ? "+" : ""}${v.toFixed(digits)}%`;
}

export function formatIndex(v: number, digits = 2): string {
  return v.toFixed(digits);
}

export function formatUsd(v: number): string {
  return `US$${v.toLocaleString("en-US")}`;
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2027-01" → "Jan 27"; invalid input returned unchanged. */
export function shortMonth(month: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return month;
  const idx = Number(m[2]) - 1;
  if (idx < 0 || idx > 11) return month;
  return `${MONTH_NAMES[idx]} ${m[1].slice(2)}`;
}
