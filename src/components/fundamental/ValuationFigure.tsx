// src/components/fundamental/ValuationFigure.tsx
// Renders a SourcedFigure with its source and as-of date next to the number.
// A figure without source + asOf is never rendered as a number — it is replaced
// by an explicit "unsourced (hidden)" marker.
import React from "react";
import { formatFigure, renderableFigure, type SourcedFigure } from "@/lib/valuation";

export function Figure({
  fig,
  className = "",
}: {
  fig: SourcedFigure | null | undefined;
  className?: string;
}) {
  const f = renderableFigure(fig);
  if (!f) {
    return (
      <span
        className={`inline-flex items-baseline gap-1 text-neutral-500 ${className}`}
        title="No source + as-of date on record — figure hidden"
      >
        <span className="font-mono">—</span>
        <span className="text-[10px] uppercase tracking-wide">unsourced (hidden)</span>
      </span>
    );
  }
  return (
    <span className={`inline-flex flex-wrap items-baseline gap-x-1.5 ${className}`}>
      <span className="font-mono text-neutral-100">{formatFigure(f)}</span>
      <span className="text-[10px] text-neutral-500">
        {f.source.trim()} · as of {f.asOf.slice(0, 10)}
      </span>
    </span>
  );
}

export function Citation({ source, asOf }: { source?: string; asOf?: string }) {
  const ok = !!source && source.trim().length > 0 && !!asOf && asOf.trim().length > 0;
  if (!ok) return <span className="text-[10px] text-amber-500">citation missing</span>;
  return (
    <span className="text-[10px] text-neutral-500">
      {source} · as of {asOf.slice(0, 10)}
    </span>
  );
}
