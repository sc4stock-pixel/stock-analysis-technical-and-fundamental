// src/components/fundamental/ValuationView.tsx
// Pure presentational view of the 6-step valuation framework (issue #95).
// Kept hook-free so it can be server-rendered in tests.
import React, { type ReactNode } from "react";
import {
  HISTORY_METRICS,
  caseRange,
  type CaseScenario,
  type CasesStep,
  type DriversStep,
  type HistoryStep,
  type ImpliedGrowthStep,
  type PostEarningsItem,
  type PostEarningsStep,
  type RequiredReturnStep,
  type ValuationResponse,
  type ValuationSteps,
} from "@/lib/valuation";
import { Citation, Figure } from "./ValuationFigure";

const EMPTY_STEP = "Not yet analysed — awaiting Muse analysis.";

function StepSection({
  n,
  title,
  present,
  children,
}: {
  n: number;
  title: string;
  present: boolean;
  children?: ReactNode;
}) {
  return (
    <section data-step={n} className="rounded-md border border-neutral-800 bg-neutral-900/40 p-3">
      <h4 className="text-xs uppercase tracking-wider text-neutral-400">
        {n} · {title}
      </h4>
      <div className="mt-2 text-xs">
        {present ? children : <p className="text-neutral-500">{EMPTY_STEP}</p>}
      </div>
    </section>
  );
}

