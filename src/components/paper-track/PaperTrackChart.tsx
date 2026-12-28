// src/components/paper-track/PaperTrackChart.tsx
// Pure SVG NAV-growth chart: M2 vs M4 vs SPY, indexed 100 at baseline.
// No hooks — server-render tested. Must stay legible with 1, 6 and 24 monthly
// points: x labels are thinned to at most 5 ticks, dots only appear while the
// series is short.
import React from "react";
import { shortMonth, type IndexPoint, type PaperTrackStrategy } from "@/lib/paperTrack";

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

export default function PaperTrackChart({ series }: { series: IndexPoint[] }) {
  const n = series.length;
  const values = series.flatMap((p) => [p.M2, p.M4, p.SPY]);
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

  const yTicks = [0, 1, 2, 3].map((k) => yMin + (k / 3) * (yMax - yMin));
  const xLabels = labelIndices(n);
  const showDots = n <= 13;

  return (
    <div data-paper-track-chart data-points={n}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`NAV growth, M2 vs M4 vs SPY, indexed 100 at baseline, ${n} points`}
      >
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
              {shortMonth(series[i].month)}
            </text>
          );
        })}

        {STRATEGIES.map((s) => {
          const pts = series
            .map((p, i) => `${x(i).toFixed(1)},${y(p[s]).toFixed(1)}`)
            .join(" ");
          return (
            <g key={s} data-series={s}>
              <polyline
                points={pts}
                fill="none"
                stroke={COLORS[s]}
                strokeWidth={s === "SPY" ? 1.25 : 1.75}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {showDots &&
                series.map((p, i) => (
                  <circle
                    key={i}
                    cx={x(i).toFixed(1)}
                    cy={y(p[s]).toFixed(1)}
                    r={2}
                    fill={COLORS[s]}
                  />
                ))}
            </g>
          );
        })}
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
      </div>
    </div>
  );
}
