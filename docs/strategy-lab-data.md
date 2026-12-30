# Strategy Lab — data model, page fields, refresh contract (issue #103)

The permanent record of the monthly strategy scout and of every approved
strategy's paper track: scout ideas no longer get lost in chat. Approved by
Steven 30 Dec 2026. **Paper only — no money moved.**

- **Muse** supplies all content as data (`strategy_lab.json`, plus the existing
  `momentum_paper_track.json`).
- **Kestrel** supplies plumbing/display only — nothing here computes holdings or
  NAV from prices, and no candidate, number or verdict is invented.

## Where it lives (layout assessment)

The main dashboard (`/`) already stacks Digest, Config, Macro (US/HK), Alerts,
Portfolio Summary, Open Positions, NAV, Rotation, Trade Log and the stock cards
(see the issue #97 assessment). The Strategy Lab therefore lives on its **own
route, `/strategy-lab`**, reached by **one** `🧪 STRATEGY LAB` link in the
dashboard header. `/paper-track` (the momentum M2 vs M4 display) keeps working
unchanged — same route, same components, same data file.

## Files

| File | Role |
|------|------|
| `strategy_lab.json` (repo root) | **Muse-supplied data**, `schemaVersion: 1`. Scout log (`candidates[]`) and any additional approved strategy tracks (`tracks[]`). Seeded empty — awaiting Muse's first data commit. |
| `src/lib/strategyTrack.ts` | Generic track engine: types, validation, chained series, monthly rows, stats, freshness, formatting. |
| `src/lib/strategyLab.ts` | Scout-log + lab-file parser, momentum adapter (`momentumTrackDefinition`), resolver (`resolveStrategyLab`). |
| `src/app/api/strategy-lab/route.ts` | `GET /api/strategy-lab` — serves the resolved lab (raw main fetch, 10-min TTL, bundled fallback). |
| `src/app/strategy-lab/page.tsx` | Dedicated route (server component wrapper + metadata). |
| `src/components/strategy-lab/StrategyLabPanel.tsx` | Client container (fetch + loading/error). |
| `src/components/strategy-lab/StrategyLabView.tsx` | Pure presentational view (server-render tested): scout log + track cards. |
| `src/components/strategy-lab/StrategyTrackChart.tsx` | Generic SVG NAV-growth chart: dashed/shaded simulated segment, solid live segment, divider at live start, label thinning for any point count. |
| `src/app/page.tsx` | Adds the single `🧪 STRATEGY LAB` link in the dashboard header. |
| `src/app/paper-track/*`, `src/lib/paperTrack.ts` | **Unchanged** — `/paper-track` keeps working as before. |

## Existing M2 vs M4 track — read as the first track entry

The momentum track is **not migrated**: `momentum_paper_track.json` stays the
source of truth for M2 / M4 / SPY, and `momentumTrackDefinition()` re-shapes the
already-parsed file (via the existing `parsePaperTrackFile`) into the generalized
track shape as track id `momentum-m2-m4`. It is always listed first.

- Migration path (no code change needed): if Muse later supplies a track with
  `"id": "momentum-m2-m4"` in `strategy_lab.json`'s `tracks[]`, that entry
  **replaces** the adapter entry (the adapter one is omitted — never duplicated).
- Parity is enforced by test: on the committed `momentum_paper_track.json`, the
  generic engine reproduces the existing paper-track engine's chained series,
  monthly rows and stats (both scopes) for M2 / M4 / SPY.

## Schema — `strategy_lab.json` (`schemaVersion: 1`)

```jsonc
{
  "schemaVersion": 1,
  "updated": "2026-12-30T03:00:00Z",   // when Muse last wrote the file (ISO date or timestamp)
  "staleAfterDays": 45,                 // optional; default for tracks that omit their own
  "candidates": [                       // SCOUT LOG
    {
      "id": "momentum-top3",            // lowercase slug, unique
      "name": "Momentum top-3",
      "proposedDate": "2026-12-20",     // ISO date proposed
      "mechanism": "Equal-weight the top 3 …",   // mechanism summary
      "evidence": "Selection 2013–2022 …",       // evidence summary
      "status": "paper",                // proposed | testing | paper | rejected | parked
      "verdict": "Approved by Steven …",         // optional decision note
      "trackId": "momentum-m2-m4",      // optional link to an existing paper track
      "backtestRef": "docs/momentum-rotation-backtest.md", // optional backtest reference
      "source": "Muse strategy scout — Dec 2026",          // citation (required)
      "asOf": "2026-12-28"              // ISO date of this entry (required)
    }
  ],
  "tracks": [                           // ADDITIONAL APPROVED STRATEGY TRACKS
    {
      "id": "breakout-demo",            // lowercase slug, unique; momentum-m2-m4 replaces the adapter
      "name": "Breakout demo",
      "summary": "Buy 20-day highs, exit on 10-day lows.",   // optional
      "series": [                       // 1+ entries, at least one "strategy"; unique keys
        { "key": "S", "label": "S · breakout", "role": "strategy" },
        { "key": "REF", "label": "REF · benchmark", "role": "reference" }
      ],
      "rules": {
        "lines": ["S: 20-day high entry, 10-day low exit."], // locked rules text, shown verbatim
        "baselineDate": "2026-12-31",   // live baseline date; month must precede liveStartMonth
        "baselineAmount": 10000,        // live baseline amount in `currency`
        "currency": "USD",
        "indexLevel": 100,              // index level at the baseline
        "liveStartMonth": "2027-01"     // first live paper month (YYYY-MM)
      },
      "historical": {                   // optional simulated backtest segment
        "baselineDate": "2024-12-31",   // month must equal baselineMonth and precede startMonth
        "baselineMonth": "2024-12",
        "startMonth": "2025-01",
        "endMonth": "2026-12",          // must precede rules.liveStartMonth
        "baselineAmount": 10000,
        "indexLevel": 100
      },
      "staleAfterDays": 45,             // optional; default from the file
      "updated": "2027-01-30T03:00:00Z", // optional
      "points": [                       // LIVE paper months, month >= liveStartMonth
        {
          "month": "2027-01",
          "asOf": "2027-01-29",         // ISO date (required)
          "source": "Muse — Jan 2027 closes",  // citation (required)
          "nav": { "S": 10100, "REF": 10050 }, // positive finite NAV for EVERY series key
          "holdings": {                 // optional; validated when supplied
            "S": [{ "symbol": "NVDA", "weightPct": 100, "return6mPct": 12.3 }]
          },
          "switches": { "S": 0 }        // optional; every strategy series key, non-negative int
        }
      ],
      "historicalPoints": [             // optional simulated backtest months
        // month within [historical.startMonth, historical.endMonth];
        // asOf, source, nav as for a live point; holdings/switches optional
      ],
      "note": "…"                       // optional free text
    }
  ],
  "note": "…"                           // optional free text
}
```

Notes:

- `holdings` on a point: object keyed by series key, each a non-empty array of
  `{ symbol, weightPct?, return6mPct? }` (distinct symbols, finite numbers).
  For the momentum adapter, holdings cover M2 and M4 only.
- `switches` on a point: object keyed by strategy series key, non-negative
  integers; reference-role keys are allowed but not stored.
- A point without `holdings` / `switches` is still valid; the affected scope
  shows `—` for switches (never a partial sum) and no holdings panel when the
  latest live point supplied none.
- `candidates` and `tracks` must both be present (arrays); the seeded file has
  `[]` for both.
- Candidates are listed newest `proposedDate` first (ties broken by id).

### Sourcing invariant — no unsourced figure renders

A candidate and a monthly point are each an **atomic cited unit**: their
`source` + `asOf` cover every number/text inside them. Enforced in three places:

1. **Parsers** — a candidate or point is dropped and reported in `issues` when:
   - candidate: `id` not a slug / duplicate; `name`, `mechanism`, `evidence`
     missing; `proposedDate` / `asOf` not ISO; `status` not one of
     `proposed / testing / paper / rejected / parked`; `source` empty; `verdict`
     / `trackId` / `backtestRef` supplied but malformed.
   - point: `month` not `YYYY-MM`, outside its segment range, or duplicate
     (first kept); `asOf` invalid; `source` empty; any series key missing from
     `nav` or non-positive/non-finite; `holdings` / `switches` malformed.
   - a candidate whose `trackId` matches no track keeps the candidate but the
     link is hidden and reported (`track reference "…" not found — link hidden`).
2. **UI (`StrategyLabView`)** — only parsed candidates/points reach the view, so
   a dropped entry's content never appears anywhere (cards, chart, stats,
   holdings, table).
