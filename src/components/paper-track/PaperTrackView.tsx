// src/components/paper-track/PaperTrackView.tsx
// Pure presentational view of the momentum paper track (issue #97).
// Hook-free so it can be server-rendered in tests. Shows only Muse-supplied,
// cited monthly points — nothing is invented before the Jan 2027 baseline.
import React from "react";
import {
  PAPER_TRACK_RULES,
  buildIndexSeries,
  buildMonthlyRows,
  formatPct,
  formatUsd,
  type PaperTrackHolding,
  type PaperTrackResponse,
  type PaperTrackStrategy,
} from "@/lib/paperTrack";
import PaperTrackChart from "./PaperTrackChart";

const STRATEGIES: PaperTrackStrategy[] = ["M2", "M4", "SPY"];

const STRATEGY_TITLE: Record<PaperTrackStrategy, string> = {
  M2: "M2 · top-3 momentum",
  M4: "M4 · all-7 equal weight",
  SPY: "SPY · reference only",
};

const STRATEGY_ACCENT: Record<PaperTrackStrategy, string> = {
  M2: "#00d4ff",
  M4: "#ffa502",
  SPY: "#6b85a0",
};

function StatCard({ s, data }: { s: PaperTrackStrategy; data: PaperTrackResponse }) {
  const st = data.stats.byStrategy[s];
  const cum = st.cumulativeReturnPct;
  const cumColor = cum === null ? "text-[#6b85a0]" : cum >= 0 ? "text-[#00ff88]" : "text-[#ff4757]";

  return (
    <div
      className="bg-[#080d1a] border border-[#1e2d4a] rounded p-2.5"
      data-strategy-card={s}
    >
      <div className="mb-1.5">
        <span
          className="text-[0.72rem] font-mono font-bold tracking-widest"
          style={{ color: STRATEGY_ACCENT[s] }}
        >
          {STRATEGY_TITLE[s]}
        </span>
      </div>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1.5">
        <div>
          <div className="text-[0.62rem] uppercase tracking-wider text-[#4a6080]">Cumulative</div>
          <div className={`text-lg font-bold font-mono ${cumColor}`}>{formatPct(cum)}</div>
        </div>
        <div>
          <div className="text-[0.62rem] uppercase tracking-wider text-[#4a6080]">Max drawdown</div>
          <div className="text-sm font-mono text-[#ff4757]">{formatPct(st.maxDrawdownPct)}</div>
        </div>
        <div>
          <div className="text-[0.62rem] uppercase tracking-wider text-[#4a6080]">Win months</div>
          <div className="text-sm font-mono text-[#c8d8f0]">
            {st.winMonths}/{st.totalMonths}
          </div>
        </div>
        {s !== "SPY" && (
          <div>
            <div className="text-[0.62rem] uppercase tracking-wider text-[#4a6080]">Switches</div>
            <div className="text-sm font-mono text-[#c8d8f0]">{data.stats.switches[s]}</div>
          </div>
        )}
      </div>
    </div>
  );
}

