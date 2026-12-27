// src/lib/valuation.ts
/**
 * Valuation framework data model + pure validation / freshness helpers (issue #95).
 *
 * The 6-step framework (approved by Steven 25 Dec 2026):
 *   1. 5-year sourced history — sales, margins, cash, returns
 *   2. 3–5 value drivers
 *   3. bear/base/bull case values (a range, never one number)
 *   4. implied growth at today's price (reverse model) vs history
 *   5. growth + exit multiple needed for 15%/yr over 5 years
 *   6. post-earnings update: what broke / what holds
 *
 * Analysis CONTENT is supplied by Muse as data in `valuation_analyses.json` at the
 * repo root. Nothing in this module or in the UI hardcodes Muse's numbers.
 *
 * Sourcing invariant: every rendered number is a SourcedFigure carrying a non-empty
 * `source` and an ISO `asOf` date. `renderableFigure()` returns null for anything
 * else, and the UI renders an explicit "unsourced (hidden)" marker instead of the
 * number. The parser strips unsourced figures server-side as defence in depth.
 */

export type FigureUnit = "pct" | "x" | "HKD" | "RMB" | "USD" | "yrs";

export interface SourcedFigure {
  value: number;
  unit: FigureUnit;
  source: string;
  /** ISO date or timestamp the figure is as-of, e.g. "2026-12-24" */
  asOf: string;
  note?: string;
}

export const FIGURE_UNITS: readonly FigureUnit[] = ["pct", "x", "HKD", "RMB", "USD", "yrs"];

export const STEP_KEYS = [
  "history",
  "drivers",
  "cases",
  "impliedGrowth",
  "requiredReturn",
  "postEarnings",
] as const;
export type StepKey = (typeof STEP_KEYS)[number];

export const HISTORY_METRICS = [
  ["revenue", "Sales (revenue)"],
  ["grossMargin", "Gross margin"],
  ["operatingMargin", "Operating margin"],
  ["fcf", "Free cash flow"],
  ["roe", "Return on equity"],
] as const;
export type HistoryMetricKey = (typeof HISTORY_METRICS)[number][0];

export interface HistoryYear {
  fiscalYear: string;
  endDate: string;
  figures: Partial<Record<HistoryMetricKey, SourcedFigure | null>>;
}

export interface HistoryStep {
  asOf: string;
  years: HistoryYear[];
  note?: string;
}

export interface DriverItem {
  name: string;
  detail: string;
  figure?: SourcedFigure | null;
  source: string;
  asOf: string;
}

export interface DriversStep {
  asOf: string;
  items: DriverItem[];
  note?: string;
}

export interface CaseAssumption {
  label: string;
  text?: string;
  figure?: SourcedFigure | null;
}

export interface CaseScenario {
  valuePerShare: SourcedFigure | null;
  assumptions: CaseAssumption[];
}

export interface CasesStep {
  asOf: string;
  bear: CaseScenario;
  base: CaseScenario;
  bull: CaseScenario;
  note?: string;
}

export interface HistoricalGrowthRef {
  label: string;
  figure: SourcedFigure | null;
}

export interface ImpliedGrowthStep {
  asOf: string;
  price: SourcedFigure | null;
  impliedGrowth: SourcedFigure | null;
  historical: HistoricalGrowthRef[];
  method: string;
  source: string;
  note?: string;
}

export interface RequiredReturnStep {
  asOf: string;
  targetReturn: SourcedFigure | null;
  horizonYears: SourcedFigure | null;
  requiredGrowth: SourcedFigure | null;
  requiredExitMultiple: SourcedFigure | null;
  currentMultiple: SourcedFigure | null;
  method: string;
  source: string;
  note?: string;
}

export interface PostEarningsItem {
  text: string;
  figure?: SourcedFigure | null;
  source: string;
  asOf: string;
}

export interface PostEarningsStep {
  period: { label: string; endDate: string };
  updatedAt: string;
  broke: PostEarningsItem[];
  holds: PostEarningsItem[];
  note?: string;
}

export interface ValuationSteps {
  history?: HistoryStep | null;
  drivers?: DriversStep | null;
  cases?: CasesStep | null;
  impliedGrowth?: ImpliedGrowthStep | null;
  requiredReturn?: RequiredReturnStep | null;
  postEarnings?: PostEarningsStep | null;
}

