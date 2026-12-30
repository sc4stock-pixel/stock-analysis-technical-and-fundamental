import type { Metadata } from "next";
import Link from "next/link";
import StrategyLabPanel from "@/components/strategy-lab/StrategyLabPanel";

export const metadata: Metadata = {
  title: "Strategy Lab — scout log + paper tracks",
  description:
    "Strategy scout log and generalized paper tracks for approved strategies — paper only, no money moved",
};

// Dedicated route (issue #103): keeps the scout log and paper tracks off the
// crowded dashboard (same reasoning as /paper-track, issue #97). Clerk
// middleware protects it like every other non-public route.
export default function StrategyLabPage() {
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
            ▶ STRATEGY LAB
          </span>
          <span className="hidden sm:inline text-[#4a6080] text-xs">
            scout log · paper tracks · paper only
          </span>
        </div>
      </header>
      <main className="p-4 max-w-5xl mx-auto">
        <StrategyLabPanel />
      </main>
    </div>
  );
}
