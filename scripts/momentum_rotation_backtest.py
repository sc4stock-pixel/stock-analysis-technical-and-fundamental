#!/usr/bin/env python3
"""
Momentum top-3 + cash rule — locked-period validation on a US basket (issue #93).

Muse's quick test (Jan 2022 - Dec 2026, 5 variants tried on the same 60 months)
produced flattering numbers. This script is the honest check: the same 5
variants, run on the longest window the data allows, split into an earlier
SELECTION period (rank here) and a later LOCKED period (report, no re-tuning).

Variants (exactly 5, declared up front):
  M1  Top-1: all-in the highest 6-month return name.
  M2  Top-3: equal-weight the 3 highest 6-month returns.
  M3  Top-3 + cash: of the top-3 by 6-month return, hold only names with a
      positive 6-month return; unfilled slots sit in cash at 0% (no interest).
  M4  Equal-weight all 7, monthly rebalance (basket benchmark).
  M5  SPY buy-and-hold (market benchmark). QQQ is a reference only, not ranked.

Method (non-negotiable, per the issue):
  - Monthly adjusted closes (Yahoo auto_adjust=True: dividends + splits), taken
    as the last trading bar of each calendar month. Signal at month-end close
    (score = P[t-1] / P[t-1-L] - 1), hold the following month (return
    P[t] / P[t-1] - 1). No look-ahead: the score for holding month t uses only
    closes up to and including month t-1.
  - Analysis window starts 2013-06, the first holding month for which a
    12-month lookback exists for every name (META listed 2012-05-18). All
    lookbacks share the same months so selection/locked are comparable.
  - Split (declared before running):
      SELECTION 2013-06 .. 2022-12  (115 months)
      LOCKED    2023-01 .. 2026-11  ( 47 months, ~3.9 years)
      FULL      2013-06 .. 2026-11  (162 months) — labelled flattered
    Every period starts flat (100% cash) at the close of the month before its
    first holding month; nothing carries in from an earlier period.
  - Costs: 0.10% one-way on traded notional (sum of |weight changes| across
    names), applied identically to every variant. Gross and net both reported.
    Cash earns 0%.
  - Primary sample ends 2026-11: at run time (2026-12-27) December 2026 has
    bars only through 2026-12-24, so it is not a complete month. December 2026
    MTD is used only in the reconciliation window (Jan 2022 - Dec 2026) that
    mirrors Muse's quick test.

Usage:
  python3 scripts/momentum_rotation_backtest.py [--prices prices.json]
        [--out-json path]
Without --prices the script fetches max daily history from yfinance.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

# ─── Universe ────────────────────────────────────────────────────────────────
BASKET = ["AAPL", "MSFT", "GOOGL", "META", "AMD", "NVDA", "TSM"]
MARKET = "SPY"
REFERENCE = "QQQ"
ALL_SYMBOLS = BASKET + [MARKET, REFERENCE]

# ─── Strategy constants ──────────────────────────────────────────────────────
LOOKBACK_MONTHS = 6
TOP_N = 3
COST_RATE = 0.001      # 0.10% one-way on traded notional
CASH_RATE_ANNUAL = 0.0  # 0% assumed on cash; state if interest is credited

# ─── Periods (month keys, inclusive) ─────────────────────────────────────────
SELECTION_START = "2013-06"
SELECTION_END = "2022-12"
LOCKED_START = "2023-01"
LOCKED_END = "2026-11"      # last complete month at run time (2026-12-27)
FULL_START = "2013-06"
FULL_END = "2026-11"
# Reconciliation window mirroring Muse's quick test (60 months, Dec 2026 MTD)
MUSE_START = "2022-01"
MUSE_END = "2026-12"

VARIANTS = ["M1", "M2", "M3", "M4", "M5"]
VARIANT_LABELS = {
    "M1": "M1 Top-1 all-in",
    "M2": "M2 Top-3 equal-weight",
    "M3": "M3 Top-3 + cash",
    "M4": "M4 EW all 7 (basket)",
    "M5": "M5 SPY buy-and-hold",
}


# ─── Monthly price construction ──────────────────────────────────────────────
def monthly_closes(frames: dict[str, pd.DataFrame], symbols: list[str]) -> pd.DataFrame:
    """Last adjusted close of each calendar month per symbol.

    Returns a DataFrame indexed by 'YYYY-MM' (sorted), columns = symbols.
    A symbol with no bar in a month gets NaN (never happens for this liquid
    basket; the guard keeps the engine honest if it ever does).
    """
    cols = {}
    for s in symbols:
        df = frames[s]
        tmp = pd.DataFrame({
            "month": pd.to_datetime(df["Date"]).dt.strftime("%Y-%m"),
            "Close": df["Close"].astype(float),
        })
        # rows are chronological, so groupby.last() is the last trading bar
        cols[s] = tmp.groupby("month")["Close"].last()
    out = pd.DataFrame(cols).sort_index()
    return out


def monthly_last_dates(frames: dict[str, pd.DataFrame], symbols: list[str]) -> pd.DataFrame:
    """Last trading date per month per symbol (for the coverage table)."""
    cols = {}
    for s in symbols:
        df = frames[s]
        d = pd.to_datetime(df["Date"])
        tmp = pd.DataFrame({"month": d.dt.strftime("%Y-%m"), "Date": d})
        cols[s] = tmp.groupby("month")["Date"].last().dt.strftime("%Y-%m-%d")
    return pd.DataFrame(cols).sort_index()


# ─── Selection ───────────────────────────────────────────────────────────────
def momentum_scores(closes: pd.DataFrame, month_pos: int, lookback: int,
                    symbols: list[str]) -> dict[str, float]:
    """6-month (or L-month) return as of the close of month `month_pos`.

    score = P[month_pos] / P[month_pos - lookback] - 1. Uses only closes up to
    and including month_pos — the caller passes the SIGNAL month (t-1), so no
    look-ahead is possible.
    """
    if month_pos - lookback < 0:
        return {s: float("nan") for s in symbols}
    p_now = closes.iloc[month_pos]
    p_then = closes.iloc[month_pos - lookback]
    out = {}
    for s in symbols:
        a, b = float(p_now.get(s, np.nan)), float(p_then.get(s, np.nan))
        out[s] = (a / b - 1.0) if (np.isfinite(a) and np.isfinite(b) and b > 0) else float("nan")
    return out


def rank_symbols(scores: dict[str, float]) -> list[tuple[str, float]]:
    """Rank by score descending; deterministic tie-break by symbol name.
    NaN scores are excluded."""
    items = [(s, v) for s, v in scores.items() if np.isfinite(v)]
    items.sort(key=lambda kv: (-kv[1], kv[0]))
    return items


def target_weights(variant: str, scores: dict[str, float],
                   top_n: int = TOP_N, universe: list[str] | None = None) -> dict[str, float]:
    """Target weights (fractions of equity) for the coming month.
    Cash is implicit: 1 - sum(weights). Only positive weights are returned."""
    if variant == "M4":
        univ = universe or list(scores.keys())
        return {s: 1.0 / len(univ) for s in univ}
    if variant == "M5":
        return {MARKET: 1.0}
    ranked = rank_symbols(scores)
    if variant == "M1":
        if not ranked:
            return {}
        return {ranked[0][0]: 1.0}
    if variant == "M2":
        return {s: 1.0 / top_n for s, _ in ranked[:top_n]}
    if variant == "M3":
        # top-3 by score, but only those with a POSITIVE score; unfilled slots
        # stay in cash (0%). Because the list is sorted descending, "top-3 with
        # positive score" == "positive-score names within the top 3".
        picks = [(s, sc) for s, sc in ranked[:top_n] if sc > 0]
        return {s: 1.0 / top_n for s, _ in picks}
    raise ValueError(f"unknown variant {variant}")


# ─── Engine ──────────────────────────────────────────────────────────────────
def run_variant(closes: pd.DataFrame, months: list[str], variant: str,
                lookback: int = LOOKBACK_MONTHS, cost_rate: float = COST_RATE,
                cash_rate_annual: float = CASH_RATE_ANNUAL,
                top_n: int = TOP_N) -> dict:
    """Simulate one variant over `months` (holding months, in order).

    Every period starts flat: 100% cash at the close of the month before the
    first holding month. Weights are fractions of equity. Rebalancing happens at
    the close of the signal month (the month before each holding month), so the
    first purchase is at the close of month (first holding month - 1).

    Costs: cost_rate x traded notional, where traded notional is the sum of
    absolute weight changes across names (cash is the residual, not a trade).
    A full top-1 name switch trades 2.0x equity -> 0.20%; swapping one name in
    the top-3 trades 2/3 of equity -> 0.067%; an unchanged book trades 0.

    Returns per-month records plus a `monthly` list of dicts with gross/net
    returns, turnover, cost, weights, cash weight and membership.
    """
    all_months = list(closes.index)
    pos = {m: i for i, m in enumerate(all_months)}
    first_i = pos[months[0]]
    last_i = pos[months[-1]]
    if last_i != first_i + len(months) - 1:
        raise ValueError("months must be contiguous in closes.index")
    if first_i - 1 - lookback < 0:
        raise ValueError("not enough history before the first holding month")

    cash_m = (1.0 + cash_rate_annual) ** (1.0 / 12.0) - 1.0

    current: dict[str, float] = {}   # symbol weights at end of previous month
    prev_members: set[str] | None = None
    records = []

    for i in range(first_i, last_i + 1):
        m = all_months[i]
        signal_i = i - 1

        # Score as of the SIGNAL month (i-1): P[i-1] / P[i-1-L] - 1
        p_sig = closes.iloc[signal_i]
        p_ref = closes.iloc[signal_i - lookback]
        scores = {}
        for s in BASKET:
            a, b = float(p_sig.get(s, np.nan)), float(p_ref.get(s, np.nan))
            scores[s] = (a / b - 1.0) if (np.isfinite(a) and np.isfinite(b) and b > 0) else float("nan")

        if variant == "M5":
            # buy-and-hold: buy SPY once, then never rebalance
            target = {MARKET: 1.0} if prev_members is None else dict(current)
        else:
            target = target_weights(variant, scores, top_n=top_n, universe=BASKET)

        # monthly symbol returns for the holding month
        p_now = closes.iloc[i]
        p_prev = closes.iloc[i - 1]
        rets = {}
        for s in BASKET + [MARKET, REFERENCE]:
            a, b = float(p_now.get(s, np.nan)), float(p_prev.get(s, np.nan))
            rets[s] = (a / b - 1.0) if (np.isfinite(a) and np.isfinite(b) and b > 0) else 0.0

        # traded notional: sum over names of |target - current|
        keys = set(target) | set(current)
        turnover = float(sum(abs(target.get(s, 0.0) - current.get(s, 0.0)) for s in keys))
        cost = turnover * cost_rate

        invested = float(sum(target.values()))
        cash_w = 1.0 - invested
        gross = float(sum(w * rets[s] for s, w in target.items()) + cash_w * cash_m)
        net = (1.0 + gross) * (1.0 - cost) - 1.0

        members = {s for s, w in target.items() if w > 0}
        switched = (prev_members is not None) and (members != prev_members)

        # drift weights to end of holding month
        denom = 1.0 + gross
        new_current = {s: w * (1.0 + rets[s]) / denom for s, w in target.items()}
        current = new_current
        prev_members = members

        records.append({
            "month": m,
            "gross": gross,
            "net": net,
            "turnover": turnover,
            "cost": cost,
            "cash_weight": cash_w,
            "n_held": len(members),
            "switched": bool(switched),
            "weights": {s: float(w) for s, w in target.items()},
            "scores": {s: (float(v) if np.isfinite(v) else None) for s, v in scores.items()},
        })

    return {"variant": variant, "months": months, "records": records,
            "summary": summarize(records)}


# ─── Statistics ──────────────────────────────────────────────────────────────
def _cagr(start: float, end: float, n_months: int) -> float:
    if start <= 0 or end <= 0 or n_months <= 0:
        return 0.0
    return float((end / start) ** (12.0 / n_months) - 1.0)


def _max_dd(curve: list[float]) -> float:
    arr = np.asarray(curve, dtype=float)
    peak = np.maximum.accumulate(arr)
    return float(np.max((peak - arr) / peak)) if len(arr) else 0.0


def _sharpe(returns: list[float]) -> float:
    """Annualised monthly Sharpe, rf = 0: mean/std(ddof=1) * sqrt(12)."""
    arr = np.asarray(returns, dtype=float)
    if len(arr) < 2:
        return 0.0
    std = float(np.std(arr, ddof=1))
    # a constant series has std ~ 1e-17 in floating point; treat as zero
    if std <= 1e-12:
        return 0.0
    return float(np.mean(arr) / std * math.sqrt(12.0))


def summarize(records: list[dict], start_value: float = 10000.0) -> dict:
    """All statistics with their denominators. Monthly series, month-end
    equity curve starting at start_value at the close of the signal month."""
    n = len(records)
    gross = [r["gross"] for r in records]
    net = [r["net"] for r in records]

    def curve(rets):
        out = [start_value]
        for r in rets:
            out.append(out[-1] * (1.0 + r))
        return out

    cg, cn = curve(gross), curve(net)

    def block(rets, cur):
        wins = sum(1 for r in rets if r > 0)
        # Alternate drawdown definition (for reconciliation with Muse's quick
        # test, whose maxDD starts the running peak at the first month-end and
        # excludes the initial $10k entry). Standard MDD above includes it.
        sub = np.asarray(cur[1:], dtype=float)
        mdd_excl = _max_dd(sub) if len(sub) else 0.0
        return {
            "end_value": float(cur[-1]),
            "total_return": float(cur[-1] / cur[0] - 1.0),
            "cagr": _cagr(cur[0], cur[-1], n),
            "max_drawdown": _max_dd(cur),
            "max_drawdown_excl_initial": mdd_excl,
            "sharpe": _sharpe(rets),
            "worst_month": float(min(rets)) if rets else 0.0,
            "best_month": float(max(rets)) if rets else 0.0,
            "win_months": int(wins),
            "win_months_of": n,
        }

    # yearly returns from the NET series (calendar year, months in window only)
    yearly = {}
    for r in records:
        y = r["month"][:4]
        yearly.setdefault(y, []).append(r["net"])
    yearly_net = {}
    for y, rs in sorted(yearly.items()):
        v = 1.0
        for x in rs:
            v *= (1.0 + x)
        yearly_net[y] = {"return": float(v - 1.0), "months": len(rs)}

    yearly_gross = {}
    yg = {}
    for r in records:
        yg.setdefault(r["month"][:4], []).append(r["gross"])
    for y, rs in sorted(yg.items()):
        v = 1.0
        for x in rs:
            v *= (1.0 + x)
        yearly_gross[y] = {"return": float(v - 1.0), "months": len(rs)}

    cash_months = sum(1 for r in records if r["cash_weight"] > 1e-12)
    slots = {}
    for r in records:
        slots[r["n_held"]] = slots.get(r["n_held"], 0) + 1

    return {
        "months": n,
        "gross": block(gross, cg),
        "net": block(net, cn),
        "switches": int(sum(1 for r in records if r["switched"])),
        "rebalances": n - 1,   # the first month is the initial purchase, not a switch
        "turnover_total": float(sum(r["turnover"] for r in records)),
        "turnover_avg_month": float(sum(r["turnover"] for r in records) / n) if n else 0.0,
        "cost_total": float(sum(r["cost"] for r in records)),
        "cost_drag": float(cg[-1] / cn[-1] - 1.0) if cn[-1] > 0 else 0.0,
        "cash_months": int(cash_months),
        "cash_months_of": n,
        "avg_cash_weight": float(sum(r["cash_weight"] for r in records) / n) if n else 0.0,
        "slots_histogram": {str(k): int(v) for k, v in sorted(slots.items())},
        "yearly_net": yearly_net,
        "yearly_gross": yearly_gross,
        "monthly_net": [float(x) for x in net],
        "monthly_gross": [float(x) for x in gross],
    }


# ─── Period helpers ──────────────────────────────────────────────────────────
def month_range(closes: pd.DataFrame, start: str, end: str) -> list[str]:
    months = [m for m in closes.index if start <= m <= end]
    if not months:
        raise ValueError(f"empty month range {start}..{end}")
    return months


def run_all(closes: pd.DataFrame, periods: dict[str, tuple[str, str]],
            variants: list[str] | None = None, lookback: int = LOOKBACK_MONTHS,
            cost_rate: float = COST_RATE) -> dict:
    """Run the given variants over each period. Returns {period: {variant: run}}."""
    variants = variants or VARIANTS
    out = {}
    for pname, (start, end) in periods.items():
        months = month_range(closes, start, end)
        out[pname] = {"months": months,
                      "start": months[0], "end": months[-1],
                      "results": {}}
        for v in variants:
            r = run_variant(closes, months, v, lookback=lookback, cost_rate=cost_rate)
            out[pname]["results"][v] = r
    return out


def load_prices(path: str | None, symbols: list[str]) -> dict[str, pd.DataFrame]:
    if path:
        raw = json.loads(Path(path).read_text())
    else:
        import warnings
        warnings.filterwarnings("ignore")
        import yfinance as yf
        raw = {}
        for s in symbols:
            d = yf.Ticker(s).history(period="max", interval="1d", auto_adjust=True)
            d = d.dropna(subset=["Open", "High", "Low", "Close"])
            raw[s] = {"rows": [
                [str(ts.date()), float(o), float(h), float(l), float(c), float(v)]
                for ts, (o, h, l, c, v) in zip(d.index, zip(d["Open"], d["High"], d["Low"], d["Close"], d["Volume"]))
            ]}
    out = {}
    for s in symbols:
        df = pd.DataFrame(raw[s]["rows"], columns=["Date", "Open", "High", "Low", "Close", "Volume"])
        out[s] = df
    return out


# ─── Reporting helpers ───────────────────────────────────────────────────────
def _compact(res: dict) -> dict:
    """Strip the heavy monthly arrays for the JSON artifact."""
    out = {}
    for pname, p in res.items():
        out[pname] = {"start": p["start"], "end": p["end"], "months": len(p["months"]),
                      "results": {}}
        for v, r in p["results"].items():
            s = dict(r["summary"])
            s.pop("monthly_net", None)
            s.pop("monthly_gross", None)
            out[pname]["results"][v] = s
    return out


def render_console(res: dict) -> str:
    L = []
    for pname in res:
        p = res[pname]
        L.append(f"\n=== {pname.upper()} ({p['start']} .. {p['end']}, {len(p['months'])} months) ===")
        L.append(f"{'variant':28s} {'net end':>10s} {'CAGR':>8s} {'MDD':>8s} {'Sharpe':>7s} "
                 f"{'worst':>8s} {'win':>8s} {'cash':>7s} {'sw':>4s}")
        for v in VARIANTS:
            s = p["results"][v]["summary"]
            n = s["net"]
            L.append(f"{VARIANT_LABELS[v]:28s} {n['end_value']:10.0f} {n['cagr']*100:7.2f}% "
                     f"{n['max_drawdown']*100:7.2f}% {n['sharpe']:7.2f} {n['worst_month']*100:7.2f}% "
                     f"{n['win_months']:3d}/{s['months']:<4d} {s['cash_months']:3d}/{s['months']:<3d} {s['switches']:4d}")
    return "\n".join(L)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--prices", default=None)
    ap.add_argument("--out-json", default=None)
    args = ap.parse_args()

    frames = load_prices(args.prices, ALL_SYMBOLS)
    closes = monthly_closes(frames, ALL_SYMBOLS)
    last_dates = monthly_last_dates(frames, ALL_SYMBOLS)

    # Primary sample: complete months only (drop the partial final month, if any)
    # Dec 2026 is incomplete at run time (bars to 2026-12-24) -> excluded here.
    complete_closes = closes.loc[closes.index <= LOCKED_END]

    periods = {
        "selection": (SELECTION_START, SELECTION_END),
        "locked": (LOCKED_START, LOCKED_END),
        "full": (FULL_START, FULL_END),
    }
    res = run_all(complete_closes, periods)

    # Sensitivity: 3m and 12m lookbacks for M2/M3 only, exploratory
    sens = {}
    for lb in (3, 12):
        sens[lb] = run_all(complete_closes, periods, variants=["M2", "M3"], lookback=lb)

    # Reconciliation window (Muse's quick test): includes Dec 2026 MTD
    muse_period = {"muse": (MUSE_START, MUSE_END)}
    muse = run_all(closes, muse_period)
    # QQQ reference for the same window (buy-and-hold, no cost)
    qqq_months = month_range(closes, MUSE_START, MUSE_END)
    qqq_rets = []
    for i in range(closes.index.get_loc(qqq_months[0]), closes.index.get_loc(qqq_months[-1]) + 1):
        p_now = float(closes["QQQ"].iloc[i]); p_prev = float(closes["QQQ"].iloc[i - 1])
        qqq_rets.append({"month": closes.index[i], "gross": p_now / p_prev - 1.0,
                         "net": (p_now / p_prev - 1.0), "turnover": 0.0, "cost": 0.0,
                         "cash_weight": 0.0, "n_held": 1, "switched": False, "weights": {"QQQ": 1.0}})
    qqq_summary = summarize(qqq_rets)

    # data coverage (daily bars + monthly bars used)
    coverage = {}
    for s in ALL_SYMBOLS:
        df = frames[s]
        m_in = [m for m in complete_closes.index if SELECTION_START <= m <= LOCKED_END]
        coverage[s] = {
            "daily_bars": int(len(df)),
            "first_date": str(df["Date"].iloc[0]),
            "last_date": str(df["Date"].iloc[-1]),
            "months_in_window": int(sum(1 for m in m_in if pd.notna(complete_closes.loc[m, s]))),
            "first_month_close": float(complete_closes.loc[SELECTION_START, s]) if s in complete_closes else None,
            "last_month_close": float(complete_closes.loc[LOCKED_END, s]) if s in complete_closes else None,
        }

    # selection ranking (net Sharpe; ties by net end value)
    sel = res["selection"]["results"]
    ranking = sorted(
        [v for v in VARIANTS if v != "M5"] + ["M5"],
        key=lambda v: (-sel[v]["summary"]["net"]["sharpe"], -sel[v]["summary"]["net"]["end_value"]),
    )

    out = {
        "meta": {
            "generated_at": pd.Timestamp.now("UTC").isoformat(),
            "issue": 93,
            "basket": BASKET, "market": MARKET, "reference": REFERENCE,
            "variants": VARIANTS, "variant_labels": VARIANT_LABELS,
            "lookback_months": LOOKBACK_MONTHS, "top_n": TOP_N,
            "cost_rate_one_way": COST_RATE, "cash_rate_annual": CASH_RATE_ANNUAL,
            "periods": {
                "selection": [SELECTION_START, SELECTION_END],
                "locked": [LOCKED_START, LOCKED_END],
                "full": [FULL_START, FULL_END],
            },
            "muse_reconciliation_window": [MUSE_START, MUSE_END],
            "note_partial_month": "Dec 2026 has bars only through 2026-12-24 at run time; "
                                  "excluded from selection/locked/full, included (MTD) only in "
                                  "the reconciliation window.",
        },
        "coverage": coverage,
        "results": _compact(res),
        "ranking_on_selection": ranking,
        "sensitivity": {str(lb): _compact(s) for lb, s in sens.items()},
        "reconciliation_muse": _compact(muse),
        "qqq_reference_muse_window": {k: v for k, v in qqq_summary.items()
                                      if k not in ("monthly_net", "monthly_gross")},
    }

    print(render_console(res))
    print("\nSelection ranking (net Sharpe):", " > ".join(ranking))
    print("\n--- Reconciliation window (Muse quick test, Jan 2022 .. Dec 2026, Dec MTD) — gross ---")
    for v in VARIANTS:
        g = muse["muse"]["results"][v]["summary"]["gross"]
        n = muse["muse"]["results"][v]["summary"]["net"]
        print(f"  {VARIANT_LABELS[v]:28s} gross ${g['end_value']:,.0f}  net ${n['end_value']:,.0f}  "
              f"CAGR {g['cagr']*100:.2f}%  MDD {g['max_drawdown']*100:.2f}%  Sharpe {g['sharpe']:.2f}")

    if args.out_json:
        Path(args.out_json).write_text(json.dumps(out, indent=2, default=str))
        print(f"wrote {args.out_json}")


if __name__ == "__main__":
    main()
