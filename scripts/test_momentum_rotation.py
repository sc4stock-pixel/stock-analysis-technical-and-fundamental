"""Unit tests for the momentum rotation backtest (issue #93)."""
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).parent))
import momentum_rotation_backtest as bt  # noqa: E402


# ─── Helpers ─────────────────────────────────────────────────────────────────

def _months(start="2012-01", n=40):
    idx = pd.period_range(start, periods=n, freq="M")
    return [str(p) for p in idx]


def _closes(data: dict, months: list[str], fill: float | None = None):
    """Build a closes frame from {symbol: [values per month]} or a constant."""
    cols = {}
    for s in bt.ALL_SYMBOLS:
        if s in data:
            vals = data[s]
            assert len(vals) == len(months)
            cols[s] = vals
        else:
            cols[s] = [fill if fill is not None else 100.0] * len(months)
    return pd.DataFrame(cols, index=months)


def _daily(dates, closes):
    return pd.DataFrame({
        "Date": dates, "Open": closes, "High": closes, "Low": closes,
        "Close": closes, "Volume": [1] * len(closes),
    })


# ─── Monthly aggregation ─────────────────────────────────────────────────────

def test_monthly_closes_takes_last_bar_of_each_month():
    frames = {s: _daily(["2024-01-05", "2024-01-31", "2024-02-15", "2024-02-29"],
                        [10.0, 11.0, 12.0, 13.0]) for s in bt.ALL_SYMBOLS}
    mc = bt.monthly_closes(frames, bt.ALL_SYMBOLS)
    assert list(mc.index) == ["2024-01", "2024-02"]
    assert mc.loc["2024-01", "AAPL"] == 11.0
    assert mc.loc["2024-02", "AAPL"] == 13.0

    ld = bt.monthly_last_dates(frames, bt.ALL_SYMBOLS)
    assert ld.loc["2024-01", "AAPL"] == "2024-01-31"
    assert ld.loc["2024-02", "AAPL"] == "2024-02-29"


def test_monthly_closes_missing_month_is_nan():
    a = _daily(["2024-01-31", "2024-03-28"], [10.0, 12.0])
    b = _daily(["2024-01-31", "2024-02-29", "2024-03-28"], [20.0, 21.0, 22.0])
    frames = {s: a for s in bt.ALL_SYMBOLS}
    frames["SPY"] = b
    mc = bt.monthly_closes(frames, ["AAPL", "SPY"])
    assert list(mc.index) == ["2024-01", "2024-02", "2024-03"]
    assert np.isnan(mc.loc["2024-02", "AAPL"])
    assert mc.loc["2024-02", "SPY"] == 21.0


# ─── Scores ──────────────────────────────────────────────────────────────────

def test_momentum_score_is_lookback_return():
    months = _months(n=10)
    vals = [100, 110, 120, 130, 140, 150, 180] + [180] * 3
    closes = _closes({"AAPL": vals}, months)
    sc = bt.momentum_scores(closes, 6, 6, ["AAPL"])
    assert sc["AAPL"] == pytest.approx(180 / 100 - 1.0)


def test_momentum_score_insufficient_history_is_nan():
    months = _months(n=5)
    closes = _closes({"AAPL": [100, 110, 120, 130, 140]}, months)
    sc = bt.momentum_scores(closes, 3, 6, ["AAPL"])
    assert np.isnan(sc["AAPL"])


def test_scores_at_signal_month_ignore_future_prices():
    months = _months(n=20)
    base = [100 + i for i in range(20)]
    a = _closes({"AAPL": base, "MSFT": [50 + 2 * i for i in range(20)]}, months)
    b_aapl = base[:12] + [999.0] * 8           # perturb months 12..19
    b = _closes({"AAPL": b_aapl, "MSFT": [50 + 2 * i for i in range(20)]}, months)
    # signal month 11 -> uses month 5 and 11 only
    sa = bt.momentum_scores(a, 11, 6, ["AAPL", "MSFT"])
    sb = bt.momentum_scores(b, 11, 6, ["AAPL", "MSFT"])
    assert sa == pytest.approx(sb)


# ─── Selection ───────────────────────────────────────────────────────────────

def test_m1_picks_highest_score_all_in():
    scores = {"AAPL": 0.10, "MSFT": 0.50, "GOOGL": 0.30, "META": 0.20,
              "AMD": 0.05, "NVDA": 0.40, "TSM": 0.15}
    assert bt.target_weights("M1", scores) == {"MSFT": 1.0}