export interface ValuationAnalysis {
  symbol: string;
  name?: string;
  analyst?: string;
  status?: "awaiting-analysis" | "partial" | "complete";
  analysedAt: string | null;
  basedOnPeriod: { label: string; endDate: string } | null;
  staleAfterDays?: number;
  steps: ValuationSteps;
  note?: string;
}

export interface ValuationFile {
  schemaVersion: number;
  updated?: string;
  analyses: Record<string, ValuationAnalysis>;
}

export interface ValuationFreshness {
  status: "fresh" | "stale" | "not_analysed";
  /** ISO date the analysis became stale, or null when fresh / not analysed */
  staleSince: string | null;
  reasons: string[];
  analysedAt: string | null;
  basedOnPeriodEnd: string | null;
}

export interface ValuationResponse {
  symbol: string;
  analysis: ValuationAnalysis | null;
  freshness: ValuationFreshness;
  cache: {
    source: string;
    fundamentalsUpdated: string | null;
    earningsUpdated: string | null;
    latestCachedPeriodEnd: string | null;
    fundamentalsPeriodCount: number;
  };
  issues: string[];
  error?: string;
}

export const DEFAULT_STALE_AFTER_DAYS = 120;

const ISO_DATE_RE =
  /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/;

export function isValidIsoDate(s: unknown): s is string {
  if (typeof s !== "string") return false;
  const trimmed = s.trim();
  if (!ISO_DATE_RE.test(trimmed)) return false;
  return Number.isFinite(Date.parse(trimmed));
}

export function isSourcedFigure(v: unknown): v is SourcedFigure {
  if (!v || typeof v !== "object") return false;
  const f = v as Record<string, unknown>;
  if (typeof f.value !== "number" || !Number.isFinite(f.value)) return false;
  if (typeof f.unit !== "string" || !FIGURE_UNITS.includes(f.unit as FigureUnit)) return false;
  if (typeof f.source !== "string" || f.source.trim().length === 0) return false;
  if (!isValidIsoDate(f.asOf)) return false;
  return true;
}

/**
 * The only door a figure passes through before the UI renders it.
 * Anything without a finite numeric value, a non-empty source and an ISO as-of
 * date returns null — the caller must render an explicit "unsourced" marker
 * instead of the number.
 */
export function renderableFigure(v: unknown): SourcedFigure | null {
  return isSourcedFigure(v) ? v : null;
}

function cleanFigure(v: unknown, path: string, issues: string[]): SourcedFigure | null {
  if (v === null || v === undefined) return null;
  if (isSourcedFigure(v)) {
    return {
      value: v.value,
      unit: v.unit,
      source: v.source.trim(),
      asOf: v.asOf.trim(),
      ...(typeof v.note === "string" && v.note.trim() ? { note: v.note.trim() } : {}),
    };
  }
  const missing: string[] = [];
  if (!v || typeof v !== "object") {
    missing.push("figure object");
  } else {
    const f = v as Record<string, unknown>;
    if (typeof f.value !== "number" || !Number.isFinite(f.value)) missing.push("value");
    if (typeof f.unit !== "string" || !FIGURE_UNITS.includes(f.unit as FigureUnit)) missing.push("unit");
    if (typeof f.source !== "string" || !f.source.trim()) missing.push("source");
    if (!isValidIsoDate(f.asOf)) missing.push("asOf");
  }
  issues.push(`${path}: figure hidden — missing/invalid ${missing.join(", ")}`);
  return null;
}

function optString(v: unknown): string | undefined {
  return typeof v === "string" && v.trim().length > 0 ? v : undefined;
}

