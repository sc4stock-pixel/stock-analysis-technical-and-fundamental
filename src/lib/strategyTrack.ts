// src/lib/strategyTrack.ts
// Generalized paper-track engine (issue #103). One approved strategy track is
// a set of named series (e.g. M2 / M4 / SPY) over Muse-supplied monthly points.
// The momentum M2 vs M4 track (issues #97/#99) is adapted into this shape from
// momentum_paper_track.json; future approved strategies get their own track
// entry in strategy_lab.json. See docs/strategy-lab-data.md.
//
// Sourcing invariant: every monthly point is an atomic cited unit — its `asOf`
// and `source` cover every number inside it. A point without an as-of date, a
// source citation or valid NAV for every series is dropped and reported in
// `issues`; its numbers never reach the view.
//
// Nothing here computes holdings or NAV from prices, and nothing invents a
// candidate, a point or a figure: Muse supplies all data.

export const TRACK_SCHEMA_VERSION = 1;
export const DEFAULT_TRACK_STALE_AFTER_DAYS = 45;

export type TrackSegment = "historical" | "live";
export type TrackSeriesRole = "strategy" | "reference";

export interface TrackSeriesDef {
  /** Series key referenced by nav / holdings / switches maps, e.g. "M2". */
  key: string;
  /** Human label shown in legend, cards and tables. */
  label: string;
  /** "strategy" = tracked strategy; "reference" = benchmark, never held. */
  role: TrackSeriesRole;
}

export interface TrackRules {
  /** Locked rules text, shown verbatim in the "Track rules" panel. */
  lines: string[];
  /** Live baseline date (ISO), e.g. "2026-12-31". */
  baselineDate: string;
  /** Live baseline amount in `currency`, e.g. 10000. */
  baselineAmount: number;
  /** Currency code for displayed amounts, e.g. "USD". */
  currency: string;
  /** Index level at the baseline, e.g. 100. */
  indexLevel: number;
  /** First live paper month, "YYYY-MM". */
  liveStartMonth: string;
}

export interface TrackHistoricalDef {
  baselineDate: string;
  baselineMonth: string;
  startMonth: string;
  endMonth: string;
  baselineAmount: number;
  indexLevel: number;
}

export interface TrackHolding {
  symbol: string;
  /** Optional weight in percent, when supplied. */
  weightPct?: number;
  /** Optional trailing 6-month return in percent, when supplied. */
  return6mPct?: number;
}

/** One Muse-supplied monthly point (live or simulated backtest). */
export interface TrackPoint {
  month: string; // "YYYY-MM"
  asOf: string; // ISO date or timestamp
  source: string; // citation covering every number in this point
  nav: Record<string, number>; // one positive finite NAV per series key
  holdings?: Record<string, TrackHolding[]>; // optional; validated when supplied
  switches?: Record<string, number>; // optional; strategy series keys, non-negative integers
}

export interface TrackDefinition {
  id: string; // lowercase slug, unique within the lab
  name: string;
  summary: string | null;
  series: TrackSeriesDef[];
  rules: TrackRules;
  historical: TrackHistoricalDef | null;
  staleAfterDays: number;
  updated: string | null;
  points: TrackPoint[]; // live paper months
  historicalPoints: TrackPoint[]; // simulated backtest months
  note: string | null;
}

export interface SeriesStats {
  cumulativeReturnPct: number | null;
  maxDrawdownPct: number | null; // percent, <= 0
  winMonths: number;
  totalMonths: number;
}

/** Statistics for one scope of a track (a set of months with one baseline). */
export interface TrackScopeStats {
  months: number; // denominator for win months / cumulative scope
  bySeries: Record<string, SeriesStats>;
  switches: Record<string, number> | null; // null when any month in scope lacks switches
}

export interface TrackStats {
  months: number; // live paper months
  latestMonth: string | null;
  latestAsOf: string | null;
  latestSource: string | null;
  bySeries: Record<string, SeriesStats>; // live-paper stats (same object as sinceLiveStart.bySeries)
  switches: Record<string, number> | null; // live switches; null when any live month lacks them
  latestHoldings: Record<string, TrackHolding[]>;
  historicalMonths: number;
  liveMonths: number;
  /** Chained stats since the start baseline (simulated + live, no reset at live start). */
  sinceStart: TrackScopeStats;
  /** Live-paper-only stats since the live baseline. */
  sinceLiveStart: TrackScopeStats;
}