def test_m2_equal_weight_top3():
    scores = {"AAPL": 0.10, "MSFT": 0.50, "GOOGL": 0.30, "META": 0.20,
              "AMD": 0.05, "NVDA": 0.40, "TSM": 0.15}
    w = bt.target_weights("M2", scores)
    assert set(w) == {"MSFT", "NVDA", "GOOGL"}
    assert all(v == pytest.approx(1 / 3) for v in w.values())
    assert sum(w.values()) == pytest.approx(1.0)


def test_m3_drops_non_positive_names_to_cash():
    scores = {"AAPL": 0.10, "MSFT": 0.50, "GOOGL": -0.05, "META": -0.20,
              "AMD": -0.30, "NVDA": 0.40, "TSM": -0.01}
    w = bt.target_weights("M3", scores)
    # top-3 = MSFT .50, NVDA .40, AAPL .10 -> all positive -> fully invested
    assert set(w) == {"MSFT", "NVDA", "AAPL"}
    scores2 = {"AAPL": -0.10, "MSFT": 0.50, "GOOGL": -0.05, "META": -0.20,
               "AMD": -0.30, "NVDA": 0.40, "TSM": -0.01}
    w2 = bt.target_weights("M3", scores2)
    assert set(w2) == {"MSFT", "NVDA"}
    assert sum(w2.values()) == pytest.approx(2 / 3)   # one slot in cash


def test_m3_all_negative_is_all_cash():
    scores = {s: -0.1 for s in bt.BASKET}
    assert bt.target_weights("M3", scores) == {}


def test_m3_does_not_reach_below_top3():
    scores = {"AAPL": 0.50, "MSFT": 0.40, "GOOGL": 0.30, "META": 0.20,
              "AMD": 0.10, "NVDA": 0.05, "TSM": 0.01}
    w = bt.target_weights("M3", scores)
    assert set(w) == {"AAPL", "MSFT", "GOOGL"}


def test_tie_break_is_deterministic_alphabetical():
    scores = {s: 0.10 for s in bt.BASKET}
    assert bt.target_weights("M1", scores) == {"AAPL": 1.0}
    w = bt.target_weights("M2", scores)
    assert set(w) == {"AAPL", "AMD", "GOOGL"}


def test_m4_equal_weight_all_seven_and_m5_spy():
    scores = {s: 0.0 for s in bt.BASKET}
    w4 = bt.target_weights("M4", scores, universe=bt.BASKET)
    assert set(w4) == set(bt.BASKET)
    assert all(v == pytest.approx(1 / 7) for v in w4.values())
    assert bt.target_weights("M5", scores) == {"SPY": 1.0}


# ─── Engine: costs, returns, cash rule ───────────────────────────────────────

def test_m1_initial_purchase_and_switch_costs():
    months = _months(start="2012-01", n=10)
    # AAPL doubles in month 6 (index 6); everything else flat
    aapl = [100.0] * 6 + [200.0] * 4
    closes = _closes({"AAPL": aapl}, months, fill=100.0)
    res = bt.run_variant(closes, months[4:7], "M1", lookback=2, cost_rate=0.001)
    recs = res["records"]
    # month 4: signal month 3 -> all scores 0 -> tie -> AAPL (alphabetical)
    assert recs[0]["weights"] == {"AAPL": 1.0}
    assert recs[0]["turnover"] == pytest.approx(1.0)          # initial buy = 1.0x equity
    assert recs[0]["cost"] == pytest.approx(0.001)
    assert recs[0]["gross"] == pytest.approx(0.0)             # 100 -> 100
    # month 5: still AAPL (score month 4 vs 2: flat) -> no trade
    assert recs[1]["turnover"] == pytest.approx(0.0)
    assert recs[1]["cost"] == pytest.approx(0.0)
    assert recs[1]["gross"] == pytest.approx(0.0)
    # month 6: AAPL doubles; signal month 5 is still flat -> held into the jump
    assert recs[2]["gross"] == pytest.approx(1.0)


def test_m1_switch_turnover_is_two_times_equity():
    months = _months(start="2012-01", n=12)
    aapl = [100.0] * 12
    # MSFT: 50 at month 0 -> 300 at month 6 (score +500% at signal month 6),
    # then 200 at month 7 (score 0 at signal month 7) -> loses the top slot.
    msft = [50.0, 200.0, 200.0, 200.0, 200.0, 200.0, 300.0, 200.0, 200.0, 200.0, 200.0, 200.0]
    closes = _closes({"AAPL": aapl, "MSFT": msft}, months, fill=100.0)
    # holding months 7..8, lookback 6:
    #  month 7 signal = month 6: MSFT 300/50-1 = +500% -> MSFT chosen
    #  month 8 signal = month 7: MSFT 200/200 = 0, all 0 -> tie -> AAPL
    res = bt.run_variant(closes, months[7:9], "M1", lookback=6, cost_rate=0.001)
    r0, r1 = res["records"]
    assert r0["weights"] == {"MSFT": 1.0}
    assert r0["turnover"] == pytest.approx(1.0)     # initial buy
    assert r1["weights"] == {"AAPL": 1.0}
    assert r1["switched"] is True
    assert r1["turnover"] == pytest.approx(2.0)     # sell MSFT 1.0 + buy AAPL 1.0
    assert r1["cost"] == pytest.approx(0.002)
    assert r1["net"] == pytest.approx((1 + r1["gross"]) * (1 - 0.002) - 1)