export function sanitizeAnalysis(
  raw: unknown,
  symbol: string,
  issues: string[] = [],
): ValuationAnalysis | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    issues.push(`${symbol}: analysis entry is not an object`);
    return null;
  }
  const r = raw as Record<string, any>;
  const out: ValuationAnalysis = {
    symbol: optString(r.symbol) ?? symbol,
    name: optString(r.name),
    analyst: optString(r.analyst),
    status:
      r.status === "awaiting-analysis" || r.status === "partial" || r.status === "complete"
        ? r.status
        : undefined,
    analysedAt: isValidIsoDate(r.analysedAt) ? r.analysedAt.trim() : null,
    basedOnPeriod:
      r.basedOnPeriod &&
      typeof r.basedOnPeriod === "object" &&
      optString(r.basedOnPeriod.label) &&
      isValidIsoDate(r.basedOnPeriod.endDate)
        ? { label: r.basedOnPeriod.label, endDate: r.basedOnPeriod.endDate.trim() }
        : null,
    staleAfterDays:
      typeof r.staleAfterDays === "number" && Number.isFinite(r.staleAfterDays)
        ? r.staleAfterDays
        : undefined,
    steps: {},
    note: optString(r.note),
  };
  if (r.analysedAt != null && !out.analysedAt) {
    issues.push(`${symbol}: analysedAt is not a valid ISO date`);
  }
  if (r.basedOnPeriod != null && !out.basedOnPeriod) {
    issues.push(`${symbol}: basedOnPeriod invalid (label + ISO endDate required)`);
  }

  const s: Record<string, any> =
    r.steps && typeof r.steps === "object" && !Array.isArray(r.steps) ? r.steps : {};

  // ── 1. History ──────────────────────────────────────────────────────────────
  if (s.history && typeof s.history === "object") {
    const h = s.history;
    const years: HistoryYear[] = [];
    if (Array.isArray(h.years)) {
      h.years.forEach((y: any, i: number) => {
        if (!y || typeof y !== "object") {
          issues.push(`${symbol}.history.years[${i}]: not an object`);
          return;
        }
        const path = `${symbol}.history.years[${i}]`;
        const rawFigs = y.figures && typeof y.figures === "object" ? y.figures : {};
        const figures: Partial<Record<HistoryMetricKey, SourcedFigure | null>> = {};
        for (const [key] of HISTORY_METRICS) {
          figures[key] = cleanFigure(rawFigs[key], `${path}.${key}`, issues);
        }
        if (!isValidIsoDate(y.endDate)) {
          issues.push(`${path}: endDate is not a valid ISO date`);
        }
        years.push({
          fiscalYear: optString(y.fiscalYear) ?? `Year ${i + 1}`,
          endDate: isValidIsoDate(y.endDate) ? y.endDate.trim() : "",
          figures,
        });
      });
    }
    if (years.length > 0) {
      if (years.length !== 5) {
        issues.push(`${symbol}.history: expected 5 fiscal years, got ${years.length}`);
      }
      if (!isValidIsoDate(h.asOf)) {
        issues.push(`${symbol}.history: asOf is not a valid ISO date`);
      }
      out.steps.history = {
        asOf: isValidIsoDate(h.asOf) ? h.asOf.trim() : "",
        years,
        note: optString(h.note),
      };
    }
  }

  // ── 2. Drivers ──────────────────────────────────────────────────────────────
  if (s.drivers && typeof s.drivers === "object") {
    const d = s.drivers;
    const items: DriverItem[] = [];
    if (Array.isArray(d.items)) {
      d.items.forEach((it: any, i: number) => {
        if (!it || typeof it !== "object" || !optString(it.name) || !optString(it.detail)) {
          issues.push(`${symbol}.drivers.items[${i}]: name + detail required`);
          return;
        }
        const source = optString(it.source) ?? "";
        const asOf = isValidIsoDate(it.asOf) ? it.asOf.trim() : "";
        if (!source || !asOf) {
          issues.push(`${symbol}.drivers.items[${i}]: missing source/asOf citation`);
        }
        items.push({
          name: it.name,
          detail: it.detail,
          figure: cleanFigure(it.figure, `${symbol}.drivers.items[${i}].figure`, issues),
          source,
          asOf,
        });
      });
    }
    if (items.length > 0) {
      if (items.length < 3 || items.length > 5) {
        issues.push(`${symbol}.drivers: expected 3–5 drivers, got ${items.length}`);
      }
      if (!isValidIsoDate(d.asOf)) {
        issues.push(`${symbol}.drivers: asOf is not a valid ISO date`);
      }
      out.steps.drivers = {
        asOf: isValidIsoDate(d.asOf) ? d.asOf.trim() : "",
        items,
        note: optString(d.note),
      };
    }
  }

  // ── 3. Cases (bear / base / bull) ───────────────────────────────────────────
  if (s.cases && typeof s.cases === "object") {
    const c = s.cases;
    const cleanScenario = (label: string, rawSc: any): CaseScenario | null => {
      if (!rawSc || typeof rawSc !== "object") return null;
      const assumptions: CaseAssumption[] = [];
      if (Array.isArray(rawSc.assumptions)) {
        rawSc.assumptions.forEach((a: any, i: number) => {
          if (!a || typeof a !== "object") return;
          assumptions.push({
            label: optString(a.label) ?? `Assumption ${i + 1}`,
            text: optString(a.text),
            figure: cleanFigure(a.figure, `${symbol}.cases.${label}.assumptions[${i}].figure`, issues),
          });
        });
      }
      return {
        valuePerShare: cleanFigure(rawSc.valuePerShare, `${symbol}.cases.${label}.valuePerShare`, issues),
        assumptions,
      };
    };
    const bear = cleanScenario("bear", c.bear);
    const base = cleanScenario("base", c.base);
    const bull = cleanScenario("bull", c.bull);
    if (bear || base || bull) {
      if (!bear || !base || !bull) {
        issues.push(`${symbol}.cases: bear, base and bull scenarios are all required for a range`);
      }
      if (!isValidIsoDate(c.asOf)) {
        issues.push(`${symbol}.cases: asOf is not a valid ISO date`);
      }
      const step: CasesStep = {
        asOf: isValidIsoDate(c.asOf) ? c.asOf.trim() : "",
        bear: bear ?? { valuePerShare: null, assumptions: [] },
        base: base ?? { valuePerShare: null, assumptions: [] },
        bull: bull ?? { valuePerShare: null, assumptions: [] },
        note: optString(c.note),
      };
      const b = renderableFigure(step.bear.valuePerShare)?.value;
      const m = renderableFigure(step.base.valuePerShare)?.value;
      const u = renderableFigure(step.bull.valuePerShare)?.value;
      if (b != null && m != null && u != null && !(b <= m && m <= u)) {
        issues.push(`${symbol}.cases: expected bear <= base <= bull (got ${b}, ${m}, ${u})`);
      }
      out.steps.cases = step;
    }
  }

  // ── 4. Implied growth ───────────────────────────────────────────────────────
  if (s.impliedGrowth && typeof s.impliedGrowth === "object") {
    const g = s.impliedGrowth;
    const historical: HistoricalGrowthRef[] = Array.isArray(g.historical)
      ? g.historical.map((h: any, i: number) => ({
          label: optString(h?.label) ?? `Reference ${i + 1}`,
          figure: cleanFigure(h?.figure, `${symbol}.impliedGrowth.historical[${i}].figure`, issues),
        }))
      : [];
    if (!isValidIsoDate(g.asOf)) issues.push(`${symbol}.impliedGrowth: asOf is not a valid ISO date`);
    out.steps.impliedGrowth = {
      asOf: isValidIsoDate(g.asOf) ? g.asOf.trim() : "",
      price: cleanFigure(g.price, `${symbol}.impliedGrowth.price`, issues),
      impliedGrowth: cleanFigure(g.impliedGrowth, `${symbol}.impliedGrowth.impliedGrowth`, issues),
      historical,
      method: optString(g.method) ?? "",
      source: optString(g.source) ?? "",
      note: optString(g.note),
    };
  }

  // ── 5. Required return ──────────────────────────────────────────────────────
  if (s.requiredReturn && typeof s.requiredReturn === "object") {
    const rr = s.requiredReturn;
    if (!isValidIsoDate(rr.asOf)) issues.push(`${symbol}.requiredReturn: asOf is not a valid ISO date`);
    out.steps.requiredReturn = {
      asOf: isValidIsoDate(rr.asOf) ? rr.asOf.trim() : "",
      targetReturn: cleanFigure(rr.targetReturn, `${symbol}.requiredReturn.targetReturn`, issues),
      horizonYears: cleanFigure(rr.horizonYears, `${symbol}.requiredReturn.horizonYears`, issues),
      requiredGrowth: cleanFigure(rr.requiredGrowth, `${symbol}.requiredReturn.requiredGrowth`, issues),
      requiredExitMultiple: cleanFigure(rr.requiredExitMultiple, `${symbol}.requiredReturn.requiredExitMultiple`, issues),
      currentMultiple: cleanFigure(rr.currentMultiple, `${symbol}.requiredReturn.currentMultiple`, issues),
      method: optString(rr.method) ?? "",
      source: optString(rr.source) ?? "",
      note: optString(rr.note),
    };
  }

  // ── 6. Post-earnings update ─────────────────────────────────────────────────
  if (s.postEarnings && typeof s.postEarnings === "object") {
    const pe = s.postEarnings;
    const cleanItems = (arr: any, kind: string): PostEarningsItem[] =>
      Array.isArray(arr)
        ? arr
            .filter((x: any) => x && typeof x === "object" && optString(x.text))
            .map((x: any, i: number) => {
              const source = optString(x.source) ?? "";
              const asOf = isValidIsoDate(x.asOf) ? x.asOf.trim() : "";
              if (!source || !asOf) {
                issues.push(`${symbol}.postEarnings.${kind}[${i}]: missing source/asOf citation`);
              }
              return {
                text: x.text,
                figure: cleanFigure(x.figure, `${symbol}.postEarnings.${kind}[${i}].figure`, issues),
                source,
                asOf,
              };
            })
        : [];
    const period =
      pe.period &&
      typeof pe.period === "object" &&
      optString(pe.period.label) &&
      isValidIsoDate(pe.period.endDate)
        ? { label: pe.period.label, endDate: pe.period.endDate.trim() }
        : { label: "", endDate: "" };
    if (!period.label) issues.push(`${symbol}.postEarnings: period.label + ISO endDate required`);
    if (!isValidIsoDate(pe.updatedAt)) issues.push(`${symbol}.postEarnings: updatedAt is not a valid ISO date`);
    out.steps.postEarnings = {
      period,
      updatedAt: isValidIsoDate(pe.updatedAt) ? pe.updatedAt.trim() : "",
      broke: cleanItems(pe.broke, "broke"),
      holds: cleanItems(pe.holds, "holds"),
      note: optString(pe.note),
    };
  }

  return out;
}