/** One point of the continuous, chained index series (index level at the baseline). */
export interface TrackSeriesPoint {
  month: string;
  asOf: string | null;
  segment: TrackSegment;
  baseline: boolean; // the index-level start point
  anchor: boolean; // carried-forward handoff month — derived, not a supplied data month
  values: Record<string, number>;
}

export interface TrackSeriesData {
  points: TrackSeriesPoint[]; // continuous, oldest → newest, no reset at live start
  handoffIndex: number | null; // index of the last historical/anchor point where live begins
  handoffLevel: Record<string, number> | null;
  historicalMonths: number;
  liveMonths: number;
  hasHistorical: boolean;
  hasLive: boolean;
  indexedFrom: string; // baseline date the index is anchored to
}

export interface TrackMonthlyRow {
  month: string;
  asOf: string;
  source: string;
  segment: TrackSegment;
  monthlyPct: Record<string, number>;
  cumulativePct: Record<string, number>;
  switches: Record<string, number> | null;
}

export type TrackFreshnessStatus = "empty" | "fresh" | "stale";

export interface TrackFreshness {
  status: TrackFreshnessStatus;
  asOf: string | null;
  updated: string | null;
  staleAfterDays: number;
  staleSince: string | null;
  reasons: string[];
}

// ── validation helpers ────────────────────────────────────────────────────────

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isPositiveNumber(v: unknown): v is number {
  return isFiniteNumber(v) && v > 0;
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

function isSlug(v: unknown): v is string {
  return typeof v === "string" && /^[a-z0-9][a-z0-9-]*$/.test(v);
}

export { isRecord, isFiniteNumber, isPositiveNumber, isNonNegInt, isNonEmptyString, isIsoDate, isMonth, isSlug };

function parseSeriesDefs(raw: unknown, L: string): { series?: TrackSeriesDef[]; issues: string[] } {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { issues: [`${L}: series must be a non-empty array`] };
  }
  const out: TrackSeriesDef[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < raw.length; i++) {
    const s = raw[i];
    if (
      !isRecord(s) ||
      !isNonEmptyString(s.key) ||
      !isNonEmptyString(s.label) ||
      (s.role !== "strategy" && s.role !== "reference")
    ) {
      return {
        issues: [`${L}: series[${i}] needs key, label and role "strategy" | "reference"`],
      };
    }
    const key = s.key.trim();
    if (/\s/.test(key)) {
      return { issues: [`${L}: series[${i}] key must not contain whitespace`] };
    }
    if (seen.has(key)) {
      return { issues: [`${L}: series key ${key} is duplicated`] };
    }
    seen.add(key);
    out.push({ key, label: s.label.trim(), role: s.role });
  }
  if (!out.some((s) => s.role === "strategy")) {
    return { issues: [`${L}: series needs at least one "strategy" entry`] };
  }
  return { series: out, issues: [] };
}

function parseRules(raw: unknown, L: string): { rules?: TrackRules; issues: string[] } {
  if (!isRecord(raw)) return { issues: [`${L}: rules missing`] };
  const issues: string[] = [];
  const lines: string[] = [];
  if (!Array.isArray(raw.lines)) {
    issues.push(`${L}: rules.lines must be an array of strings`);
  } else {
    for (const l of raw.lines) {
      if (isNonEmptyString(l)) lines.push(l.trim());
    }
  }
  if (!isIsoDate(raw.baselineDate)) issues.push(`${L}: rules.baselineDate must be an ISO date`);
  if (!isPositiveNumber(raw.baselineAmount)) {
    issues.push(`${L}: rules.baselineAmount must be a positive number`);
  }
  if (!isNonEmptyString(raw.currency)) issues.push(`${L}: rules.currency must be a non-empty string`);
  if (!isPositiveNumber(raw.indexLevel)) {
    issues.push(`${L}: rules.indexLevel must be a positive number`);
  }
  if (!isMonth(raw.liveStartMonth)) issues.push(`${L}: rules.liveStartMonth must be YYYY-MM`);
  if (issues.length > 0) return { issues };
  const baselineDate = (raw.baselineDate as string).trim();
  const liveStartMonth = raw.liveStartMonth as string;
  if (baselineDate.slice(0, 7) >= liveStartMonth) {
    return {
      issues: [`${L}: rules.baselineDate month must precede rules.liveStartMonth (${liveStartMonth})`],
    };
  }
  return {
    issues: [],
    rules: {
      lines,
      baselineDate,
      baselineAmount: raw.baselineAmount as number,
      currency: (raw.currency as string).trim(),
      indexLevel: raw.indexLevel as number,
      liveStartMonth,
    },
  };
}

