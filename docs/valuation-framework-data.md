# Valuation framework — data model, page fields, refresh contract (issue #95)

Pilot: **1810.HK (Xiaomi) only** until Steven approves widening.
Scope: the web app's FUNDAMENTAL tab + its data plumbing. No strategy, signal,
debrief, ping or alerting changes.

The 6-step framework (approved by Steven 25 Dec 2026):

| # | Step | Page field |
|---|------|-----------|
| 1 | 5-year sourced history — sales, margins, cash, returns | `steps.history` |
| 2 | 3–5 value drivers | `steps.drivers` |
| 3 | bear/base/bull case values (a range, not one number) | `steps.cases` |
| 4 | implied growth at today's price (reverse model) vs history | `steps.impliedGrowth` |
| 5 | growth + exit multiple needed for 15%/yr over 5 years | `steps.requiredReturn` |
| 6 | post-earnings update: what broke / what holds | `steps.postEarnings` |

## Files

| File | Role |
|------|------|
| `valuation_analyses.json` (repo root) | **Muse-supplied content**, keyed by symbol. The only place analysis numbers live. |
| `src/lib/valuation.ts` | Types + pure validation / sanitising / freshness / range / formatting. |
| `src/app/api/valuation/route.ts` | `GET /api/valuation?symbol=X` — serves the parsed analysis + freshness verdict. |
| `src/components/fundamental/ValuationPanel.tsx` | Client container in the FUNDAMENTAL tab (fetch + loading/error). |
| `src/components/fundamental/ValuationView.tsx` | Pure presentational view of the 6 steps (server-render tested). |
| `src/components/fundamental/ValuationFigure.tsx` | Renders a number with its source + as-of date; hides unsourced figures. |
| `src/components/FundamentalReport.tsx` | Mounts `<ValuationPanel ticker={ticker} />` between the charts and the prompts. |

## Sourcing invariant — no unsourced figure renders

Every number is a `SourcedFigure`:

```json
{ "value": 457.29e9, "unit": "RMB", "source": "Xiaomi FY2025 Annual Report p. 42", "asOf": "2026-03-24" }
```

- `value`: finite number
- `unit`: one of `pct` | `x` | `HKD` | `RMB` | `USD` | `yrs`
- `source`: non-empty citation string (shown next to the number)
- `asOf`: ISO date or timestamp (`YYYY-MM-DD` or full ISO)

Enforced in three places:

1. **Parser (`parseValuationFile`)** — an invalid/unsourced figure is replaced by
   `null` and reported in `issues` (surfaced on the page under "data issue(s)").
2. **UI (`renderableFigure` in `ValuationFigure.tsx`)** — even if an unsourced
   figure reached the client, the number is not rendered; the page shows
   `— unsourced (hidden)` instead.
3. **Test guard (`src/lib/valuation.test.ts`)** — the committed
   `valuation_analyses.json` must parse with **zero** issues, so a future commit
   with an unsourced figure fails `npm test`.

Text claims (driver detail, post-earnings items) carry their own `source` +
`asOf` citation; if missing, the page shows `citation missing` and the parser
reports an issue. Put numeric claims in a `figure`, not in prose.

## Schema (`valuation_analyses.json`, `schemaVersion: 1`)

```jsonc
{
  "schemaVersion": 1,
  "updated": "2026-12-27T04:20:00Z",
  "analyses": {
    "1810.HK": {
      "symbol": "1810.HK",
      "name": "Xiaomi",
      "analyst": "Muse",
      "status": "complete",              // "awaiting-analysis" | "partial" | "complete"
      "analysedAt": "2026-12-27",        // ISO date this analysis was produced
      "basedOnPeriod": { "label": "Q3 2026", "endDate": "2026-09-30" },
      "staleAfterDays": 120,             // optional; default 120
      "steps": {
        "history": {
          "asOf": "2026-12-27",
          "years": [                       // exactly 5 fiscal years (oldest → newest)
            {
              "fiscalYear": "FY2025",
              "endDate": "2025-12-31",
              "figures": {
                "revenue":         { "value": 457.29e9, "unit": "RMB", "source": "…", "asOf": "…" },
                "grossMargin":     { "value": 22.3,     "unit": "pct", "source": "…", "asOf": "…" },
                "operatingMargin": { "value": 7.1,      "unit": "pct", "source": "…", "asOf": "…" },
                "fcf":             { "value": 21.37e9,  "unit": "RMB", "source": "…", "asOf": "…" },
                "roe":             { "value": 15.6,     "unit": "pct", "source": "…", "asOf": "…" }
              }
            }
          ]
        },
        "drivers": {
          "asOf": "2026-12-27",
          "items": [                       // 3–5 items
            { "name": "…", "detail": "…", "figure": { /* SourcedFigure, optional */ }, "source": "…", "asOf": "…" }
          ]
        },
        "cases": {
          "asOf": "2026-12-27",
          "bear": { "valuePerShare": { /* HKD SourcedFigure */ }, "assumptions": [ { "label": "…", "text": "…", "figure": { /* optional */ } } ] },
          "base": { "valuePerShare": { /* … */ }, "assumptions": [] },
          "bull": { "valuePerShare": { /* … */ }, "assumptions": [] }
        },
        "impliedGrowth": {
          "asOf": "2026-12-27",
          "price":         { "value": 25.22, "unit": "HKD", "source": "Yahoo Finance close", "asOf": "2026-12-24" },
          "impliedGrowth": { "value": 14.2,  "unit": "pct", "source": "…", "asOf": "…" },
          "historical": [ { "label": "5-yr revenue CAGR", "figure": { /* … */ } } ],
          "method": "…", "source": "…"
        },
        "requiredReturn": {
          "asOf": "2026-12-27",
          "targetReturn":        { "value": 15,   "unit": "pct", "source": "Framework target (approved 2026-12-25)", "asOf": "2026-12-25" },
          "horizonYears":        { "value": 5,    "unit": "yrs", "source": "Framework target (approved 2026-12-25)", "asOf": "2026-12-25" },
          "requiredGrowth":      { "value": 18.4, "unit": "pct", "source": "…", "asOf": "…" },
          "requiredExitMultiple":{ "value": 22.5, "unit": "x",   "source": "…", "asOf": "…" },
          "currentMultiple":     { "value": 19.8, "unit": "x",   "source": "…", "asOf": "…" },
          "method": "…", "source": "…"
        },
        "postEarnings": {
          "period": { "label": "Q3 2026", "endDate": "2026-09-30" },
          "updatedAt": "2026-12-27",
          "broke": [ { "text": "…", "figure": { /* optional */ }, "source": "…", "asOf": "…" } ],
          "holds": [ { "text": "…", "figure": { /* optional */ }, "source": "…", "asOf": "…" } ]
        }
      }
    }
  }
}
```