export interface ParsedValuationFile {
  file: ValuationFile;
  analyses: Record<string, ValuationAnalysis>;
  issues: string[];
}

export function parseValuationFile(
  raw: unknown,
  opts: { onlySymbol?: string } = {},
): ParsedValuationFile {
  const issues: string[] = [];
  const analyses: Record<string, ValuationAnalysis> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    issues.push("valuation_analyses.json is not an object");
    return { file: { schemaVersion: 0, analyses: {} }, analyses, issues };
  }
  const r = raw as Record<string, unknown>;
  const schemaVersion = typeof r.schemaVersion === "number" ? r.schemaVersion : 0;
  if (schemaVersion !== 1) {
    issues.push(`unsupported schemaVersion: ${String(r.schemaVersion)} (expected 1)`);
  }
  const rawAnalyses =
    r.analyses && typeof r.analyses === "object" && !Array.isArray(r.analyses)
      ? (r.analyses as Record<string, unknown>)
      : {};
  const only = opts.onlySymbol?.toUpperCase();
  for (const [key, entry] of Object.entries(rawAnalyses)) {
    const sym = key.toUpperCase();
    if (only && sym !== only) continue;
    const a = sanitizeAnalysis(entry, sym, issues);
    if (a) analyses[sym] = a;
  }
  return {
    file: {
      schemaVersion,
      updated: optString(r.updated),
      analyses,
    },
    analyses,
    issues,
  };
}