function parseHistoricalDef(
  raw: unknown,
  rules: TrackRules,
  L: string,
): { historical: TrackHistoricalDef | null; issues: string[] } {
  if (raw === undefined || raw === null) return { historical: null, issues: [] };
  if (!isRecord(raw)) return { historical: null, issues: [`${L}: historical must be an object or null`] };
  const issues: string[] = [];
  if (!isIsoDate(raw.baselineDate)) issues.push(`${L}: historical.baselineDate must be an ISO date`);
  if (!isMonth(raw.baselineMonth)) issues.push(`${L}: historical.baselineMonth must be YYYY-MM`);
  if (!isMonth(raw.startMonth)) issues.push(`${L}: historical.startMonth must be YYYY-MM`);
  if (!isMonth(raw.endMonth)) issues.push(`${L}: historical.endMonth must be YYYY-MM`);
  if (!isPositiveNumber(raw.baselineAmount)) {
    issues.push(`${L}: historical.baselineAmount must be a positive number`);
  }
  if (!isPositiveNumber(raw.indexLevel)) {
    issues.push(`${L}: historical.indexLevel must be a positive number`);
  }
  if (issues.length > 0) return { historical: null, issues };
  const baselineDate = (raw.baselineDate as string).trim();
  const baselineMonth = raw.baselineMonth as string;
  const startMonth = raw.startMonth as string;
  const endMonth = raw.endMonth as string;
  if (baselineDate.slice(0, 7) !== baselineMonth) {
    issues.push(`${L}: historical.baselineDate month must equal historical.baselineMonth (${baselineMonth})`);
  }
  if (baselineMonth >= startMonth) {
    issues.push(`${L}: historical.baselineMonth must precede historical.startMonth (${startMonth})`);
  }
  if (startMonth > endMonth) {
    issues.push(`${L}: historical.startMonth must not be after historical.endMonth (${endMonth})`);
  }
  if (endMonth >= rules.liveStartMonth) {
    issues.push(`${L}: historical.endMonth must precede rules.liveStartMonth (${rules.liveStartMonth})`);
  }
  if (issues.length > 0) return { historical: null, issues };
  return {
    historical: {
      baselineDate,
      baselineMonth,
      startMonth,
      endMonth,
      baselineAmount: raw.baselineAmount as number,
      indexLevel: raw.indexLevel as number,
    },
    issues: [],
  };
}

function parseHoldingsMap(
  raw: unknown,
  series: TrackSeriesDef[],
  label: string,
): { holdings?: Record<string, TrackHolding[]>; issue?: string } {
  if (!isRecord(raw)) return { issue: `${label}: holdings must be an object — point hidden` };
  const keys = series.map((s) => s.key);
  const out: Record<string, TrackHolding[]> = {};
  const entries = Object.entries(raw);
  if (entries.length === 0) {
    return { issue: `${label}: holdings must list at least one series key — point hidden` };
  }
  for (const [k, v] of entries) {
    if (!keys.includes(k)) {
      return { issue: `${label}: holdings.${k} is not a series key — point hidden` };
    }
    if (!Array.isArray(v) || v.length === 0) {
      return { issue: `${label}: holdings.${k} must be a non-empty array — point hidden` };
    }
    const list: TrackHolding[] = [];
    const seen = new Set<string>();
    for (const item of v) {
      if (!isRecord(item) || !isNonEmptyString(item.symbol)) {
        return { issue: `${label}: holdings.${k} entry needs a symbol — point hidden` };
      }
      const symbol = item.symbol.trim().toUpperCase();
      if (seen.has(symbol)) {
        return { issue: `${label}: holdings.${k} repeats ${symbol} — point hidden` };
      }
      seen.add(symbol);
      const h: TrackHolding = { symbol };
      if (item.weightPct !== undefined && item.weightPct !== null) {
        if (!isFiniteNumber(item.weightPct)) {
          return { issue: `${label}: holdings.${k} ${symbol} weightPct must be a finite number — point hidden` };
        }
        h.weightPct = item.weightPct;
      }
      if (item.return6mPct !== undefined && item.return6mPct !== null) {
        if (!isFiniteNumber(item.return6mPct)) {
          return { issue: `${label}: holdings.${k} ${symbol} return6mPct must be a finite number — point hidden` };
        }
        h.return6mPct = item.return6mPct;
      }
      list.push(h);
    }
    out[k] = list;
  }
  return { holdings: out };
}