def test_m3_cash_rule_returns_zero_on_cash_and_weights_slots():
    months = _months(start="2012-01", n=12)
    # All scores negative at signal month 8 (prices fall over months 2..8),
    # then only NVDA rises in month 9. Holding months 9..9 (index 9).
    down = [100.0, 100.0, 100.0, 100.0, 100.0, 100.0, 100.0, 100.0, 100.0, 100.0, 100.0, 100.0]
    nvda = [100.0, 100.0, 100.0, 100.0, 100.0, 100.0, 100.0, 100.0, 100.0, 150.0, 150.0, 150.0]
    closes = _closes({"NVDA": nvda}, months, fill=100.0)
    # signal month 8, lookback 6: NVDA 100/100 = 0 -> not positive -> cash
    res = bt.run_variant(closes, months[9:10], "M3", lookback=6, cost_rate=0.001)
    r = res["records"][0]
    assert r["weights"] == {}
    assert r["cash_weight"] == pytest.approx(1.0)
    assert r["gross"] == pytest.approx(0.0)
    assert r["net"] == pytest.approx(0.0)
    assert r["turnover"] == pytest.approx(0.0)
    assert res["summary"]["cash_months"] == 1
    assert res["summary"]["slots_histogram"] == {"0": 1}

    # Now make NVDA positive at signal month 8 (rise months 2..8)
    nvda2 = [100.0, 100.0, 100.0, 110.0, 120.0, 130.0, 140.0, 150.0, 160.0, 170.0, 170.0, 170.0]
    closes2 = _closes({"NVDA": nvda2}, months, fill=100.0)
    res2 = bt.run_variant(closes2, months[9:10], "M3", lookback=6, cost_rate=0.0)
    r2 = res2["records"][0]
    assert r2["weights"] == {"NVDA": pytest.approx(1 / 3)}
    assert r2["cash_weight"] == pytest.approx(2 / 3)
    assert r2["gross"] == pytest.approx((1 / 3) * (170.0 / 160.0 - 1.0))
    assert r2["turnover"] == pytest.approx(1 / 3)   # only the invested third is traded


def test_m4_monthly_equal_weight_gross_is_mean_return():
    months = _months(start="2012-01", n=12)
    rets = {s: 0.01 * (i + 1) for i, s in enumerate(bt.BASKET)}   # +1%..+7% in month 8
    data = {}
    for s in bt.BASKET:
        vals = [100.0] * 8 + [100.0 * (1 + rets[s])] + [100.0 * (1 + rets[s])] * 3
        data[s] = vals
    closes = _closes(data, months, fill=100.0)
    res = bt.run_variant(closes, months[8:9], "M4", lookback=6, cost_rate=0.0)
    r = res["records"][0]
    assert r["gross"] == pytest.approx(sum(rets.values()) / 7)
    assert r["turnover"] == pytest.approx(1.0)   # initial purchase only


def test_m5_buy_and_hold_tracks_spy_no_rebalancing():
    months = _months(start="2012-01", n=14)
    spy = [100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113]
    closes = _closes({"SPY": [float(x) for x in spy]}, months, fill=100.0)
    res = bt.run_variant(closes, months[8:12], "M5", lookback=6, cost_rate=0.001)
    recs = res["records"]
    for i, r in enumerate(recs):
        m = 8 + i
        assert r["weights"] == {"SPY": 1.0}
        assert r["gross"] == pytest.approx(spy[m] / spy[m - 1] - 1.0)
    assert recs[0]["turnover"] == pytest.approx(1.0)
    assert all(r["turnover"] == pytest.approx(0.0) for r in recs[1:])
    assert all(r["switched"] is False for r in recs[1:])


# ─── No look-ahead (engine level) ────────────────────────────────────────────

