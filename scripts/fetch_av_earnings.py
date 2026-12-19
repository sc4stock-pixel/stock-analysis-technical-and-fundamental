#!/usr/bin/env python3
"""
Fetch quarterly EPS for all portfolio stocks and write av_earnings_cache.json.

Tiered data sources:
  Tier 1 — US stocks  : Alpha Vantage EARNINGS endpoint
  Tier 2 — HK stocks  : Akshare (Eastmoney) stock_financial_hk_report_em
  Skip   — ETFs       : No EPS data; Code 33 returns null naturally

Semi-annual reporters (e.g. Geely) are detected automatically.
H2 EPS is computed as FY − H1 and stored with frequency='H'. The web consumer
(analyze-stock.ts) matches year-ago periods by fiscalDateEnding (date-aware),
so gaps in the series degrade to "no data" instead of wrong comparisons.

Runs weekly via GitHub Actions. AV_KEY must be set as a GitHub secret.
"""
import json, math, os, sys, time, warnings
from datetime import date as _date
from datetime import datetime, timezone
from pathlib import Path

warnings.filterwarnings("ignore")

ROOT = Path(__file__).parent.parent


# ═══════════════════════════════════════════════════════════════════
# Pure helpers — unit-tested in test_av_earnings_conversion.py
# ═══════════════════════════════════════════════════════════════════

def _days_between(d1: str, d2: str) -> int:
    a = _date(int(d1[:4]), int(d1[5:7]), int(d1[8:10]))
    b = _date(int(d2[:4]), int(d2[5:7]), int(d2[8:10]))
    return (b - a).days


def split_fiscal_years(all_periods: list) -> list:
    """Split ascending (date, ytd_value) pairs into fiscal-year groups.

    Boundary (YTD reset) when:
      a) profitable reset: value drops >40% vs previous YTD
      b) loss-maker reset: negative YTD shrinks >40% toward zero
         (e.g. -2.4 YTD FY-end → -0.3 new-FY Q1); the old `prev_val > 0`
         guard made loss-makers invisible and merged fiscal years
      c) calendar gap: >140 days since the previous period — a missing
         quarter must not let the YTD subtraction lump two quarters together
      d) group already has 4 quarters — a fiscal year cannot have more;
         caps damage if a)/b) miss a reset
    """
    fiscal_groups: list = [[all_periods[0]]] if all_periods else []
    for i in range(1, len(all_periods)):
        prev_dt, prev_val = all_periods[i - 1]
        curr_dt, curr_val = all_periods[i]
        profit_reset = prev_val > 0 and curr_val / prev_val < 0.6
        loss_reset   = prev_val < 0 and curr_val > prev_val * 0.6
        period_gap   = _days_between(prev_dt, curr_dt) > 140
        group_full   = len(fiscal_groups[-1]) >= 4
        if profit_reset or loss_reset or period_gap or group_full:
            fiscal_groups.append([])
        fiscal_groups[-1].append(all_periods[i])
    return fiscal_groups


def detect_cumulative(fiscal_groups: list) -> bool:
    """True when most multi-period fiscal years have monotonically
    non-decreasing |YTD| (5% tolerance absorbs rounding noise like BYD Q2
    2024) — the signature of cumulative YTD reporting.

    Absolute value, not raw value: a cumulative LOSS-maker's YTD series is
    monotonically decreasing (-0.5 → -1.2 → -1.8 → -2.4); the old raw-value
    non-decrease check classified those as individual quarters and skipped
    the conversion entirely."""
    cumul_fy = sum(
        1 for fy in fiscal_groups if len(fy) >= 2
        and all(
            abs(fy[j + 1][1]) >= abs(fy[j][1]) * 0.95
            for j in range(len(fy) - 1)
        )
    )
    total_fy = sum(1 for fy in fiscal_groups if len(fy) >= 2)
    return total_fy > 0 and cumul_fy / total_fy > 0.5


def convert_cumulative_quarters(fiscal_groups: list) -> list:
    """Convert YTD groups → individual quarters (newest-first dicts).

    Within each fiscal year subtract the previous period; prev resets to 0.0
    at each FY boundary so Q1 = Q1_ytd. The difference is SIGNED — a loss
    quarter inside a profitable FY is a real negative EPS, not 0. (The old
    max(…, 0.0) clamp hid losses and fed phony 0s into the YoY growth math.)
    """
    quarters = []
    for fy in reversed(fiscal_groups):   # newest FY first
        prev = 0.0
        for dt, eps_val in fy:           # ascending within FY
            incremental = eps_val - prev
            quarters.append({
                "fiscalDateEnding": dt,
                "reportedEPS": str(round(incremental, 4)),
            })
            prev = eps_val
    quarters.sort(key=lambda x: x["fiscalDateEnding"], reverse=True)
    return quarters