function parseSwitchesMap(
  raw: unknown,
  series: TrackSeriesDef[],
  label: string,
): { switches?: Record<string, number>; issue?: string } {
  if (!isRecord(raw)) return { issue: `${label}: switches must be an object — point hidden` };
  const keys = series.map((s) => s.key);
  const strategyKeys = series.filter((s) => s.role === "strategy").map((s) => s.key);
  for (const k of Object.keys(raw)) {
    if (!keys.includes(k)) {
      return { issue: `${label}: switches.${k} is not a series key — point hidden` };
    }
  }
  const out: Record<string, number> = {};
  for (const k of strategyKeys) {
    if (!isNonNegInt(raw[k])) {
      return { issue: `${label}: switches.${k} must be a non-negative integer — point hidden` };
    }
    out[k] = raw[k] as number;
  }
  return { switches: out };
}

function parseTrackPoint(
  raw: unknown,
  index: number,
  segment: TrackSegment,
  series: TrackSeriesDef[],
  rules: TrackRules,
  historical: TrackHistoricalDef | null,
  label: string,
): { point?: TrackPoint; issues: string[] } {
  const base = `${label}[${index}]`;
  if (!isRecord(raw)) return { issues: [`${base}: not an object — point hidden`] };
  if (!isMonth(raw.month)) {
    return { issues: [`${base}: invalid month ${JSON.stringify(raw.month)} — point hidden`] };
  }
  const lbl = `${base} (${raw.month})`;
  const issues: string[] = [];

  if (segment === "live") {
    if (raw.month < rules.liveStartMonth) {
      issues.push(`${lbl}: month predates the ${rules.liveStartMonth} live start — point hidden`);
    }
  } else if (historical) {
    if (raw.month < historical.startMonth || raw.month > historical.endMonth) {
      issues.push(
        `${lbl}: month outside the ${historical.startMonth}..${historical.endMonth} historical range — point hidden`,
      );
    }
  }
  if (!isIsoDate(raw.asOf)) issues.push(`${lbl}: missing or invalid asOf — point hidden`);
  if (!isNonEmptyString(raw.source)) issues.push(`${lbl}: missing source citation — point hidden`);

  const nav: Record<string, number> = {};
  if (!isRecord(raw.nav)) {
    issues.push(`${lbl}: nav missing — point hidden`);
  } else {
    for (const s of series) {
      const v = raw.nav[s.key];
      if (!isFiniteNumber(v) || v <= 0) {
        issues.push(`${lbl}: nav.${s.key} missing or invalid — point hidden`);
      } else {
        nav[s.key] = v;
      }
    }
  }

  let holdings: Record<string, TrackHolding[]> | undefined;
  if (raw.holdings !== undefined && raw.holdings !== null) {
    const parsed = parseHoldingsMap(raw.holdings, series, lbl);
    if (parsed.issue) issues.push(parsed.issue);
    else holdings = parsed.holdings;
  }

  let switches: Record<string, number> | undefined;
  if (raw.switches !== undefined && raw.switches !== null) {
    const parsed = parseSwitchesMap(raw.switches, series, lbl);
    if (parsed.issue) issues.push(parsed.issue);
    else switches = parsed.switches;
  }

  if (issues.length > 0) return { issues };

  const point: TrackPoint = {
    month: raw.month,
    asOf: (raw.asOf as string).trim(),
    source: (raw.source as string).trim(),
    nav,
  };
  if (holdings) point.holdings = holdings;
  if (switches) point.switches = switches;
  return { issues: [], point };
}

