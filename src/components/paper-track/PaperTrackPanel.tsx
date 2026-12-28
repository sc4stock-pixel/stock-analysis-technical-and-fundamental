"use client";
// src/components/paper-track/PaperTrackPanel.tsx
// Client container for the dedicated /paper-track page: fetches /api/paper-track
// and hands the parsed response to the pure PaperTrackView.
import { useEffect, useState } from "react";
import type { PaperTrackResponse } from "@/lib/paperTrack";
import PaperTrackView from "./PaperTrackView";

export default function PaperTrackPanel() {
  const [data, setData] = useState<PaperTrackResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/paper-track")
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error((json as { error?: string })?.error ?? `HTTP ${r.status}`);
        return json as PaperTrackResponse;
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
    return <div className="text-xs text-[#6b85a0] p-3 font-mono">Loading momentum paper track…</div>;
  }
  if (error) {
    return (
      <div className="text-xs text-[#ff4757] p-3 font-mono">Paper track unavailable — {error}</div>
    );
  }
  if (!data) {
    return <div className="text-xs text-[#6b85a0] p-3 font-mono">No paper-track data.</div>;
  }
  return <PaperTrackView data={data} />;
}