3. **Test guards** — the committed `strategy_lab.json` must parse with **zero**
   issues and every supplied candidate/track must survive validation
   (contents-agnostic, issue #100: never assert the committed file is empty;
   empty states are covered on synthetic fixtures). `momentumTrackDefinition`
   is parity-checked against the existing paper-track engine on the committed
   `momentum_paper_track.json`.

### Derived figures (computed from cited points, never stored)

| Displayed figure | Derivation | Source label on page |
|------------------|------------|----------------------|
| NAV growth index | `nav / baselineAmount × indexLevel`; live points chained onto the historical handoff when a historical segment exists | simulated + live source lines under the chart |
| Monthly return | `level_t / level_{t-1} − 1` (baseline level for the first month of each segment) | footnote under the monthly table |
| Cumulative return (since start) | `chained level_t / baselineLevel − 1` | same footnote |
| Cumulative return (since live start) | `live nav_t / rules.baselineAmount − 1` | live scope block |
| Max drawdown | worst peak-to-trough on the chained (or live-only) levels, initial peak = segment baseline | same footnote |
| Win months `n/N` | months with positive monthly return / monthly points in that scope | scope title shows the denominator: `N months: H simulated + L live` for since-start, `L months` for live |
| Switches `n` | sum of per-point `switches` (strategy series); `—` when any month in the scope supplied none | same footnote |