/**
 * Parse + validate one track definition (as supplied by Muse in
 * strategy_lab.json, or built by the momentum adapter).
 *
 * Definition-level errors (id, name, series, rules, historical) hide the whole
 * track. Point-level errors hide only that point; the track still renders with
 * the remaining cited points and the issues are reported on the track card.
 */
export function parseTrackDefinition(
  raw: unknown,
  opts: { defaultStaleAfterDays?: number; label?: string } = {},
): { track: TrackDefinition | null; issues: string[] } {
  const defaultStaleAfterDays = opts.defaultStaleAfterDays ?? DEFAULT_TRACK_STALE_AFTER_DAYS;
  const idPart = isRecord(raw) && isNonEmptyString(raw.id) ? ` (${raw.id.trim()})` : "";
  const L = `${opts.label ?? "track"}${idPart}`;
  const issues: string[] = [];
  const fatal: string[] = [];

  if (!isRecord(raw)) {
    return { track: null, issues: [`${L}: track definition is not an object — track hidden`] };
  }

  const id = isSlug(raw.id) ? raw.id : null;
  if (!id) fatal.push(`invalid id ${JSON.stringify(raw.id)} (lowercase slug required)`);
  const name = isNonEmptyString(raw.name) ? raw.name.trim() : null;
  if (!name) fatal.push("name must be a non-empty string");

  const seriesParsed = parseSeriesDefs(raw.series, L);
  if (!seriesParsed.series) fatal.push(...seriesParsed.issues.map((i) => i.slice(L.length + 2)));

  const rulesParsed = parseRules(raw.rules, L);
  if (!rulesParsed.rules) fatal.push(...rulesParsed.issues.map((i) => i.slice(L.length + 2)));

  let historical: TrackHistoricalDef | null = null;
  if (rulesParsed.rules) {
    const histParsed = parseHistoricalDef(raw.historical, rulesParsed.rules, L);
    if (histParsed.issues.length > 0) fatal.push(...histParsed.issues.map((i) => i.slice(L.length + 2)));
    historical = histParsed.historical;
  } else if (raw.historical !== undefined && raw.historical !== null) {
    // rules already failed; no need to add noise about historical
    historical = null;
  }

  if (fatal.length > 0) {
    return {
      track: null,
      issues: [...issues, ...fatal.map((f) => `${L}: ${f} — track hidden`)],
    };
  }

  const series = seriesParsed.series!;
  const rules = rulesParsed.rules!;

  let updated: string | null = null;
  if (raw.updated !== undefined && raw.updated !== null) {
    if (isIsoDate(raw.updated)) updated = raw.updated.trim();
    else issues.push(`${L}: updated is not a valid ISO date — ignored`);
  }

  let staleAfterDays = defaultStaleAfterDays;
  if (raw.staleAfterDays !== undefined) {
    if (isPositiveNumber(raw.staleAfterDays)) staleAfterDays = raw.staleAfterDays;
    else issues.push(`${L}: staleAfterDays must be a positive number — using default ${defaultStaleAfterDays}`);
  }

  const points: TrackPoint[] = [];
  if (!Array.isArray(raw.points)) {
    issues.push(`${L}: points must be an array — no live points rendered`);
  } else {
    const seenMonths = new Set<string>();
    raw.points.forEach((rp, i) => {
      const parsed = parseTrackPoint(rp, i, "live", series, rules, historical, `${L} points`);
      issues.push(...parsed.issues);
      if (!parsed.point) return;
      if (seenMonths.has(parsed.point.month)) {
        issues.push(`${L}: points[${i}] (${parsed.point.month}): duplicate month — point hidden`);
        return;
      }
      seenMonths.add(parsed.point.month);
      points.push(parsed.point);
    });
  }
  points.sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));

  const historicalPoints: TrackPoint[] = [];
  if (raw.historicalPoints !== undefined && raw.historicalPoints !== null) {
    if (!Array.isArray(raw.historicalPoints)) {
      issues.push(`${L}: historicalPoints must be an array — no historical data rendered`);
    } else if (!historical) {
      if (raw.historicalPoints.length > 0) {
        issues.push(`${L}: historicalPoints supplied without a historical definition — historical points hidden`);
      }
    } else {
      const seenHistMonths = new Set<string>();
      raw.historicalPoints.forEach((rp, i) => {
        const parsed = parseTrackPoint(rp, i, "historical", series, rules, historical, `${L} historicalPoints`);
        issues.push(...parsed.issues);
        if (!parsed.point) return;
        if (seenHistMonths.has(parsed.point.month)) {
          issues.push(`${L}: historicalPoints[${i}] (${parsed.point.month}): duplicate month — point hidden`);
          return;
        }
        seenHistMonths.add(parsed.point.month);
        historicalPoints.push(parsed.point);
      });
      historicalPoints.sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));
    }
  }

  const track: TrackDefinition = {
    id: id!,
    name: name!,
    summary: isNonEmptyString(raw.summary) ? raw.summary.trim() : null,
    series,
    rules,
    historical,
    staleAfterDays,
    updated,
    points,
    historicalPoints,
    note: isNonEmptyString(raw.note) ? raw.note.trim() : null,
  };
  return { track, issues };
}