function HoldingsList({
  title,
  accent,
  holdings,
}: {
  title: string;
  accent: string;
  holdings: PaperTrackHolding[];
}) {
  return (
    <div className="bg-[#080d1a] border border-[#1e2d4a] rounded p-2.5" data-holdings-list>
      <div
        className="text-[0.72rem] font-mono font-bold tracking-widest mb-1.5"
        style={{ color: accent }}
      >
        {title}
      </div>
      <ul className="space-y-1">
        {holdings.map((h) => (
          <li key={h.symbol} className="flex items-center justify-between text-xs">
            <span className="font-mono text-[#c8d8f0]">{h.symbol}</span>
            <span
              className={`font-mono ${h.return6mPct >= 0 ? "text-[#00ff88]" : "text-[#ff4757]"}`}
            >
              {formatPct(h.return6mPct, 1)}{" "}
              <span className="text-[#4a6080] text-[0.62rem]">6m</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function MonthlyTable({ data }: { data: PaperTrackResponse }) {
  const rows = buildMonthlyRows(data.points).slice().reverse();
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-[#4a6080] border-b border-[#1e2d4a]">
            <th className="text-left py-1 pr-2">MONTH</th>
            {STRATEGIES.map((s) => (
              <th
                key={s}
                className="text-right py-1 pr-2"
                style={{ color: STRATEGY_ACCENT[s] }}
              >
                {s}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.month} className="border-b border-[#1e2d4a]/30" title={r.source}>
              <td className="py-1.5 pr-2 font-mono text-[#6b85a0] align-top">
                <div className="text-[#c8d8f0]">{r.month}</div>
                <div className="text-[0.6rem] text-[#4a6080]">as of {r.asOf}</div>
              </td>
              {STRATEGIES.map((s) => {
                const m = r.monthlyPct[s];
                const c = r.cumulativePct[s];
                return (
                  <td
                    key={s}
                    className="py-1.5 pr-2 text-right font-mono align-top whitespace-nowrap"
                  >
                    <div className={m >= 0 ? "text-[#00ff88]" : "text-[#ff4757]"}>
                      {formatPct(m)}
                    </div>
                    <div className="text-[0.6rem] text-[#4a6080]">cum {formatPct(c)}</div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function PaperTrackView({ data }: { data: PaperTrackResponse }) {
  const { points, stats, freshness, issues, track } = data;
  const empty = points.length === 0;
  const stale = freshness.status === "stale";
  const series = buildIndexSeries(points);
  const latest = points.length > 0 ? points[points.length - 1] : null;

  return (
    <div className="space-y-3" data-paper-track-root data-status={freshness.status}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-bold tracking-widest text-[#00d4ff]">
          MOMENTUM PAPER TRACK · M2 vs M4 vs SPY
        </h2>
        <span className="text-[0.62rem] px-1.5 py-0.5 rounded border border-[#1e2d4a] text-[#6b85a0]">
          paper only · no money moved
        </span>
        {stale && (
          <span className="text-[0.62rem] font-bold px-1.5 py-0.5 rounded border border-[#ffa502]/50 text-[#ffa502] bg-[#ffa502]/10">
            STALE since {freshness.staleSince ?? "unknown"}
          </span>
        )}
        {freshness.status === "fresh" && (
          <span className="text-[0.62rem] px-1.5 py-0.5 rounded border border-[#00ff88]/40 text-[#00ff88] bg-[#00ff88]/10">
            fresh
          </span>
        )}
        {freshness.status === "empty" && (
          <span className="text-[0.62rem] px-1.5 py-0.5 rounded border border-[#1e2d4a] text-[#6b85a0]">
            awaiting first point
          </span>
        )}
      </div>

      <div className="text-[0.68rem] font-mono text-[#4a6080]">
        Data file updated {track?.updated?.slice(0, 10) ?? "—"} · latest point{" "}
        {freshness.asOf ?? "none yet"} · {points.length} monthly point
        {points.length === 1 ? "" : "s"} · stale after {freshness.staleAfterDays} days
      </div>

      {stale && (
        <div className="rounded border border-[#ffa502]/50 bg-[#ffa502]/10 p-2 text-xs text-[#ffa502]">
          <div className="font-bold">
            Stale since {freshness.staleSince ?? "unknown"} — not current.
          </div>
          <ul className="mt-1 list-disc list-inside text-[0.68rem]">
            {freshness.reasons.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        </div>
      )}

      {issues.length > 0 && (
        <details className="rounded border border-[#ffa502]/40 bg-[#ffa502]/5 p-2 text-[0.68rem] text-[#ffa502]">
          <summary className="cursor-pointer">
            {issues.length} data issue(s) — invalid points hidden
          </summary>
          <ul className="mt-1 list-disc list-inside">
            {issues.map((iss, i) => (
              <li key={i}>{iss}</li>
            ))}
          </ul>
        </details>
      )}

      {empty ? (
        <section
          className="bg-[#0f1629] border border-[#1e2d4a] rounded p-4"
          data-empty-state
        >
          <div className="text-sm font-bold text-[#c8d8f0]">Paper track starts Jan 2027</div>
          <p className="mt-1.5 text-xs text-[#6b85a0] leading-relaxed">
            No monthly points yet. Baseline is {formatUsd(PAPER_TRACK_RULES.baselineAmount)} each at
            the 31 Dec 2026 month-end close; first holdings month is Jan 2027. Muse supplies the
            first monthly point after 31 Dec 2026 closes — no numbers are shown until then.
          </p>
          <ul className="mt-3 space-y-1 text-[0.7rem] text-[#6b85a0] list-disc list-inside">
            {PAPER_TRACK_RULES.lines.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        </section>
      ) : (
        <>
          <section
            className={`grid grid-cols-1 sm:grid-cols-3 gap-2 ${stale ? "opacity-70" : ""}`}
            data-stats
          >
            {STRATEGIES.map((s) => (
              <StatCard key={s} s={s} data={data} />
            ))}
          </section>

          <section
            className={`bg-[#0f1629] border border-[#1e2d4a] rounded p-3 ${stale ? "opacity-70" : ""}`}
            data-chart-card
          >
            <div className="text-[0.72rem] font-mono font-bold tracking-widest text-[#6b85a0] mb-1.5">
              NAV GROWTH — INDEXED 100 AT BASELINE (31 DEC 2026)
            </div>
            <PaperTrackChart series={series} />
            <div className="mt-1.5 text-[0.62rem] font-mono text-[#4a6080]">
              Derived from Muse-supplied monthly NAV points · latest point as of{" "}
              {latest!.asOf.slice(0, 10)} — {latest!.source}
            </div>
          </section>

          <section
            className={`bg-[#0f1629] border border-[#1e2d4a] rounded p-3 ${stale ? "opacity-70" : ""}`}
            data-holdings
          >
            <div className="text-[0.72rem] font-mono font-bold tracking-widest text-[#6b85a0] mb-1.5">
              CURRENT HOLDINGS — {latest!.month} (as of {latest!.asOf.slice(0, 10)})
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <HoldingsList
                title="M2 · TOP 3 BY TRAILING 6-MONTH RETURN"
                accent={STRATEGY_ACCENT.M2}
                holdings={stats.latestHoldings.M2}
              />
              <HoldingsList
                title="M4 · ALL 7, EQUAL WEIGHT"
                accent={STRATEGY_ACCENT.M4}
                holdings={stats.latestHoldings.M4}
              />
            </div>
            <div className="mt-1.5 text-[0.62rem] font-mono text-[#4a6080]">
              Source: {latest!.source} · as of {latest!.asOf.slice(0, 10)}
            </div>
          </section>

          <section
            className={`bg-[#0f1629] border border-[#1e2d4a] rounded p-3 ${stale ? "opacity-70" : ""}`}
            data-monthly-table
          >
            <div className="text-[0.72rem] font-mono font-bold tracking-widest text-[#6b85a0] mb-1.5">
              MONTHLY &amp; CUMULATIVE RETURNS
            </div>
            <MonthlyTable data={data} />
            <div className="mt-1.5 text-[0.62rem] font-mono text-[#4a6080] leading-relaxed">
              Monthly = month-end NAV vs prior month-end (baseline{" "}
              {formatUsd(PAPER_TRACK_RULES.baselineAmount)} for Jan 2027). Cumulative = NAV vs
              baseline. Derived from Muse-supplied NAV points; each row carries its source and
              as-of date.
            </div>
          </section>

          <details className="rounded border border-[#1e2d4a] bg-[#0f1629] p-2 text-[0.68rem] text-[#6b85a0]">
            <summary className="cursor-pointer">Track rules (locked per PR #94)</summary>
            <ul className="mt-1.5 space-y-1 list-disc list-inside">
              {PAPER_TRACK_RULES.lines.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          </details>
        </>
      )}
    </div>
  );
}