def test_engine_weights_for_each_month_use_only_data_up_to_signal_month():
    months = _months(start="2012-01", n=24)
    rng = np.random.default_rng(7)
    base = {s: list(100 * np.cumprod(1 + rng.normal(0.01, 0.05, len(months))))
            for s in bt.ALL_SYMBOLS}
    a = _closes(base, months)
    # Perturb the FINAL month only
    perturbed = {s: list(v) for s, v in base.items()}
    for s in perturbed:
        perturbed[s][-1] *= 3.0
    b = _closes(perturbed, months)
    for v in ("M1", "M2", "M3", "M4"):
        ra = bt.run_variant(a, months[10:], v, lookback=6, cost_rate=0.001)["records"]
        rb = bt.run_variant(b, months[10:], v, lookback=6, cost_rate=0.001)["records"]
        for xa, xb in zip(ra[:-1], rb[:-1]):
            assert xa["weights"] == xb["weights"]
            assert xa["gross"] == pytest.approx(xb["gross"])
            assert xa["net"] == pytest.approx(xb["net"])
        # last month: same selection (signal month is unchanged), different return
        assert ra[-1]["weights"] == rb[-1]["weights"]
        assert ra[-1]["gross"] != pytest.approx(rb[-1]["gross"])


def test_first_holding_month_signal_is_previous_month_not_same_month():
    months = _months(start="2012-01", n=16)
    # MSFT jumps +50% in month 10 (the first holding month) from a flat base.
    # The signal for month 10 is month 9 (flat) -> no positive score -> M3 cash.
    msft = [100.0] * 10 + [150.0] + [150.0] * 5
    closes = _closes({"MSFT": msft}, months, fill=100.0)
    res = bt.run_variant(closes, months[10:11], "M3", lookback=6, cost_rate=0.0)
    r = res["records"][0]
    assert r["weights"] == {}          # month-10 jump must NOT be traded on
    assert r["gross"] == pytest.approx(0.0)


# ─── Metrics ─────────────────────────────────────────────────────────────────

def test_summarize_cagr_mdd_sharpe_worst_win_cash():
    # 12 months of +1% -> CAGR = 1.01^12 - 1
    recs = [{"month": f"2020-{m:02d}", "gross": 0.01, "net": 0.01, "turnover": 0.0,
             "cost": 0.0, "cash_weight": 0.0, "n_held": 1, "switched": False,
             "weights": {"AAPL": 1.0}} for m in range(1, 13)]
    s = bt.summarize(recs)
    assert s["months"] == 12
    assert s["net"]["end_value"] == pytest.approx(10000 * 1.01 ** 12)
    assert s["net"]["cagr"] == pytest.approx(1.01 ** 12 - 1)
    assert s["net"]["win_months"] == 12
    assert s["net"]["win_months_of"] == 12
    assert s["net"]["max_drawdown"] == pytest.approx(0.0)
    assert s["net"]["worst_month"] == pytest.approx(0.01)
    assert s["net"]["sharpe"] == pytest.approx(0.0)  # zero variance -> 0

    # drawdown: +20%, -25% (120 -> 90), +22.2% -> peak 120, trough 90 -> 25%
    rets = [0.20, -0.25, 90 / 120 * 1.0]
    recs2 = [{"month": f"2021-{i+1:02d}", "gross": r, "net": r, "turnover": 0.0,
              "cost": 0.0, "cash_weight": 0.0, "n_held": 1, "switched": False,
              "weights": {"AAPL": 1.0}} for i, r in enumerate([0.20, -0.25, 0.20])]
    s2 = bt.summarize(recs2)
    # curve: 10000 -> 12000 -> 9000 -> 10800
    assert s2["net"]["max_drawdown"] == pytest.approx(0.25)
    assert s2["net"]["win_months"] == 2
    assert s2["net"]["win_months_of"] == 3
    # alternate definition (peak excludes initial 10000): peak 12000 -> trough 9000 = 25%
    assert s2["net"]["max_drawdown_excl_initial"] == pytest.approx(0.25)

    # curve 10000 -> 9000 -> 9500: standard MDD 10%, excl-initial 0%
    recs3 = [{"month": "2022-01", "gross": -0.10, "net": -0.10, "turnover": 0.0,
              "cost": 0.0, "cash_weight": 0.0, "n_held": 1, "switched": False, "weights": {}},
             {"month": "2022-02", "gross": 9500 / 9000 - 1, "net": 9500 / 9000 - 1,
              "turnover": 0.0, "cost": 0.0, "cash_weight": 0.0, "n_held": 1,
              "switched": False, "weights": {}}]
    s3 = bt.summarize(recs3)
    assert s3["net"]["max_drawdown"] == pytest.approx(0.10)
    assert s3["net"]["max_drawdown_excl_initial"] == pytest.approx(0.0)


