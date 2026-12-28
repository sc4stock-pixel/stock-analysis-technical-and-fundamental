# Momentum paper track — data model, page fields, refresh contract (issue #97)

Paper-tracking of momentum **M2 vs M4** (with **SPY** as reference), approved by
Steven on 28 Dec 2026. **Paper only — no money moved.** The track rules are
locked exactly as validated in PR #94 (issue #93) and live as constants in
`src/lib/paperTrack.ts` (`PAPER_TRACK_RULES`); they are not editable data.

| Strategy | Rule |
|----------|------|
| **M2** | equal-weight top 3 of the 7-name basket by trailing 6-month return; signal at month-end close, hold the following month |
| **M4** | equal-weight all 7 names, monthly rebalance |
| **SPY** | reference series only (not held) |

- Basket: AAPL, MSFT, GOOGL, META, AMD, NVDA, TSM.
- Baseline: US$10,000 each at the 31 Dec 2026 month-end close; first holdings month Jan 2027.
- Costs: 0.10% per name changed; no initial entry cost.
- **Split of work:** Muse runs the monthly paper track and supplies the data;
  Kestrel supplies plumbing/display only — nothing here computes holdings or NAV
  from prices.

## Where it lives (least-crowded layout)

The main dashboard (`/`) already stacks Digest, Config, Macro (US/HK), Alerts,
Portfolio Summary, Open Positions, NAV, Rotation, Trade Log and the stock cards.
The paper track therefore lives on its **own route, `/paper-track`**, reached by
one `📊 PAPER TRACK` link in the dashboard header — not squeezed into the
fundamentals tab or the main signal views. The route is Clerk-protected by the
existing middleware (every non-public route is).

## Files

| File | Role |
|------|------|
| `momentum_paper_track.json` (repo root) | **Muse-supplied data**, `schemaVersion: 1`. The only place paper-track numbers live. Seeded empty. |
| `src/lib/paperTrack.ts` | Types + pure validation / sanitising / derived stats / freshness / formatting / locked rules. |
| `src/app/api/paper-track/route.ts` | `GET /api/paper-track` — serves the parsed file + derived stats + freshness verdict (falls back to the bundled seeded file if raw main is unreachable). |
| `src/app/api/paper-track/route.test.ts` | Handler tests: fallback empty state, cited-point response with derived stats. |
| `src/app/paper-track/page.tsx` | Dedicated route (server component wrapper + metadata). |
| `src/components/paper-track/PaperTrackPanel.tsx` | Client container (fetch + loading/error). |
| `src/components/paper-track/PaperTrackView.tsx` | Pure presentational view (server-render tested). |
| `src/components/paper-track/PaperTrackChart.tsx` | Pure SVG NAV-growth chart (indexed 100 at baseline), label thinning for 1/6/24 points. |
| `src/app/page.tsx` | Adds the single `📊 PAPER TRACK` link in the dashboard header. |

## Schema (`momentum_paper_track.json`, `schemaVersion: 1`)

```jsonc
{
  "schemaVersion": 1,
  "updated": "2027-01-30T03:00:00Z",   // when Muse last wrote the file
  "staleAfterDays": 45,                 // optional; default 45
  "points": [                           // one entry per completed month, oldest → newest
    {
      "month": "2027-01",               // YYYY-MM; must be >= 2027-01
      "asOf": "2027-01-29",             // ISO date the month-end closes were taken
      "source": "Muse paper track — month-end closes 2027-01-29",
      "nav": {                          // USD NAV per US$10,000 baseline, all three required
        "M2": 10123.45,
        "M4": 10080.12,
        "SPY": 10050.00
      },
      "holdings": {
        "M2": [                         // exactly 3 distinct basket names, each with 6-month return
          { "symbol": "NVDA", "return6mPct": 25.4 },
          { "symbol": "AAPL", "return6mPct": 12.3 },
          { "symbol": "MSFT", "return6mPct": 9.1 }
        ],
        "M4": [                         // exactly the 7 basket names
          { "symbol": "AAPL", "return6mPct": 12.3 }
          // … 6 more
        ]
      },
      "switches": { "M2": 2, "M4": 0 }  // names changed at this rebalance (non-negative integers; M4 always 0)
    }
  ],
  "note": "…"                           // optional free text
}
```