// ── derived series & statistics ───────────────────────────────────────────────

export function seriesKeys(track: Pick<TrackDefinition, "series">): string[] {
  return track.series.map((s) => s.key);
}

export function strategySeriesKeys(track: Pick<TrackDefinition, "series">): string[] {
  return track.series.filter((s) => s.role === "strategy").map((s) => s.key);
}

function emptySeriesStats(): SeriesStats {
  return { cumulativeReturnPct: null, maxDrawdownPct: null, winMonths: 0, totalMonths: 0 };
}

/**
 * Continuous, chained index series across both segments.
 *
 * - With historical points: starts at historical.baselineMonth = historical.indexLevel,
 *   each historical point = nav / historical.baselineAmount × historical.indexLevel,
 *   then live points are chained onto the handoff level (last historical point,
 *   or the historical.endMonth anchor carried forward when the last historical
 *   month is earlier): live level = handoff × live nav / rules.baselineAmount.
 *   No reset at the live start.
 * - Without historical points: live baseline month = rules.indexLevel, then
 *   live nav / rules.baselineAmount × rules.indexLevel.
 */
export function buildTrackSeries(
  track: TrackDefinition,
  historical: TrackPoint[] = track.historicalPoints,
  live: TrackPoint[] = track.points,
): TrackSeriesData {
  const keys = seriesKeys(track);
  const { rules } = track;
  const hdef = track.historical;
  const hasHistorical = historical.length > 0 && hdef !== null;
  const hasLive = live.length > 0;
  const points: TrackSeriesPoint[] = [];
  let handoffIndex: number | null = null;
  let handoffLevel: Record<string, number> | null = null;
  let indexedFrom = rules.baselineDate;

  const levelFor = (nav: Record<string, number>, amount: number, level: number) => {
    const out: Record<string, number> = {};
    for (const k of keys) out[k] = (nav[k] / amount) * level;
    return out;
  };

  if (hasHistorical && hdef) {
    indexedFrom = hdef.baselineDate;
    const base: Record<string, number> = {};
    for (const k of keys) base[k] = hdef.indexLevel;
    points.push({
      month: hdef.baselineMonth,
      asOf: hdef.baselineDate,
      segment: "historical",
      baseline: true,
      anchor: false,
      values: base,
    });
    for (const p of historical) {
      points.push({
        month: p.month,
        asOf: p.asOf.slice(0, 10),
        segment: "historical",
        baseline: false,
        anchor: false,
        values: levelFor(p.nav, hdef.baselineAmount, hdef.indexLevel),
      });
    }
    const last = points[points.length - 1];
    handoffLevel = { ...last.values };
    handoffIndex = points.length - 1;
    if (hasLive) {
      if (last.month !== hdef.endMonth) {
        // Carry the last historical level forward to the live-baseline month.
        // Derived handoff anchor — not a supplied data month, no return is
        // invented for it, and it never appears as a monthly table row.
        points.push({
          month: hdef.endMonth,
          asOf: null,
          segment: "historical",
          baseline: false,
          anchor: true,
          values: { ...handoffLevel },
        });
        handoffIndex = points.length - 1;
      }
      for (const p of live) {
        const v: Record<string, number> = {};
        for (const k of keys) v[k] = handoffLevel[k] * (p.nav[k] / rules.baselineAmount);
        points.push({
          month: p.month,
          asOf: p.asOf.slice(0, 10),
          segment: "live",
          baseline: false,
          anchor: false,
          values: v,
        });
      }
    }
  } else if (hasLive) {
    indexedFrom = rules.baselineDate;
    const base: Record<string, number> = {};
    for (const k of keys) base[k] = rules.indexLevel;
    points.push({
      month: rules.baselineDate.slice(0, 7),
      asOf: rules.baselineDate,
      segment: "live",
      baseline: true,
      anchor: false,
      values: base,
    });
    handoffIndex = 0;
    handoffLevel = { ...base };
    for (const p of live) {
      points.push({
        month: p.month,
        asOf: p.asOf.slice(0, 10),
        segment: "live",
        baseline: false,
        anchor: false,
        values: levelFor(p.nav, rules.baselineAmount, rules.indexLevel),
      });
    }
  }

  return {
    points,
    handoffIndex,
    handoffLevel,
    historicalMonths: historical.length,
    liveMonths: live.length,
    hasHistorical,
    hasLive,
    indexedFrom,
  };
}