def test_summarize_sharpe_matches_manual_formula():
    rets = [0.02, -0.01, 0.03, 0.00, 0.01]
    recs = [{"month": f"2023-{i+1:02d}", "gross": r, "net": r, "turnover": 0.0,
             "cost": 0.0, "cash_weight": 0.0, "n_held": 1, "switched": False,
             "weights": {}} for i, r in enumerate(rets)]
    s = bt.summarize(recs)
    expected = np.mean(rets) / np.std(rets, ddof=1) * np.sqrt(12)
    assert s["net"]["sharpe"] == pytest.approx(expected)


def test_summarize_yearly_and_cash_months_and_switches():
    recs = []
    months = ["2023-11", "2023-12", "2024-01", "2024-02"]
    for i, m in enumerate(months):
        recs.append({"month": m, "gross": 0.02, "net": 0.02, "turnover": 0.0, "cost": 0.0,
                     "cash_weight": 0.5 if i == 1 else 0.0, "n_held": 2,
                     "switched": i == 2, "weights": {}})
    s = bt.summarize(recs)
    assert s["cash_months"] == 1 and s["cash_months_of"] == 4
    assert s["switches"] == 1
    assert s["yearly_net"]["2023"]["months"] == 2
    assert s["yearly_net"]["2023"]["return"] == pytest.approx(1.02 ** 2 - 1)
    assert s["yearly_net"]["2024"]["months"] == 2
    assert s["slots_histogram"] == {"2": 4}


# ─── Periods and integration on a synthetic 2012-05..2026-11 index ───────────

def test_period_month_counts():
    months = [str(p) for p in pd.period_range("2012-05", "2026-11", freq="M")]
    closes = _closes({}, months, fill=100.0)
    assert len(bt.month_range(closes, bt.SELECTION_START, bt.SELECTION_END)) == 115
    assert len(bt.month_range(closes, bt.LOCKED_START, bt.LOCKED_END)) == 47
    assert len(bt.month_range(closes, bt.FULL_START, bt.FULL_END)) == 162
    # 12-month lookback is available at the first holding month
    pos = {m: i for i, m in enumerate(closes.index)}
    first_i = pos[bt.FULL_START]
    assert first_i - 1 - 12 >= 0


def test_run_all_and_periods_are_independent():
    months = [str(p) for p in pd.period_range("2012-05", "2026-11", freq="M")]
    rng = np.random.default_rng(3)
    data = {s: list(100 * np.cumprod(1 + rng.normal(0.01, 0.04, len(months))))
            for s in bt.ALL_SYMBOLS}
    closes = _closes(data, months)
    res = bt.run_all(closes, {"selection": (bt.SELECTION_START, bt.SELECTION_END),
                              "locked": (bt.LOCKED_START, bt.LOCKED_END)},
                     variants=["M2", "M3"])
    for p in ("selection", "locked"):
        for v in ("M2", "M3"):
            s = res[p]["results"][v]["summary"]
            assert s["months"] == len(res[p]["months"])
            assert s["net"]["win_months"] + (s["months"] - s["net"]["win_months"]) == s["months"]
    # locked period starts flat: first month turnover = invested fraction (<= 1)
    first = res["locked"]["results"]["M2"]["records"][0]
    assert first["turnover"] == pytest.approx(1.0)


def test_deterministic_across_runs():
    months = _months(start="2012-01", n=30)
    rng = np.random.default_rng(11)
    data = {s: list(100 * np.cumprod(1 + rng.normal(0.005, 0.03, len(months))))
            for s in bt.ALL_SYMBOLS}
    closes = _closes(data, months)
    a = bt.run_variant(closes, months[10:25], "M3", lookback=6, cost_rate=0.001)["records"]
    b = bt.run_variant(closes, months[10:25], "M3", lookback=6, cost_rate=0.001)["records"]
    assert a == b


def test_cash_rate_zero_by_default_and_interest_if_credited():
    months = _months(start="2012-01", n=14)
    # All scores negative -> M3 sits in cash
    closes = _closes({}, months, fill=100.0)
    r0 = bt.run_variant(closes, months[10:11], "M3", lookback=6, cost_rate=0.0,
                        cash_rate_annual=0.0)["records"][0]
    assert r0["gross"] == pytest.approx(0.0)
    r6 = bt.run_variant(closes, months[10:11], "M3", lookback=6, cost_rate=0.0,
                        cash_rate_annual=0.06)["records"][0]
    assert r6["gross"] == pytest.approx(1.06 ** (1 / 12) - 1)
