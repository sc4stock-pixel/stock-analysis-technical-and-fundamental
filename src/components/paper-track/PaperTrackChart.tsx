// src/components/paper-track/PaperTrackChart.tsx
// Pure SVG NAV-growth chart: M2 vs M4 vs SPY, indexed 100 at the series
// baseline. Issue #99: a historical backtest segment (dashed, shaded, labelled
// SIMULATED) is visually distinct from the live paper segment (solid, right of
// the LIVE divider); the series is continuous across the handoff — no reset.
// No hooks — server-render tested. X labels are thinned to at most 5 ticks,
// dots only appear while the series is short.
import React from "react";
import {
  shortMonth,
  type PaperTrackStrategy,
  type TrackSeries,
} from "@/lib/paperTrack";

const W = 640;
const H = 240;
const PAD = { left: 44, right: 14, top: 14, bottom: 28 };

const STRATEGIES: PaperTrackStrategy[] = ["M2", "M4", "SPY"];

const COLORS: Record<PaperTrackStrategy, string> = {
  M2: "#00d4ff",
  M4: "#ffa502",
  SPY: "#6b85a0",
};

const LEGEND: Record<PaperTrackStrategy, string> = {
  M2: "M2 · top-3 momentum",
  M4: "M4 · all-7 equal weight",
  SPY: "SPY · reference only",
};

/** Evenly spaced label indices, always including first and last, at most maxLabels. */
export function labelIndices(n: number, maxLabels = 5): number[] {
  if (n <= 0) return [];
  if (n <= maxLabels) return Array.from({ length: n }, (_, i) => i);
  const out: number[] = [];
  for (let k = 0; k < maxLabels; k++) {
    const idx = Math.round((k * (n - 1)) / (maxLabels - 1));
    if (!out.includes(idx)) out.push(idx);
  }
  return out;
}

function polylineFor(points: { M2: number; M4: number; SPY: number }[], s: PaperTrackStrategy, x: (i: number) => number, y: (v: number) => number, offset: number): string {
  return points
    .map((p, i) => `${x(i + offset).toFixed(1)},${y(p[s]).toFixed(1)}`)
    .join(" ");
}

