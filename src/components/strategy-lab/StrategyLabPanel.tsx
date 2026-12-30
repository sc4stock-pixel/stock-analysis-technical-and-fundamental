"use client";
// src/components/strategy-lab/StrategyLabPanel.tsx
// Client container for the dedicated /strategy-lab page: fetches
// /api/strategy-lab and hands the parsed response to the pure StrategyLabView.
import { useEffect, useState } from "react";
import type { StrategyLabResponse } from "@/lib/strategyLab";
import StrategyLabView from "./StrategyLabView";

export default function StrategyLabPanel() {
  const [data, setData] = useState<StrategyLabResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/strategy-lab")
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error((json as { error?: string })?.error ?? `HTTP ${r.status}`);
        return json as StrategyLabResponse;
      })
      .then((json) => {
        if (!cancelled) setData(json);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "fetch failed");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return <div className="text-xs text-[#6b85a0] p-3 font-mono">Loading strategy lab…</div>;
  }
  if (error) {
    return (
      <div className="text-xs text-[#ff4757] p-3 font-mono">Strategy lab unavailable — {error}</div>
    );
  }
  if (!data) {
    return <div className="text-xs text-[#6b85a0] p-3 font-mono">No strategy-lab data.</div>;
  }
  return <StrategyLabView data={data} />;
}
