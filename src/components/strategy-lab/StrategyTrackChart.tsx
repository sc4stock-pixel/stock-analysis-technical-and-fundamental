// src/components/strategy-lab/StrategyTrackChart.tsx
// Generic SVG NAV-growth chart for one strategy track (issue #103): any number
// of named series, indexed at the track baseline. The historical backtest
// segment is dashed + shaded + labelled SIMULATED; the live paper segment is
// solid to the right of the LIVE divider; the series is continuous across the
// handoff — no reset. No hooks — server-render tested. X labels are thinned to
// at most 5 ticks; dots only appear while the series is short.
import React from "react";
import { shortMonth, type TrackSeriesData, type TrackSeriesDef } from "@/lib/strategyTrack";

const W = 560;
const H = 220;
const PAD = { left: 44, right: 14, top: 14, bottom: 28 };

export const SERIES_COLORS = [
  "#00d4ff",
  "#ffa502",
  "#6b85a0",
  "#a78bfa",
  "#00ff88",
  "#ff4757",
  "#38bdf8",
];

export function seriesColor(index: number): string {
  return SERIES_COLORS[index % SERIES_COLORS.length];
}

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

function polylineFor(
  points: TrackSeriesData["points"],
  key: string,
  x: (i: number) => number,
  y: (v: number) => number,
  offset: number,
): string {
  return points
    .map((p, i) => `${x(i + offset).toFixed(1)},${y(p.values[key]).toFixed(1)}`)
    .join(" ");
}

export default function StrategyTrackChart({
  series,
  defs,
  baselineLabel,
}: {
  series: TrackSeriesData;
  defs: TrackSeriesDef[];
  baselineLabel: string;
}) {
  const points = series.points;
  const n = points.length;
  const hasHistorical = series.hasHistorical;
  const hasLive = series.hasLive;
  const keys = defs.map((d) => d.key);
  const values = points.flatMap((p) => keys.map((k) => p.values[k]));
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

  const firstLiveIdx = hasHistorical ? handoff + 1 : 1;
  const firstLiveMonth = points[firstLiveIdx]?.month ?? null;
  const lastHistMonth = hasHistorical ? points[handoff]?.month ?? null : null;

  const ariaLabel = `NAV growth, ${defs.map((d) => d.label).join(" vs ")}, ${baselineLabel}, ${n} points${
    hasHistorical ? ", dashed/shaded = simulated backtest" : ""
  }${hasHistorical && hasLive ? ", solid = live paper" : ""}`;

  return (
    <div
      data-strategy-track-chart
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
        aria-label={ariaLabel}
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
              fontSize={12}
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
              fontSize={12}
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
              fontSize={10}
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
            fontSize={10}
            fill="#6b85a0"
            fontFamily="monospace"
          >
            SIMULATED BACKTEST
          </text>
        )}

        {defs.map((d, idx) => {
          const color = seriesColor(idx);
          const isReference = d.role === "reference";
          return (
            <g key={d.key} data-series={d.key}>
              {histSlice.length >= 2 && (
                <polyline
                  points={polylineFor(histSlice, d.key, x, y, 0)}
                  data-segment="historical"
                  data-series-line={d.key}
                  fill="none"
                  stroke={color}
                  strokeWidth={isReference ? 1.1 : 1.5}
                  strokeDasharray="5 3"
                  strokeOpacity={0.9}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}
              {liveSlice.length >= 2 && (
                <polyline
                  points={polylineFor(liveSlice, d.key, x, y, liveOffset)}
                  data-segment="live"
                  data-series-line={d.key}
                  fill="none"
                  stroke={color}
                  strokeWidth={isReference ? 1.25 : 1.75}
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
                      cy={y(p.values[d.key]).toFixed(1)}
                      r={2}
                      fill={simulated ? "#0f1629" : color}
                      stroke={color}
                      strokeWidth={simulated ? 1 : 0}
                    />
                  );
                })}
            </g>
          );
        })}
      </svg>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-[0.66rem] font-mono text-[#6b85a0]">
        {defs.map((d, idx) => (
          <span key={d.key} className="inline-flex items-center gap-1.5">
            <span
              className="inline-block w-3 h-0.5"
              style={{ backgroundColor: seriesColor(idx) }}
            />
            {d.label}
          </span>
        ))}
        {hasHistorical && lastHistMonth && (
          <span
            data-legend-segment="historical"
            className="inline-flex items-center gap-1.5 text-[#ffa502]"
          >
            <span
              className="inline-block w-3 h-0"
              style={{ borderTop: "2px dashed #6b85a0" }}
            />
            simulated backtest ({shortMonth(points[0].month)} → {shortMonth(lastHistMonth)})
          </span>
        )}
        {hasLive && firstLiveMonth && (
          <span
            data-legend-segment="live"
            className="inline-flex items-center gap-1.5 text-[#c8d8f0]"
          >
            <span className="inline-block w-3 h-0.5 bg-[#c8d8f0]" />
            live paper ({shortMonth(firstLiveMonth)} →)
          </span>
        )}
      </div>
    </div>
  );
}
