"""Unit tests for the earnings-cache merge + empty-overwrite guard
(fetch_av_earnings.py).

Regression context: 18 Dec 2026 run #49 fetched nothing usable,
overwrote av_earnings_cache.json with data={} and exited 0. These
tests pin the never-worse merge and the loud failure.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from fetch_av_earnings import (
    entry_is_usable,
    finalize_cache,
    guard_status,
    load_existing_data,
    merge_cache_data,
)

UNIVERSE = ["AAPL", "MSFT", "GOOGL", "META", "AMD", "NVDA", "TSM",
            "SPY", "QQQ", "9988.HK", "0700.HK", "0100.HK"]


def _entry(n, freq="Q", eps="1.00"):
    return {"frequency": freq, "quarters": [
        {"fiscalDateEnding": f"20{24 + i // 4}-{(i % 4) * 3 + 3:02d}-28",
         "reportedEPS": eps}
        for i in range(n)
    ]}


def _data(symbols, n=12):
    return {s: _entry(n) for s in symbols}


US7 = UNIVERSE[:7]


# ── Usability = consumer minimum (7Q / 5H) ─────────────────────────

def test_entry_usability_thresholds():
    assert entry_is_usable(_entry(7, "Q")) is True
    assert entry_is_usable(_entry(6, "Q")) is False
    assert entry_is_usable(_entry(5, "H")) is True
    assert entry_is_usable(_entry(4, "H")) is False
    assert entry_is_usable(_entry(12)["quarters"]) is True   # old list format
    assert entry_is_usable(None) is False
    assert entry_is_usable({}) is False


# ── Merge: preserve / prune / overwrite / degraded ─────────────────

def test_merge_preserves_prior_when_fresh_empty():
    existing = _data(US7)
    assert merge_cache_data(existing, {}, UNIVERSE) == existing


def test_merge_prunes_removed_symbols():
    existing = _data(US7 + ["REMOVED"])
    merged = merge_cache_data(existing, {}, UNIVERSE)
    assert "REMOVED" not in merged
    assert list(merged) == US7


def test_merge_fresh_usable_overwrites_prior():
    existing = _data(US7, n=12)
    fresh = {"AAPL": _entry(12, eps="9.99")}
    merged = merge_cache_data(existing, fresh, UNIVERSE)
    assert merged["AAPL"]["quarters"][0]["reportedEPS"] == "9.99"
    assert merged["MSFT"] == existing["MSFT"]


def test_merge_degraded_fresh_never_evicts_prior():
    existing = _data(US7, n=12)
    fresh = {"AAPL": _entry(3)}          # below 7Q consumer minimum
    merged = merge_cache_data(existing, fresh, UNIVERSE)
    assert merged["AAPL"] == existing["AAPL"]


def test_merge_degraded_fresh_kept_when_no_prior():
    merged = merge_cache_data({}, {"0100.HK": _entry(3, "H")}, UNIVERSE)
    assert list(merged) == ["0100.HK"]


def test_merge_ignores_fresh_outside_universe():
    merged = merge_cache_data({}, _data(["NOTINUNIVERSE"]), UNIVERSE)
    assert merged == {}


# ── Guard thresholds (fresh vs prior) ──────────────────────────────

def test_guard_thresholds():
    assert guard_status(prior_count=7, fresh_count=0) == "fail"
    assert guard_status(prior_count=7, fresh_count=3) == "fail"   # < ceil(7/2)=4
    assert guard_status(prior_count=13, fresh_count=7) == "warn"  # >= ceil(13/2)=7, partial
    assert guard_status(prior_count=7, fresh_count=7) == "ok"
    assert guard_status(prior_count=0, fresh_count=0) == "fail"
    assert guard_status(prior_count=0, fresh_count=5) == "ok"     # first population
    assert guard_status(prior_count=7, fresh_count=4) == "warn"   # exactly half, rounded up


# ── Finalize: total failure preserves cache, exits 1 ───────────────

def test_finalize_total_failure_preserves_seven_and_exits_1(tmp_path, capsys):
    out = tmp_path / "av_earnings_cache.json"
    existing = _data(US7)
    code = finalize_cache(existing, {}, UNIVERSE, out,
                          existing_updated="2026-12-13T19:43:04Z")
    assert code == 1
    cache = json.loads(out.read_text())
    assert list(cache["data"]) == US7
    assert cache["data"] == existing
    assert cache["stocks"] == UNIVERSE
    # Failed run must not fake freshness
    assert cache["updated"] == "2026-12-13T19:43:04Z"
    assert "::error::" in capsys.readouterr().out


def test_finalize_partial_refresh_warns_and_exits_0(tmp_path, capsys):
    out = tmp_path / "av_earnings_cache.json"
    existing = _data(US7)
    fresh = _data(US7[:4], n=12)
    code = finalize_cache(existing, fresh, UNIVERSE, out,
                          existing_updated="2026-12-13T19:43:04Z")
    assert code == 0
    cache = json.loads(out.read_text())
    assert list(cache["data"]) == US7          # 4 fresh + 3 stale preserved
    assert cache["updated"] != "2026-12-13T19:43:04Z"
    assert "::warning::" in capsys.readouterr().out


def test_finalize_full_refresh_clean(tmp_path, capsys):
    out = tmp_path / "av_earnings_cache.json"
    code = finalize_cache(_data(US7), _data(US7), UNIVERSE, out)
    assert code == 0
    out_text = capsys.readouterr().out
    assert "::error::" not in out_text and "::warning::" not in out_text


def test_finalize_no_prior_no_fresh_fails(tmp_path):
    out = tmp_path / "av_earnings_cache.json"
    assert finalize_cache({}, {}, UNIVERSE, out) == 1
    assert json.loads(out.read_text())["data"] == {}


# ── Loading existing cache ─────────────────────────────────────────

def test_load_existing_data_missing_and_corrupt(tmp_path):
    assert load_existing_data(tmp_path / "nope.json") == {}
    bad = tmp_path / "bad.json"
    bad.write_text("{not json")
    assert load_existing_data(bad) == {}


def test_load_existing_data_roundtrip(tmp_path):
    path = tmp_path / "av_earnings_cache.json"
    path.write_text(json.dumps(
        {"updated": "2026-12-13T19:43:04Z", "stocks": US7, "data": _data(US7)}))
    assert list(load_existing_data(path)) == US7
