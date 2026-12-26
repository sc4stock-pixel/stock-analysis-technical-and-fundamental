# SuperTrend whipsaw-variant backtest (issue #91)

**Analysis only.** No live config, debrief, ping, or production signal was changed.
Code: `scripts/supertrend_whipsaw_backtest.py` · tests: `scripts/test_supertrend_whipsaw.py` ·
compact results: `docs/supertrend-whipsaw-results.json`.

## Verdict

None of the three anti-whipsaw variants beat the live config (V0) in the locked period.
VA (filtered exit) was the only variant to beat V0 on the selection period (pooled Sharpe
1.66 vs 1.60, CAGR 18.8% vs 16.9%) and that edge reversed out of sample (locked Sharpe 0.92
vs 0.98, CAGR 11.0% vs 11.2%). VB (SMA200 / EMA200 entry filter) cut locked-period trades
by 14–16% (330 → 276 / 283) and max drawdown by 2.6–3.3pp but gave up 15–19pp of return.
VC (2-close hysteresis) was close to neutral in both periods. Whipsaw round trips fell
only modestly under every variant (selection 18.9% of exits → 17.7–18.8%; locked 16.7% →
14.4–16.7%). Every variant — and V0 — underperformed buy-and-hold on total return in both
periods, while beating it on Sharpe and max drawdown.

## Method

- **Universe**: the 17 symbols in `portfolio.json` (8 HK, 9 US).
- **Data**: all daily history Yahoo Finance returns for each symbol (`auto_adjust=True`:
  split- and dividend-adjusted OHLC). Per-symbol bars and date ranges are in the table
  below. MiniMax (`0100.HK`) has only 238 bars (2026-01-09 → 2026-12-24) and exists only
  in the locked period; results are reported with and without it.
