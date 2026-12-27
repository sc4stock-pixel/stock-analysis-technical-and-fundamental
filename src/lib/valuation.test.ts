import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import {
  DEFAULT_STALE_AFTER_DAYS,
  caseRange,
  deriveFreshness,
  formatFigure,
  hasAnalysisContent,
  isSourcedFigure,
  parseValuationFile,
  renderableFigure,
  type SourcedFigure,
  type ValuationAnalysis,
} from "@/lib/valuation";

const fig = (over: Partial<SourcedFigure> = {}): SourcedFigure => ({
  value: 12.3,
  unit: "pct",
  source: "Test fixture — Annual Report p. 10",
  asOf: "2026-03-24",
  ...over,
});

const fullAnalysis = (): Record<string, unknown> => ({
  symbol: "TEST.HK",
  name: "Test Co",
  analyst: "Muse",
  status: "complete",
  analysedAt: "2026-12-20",
  basedOnPeriod: { label: "Q3 2026", endDate: "2026-09-30" },
  staleAfterDays: 120,
  steps: {
    history: {
      asOf: "2026-12-20",
      years: [
        ["FY2022", "2022-12-31", 280.0],
        ["FY2023", "2023-12-31", 271.0],
        ["FY2024", "2024-12-31", 365.9],
        ["FY2025", "2025-12-31", 457.3],
        ["FY2026E", "2026-12-31", 520.0],
      ].map(([fy, endDate, rev]) => ({
        fiscalYear: fy,
        endDate,
        figures: {
          revenue: fig({ value: rev as number, unit: "RMB", source: `Test fixture — ${fy} annual report` }),
          grossMargin: fig({ value: 21.5, source: `Test fixture — ${fy} annual report` }),
          operatingMargin: fig({ value: 8.1, source: `Test fixture — ${fy} annual report` }),
          fcf: fig({ value: 21.4e9, unit: "RMB", source: `Test fixture — ${fy} cash flow statement` }),
          roe: fig({ value: 15.6, source: `Test fixture — ${fy} balance sheet` }),
        },
      })),
    },
    drivers: {
      asOf: "2026-12-20",
      items: [
        { name: "Driver A", detail: "Text A", figure: fig({ value: 10.1 }), source: "Test fixture", asOf: "2026-12-20" },
        { name: "Driver B", detail: "Text B", source: "Test fixture", asOf: "2026-12-20" },
        { name: "Driver C", detail: "Text C", figure: fig({ value: 2.5, unit: "x" }), source: "Test fixture", asOf: "2026-12-20" },
        { name: "Driver D", detail: "Text D", source: "Test fixture", asOf: "2026-12-20" },
      ],
    },
    cases: {
      asOf: "2026-12-20",
      bear: {
        valuePerShare: fig({ value: 18, unit: "HKD", source: "Test fixture — Muse model" }),
        assumptions: [{ label: "Growth", figure: fig({ value: 5, source: "Test fixture — Muse model" }) }],
      },
      base: {
        valuePerShare: fig({ value: 28, unit: "HKD", source: "Test fixture — Muse model" }),
        assumptions: [{ label: "Growth", figure: fig({ value: 12, source: "Test fixture — Muse model" }) }],
      },
      bull: {
        valuePerShare: fig({ value: 42, unit: "HKD", source: "Test fixture — Muse model" }),
        assumptions: [{ label: "Growth", figure: fig({ value: 20, source: "Test fixture — Muse model" }) }],
      },
    },
    impliedGrowth: {
      asOf: "2026-12-20",
      price: fig({ value: 25.22, unit: "HKD", source: "Test fixture — Yahoo Finance close", asOf: "2026-12-24" }),
      impliedGrowth: fig({ value: 14.2, source: "Test fixture — reverse DCF" }),
      historical: [
        { label: "5-yr revenue CAGR", figure: fig({ value: 13.0, source: "Test fixture — history table" }) },
        { label: "5-yr EPS CAGR", figure: fig({ value: 9.5, source: "Test fixture — history table" }) },
      ],
      method: "Reverse DCF, 10% discount rate",
      source: "Test fixture — Muse model",
    },
    requiredReturn: {
      asOf: "2026-12-20",
      targetReturn: fig({ value: 15, source: "Framework target (approved 2026-12-25)" }),
      horizonYears: fig({ value: 5, unit: "yrs", source: "Framework target (approved 2026-12-25)" }),
      requiredGrowth: fig({ value: 18.4, source: "Test fixture — Muse model" }),
      requiredExitMultiple: fig({ value: 22.5, unit: "x", source: "Test fixture — Muse model" }),
      currentMultiple: fig({ value: 19.8, unit: "x", source: "Test fixture — Yahoo Finance" }),
      method: "5-year IRR",
      source: "Test fixture — Muse model",
    },
    postEarnings: {
      period: { label: "Q3 2026", endDate: "2026-09-30" },
      updatedAt: "2026-12-20",
      broke: [
        { text: "Smartphone margin slipped", figure: fig({ value: -120, unit: "pct" }), source: "Test fixture — Q3 results", asOf: "2026-11-18" },
      ],
      holds: [
        { text: "EV deliveries on track", source: "Test fixture — Q3 results", asOf: "2026-11-18" },
      ],
    },
  },
});