**Two stat scopes** (`stats.sinceStart`, `stats.sinceLiveStart`):

- **Since start** — all months (simulated + live), chained, denominator =
  historical + live months. Shown whenever a historical segment exists.
- **Since live start** — live months only, from the live baseline, denominator
  = live months. Shown whenever live points exist; otherwise a
  `LIVE PAPER — STARTS <MONTH> (0 live months)` notice.

Holdings are shown for the **latest live point only** (CURRENT HOLDINGS) with
that point's `source` + `asOf` — historical holdings, even if supplied, are
never presented as current holdings.

### Chained NAV series — continuous across the live start

`buildTrackSeries(track)` builds one index series:

- **With historical points:** starts at `historical.baselineMonth =
  historical.indexLevel`. Each historical point is `nav / historical.baselineAmount
  × historical.indexLevel`. The **handoff level** is the last historical point
  (or, if the last historical month is before `historical.endMonth`, that level
  carried forward to an `endMonth` **anchor** — derived, `asOf: null`, no return
  invented, never a table row). Each live point is chained onto the handoff:
  `handoff × live nav / rules.baselineAmount`. **No reset** at the live start.
- **Without historical points:** baseline month = `rules.baselineDate`'s month
  at `rules.indexLevel`, then `live nav / rules.baselineAmount × rules.indexLevel`.

## Rendering

- **Scout log** — one card per candidate: name, status chip, date proposed,
  mechanism, evidence, verdict/decision note (`No decision recorded yet.` when
  none), link to its paper track (`#track-<id>`) and/or backtest reference when
  present, source + as-of footer.
