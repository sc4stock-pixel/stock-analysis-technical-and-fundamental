# Momentum top-3 + cash rule — locked-period validation (issue #93)

**Analysis only.** No live strategy, config, debrief, ping or order was changed.
Code: `scripts/momentum_rotation_backtest.py` · tests: `scripts/test_momentum_rotation.py` (26 tests) ·
compact results: `docs/momentum-rotation-results.json`.

## Verdict

The selection-period winner does not confirm out of sample. Ranked on the selection period
(2013-06 → 2022-12, net Sharpe), **M3 Top-3 + cash is #1 (1.41)** ahead of M2 (1.32), M4 (1.22),
M1 (1.01), M5 (0.80). In the locked period (2023-01 → 2026-11) M3 is the **weakest of the three
momentum variants**: net CAGR 51.3% vs M2 62.6% and M1 63.5%; net Sharpe 1.31 vs M2 1.50 and
M4 1.73; and the equal-weight basket M4 beat M3 on **every** metric (CAGR 52.5%, maxDD 15.6% vs
21.3%, Sharpe 1.73 vs 1.31). M3's only locked-period edge over M2 is a 1.0pp lower max drawdown
(21.3% vs 22.3%) — bought with 11.3pp of annual return.

The cash rule did what it is designed to do in the period that contained a bear market (2022 sits
inside the selection window: M3 was in cash for 8 of 12 months in 2022, 7 of them 100% cash, and
2022 was −30.3% vs −43.0% for M2). The locked window had no sustained basket-wide drawdown, so the
rule only cost return: it went 100% cash in Jan 2023 (missing the rebound — 2023 +78.8% vs +118.7%
for M2) and again in May 2025. With a 47-month locked sample in a single regime, "the cash rule
helps in bear markets" is **not tested here**, only "it did not pay in 2023–2026".