export default function PaperTrackChart({ series }: { series: TrackSeries }) {
  const points = series.points;
  const n = points.length;
  const hasHistorical = series.hasHistorical;
  const hasLive = series.hasLive;
  const values = points.flatMap((p) => [p.M2, p.M4, p.SPY]);
  const rawMin = values.length > 0 ? Math.min(...values) : 100;
  const rawMax = values.length > 0 ? Math.max(...values) : 100;
  const span = rawMax - rawMin;
  const pad = span > 0 ? span * 0.08 : 1;
  const yMin = rawMin - pad;
  const yMax = rawMax + pad;

  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (i: number) => (n <= 1 ? PAD.left + plotW / 2 : PAD.left + (i / (n - 1)) * plotW);
  const y = (v: number) => PAD.top + (1 - (v - yMin) / (yMax - yMin)) * plotH;

  // Index of the last historical point (handoff). Live points start there.
  const handoff = series.handoffIndex ?? 0;
  const histSlice = hasHistorical ? points.slice(0, handoff + 1) : [];
  const liveSlice = hasLive ? points.slice(hasHistorical ? handoff : 0) : [];
  const liveOffset = hasHistorical ? handoff : 0;
  const showDivider = hasHistorical && hasLive;

  const yTicks = [0, 1, 2, 3].map((k) => yMin + (k / 3) * (yMax - yMin));
  const xLabels = labelIndices(n);
  const showDots = n <= 13;

  const shadeLeft = PAD.left;
  const shadeRight = showDivider ? x(handoff) : hasHistorical ? W - PAD.right : PAD.left;
  const shadeW = shadeRight - shadeLeft;

  const baselineLabel =
    series.indexedFrom === "2024-12-31"
      ? "indexed 100 at 31 Dec 2024 (simulated backtest)"
      : "indexed 100 at 31 Dec 2026 (live baseline)";

  return (
    <div
      data-paper-track-chart
      data-points={n}
      data-has-historical={hasHistorical ? "true" : "false"}
      data-has-live={hasLive ? "true" : "false"}
      data-indexed-from={series.indexedFrom}
    >
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`NAV growth, M2 vs M4 vs SPY, ${baselineLabel}, ${n} points${
          hasHistorical ? ", dashed/shaded = simulated backtest" : ""
        }${hasHistorical && hasLive ? ", solid = live paper" : ""}`}
      >
        {hasHistorical && shadeW > 0 && (
          <rect
            data-simulated-shading
            x={shadeLeft.toFixed(1)}
            y={PAD.top}
            width={shadeW.toFixed(1)}
            height={plotH}
            fill="#6b85a0"
            fillOpacity={0.14}
          />
        )}

        {yTicks.map((t, k) => (
          <g key={`y-${k}`}>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={y(t).toFixed(1)}
              y2={y(t).toFixed(1)}
              stroke="#1e2d4a"
              strokeWidth={1}
            />
            <text
              x={PAD.left - 6}
              y={(y(t) + 3).toFixed(1)}
              textAnchor="end"
              fontSize={10}
              fill="#4a6080"
              fontFamily="monospace"
            >
              {t.toFixed(1)}
            </text>
          </g>
        ))}

        {xLabels.map((i) => {
          const anchor = i === 0 ? "start" : i === n - 1 ? "end" : "middle";
          return (
            <text
              key={`x-${i}`}
              x={x(i).toFixed(1)}
              y={H - 8}
              textAnchor={anchor}
              fontSize={10}
              fill="#4a6080"
              fontFamily="monospace"
            >
              {shortMonth(points[i].month)}
            </text>
          );
        })}

        {showDivider && (
          <g data-segment-divider>
            <line
              x1={x(handoff).toFixed(1)}
              x2={x(handoff).toFixed(1)}
              y1={PAD.top}
              y2={H - PAD.bottom}
              stroke="#ffa502"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
            <text
              x={(x(handoff) - 4).toFixed(1)}
              y={PAD.top + 10}
              textAnchor="end"
              fontSize={9}
              fill="#ffa502"
              fontFamily="monospace"
            >
              LIVE PAPER →
            </text>
          </g>
        )}

        {hasHistorical && shadeW > 90 && (
          <text
            data-simulated-label
            x={(shadeLeft + 4).toFixed(1)}
            y={PAD.top + 10}
            textAnchor="start"
            fontSize={9}
            fill="#6b85a0"
            fontFamily="monospace"
          >
            SIMULATED BACKTEST
          </text>
        )}

        {STRATEGIES.map((s) => (
          <g key={s} data-series={s}>
            {histSlice.length >= 2 && (
              <polyline
                points={polylineFor(histSlice, s, x, y, 0)}
                data-segment="historical"
                data-series-line={s}
                fill="none"
                stroke={COLORS[s]}
                strokeWidth={s === "SPY" ? 1.1 : 1.5}
                strokeDasharray="5 3"
                strokeOpacity={0.9}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}
            {liveSlice.length >= 2 && (
              <polyline
                points={polylineFor(liveSlice, s, x, y, liveOffset)}
                data-segment="live"
                data-series-line={s}
                fill="none"
                stroke={COLORS[s]}
                strokeWidth={s === "SPY" ? 1.25 : 1.75}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}
            {showDots &&
              points.map((p, i) => {
                const simulated = p.segment === "historical" && !p.baseline;
                return (
                  <circle
                    key={i}
                    cx={x(i).toFixed(1)}
                    cy={y(p[s]).toFixed(1)}
                    r={2}
                    fill={simulated ? "#0f1629" : COLORS[s]}
                    stroke={COLORS[s]}
                    strokeWidth={simulated ? 1 : 0}
                  />
                );
              })}
          </g>
        ))}
      </svg>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-[0.66rem] font-mono text-[#6b85a0]">
        {STRATEGIES.map((s) => (
          <span key={s} className="inline-flex items-center gap-1.5">
            <span
              className="inline-block w-3 h-0.5"
              style={{ backgroundColor: COLORS[s] }}
            />
            {LEGEND[s]}
          </span>
        ))}
        {hasHistorical && (
          <span
            data-legend-segment="historical"
            className="inline-flex items-center gap-1.5 text-[#ffa502]"
          >
            <span
              className="inline-block w-3 h-0"
              style={{ borderTop: "2px dashed #6b85a0" }}
            />
            simulated backtest (Dec 24 → Dec 26)
          </span>
        )}
        {hasLive && (
          <span
            data-legend-segment="live"
            className="inline-flex items-center gap-1.5 text-[#c8d8f0]"
          >
            <span className="inline-block w-3 h-0.5 bg-[#c8d8f0]" />
            live paper (Jan 27 →)
          </span>
        )}
      </div>
    </div>
  );
}
