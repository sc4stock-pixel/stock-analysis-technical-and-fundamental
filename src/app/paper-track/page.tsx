import type { Metadata } from "next";
import Link from "next/link";
import PaperTrackPanel from "@/components/paper-track/PaperTrackPanel";

export const metadata: Metadata = {
  title: "Momentum paper track — M2 vs M4",
  description: "Paper-track NAV display for momentum M2 vs M4 vs SPY — no money moved",
};

// Dedicated route (issue #97): keeps the paper track off the crowded dashboard.
// Clerk middleware protects it like every other non-public route.
export default function PaperTrackPage() {
  return (
    <div className="min-h-screen bg-[#0a0e1a]">
      <header className="border-b border-[#1e2d4a] bg-[#0f1629] px-4 py-2.5 flex items-center justify-between sticky top-0 z-50">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="px-3 py-1.5 text-xs border border-[#1e2d4a] text-[#6b85a0] hover:border-[#00d4ff] hover:text-[#00d4ff] rounded transition-all"
          >
            ← DASHBOARD
          </Link>
          <span className="text-[#00d4ff] font-bold text-sm tracking-widest">
            ▶ MOMENTUM PAPER TRACK
          </span>
          <span className="text-[#4a6080] text-xs">M2 vs M4 vs SPY · paper only</span>
        </div>
      </header>
      <main className="p-4 max-w-5xl mx-auto">
        <PaperTrackPanel />
      </main>
    </div>
  );
}