describe("sourcing invariant — no unsourced figure renders", () => {
  it("accepts a figure with value, unit, source and asOf", () => {
    expect(isSourcedFigure(fig())).toBe(true);
    expect(renderableFigure(fig())).not.toBeNull();
  });

  it("hides figures missing source, asOf, unit or a finite value", () => {
    expect(renderableFigure(fig({ source: "" }))).toBeNull();
    expect(renderableFigure(fig({ source: "   " }))).toBeNull();
    expect(renderableFigure(fig({ asOf: "" }))).toBeNull();
    expect(renderableFigure(fig({ asOf: "March 2026" }))).toBeNull();
    expect(renderableFigure({ ...fig(), value: Number.NaN })).toBeNull();
    expect(renderableFigure({ ...fig(), value: Infinity })).toBeNull();
    expect(renderableFigure({ ...fig(), value: "12.3" })).toBeNull();
    expect(renderableFigure({ ...fig(), unit: "bananas" })).toBeNull();
    expect(renderableFigure(null)).toBeNull();
    expect(renderableFigure(undefined)).toBeNull();
    expect(renderableFigure(42)).toBeNull();
  });

  it("formats units consistently", () => {
    expect(formatFigure(fig({ value: 15, unit: "pct" }))).toBe("15.0%");
    expect(formatFigure(fig({ value: 2.5, unit: "x" }))).toBe("2.5x");
    expect(formatFigure(fig({ value: 25.22, unit: "HKD" }))).toBe("HK$25.22");
    expect(formatFigure(fig({ value: 457.29e9, unit: "RMB" }))).toBe("RMB 457.3B");
    expect(formatFigure(fig({ value: 1234, unit: "USD" }))).toBe("$1234");
    expect(formatFigure(fig({ value: 5, unit: "yrs" }))).toBe("5 yrs");
  });
});

