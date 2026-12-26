"""Unit tests for the SuperTrend whipsaw-variant backtest (issue #91)."""
import sys
from pathlib import Path

import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).parent))
import supertrend_whipsaw_backtest as bt  # noqa: E402


def _df(opens, closes):
    n = len(opens)
    dates = pd.date_range("2024-01-01", periods=n, freq="D").strftime("%Y-%m-%d").tolist()
    return pd.DataFrame({
        "Date": dates,
        "Open": opens,
        "High": [max(o, c) + 1 for o, c in zip(opens, closes)],
        "Low": [min(o, c) - 1 for o, c in zip(opens, closes)],
        "Close": closes,
        "Volume": [1000] * n,
    })


def _signals(n, entries=(), exits=()):
    e = [False] * n
    x = [False] * n
    for i in entries:
        e[i] = True
    for i in exits:
        x[i] = True
    return {"entry": e, "exit": x}


# ─── Engine: next-bar fill, costs, trade accounting ──────────────────────────

def test_entry_and_exit_fill_at_next_bar_open_with_costs():
    # signal on bar 1 -> fill at bar 2's open; exit signal on bar 3 -> fill bar 4
    opens = [10.0, 10.0, 12.0, 11.0, 14.0]
    closes = [10.0, 10.0, 12.0, 11.0, 14.0]
    df = _df(opens, closes)
    sig = _signals(5, entries=[1], exits=[3])
    r = bt.run_symbol(df, sig, "US", "2024-01-01", "2024-01-10")

    comm, slip = bt._costs("US")
    entry_px = 12.0 * (1 + slip) * (1 + comm)     # bar 2 open, with costs
    exit_px = 14.0 * (1 - slip) * (1 - comm)      # bar 4 open, with costs
    expected = exit_px / entry_px - 1
    assert r["trades"] == 1
    assert r["total_return"] == pytest.approx(expected, rel=1e-12)
    assert r["whipsaw_round_trips"] == 0
    assert r["avg_hold_bars"] == 2.0              # entry bar 2 -> exit bar 4


def test_hk_costs_are_higher_than_us():
    hk_comm, _ = bt._costs("HK")
    us_comm, _ = bt._costs("US")
    assert hk_comm == pytest.approx(0.001385, abs=1e-9)   # stamp duty + levies + brokerage
    assert us_comm == 0.0
    assert hk_comm > us_comm


def test_costs_reduce_return_versus_frictionless():
    opens = [10.0, 10.0, 10.0, 10.0, 10.0]
    df = _df(opens, opens)
    sig = _signals(5, entries=[1], exits=[3])
    r_us = bt.run_symbol(df, sig, "US", "2024-01-01", "2024-01-10")
    r_hk = bt.run_symbol(df, sig, "HK", "2024-01-01", "2024-01-10")
    assert r_us["total_return"] < 0 and r_hk["total_return"] < r_us["total_return"]


def test_no_same_bar_reentry_after_exit():
    # exit and entry signals on the same bar: live engine cannot exit and
    # re-enter on one bar (if/else), so the re-entry is skipped that bar.
    opens = [10.0, 10.0, 10.0, 10.0, 10.0]
    df = _df(opens, opens)
    sig = _signals(5, entries=[1, 3], exits=[3])
    r = bt.run_symbol(df, sig, "US", "2024-01-01", "2024-01-10")
    assert r["trades"] == 1
    assert r["open_at_end"] == False


def test_whipsaw_round_trip_within_ten_bars():
    opens = [10.0] * 30
    df = _df(opens, opens)
    # exit fills bar 5, re-entry fills bar 15 -> gap 10 bars -> whipsaw
    sig = _signals(30, entries=[1, 14], exits=[4, 20])
    r = bt.run_symbol(df, sig, "US", "2024-01-01", "2024-02-10")
    assert r["trades"] == 2
    assert r["whipsaw_round_trips"] == 1


def test_whipsaw_not_counted_beyond_ten_bars():
    opens = [10.0] * 30
    df = _df(opens, opens)
    # exit fills bar 5, re-entry fills bar 16 -> gap 11 bars -> not a whipsaw
    sig = _signals(30, entries=[1, 15], exits=[4, 20])
    r = bt.run_symbol(df, sig, "US", "2024-01-01", "2024-02-10")
    assert r["trades"] == 2
    assert r["whipsaw_round_trips"] == 0


def test_equity_curve_marks_to_market_while_in_position():
    opens = [10.0, 10.0, 10.0, 10.0]
    closes = [10.0, 10.0, 12.0, 12.0]
    df = _df(opens, closes)
    sig = _signals(4, entries=[1])   # entry fills at bar 2 open = 10
    r = bt.run_symbol(df, sig, "US", "2024-01-01", "2024-01-10")
    assert r["open_at_end"] == True
    assert r["trades"] == 0
    comm, slip = bt._costs("US")
    entry_px = 10.0 * (1 + slip) * (1 + comm)
    # last curve value = shares * close = (1/entry_px) * 12
    assert r["curve"][-1] == pytest.approx(12.0 / entry_px, rel=1e-12)


# ─── Variant rules on crafted indicator arrays ───────────────────────────────

def _ind(c, d, sig, s50=None, s200=None, e200=None):
    n = len(c)
    return {
        "c": c, "d": d, "sig": sig,
        "s50": s50 if s50 is not None else [0.0] * n,
        "s200": s200 if s200 is not None else [0.0] * n,
        "e200": e200 if e200 is not None else [0.0] * n,
        "n": n,
    }