Notes on validation (`parseValuationFile` reports these in `issues`):

- `history.years` should have 5 entries; each year's `endDate` must be ISO.
- `drivers.items` should have 3–5 entries; each needs `name`, `detail`, `source`, `asOf`.
- `cases` needs all three scenarios for a range; `bear <= base <= bull` is checked.
- A single sourced case value is **never** shown as "the value": `caseRange()` needs
  at least two sourced points, otherwise the page shows "Case range unavailable".
- Any figure missing `value` / `unit` / `source` / `asOf` is hidden and reported.

## Refresh contract — what refreshes automatically vs what Muse supplies

| Data | Owner | Cadence / trigger | Mechanism |
|------|-------|-------------------|-----------|
| `fundamentals_cache.json` (latest 6 periods IS/BS/CF) | **Automatic** | Weekly GHA (`update-av-earnings.yml`, Sun 05:00 UTC) + `workflow_dispatch` | Existing `scripts/fetch_fundamentals.py` |
| `av_earnings_cache.json` (quarterly EPS) | **Automatic** | Same weekly GHA | Existing `scripts/fetch_av_earnings.py` |
| Latest cached period + cache `updated` stamp (shown in the panel, used for staleness) | **Automatic** | `/api/valuation` reads the two caches above (10-min TTL, same as `/api/fundamentals`) | `src/app/api/valuation/route.ts` |
| All 6 steps' content (`steps.*`), `analysedAt`, `basedOnPeriod`, cases, assumptions, implied growth, required return, post-earnings update | **Muse** | After each earnings release (and annually for the 5-year history) | Commit to `valuation_analyses.json` on `main`; no code change needed |

Why the 5-year history is Muse-supplied, not auto-derived: the existing
fundamentals cache holds only 6 recent periods for US names and 2 halves for
1810.HK (and Yahoo's annual series for 1810.HK starts at FY2022), so a 5-year
sourced history cannot be rebuilt from the cache. Muse supplies the five annual
figures with their annual-report citations.

Price used in step 4 is a `SourcedFigure` in the analysis (e.g. a Yahoo Finance
close with its date); the page does not substitute a live quote.

## Empty and stale states (never silently show old analysis as current)

`deriveFreshness()` in `src/lib/valuation.ts`:

- **not yet analysed** — no entry for the symbol, or the entry has
  `status: "awaiting-analysis"` / no step content. The page shows
  "Not yet analysed for `<symbol>`" and each of the 6 step sections shows
  "Not yet analysed — awaiting Muse analysis."
- **stale** — any of:
  - the existing caches hold a reporting period ending **after**
    `basedOnPeriod.endDate` → `staleSince` = that newer period end date;
  - `analysedAt` is older than `staleAfterDays` (default 120) →
    `staleSince` = `analysedAt` + N days;
  - a content-bearing analysis has no valid `analysedAt` (cannot prove freshness).

  When several reasons apply, `staleSince` is the earliest date it became stale.
  The page shows a top banner **"STALE since `<date>` — not current."** with the
  reasons and the last-analysis metadata, a `STALE since <date>` chip, and the
  figures are dimmed. Nothing is hidden silently and nothing old is presented as
  current.
- **fresh** — based on the latest cached period (or newer) and within the age
  limit; the page shows "Analysed `<date>` · based on `<period>` (ended `<date>`)".

The freshness sentinel (`src/lib/freshness.ts` / Pipeline Health Probe) is
deliberately **not** extended with `valuation_analyses.json` — that would change
alerting behaviour, which is out of scope for this issue.

## Pilot scope and widening

- Only `1810.HK` has a slot in `valuation_analyses.json` (currently
  `status: "awaiting-analysis"`; Muse fills the 6 steps as data). Every other
  symbol renders the explicit "not yet analysed" state.
- Widening = adding an entry to `analyses` for another symbol once Steven
  approves. No code change, no hardcoded numbers.

## Verification

```bash
npx vitest run src/lib/valuation.test.ts src/components/fundamental/ValuationView.test.ts
npm test            # full suite, includes the committed-file sourcing guard
npx tsc --noEmit
npm run build
```
