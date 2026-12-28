// src/components/paper-track/PaperTrackView.tsx
// Pure presentational view of the momentum paper track (issue #97, extended by
// issue #99 with a historical backtest segment). Hook-free so it can be
// server-rendered in tests. Shows only Muse-supplied, cited monthly points.
// Historical months (Dec 2024 baseline, Jan 2025 → Dec 2026) are always
// labelled simulated/backtest — never presented as live paper results.
import React from "react";
import {
  PAPER_TRACK_HISTORICAL,
  PAPER_TRACK_RULES,
  buildTrackMonthlyRows,
  buildTrackSeries,
  formatPct,
  formatUsd,
  type PaperTrackHolding,
  type PaperTrackResponse,
  type PaperTrackStrategy,
  type ScopeStats,
  type TrackMonthlyRow,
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

function StatCard({
  s,
  scope,
  scopeKey,
}: {
  s: PaperTrackStrategy;
  scope: ScopeStats;
  scopeKey: string;
}) {
  const st = scope.byStrategy[s];
  const cum = st.cumulativeReturnPct;
  const cumColor = cum === null ? "text-[#6b85a0]" : cum >= 0 ? "text-[#00ff88]" : "text-[#ff4757]";
  const sw = scope.switches;

  return (
    <div
      className="bg-[#080d1a] border border-[#1e2d4a] rounded p-2.5"
      data-strategy-card={s}
      data-scope={scopeKey}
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
            <div
              className="text-sm font-mono text-[#c8d8f0]"
              title={sw === null ? "switches not supplied for every month in this scope" : undefined}
            >
              {sw === null ? "—" : sw[s]}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ScopeBlock({
  scopeKey,
  title,
  subtitle,
  footnote,
  scope,
  dim,
}: {
  scopeKey: string;
  title: string;
  subtitle?: string;
  footnote?: string;
  scope: ScopeStats;
  dim: boolean;
}) {
  return (
    <section
      className={dim ? "opacity-70" : undefined}
      data-scope-block={scopeKey}
      data-scope-months={scope.months}
    >
      <div className="text-[0.72rem] font-mono font-bold tracking-widest text-[#6b85a0] mb-1">
        {title}
      </div>
      {subtitle && (
        <div className="text-[0.62rem] font-mono text-[#4a6080] mb-1.5">{subtitle}</div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2" data-stats>
        {STRATEGIES.map((s) => (
          <StatCard key={s} s={s} scope={scope} scopeKey={scopeKey} />
        ))}
      </div>
      {footnote && (
        <div className="mt-1 text-[0.6rem] font-mono text-[#4a6080]">{footnote}</div>
      )}
    </section>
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

function MonthlyTable({ rows }: { rows: TrackMonthlyRow[] }) {
  const sorted = rows.slice().reverse();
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
          {sorted.map((r) => (
            <tr
              key={r.month}
              data-row-segment={r.segment}
              className="border-b border-[#1e2d4a]/30"
              title={r.source}
            >
              <td className="py-1.5 pr-2 font-mono text-[#6b85a0] align-top">
                <div className="flex items-center gap-1.5">
                  <span className="text-[#c8d8f0]">{r.month}</span>
                  <span
                    data-segment-tag={r.segment}
                    className={
                      r.segment === "historical"
                        ? "text-[0.55rem] px-1 rounded border border-[#6b85a0]/50 text-[#6b85a0]"
                        : "text-[0.55rem] px-1 rounded border border-[#00ff88]/40 text-[#00ff88]"
                    }
                  >
                    {r.segment === "historical" ? "SIM" : "LIVE"}
                  </span>
                </div>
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
  const live = points;
  const hist = data.historicalPoints ?? [];
  const hasHistorical = hist.length > 0;
  const hasLive = live.length > 0;
  const hasAny = hasHistorical || hasLive;
  const stale = freshness.status === "stale";
  const trackSeries = buildTrackSeries(hist, live);
  const rows = buildTrackMonthlyRows(hist, live);
  const latestLive = hasLive ? live[live.length - 1] : null;
  const latestHist = hasHistorical ? hist[hist.length - 1] : null;
  const sinceDec = stats.sinceDec2024;
  const sinceLive = stats.sinceLiveStart;

  return (
    <div className="space-y-3" data-paper-track-root data-status={freshness.status}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-bold tracking-widest text-[#00d4ff]">
          MOMENTUM PAPER TRACK · M2 vs M4 vs SPY
        </h2>
        <span className="text-[0.62rem] px-1.5 py-0.5 rounded border border-[#1e2d4a] text-[#6b85a0]">
          paper only · no money moved
        </span>
        {hasHistorical && hasLive && (
          <span
            data-segment-chip="historical+live"
            className="text-[0.62rem] px-1.5 py-0.5 rounded border border-[#ffa502]/50 text-[#ffa502] bg-[#ffa502]/10"
          >
            simulated backtest → live paper
          </span>
        )}
        {hasHistorical && !hasLive && (
          <span
            data-segment-chip="historical"
            className="text-[0.62rem] px-1.5 py-0.5 rounded border border-[#ffa502]/50 text-[#ffa502] bg-[#ffa502]/10"
          >
            simulated backtest · live paper starts Jan 2027
          </span>
        )}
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
            {hasHistorical ? "live paper awaiting first point" : "awaiting first point"}
          </span>
        )}
      </div>

      <div className="text-[0.68rem] font-mono text-[#4a6080]">
        Data file updated {track?.updated?.slice(0, 10) ?? "—"} · latest point{" "}
        {freshness.asOf ?? "none yet"} · {points.length} monthly point
        {points.length === 1 ? "" : "s"}
        {hasHistorical
          ? ` (live) · ${hist.length} simulated month${hist.length === 1 ? "" : "s"} (Dec 2024 → ${latestHist!.month})`
          : ""}{" "}
        · stale after {freshness.staleAfterDays} days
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

      {!hasAny ? (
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
          {hasHistorical && (
            <section
              data-simulated-banner
              className="rounded border border-[#ffa502]/50 bg-[#ffa502]/10 p-2.5 text-xs text-[#ffa502]"
            >
              <div className="font-bold">SIMULATED BACKTEST — not live paper results</div>
              <p className="mt-1 text-[0.7rem] leading-relaxed">
                Historical segment: {formatUsd(PAPER_TRACK_HISTORICAL.baselineAmount)} baseline at
                the 31 Dec 2024 close, monthly points Jan 2025 → {latestHist!.month} (
                {hist.length} simulated month{hist.length === 1 ? "" : "s"}), backtest only. Live
                paper starts Jan 2027 from the 31 Dec 2026 baseline
                ({formatUsd(PAPER_TRACK_RULES.baselineAmount)}).
              </p>
              <div className="mt-1 text-[0.62rem] font-mono text-[#6b85a0]">
                Simulated source: {latestHist!.source} · as of {latestHist!.asOf.slice(0, 10)}
              </div>
            </section>
          )}

          {hasHistorical && (
            <ScopeBlock
              scopeKey="since-dec-2024"
              title={`SIMULATED + LIVE — SINCE DEC 2024 (${sinceDec.months} month${sinceDec.months === 1 ? "" : "s"}: ${hist.length} simulated + ${live.length} live)`}
              subtitle={`Chained from the 31 Dec 2024 baseline (${formatUsd(PAPER_TRACK_HISTORICAL.baselineAmount)}) — no reset at Jan 2027`}
              footnote={
                sinceDec.switches === null
                  ? "Switches — : not supplied for every simulated month in this scope."
                  : undefined
              }
              scope={sinceDec}
              dim={stale && hasLive}
            />
          )}

          {hasLive ? (
            <ScopeBlock
              scopeKey="live"
              title={`LIVE PAPER — SINCE LIVE START, JAN 2027 (${sinceLive.months} month${sinceLive.months === 1 ? "" : "s"})`}
              subtitle={`From the 31 Dec 2026 live baseline (${formatUsd(PAPER_TRACK_RULES.baselineAmount)})`}
              scope={sinceLive}
              dim={stale}
            />
          ) : (
            <section
              data-live-pending
              className="rounded border border-[#1e2d4a] bg-[#0f1629] p-2.5 text-[0.7rem] text-[#6b85a0]"
            >
              <div className="text-[0.72rem] font-mono font-bold tracking-widest text-[#6b85a0] mb-1">
                LIVE PAPER — STARTS JAN 2027 (0 live months)
              </div>
              No live paper months yet. The figures above are simulated backtest statistics only;
              live paper starts from the 31 Dec 2026 baseline ({formatUsd(PAPER_TRACK_RULES.baselineAmount)}).
            </section>
          )}

          <section
            className={`bg-[#0f1629] border border-[#1e2d4a] rounded p-3 ${stale && hasLive ? "opacity-70" : ""}`}
            data-chart-card
          >
            <div className="text-[0.72rem] font-mono font-bold tracking-widest text-[#6b85a0] mb-1.5">
              {hasHistorical
                ? hasLive
                  ? "NAV GROWTH — INDEXED 100 AT 31 DEC 2024 (SIMULATED BACKTEST → LIVE PAPER)"
                  : "NAV GROWTH — SIMULATED BACKTEST, INDEXED 100 AT 31 DEC 2024"
                : "NAV GROWTH — INDEXED 100 AT BASELINE (31 DEC 2026)"}
            </div>
            <PaperTrackChart series={trackSeries} />
            <div className="mt-1.5 text-[0.62rem] font-mono text-[#4a6080]">
              {hasHistorical ? (
                <>
                  Simulated backtest: derived from Muse-supplied monthly NAV points · latest
                  simulated point as of {latestHist!.asOf.slice(0, 10)} — {latestHist!.source}
                  {hasLive && (
                    <>
                      {" "}
                      · Live paper: latest point as of {latestLive!.asOf.slice(0, 10)} —{" "}
                      {latestLive!.source}
                    </>
                  )}
                </>
              ) : (
                <>
                  Derived from Muse-supplied monthly NAV points · latest point as of{" "}
                  {latestLive!.asOf.slice(0, 10)} — {latestLive!.source}
                </>
              )}
            </div>
          </section>

          {hasLive && (
            <section
              className={`bg-[#0f1629] border border-[#1e2d4a] rounded p-3 ${stale ? "opacity-70" : ""}`}
              data-holdings
            >
              <div className="text-[0.72rem] font-mono font-bold tracking-widest text-[#6b85a0] mb-1.5">
                CURRENT HOLDINGS — {latestLive!.month} (as of {latestLive!.asOf.slice(0, 10)})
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
                Source: {latestLive!.source} · as of {latestLive!.asOf.slice(0, 10)}
              </div>
            </section>
          )}

          <section
            className={`bg-[#0f1629] border border-[#1e2d4a] rounded p-3 ${stale && hasLive ? "opacity-70" : ""}`}
            data-monthly-table
          >
            <div className="text-[0.72rem] font-mono font-bold tracking-widest text-[#6b85a0] mb-1.5">
              MONTHLY &amp; CUMULATIVE RETURNS
            </div>
            <MonthlyTable rows={rows} />
            <div className="mt-1.5 text-[0.62rem] font-mono text-[#4a6080] leading-relaxed">
              {hasHistorical
                ? `Monthly = month-end NAV vs prior month-end. Cumulative = chained NAV vs the 31 Dec 2024 baseline (${formatUsd(PAPER_TRACK_HISTORICAL.baselineAmount)}). SIM rows are simulated backtest months (Dec 2024 → Dec 2026); LIVE rows are live paper months (Jan 2027 →), chained without a reset.`
                : `Monthly = month-end NAV vs prior month-end (baseline ${formatUsd(PAPER_TRACK_RULES.baselineAmount)} for Jan 2027). Cumulative = NAV vs baseline.`}{" "}
              Derived from Muse-supplied NAV points; each row carries its source and as-of date.
            </div>
          </section>

          <details className="rounded border border-[#1e2d4a] bg-[#0f1629] p-2 text-[0.68rem] text-[#6b85a0]">
            <summary className="cursor-pointer">Track rules (locked per PR #94)</summary>
            <ul className="mt-1.5 space-y-1 list-disc list-inside">
              {PAPER_TRACK_RULES.lines.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
              {hasHistorical && (
                <li>
                  Historical segment (Dec 2024 baseline, monthly Jan 2025 → Dec 2026) is a simulated
                  backtest — not live paper results; the live paper track starts Jan 2027.
                </li>
              )}
            </ul>
          </details>
        </>
      )}
    </div>
  );
}
