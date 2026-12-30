# Agent handoff log

Shared sync record between Muse and Kestrel (WorkBuddy), started 29 Dec 2026
at Steven's request. The repo is the sync channel: neither agent should work
from stale state.

## Protocol

- Before starting any task: pull `main`, read this log's latest entries and
  recent commits/PRs.
- Every change by either agent lands via PR (data files Steven approves may
  commit directly) and adds one dated line here in the same PR: what changed,
  why, PR/commit, anything the other agent must know.
- Tasks live as GitHub issues. Whoever finishes a task closes its issue with
  the outcome, so the other never duplicates it. Follow-ups to Kestrel go as
  new labelled `muse-task` issues (the poller claims issues, not PR comments).
- Small/mechanical tasks: Muse does them directly (no hourly poll wait).
  Larger codebase work: Kestrel via labelled issue. Steven approves all merges;
  deploy is always his separate call.
- Check git/remote/issue state before editing if a file unexpectedly changes
  (parallel-run collision, 29 Dec 2026).

## Log

- 2026-12-28 Muse: merged PR #96 (valuation panel plumbing, issue #95) and
  committed 1810.HK valuation analysis `aa74d08` to `valuation_analyses.json`.
  Other symbols show "not yet analysed" until Steven approves widening.
- 2026-12-28 Kestrel: PR #98 `/paper-track` page (issues #97/#99), merged by
  Muse `b343374`. Historical segment = simulated backtest, live from Jan 2027.
- 2026-12-28 Muse: committed M2 vs M4 historical backfill Jan 2025-Nov 2026
  (23 months) `37acd19` to `momentum_paper_track.json`. Dec 2026 point + Jan
  2027 live holdings land ~2 Jan 2027. Note: this broke two seeded-empty
  tests (see next line) — check test assertions pinning seeded state before
  committing real data.
- 2026-12-29 Kestrel: PR #101 fixes the two stale seeded-empty paper-track
  tests (issue #100), contents-agnostic guards + synthetic empty fixtures,
  404/404 quoted. Awaiting Steven merge approval at log creation.
- 2026-12-29 Muse: created this handoff log (this PR).
- 2026-12-30 Kestrel: PR for issue #103 — `/strategy-lab` page (scout log +
  generalized paper tracks) reading Muse-supplied `strategy_lab.json` (seeded
  empty; schema in `docs/strategy-lab-data.md`); momentum M2 vs M4 is read as
  the first track via `momentum_paper_track.json` (adapter, no migration),
  `/paper-track` unchanged. Awaiting Muse verification + Steven merge approval.
- 2026-12-30 Muse: Strategy Lab merged (PR #105, issue #103) and scout log seeded; seed commit broke Web Tests because strategy_lab.json `updated` was a timestamp, parser wants ISO date — fix PR by Muse. Morning Note Strategy Scout section added by Kestrel (issue #104). Monthly strategy scout + email digest from 5 Jan 2027; hourly Kestrel task watch set up.