// ── 1. History ────────────────────────────────────────────────────────────────
function HistoryView({ step }: { step: HistoryStep }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
      {step.years.map((y) => (
        <div key={`${y.fiscalYear}-${y.endDate}`} className="rounded border border-neutral-800 p-2">
          <div className="text-xs font-semibold text-neutral-300">
            {y.fiscalYear}{" "}
            <span className="font-normal text-neutral-500">· ended {y.endDate || "—"}</span>
          </div>
          <dl className="mt-1.5 space-y-1">
            {HISTORY_METRICS.map(([key, label]) => (
              <div key={key} className="flex flex-wrap items-baseline justify-between gap-x-3">
                <dt className="text-neutral-400">{label}</dt>
                <dd className="text-right">
                  <Figure fig={y.figures[key]} />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
      {step.note && <p className="md:col-span-2 text-[10px] text-neutral-500">{step.note}</p>}
    </div>
  );
}

// ── 2. Drivers ────────────────────────────────────────────────────────────────
function DriversView({ step }: { step: DriversStep }) {
  return (
    <ol className="space-y-2 list-decimal list-inside">
      {step.items.map((d, i) => (
        <li key={i} className="rounded border border-neutral-800 p-2">
          <div className="font-semibold text-neutral-200">{d.name}</div>
          <div className="mt-0.5 text-neutral-400">{d.detail}</div>
          <div className="mt-1 flex flex-wrap items-baseline gap-2">
            {d.figure && <Figure fig={d.figure} />}
            <Citation source={d.source} asOf={d.asOf} />
          </div>
        </li>
      ))}
      {step.note && <li className="list-none text-[10px] text-neutral-500">{step.note}</li>}
    </ol>
  );
}

// ── 3. Cases (bear / base / bull) ─────────────────────────────────────────────
const CASE_META = {
  bear: { label: "Bear", tone: "border-rose-500/40", dot: "bg-rose-400" },
  base: { label: "Base", tone: "border-sky-500/40", dot: "bg-sky-300" },
  bull: { label: "Bull", tone: "border-emerald-500/40", dot: "bg-emerald-400" },
} as const;

function CaseCard({
  kind,
  scenario,
}: {
  kind: "bear" | "base" | "bull";
  scenario: CaseScenario;
}) {
  const meta = CASE_META[kind];
  return (
    <div className={`rounded border p-2 ${meta.tone}`}>
      <div className="text-[10px] uppercase tracking-wider text-neutral-400">{meta.label}</div>
      <div className="mt-1">
        <Figure fig={scenario.valuePerShare} />
      </div>
      {scenario.assumptions.length > 0 && (
        <ul className="mt-1.5 space-y-1 text-neutral-400">
          {scenario.assumptions.map((a, i) => (
            <li key={i} className="flex flex-wrap items-baseline gap-x-1.5">
              <span className="text-neutral-300">{a.label}:</span>
              {a.text && <span>{a.text}</span>}
              {a.figure && <Figure fig={a.figure} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RangeBar({
  points,
  low,
  high,
}: {
  points: { label: "bear" | "base" | "bull"; figure: { value: number } }[];
  low: number;
  high: number;
}) {
  const span = high - low;
  return (
    <div className="relative h-8 mt-2 mx-1">
      <div className="absolute left-0 right-0 top-2.5 h-0.5 bg-neutral-700" />
      {points.map((p) => {
        const pct = span > 0 ? ((p.figure.value - low) / span) * 100 : 50;
        return (
          <div
            key={p.label}
            className="absolute -translate-x-1/2 top-1 flex flex-col items-center"
            style={{ left: `${pct}%` }}
          >
            <span className={`block w-2 h-2 rounded-full ${CASE_META[p.label].dot}`} />
            <span className="mt-1 text-[9px] uppercase text-neutral-500">{p.label}</span>
          </div>
        );
      })}
    </div>
  );
}

function CasesView({ step }: { step: CasesStep }) {
  const range = caseRange(step);
  return (
    <div className="space-y-2">
      {range ? (
        <div className="rounded border border-neutral-800 p-2">
          <div className="text-neutral-400">Case range (bear – bull)</div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
            <Figure fig={range.low} />
            <span className="text-neutral-500">–</span>
            <Figure fig={range.high} />
          </div>
          <RangeBar points={range.points} low={range.low.value} high={range.high.value} />
        </div>
      ) : (
        <p className="text-amber-400">
          Case range unavailable — need at least two sourced case values (a single point is
          never shown as the value).
        </p>
      )}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
        <CaseCard kind="bear" scenario={step.bear} />
        <CaseCard kind="base" scenario={step.base} />
        <CaseCard kind="bull" scenario={step.bull} />
      </div>
      {step.note && <p className="text-[10px] text-neutral-500">{step.note}</p>}
    </div>
  );
}

// ── 4. Implied growth ─────────────────────────────────────────────────────────
function ImpliedGrowthView({ step }: { step: ImpliedGrowthStep }) {
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        <div className="rounded border border-neutral-800 p-2">
          <div className="text-neutral-400">Implied growth at today&apos;s price (reverse model)</div>
          <div className="mt-1 text-sm">
            <Figure fig={step.impliedGrowth} />
          </div>
        </div>
        <div className="rounded border border-neutral-800 p-2">
          <div className="text-neutral-400">Price used</div>
          <div className="mt-1">
            <Figure fig={step.price} />
          </div>
        </div>
      </div>
      {step.historical.length > 0 && (
        <div className="rounded border border-neutral-800 p-2">
          <div className="text-neutral-400">History (reference)</div>
          <ul className="mt-1 space-y-1">
            {step.historical.map((h, i) => (
              <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="text-neutral-300">{h.label}</span>
                <Figure fig={h.figure} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {step.method && <p className="text-[11px] text-neutral-400">Method: {step.method}</p>}
      <div className="flex flex-wrap items-baseline gap-2">
        <Citation source={step.source} asOf={step.asOf} />
        {step.note && <span className="text-[10px] text-neutral-500">{step.note}</span>}
      </div>
    </div>
  );
}

// ── 5. Required return ────────────────────────────────────────────────────────
function RequiredReturnView({ step }: { step: RequiredReturnStep }) {
  return (
    <div className="space-y-2">
      <p className="text-neutral-400">
        To earn <Figure fig={step.targetReturn} /> per year over <Figure fig={step.horizonYears} />,
        the company needs:
      </p>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        <div className="rounded border border-neutral-800 p-2">
          <div className="text-neutral-400">Required growth</div>
          <div className="mt-1">
            <Figure fig={step.requiredGrowth} />
          </div>
        </div>
        <div className="rounded border border-neutral-800 p-2">
          <div className="text-neutral-400">Required exit multiple</div>
          <div className="mt-1">
            <Figure fig={step.requiredExitMultiple} />
          </div>
          {step.currentMultiple && (
            <div className="mt-1 text-[11px] text-neutral-400">
              Today: <Figure fig={step.currentMultiple} />
            </div>
          )}
        </div>
      </div>
      {step.method && <p className="text-[11px] text-neutral-400">Method: {step.method}</p>}
      <div className="flex flex-wrap items-baseline gap-2">
        <Citation source={step.source} asOf={step.asOf} />
        {step.note && <span className="text-[10px] text-neutral-500">{step.note}</span>}
      </div>
    </div>
  );
}

// ── 6. Post-earnings update ───────────────────────────────────────────────────
function PostEarningsView({ step }: { step: PostEarningsStep }) {
  const itemList = (items: PostEarningsItem[]) => (
    <ul className="space-y-1.5">
      {items.map((it, i) => (
        <li key={i} className="rounded border border-neutral-800 p-2">
          <div className="text-neutral-300">{it.text}</div>
          {it.figure && (
            <div className="mt-1">
              <Figure fig={it.figure} />
            </div>
          )}
          <div className="mt-1">
            <Citation source={it.source} asOf={it.asOf} />
          </div>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="space-y-2">
      <div className="text-[11px] text-neutral-400">
        Period: {step.period.label} (ended {step.period.endDate || "—"}) · updated{" "}
        {step.updatedAt ? step.updatedAt.slice(0, 10) : "—"}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        <div>
          <div className="text-[10px] uppercase tracking-wider text-rose-400 mb-1">What broke</div>
          {step.broke.length > 0 ? itemList(step.broke) : <p className="text-neutral-500">Nothing flagged.</p>}
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-wider text-emerald-400 mb-1">What holds</div>
          {step.holds.length > 0 ? itemList(step.holds) : <p className="text-neutral-500">Nothing flagged.</p>}
        </div>
      </div>
      {step.note && <p className="text-[10px] text-neutral-500">{step.note}</p>}
    </div>
  );
}

// ── Main view ─────────────────────────────────────────────────────────────────
export default function ValuationView({ data }: { data: ValuationResponse }) {
  const { symbol, analysis, freshness, cache, issues } = data;
  const steps: ValuationSteps = analysis?.steps ?? {};
  const stale = freshness.status === "stale";
  const notAnalysed = freshness.status === "not_analysed";

  const historyPresent = !!steps.history && steps.history.years.length > 0;
  const driversPresent = !!steps.drivers && steps.drivers.items.length > 0;
  const casesPresent = !!steps.cases;
  const impliedPresent =
    !!steps.impliedGrowth && !!steps.impliedGrowth.impliedGrowth && !!steps.impliedGrowth.price;
  const requiredPresent =
    !!steps.requiredReturn &&
    !!steps.requiredReturn.requiredGrowth &&
    !!steps.requiredReturn.requiredExitMultiple;
  const postEarningsPresent =
    !!steps.postEarnings &&
    (steps.postEarnings.broke.length > 0 || steps.postEarnings.holds.length > 0);

  return (
    <div className="space-y-3" data-valuation-root>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-xs uppercase tracking-wider text-neutral-300">Valuation framework</h3>
        <span className="text-[10px] text-neutral-500">6-step · per-symbol data</span>
        {stale && (
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded border border-amber-500/50 text-amber-400 bg-amber-500/10">
            STALE since {freshness.staleSince ?? "unknown"}
          </span>
        )}
        {freshness.status === "fresh" && (
          <span className="text-[10px] px-1.5 py-0.5 rounded border border-emerald-500/40 text-emerald-400 bg-emerald-500/10">
            fresh
          </span>
        )}
        {notAnalysed && (
          <span className="text-[10px] px-1.5 py-0.5 rounded border border-neutral-700 text-neutral-400">
            not yet analysed
          </span>
        )}
      </div>

      {stale && (
        <div className="rounded border border-amber-500/50 bg-amber-500/10 p-2 text-xs text-amber-300">
          <div className="font-bold">Stale since {freshness.staleSince ?? "unknown"} — not current.</div>
          <ul className="mt-1 list-disc list-inside text-[11px] text-amber-200/90">
            {freshness.reasons.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
          {analysis && (
            <div className="mt-1 text-[10px] text-amber-200/70">
              Last analysis: based on {analysis.basedOnPeriod?.label ?? "unknown period"}
              {analysis.basedOnPeriod?.endDate ? ` (ended ${analysis.basedOnPeriod.endDate})` : ""}
              {analysis.analysedAt ? ` · analysed ${analysis.analysedAt.slice(0, 10)}` : ""}
              {analysis.analyst ? ` · ${analysis.analyst}` : ""}. Figures below are the stale analysis and
              are not current.
            </div>
          )}
        </div>
      )}

      {freshness.status === "fresh" && analysis && (
        <div className="text-[11px] text-neutral-400">
          Analysed {analysis.analysedAt?.slice(0, 10)} · based on {analysis.basedOnPeriod?.label} (ended{" "}
          {analysis.basedOnPeriod?.endDate}){analysis.analyst ? ` · ${analysis.analyst}` : ""}
        </div>
      )}

      <div className="text-[10px] text-neutral-500">
        Auto cache: latest cached period {cache.latestCachedPeriodEnd ?? "—"} · fundamentals_cache.json
        updated {cache.fundamentalsUpdated?.slice(0, 10) ?? "—"} · {cache.source}
      </div>

      {notAnalysed && (
        <div className="rounded border border-neutral-800 bg-neutral-900/40 p-2 text-xs text-neutral-400">
          <span className="font-semibold text-neutral-200">Not yet analysed for {symbol}.</span> Muse
          supplies the 6-step analysis content as data in <code>valuation_analyses.json</code>; nothing
          renders until every figure carries a source and an as-of date.
        </div>
      )}

      {issues.length > 0 && (
        <details className="rounded border border-amber-500/40 bg-amber-500/5 p-2 text-[11px] text-amber-300">
          <summary className="cursor-pointer">
            {issues.length} data issue(s) — unsourced figures hidden
          </summary>
          <ul className="mt-1 list-disc list-inside text-[10px] text-amber-200/80">
            {issues.map((iss, i) => (
              <li key={i}>{iss}</li>
            ))}
          </ul>
        </details>
      )}

      <div className={`space-y-2 ${stale ? "opacity-70" : ""}`}>
        <StepSection
          n={1}
          title="5-year history — sales, margins, cash, returns"
          present={historyPresent}
        >
          {steps.history && <HistoryView step={steps.history} />}
        </StepSection>
        <StepSection n={2} title="Value drivers" present={driversPresent}>
          {steps.drivers && <DriversView step={steps.drivers} />}
        </StepSection>
        <StepSection n={3} title="Bear / base / bull case values (range)" present={casesPresent}>
          {steps.cases && <CasesView step={steps.cases} />}
        </StepSection>
        <StepSection
          n={4}
          title="Implied growth at today's price vs history"
          present={impliedPresent}
        >
          {steps.impliedGrowth && <ImpliedGrowthView step={steps.impliedGrowth} />}
        </StepSection>
        <StepSection
          n={5}
          title="Growth + exit multiple for target return"
          present={requiredPresent}
        >
          {steps.requiredReturn && <RequiredReturnView step={steps.requiredReturn} />}
        </StepSection>
        <StepSection
          n={6}
          title="Post-earnings update — what broke / what holds"
          present={postEarningsPresent}
        >
          {steps.postEarnings && <PostEarningsView step={steps.postEarnings} />}
        </StepSection>
      </div>
    </div>
  );
}