/**
 * Monthly + cumulative rows across both segments (oldest first). Cumulative is
 * measured on the chained series against the start baseline; the handoff anchor
 * is not a row. Monthly = vs the prior month-end (baseline level for the first
 * month of each segment).
 */
export function buildTrackMonthlyRows(
  track: TrackDefinition,
  historical: TrackPoint[] = track.historicalPoints,
  live: TrackPoint[] = track.points,
): TrackMonthlyRow[] {
  const keys = seriesKeys(track);
  const series = buildTrackSeries(track, historical, live);
  const levelByMonth = new Map<string, Record<string, number>>();
  for (const sp of series.points) levelByMonth.set(sp.month, sp.values);
  const baselineLevel =
    series.hasHistorical && track.historical ? track.historical.indexLevel : track.rules.indexLevel;

  const rows: TrackMonthlyRow[] = [];
  const prev: Record<string, number> = {};
  for (const k of keys) prev[k] = baselineLevel;

  const pushRow = (p: TrackPoint, segment: TrackSegment) => {
    const lvl = levelByMonth.get(p.month);
    if (!lvl) return;
    const monthlyPct: Record<string, number> = {};
    const cumulativePct: Record<string, number> = {};
    for (const k of keys) {
      monthlyPct[k] = (lvl[k] / prev[k] - 1) * 100;
      cumulativePct[k] = (lvl[k] / baselineLevel - 1) * 100;
      prev[k] = lvl[k];
    }
    rows.push({
      month: p.month,
      asOf: p.asOf.slice(0, 10),
      source: p.source,
      segment,
      monthlyPct,
      cumulativePct,
      switches: p.switches ?? null,
    });
  };

  for (const p of historical) pushRow(p, "historical");
  for (const p of live) pushRow(p, "live");
  return rows;
}

function scopeStatsFromRows(
  keys: string[],
  switchKeys: string[],
  rows: TrackMonthlyRow[],
  levels: Record<string, number>[],
  baselineLevel: number,
): TrackScopeStats {
  const bySeries: Record<string, SeriesStats> = {};
  for (const k of keys) bySeries[k] = emptySeriesStats();

  for (const k of keys) {
    const st = bySeries[k];
    st.totalMonths = rows.length;
    if (rows.length === 0) continue;
    st.winMonths = rows.filter((r) => r.monthlyPct[k] > 0).length;
    st.cumulativeReturnPct = rows[rows.length - 1].cumulativePct[k];
    let peak = baselineLevel;
    let mdd = 0;
    for (const lvl of levels) {
      const v = lvl[k];
      if (v > peak) peak = v;
      const dd = v / peak - 1;
      if (dd < mdd) mdd = dd;
    }
    st.maxDrawdownPct = mdd * 100;
  }

  let switches: Record<string, number> | null = null;
  if (rows.length > 0 && rows.every((r) => r.switches !== null)) {
    switches = {};
    for (const k of switchKeys) {
      switches[k] = rows.reduce((acc, r) => acc + (r.switches?.[k] ?? 0), 0);
    }
  }
  return { months: rows.length, bySeries, switches };
}