def build_hk_quarterly(all_periods: list) -> tuple[list, str]:
    """Full HK quarterly path: detect cumulative YTD reporting and convert.

    all_periods: ascending (date, value) pairs.
    Returns (quarters newest-first, tag for logging).
    """
    fiscal_groups = split_fiscal_years(all_periods)
    if detect_cumulative(fiscal_groups):
        return convert_cumulative_quarters(fiscal_groups), " (YTD→individual converted)"
    # Already individual quarterly values — use as-is
    quarters = [
        {"fiscalDateEnding": dt, "reportedEPS": str(round(val, 4))}
        for dt, val in reversed(all_periods)
    ]
    return quarters, ""


def build_hk_semiannual(rows: list) -> list:
    """Semi-annual path: rows of (date, value) where Jun = H1 YTD, Dec = FY.
    H2 = FY − H1 (signed). Years with FY but no H1 are skipped — the
    date-aware consumer treats the gap as 'no data', not a wrong compare."""
    ann: dict = {}  # year → {H1, FY}
    for dt, val in rows:
        yr, mo = int(dt[:4]), int(dt[5:7])
        if mo == 6:
            ann.setdefault(yr, {})["H1"] = (dt, val)
        elif mo == 12:
            ann.setdefault(yr, {})["FY"] = (dt, val)

    periods = []
    for yr in sorted(ann.keys(), reverse=True):
        d = ann[yr]
        if "H1" in d:
            periods.append({"fiscalDateEnding": d["H1"][0], "reportedEPS": str(round(d["H1"][1], 4))})
        if "H1" in d and "FY" in d:
            h2 = d["FY"][1] - d["H1"][1]
            periods.append({"fiscalDateEnding": d["FY"][0], "reportedEPS": str(round(h2, 4))})

    # Sort newest-first (H2/FY before H1 within same year)
    periods.sort(key=lambda x: x["fiscalDateEnding"], reverse=True)
    return periods


# ═══════════════════════════════════════════════════════════════════
# Cache merge + empty-overwrite guard
# ═══════════════════════════════════════════════════════════════════
# Incident 18 Dec 2026: every fetch failed, the script wrote data={}
# over a populated cache and exited 0 (green run, Code 33 blank
# universe-wide). The merge below is never-worse: a fresh entry only
# replaces a prior one when it meets the consumer minimum
# (analyze-stock.ts evaluateCode33 needs perYear+3 periods: 7 for
# quarterly, 5 for semi-annual), prior entries still in the universe
# are preserved, and a collapsed refresh fails loudly (exit 1) while
# still writing the merged cache.

MIN_PERIODS = {"Q": 7, "H": 5}


def _entry_periods(entry) -> list:
    """Period list for a cache entry, tolerating the old US-only
    format (symbol -> [quarters]) as well as {frequency, quarters}."""
    if isinstance(entry, list):
        return entry
    if isinstance(entry, dict):
        return entry.get("quarters") or []
    return []


def entry_is_usable(entry) -> bool:
    """True when the entry meets the consumer minimum period count."""
    freq = entry.get("frequency", "Q") if isinstance(entry, dict) else "Q"
    return len(_entry_periods(entry)) >= MIN_PERIODS.get(freq, MIN_PERIODS["Q"])


def load_existing_cache(path) -> tuple[dict, str | None]:
    """(data, updated) from the cache on disk; ({}, None) when the
    file is missing or unreadable — a corrupt cache must not crash
    the run before the guard can report counts."""
    try:
        with open(path) as f:
            cache = json.load(f)
    except (OSError, ValueError) as e:
        print(f"WARNING: could not read existing cache {path}: {e}")
        return {}, None
    data = cache.get("data") if isinstance(cache, dict) else None
    return (data if isinstance(data, dict) else {}), cache.get("updated")


def load_existing_data(path) -> dict:
    return load_existing_cache(path)[0]


def merge_cache_data(existing: dict, fresh: dict, universe: list) -> dict:
    """Never-worse merge, universe order, removed symbols pruned.

    Fresh replaces prior only when usable (>=7Q / >=5H); a degraded
    fresh entry never evicts a good prior one. A fresh entry with no
    prior counterpart is kept even if degraded (chart data, and the
    guard counts usable entries only)."""
    merged: dict = {}
    for symbol in universe:
        if symbol in fresh and entry_is_usable(fresh[symbol]):
            merged[symbol] = fresh[symbol]
        elif symbol in existing:
            merged[symbol] = existing[symbol]
        elif symbol in fresh:
            merged[symbol] = fresh[symbol]
    return merged


