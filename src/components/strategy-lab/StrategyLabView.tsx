// src/components/strategy-lab/StrategyLabView.tsx
// Pure presentational view of the Strategy Lab (issue #103): scout log of
// strategy candidates + one generalized paper-track card per approved
// strategy. Hook-free so it can be server-rendered in tests. Shows only
// Muse-supplied, cited entries — an unsourced candidate or point never reaches
// this view (the parsers drop it and report the issue). Simulated backtest
// months are always labelled simulated — never presented as live paper.
import React from "react";
import type { ResolvedTrack, ScoutCandidate, StrategyLabResponse } from "@/lib/strategyLab";
import {
  buildTrackMonthlyRows,
  buildTrackSeries,
  formatMoney,
  formatPct,
  longMonth,
  shortMonth,
  type TrackHolding,
  type TrackMonthlyRow,
  type TrackScopeStats,
  type TrackSeriesDef,
} from "@/lib/strategyTrack";
import StrategyTrackChart, { seriesColor } from "./StrategyTrackChart";

const STATUS_CHIP: Record<string, string> = {
  proposed: "border-[#1e2d4a] text-[#6b85a0]",
  testing: "border-[#ffa502]/50 text-[#ffa502] bg-[#ffa502]/10",
  paper: "border-[#00ff88]/40 text-[#00ff88] bg-[#00ff88]/10",
  rejected: "border-[#ff4757]/50 text-[#ff4757] bg-[#ff4757]/10",
  parked: "border-[#6b85a0]/50 text-[#6b85a0] bg-[#6b85a0]/10",
};

function monthWord(n: number): string {
  return `${n} month${n === 1 ? "" : "s"}`;
}

// ── scout log ────────────────────────────────────────────────────────────────

function ScoutCard({ c, tracks }: { c: ScoutCandidate; tracks: ResolvedTrack[] }) {
  const linkedTrack = c.trackId ? tracks.find((t) => t.id === c.trackId) : null;
  return (
    <article
      data-candidate={c.id}
      data-candidate-status={c.status}
      className="bg-[#080d1a] border border-[#1e2d4a] rounded p-3 space-y-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold text-[#c8d8f0]">{c.name}</span>
        <span
          data-status-chip={c.status}
          className={`text-[0.6rem] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded border ${
            STATUS_CHIP[c.status] ?? STATUS_CHIP.proposed
          }`}
        >
          {c.status}
        </span>
        <span className="text-[0.62rem] font-mono text-[#4a6080]">proposed {c.proposedDate}</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <div className="text-[0.6rem] uppercase tracking-wider text-[#4a6080]">Mechanism</div>
          <p className="mt-0.5 text-[0.72rem] text-[#c8d8f0] leading-relaxed">{c.mechanism}</p>
        </div>
        <div>
          <div className="text-[0.6rem] uppercase tracking-wider text-[#4a6080]">Evidence</div>
          <p className="mt-0.5 text-[0.72rem] text-[#c8d8f0] leading-relaxed">{c.evidence}</p>
        </div>
      </div>

      <div>
        <div className="text-[0.6rem] uppercase tracking-wider text-[#4a6080]">Verdict / decision</div>
        <p data-verdict className="mt-0.5 text-[0.72rem] text-[#c8d8f0] leading-relaxed">
          {c.verdict ?? "No decision recorded yet."}
        </p>
      </div>

      {(linkedTrack || c.backtestRef) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.68rem] font-mono">
          {linkedTrack && (
            <a
              href={`#track-${linkedTrack.id}`}
              data-track-link={linkedTrack.id}
              className="text-[#00d4ff] hover:underline"
            >
              paper track: {linkedTrack.name} ↓
            </a>
          )}
          {c.backtestRef && (
            <span data-backtest-ref className="text-[#6b85a0]">
              backtest ref: {c.backtestRef}
            </span>
          )}
        </div>
      )}

      <div className="text-[0.62rem] font-mono text-[#4a6080]">
        Source: {c.source} · as of {c.asOf}
      </div>
    </article>
  );
}