- **Indicators**: `_calc_supertrend` and `_calc_sma` imported from
  `scripts/optimize_supertrend.py` (the stack's own exact port of `indicators.py`), with
  ATR period 10 and multiplier 3.0 — the params in `st_params.json` for all 17 symbols.
  SMA50, SMA200 = simple rolling means; EMA200 = `close.ewm(span=200, adjust=False)`,
  masked to NaN until 200 bars of history exist (the stack's `ema()` is defined from
  bar 0; without the mask, short-history symbols 3033.HK and 0100.HK traded on a
  half-formed EMA200).
- **Signal timing (matches live `src/lib/pipeline.ts`)**: the condition is evaluated on
  bar *i*'s close and filled at bar *i+1*'s open. Entry = ST bullish flip AND close >
  filter, or re-entry when ST is already bullish and close crosses above the filter from
  at/below it on the previous bar. Exit = ST bearish flip (unfiltered in the baseline).
- **Engine**: long-only, one position per symbol, all-in (fractional shares), no leverage,
  no carry-in position at period start (each period starts flat; the first possible fill
  is the open of the second bar of the period). Exit and re-entry cannot both happen on
  the same bar (matches the live engine's if/else).
- **Costs** (per side, identical for all variants):
  - HK: stamp duty 0.10% + HKEX trading fee 0.00565% + SFC levy 0.0027% + AFRC levy
    0.00015% + brokerage 0.03% = **0.1385%**, plus **0.05% slippage** → 0.1885% per side.
  - US: zero-commission broker (**0.00%**), plus **0.05% slippage** per side.
  - Entry fills at `open × (1 + slippage) × (1 + commission)`; exit at
    `open × (1 − slippage) × (1 − commission)`.
- **Walk-forward split** (calendar dates, declared before running):
  - **Selection**: 2010-01-01 → 2020-12-31.
  - **Locked**: 2021-01-01 → 2026-12-24.
  - Variants are ranked on the selection period only and then reported on the locked
    period without re-tuning. Ranking metric: pooled Sharpe (total return shown too).
- **Variant count declared up front: 4** — V0, VA, VB, VC. VB is reported as two
  configurations (SMA200 and EMA200 entry filter) because the issue asks for both, so
  there are 5 configurations total. VD (volume-weighted SuperTrend) was **not**
  implemented (phase 2, needs Steven's approval). No SuperTrend period/multiplier sweep.

### Exact rules implemented

| Variant | Entry | Exit |
|---|---|---|
| **V0** baseline | ST flip up AND close > SMA50; or ST bullish AND close crosses above SMA50 | ST flip down (unfiltered) |
| **VA** filtered exit | same as V0 | ST direction bearish **AND** close ≤ SMA50. A bearish flip that occurs while close > SMA50 is ignored (position stays long); the exit fires on the first close at/below SMA50 while ST is still bearish |
| **VB** slower entry filter | ST flip up AND close > **SMA200** (VB_SMA200) or **EMA200** (VB_EMA200); or ST bullish AND close crosses above that filter | ST flip down (unfiltered, as baseline) |
| **VC** hysteresis | a flip up counts only after **2 consecutive closes** in the up direction (flip bar + next bar); entry also requires close > SMA50; the SMA50-reclaim re-entry is kept once the up direction has held 2 closes | a flip down counts only after 2 consecutive closes in the down direction |

### Metric definitions

- **Total return**: final equity / initial equity − 1, mark-to-market (open positions valued
  at the last close). **CAGR** on calendar days. **Max drawdown** on the daily equity curve.
  **Sharpe** = mean daily return / sample stdev × √252, rf = 0.
- **Trades n**: closed trades in the period (open-at-end positions are marked to market but
  not counted as closed trades). **Win rate n/N** = winning closed trades / closed trades.
  **Avg hold** = trade-weighted mean bars from entry fill to exit fill.
- **Whipsaw round trip**: an exit fill followed by a re-entry fill within 10 trading bars
  (bar-index distance ≤ 10). Reported as whipsaws / exits.
- **Pooled**: equal-weight, daily-rebalanced portfolio of all symbols with data in the
  period (a symbol joins at its first bar in the period; flat symbols earn 0 that day).
  Because the strategy sits in cash when out, pooled Sharpe benefits from time in cash.
- **Buy-and-hold (BH)**: same universe and period, close-to-close, no costs.

## Selection period (2010-01-01 → 2020-12-31) — pooled, 16 symbols (no MiniMax yet)

| Variant | Total return | CAGR | Max DD | Sharpe | Closed trades | Win rate | Whipsaws / exits | Avg hold (bars) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| V0 baseline | 457.18% | 16.93% | 11.21% | **1.60** | 512 | 239/512 (46.7%) | 97/512 (18.9%) | 37.9 |
| VA filtered exit | **565.84%** | **18.84%** | 11.35% | **1.66** | 452 | 217/452 (48.0%) | 80/452 (17.7%) | 46.2 |
| VB_SMA200 | 363.73% | 14.99% | 11.01% | 1.56 | 462 | 215/462 (46.5%) | 87/462 (18.8%) | 37.7 |
| VB_EMA200 | 373.52% | 15.21% | 11.21% | 1.55 | 476 | 223/476 (46.8%) | 89/476 (18.7%) | 37.9 |
| VC hysteresis | 477.75% | 17.31% | 13.16% | 1.61 | 504 | 235/504 (46.6%) | 94/504 (18.7%) | 38.3 |
| BH | 1504.23% | 28.74% | 21.33% | 1.52 | — | — | — | — |

Selection ranking by pooled Sharpe: **VA (1.66) > VC (1.61) > V0 (1.60) > VB_SMA200 (1.56) > VB_EMA200 (1.55)**.
Symbols where the variant's total return beat V0 (per-symbol, /17): VA 13, VC 8, VB_SMA200 5, VB_EMA200 4.
Symbols where the variant beat BH: V0 2, VA 4, VC 2, VB_SMA200 3, VB_EMA200 4 (of 17; 16 have data).

## Locked period (2021-01-01 → 2026-12-24) — pooled, 17 symbols

| Variant | Total return | CAGR | Max DD | Sharpe | Closed trades | Win rate | Whipsaws / exits | Avg hold (bars) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| V0 baseline | **88.48%** | **11.23%** | 16.73% | **0.98** | 330 | 150/330 (45.5%) | 55/330 (16.7%) | 36.5 |
| VA filtered exit | 86.37% | 11.02% | 17.19% | 0.92 | 306 | 130/306 (42.5%) | 44/306 (14.4%) | 42.0 |
| VB_SMA200 | 69.22% | 9.23% | **13.42%** | 0.94 | 276 | 131/276 (47.5%) | 46/276 (16.7%) | 36.4 |
| VB_EMA200 | 69.51% | 9.27% | 14.09% | 0.94 | 283 | 133/283 (47.0%) | 47/283 (16.6%) | 36.2 |
| VC hysteresis | 82.41% | 10.62% | 16.41% | 0.93 | 322 | 145/322 (45.0%) | 53/322 (16.5%) | 37.3 |
| BH | 142.91% | 16.07% | 42.59% | 0.78 | — | — | — | — |

Locked ranking by pooled Sharpe: **V0 (0.98) > VB_SMA200 (0.94) = VB_EMA200 (0.94) > VC (0.93) > VA (0.92)**.
Symbols where the variant's total return beat V0: VA 8/17, VC 8/17, VB_SMA200 3/17, VB_EMA200 4/17.
Symbols where the variant beat BH: V0 7/17, VA 5/17, VC 7/17, VB_SMA200 6/17, VB_EMA200 7/17.

**With / without MiniMax (0100.HK)** — pooled, locked:

| Variant | TR with MiniMax | TR without | Sharpe with | Sharpe without |
|---|---:|---:|---:|---:|
| V0 | 88.48% | 87.50% | 0.98 | 0.97 |
| VA | 86.37% | 85.53% | 0.92 | 0.92 |
| VB_SMA200 | 69.22% | 69.99% | 0.94 | 0.95 |
| VB_EMA200 | 69.51% | 70.27% | 0.94 | 0.94 |
| VC | 82.41% | 82.29% | 0.93 | 0.93 |
| BH | 142.91% | 135.84% | 0.78 | 0.76 |

MiniMax does not distort the picture (one trade in the locked period for V0/VA/VC, none
for VB with the 200-bar warm-up; it has no selection-period data).

## Whipsaw counts (summary)

| Variant | Selection whipsaws / exits | Locked whipsaws / exits |
|---|---:|---:|
| V0 | 97/512 (18.9%) | 55/330 (16.7%) |
| VA | 80/452 (17.7%) | 44/306 (14.4%) |
| VB_SMA200 | 87/462 (18.8%) | 46/276 (16.7%) |
| VB_EMA200 | 89/476 (18.7%) | 47/283 (16.6%) |
| VC | 94/504 (18.7%) | 53/322 (16.5%) |

VA removes the most whipsaws (selection −17.5 round trips, locked −20.0% relative) but
pays for it with a longer hold (37.9 → 46.2 bars selection; 36.5 → 42.0 locked) and, out
of sample, a worse win rate and lower Sharpe. VC's hysteresis only removes flips that
reverse within one bar, which are rare in daily data — hence the near-identical counts.

## Verification performed

- **Indicator parity (Python vs TS)**: `supertrend()` in `src/lib/indicators.ts` run via
  Node on AAPL's first 800 bars vs `_calc_supertrend` from `optimize_supertrend.py`:
  direction **800/800** and signal **800/800** bars identical, 0 mismatches.
- **Signal parity with the stack's own construction**: V0 signals vs the `entry_sigs`
  loop in `optimize_supertrend._run_st_backtest` (lines 235–243) across AAPL, 0700.HK,
  NVDA, SPY, 0100.HK: **32,959 bars compared, 0 mismatches**.
- **Engine parity with the stack's backtest**: with my cost constants temporarily aligned
  to the stack's (0.1% commission + 0.05% slippage per side), on the same 500-bar
  windows: AAPL 6 vs 6 trades (23.52% vs 23.45%), 0700.HK 5 vs 5 (−16.85% vs −16.96%,
  matching `st_params.json`'s −16.85%), NVDA 6 vs 6 (35.00% vs 35.37%), SPY 7 vs 7
  (13.81% vs 13.70%). Differences are integer vs fractional share sizing.
- **Unit tests**: `scripts/test_supertrend_whipsaw.py` — **15 passed** (next-bar fill,
  costs, HK vs US cost differential, no same-bar re-entry, whipsaw counting at 10 vs 11
  bars, mark-to-market equity, each variant's rule, equal-weight pooling).

## Not verified / caveats

- No live workflow was run and no paid API was called; all numbers come from the script
  above on Yahoo daily history fetched 2026-12-26 (last bar 2026-12-24).
- Fractional shares, no board-lot constraint (HK lots), no stamp-duty rounding, no
  minimum brokerage, no market impact. Costs are an assumption, stated above, identical
  for all variants.
- Adjusted OHLC (`auto_adjust=True`) is used for both signals and fills; real fills would
  use unadjusted prices.
- Pooled Sharpe is flattered by time in cash (flat symbols earn 0 that day); pooled total
  return is an equal-weight daily-rebalanced average, not a single brokerage account.
- Per-symbol total returns and pooled returns can disagree in ranking (e.g. VA beats V0 on
  8/17 symbols in the locked period yet trails on pooled TR) because pooling rebalances
  daily and weights winners differently from per-symbol compounding.
- 3033.HK has 0 trades in the selection period (listed 2020-08-27; SMA200 not valid before
  the period ends). 0100.HK is locked-period only (238 bars).
- VD (volume-weighted SuperTrend) was not implemented by design.

## Appendix — generated tables

# SuperTrend whipsaw-variant backtest — results (issue #91)

Generated: 2026-12-26T05:18:59.440148+00:00

## Data coverage (all daily history from Yahoo Finance, auto-adjusted)

| Symbol | Name | Exch | Bars | First | Last |
|---|---|---|---:|---|---|
| 9988.HK | Alibaba | HK | 1743 | 2019-11-26 | 2026-12-24 |
| 0700.HK | Tencent | HK | 5564 | 2004-06-16 | 2026-12-24 |
| 1211.HK | BYD | HK | 6054 | 2002-07-31 | 2026-12-24 |
| 1810.HK | Xiaomi | HK | 2086 | 2018-07-09 | 2026-12-24 |
| 0175.HK | Geely | HK | 5238 | 2005-09-29 | 2026-12-24 |
| 3033.HK | HSTech ETF | HK | 1555 | 2020-08-27 | 2026-12-24 |
| AAPL | Apple | US | 11602 | 1980-12-12 | 2026-12-24 |
| MSFT | Microsoft | US | 10276 | 1986-03-13 | 2026-12-24 |
| GOOGL | Alphabet | US | 5624 | 2004-08-19 | 2026-12-24 |
| META | Meta | US | 3672 | 2012-05-18 | 2026-12-24 |
| AMD | AMD | US | 11790 | 1980-03-17 | 2026-12-24 |
| NVDA | NVIDIA | US | 7025 | 1999-01-22 | 2026-12-24 |
| TSM | TSMC | US | 7348 | 1997-10-09 | 2026-12-24 |
| SPY | SPY | US | 8535 | 1993-01-29 | 2026-12-24 |
| QQQ | QQQ | US | 6993 | 1999-03-10 | 2026-12-24 |
| 0939.HK | CCB | HK | 5219 | 2005-10-27 | 2026-12-24 |
| 0100.HK | MiniMax | HK | 238 | 2026-01-09 | 2026-12-24 |

## Selection period — pooled equal-weight portfolio

| Variant | Total return | CAGR | Max DD | Sharpe | Symbols |
|---|---:|---:|---:|---:|---:|
| V0 baseline (live) | 457.18% | 16.93% | 11.21% | 1.60 | 16 |
| VA filtered exit | 565.84% | 18.84% | 11.35% | 1.66 | 16 |
| VB SMA200 entry filter | 363.73% | 14.99% | 11.01% | 1.56 | 16 |
| VB EMA200 entry filter | 373.52% | 15.21% | 11.21% | 1.55 | 16 |
| VC 2-close hysteresis | 477.75% | 17.31% | 13.16% | 1.61 | 16 |
| BH | 1504.23% | 28.74% | 21.33% | 1.52 | 16 |

### Per-symbol — Selection

| Symbol | Variant | TR | CAGR | MaxDD | Sharpe | Trades | Win rate | Avg hold (bars) | Whipsaws |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 9988.HK | V0 | 8.62% | 7.82% | 19.93% | 0.43 | 4 | 2/4 | 26.2 | 1 |
| 9988.HK | VA | 17.61% | 15.92% | 17.40% | 0.70 | 3 | 2/3 | 40.7 | 1 |
| 9988.HK | VB_SMA200 | 1.69% | 1.54% | 9.82% | 0.20 | 1 | 1/1 | 20.0 | 0 |
| 9988.HK | VB_EMA200 | 1.69% | 1.54% | 9.82% | 0.20 | 1 | 1/1 | 20.0 | 0 |
| 9988.HK | VC | 9.26% | 8.40% | 16.44% | 0.44 | 4 | 1/4 | 26.5 | 1 |
| 9988.HK | BH | 23.77% | 21.44% | 31.69% | 0.69 | — | — | — | — |
| 0700.HK | V0 | 608.78% | 19.51% | 34.07% | 0.91 | 33 | 18/33 | 49.8 | 5 |
| 0700.HK | VA | 613.49% | 19.58% | 34.07% | 0.90 | 31 | 18/31 | 55.3 | 5 |
| 0700.HK | VB_SMA200 | 403.29% | 15.84% | 32.03% | 0.79 | 32 | 17/32 | 49.0 | 5 |
| 0700.HK | VB_EMA200 | 400.19% | 15.78% | 38.31% | 0.78 | 34 | 18/34 | 47.0 | 5 |
| 0700.HK | VC | 561.13% | 18.75% | 38.65% | 0.88 | 33 | 17/33 | 50.0 | 5 |
| 0700.HK | BH | 1639.70% | 29.68% | 46.74% | 0.99 | — | — | — | — |
| 1211.HK | V0 | 1190.03% | 26.20% | 60.59% | 0.85 | 30 | 16/30 | 35.1 | 1 |
| 1211.HK | VA | 1365.79% | 27.67% | 52.70% | 0.85 | 27 | 14/27 | 41.8 | 1 |
| 1211.HK | VB_SMA200 | 303.18% | 13.53% | 62.73% | 0.58 | 27 | 13/27 | 29.3 | 0 |
| 1211.HK | VB_EMA200 | 301.80% | 13.49% | 66.75% | 0.57 | 28 | 13/28 | 31.6 | 0 |
| 1211.HK | VC | 940.94% | 23.76% | 61.70% | 0.79 | 29 | 16/29 | 36.2 | 1 |
| 1211.HK | BH | 200.54% | 10.53% | 86.66% | 0.45 | — | — | — | — |
| 1810.HK | V0 | 69.60% | 23.74% | 42.18% | 0.82 | 8 | 3/8 | 24.9 | 1 |
| 1810.HK | VA | 97.80% | 31.65% | 42.18% | 0.95 | 7 | 2/7 | 38.0 | 2 |
| 1810.HK | VB_SMA200 | 157.16% | 46.34% | 24.43% | 1.46 | 3 | 3/3 | 35.7 | 0 |
| 1810.HK | VB_EMA200 | 157.16% | 46.34% | 24.43% | 1.46 | 3 | 3/3 | 35.7 | 0 |
| 1810.HK | VC | 75.84% | 25.55% | 35.49% | 0.87 | 7 | 3/7 | 27.4 | 0 |
| 1810.HK | BH | 96.73% | 31.36% | 61.25% | 0.81 | — | — | — | — |
| 0175.HK | V0 | 670.28% | 20.41% | 59.50% | 0.74 | 34 | 13/34 | 41.5 | 2 |
| 0175.HK | VA | 792.14% | 22.03% | 54.29% | 0.77 | 32 | 13/32 | 46.7 | 3 |
| 0175.HK | VB_SMA200 | 828.54% | 22.48% | 38.16% | 0.87 | 24 | 11/24 | 44.5 | 1 |
| 0175.HK | VB_EMA200 | 776.36% | 21.84% | 38.16% | 0.83 | 27 | 11/27 | 42.5 | 1 |
| 0175.HK | VC | 714.23% | 21.02% | 54.23% | 0.75 | 34 | 15/34 | 40.7 | 2 |
| 0175.HK | BH | 593.89% | 19.28% | 70.90% | 0.61 | — | — | — | — |
| 3033.HK | V0 | 0.00% | 0.00% | 0.00% | 0.00 | 0 | 0/0 | — | 0 |
| 3033.HK | VA | 0.00% | 0.00% | 0.00% | 0.00 | 0 | 0/0 | — | 0 |
| 3033.HK | VB_SMA200 | 0.00% | 0.00% | 0.00% | 0.00 | 0 | 0/0 | — | 0 |
| 3033.HK | VB_EMA200 | 0.00% | 0.00% | 0.00% | 0.00 | 0 | 0/0 | — | 0 |
| 3033.HK | VC | 0.00% | 0.00% | 0.00% | 0.00 | 0 | 0/0 | — | 0 |
| 3033.HK | BH | 10.99% | 35.31% | 12.54% | 1.14 | — | — | — | — |
| AAPL | V0 | 867.44% | 22.94% | 22.37% | 1.29 | 38 | 22/38 | 39.6 | 5 |
| AAPL | VA | 701.52% | 20.85% | 32.41% | 1.10 | 36 | 20/36 | 45.8 | 6 |
| AAPL | VB_SMA200 | 653.10% | 20.17% | 25.07% | 1.20 | 36 | 19/36 | 38.7 | 5 |
| AAPL | VB_EMA200 | 658.09% | 20.24% | 22.49% | 1.19 | 37 | 21/37 | 38.4 | 5 |
| AAPL | VC | 828.99% | 22.49% | 29.80% | 1.25 | 38 | 23/38 | 39.8 | 5 |
| AAPL | BH | 1912.46% | 31.41% | 43.80% | 1.11 | — | — | — | — |
| MSFT | V0 | 56.56% | 4.16% | 31.53% | 0.32 | 41 | 19/41 | 41.0 | 8 |
| MSFT | VA | 38.77% | 3.03% | 33.69% | 0.26 | 38 | 18/38 | 46.2 | 8 |
| MSFT | VB_SMA200 | 39.00% | 3.04% | 35.07% | 0.26 | 39 | 17/39 | 40.9 | 7 |
| MSFT | VB_EMA200 | 40.17% | 3.12% | 34.91% | 0.27 | 40 | 17/40 | 40.9 | 7 |
| MSFT | VC | 76.11% | 5.28% | 35.50% | 0.39 | 41 | 17/41 | 40.8 | 8 |
| MSFT | BH | 822.70% | 22.41% | 28.04% | 0.92 | — | — | — | — |
| GOOGL | V0 | 154.14% | 8.86% | 21.66% | 0.56 | 42 | 23/42 | 32.4 | 8 |
| GOOGL | VA | 208.74% | 10.80% | 21.66% | 0.63 | 35 | 22/35 | 43.6 | 4 |
| GOOGL | VB_SMA200 | 98.56% | 6.44% | 21.97% | 0.45 | 41 | 22/41 | 31.5 | 8 |
| GOOGL | VB_EMA200 | 118.07% | 7.35% | 21.66% | 0.50 | 42 | 23/42 | 31.9 | 8 |
| GOOGL | VC | 172.30% | 9.54% | 22.89% | 0.61 | 41 | 22/41 | 33.0 | 8 |
| GOOGL | BH | 458.72% | 16.95% | 30.87% | 0.73 | — | — | — | — |
| META | V0 | 188.95% | 13.10% | 30.92% | 0.60 | 30 | 16/30 | 40.5 | 6 |
| META | VA | 192.33% | 13.25% | 38.52% | 0.60 | 27 | 13/27 | 47.0 | 5 |
| META | VB_SMA200 | 150.53% | 11.24% | 29.53% | 0.56 | 27 | 14/27 | 41.7 | 5 |
| META | VB_EMA200 | 166.34% | 12.03% | 29.53% | 0.59 | 27 | 14/27 | 41.7 | 5 |
| META | VC | 161.00% | 11.77% | 36.55% | 0.55 | 30 | 14/30 | 40.6 | 6 |
| META | BH | 614.52% | 25.62% | 53.62% | 0.80 | — | — | — | — |
| AMD | V0 | 536.50% | 18.34% | 61.62% | 0.60 | 39 | 18/39 | 36.7 | 7 |
| AMD | VA | 896.24% | 23.27% | 62.37% | 0.70 | 34 | 15/34 | 44.3 | 5 |
| AMD | VB_SMA200 | 804.07% | 22.18% | 48.84% | 0.70 | 30 | 15/30 | 39.5 | 5 |
| AMD | VB_EMA200 | 845.56% | 22.68% | 55.92% | 0.71 | 31 | 15/31 | 39.9 | 5 |
| AMD | VC | 808.23% | 22.23% | 56.17% | 0.68 | 37 | 16/37 | 38.1 | 7 |
| AMD | BH | 845.46% | 22.68% | 84.06% | 0.64 | — | — | — | — |
| NVDA | V0 | 433.50% | 16.46% | 63.85% | 0.66 | 41 | 14/41 | 37.9 | 8 |
| NVDA | VA | 1108.12% | 25.45% | 64.61% | 0.88 | 34 | 13/34 | 49.7 | 6 |
| NVDA | VB_SMA200 | 457.30% | 16.92% | 60.15% | 0.70 | 36 | 12/36 | 37.7 | 8 |
| NVDA | VB_EMA200 | 350.99% | 14.69% | 64.73% | 0.62 | 38 | 12/38 | 37.3 | 8 |
| NVDA | VC | 724.68% | 21.16% | 58.14% | 0.79 | 41 | 15/41 | 37.7 | 8 |
| NVDA | BH | 2971.77% | 36.57% | 56.04% | 0.95 | — | — | — | — |
| TSM | V0 | 408.55% | 15.95% | 35.44% | 0.84 | 40 | 19/40 | 38.0 | 8 |
| TSM | VA | 454.02% | 16.86% | 35.54% | 0.87 | 35 | 18/35 | 45.7 | 4 |
| TSM | VB_SMA200 | 333.21% | 14.27% | 35.44% | 0.78 | 40 | 18/40 | 37.1 | 8 |
| TSM | VB_EMA200 | 375.35% | 15.24% | 35.44% | 0.81 | 40 | 19/40 | 37.9 | 8 |
| TSM | VC | 474.19% | 17.24% | 29.94% | 0.90 | 39 | 21/39 | 38.2 | 8 |
| TSM | BH | 1281.84% | 26.99% | 26.55% | 1.01 | — | — | — | — |
| SPY | V0 | 116.74% | 7.29% | 14.81% | 0.78 | 44 | 24/44 | 39.8 | 12 |
| SPY | VA | 120.09% | 7.44% | 19.72% | 0.75 | 38 | 19/38 | 49.5 | 11 |
| SPY | VB_SMA200 | 56.93% | 4.19% | 17.67% | 0.49 | 45 | 23/45 | 37.4 | 12 |
| SPY | VB_EMA200 | 91.68% | 6.10% | 14.75% | 0.66 | 45 | 24/45 | 38.7 | 13 |
| SPY | VC | 90.40% | 6.03% | 14.84% | 0.64 | 43 | 23/43 | 40.8 | 12 |
| SPY | BH | 310.46% | 13.71% | 33.72% | 0.83 | — | — | — | — |
| QQQ | V0 | 148.76% | 8.65% | 22.14% | 0.79 | 44 | 21/44 | 38.2 | 16 |
| QQQ | VA | 187.17% | 10.07% | 23.79% | 0.85 | 35 | 19/35 | 53.2 | 11 |
| QQQ | VB_SMA200 | 112.42% | 7.10% | 24.84% | 0.65 | 46 | 21/46 | 36.7 | 16 |
| QQQ | VB_EMA200 | 125.57% | 7.68% | 23.27% | 0.70 | 46 | 22/46 | 37.0 | 16 |
| QQQ | VC | 119.64% | 7.42% | 26.84% | 0.66 | 44 | 20/44 | 38.1 | 15 |
| QQQ | BH | 654.71% | 20.19% | 28.56% | 1.04 | — | — | — | — |
| 0939.HK | V0 | -19.87% | -2.00% | 41.89% | -0.06 | 44 | 11/44 | 29.3 | 9 |
| 0939.HK | VA | -18.21% | -1.81% | 49.07% | -0.04 | 40 | 11/40 | 35.7 | 8 |
| 0939.HK | VB_SMA200 | -5.03% | -0.47% | 31.83% | 0.03 | 35 | 9/35 | 30.5 | 7 |
| 0939.HK | VB_EMA200 | -12.78% | -1.24% | 44.09% | -0.02 | 37 | 10/37 | 30.6 | 8 |
| 0939.HK | VC | -23.33% | -2.39% | 38.21% | -0.09 | 43 | 12/43 | 30.0 | 8 |
| 0939.HK | BH | 59.06% | 4.31% | 43.12% | 0.30 | — | — | — | — |

## Locked period — pooled equal-weight portfolio

| Variant | Total return | CAGR | Max DD | Sharpe | Symbols |
|---|---:|---:|---:|---:|---:|
| V0 baseline (live) | 88.48% | 11.23% | 16.73% | 0.98 | 17 |
| VA filtered exit | 86.37% | 11.02% | 17.19% | 0.92 | 17 |
| VB SMA200 entry filter | 69.22% | 9.23% | 13.42% | 0.94 | 17 |
| VB EMA200 entry filter | 69.51% | 9.27% | 14.09% | 0.94 | 17 |
| VC 2-close hysteresis | 82.41% | 10.62% | 16.41% | 0.93 | 17 |
| BH | 142.91% | 16.07% | 42.59% | 0.78 | 17 |

### Per-symbol — Locked

| Symbol | Variant | TR | CAGR | MaxDD | Sharpe | Trades | Win rate | Avg hold (bars) | Whipsaws |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 9988.HK | V0 | -60.47% | -14.40% | 73.74% | -0.34 | 24 | 6/24 | 24.2 | 3 |
| 9988.HK | VA | -69.30% | -17.95% | 74.95% | -0.45 | 24 | 6/24 | 27.3 | 3 |
| 9988.HK | VB_SMA200 | 21.56% | 3.33% | 44.68% | 0.26 | 13 | 4/13 | 27.2 | 1 |
| 9988.HK | VB_EMA200 | -2.92% | -0.50% | 45.32% | 0.10 | 13 | 4/13 | 26.7 | 1 |
| 9988.HK | VC | -43.94% | -9.24% | 65.17% | -0.17 | 20 | 6/20 | 27.7 | 2 |
| 9988.HK | BH | -62.96% | -15.33% | 76.99% | -0.09 | — | — | — | — |
| 0700.HK | V0 | -25.95% | -4.91% | 55.47% | -0.10 | 20 | 6/20 | 29.6 | 1 |
| 0700.HK | VA | -37.80% | -7.65% | 62.24% | -0.21 | 20 | 6/20 | 32.3 | 1 |
| 0700.HK | VB_SMA200 | 68.95% | 9.18% | 34.29% | 0.58 | 11 | 6/11 | 34.6 | 0 |
| 0700.HK | VB_EMA200 | 41.53% | 5.99% | 44.16% | 0.41 | 12 | 6/12 | 33.2 | 0 |
| 0700.HK | VC | 5.76% | 0.94% | 51.34% | 0.16 | 18 | 6/18 | 31.8 | 0 |
| 0700.HK | BH | -28.97% | -5.57% | 72.80% | 0.04 | — | — | — | — |
| 1211.HK | V0 | 1.00% | 0.17% | 53.72% | 0.16 | 17 | 9/17 | 40.6 | 5 |
| 1211.HK | VA | 6.74% | 1.10% | 50.67% | 0.19 | 16 | 8/16 | 45.7 | 4 |
| 1211.HK | VB_SMA200 | -14.43% | -2.58% | 45.62% | 0.04 | 15 | 7/15 | 35.1 | 5 |
| 1211.HK | VB_EMA200 | 1.64% | 0.27% | 44.80% | 0.16 | 15 | 7/15 | 39.1 | 5 |
| 1211.HK | VC | -0.93% | -0.16% | 57.15% | 0.15 | 17 | 10/17 | 40.4 | 5 |
| 1211.HK | BH | -20.50% | -3.77% | 64.98% | 0.14 | — | — | — | — |
| 1810.HK | V0 | 144.98% | 16.20% | 38.00% | 0.66 | 14 | 5/14 | 45.4 | 2 |
| 1810.HK | VA | 135.07% | 15.40% | 43.60% | 0.64 | 13 | 5/13 | 50.8 | 1 |
| 1810.HK | VB_SMA200 | 137.82% | 15.62% | 35.01% | 0.71 | 11 | 5/11 | 48.1 | 2 |
| 1810.HK | VB_EMA200 | 111.89% | 13.41% | 36.80% | 0.64 | 11 | 4/11 | 46.4 | 2 |
| 1810.HK | VC | 184.26% | 19.13% | 36.61% | 0.75 | 13 | 6/13 | 47.6 | 2 |
| 1810.HK | BH | -28.45% | -5.46% | 76.06% | 0.10 | — | — | — | — |
| 0175.HK | V0 | 32.52% | 4.83% | 51.68% | 0.31 | 16 | 5/16 | 42.6 | 1 |
| 0175.HK | VA | 18.39% | 2.87% | 51.68% | 0.25 | 16 | 5/16 | 44.1 | 1 |
| 0175.HK | VB_SMA200 | -49.61% | -10.85% | 66.31% | -0.25 | 16 | 4/16 | 33.5 | 2 |
| 0175.HK | VB_EMA200 | -37.72% | -7.63% | 59.58% | -0.13 | 15 | 4/15 | 34.8 | 2 |
| 0175.HK | VC | 18.08% | 2.82% | 51.83% | 0.25 | 16 | 5/16 | 42.8 | 1 |
| 0175.HK | BH | -38.61% | -7.85% | 77.25% | 0.06 | — | — | — | — |
| 3033.HK | V0 | -28.67% | -5.50% | 45.26% | -0.14 | 21 | 7/21 | 26.1 | 4 |
| 3033.HK | VA | -34.66% | -6.88% | 49.85% | -0.18 | 20 | 6/20 | 30.8 | 4 |
| 3033.HK | VB_SMA200 | -16.19% | -2.91% | 37.31% | -0.08 | 12 | 5/12 | 26.3 | 1 |
| 3033.HK | VB_EMA200 | -22.48% | -4.18% | 37.24% | -0.16 | 13 | 6/13 | 24.2 | 1 |
| 3033.HK | VC | -21.87% | -4.05% | 42.98% | -0.06 | 21 | 6/21 | 26.4 | 4 |
| 3033.HK | BH | -57.99% | -13.52% | 74.73% | -0.19 | — | — | — | — |
| AAPL | V0 | 70.27% | 9.33% | 24.07% | 0.60 | 22 | 11/22 | 38.1 | 3 |
| AAPL | VA | 36.10% | 5.30% | 31.67% | 0.38 | 22 | 10/22 | 39.6 | 4 |
| AAPL | VB_SMA200 | 61.65% | 8.38% | 22.87% | 0.57 | 20 | 11/20 | 38.0 | 2 |
| AAPL | VB_EMA200 | 54.30% | 7.54% | 27.88% | 0.51 | 22 | 11/22 | 36.2 | 3 |
| AAPL | VC | 58.53% | 8.03% | 22.83% | 0.53 | 22 | 9/22 | 38.3 | 3 |
| AAPL | BH | 175.35% | 18.50% | 33.36% | 0.76 | — | — | — | — |
| MSFT | V0 | 115.66% | 13.74% | 17.41% | 0.79 | 20 | 11/20 | 38.6 | 0 |
| MSFT | VA | 111.08% | 13.33% | 21.53% | 0.75 | 19 | 9/19 | 42.9 | 0 |
| MSFT | VB_SMA200 | 65.27% | 8.78% | 19.19% | 0.67 | 17 | 9/17 | 38.6 | 0 |
| MSFT | VB_EMA200 | 38.20% | 5.57% | 24.42% | 0.44 | 19 | 9/19 | 35.7 | 0 |
| MSFT | VC | 100.90% | 12.40% | 23.40% | 0.74 | 20 | 10/20 | 38.7 | 0 |
| MSFT | BH | 125.25% | 14.57% | 37.15% | 0.63 | — | — | — | — |
| GOOGL | V0 | 117.35% | 13.89% | 36.43% | 0.68 | 22 | 12/22 | 41.0 | 6 |
| GOOGL | VA | 134.90% | 15.38% | 39.86% | 0.73 | 20 | 10/20 | 47.6 | 4 |
| GOOGL | VB_SMA200 | 97.35% | 12.06% | 28.16% | 0.68 | 18 | 11/18 | 41.4 | 4 |
| GOOGL | VB_EMA200 | 94.15% | 11.76% | 28.16% | 0.66 | 18 | 11/18 | 41.5 | 4 |
| GOOGL | VC | 91.94% | 11.54% | 37.59% | 0.59 | 22 | 9/22 | 41.0 | 6 |
| GOOGL | BH | 242.88% | 22.93% | 44.32% | 0.81 | — | — | — | — |
| META | V0 | 118.52% | 13.99% | 49.61% | 0.59 | 23 | 8/23 | 37.1 | 6 |
| META | VA | 121.86% | 14.28% | 49.61% | 0.60 | 21 | 7/21 | 41.4 | 4 |
| META | VB_SMA200 | 61.93% | 8.41% | 49.75% | 0.45 | 20 | 7/20 | 38.2 | 6 |
| META | VB_EMA200 | 78.58% | 10.20% | 44.56% | 0.51 | 20 | 7/20 | 38.5 | 6 |
| META | VC | 124.95% | 14.55% | 48.86% | 0.61 | 22 | 9/22 | 39.0 | 6 |
| META | BH | 176.83% | 18.60% | 76.74% | 0.61 | — | — | — | — |
| AMD | V0 | 207.66% | 20.72% | 45.53% | 0.68 | 23 | 12/23 | 28.9 | 4 |
| AMD | VA | 334.38% | 27.90% | 37.16% | 0.81 | 20 | 10/20 | 36.5 | 2 |
| AMD | VB_SMA200 | 168.69% | 18.01% | 45.53% | 0.63 | 19 | 11/19 | 29.5 | 4 |
| AMD | VB_EMA200 | 123.35% | 14.41% | 51.29% | 0.54 | 21 | 11/21 | 28.2 | 4 |
| AMD | VC | 30.71% | 4.59% | 43.00% | 0.31 | 23 | 10/23 | 28.7 | 4 |
| AMD | BH | 421.24% | 31.87% | 65.45% | 0.77 | — | — | — | — |
| NVDA | V0 | 605.43% | 38.72% | 35.83% | 1.10 | 23 | 13/23 | 36.1 | 2 |
| NVDA | VA | 538.28% | 36.42% | 36.75% | 1.03 | 21 | 11/21 | 42.9 | 2 |
| NVDA | VB_SMA200 | 360.49% | 29.16% | 39.26% | 0.95 | 21 | 11/21 | 34.8 | 2 |
| NVDA | VB_EMA200 | 445.93% | 32.89% | 33.08% | 1.04 | 21 | 11/21 | 35.2 | 2 |
| NVDA | VC | 534.14% | 36.27% | 39.79% | 1.05 | 23 | 13/23 | 36.2 | 2 |
| NVDA | BH | 988.87% | 49.19% | 66.34% | 1.02 | — | — | — | — |
| TSM | V0 | 74.75% | 9.80% | 27.08% | 0.48 | 22 | 12/22 | 36.5 | 5 |
| TSM | VA | 94.33% | 11.77% | 26.13% | 0.54 | 20 | 9/20 | 42.0 | 4 |
| TSM | VB_SMA200 | 57.58% | 7.92% | 29.65% | 0.42 | 20 | 11/20 | 36.1 | 4 |
| TSM | VB_EMA200 | 72.18% | 9.53% | 26.70% | 0.48 | 20 | 12/20 | 37.1 | 4 |
| TSM | VC | 96.28% | 11.96% | 21.28% | 0.55 | 22 | 14/22 | 36.7 | 5 |
| TSM | BH | 242.64% | 22.92% | 56.47% | 0.72 | — | — | — | — |
| SPY | V0 | 49.04% | 6.91% | 13.41% | 0.74 | 24 | 12/24 | 37.2 | 5 |
| SPY | VA | 62.82% | 8.51% | 16.37% | 0.85 | 19 | 9/19 | 50.8 | 2 |
| SPY | VB_SMA200 | 23.64% | 3.62% | 25.08% | 0.44 | 25 | 11/25 | 34.4 | 5 |
| SPY | VB_EMA200 | 33.49% | 4.96% | 22.83% | 0.57 | 25 | 11/25 | 35.0 | 5 |
| SPY | VC | 53.40% | 7.43% | 12.82% | 0.78 | 24 | 14/24 | 37.3 | 5 |
| SPY | BH | 117.41% | 13.90% | 24.50% | 0.86 | — | — | — | — |
| QQQ | V0 | 68.62% | 9.15% | 15.76% | 0.75 | 22 | 12/22 | 37.5 | 5 |
| QQQ | VA | 70.72% | 9.37% | 15.94% | 0.72 | 19 | 10/19 | 47.7 | 4 |
| QQQ | VB_SMA200 | 57.45% | 7.90% | 13.63% | 0.72 | 20 | 10/20 | 37.6 | 5 |
| QQQ | VB_EMA200 | 58.27% | 8.00% | 17.06% | 0.71 | 21 | 10/21 | 36.8 | 5 |
| QQQ | VC | 55.13% | 7.63% | 17.75% | 0.64 | 22 | 11/22 | 37.5 | 5 |
| QQQ | BH | 127.99% | 14.81% | 35.12% | 0.72 | — | — | — | — |
| 0939.HK | V0 | 60.03% | 8.20% | 22.38% | 0.55 | 16 | 9/16 | 57.4 | 3 |
| 0939.HK | VA | 63.63% | 8.60% | 22.65% | 0.56 | 15 | 9/15 | 63.9 | 4 |
| 0939.HK | VB_SMA200 | 14.89% | 2.35% | 35.44% | 0.23 | 18 | 8/18 | 47.5 | 3 |
| 0939.HK | VB_EMA200 | 34.32% | 5.07% | 24.52% | 0.38 | 17 | 9/17 | 50.4 | 3 |
| 0939.HK | VC | 63.11% | 8.54% | 20.65% | 0.57 | 16 | 7/16 | 57.5 | 3 |
| 0939.HK | BH | 184.88% | 19.17% | 28.28% | 0.95 | — | — | — | — |
| 0100.HK | V0 | 5.48% | 5.74% | 34.10% | 0.35 | 1 | 0/1 | 23.0 | 0 |
| 0100.HK | VA | 5.48% | 5.74% | 34.10% | 0.35 | 1 | 0/1 | 23.0 | 0 |
| 0100.HK | VB_SMA200 | 0.00% | 0.00% | 0.00% | 0.00 | 0 | 0/0 | — | 0 |
| 0100.HK | VB_EMA200 | 0.00% | 0.00% | 0.00% | 0.00 | 0 | 0/0 | — | 0 |
| 0100.HK | VC | -2.52% | -2.63% | 39.09% | 0.18 | 1 | 0/1 | 24.0 | 0 |
| 0100.HK | BH | -24.93% | -25.92% | 92.94% | 0.50 | — | — | — | — |
