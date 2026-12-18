// Drift guard: the offline fallback portfolio must equal portfolio.json.
//
// DEFAULT_CONFIG.stocks.PORTFOLIO is what fetchPortfolioUniverse() returns when the
// raw.githubusercontent fetch fails (see portfolioUniverse.ts). It is a fallback, not a
// second source of truth — but nothing enforced that. On 2026-12-18 portfolio.json gained
// 0100.HK (MiniMax) while this list still held 16, so a fetch failure would have silently
// dropped the new name from every scheduled route. autopilot has the same guard for its
// worker/config.py fallback (worker/tests/test_universe_consistency.py); this is the web
// mirror. It reads the repo-local portfolio.json, so it needs no network.
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { DEFAULT_CONFIG } from "@/lib/config";

const ROOT = join(__dirname, "..", "..");

type Entry = { symbol: string; name: string; exchange: string };

function portfolioJson(): Entry[] {
  const raw = JSON.parse(readFileSync(join(ROOT, "portfolio.json"), "utf8"));
  return raw.portfolio as Entry[];
}

describe("DEFAULT_CONFIG fallback portfolio", () => {
  it("matches portfolio.json symbol-for-symbol (name + exchange)", () => {
    const live = portfolioJson();
    const fb = DEFAULT_CONFIG.stocks.PORTFOLIO;
    const liveMap = new Map(live.map(s => [s.symbol, s]));
    const fbMap = new Map(fb.map(s => [s.symbol, s]));

    expect(fb).toHaveLength(live.length);
    expect([...fbMap.keys()].sort()).toEqual([...liveMap.keys()].sort());
    for (const [sym, s] of fbMap) {
      const l = liveMap.get(sym);
      expect(l, `${sym} in fallback but not portfolio.json`).toBeDefined();
      expect(s.name).toBe(l!.name);
      expect(s.exchange).toBe(l!.exchange);
    }
  });

  it("has no duplicate symbols", () => {
    const syms = DEFAULT_CONFIG.stocks.PORTFOLIO.map(s => s.symbol);
    expect(new Set(syms).size).toBe(syms.length);
  });
});