def guard_status(prior_count: int, fresh_count: int) -> str:
    """'fail' | 'warn' | 'ok' for a refresh, vs the prior populated
    count (not universe size — ETFs/semi-annual names legitimately
    have no entry, so a universe % would false-fire).

    fail: nothing usable fetched, or fewer than half (rounded up)
          of the prior entries refreshed — upstream is broken.
    warn: refreshed at least half but not all prior entries.
    ok:   every prior entry refreshed (or first-ever population)."""
    if fresh_count == 0 or fresh_count < math.ceil(prior_count / 2):
        return "fail"
    if fresh_count < prior_count:
        return "warn"
    return "ok"


def _write_cache_atomic(out_path, cache: dict) -> None:
    tmp_path = out_path.with_suffix(out_path.suffix + ".tmp")
    with open(tmp_path, "w") as f:
        json.dump(cache, f, indent=2)
        f.write("\n")
    os.replace(tmp_path, out_path)


def finalize_cache(existing: dict, fresh: dict, universe: list,
                   out_path, existing_updated: str | None = None) -> int:
    """Merge, guard, write atomically. Returns the process exit code:
    1 when the refresh collapsed (merged cache still written, so the
    prior data survives), 0 otherwise. `updated` only advances when
    something usable was fetched — a failed run must not fake
    freshness."""
    prior = [s for s in universe if s in existing and entry_is_usable(existing[s])]
    refreshed = [s for s in universe if s in fresh and entry_is_usable(fresh[s])]
    stale = [s for s in prior if s not in refreshed]
    merged = merge_cache_data(existing, fresh, universe)
    status = guard_status(len(prior), len(refreshed))

    updated = (
        datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        if refreshed or not existing_updated
        else existing_updated
    )
    _write_cache_atomic(Path(out_path), {
        "updated": updated,
        "stocks": universe,
        "data": merged,
    })

    print(f"\n✓ Wrote {out_path}  ({len(merged)}/{len(universe)} stocks populated; "
          f"prior usable {len(prior)}, freshly refreshed {len(refreshed)})")
    for sym, v in merged.items():
        freq = v.get("frequency", "Q") if isinstance(v, dict) else "Q"
        print(f"  {sym:<12} freq={freq}  n={len(_entry_periods(v))}"
              f"{'  (stale — preserved)' if sym in stale else ''}")

    if status == "fail":
        print(f"::error::Earnings refresh collapsed: {len(refreshed)} usable "
              f"entries fetched vs {len(prior)} prior (threshold "
              f"{math.ceil(len(prior) / 2)}). Prior entries preserved in "
              f"the merged cache; check AV_KEY/quota and Akshare upstream.")
        return 1
    if status == "warn" or stale:
        print(f"::warning::Partial earnings refresh: {len(refreshed)}/"
              f"{len(prior)} prior entries refreshed; stale preserved: "
              f"{', '.join(stale) if stale else 'none'}")
    return 0


# ═══════════════════════════════════════════════════════════════════
# Script body
# ═══════════════════════════════════════════════════════════════════