describe("parseValuationFile", () => {
  it("parses a complete 6-step analysis with zero issues", () => {
    const parsed = parseValuationFile({ schemaVersion: 1, analyses: { "TEST.HK": fullAnalysis() } });
    expect(parsed.issues).toEqual([]);
    const a = parsed.analyses["TEST.HK"];
    expect(a.steps.history?.years).toHaveLength(5);
    expect(a.steps.drivers?.items).toHaveLength(4);
    expect(a.steps.cases?.base.valuePerShare?.value).toBe(28);
    expect(a.steps.impliedGrowth?.impliedGrowth?.value).toBe(14.2);
    expect(a.steps.requiredReturn?.requiredExitMultiple?.value).toBe(22.5);
    expect(a.steps.postEarnings?.broke).toHaveLength(1);
    expect(hasAnalysisContent(a)).toBe(true);
  });

  it("strips an unsourced figure to null and reports the path", () => {
    const raw = fullAnalysis();
    (raw.steps as any).history.years[0].figures.revenue = { value: 280, unit: "RMB", source: "", asOf: "2026-03-24" };
    const parsed = parseValuationFile({ schemaVersion: 1, analyses: { "TEST.HK": raw } });
    expect(parsed.analyses["TEST.HK"].steps.history?.years[0].figures.revenue).toBeNull();
    expect(parsed.issues.some((i) => i.includes("TEST.HK.history.years[0].revenue") && i.includes("figure hidden"))).toBe(true);
    // other figures still parse
    expect(parsed.analyses["TEST.HK"].steps.history?.years[0].figures.grossMargin?.value).toBe(21.5);
  });

  it("flags a history table that is not 5 fiscal years", () => {
    const raw = fullAnalysis();
    (raw.steps as any).history.years = (raw.steps as any).history.years.slice(0, 4);
    const parsed = parseValuationFile({ schemaVersion: 1, analyses: { "TEST.HK": raw } });
    expect(parsed.issues.some((i) => i.includes("expected 5 fiscal years, got 4"))).toBe(true);
  });

  it("flags driver counts outside 3–5 and missing citations", () => {
    const raw = fullAnalysis();
    (raw.steps as any).drivers.items = (raw.steps as any).drivers.items.slice(0, 2);
    (raw.steps as any).drivers.items[0].source = "";
    const parsed = parseValuationFile({ schemaVersion: 1, analyses: { "TEST.HK": raw } });
    expect(parsed.issues.some((i) => i.includes("expected 3–5 drivers, got 2"))).toBe(true);
    expect(parsed.issues.some((i) => i.includes("drivers.items[0]: missing source/asOf"))).toBe(true);
  });

  it("flags bear/base/bull out of order", () => {
    const raw = fullAnalysis();
    (raw.steps as any).cases.bear.valuePerShare.value = 50; // > base 28
    const parsed = parseValuationFile({ schemaVersion: 1, analyses: { "TEST.HK": raw } });
    expect(parsed.issues.some((i) => i.includes("expected bear <= base <= bull"))).toBe(true);
  });

  it("flags an unsupported schemaVersion", () => {
    const parsed = parseValuationFile({ schemaVersion: 2, analyses: {} });
    expect(parsed.issues.some((i) => i.includes("unsupported schemaVersion"))).toBe(true);
  });

  it("onlySymbol restricts parsing + issues to that symbol", () => {
    const other = fullAnalysis();
    (other.steps as any).cases.bear.valuePerShare.source = "";
    const raw = { schemaVersion: 1, analyses: { "TEST.HK": fullAnalysis(), "OTHER.HK": other } };
    const parsed = parseValuationFile(raw, { onlySymbol: "test.hk" });
    expect(Object.keys(parsed.analyses)).toEqual(["TEST.HK"]);
    expect(parsed.issues).toEqual([]);
  });

  it("the committed valuation_analyses.json is schema-valid and fully sourced", () => {
    const file = path.join(process.cwd(), "valuation_analyses.json");
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    const parsed = parseValuationFile(raw);
    expect(parsed.issues).toEqual([]);
    expect(parsed.file.schemaVersion).toBe(1);
    expect(parsed.analyses["1810.HK"]).toBeDefined();
  });
});