def test_v0_exits_on_sell_flip_regardless_of_sma50():
    c = [100.0, 101.0, 102.0, 103.0, 104.0]
    d = [1, 1, 1, -1, -1]
    sig = ["HOLD", "HOLD", "HOLD", "SELL", "HOLD"]
    s50 = [90.0] * 5
    s = bt.compute_signals(_ind(c, d, sig, s50), "V0")
    assert s["exit"][3] == True and s["exit"][4] == False


def test_va_ignores_sell_flip_above_sma50_then_exits_below():
    # flip down at bar 3 with close 103 > SMA50 90 -> ignored
    # bar 5 close 85 <= SMA50 90 while ST still bearish -> exit
    c = [100.0, 101.0, 102.0, 103.0, 95.0, 85.0, 84.0]
    d = [1, 1, 1, -1, -1, -1, -1]
    sig = ["HOLD", "HOLD", "HOLD", "SELL", "HOLD", "HOLD", "HOLD"]
    s50 = [90.0] * 7
    v0 = bt.compute_signals(_ind(c, d, sig, s50), "V0")
    va = bt.compute_signals(_ind(c, d, sig, s50), "VA")
    assert v0["exit"][3] == True
    assert va["exit"][3] == False
    assert va["exit"][4] == False          # 95 > 90, still ignored
    assert va["exit"][5] == True           # 85 <= 90 while ST bearish


def test_vc_skips_flip_that_reverses_on_next_close():
    # ST bearish at bar 2, flips up at bar 3, reverses down at bar 4
    c = [100.0] * 8
    d = [1, 1, -1, 1, -1, -1, -1, -1]
    sig = ["HOLD", "HOLD", "HOLD", "BUY", "SELL", "HOLD", "HOLD", "HOLD"]
    s50 = [90.0] * 8
    v0 = bt.compute_signals(_ind(c, d, sig, s50), "V0")
    vc = bt.compute_signals(_ind(c, d, sig, s50), "VC")
    assert v0["entry"][3] == True
    assert vc["entry"][3] == False
    assert vc["entry"][4] == False


def test_vc_enters_on_second_consecutive_up_close():
    # ST bearish at bar 2, flips up at bar 3, holds at bar 4 -> confirmed at 4
    c = [100.0] * 8
    d = [1, 1, -1, 1, 1, 1, 1, 1]
    sig = ["HOLD", "HOLD", "HOLD", "BUY", "HOLD", "HOLD", "HOLD", "HOLD"]
    s50 = [90.0] * 8
    vc = bt.compute_signals(_ind(c, d, sig, s50), "VC")
    assert vc["entry"][3] == False
    assert vc["entry"][4] == True


def test_vc_exit_needs_two_consecutive_down_closes():
    c = [100.0] * 9
    d = [1, 1, 1, 1, 1, -1, -1, -1, -1]
    sig = ["HOLD"] * 5 + ["SELL", "HOLD", "HOLD", "HOLD"]
    s50 = [90.0] * 9
    vc = bt.compute_signals(_ind(c, d, sig, s50), "VC")
    assert vc["exit"][5] == False
    assert vc["exit"][6] == True


def test_vb_sma200_blocks_entry_when_close_below_sma200():
    c = [100.0] * 8
    d = [1, 1, 1, 1, 1, 1, 1, 1]
    sig = ["HOLD", "HOLD", "HOLD", "BUY", "HOLD", "HOLD", "HOLD", "HOLD"]
    s50 = [90.0] * 8
    s200 = [110.0] * 8        # price below SMA200
    e200 = [105.0] * 8        # price below EMA200 too
    v0 = bt.compute_signals(_ind(c, d, sig, s50, s200, e200), "V0")
    vb1 = bt.compute_signals(_ind(c, d, sig, s50, s200, e200), "VB_SMA200")
    vb2 = bt.compute_signals(_ind(c, d, sig, s50, s200, e200), "VB_EMA200")
    assert v0["entry"][3] == True
    assert vb1["entry"][3] == False
    assert vb2["entry"][3] == False


def test_reclaim_entry_requires_sma50_cross_while_st_bullish():
    c = [80.0, 85.0, 95.0, 96.0]
    d = [1, 1, 1, 1]
    sig = ["HOLD", "HOLD", "HOLD", "HOLD"]
    s50 = [90.0, 90.0, 90.0, 90.0]
    s = bt.compute_signals(_ind(c, d, sig, s50), "V0")
    assert s["entry"][1] == False           # 85 <= 90
    assert s["entry"][2] == True            # 95 > 90 and prev 85 <= 90
    assert s["entry"][3] == False           # already above


# ─── Pooling ─────────────────────────────────────────────────────────────────

def test_pool_is_equal_weight_mean_of_daily_returns():
    r = {
        "A": {"has_data": True, "daily_returns": [0.10, -0.10]},
        "B": {"has_data": True, "daily_returns": [0.00, 0.00]},
    }
    p = bt.pool(r, ["A", "B"])
    # day 1: mean(0.10, 0.00) = 0.05 ; day 2: mean(-0.10, 0.00) = -0.05
    assert p["total_return"] == pytest.approx(1.05 * 0.95 - 1, rel=1e-12)
    assert p["symbols"] == 2
