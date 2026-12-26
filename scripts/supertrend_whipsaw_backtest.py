#!/usr/bin/env python3
"""
SuperTrend whipsaw-variant backtest (issue #91).

Compares the live SuperTrend strategy (V0) against three anti-whipsaw variants
(VA, VB, VC) on the 17 portfolio symbols, with a walk-forward split into an
earlier SELECTION period and a later LOCKED period.

Indicator definitions are imported from optimize_supertrend.py so this backtest
uses the exact same ATR / SuperTrend / SMA implementation as the live stack.
Signal timing matches the live pipeline (src/lib/pipeline.ts):
  - condition evaluated on bar i's close -> fill at bar i+1's open.
  - entry: ST bullish flip AND close > filter (SMA50 live), OR re-entry when ST
    is already bullish and close crosses above the filter.
  - exit: ST bearish flip, unfiltered in the baseline.

Variants (4 declared up front; VB has two filter legs as the issue asks):
  V0         baseline, live config as-is (SMA50 entry filter, unfiltered exit)
  VA         filtered exit: ignore the bearish flip while close > SMA50; exit
             only while ST is bearish AND close <= SMA50
  VB_SMA200  SMA200 entry filter (flip + reclaim), exits unfiltered
  VB_EMA200  EMA200 entry filter (flip + reclaim), exits unfiltered
  VC         hysteresis: a flip must hold 2 consecutive closes before acting
             (entries and exits); entry still requires close > SMA50

Usage:
  python3 scripts/supertrend_whipsaw_backtest.py [--prices prices.json]
        [--out-json path] [--out-md path]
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

sys.path.insert(0, str(Path(__file__).parent))
from optimize_supertrend import _calc_sma, _calc_supertrend  # noqa: E402

# ─── Strategy constants (live config) ────────────────────────────────────────
ATR_PERIOD = 10
MULTIPLIER = 3.0

# ─── Cost model (per side, identical across variants) ────────────────────────
# HK: stamp duty 0.10% + HKEX trading fee 0.00565% + SFC levy 0.0027%
#     + AFRC levy 0.00015% + brokerage 0.03% = 0.1385% commission-like,
#     plus 0.05% slippage.
# US: zero-commission broker, 0.05% slippage. (SEC/FINRA sell-side fees are
#     ~0.003% and are folded into the slippage assumption.)
HK_COMMISSION = 0.001 + 0.0000565 + 0.000027 + 0.0000015 + 0.0003
US_COMMISSION = 0.0
SLIPPAGE = 0.0005

# ─── Walk-forward split (calendar dates) ─────────────────────────────────────
SELECTION_START = "2010-01-01"
SELECTION_END = "2020-12-31"
LOCKED_START = "2021-01-01"
LOCKED_END = "2026-12-24"

VARIANTS = ["V0", "VA", "VB_SMA200", "VB_EMA200", "VC"]
VARIANT_LABELS = {
    "V0": "V0 baseline (live)",
    "VA": "VA filtered exit",
    "VB_SMA200": "VB SMA200 entry filter",
    "VB_EMA200": "VB EMA200 entry filter",
    "VC": "VC 2-close hysteresis",
}

WHIPSAW_WINDOW_BARS = 10


def _ema(series: pd.Series, period: int) -> pd.Series:
    """Matches src/lib/indicators.ts ema(): alpha = 2/(period+1), adjust=False."""
    return series.ewm(span=period, adjust=False).mean()


def _costs(exchange: str) -> tuple[float, float]:
    return (HK_COMMISSION if exchange == "HK" else US_COMMISSION), SLIPPAGE


def compute_indicators(df: pd.DataFrame) -> dict:
    """Indicator arrays for one symbol. The SuperTrend call is the slow part
    (~seconds on a 10k-bar series) so it is computed once per symbol and
    reused across variants and periods."""
    high, low, close = df["High"], df["Low"], df["Close"]
    st_val, st_dir, st_sig = _calc_supertrend(high, low, close, ATR_PERIOD, MULTIPLIER)
    e200 = _ema(close, 200).copy()
    # The stack's ema() seeds with the first close and is therefore defined
    # from bar 0. For a 200-day filter that is not a real 200-day average until
    # 200 bars exist — mask the warm-up so short-history symbols (3033.HK,
    # 0100.HK) cannot trade on a half-formed EMA200.
    e200.iloc[:199] = float("nan")
    return {
        "c": close.values.astype(float),
        "d": st_dir.values.astype(float),
        "sig": st_sig.values,
        "s50": _calc_sma(close, 50).values.astype(float),
        "s200": _calc_sma(close, 200).values.astype(float),
        "e200": e200.values.astype(float),
        "n": len(df),
    }


def compute_signals(ind: dict, variant: str) -> dict:
    """Return per-bar boolean signal arrays. entry_ok[i] / exit_ok[i] are
    evaluated on bar i's close and filled at bar i+1's open."""
    c, d, sig = ind["c"], ind["d"], ind["sig"]
    s50, s200, e200 = ind["s50"], ind["s200"], ind["e200"]
    n = ind["n"]

    def _gt(a, b):
        return np.isfinite(a) and np.isfinite(b) and a > b

    entry = np.zeros(n, dtype=bool)
    exit_ = np.zeros(n, dtype=bool)

    if variant == "V0":
        for i in range(1, n):
            if sig[i] == "SELL":
                exit_[i] = True
            elif sig[i] == "BUY" and _gt(c[i], s50[i]):
                entry[i] = True
            elif d[i] == 1 and _gt(c[i], s50[i]) and s50[i - 1] == s50[i - 1] and c[i - 1] <= s50[i - 1]:
                entry[i] = True
    elif variant == "VA":
        for i in range(1, n):
            # Exit only while ST is bearish AND close <= SMA50. A bearish flip
            # that happens above SMA50 is ignored (position stays long); the
            # exit then fires on the first close at/below SMA50 while ST is
            # still bearish.
            if d[i] == -1 and np.isfinite(s50[i]) and c[i] <= s50[i]:
                exit_[i] = True
            elif sig[i] == "BUY" and _gt(c[i], s50[i]):
                entry[i] = True
            elif d[i] == 1 and _gt(c[i], s50[i]) and s50[i - 1] == s50[i - 1] and c[i - 1] <= s50[i - 1]:
                entry[i] = True
    elif variant in ("VB_SMA200", "VB_EMA200"):
        filt = s200 if variant == "VB_SMA200" else e200
        for i in range(1, n):
            if sig[i] == "SELL":
                exit_[i] = True
            elif sig[i] == "BUY" and _gt(c[i], filt[i]):
                entry[i] = True
            elif d[i] == 1 and _gt(c[i], filt[i]) and filt[i - 1] == filt[i - 1] and c[i - 1] <= filt[i - 1]:
                entry[i] = True
    elif variant == "VC":
        for i in range(2, n):
            up_hold = d[i] == 1 and d[i - 1] == 1
            down_hold = d[i] == -1 and d[i - 1] == -1
            flip_up_confirmed = up_hold and d[i - 2] == -1
            flip_down_confirmed = down_hold and d[i - 2] == 1
            reclaim = up_hold and _gt(c[i], s50[i]) and s50[i - 1] == s50[i - 1] and c[i - 1] <= s50[i - 1]
            if flip_down_confirmed:
                exit_[i] = True
            elif (flip_up_confirmed or reclaim) and _gt(c[i], s50[i]):
                entry[i] = True
    else:
        raise ValueError(f"unknown variant {variant}")

    return {"entry": entry, "exit": exit_}


def run_symbol(df: pd.DataFrame, signals: dict, exchange: str,
               start: str, end: str) -> dict:
    """Simulate one symbol over [start, end]. Starts flat; first possible fill
    is the open of the second bar in the window (signal from the first bar)."""
    dates = df["Date"].values
    first = int(np.searchsorted(dates, start, side="left"))
    last = int(np.searchsorted(dates, end, side="right")) - 1
    if last <= first:
        return {"has_data": False}

    comm, slip = _costs(exchange)
    opens = df["Open"].values
    closes = df["Close"].values
    entry = signals["entry"]
    exit_ = signals["exit"]

    equity = 1.0
    shares = 0.0
    in_pos = False
    entry_bar = None
    entry_cost = 0.0

    curve = [1.0]
    trades = []          # closed trades: dict(entry_bar, exit_bar, ret, bars)
    exits_bar = []       # bar indices where an exit filled
    entries_bar = []     # bar indices where an entry filled

    for i in range(first + 1, last + 1):
        if in_pos and exit_[i - 1]:
            px = opens[i] * (1 - slip) * (1 - comm)
            equity = shares * px
            shares = 0.0
            in_pos = False
            trades.append({
                "entry_bar": entry_bar,
                "exit_bar": i,
                "ret": equity / entry_cost - 1.0,
                "bars": i - entry_bar,
            })
            exits_bar.append(i)
        elif (not in_pos) and entry[i - 1]:
            px = opens[i] * (1 + slip) * (1 + comm)
            shares = equity / px
            entry_cost = equity
            entry_bar = i
            in_pos = True
            entries_bar.append(i)

        mtm = shares * closes[i] if in_pos else equity
        curve.append(mtm)

    # whipsaw round trips: an exit followed by a re-entry within 10 bars
    whipsaw = 0
    for e in exits_bar:
        nxt = [b for b in entries_bar if b > e]
        if nxt and (nxt[0] - e) <= WHIPSAW_WINDOW_BARS:
            whipsaw += 1

    returns = np.diff(curve) / np.array(curve[:-1])
    days = max((pd.Timestamp(df["Date"].values[last]) - pd.Timestamp(df["Date"].values[first])).days, 1)
    total_return = curve[-1] / curve[0] - 1.0
    cagr = (curve[-1] / curve[0]) ** (365.25 / days) - 1.0 if curve[-1] > 0 else -1.0
    peak = np.maximum.accumulate(np.array(curve))
    mdd = float(np.max((peak - np.array(curve)) / peak)) if len(curve) else 0.0
    std = float(np.std(returns, ddof=1)) if len(returns) > 1 else 0.0
    sharpe = float(np.mean(returns)) / std * math.sqrt(252) if std > 0 else 0.0

    wins = sum(1 for t in trades if t["ret"] > 0)
    avg_hold = float(np.mean([t["bars"] for t in trades])) if trades else None

    return {
        "has_data": True,
        "bars": int(last - first + 1),
        "first_date": str(df["Date"].values[first]),
        "last_date": str(df["Date"].values[last]),
        "total_return": float(total_return),
        "cagr": float(cagr),
        "max_drawdown": mdd,
        "sharpe": float(sharpe),
        "trades": len(trades),
        "wins": int(wins),
        "win_rate": float(wins / len(trades)) if trades else None,
        "avg_hold_bars": avg_hold,
        "whipsaw_round_trips": int(whipsaw),
        "open_at_end": bool(in_pos),
        "daily_returns": returns.tolist(),
        "curve": [float(x) for x in curve],
    }


def buy_and_hold(df: pd.DataFrame, start: str, end: str) -> dict:
    dates = df["Date"].values
    first = int(np.searchsorted(dates, start, side="left"))
    last = int(np.searchsorted(dates, end, side="right")) - 1
    if last <= first:
        return {"has_data": False}
    closes = df["Close"].values[first:last + 1].astype(float)
    curve = closes / closes[0]
    returns = np.diff(curve) / curve[:-1]
    days = max((pd.Timestamp(dates[last]) - pd.Timestamp(dates[first])).days, 1)
    peak = np.maximum.accumulate(curve)
    std = float(np.std(returns, ddof=1)) if len(returns) > 1 else 0.0
    return {
        "has_data": True,
        "bars": int(last - first + 1),
        "first_date": str(dates[first]),
        "last_date": str(dates[last]),
        "total_return": float(curve[-1] - 1.0),
        "cagr": float(curve[-1] ** (365.25 / days) - 1.0),
        "max_drawdown": float(np.max((peak - curve) / peak)),
        "sharpe": float(np.mean(returns)) / std * math.sqrt(252) if std > 0 else 0.0,
        "daily_returns": returns.tolist(),
    }


def pool(results: dict, symbols: list[str]) -> dict:
    """Equal-weight daily-rebalanced portfolio of the given symbols.
    A symbol joins the pool at its first bar in the period."""
    series = {}
    for s in symbols:
        r = results.get(s)
        if not r or not r.get("has_data"):
            continue
        series[s] = r["daily_returns"]
    if not series:
        return {"has_data": False}
    maxlen = max(len(v) for v in series.values())
    port = []
    for t in range(maxlen):
        vals = [v[t] for v in series.values() if t < len(v)]
        port.append(float(np.mean(vals)) if vals else 0.0)
    curve = np.cumprod([1.0] + [1.0 + r for r in port])
    rets = np.array(port)
    peak = np.maximum.accumulate(curve)
    std = float(np.std(rets, ddof=1)) if len(rets) > 1 else 0.0
    years = len(rets) / 252.0
    return {
        "has_data": True,
        "symbols": len(series),
        "total_return": float(curve[-1] - 1.0),
        "cagr": float(curve[-1] ** (1 / years) - 1.0) if years > 0 and curve[-1] > 0 else 0.0,
        "max_drawdown": float(np.max((peak - curve) / peak)),
        "sharpe": float(np.mean(rets)) / std * math.sqrt(252) if std > 0 else 0.0,
        "daily_returns": port,
    }


def load_prices(path: str | None, symbols: list[dict]) -> dict[str, pd.DataFrame]:
    if path:
        raw = json.loads(Path(path).read_text())
    else:
        import warnings
        warnings.filterwarnings("ignore")
        import yfinance as yf
        raw = {}
        for p in symbols:
            d = yf.Ticker(p["symbol"]).history(period="max", interval="1d", auto_adjust=True)
            d = d.dropna(subset=["Open", "High", "Low", "Close"])
            raw[p["symbol"]] = {"rows": [
                [str(ts.date()), float(o), float(h), float(l), float(c), float(v)]
                for ts, (o, h, l, c, v) in zip(d.index, zip(d["Open"], d["High"], d["Low"], d["Close"], d["Volume"]))
            ]}
    out = {}
    for s, obj in raw.items():
        rows = obj["rows"]
        df = pd.DataFrame(rows, columns=["Date", "Open", "High", "Low", "Close", "Volume"])
        out[s] = df
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--prices", default=None)
    ap.add_argument("--out-json", default=None)
    ap.add_argument("--out-md", default=None)
    args = ap.parse_args()

    root = Path(__file__).parent.parent
    portfolio = json.loads((root / "portfolio.json").read_text())["portfolio"]
    symbols = [p["symbol"] for p in portfolio]
    exchange = {p["symbol"]: p["exchange"] for p in portfolio}

    frames = load_prices(args.prices, portfolio)

    periods = {
        "selection": (SELECTION_START, SELECTION_END),
        "locked": (LOCKED_START, LOCKED_END),
        "full": ("2010-01-01", LOCKED_END),
    }

    out = {"meta": {
        "generated_at": pd.Timestamp.now("UTC").isoformat(),
        "atr_period": ATR_PERIOD, "multiplier": MULTIPLIER,
        "selection": [SELECTION_START, SELECTION_END],
        "locked": [LOCKED_START, LOCKED_END],
        "costs": {"hk_commission_per_side": HK_COMMISSION, "us_commission_per_side": US_COMMISSION,
                  "slippage_per_side": SLIPPAGE},
        "variants": VARIANTS,
        "symbols": symbols,
    }, "data": {}, "results": {}, "bh": {}, "pooled": {}, "pooled_no_minimax": {}}

    # data coverage
    for s in symbols:
        df = frames[s]
        out["data"][s] = {
            "name": next(p["name"] for p in portfolio if p["symbol"] == s),
            "exchange": exchange[s],
            "bars": int(len(df)),
            "first_date": str(df["Date"].iloc[0]),
            "last_date": str(df["Date"].iloc[-1]),
        }

    # indicators once per symbol, signals once per (symbol, variant)
    ind = {s: compute_indicators(frames[s]) for s in symbols}
    sigs = {(s, v): compute_signals(ind[s], v) for s in symbols for v in VARIANTS}

    # per-symbol per-period per-variant
    for v in VARIANTS:
        out["results"][v] = {}
        for pname, (start, end) in periods.items():
            out["results"][v][pname] = {}
            for s in symbols:
                out["results"][v][pname][s] = run_symbol(frames[s], sigs[(s, v)], exchange[s], start, end)

    # buy & hold
    for pname, (start, end) in periods.items():
        out["bh"][pname] = {}
        for s in symbols:
            out["bh"][pname][s] = buy_and_hold(frames[s], start, end)

    # pooled
    for pname in periods:
        out["pooled"][pname] = {}
        out["pooled_no_minimax"][pname] = {}
        for v in VARIANTS:
            out["pooled"][pname][v] = pool(out["results"][v][pname], symbols)
            out["pooled_no_minimax"][pname][v] = pool(
                out["results"][v][pname], [s for s in symbols if s != "0100.HK"])
        out["pooled"][pname]["BH"] = pool(out["bh"][pname], symbols)
        out["pooled_no_minimax"][pname]["BH"] = pool(
            out["bh"][pname], [s for s in symbols if s != "0100.HK"])

    # strip heavy arrays for the JSON artifact (keep a compact copy)
    def _compact(d):
        if isinstance(d, dict):
            return {k: _compact(val) for k, val in d.items() if k not in ("daily_returns", "curve")}
        return d

    compact = {
        "meta": out["meta"], "data": out["data"],
        "results": _compact(out["results"]),
        "bh": _compact(out["bh"]),
        "pooled": _compact(out["pooled"]),
        "pooled_no_minimax": _compact(out["pooled_no_minimax"]),
    }

    if args.out_json:
        Path(args.out_json).write_text(json.dumps(compact, indent=2, default=str))
        print(f"wrote {args.out_json}")

    # console summary
    for pname in ("selection", "locked"):
        print(f"\n=== {pname.upper()} ({periods[pname][0]} .. {periods[pname][1]}) — pooled ===")
        for v in VARIANTS + ["BH"]:
            p = out["pooled"][pname][v]
            if not p.get("has_data"):
                continue
            print(f"  {v:10s} TR {p['total_return']*100:8.2f}%  CAGR {p['cagr']*100:7.2f}%  "
                  f"MDD {p['max_drawdown']*100:6.2f}%  Sharpe {p['sharpe']:5.2f}")
    print("\nPer-symbol trade counts (selection / locked):")
    for s in symbols:
        row = []
        for v in VARIANTS:
            sel = out["results"][v]["selection"][s]
            lck = out["results"][v]["locked"][s]
            row.append(f"{v}:{sel.get('trades', '-') if sel.get('has_data') else '-'}/{lck.get('trades', '-') if lck.get('has_data') else '-'}")
        print(f"  {s:9s} " + "  ".join(row))

    if args.out_md:
        Path(args.out_md).write_text(render_md(out, portfolio))
        print(f"wrote {args.out_md}")


def render_md(out: dict, portfolio: list[dict]) -> str:
    symbols = [p["symbol"] for p in portfolio]
    names = {p["symbol"]: p["name"] for p in portfolio}
    L = []
    A = L.append
    A("# SuperTrend whipsaw-variant backtest — results (issue #91)\n")
    A(f"Generated: {out['meta']['generated_at']}\n")
    A("## Data coverage (all daily history from Yahoo Finance, auto-adjusted)\n")
    A("| Symbol | Name | Exch | Bars | First | Last |")
    A("|---|---|---|---:|---|---|")
    for s in symbols:
        d = out["data"][s]
        A(f"| {s} | {d['name']} | {d['exchange']} | {d['bars']} | {d['first_date']} | {d['last_date']} |")
    A("")
    for pname, label in (("selection", "Selection"), ("locked", "Locked")):
        A(f"## {label} period — pooled equal-weight portfolio\n")
        A("| Variant | Total return | CAGR | Max DD | Sharpe | Symbols |")
        A("|---|---:|---:|---:|---:|---:|")
        for v in VARIANTS + ["BH"]:
            p = out["pooled"][pname][v]
            if not p.get("has_data"):
                continue
            A(f"| {VARIANT_LABELS.get(v, v)} | {p['total_return']*100:.2f}% | {p['cagr']*100:.2f}% | "
              f"{p['max_drawdown']*100:.2f}% | {p['sharpe']:.2f} | {p.get('symbols', 17)} |")
        A("")
        A("### Per-symbol — " + label + "\n")
        A("| Symbol | Variant | TR | CAGR | MaxDD | Sharpe | Trades | Win rate | Avg hold (bars) | Whipsaws |")
        A("|---|---|---:|---:|---:|---:|---:|---:|---:|---:|")
        for s in symbols:
            for v in VARIANTS:
                r = out["results"][v][pname][s]
                if not r.get("has_data"):
                    continue
                wr = f"{r['wins']}/{r['trades']}" if r["trades"] else "0/0"
                ah = f"{r['avg_hold_bars']:.1f}" if r["avg_hold_bars"] is not None else "—"
                A(f"| {s} | {v} | {r['total_return']*100:.2f}% | {r['cagr']*100:.2f}% | {r['max_drawdown']*100:.2f}% | "
                  f"{r['sharpe']:.2f} | {r['trades']} | {wr} | {ah} | {r['whipsaw_round_trips']} |")
            b = out["bh"][pname][s]
            if b.get("has_data"):
                A(f"| {s} | BH | {b['total_return']*100:.2f}% | {b['cagr']*100:.2f}% | {b['max_drawdown']*100:.2f}% | {b['sharpe']:.2f} | — | — | — | — |")
        A("")
    return "\n".join(L)


if __name__ == "__main__":
    main()