// ── track stats ──────────────────────────────────────────────────────────────

function StatCard({
  def,
  index,
  scope,
  scopeKey,
}: {
  def: TrackSeriesDef;
  index: number;
  scope: TrackScopeStats;
  scopeKey: string;
}) {
  const st = scope.bySeries[def.key];
  const cum = st.cumulativeReturnPct;
  const cumColor =
    cum === null ? "text-[#6b85a0]" : cum >= 0 ? "text-[#00ff88]" : "text-[#ff4757]";
  const sw = scope.switches;

  return (
    <div
      className="bg-[#080d1a] border border-[#1e2d4a] rounded p-2.5"
      data-stat-card={def.key}
      data-scope={scopeKey}
    >
      <div className="mb-1.5">
        <span
          className="text-[0.72rem] font-mono font-bold tracking-widest"
          style={{ color: seriesColor(index) }}
        >
          {def.label}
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
        {def.role === "strategy" && (
          <div>
            <div className="text-[0.62rem] uppercase tracking-wider text-[#4a6080]">Switches</div>
            <div
              className="text-sm font-mono text-[#c8d8f0]"
              title={sw === null ? "switches not supplied for every month in this scope" : undefined}
            >
              {sw === null ? "—" : (sw[def.key] ?? 0)}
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
  defs,
  dim,
}: {
  scopeKey: string;
  title: string;
  subtitle?: string;
  footnote?: string;
  scope: TrackScopeStats;
  defs: TrackSeriesDef[];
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
      {subtitle && <div className="text-[0.62rem] font-mono text-[#4a6080] mb-1.5">{subtitle}</div>}
      <div
        className={`grid grid-cols-1 gap-2 ${defs.length <= 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}
        data-stats
      >
        {defs.map((d, idx) => (
          <StatCard key={d.key} def={d} index={idx} scope={scope} scopeKey={scopeKey} />
        ))}
      </div>
      {footnote && <div className="mt-1 text-[0.6rem] font-mono text-[#4a6080]">{footnote}</div>}
    </section>
  );
}

// ── track detail blocks ──────────────────────────────────────────────────────

function HoldingsList({
  title,
  accent,
  holdings,
}: {
  title: string;
  accent: string;
  holdings: TrackHolding[];
}) {
  return (
    <div className="bg-[#080d1a] border border-[#1e2d4a] rounded p-2.5" data-holdings-list>
      <div className="text-[0.72rem] font-mono font-bold tracking-widest mb-1.5" style={{ color: accent }}>
        {title}
      </div>
      <ul className="space-y-1">
        {holdings.map((h) => (
          <li key={h.symbol} className="flex items-center justify-between gap-2 text-xs">
            <span className="font-mono text-[#c8d8f0]">{h.symbol}</span>
            <span className="font-mono text-right">
              {h.weightPct !== undefined && (
                <span className="text-[#c8d8f0]">
                  {h.weightPct.toFixed(1)}%{" "}
                  <span className="text-[#4a6080] text-[0.62rem]">wt</span>
                </span>
              )}
              {h.weightPct !== undefined && h.return6mPct !== undefined && (
                <span className="text-[#4a6080]"> · </span>
              )}
              {h.return6mPct !== undefined && (
                <span className={h.return6mPct >= 0 ? "text-[#00ff88]" : "text-[#ff4757]"}>
                  {formatPct(h.return6mPct, 1)}{" "}
                  <span className="text-[#4a6080] text-[0.62rem]">6m</span>
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function MonthlyTable({ rows, defs }: { rows: TrackMonthlyRow[]; defs: TrackSeriesDef[] }) {
  const sorted = rows.slice().reverse();
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-[#4a6080] border-b border-[#1e2d4a]">
            <th className="text-left py-1 pr-2">MONTH</th>
            {defs.map((d, idx) => (
              <th key={d.key} className="text-right py-1 pr-2" style={{ color: seriesColor(idx) }}>
                {d.key}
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
              {defs.map((d) => {
                const m = r.monthlyPct[d.key];
                const c = r.cumulativePct[d.key];
                return (
                  <td
                    key={d.key}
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

function TrackCard({ track }: { track: ResolvedTrack }) {
  const live = track.points;
  const hist = track.historicalPoints;
  const hdef = track.historical;
  const hasHistorical = hist.length > 0 && hdef !== null;
  const hasLive = live.length > 0;
  const hasAny = hasHistorical || hasLive;
  const stale = track.freshness.status === "stale";
  const seriesData = buildTrackSeries(track, hist, live);
  const rows = buildTrackMonthlyRows(track, hist, live);
  const latestLive = hasLive ? live[live.length - 1] : null;
  const latestHist = hasHistorical ? hist[hist.length - 1] : null;
  const sinceStart = track.stats.sinceStart;
  const sinceLive = track.stats.sinceLiveStart;
  const { rules } = track;
  const money = (v: number) => formatMoney(v, rules.currency);
  const liveStartLong = longMonth(rules.liveStartMonth);
  const liveStartShort = shortMonth(rules.liveStartMonth);

  const holdingsKeys =
    latestLive?.holdings
      ? track.series.map((s) => s.key).filter((k) => (latestLive.holdings?.[k]?.length ?? 0) > 0)
      : [];

  const chartTitle = hasHistorical
    ? hasLive
      ? `NAV GROWTH — INDEXED ${hdef!.indexLevel} AT ${hdef!.baselineDate} (SIMULATED BACKTEST → LIVE PAPER)`
      : `NAV GROWTH — SIMULATED BACKTEST, INDEXED ${hdef!.indexLevel} AT ${hdef!.baselineDate}`
    : `NAV GROWTH — INDEXED ${rules.indexLevel} AT ${rules.baselineDate}`;
  const baselineLabel = hasHistorical
    ? `indexed ${hdef!.indexLevel} at ${hdef!.baselineDate} (simulated backtest)`
    : `indexed ${rules.indexLevel} at ${rules.baselineDate} (live baseline)`;

  return (
    <section
      id={`track-${track.id}`}
      data-track={track.id}
      data-track-status={track.freshness.status}
      className="bg-[#0f1629] border border-[#1e2d4a] rounded p-3 space-y-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-bold tracking-widest text-[#00d4ff]">
          {track.name.toUpperCase()}
        </h3>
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
            simulated backtest · live paper starts {liveStartShort}
          </span>
        )}
        {!hasHistorical && hasLive && (
          <span
            data-segment-chip="live"
            className="text-[0.62rem] px-1.5 py-0.5 rounded border border-[#00ff88]/40 text-[#00ff88] bg-[#00ff88]/10"
          >
            live paper only
          </span>
        )}
        {stale && (
          <span className="text-[0.62rem] font-bold px-1.5 py-0.5 rounded border border-[#ffa502]/50 text-[#ffa502] bg-[#ffa502]/10">
            STALE since {track.freshness.staleSince ?? "unknown"}
          </span>
        )}
        {track.freshness.status === "fresh" && (
          <span className="text-[0.62rem] px-1.5 py-0.5 rounded border border-[#00ff88]/40 text-[#00ff88] bg-[#00ff88]/10">
            fresh
          </span>
        )}
        {track.freshness.status === "empty" && (
          <span className="text-[0.62rem] px-1.5 py-0.5 rounded border border-[#1e2d4a] text-[#6b85a0]">
            {hasHistorical ? "live paper awaiting first point" : "awaiting first point"}
          </span>
        )}
        <span className="text-[0.6rem] font-mono text-[#4a6080]">from {track.sourceLabel}</span>
      </div>

      {track.summary && (
        <p className="text-[0.7rem] text-[#6b85a0] leading-relaxed">{track.summary}</p>
      )}

      <div className="text-[0.68rem] font-mono text-[#4a6080]">
        Data file updated {track.updated?.slice(0, 10) ?? "—"} · latest point{" "}
        {track.freshness.asOf ?? "none yet"} · {monthWord(live.length)} (live)
        {hasHistorical
          ? ` · ${monthWord(hist.length)} simulated (${shortMonth(hdef!.baselineMonth)} → ${latestHist!.month})`
          : ""}{" "}
        · stale after {track.freshness.staleAfterDays} days
      </div>

      {stale && (
        <div
          data-stale-banner
          className="rounded border border-[#ffa502]/50 bg-[#ffa502]/10 p-2 text-xs text-[#ffa502]"
        >
          <div className="font-bold">
            Stale since {track.freshness.staleSince ?? "unknown"} — not current.
          </div>
          <ul className="mt-1 list-disc list-inside text-[0.68rem]">
            {track.freshness.reasons.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        </div>
      )}

      {track.issues.length > 0 && (
        <details
          data-track-issues
          className="rounded border border-[#ffa502]/40 bg-[#ffa502]/5 p-2 text-[0.68rem] text-[#ffa502]"
        >
          <summary className="cursor-pointer">
            {track.issues.length} data issue(s) — invalid points hidden
          </summary>
          <ul className="mt-1 list-disc list-inside">
            {track.issues.map((iss, i) => (
              <li key={i}>{iss}</li>
            ))}
          </ul>
        </details>
      )}

      {!hasAny ? (
        <section
          className="bg-[#080d1a] border border-[#1e2d4a] rounded p-4"
          data-empty-state
        >
          <div className="text-sm font-bold text-[#c8d8f0]">Track starts {liveStartLong}</div>
          <p className="mt-1.5 text-xs text-[#6b85a0] leading-relaxed">
            No monthly points yet. Baseline is {money(rules.baselineAmount)} at the{" "}
            {rules.baselineDate} close; first holdings month is {rules.liveStartMonth}. Muse
            supplies the first monthly point after the baseline closes — no numbers are shown
            until then.
          </p>
          {rules.lines.length > 0 && (
            <ul className="mt-3 space-y-1 text-[0.7rem] text-[#6b85a0] list-disc list-inside">
              {rules.lines.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          )}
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
                Historical segment: {money(hdef!.baselineAmount)} baseline at the{" "}
                {hdef!.baselineDate} close, monthly points {shortMonth(hist[0].month)} →{" "}
                {latestHist!.month} ({monthWord(hist.length)}), backtest only. Live paper starts{" "}
                {liveStartLong} from the {rules.baselineDate} baseline ({money(rules.baselineAmount)}).
              </p>
              <div className="mt-1 text-[0.62rem] font-mono text-[#6b85a0]">
                Simulated source: {latestHist!.source} · as of {latestHist!.asOf.slice(0, 10)}
              </div>
            </section>
          )}

          {hasHistorical && (
            <ScopeBlock
              scopeKey="since-start"
              title={`SIMULATED + LIVE — SINCE START (${monthWord(sinceStart.months)}: ${hist.length} simulated + ${live.length} live)`}
              subtitle={`Chained from the ${hdef!.baselineDate} baseline (${money(hdef!.baselineAmount)}) — no reset at live start`}
              footnote={
                sinceStart.switches === null
                  ? "Switches — : not supplied for every month in this scope."
                  : undefined
              }
              scope={sinceStart}
              defs={track.series}
              dim={stale && hasLive}
            />
          )}

          {hasLive ? (
            <ScopeBlock
              scopeKey="live"
              title={`LIVE PAPER — SINCE LIVE START, ${liveStartLong.toUpperCase()} (${monthWord(sinceLive.months)})`}
              subtitle={`From the ${rules.baselineDate} live baseline (${money(rules.baselineAmount)})`}
              scope={sinceLive}
              defs={track.series}
              dim={stale}
            />
          ) : (
            <section
              data-live-pending
              className="rounded border border-[#1e2d4a] bg-[#0f1629] p-2.5 text-[0.7rem] text-[#6b85a0]"
            >
              <div className="text-[0.72rem] font-mono font-bold tracking-widest text-[#6b85a0] mb-1">
                LIVE PAPER — STARTS {liveStartLong.toUpperCase()} (0 live months)
              </div>
              No live paper months yet. The figures above are simulated backtest statistics only;
              live paper starts from the {rules.baselineDate} baseline ({money(rules.baselineAmount)}).
            </section>
          )}

          <section
            className={`bg-[#080d1a] border border-[#1e2d4a] rounded p-3 ${
              stale && hasLive ? "opacity-70" : ""
            }`}
            data-chart-card
          >
            <div className="text-[0.72rem] font-mono font-bold tracking-widest text-[#6b85a0] mb-1.5">
              {chartTitle}
            </div>
            <StrategyTrackChart series={seriesData} defs={track.series} baselineLabel={baselineLabel} />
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

          {latestLive && holdingsKeys.length > 0 && (
            <section
              className={`bg-[#080d1a] border border-[#1e2d4a] rounded p-3 ${stale ? "opacity-70" : ""}`}
              data-holdings
            >
              <div className="text-[0.72rem] font-mono font-bold tracking-widest text-[#6b85a0] mb-1.5">
                CURRENT HOLDINGS — {latestLive.month} (as of {latestLive.asOf.slice(0, 10)})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {holdingsKeys.map((k) => {
                  const idx = track.series.findIndex((s) => s.key === k);
                  const def = track.series[idx];
                  return (
                    <HoldingsList
                      key={k}
                      title={def.label}
                      accent={seriesColor(idx)}
                      holdings={latestLive.holdings![k]}
                    />
                  );
                })}
              </div>
              <div className="mt-1.5 text-[0.62rem] font-mono text-[#4a6080]">
                Source: {latestLive.source} · as of {latestLive.asOf.slice(0, 10)}
              </div>
            </section>
          )}

          <section
            className={`bg-[#080d1a] border border-[#1e2d4a] rounded p-3 ${
              stale && hasLive ? "opacity-70" : ""
            }`}
            data-monthly-table
          >
            <div className="text-[0.72rem] font-mono font-bold tracking-widest text-[#6b85a0] mb-1.5">
              MONTHLY &amp; CUMULATIVE RETURNS
            </div>
            <MonthlyTable rows={rows} defs={track.series} />
            <div className="mt-1.5 text-[0.62rem] font-mono text-[#4a6080] leading-relaxed">
              {hasHistorical
                ? `Monthly = month-end NAV vs prior month-end. Cumulative = chained NAV vs the ${hdef!.baselineDate} baseline (${money(hdef!.baselineAmount)}). SIM rows are simulated backtest months; LIVE rows are live paper months (${rules.liveStartMonth} →), chained without a reset.`
                : `Monthly = month-end NAV vs prior month-end (baseline ${money(rules.baselineAmount)} for ${rules.liveStartMonth}). Cumulative = NAV vs baseline.`}{" "}
              Derived from Muse-supplied NAV points; each row carries its source and as-of date.
            </div>
          </section>

          {rules.lines.length > 0 && (
            <details className="rounded border border-[#1e2d4a] bg-[#0f1629] p-2 text-[0.68rem] text-[#6b85a0]">
              <summary className="cursor-pointer">Track rules</summary>
              <ul className="mt-1.5 space-y-1 list-disc list-inside">
                {rules.lines.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
                {hasHistorical && (
                  <li>
                    Historical segment ({hdef!.baselineMonth} baseline, monthly {hdef!.startMonth} →{" "}
                    {hdef!.endMonth}) is a simulated backtest — not live paper results; the live
                    paper track starts {liveStartLong}.
                  </li>
                )}
              </ul>
            </details>
          )}
        </>
      )}

      {track.note && (
        <div className="text-[0.62rem] font-mono text-[#4a6080] leading-relaxed">{track.note}</div>
      )}
    </section>
  );
}

// ── root view ────────────────────────────────────────────────────────────────

export default function StrategyLabView({ data }: { data: StrategyLabResponse }) {
  const { candidates, tracks, issues, updated } = data;

  return (
    <div
      className="space-y-4"
      data-strategy-lab-root
      data-candidates={candidates.length}
      data-tracks={tracks.length}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-bold tracking-widest text-[#00d4ff]">
          STRATEGY LAB · SCOUT LOG + PAPER TRACKS
        </h2>
        <span className="text-[0.62rem] px-1.5 py-0.5 rounded border border-[#1e2d4a] text-[#6b85a0]">
          paper only · no money moved
        </span>
      </div>

      <div className="text-[0.68rem] font-mono text-[#4a6080]">
        Data file updated {updated?.slice(0, 10) ?? "—"} · {candidates.length} scout candidate
        {candidates.length === 1 ? "" : "s"} · {tracks.length} paper track
        {tracks.length === 1 ? "" : "s"}
      </div>

      {issues.length > 0 && (
        <details
          data-lab-issues
          className="rounded border border-[#ffa502]/40 bg-[#ffa502]/5 p-2 text-[0.68rem] text-[#ffa502]"
        >
          <summary className="cursor-pointer">
            {issues.length} lab data issue(s) — invalid entries hidden
          </summary>
          <ul className="mt-1 list-disc list-inside">
            {issues.map((iss, i) => (
              <li key={i}>{iss}</li>
            ))}
          </ul>
        </details>
      )}

      <section data-scout-log className="space-y-2">
        <div>
          <div className="text-[0.72rem] font-mono font-bold tracking-widest text-[#6b85a0]">
            SCOUT LOG — STRATEGY CANDIDATES ({candidates.length})
          </div>
          <div className="text-[0.62rem] font-mono text-[#4a6080]">
            Monthly strategy scout: proposed candidates, evidence and decisions recorded by Muse.
            Nothing here is a recommendation.
          </div>
        </div>
        {candidates.length === 0 ? (
          <div
            className="bg-[#0f1629] border border-[#1e2d4a] rounded p-4"
            data-scout-empty
          >
            <div className="text-sm font-bold text-[#c8d8f0]">No scout candidates recorded yet</div>
            <p className="mt-1.5 text-xs text-[#6b85a0] leading-relaxed">
              Muse records each strategy-scout candidate (name, mechanism, evidence, status,
              verdict) in strategy_lab.json. Decided entries appear here once supplied — no
              candidates, numbers or verdicts are invented.
            </p>
          </div>
        ) : (
          candidates.map((c) => <ScoutCard key={c.id} c={c} tracks={tracks} />)
        )}
      </section>

      <section data-paper-tracks className="space-y-3">
        <div>
          <div className="text-[0.72rem] font-mono font-bold tracking-widest text-[#6b85a0]">
            PAPER TRACKS ({tracks.length})
          </div>
          <div className="text-[0.62rem] font-mono text-[#4a6080]">
            Each approved strategy is its own track. Simulated backtest segment dashed/shaded,
            live paper solid, NAV continuous across the live start.
          </div>
        </div>
        {tracks.length === 0 ? (
          <div
            className="bg-[#0f1629] border border-[#1e2d4a] rounded p-4"
            data-tracks-empty
          >
            <div className="text-sm font-bold text-[#c8d8f0]">No paper tracks yet</div>
            <p className="mt-1.5 text-xs text-[#6b85a0] leading-relaxed">
              Approved strategies appear here once Muse supplies a track entry in
              strategy_lab.json (the momentum M2 vs M4 track is read from
              momentum_paper_track.json). No NAV, holdings or switches are computed here.
            </p>
          </div>
        ) : (
          tracks.map((t) => <TrackCard key={t.id} track={t} />)
        )}
      </section>
    </div>
  );
}