export function hasAnalysisContent(a: ValuationAnalysis | null | undefined): boolean {
  if (!a || a.status === "awaiting-analysis") return false;
  return STEP_KEYS.some((k) => !!a.steps?.[k]);
}

/**
 * Freshness rules (never silently show old analysis as current):
 *  - no entry, or an entry with no step content / status "awaiting-analysis" → not_analysed
 *  - the existing fundamentals / earnings caches hold a period ending AFTER the
 *    analysis's basedOnPeriod.endDate → stale, staleSince = that newer period end
 *  - analysedAt older than staleAfterDays (default 120) → stale,
 *    staleSince = analysedAt + staleAfterDays
 *  - no analysedAt on a content-bearing analysis → stale (cannot prove freshness)
 *  When several reasons apply, staleSince is the earliest date it became stale.
 */
export function deriveFreshness(
  analysis: ValuationAnalysis | null | undefined,
  opts: { latestCachedPeriodEnd?: string | null; now?: Date } = {},
): ValuationFreshness {
  const now = opts.now ?? new Date();
  if (!analysis || !hasAnalysisContent(analysis)) {
    return {
      status: "not_analysed",
      staleSince: null,
      reasons: [analysis ? "awaiting analysis" : "no analysis on file"],
      analysedAt: analysis?.analysedAt ?? null,
      basedOnPeriodEnd: analysis?.basedOnPeriod?.endDate ?? null,
    };
  }

  const reasons: string[] = [];
  const candidates: string[] = [];

  const basedOn = isValidIsoDate(analysis.basedOnPeriod?.endDate)
    ? analysis.basedOnPeriod!.endDate.slice(0, 10)
    : null;
  const latestCached = isValidIsoDate(opts.latestCachedPeriodEnd)
    ? opts.latestCachedPeriodEnd!.slice(0, 10)
    : null;

  if (latestCached && (!basedOn || latestCached > basedOn)) {
    reasons.push(
      basedOn
        ? `fundamentals cache has a newer period (${latestCached}) than this analysis (${basedOn})`
        : `analysis has no basedOnPeriod; fundamentals cache is at ${latestCached}`,
    );
    candidates.push(latestCached);
  }

  const analysedAt = isValidIsoDate(analysis.analysedAt) ? analysis.analysedAt : null;
  if (analysedAt) {
    const days =
      typeof analysis.staleAfterDays === "number" && analysis.staleAfterDays > 0
        ? analysis.staleAfterDays
        : DEFAULT_STALE_AFTER_DAYS;
    const threshold = Date.parse(analysedAt) + days * 86_400_000;
    if (now.getTime() > threshold) {
      const since = new Date(threshold).toISOString().slice(0, 10);
      reasons.push(`analysis is older than ${days} days (analysed ${analysedAt.slice(0, 10)})`);
      candidates.push(since);
    }
  } else {
    reasons.push("analysis has no analysedAt date");
    if (basedOn) candidates.push(basedOn);
  }

  if (reasons.length > 0) {
    candidates.sort();
    return {
      status: "stale",
      staleSince: candidates[0] ?? null,
      reasons,
      analysedAt,
      basedOnPeriodEnd: basedOn,
    };
  }

  return {
    status: "fresh",
    staleSince: null,
    reasons: [],
    analysedAt,
    basedOnPeriodEnd: basedOn,
  };
}