All of this sits on a **survivorship-flattered basket** (today's winners): even M4, the equal-weight
basket with no selection at all, compounded at 30.2% (selection) and 52.5% (locked) against SPY's
11.4% and 19.5%. Most of every variant's excess over SPY is the basket, not the rotation.

## Reconciliation with Muse's quick test — the engine reproduces it exactly

Window Jan 2022 → Dec 2026 (60 months, Dec 2026 month-to-date through 2026-12-24), $10k, gross of costs:

| Variant | This engine (gross) | Muse quick test | Δ | Gross Sharpe (engine / Muse) | MDD (standard) | MDD excl. initial $10k | Muse MDD |
|---|---:|---:|---:|---|---:|---:|---:|
| M1 Top-1 | $27,308 | $27,308 | 0 | 0.60 / 0.60 | 60.6% | 50.3% | 50.3% |
| M2 Top-3 | $40,562 | $40,562 | 0 | 0.93 / 0.93 | 42.8% | 34.2% | 34.2% |
| M3 Top-3 + cash | $37,343 | $37,343 | 0 | 0.92 / 0.92 | 30.1% | 21.1% | 21.1% |
| M4 EW all 7 | $31,087 | $31,087 | 0 | 0.90 / — | 45.3% | — | — |
| M5 SPY | $16,659 | $16,659 | 0 | 0.74 / — | 23.9% | — | — |

Final values match to the dollar on all five variants and Sharpe to two decimals on the three Muse
quoted. The maxDD difference is a definition difference, not a data difference: Muse's maxDD starts
the running peak at the first month-end (the initial $10k is excluded from the peak); this engine's
primary maxDD is the standard one where the starting capital is the first peak. Both are shown for
the reconciliation; **all tables below use the standard definition** (peak includes the starting $10k).

QQQ reference (same window, buy-and-hold, gross): $17,640, CAGR 12.0%.

## Method

- **Basket**: AAPL, MSFT, GOOGL, META, AMD, NVDA, TSM. Market benchmark SPY (M5). QQQ is a
  reference only, never ranked.
- **Prices**: monthly adjusted closes from Yahoo Finance daily history (`auto_adjust=True`: splits
  and dividends), taken as the last trading bar of each calendar month. Daily bars and date ranges
  per symbol are in the coverage table.
- **Signal**: at the close of month t-1, score = P[t-1] / P[t-1−L] − 1 with L = 6 months (3 and 12
  in the exploratory sensitivity only). Hold during month t; month t's return = P[t]/P[t-1] − 1.
  No look-ahead: the score for holding month t never uses a close after month t-1.
- **Analysis window**: starts 2013-06, the first holding month for which a 12-month lookback exists
  for every name (META listed 2012-05-18; its first month-close is 2012-05). All lookbacks share the
  same months.
- **Split** (declared before running):
  - **Selection** 2013-06 → 2022-12 — **115 months** (rank variants here).
  - **Locked** 2023-01 → 2026-11 — **47 months** (~3.9 years, ≥ 3 years) — reported, not re-tuned.
  - **Full** 2013-06 → 2026-11 — **162 months** — context only, labelled flattered.
- **Each period starts flat** (100% cash) at the close of the month before its first holding month;
  nothing carries in from an earlier period.
- **Variants** (exactly 5, declared up front): M1 Top-1 all-in; M2 Top-3 equal-weight; M3 Top-3
  with only positive-6m-return names held and unfilled slots in cash; M4 equal-weight all 7, monthly
  rebalance; M5 SPY buy-and-hold. Ties broken alphabetically (deterministic; does not occur on real
  data — checked).
- **Costs** (identical for all variants): **0.10% one-way on traded notional**, where traded notional
  = Σ |weight change| across names at each month-end rebalance. A full top-1 name switch trades 2.0×
  equity → 0.20% of the portfolio; swapping one name in the top-3 trades 2/3 of equity → 0.067%; an
  unchanged book trades 0. The initial purchase is charged too. Gross and net are both reported.
- **Cash**: 0% assumed on cash (no interest credited). M3 holds each slot at 1/3; unfilled slots earn 0.
- **Statistics** (monthly, month-end equity curve from $10,000): final value, CAGR = (end/start)^(12/n) − 1,
  max drawdown (peak-to-trough on the month-end curve, starting $10k included in the peak), Sharpe =
  mean/std(ddof=1) × √12 on monthly returns with rf = 0, worst month, yearly returns (net, compounded
  within the calendar year; partial years marked by month count), win months = months with net return
  > 0 (n/N), cash months = months with any cash weight > 0 (n/N), switches = months where the held
  set changed vs the previous month (n / rebalances; the first month is the initial purchase, not a
  switch), turnover (total × equity traded), cost drag = gross end / net end − 1.
- **Partial month**: at run time (2026-12-27) December 2026 has bars only through 2026-12-24, so it
  is not a complete month. Selection/locked/full stop at 2026-11; December 2026 MTD is used only in
  the reconciliation window above.

## Data coverage

| Symbol | Daily bars | First date | Last date | Months in window (2013-06..2026-11) | Close 2013-06 | Close 2026-11 |
|---|---:|---|---|---:|---:|---:|
| AAPL | 11,602 | 1980-12-12 | 2026-12-24 | 162 | 12.11 | 354.00 |
| MSFT | 10,276 | 1986-03-13 | 2026-12-24 | 162 | 28.01 | 487.20 |
| GOOGL | 5,624 | 2004-08-19 | 2026-12-24 | 162 | 21.81 | 294.93 |
| META | 3,672 | 2012-05-18 | 2026-12-24 | 162 | 24.63 | 632.99 |
| AMD | 11,790 | 1980-03-17 | 2026-12-24 | 162 | 4.08 | 427.78 |
| NVDA | 7,025 | 1999-01-22 | 2026-12-24 | 162 | 0.33 | 152.31 |
| TSM | 7,348 | 1997-10-09 | 2026-12-24 | 162 | 12.87 | 364.24 |
| SPY | 8,535 | 1993-01-29 | 2026-12-24 | 162 | 127.90 | 730.54 |
| QQQ | 6,993 | 1999-03-10 | 2026-12-24 | 162 | 63.91 | 657.00 |

All 7 basket names + SPY have a close in every one of the 162 window months (META's 2012-05 listing
is the binding constraint on the start date). Closes are split/dividend-adjusted, so the small
per-share numbers for NVDA/AMD in 2013 reflect later splits.

## Selection period — 2013-06 .. 2022-12, 115 months ($10,000 start)

| Variant | Gross $ | Net $ | CAGR (net) | MaxDD (net) | Sharpe (net) | Worst month | Win months | Cash months | Switches | Turnover | Cost drag |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| M1 Top-1 all-in | 293,716 | 273,019 | 41.21% | 64.85% | 1.01 | −41.05% | 66/115 | 0/115 | 36/114 | 73.00× | 7.58% |
| M2 Top-3 equal-weight | 219,170 | 208,161 | 37.27% | 45.27% | 1.32 | −17.30% | 76/115 | 0/115 | 65/114 | 51.52× | 5.29% |
| M3 Top-3 + cash | 233,218 | 221,802 | 38.18% | 33.07% | **1.41** | −17.30% | 72/115 | 12/115 | 66/114 | 50.17× | 5.15% |
| M4 EW all 7 | 126,154 | 125,261 | 30.18% | 45.44% | 1.22 | −16.22% | 79/115 | 0/115 | 0/114 | 7.11× | 0.71% |
| M5 SPY buy-and-hold | 28,047 | 28,019 | 11.35% | 23.93% | 0.80 | −12.49% | 79/115 | 0/115 | 0/114 | 1.00× | 0.10% |

Ranking on selection (net Sharpe): **M3 > M2 > M4 > M1 > M5**. By net CAGR: M1 (41.2%) > M3 (38.2%)
> M2 (37.3%) > M4 (30.2%) > M5 (11.4%). Gross-of-cost Sharpe: M3 1.43, M2 1.34, M4 1.23, M1 1.03, M5 0.80.

Yearly net returns, selection (2013 = Jun–Dec, 7 months; 2022 = the bear market):

| Variant | 2013 | 2014 | 2015 | 2016 | 2017 | 2018 | 2019 | 2020 | 2021 | 2022 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| M1 | +7.9% | +44.9% | +27.2% | +291.1% | −1.5% | +65.3% | +96.7% | +71.8% | +63.3% | −60.9% |
| M2 | +11.7% | +11.9% | +28.0% | +151.6% | +47.4% | +32.0% | +78.0% | +57.0% | +67.0% | −43.0% |
| M3 | +11.7% | +11.9% | +28.0% | +151.6% | +47.4% | +21.9% | +67.8% | +57.0% | +67.0% | −30.3% |
| M4 | +25.6% | +18.0% | +26.9% | +64.4% | +43.0% | +5.0% | +74.4% | +73.3% | +52.8% | −41.6% |
| M5 | +14.7% | +13.5% | +1.2% | +12.0% | +21.7% | −4.6% | +31.2% | +18.3% | +28.7% | −18.2% |

## Locked period — 2023-01 .. 2026-11, 47 months ($10,000 start)

| Variant | Gross $ | Net $ | CAGR (net) | MaxDD (net) | Sharpe (net) | Worst month | Win months | Cash months | Switches | Turnover | Cost drag |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| M1 Top-1 all-in | 70,899 | 68,596 | **63.50%** | 30.07% | 1.09 | −18.03% | 25/47 | 0/47 | 16/46 | 33.00× | 3.36% |
| M2 Top-3 equal-weight | 68,615 | 67,125 | 62.60% | 22.28% | 1.50 | −11.30% | 32/47 | 0/47 | 27/46 | 21.95× | 2.22% |
| M3 Top-3 + cash | 51,724 | 50,637 | 51.31% | 21.31% | 1.31 | −11.30% | 30/47 | 4/47 | 29/46 | 21.23× | 2.15% |
| M4 EW all 7 | 52,405 | 52,208 | 52.49% | **15.58%** | **1.73** | −9.65% | 31/47 | 0/47 | 0/46 | 3.77× | 0.38% |
| M5 SPY buy-and-hold | 20,093 | 20,073 | 19.47% | 8.33% | 1.49 | −5.57% | 31/47 | 0/47 | 0/46 | 1.00× | 0.10% |

Ranking on locked (net Sharpe): M4 (1.73) > M2 (1.50) > M5 (1.49) > M3 (1.31) > M1 (1.09).
Gross-of-cost Sharpe: M2 1.51, M4 1.73, M3 1.33, M1 1.10, M5 1.49.

Yearly net returns, locked (2026 = Jan–Nov, 11 months):

| Variant | 2023 | 2024 | 2025 | 2026 |
|---|---:|---:|---:|---:|
| M1 | +164.2% | +60.1% | −13.9% | +88.4% |
| M2 | +118.7% | +78.0% | +14.0% | +51.3% |
| M3 | +78.8% | +78.0% | +5.2% | +51.3% |
| M4 | +102.9% | +49.7% | +42.8% | +20.3% |
| M5 | +26.0% | +24.9% | +17.7% | +8.3% |

Full-period yearly returns equal the two tables above to within 0.3pp (2023 differs slightly —
e.g. M1 +163.9% vs +164.2% — because the full period carries a position into Jan 2023 and pays a
switch cost, while the locked period starts from cash).

## Full period — 2013-06 .. 2026-11, 162 months (flattered — the window the variants were chosen on)

| Variant | Gross $ | Net $ | CAGR (net) | MaxDD (net) | Sharpe (net) | Worst month | Win months | Cash months | Switches | Turnover | Cost drag |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| M1 Top-1 all-in | 2,082,428 | 1,870,916 | 47.33% | 64.85% | 1.03 | −41.05% | 91/162 | 0/162 | 53/161 | 107.00× | 11.31% |
| M2 Top-3 equal-weight | 1,503,834 | 1,398,625 | 44.19% | 45.27% | 1.37 | −17.30% | 108/162 | 0/162 | 92/161 | 72.50× | 7.52% |
| M3 Top-3 + cash | 1,206,296 | 1,123,137 | 41.87% | 33.07% | 1.36 | −17.30% | 102/162 | 16/162 | 95/161 | 71.40× | 7.40% |
| M4 EW all 7 | 661,108 | 654,582 | 36.31% | 45.44% | 1.38 | −16.22% | 110/162 | 0/162 | 0/161 | 9.92× | 1.00% |
| M5 SPY buy-and-hold | 56,354 | 56,297 | 13.66% | 23.93% | 0.97 | −12.49% | 110/162 | 0/162 | 0/161 | 1.00× | 0.10% |

Full period is labelled **flattered**: it contains the selection window, so it cannot confirm
anything. It is shown for context only (and matches selection+locked as expected).

## Cash rule (M3) detail

Months with any cash weight, by year (full period): 2018: 1 · 2019: 3 · 2022: 8 · 2023: 2 · 2025: 2
— total 16/162 (selection 12/115, locked 4/47). Slot occupancy (full): 3 slots 146 months, 2 slots 3,
1 slot 4, **0 slots (100% cash) 9**. In 2022 M3 was 100% cash for Jun–Dec 2022 (7 consecutive
months); in the locked period it was 100% cash in 2023-01 and 2025-05 (and 2/3 cash 2025-04).
That is the whole of the cash rule's effect: it avoided 2022's Jun–Dec leg (M3 2022 −30.3% vs M2
−43.0%) and it missed the Jan-2023 rebound (M3 2023 +78.8% vs M2 +118.7%).

## Sensitivity — exploratory, NOT used to select anything

Same split, same months, same 0.10% cost; only the lookback changes, and only M2/M3 are run.

| Lookback | Variant | Selection net $ | Selection CAGR | Selection MaxDD | Selection Sharpe | Locked net $ | Locked CAGR | Locked MaxDD | Locked Sharpe | Locked worst month | Locked cash months |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 3m | M2 | 79,348 | 24.13% | 56.42% | 0.92 | 69,771 | 64.21% | 22.88% | 1.69 | −11.31% | 0/47 |
| 3m | M3 | 98,899 | 27.01% | 33.20% | 1.09 | 47,047 | 48.49% | 21.92% | 1.55 | −11.31% | 4/47 |
| 12m | M2 | 144,680 | 32.16% | 57.25% | 1.14 | 87,209 | 73.84% | 22.10% | 1.72 | −15.72% | 0/47 |
| 12m | M3 | 169,557 | 34.36% | 48.74% | 1.24 | 59,084 | 57.39% | 22.10% | 1.45 | −15.72% | 4/47 |

Same pattern as the 6-month base case: M3 beat M2 on selection
(Sharpe 1.09 vs 0.92 at 3m; 1.24 vs 1.14 at 12m) and lost on locked CAGR and Sharpe under both
lookbacks (3m: 48.5% vs 64.2%, 1.55 vs 1.69; 12m: 57.4% vs 73.8%, 1.45 vs 1.72), with max drawdown
roughly equal (21.9 vs 22.9; 22.1 vs 22.1). Full-period figures: 3m M2 34.64%/Sharpe 1.16, M3
32.91%/1.23; 12m M2 43.11%/1.32, M3 40.67%/1.30.

## Costs

0.10% one-way on traded notional, applied identically to every variant, both gross and net
reported. Turnover is the dominant cost for the concentrated variants: over the full period M1
traded 107× equity (cost drag 11.3%), M2 72.5× (7.5%), M3 71.4× (7.4%), M4 9.9× (1.0%), M5 1.0×
(0.1%). In the locked period the drag is smaller (M1 3.4%, M2 2.2%, M3 2.2%, M4 0.4%, M5 0.1%)
because momentum switches less often in a trending market (switches locked: M1 16/46, M2 27/46,
M3 29/46 vs selection 36/114, 65/114, 66/114). Cost drag never changes the ordering: gross and net
Sharpe agree on the selection winner (M3) and the locked leader (M4 on Sharpe; M1 on CAGR).

## Survivorship caveat (must read before using any of these numbers)

**The basket is today's winners.** AAPL, MSFT, GOOGL, META, AMD, NVDA, TSM were chosen in Dec 2026
with full knowledge of what they did. Every variant, including M4 with no selection at all, beat
SPY by a wide margin in both periods (locked CAGR: M4 52.5% vs SPY 19.5%). That gap is the basket's
survivorship, not the momentum rule's edge: a 2013 investor could not have known this set would
become the leaders. The M1–M4 vs M5 comparison is therefore **not** evidence that any variant beats
the market; only the M1/M2/M3 vs M4 comparison (rotation vs the same basket held equal-weight) is
informative, and there M3's selection-period edge over M4 (Sharpe 1.41 vs 1.22) failed to confirm
in locked (1.31 vs 1.73).

## Unverified / limitations

- **Single regime in locked**: 47 months (2023-01 → 2026-11) of a strong mega-cap bull run with no
  sustained basket-wide drawdown. The cash rule's protection was only exercised in a real bear
  market during the selection window (2022); it is untested in the locked period.
- **Survivorship**: see above. No attempt was made to reconstruct a point-in-time universe.
- **Monthly rebalancing at month-end close**: no slippage beyond the 0.10% cost, no intra-month
  stop, no tax, no borrow; fills assumed at the month-end close price. Real execution would face
  closing-auction liquidity on smaller names and possible month-end timing noise.
- **Muse's quick-test maxDD** is reproduced only under the peak-excludes-initial-$10k definition
  (exact match on all three quoted figures); the report's primary maxDD is the standard definition
  and is deeper. Which convention Muse/Steven prefer is a presentation choice, not a data issue.
- **Data**: Yahoo Finance `auto_adjust=True` monthly closes; not cross-checked against a second
  vendor. META's 2012-05-18 listing sets the 2013-06 analysis start; no data before that.
- **One issue per run, analysis only**: no live strategy/config/debrief/ping change, no orders, no
  paid API calls, no workflow dispatch. Adoption is Steven's call separately from this report.

## Reproduce

```bash
# fetch max daily history (yfinance) and run
python3 scripts/momentum_rotation_backtest.py --out-json docs/momentum-rotation-results.json
# or with a pre-fetched prices JSON: {"SYMBOL": {"rows": [[date, o, h, l, c, v], ...]}}
python3 scripts/momentum_rotation_backtest.py --prices prices.json --out-json docs/momentum-rotation-results.json
# tests
python3 -m pytest scripts/test_momentum_rotation.py -q   # 26 passed
```