def main() -> int:
    # ── Load portfolio ────────────────────────────────────────────────
    with open(ROOT / "portfolio.json") as f:
        raw = json.load(f)
    stocks   = raw.get("portfolio", raw) if isinstance(raw, dict) else raw
    us_syms  = [s["symbol"] for s in stocks if s.get("exchange") == "US"]
    hk_syms  = [s["symbol"] for s in stocks if s.get("exchange") == "HK"]

    print(f"US stocks  ({len(us_syms)}): {us_syms}")
    print(f"HK stocks  ({len(hk_syms)}): {hk_syms}")

    out_path = ROOT / "av_earnings_cache.json"
    existing, existing_updated = load_existing_cache(out_path)
    print(f"Existing cache: {len(existing)} entries "
          f"(updated {existing_updated}) — preserved unless refreshed")

    data: dict = {}

    # ═══════════════════════════════════════════════════════════════════
    # TIER 1 — Alpha Vantage (US)
    # ═══════════════════════════════════════════════════════════════════
    AV_KEY = os.environ.get("AV_KEY")

    if us_syms:
        if not AV_KEY:
            # Total US failure: fresh count stays 0 for this tier and
            # the guard fails the run if prior entries existed.
            print("\nWARNING: AV_KEY not set — US tier cannot refresh")
        else:
            import urllib.request
            print(f"\n── Tier 1: Alpha Vantage — {len(us_syms)} US stocks ──")
            print(f"   Estimated time: ~{len(us_syms) * 13}s (5 req/min rate limit)\n")

            for i, symbol in enumerate(us_syms):
                if i > 0:
                    time.sleep(13)

                url = f"https://www.alphavantage.co/query?function=EARNINGS&symbol={symbol}&apikey={AV_KEY}"
                print(f"  [{i+1}/{len(us_syms)}] {symbol} ...", end=" ", flush=True)

                try:
                    with urllib.request.urlopen(url, timeout=30) as resp:
                        result = json.loads(resp.read())

                    note = result.get("Note") or result.get("Information") or result.get("Error Message")
                    if note:
                        print(f"WARNING: {note[:100]}")
                        continue

                    quarters = result.get("quarterlyEarnings", [])
                    valid = [
                        {"fiscalDateEnding": q["fiscalDateEnding"], "reportedEPS": q["reportedEPS"]}
                        for q in quarters[:12]
                        if q.get("reportedEPS") not in (None, "None", "", "0.0000")
                    ]
                    if valid:
                        data[symbol] = {"frequency": "Q", "quarters": valid}
                        print(f"{len(valid)} quarters  latest: {valid[0]['fiscalDateEnding']} EPS={valid[0]['reportedEPS']}")
                    else:
                        print("no valid EPS data")

                except Exception as e:
                    print(f"ERROR: {e}")

    # ═══════════════════════════════════════════════════════════════════
    # TIER 2 — Akshare / Eastmoney (HK)
    # ═══════════════════════════════════════════════════════════════════
    if hk_syms:
        try:
            import akshare as ak
            print(f"\n── Tier 2: Akshare — {len(hk_syms)} HK stocks ──\n")
        except ImportError:
            print("\nWARNING: akshare not installed — skipping HK stocks")
            ak = None

        if ak:
            for symbol in hk_syms:
                # Convert "0700.HK" → "00700", "9988.HK" → "09988"
                raw_code = symbol.replace(".HK", "")
                code = raw_code.zfill(5)   # pad to 5 digits (HK convention)

                print(f"  {symbol} ({code}) ...", end=" ", flush=True)
                time.sleep(2)  # brief pause between Akshare calls

                try:
                    df = ak.stock_financial_hk_report_em(
                        stock=code, symbol="利润表", indicator="报告期"
                    )

                    # Extract Basic EPS rows (fallback to diluted)
                    eps_df = df[df["STD_ITEM_NAME"] == "每股基本盈利"].copy()
                    if eps_df.empty:
                        eps_df = df[df["STD_ITEM_NAME"] == "每股摊薄盈利"].copy()
                    if eps_df.empty:
                        print("no EPS row found")
                        continue

                    eps_df = eps_df.sort_values("REPORT_DATE", ascending=False).head(16)

                    # Build flat (date, value) list, drop invalid values
                    all_rows = []
                    for _, r in eps_df.iterrows():
                        dt  = str(r["REPORT_DATE"])[:10]
                        val = r["AMOUNT"]
                        if val is None or str(val) in ("None", "", "nan"):
                            continue
                        all_rows.append((dt, float(val)))

                    # Detect reporting frequency from period months
                    months = set(dt[5:7] for dt, _ in all_rows)

                    if months <= {"06", "12"}:
                        # ── Semi-annual reporter ──────────────────────────
                        periods = build_hk_semiannual(all_rows)
                        if len(periods) >= 6:
                            data[symbol] = {"frequency": "H", "quarters": periods}
                            print(f"{len(periods)} semi-annual periods  latest: {periods[0]['fiscalDateEnding']} EPS={periods[0]['reportedEPS']}")
                        else:
                            print(f"only {len(periods)} semi-annual periods — insufficient")

                    else:
                        # ── Quarterly reporter (cumulative YTD aware) ─────
                        # Fiscal-year-aware: the old Dec/Mar calendar-year
                        # ratio failed for non-calendar FY stocks (e.g.
                        # Alibaba, FY Apr–Mar). See split_fiscal_years().
                        all_periods = sorted(all_rows, key=lambda x: x[0])
                        quarters, cumulative_tag = build_hk_quarterly(all_periods)

                        if len(quarters) >= 7:
                            data[symbol] = {"frequency": "Q", "quarters": quarters}
                            print(f"{len(quarters)} quarters{cumulative_tag}  latest: {quarters[0]['fiscalDateEnding']} EPS={quarters[0]['reportedEPS']}")
                        else:
                            print(f"only {len(quarters)} quarters — insufficient")

                except Exception as e:
                    print(f"ERROR: {e}")

    # ═══════════════════════════════════════════════════════════════════
    # Merge with existing cache, guard, write (never-worse)
    # ═══════════════════════════════════════════════════════════════════
    return finalize_cache(existing, data, us_syms + hk_syms, out_path,
                          existing_updated=existing_updated)


if __name__ == "__main__":
    sys.exit(main())