### Sourcing invariant — no unsourced figure renders

A monthly point is an **atomic cited unit**: every number inside it (NAV,
holdings, 6-month returns, switches) is covered by that point's `asOf` +
`source`. Enforced in three places:

1. **Parser (`parsePaperTrackFile`)** — a point is dropped and reported in
   `issues` (shown on the page under "data issue(s) — invalid points hidden")
   when any of these is true:
   - `month` is not `YYYY-MM` or predates `2027-01`, or is a duplicate month
     (first occurrence kept);
   - `asOf` missing/invalid, or `source` empty;
   - any of `nav.M2` / `nav.M4` / `nav.SPY` missing, non-finite or `<= 0`;
   - `holdings.M2` is not exactly 3 distinct basket names with a finite
     `return6mPct`, or `holdings.M4` is not exactly the 7 basket names;
   - `switches.M2` / `switches.M4` missing or not non-negative integers.
2. **UI (`PaperTrackView`)** — only parsed points reach the view, so a dropped
   point's numbers never appear anywhere (chart, stats, holdings, table).
3. **Test guard (`src/lib/paperTrack.test.ts`)** — the committed
   `momentum_paper_track.json` must parse with **zero** issues, and is asserted
   to have **zero points** (seeded empty; no invented data).

### Derived figures (computed from cited points, never stored)

| Displayed figure | Derivation | Source label on page |
|------------------|------------|----------------------|
| NAV growth index | `nav / 10000 × 100`, baseline point `2026-12 = 100` | "Derived from Muse-supplied monthly NAV points · latest point as of … — <source>" |
| Monthly return | `nav_t / nav_{t-1} − 1` (baseline US$10,000 for Jan 2027) | footnote under the monthly table |
| Cumulative return | `nav_t / 10000 − 1` | same footnote |
| Max drawdown | worst peak-to-trough on NAV, initial peak = baseline US$10,000 | same footnote |
| Win months `n/N` | months with positive monthly return / total monthly points | same footnote |
| Switches `n` | sum of per-point `switches.M2` (M4 always 0) | same footnote |

Holdings and their 6-month returns are shown exactly as Muse supplied them for
the latest point, with that point's `source` + `asOf`.

## Refresh contract — what Muse supplies vs what is automatic

| Data | Owner | Cadence / trigger | Mechanism |
|------|-------|-------------------|-----------|
| `points[]` (NAV M2/M4/SPY, holdings + 6m returns, switches, `asOf`, `source`), `updated` | **Muse** | Monthly, after the last trading day of each month (first point after 31 Dec 2026 closes) | Commit `momentum_paper_track.json` on `main`; no code change needed |
| Serving + validation + stats + freshness | **Automatic** | `/api/paper-track`, 10-min TTL (same bound as `/api/valuation`) | `src/app/api/paper-track/route.ts` |
| Rendering (`/paper-track`) | **Automatic** | On page load | `PaperTrackPanel` → `PaperTrackView` |

Nothing in the app fetches prices, computes holdings or invents a NAV — if the
file is empty, the page shows the explicit empty state.

## Empty and stale states

`deriveFreshness()` in `src/lib/paperTrack.ts`:

- **empty** — `points` is empty and today is on/before `2026-12-31 + staleAfterDays`.
  The page shows **"Paper track starts Jan 2027"**, the rules, and no numbers or
  chart. Committed state until Muse's first point.
- **fresh** — latest point's `asOf` is within `staleAfterDays` (45) of today.
  Chip `fresh`; stats/chart/holdings/table render.
- **stale** — explicit banner **"Stale since `<date>` — not current."** with the
  reason, a `STALE since <date>` chip, and the data blocks dimmed. Applies when:
  - points exist and today is more than `staleAfterDays` after the latest
    point's `asOf` (`staleSince` = `asOf + staleAfterDays`); or
  - no points exist and today is past `2026-12-31 + staleAfterDays`
    (`staleSince` = `2027-02-14` by default) — no monthly point received since
    the baseline.

## Verification

```bash
npx vitest run src/lib/paperTrack.test.ts src/components/paper-track/PaperTrackView.test.ts
npm test            # full suite, includes the committed-file guard
npx tsc --noEmit
npm run build
```
