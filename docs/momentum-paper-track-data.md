# Momentum paper track — data model, page fields, refresh contract (issue #97, historical segment #99)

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
- Live baseline: US$10,000 each at the 31 Dec 2026 month-end close; first holdings month Jan 2027.
- Costs: 0.10% per name changed; no initial entry cost.
- **Split of work:** Muse runs the monthly paper track and supplies the data;
  Kestrel supplies plumbing/display only — nothing here computes holdings or NAV
  from prices.

Two **segments** share the page (issue #99):

| Segment | Months | Baseline | Shown as |
|---------|--------|----------|----------|
| **Historical backtest** (`historicalPoints`) | Jan 2025 → Dec 2026 (max 24) | 31 Dec 2024, US$10,000, index 100 | dashed line, shaded region, `SIM` rows, **SIMULATED BACKTEST — not live paper results** banner — never presented as live paper |
| **Live paper** (`points`) | Jan 2027 → | 31 Dec 2026, US$10,000, index 100 | solid line, `LIVE` rows, `LIVE PAPER` stats scope |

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
| `momentum_paper_track.json` (repo root) | **Muse-supplied data**, `schemaVersion: 1`. The only place paper-track numbers live. `historicalPoints` populated by Muse's backtest (2025-01 → 2026-11); live `points` start after Jan 2027 month-end. |
| `src/lib/paperTrack.ts` | Types + pure validation / sanitising / derived stats / freshness / formatting / locked rules / chained series across both segments. |
| `src/app/api/paper-track/route.ts` | `GET /api/paper-track` — serves the parsed file + derived stats (both scopes) + freshness verdict (falls back to the bundled file if raw main is unreachable). |
| `src/app/api/paper-track/route.test.ts` | Handler tests: fallback to the bundled file (contents-agnostic) + synthetic empty-seed fallback, cited live point, historical + live points with both scopes. |
| `src/app/paper-track/page.tsx` | Dedicated route (server component wrapper + metadata). |
| `src/components/paper-track/PaperTrackPanel.tsx` | Client container (fetch + loading/error). |
| `src/components/paper-track/PaperTrackView.tsx` | Pure presentational view (server-render tested). |
| `src/components/paper-track/PaperTrackChart.tsx` | Pure SVG NAV-growth chart: dashed/shaded simulated segment, solid live segment, divider at the Jan 2027 handoff, label thinning for any point count. |
| `src/app/page.tsx` | Adds the single `📊 PAPER TRACK` link in the dashboard header. |

## Schema (`momentum_paper_track.json`, `schemaVersion: 1`)

```jsonc
{
  "schemaVersion": 1,
  "updated": "2027-01-30T03:00:00Z",   // when Muse last wrote the file
  "staleAfterDays": 45,                 // optional; default 45
  "points": [                           // LIVE paper months, oldest → newest
    {
      "month": "2027-01",               // YYYY-MM; must be >= 2027-01
      "asOf": "2027-01-29",             // ISO date the month-end closes were taken
      "source": "Muse paper track — month-end closes 2027-01-29",
      "nav": {                          // USD NAV per US$10,000 live baseline, all three required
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
  "historicalPoints": [                 // SIMULATED backtest months, oldest → newest (issue #99)
    {
      "month": "2025-01",               // YYYY-MM; must be 2025-01 .. 2026-12
      "asOf": "2025-01-31",             // ISO date the month-end closes were taken
      "source": "Muse backtest — Yahoo adjusted monthly closes 2025-01-31",
      "nav": {                          // USD NAV per US$10,000 Dec 2024 baseline, all three required
        "M2": 10234.56,
        "M4": 10112.34,
        "SPY": 10087.65
      }
      // "holdings" and "switches" are OPTIONAL on historical months; when supplied
      // they are validated with the same rules as a live point (3 names / all 7,
      // non-negative integers) and the point is dropped if invalid.
    }
  ],
  "note": "…"                           // optional free text
}
```

`historicalPoints` is optional in the file (a file without it parses as zero
historical months, unchanged from issue #97). Months are disjoint by
construction: historical ≤ 2026-12, live ≥ 2027-01.

### Sourcing invariant — no unsourced figure renders

A monthly point (historical or live) is an **atomic cited unit**: every number
inside it (NAV, and holdings / 6-month returns / switches when present) is
covered by that point's `asOf` + `source`. Enforced in three places:

1. **Parser (`parsePaperTrackFile`)** — a point is dropped and reported in
   `issues` (shown on the page under "data issue(s) — invalid points hidden")
   when any of these is true:
   - live `points`: `month` is not `YYYY-MM` or predates `2027-01`, or is a
     duplicate month (first occurrence kept); `asOf` missing/invalid, or
     `source` empty; any of `nav.M2` / `nav.M4` / `nav.SPY` missing, non-finite
     or `<= 0`; `holdings.M2` is not exactly 3 distinct basket names with a
     finite `return6mPct`, or `holdings.M4` is not exactly the 7 basket names;
     `switches.M2` / `switches.M4` missing or not non-negative integers.
   - historical `historicalPoints`: `month` is not `YYYY-MM`, is before
     `2025-01` (Dec 2024 baseline) or after `2026-12` (live months belong in
     `points`), or is a duplicate; `asOf` / `source` / `nav` exactly as for a
     live point; **if supplied**, `holdings` and `switches` are validated
     exactly as for a live point.
2. **UI (`PaperTrackView`)** — only parsed points reach the view, so a dropped
   point's numbers never appear anywhere (chart, stats, holdings, table).
3. **Test guard (`src/lib/paperTrack.test.ts`)** — the committed
   `momentum_paper_track.json` must parse with **zero** issues, and is
   contents-agnostic: every committed live/historical point must survive
   validation (no silent drops, no invented points). Empty-state rendering and
   freshness are covered on synthetic empty fixtures.

### Chained NAV series — continuous across Jan 2027 (issue #99)

`buildTrackSeries(historicalPoints, points)` builds one index series (baseline = 100):

- **With historical points:** starts at `2024-12 = 100`. Each historical point
  is `nav / 10,000 × 100`. The **handoff level** is the last historical point
  (or, if the last historical month is before Dec 2026, that level carried
  forward to a `2026-12` **anchor** — derived, `asOf: null`, no return invented,
  never a table row). Each live point is chained onto the handoff:
  `handoff × live nav / 10,000`. There is **no reset** at Jan 2027.
- **Without historical points:** exactly the issue #97 series — `2026-12 = 100`
  then `live nav / 10,000 × 100`.

### Derived figures (computed from cited points, never stored)

| Displayed figure | Derivation | Source label on page |
|------------------|------------|----------------------|
| NAV growth index | `nav / 10,000 × 100`; live chained onto the historical handoff when historical points exist | simulated + live source lines under the chart |
| Monthly return | `level_t / level_{t-1} − 1` (baseline 100 for the first month of each segment) | footnote under the monthly table |
| Cumulative return (since Dec 2024) | `chained level_t / 100 − 1` | same footnote |
| Cumulative return (since live start) | `live nav_t / 10,000 − 1` | live scope block |
| Max drawdown | worst peak-to-trough on the chained (or live-only) NAV, initial peak = the segment baseline | same footnote |
| Win months `n/N` | months with positive monthly return / monthly points in that scope | scope title shows the denominator: `N months: H simulated + L live` for since-Dec-2024, `L months` for live |
| Switches `n` | sum of per-point `switches`; `—` when any month in the scope supplied none | same footnote |

**Two stat scopes** (`stats.sinceDec2024`, `stats.sinceLiveStart`):

- **Since Dec 2024** — all months (simulated + live), chained, denominator =
  historical + live months. Shown whenever historical points exist. If any
  historical month has no `switches`, the switches figure is `—` (not a partial
  sum).
- **Since live start (Jan 2027)** — live months only, from the 31 Dec 2026
  baseline, denominator = live months. Shown whenever live points exist;
  otherwise a `LIVE PAPER — STARTS JAN 2027 (0 live months)` notice.

Holdings are shown for the **latest live point only** (CURRENT HOLDINGS) with
that point's `source` + `asOf` — historical holdings, even if supplied, are
never presented as current holdings.

## Rendering — historical vs live (issue #99)

- **Header chips:** `simulated backtest → live paper` (both) or
  `simulated backtest · live paper starts Jan 2027` (historical only), amber.
- **Banner:** `SIMULATED BACKTEST — not live paper results`, stating the
  Dec 2024 baseline, the historical month range and count, the latest simulated
  source/as-of, and that live paper starts Jan 2027 from the 31 Dec 2026 baseline.
- **Chart:** the historical segment is a **dashed** polyline over a **shaded**
  region labelled `SIMULATED BACKTEST`; the live segment is **solid**; a dashed
  vertical **divider** at the handoff (Dec 2026 anchor) is labelled
  `LIVE PAPER →`. The two polylines meet at the identical handoff vertex, so the
  line is continuous with no reset. Legend adds `simulated backtest (Dec 24 →
  Dec 26)` and `live paper (Jan 27 →)`.
- **Monthly table:** every month, newest first, each row tagged `SIM` (grey) or
  `LIVE` (green); cumulative is chained to the Dec 2024 baseline.

## Refresh contract — what Muse supplies vs what is automatic

| Data | Owner | Cadence / trigger | Mechanism |
|------|-------|-------------------|-----------|
| `historicalPoints[]` (NAV M2/M4/SPY, `asOf`, `source`; optional holdings/switches) | **Muse** | One-off backfill (Dec 2024 baseline, Jan 2025 → Dec 2026) | Commit `momentum_paper_track.json` on `main`; no code change needed |
| `points[]` (NAV M2/M4/SPY, holdings + 6m returns, switches, `asOf`, `source`), `updated` | **Muse** | Monthly, after the last trading day of each month (first point after 31 Dec 2026 closes) | Commit `momentum_paper_track.json` on `main`; no code change needed |
| Serving + validation + stats + freshness | **Automatic** | `/api/paper-track`, 10-min TTL (same bound as `/api/valuation`) | `src/app/api/paper-track/route.ts` |
| Rendering (`/paper-track`) | **Automatic** | On page load | `PaperTrackPanel` → `PaperTrackView` |

Nothing in the app fetches prices, computes holdings or invents a NAV — if the
file is empty, the page shows the explicit empty state.

## Empty and stale states

`deriveFreshness()` in `src/lib/paperTrack.ts` is about the **live paper track
only** (the monthly-updating segment):

- **empty** — no live `points` and today is on/before `2026-12-31 + staleAfterDays`.
  With no historical points the page shows **"Paper track starts Jan 2027"**, the
  rules, and no numbers or chart. With historical points, the simulated
  backtest renders and the live chip reads `live paper awaiting first point`.
- **fresh** — latest live point's `asOf` is within `staleAfterDays` (45) of today.
  Chip `fresh`; live stats/chart/holdings/table render.
- **stale** — explicit banner **"Stale since `<date>` — not current."** with the
  reason, a `STALE since <date>` chip, and the live blocks dimmed. Applies when:
  - live points exist and today is more than `staleAfterDays` after the latest
    live point's `asOf` (`staleSince` = `asOf + staleAfterDays`); or
  - no live points exist and today is past `2026-12-31 + staleAfterDays`
    (`staleSince` = `2027-02-14` by default) — no monthly point received since
    the baseline.

The historical segment is a fixed backtest: it is not freshness-checked, but
every historical point carries its own `asOf` + `source`, and the banner shows
the latest simulated source/as-of.

## Verification

```bash
npx vitest run src/lib/paperTrack.test.ts src/components/paper-track/PaperTrackView.test.ts src/app/api/paper-track/route.test.ts
npm test            # full suite, includes the committed-file guard
npx tsc --noEmit
npm run build
```