export function deriveTrackStats(
  track: TrackDefinition,
  historical: TrackPoint[] = track.historicalPoints,
  live: TrackPoint[] = track.points,
): TrackStats {
  const keys = seriesKeys(track);
  const switchKeys = strategySeriesKeys(track);
  const { rules } = track;
  const trackRows = buildTrackMonthlyRows(track, historical, live);
  const series = buildTrackSeries(track, historical, live);
  const baselineLevel =
    series.hasHistorical && track.historical ? track.historical.indexLevel : rules.indexLevel;

  // Live-paper-only scope: rows carry live-baseline cumulative returns, exactly
  // like the momentum track's "since live start" block.
  const liveLevels: Record<string, number>[] = [];
  const liveRows: TrackMonthlyRow[] = [];
  const prev: Record<string, number> = {};
  for (const k of keys) prev[k] = rules.indexLevel;
  for (const p of live) {
    const lvl: Record<string, number> = {};
    const monthlyPct: Record<string, number> = {};
    const cumulativePct: Record<string, number> = {};
    for (const k of keys) {
      lvl[k] = (p.nav[k] / rules.baselineAmount) * rules.indexLevel;
      monthlyPct[k] = (lvl[k] / prev[k] - 1) * 100;
      cumulativePct[k] = (p.nav[k] / rules.baselineAmount - 1) * 100;
      prev[k] = lvl[k];
    }
    liveLevels.push(lvl);
    liveRows.push({
      month: p.month,
      asOf: p.asOf.slice(0, 10),
      source: p.source,
      segment: "live",
      monthlyPct,
      cumulativePct,
      switches: p.switches ?? null,
    });
  }
  const sinceLiveStart = scopeStatsFromRows(keys, switchKeys, liveRows, liveLevels, rules.indexLevel);
  const sinceStart = scopeStatsFromRows(
    keys,
    switchKeys,
    trackRows,
    series.points.filter((p) => !p.baseline).map((p) => p.values),
    baselineLevel,
  );

  const last = live.length > 0 ? live[live.length - 1] : null;
  const latestHoldings: Record<string, TrackHolding[]> = last?.holdings ? { ...last.holdings } : {};

  return {
    months: live.length,
    latestMonth: last?.month ?? null,
    latestAsOf: last ? last.asOf.slice(0, 10) : null,
    latestSource: last?.source ?? null,
    bySeries: sinceLiveStart.bySeries,
    switches: sinceLiveStart.switches,
    latestHoldings,
    historicalMonths: historical.length,
    liveMonths: live.length,
    sinceStart,
    sinceLiveStart,
  };
}

// ── freshness ─────────────────────────────────────────────────────────────────

function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/** Freshness of the live paper segment only (the monthly-updating part). */
export function deriveTrackFreshness(
  track: TrackDefinition,
  live: TrackPoint[] = track.points,
  opts: { updated?: string | null; staleAfterDays?: number; now?: Date } = {},
): TrackFreshness {
  const now = opts.now ?? new Date();
  const staleAfterDays = opts.staleAfterDays ?? track.staleAfterDays ?? DEFAULT_TRACK_STALE_AFTER_DAYS;
  const updated = opts.updated ?? track.updated ?? null;
  const today = now.toISOString().slice(0, 10);
  const baselineDate = track.rules.baselineDate;

  if (live.length === 0) {
    // Before the baseline the empty state is expected, not stale. Once
    // baseline + staleAfterDays passes with still no point, say so explicitly.
    const deadline = addDays(baselineDate, staleAfterDays);
    if (today > deadline) {
      return {
        status: "stale",
        asOf: null,
        updated,
        staleAfterDays,
        staleSince: deadline,
        reasons: [
          `no monthly point received since the ${baselineDate} baseline (expected the first point after ${track.rules.liveStartMonth} month-end)`,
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

  const latest = live[live.length - 1];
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

export function formatUsd(v: number): string {
  return `US$${v.toLocaleString("en-US")}`;
}

/** "USD" → "US$10,000"; other currencies → "EUR 10,000". */
export function formatMoney(v: number, currency: string): string {
  if (currency.toUpperCase() === "USD") return formatUsd(v);
  return `${currency} ${v.toLocaleString("en-US")}`;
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

/** "2027-01" → "Jan 2027"; invalid input returned unchanged. */
export function longMonth(month: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return month;
  const idx = Number(m[2]) - 1;
  if (idx < 0 || idx > 11) return month;
  return `${MONTH_NAMES[idx]} ${m[1]}`;
}