- **Track cards** — one card per track (momentum first, then lab tracks in file
  order): name, `paper only · no money moved`, segment chip (`simulated backtest
  → live paper` / `simulated backtest · live paper starts <Mon YY>` / `live
  paper only`), freshness chip, source file, summary, meta line, then:
  - stale banner when stale; hidden-point issue report when `issues.length > 0`;
  - explicit empty state when there are no points at all (`Track starts <Month
    YYYY>`, baseline amount/date, rules lines, no numbers or chart);
  - otherwise: simulated banner (when historical exists), scope blocks with
    denominators, chart card (dashed/shaded `SIMULATED BACKTEST`, dashed
    `LIVE PAPER →` divider at the handoff, solid live segment, continuous
    vertex), current holdings (latest live point, when supplied), monthly table
    (newest first, `SIM`/`LIVE` tags, chained cumulative, each row carries its
    source in the title + as-of), track rules, note.
- **Chart legibility** — x labels thinned to at most 5 ticks, dots only while
  `points ≤ 13`; tested with 1, 6 and 24 monthly points. The SVG scales to
  width (`viewBox` 640×240, `w-full h-auto`); the monthly table scrolls
  horizontally on narrow screens (`overflow-x-auto`).

## Refresh contract — what Muse supplies vs what is automatic

| Data | Owner | Cadence / trigger | Mechanism |
|------|-------|-------------------|-----------|
| `candidates[]` (scout log entries) | **Muse** | Monthly strategy scout; decided entries | Commit `strategy_lab.json` on `main`; no code change needed |
| `tracks[]` (new approved strategy tracks: rules, series, points, historicalPoints) | **Muse** | When Steven approves a strategy for paper tracking; monthly point updates | Commit `strategy_lab.json` on `main`; no code change needed |
| Momentum M2 vs M4 track | **Muse** | Monthly (unchanged, issue #97/#99) | Commit `momentum_paper_track.json` on `main`; read via the adapter |
| Serving + validation + stats + freshness | **Automatic** | `/api/strategy-lab`, 10-min TTL (same bound as `/api/valuation` and `/api/paper-track`) | `src/app/api/strategy-lab/route.ts` |
| Rendering (`/strategy-lab`) | **Automatic** | On page load | `StrategyLabPanel` → `StrategyLabView` |

Nothing in the app fetches prices, computes holdings or invents a NAV — if the
files are empty, the page shows the explicit empty states.

## Empty and stale states

- **Scout log empty** — `No scout candidates recorded yet` (no cards, no
  invented entries).
- **No tracks** — `No paper tracks yet` (only reachable if both the lab tracks
  and the momentum file are unusable; the momentum file's issues are surfaced at
  lab level).
- **Track freshness** (`deriveTrackFreshness`, live paper segment only):
  - **empty** — no live points and today is on/before `rules.baselineDate +
    staleAfterDays`. Chip `awaiting first point` (or `live paper awaiting first
    point` when a historical segment exists). With no historical points the card
    shows `Track starts <Month YYYY>`; with historical points the simulated
    backtest renders and the live chip reads `live paper awaiting first point`.
  - **fresh** — latest live point's `asOf` is within `staleAfterDays` of today.
  - **stale** — explicit banner `Stale since <date> — not current.` with the
    reason, a `STALE since <date>` chip, and the live blocks dimmed. Applies
    when live points exist and today is more than `staleAfterDays` after the
    latest live point's `asOf`, or when no live points exist and today is past
    `baselineDate + staleAfterDays`.
- The historical segment is a fixed backtest: not freshness-checked, but every
  historical point carries its own `asOf` + `source`, and the banner shows the
  latest simulated source/as-of.

## Verification

```bash
npx vitest run src/lib/strategyTrack.test.ts src/lib/strategyLab.test.ts \
  src/app/api/strategy-lab/route.test.ts \
  src/components/strategy-lab/StrategyLabView.test.ts
npm test            # full suite, includes the committed-file guards
npx tsc --noEmit
npm run build
```