describe("deriveFreshness — never silently show old analysis as current", () => {
  const now = new Date("2026-12-27T04:00:00Z");
  const base = (): ValuationAnalysis => parseValuationFile({
    schemaVersion: 1,
    analyses: { "TEST.HK": fullAnalysis() },
  }).analyses["TEST.HK"];

  it("no analysis → not_analysed", () => {
    const f = deriveFreshness(null, { now });
    expect(f.status).toBe("not_analysed");
    expect(f.staleSince).toBeNull();
  });

  it("awaiting-analysis entry → not_analysed", () => {
    const raw = { symbol: "1810.HK", status: "awaiting-analysis", analysedAt: null, basedOnPeriod: null, steps: {} };
    const a = parseValuationFile({ schemaVersion: 1, analyses: { "1810.HK": raw } }).analyses["1810.HK"];
    expect(deriveFreshness(a, { now }).status).toBe("not_analysed");
  });

  it("fresh when based on the latest cached period and within age limit", () => {
    const f = deriveFreshness(base(), { latestCachedPeriodEnd: "2026-06-30", now });
    expect(f.status).toBe("fresh");
    expect(f.staleSince).toBeNull();
    expect(f.reasons).toEqual([]);
  });

  it("stale when the fundamentals cache has a newer period — stale since that period end", () => {
    const raw = fullAnalysis();
    raw.basedOnPeriod = { label: "Q2 2026", endDate: "2026-06-30" };
    const a = parseValuationFile({ schemaVersion: 1, analyses: { "TEST.HK": raw } }).analyses["TEST.HK"];
    const f = deriveFreshness(a, { latestCachedPeriodEnd: "2026-09-30", now });
    expect(f.status).toBe("stale");
    expect(f.staleSince).toBe("2026-09-30");
    expect(f.reasons[0]).toContain("newer period (2026-09-30)");
  });

  it("stale when analysedAt is older than staleAfterDays — stale since analysedAt + days", () => {
    const raw = fullAnalysis();
    raw.analysedAt = "2026-01-01";
    const a = parseValuationFile({ schemaVersion: 1, analyses: { "TEST.HK": raw } }).analyses["TEST.HK"];
    const f = deriveFreshness(a, { latestCachedPeriodEnd: "2026-06-30", now });
    expect(f.status).toBe("stale");
    expect(f.staleSince).toBe("2026-05-01"); // 2026-01-01 + 120 days
    expect(f.reasons[0]).toContain(`older than ${DEFAULT_STALE_AFTER_DAYS} days`);
  });

  it("uses the earliest stale date when both rules fire", () => {
    const raw = fullAnalysis();
    raw.analysedAt = "2025-01-01";
    raw.basedOnPeriod = { label: "Q2 2026", endDate: "2026-06-30" };
    const a = parseValuationFile({ schemaVersion: 1, analyses: { "TEST.HK": raw } }).analyses["TEST.HK"];
    const f = deriveFreshness(a, { latestCachedPeriodEnd: "2026-09-30", now });
    expect(f.status).toBe("stale");
    expect(f.reasons).toHaveLength(2);
    expect(f.staleSince).toBe("2025-05-01");
  });

  it("missing analysedAt on a content-bearing analysis is stale, never fresh", () => {
    const raw = fullAnalysis();
    raw.analysedAt = null;
    const a = parseValuationFile({ schemaVersion: 1, analyses: { "TEST.HK": raw } }).analyses["TEST.HK"];
    const f = deriveFreshness(a, { latestCachedPeriodEnd: "2026-06-30", now });
    expect(f.status).toBe("stale");
    expect(f.reasons.join(" ")).toContain("no analysedAt");
  });
});

describe("caseRange — range, not one number", () => {
  const casesFrom = (values: Record<"bear" | "base" | "bull", unknown>) =>
    parseValuationFile({
      schemaVersion: 1,
      analyses: {
        "TEST.HK": {
          ...fullAnalysis(),
          steps: {
            ...(fullAnalysis().steps as any),
            cases: {
              asOf: "2026-12-20",
              bear: { valuePerShare: values.bear, assumptions: [] },
              base: { valuePerShare: values.base, assumptions: [] },
              bull: { valuePerShare: values.bull, assumptions: [] },
            },
          },
        },
      },
    }).analyses["TEST.HK"].steps.cases;

  it("returns low/high plus all three points", () => {
    const r = caseRange(casesFrom({
      bear: fig({ value: 18, unit: "HKD" }),
      base: fig({ value: 28, unit: "HKD" }),
      bull: fig({ value: 42, unit: "HKD" }),
    }));
    expect(r).not.toBeNull();
    expect(r!.low.value).toBe(18);
    expect(r!.high.value).toBe(42);
    expect(r!.points.map((p) => p.label)).toEqual(["bear", "base", "bull"]);
  });

  it("returns null when fewer than two sourced case values exist (single point never shown)", () => {
    const r = caseRange(casesFrom({
      bear: { value: 18, unit: "HKD", source: "", asOf: "2026-12-20" },
      base: fig({ value: 28, unit: "HKD" }),
      bull: null,
    }));
    expect(r).toBeNull();
  });
});