export interface CaseRange {
  low: SourcedFigure;
  high: SourcedFigure;
  points: { label: "bear" | "base" | "bull"; figure: SourcedFigure }[];
}

/**
 * The bear/base/bull range. Requires at least two sourced case values — a single
 * point is never presented as "the value" (framework: a range, not one number).
 */
export function caseRange(cases: CasesStep | null | undefined): CaseRange | null {
  if (!cases) return null;
  const points: CaseRange["points"] = [];
  for (const label of ["bear", "base", "bull"] as const) {
    const f = renderableFigure(cases[label]?.valuePerShare);
    if (f) points.push({ label, figure: f });
  }
  if (points.length < 2) return null;
  const sorted = [...points].sort((a, b) => a.figure.value - b.figure.value);
  return {
    low: sorted[0].figure,
    high: sorted[sorted.length - 1].figure,
    points,
  };
}

function fmtCurrency(prefix: string, v: number): string {
  const abs = Math.abs(v);
  const sign = v < 0 ? "-" : "";
  if (abs >= 1e12) return `${sign}${prefix}${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}${prefix}${(abs / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${sign}${prefix}${(abs / 1e6).toFixed(1)}M`;
  if (abs >= 1000) return `${sign}${prefix}${abs.toFixed(0)}`;
  return `${sign}${prefix}${abs.toFixed(2)}`;
}

export function formatFigure(f: SourcedFigure): string {
  switch (f.unit) {
    case "pct":
      return `${f.value.toFixed(1)}%`;
    case "x":
      return `${f.value.toFixed(1)}x`;
    case "yrs":
      return `${f.value} yrs`;
    case "HKD":
      return fmtCurrency("HK$", f.value);
    case "RMB":
      return fmtCurrency("RMB ", f.value);
    case "USD":
      return fmtCurrency("$", f.value);
  }
}
