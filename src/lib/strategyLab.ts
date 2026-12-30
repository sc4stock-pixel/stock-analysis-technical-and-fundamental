// src/lib/strategyLab.ts
// Strategy Lab data model (issue #103): scout log + generalized paper tracks.
//
// - `strategy_lab.json` (repo root) is Muse-supplied data: the scout log
//   (`candidates[]`) and any additional approved strategy tracks (`tracks[]`).
//   The seeded file is empty — no candidates, numbers or verdicts are invented.
// - The existing momentum M2 vs M4 track keeps living in
//   `momentum_paper_track.json` and is read as the first track entry through
//   `momentumTrackDefinition()`, an adapter that re-shapes the already-parsed
//   momentum file into the generalized track shape. `/paper-track` is untouched.
//   If `strategy_lab.json` later supplies a track with the same id
//   (`momentum-m2-m4`), that supplied track replaces the adapter entry.
//
// Sourcing invariant: a scout candidate is an atomic cited unit — `source` and
// `asOf` are required, and a candidate missing either is dropped and reported
// in `issues`. Track points follow the same invariant in strategyTrack.ts.
// See docs/strategy-lab-data.md.

import {
  PAPER_TRACK_HISTORICAL,
  PAPER_TRACK_RULES,
  parsePaperTrackFile,
} from "./paperTrack";
import {
  DEFAULT_TRACK_STALE_AFTER_DAYS,
  deriveTrackFreshness,
  deriveTrackStats,
  isIsoDate,
  isNonEmptyString,
  isPositiveNumber,
  isRecord,
  isSlug,
  parseTrackDefinition,
  type TrackDefinition,
  type TrackFreshness,
  type TrackHistoricalDef,
  type TrackPoint,
  type TrackRules,
  type TrackSeriesDef,
  type TrackStats,
} from "./strategyTrack";

export const STRATEGY_LAB_SCHEMA_VERSION = 1;
export const MOMENTUM_TRACK_ID = "momentum-m2-m4";

export const CANDIDATE_STATUSES = ["proposed", "testing", "paper", "rejected", "parked"] as const;
export type CandidateStatus = (typeof CANDIDATE_STATUSES)[number];

export interface ScoutCandidate {
  id: string;
  name: string;
  proposedDate: string; // ISO date the strategy was proposed
  mechanism: string; // mechanism summary
  evidence: string; // evidence summary
  status: CandidateStatus;
  verdict: string | null; // verdict / decision note (null when none recorded)
  trackId: string | null; // linked paper track id, when one exists
  backtestRef: string | null; // link/reference to a backtest, when one exists
  source: string; // citation covering this entry
  asOf: string; // ISO date of this entry
}

export interface StrategyLabFile {
  schemaVersion: 1;
  updated: string | null;
  staleAfterDays: number;
  candidates: ScoutCandidate[];
  tracks: TrackDefinition[];
  note: string | null;
}

/** A track definition resolved with derived statistics and freshness. */
export interface ResolvedTrack {
  id: string;
  name: string;
  summary: string | null;
  sourceLabel: string; // file the track came from
  series: TrackSeriesDef[];
  rules: TrackRules;
  historical: TrackHistoricalDef | null;
  staleAfterDays: number;
  updated: string | null;
  note: string | null;
  points: TrackPoint[];
  historicalPoints: TrackPoint[];
  stats: TrackStats;
  freshness: TrackFreshness;
  issues: string[];
}

export interface StrategyLabResponse {
  schemaVersion: 1;
  updated: string | null;
  staleAfterDays: number;
  candidates: ScoutCandidate[];
  tracks: ResolvedTrack[];
  issues: string[];
}

// ── scout candidates ──────────────────────────────────────────────────────────

function parseScoutCandidate(
  raw: unknown,
  index: number,
): { candidate?: ScoutCandidate; issues: string[] } {
  const base = `candidates[${index}]`;
  if (!isRecord(raw)) return { issues: [`${base}: not an object — candidate hidden`] };
  const idPart = isNonEmptyString(raw.id) ? ` (${raw.id.trim()})` : "";
  const L = `${base}${idPart}`;
  const issues: string[] = [];

  const id = isSlug(raw.id) ? raw.id : null;
  if (!id) issues.push(`${L}: invalid id ${JSON.stringify(raw.id)} (lowercase slug required)`);
  if (!isNonEmptyString(raw.name)) issues.push(`${L}: name missing`);
  if (!isIsoDate(raw.proposedDate)) issues.push(`${L}: proposedDate must be an ISO date`);
  if (!isNonEmptyString(raw.mechanism)) issues.push(`${L}: mechanism summary missing`);
  if (!isNonEmptyString(raw.evidence)) issues.push(`${L}: evidence summary missing`);
  const statusOk =
    typeof raw.status === "string" && (CANDIDATE_STATUSES as readonly string[]).includes(raw.status);
  if (!statusOk) {
    issues.push(
      `${L}: status must be one of ${CANDIDATE_STATUSES.join(" / ")} (got ${JSON.stringify(raw.status)})`,
    );
  }

  let verdict: string | null = null;
  if (raw.verdict !== undefined && raw.verdict !== null) {
    if (isNonEmptyString(raw.verdict)) verdict = raw.verdict.trim();
    else issues.push(`${L}: verdict must be a non-empty string when supplied`);
  }

  let trackId: string | null = null;
  if (raw.trackId !== undefined && raw.trackId !== null) {
    if (isSlug(raw.trackId)) trackId = raw.trackId;
    else issues.push(`${L}: trackId must be a lowercase slug when supplied`);
  }

  let backtestRef: string | null = null;
  if (raw.backtestRef !== undefined && raw.backtestRef !== null) {
    if (isNonEmptyString(raw.backtestRef)) backtestRef = raw.backtestRef.trim();
    else issues.push(`${L}: backtestRef must be a non-empty string when supplied`);
  }

  if (!isNonEmptyString(raw.source)) issues.push(`${L}: missing source citation — candidate hidden`);
  if (!isIsoDate(raw.asOf)) issues.push(`${L}: missing or invalid asOf — candidate hidden`);

  if (issues.length > 0) return { issues };

  return {
    issues: [],
    candidate: {
      id: id!,
      name: (raw.name as string).trim(),
      proposedDate: (raw.proposedDate as string).trim(),
      mechanism: (raw.mechanism as string).trim(),
      evidence: (raw.evidence as string).trim(),
      status: raw.status as CandidateStatus,
      verdict,
      trackId,
      backtestRef,
      source: (raw.source as string).trim(),
      asOf: (raw.asOf as string).trim(),
    },
  };
}

function emptyLabFile(): StrategyLabFile {
  return {
    schemaVersion: 1,
    updated: null,
    staleAfterDays: DEFAULT_TRACK_STALE_AFTER_DAYS,
    candidates: [],
    tracks: [],
    note: null,
  };
}

/**
 * Parse + validate `strategy_lab.json`.
 *
 * - `issues` holds file/candidate-level problems plus any dropped track
 *   definition (no card to show those on).
 * - `trackIssues` holds point-level issues per surviving track id, so each
 *   track card can show its own hidden-point report.
 */
export function parseStrategyLabFile(
  raw: unknown,
  opts: { knownTrackIds?: string[]; defaultStaleAfterDays?: number } = {},
): { file: StrategyLabFile; issues: string[]; trackIssues: Record<string, string[]> } {
  const issues: string[] = [];
  const trackIssues: Record<string, string[]> = {};

  if (!isRecord(raw)) {
    return {
      file: emptyLabFile(),
      issues: ["strategy_lab.json is not an object — no data rendered"],
      trackIssues,
    };
  }
  if (raw.schemaVersion !== STRATEGY_LAB_SCHEMA_VERSION) {
    return {
      file: emptyLabFile(),
      issues: [
        `schemaVersion must be ${STRATEGY_LAB_SCHEMA_VERSION} (got ${JSON.stringify(raw.schemaVersion)}) — no data rendered`,
      ],
      trackIssues,
    };
  }

  let updated: string | null = null;
  if (raw.updated !== undefined && raw.updated !== null) {
    if (isIsoDate(raw.updated)) updated = raw.updated.trim();
    else issues.push("updated is not a valid ISO date — ignored");
  }

  const defaultStale = opts.defaultStaleAfterDays ?? DEFAULT_TRACK_STALE_AFTER_DAYS;
  let staleAfterDays = defaultStale;
  if (raw.staleAfterDays !== undefined) {
    if (isPositiveNumber(raw.staleAfterDays)) staleAfterDays = raw.staleAfterDays;
    else issues.push(`staleAfterDays must be a positive number — using default ${defaultStale}`);
  }

  const candidates: ScoutCandidate[] = [];
  if (!Array.isArray(raw.candidates)) {
    issues.push("candidates must be an array — no candidates rendered");
  } else {
    const seen = new Set<string>();
    raw.candidates.forEach((rc, i) => {
      const parsed = parseScoutCandidate(rc, i);
      issues.push(...parsed.issues);
      if (!parsed.candidate) return;
      if (seen.has(parsed.candidate.id)) {
        issues.push(`candidates[${i}] (${parsed.candidate.id}): duplicate id — candidate hidden`);
        return;
      }
      seen.add(parsed.candidate.id);
      candidates.push(parsed.candidate);
    });
  }
  // Newest proposal first; ties broken by id for determinism.
  candidates.sort((a, b) => {
    const d = Date.parse(b.proposedDate) - Date.parse(a.proposedDate);
    if (d !== 0) return d;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const tracks: TrackDefinition[] = [];
  const trackIds = new Set<string>();
  if (!Array.isArray(raw.tracks)) {
    issues.push("tracks must be an array — no lab tracks rendered");
  } else {
    raw.tracks.forEach((rt, i) => {
      const parsed = parseTrackDefinition(rt, {
        label: `tracks[${i}]`,
        defaultStaleAfterDays: staleAfterDays,
      });
      if (!parsed.track) {
        issues.push(...parsed.issues);
        return;
      }
      const t = parsed.track;
      if (trackIds.has(t.id)) {
        issues.push(`tracks[${i}] (${t.id}): duplicate track id — track hidden`);
        return;
      }
      trackIds.add(t.id);
      tracks.push(t);
      if (parsed.issues.length > 0) trackIssues[t.id] = parsed.issues;
    });
  }

  // Candidate links must point at a track that actually exists; an unknown
  // reference is hidden (never a dead link) and reported, the candidate stays.
  const known = new Set<string>(opts.knownTrackIds ?? []);
  trackIds.forEach((id) => known.add(id));
  for (const c of candidates) {
    if (c.trackId && !known.has(c.trackId)) {
      issues.push(`candidates (${c.id}): track reference "${c.trackId}" not found — link hidden`);
      c.trackId = null;
    }
  }

  const file: StrategyLabFile = {
    schemaVersion: 1,
    updated,
    staleAfterDays,
    candidates,
    tracks,
    note: isNonEmptyString(raw.note) ? raw.note.trim() : null,
  };
  return { file, issues, trackIssues };
}

// ── momentum adapter (existing M2 vs M4 track as the first track entry) ──────

/**
 * Re-shape the Muse-supplied `momentum_paper_track.json` (issues #97/#99) into
 * the generalized TrackDefinition shape. No number is computed or invented —
 * the file is parsed by the existing paper-track parser, then mapped 1:1.
 */
export function momentumTrackDefinition(rawMomentum: unknown): {
  track: TrackDefinition | null;
  issues: string[];
} {
  const PREFIX = "momentum_paper_track.json";
  const { file, issues: momentumIssues } = parsePaperTrackFile(rawMomentum);
  const prefixed = momentumIssues.map((i) => `${PREFIX}: ${i}`);
  if (momentumIssues.length > 0 && file.points.length === 0 && file.historicalPoints.length === 0) {
    // The momentum file failed at schema level (or every point was invalid):
    // hide the adapted track and surface its issues at the lab level.
    return { track: null, issues: prefixed };
  }

  const mapPoint = (p: {
    month: string;
    asOf: string;
    source: string;
    nav: { M2: number; M4: number; SPY: number };
    holdings?: { M2: { symbol: string; return6mPct: number }[]; M4: { symbol: string; return6mPct: number }[] };
    switches?: { M2: number; M4: number };
  }): Record<string, unknown> => {
    const out: Record<string, unknown> = {
      month: p.month,
      asOf: p.asOf,
      source: p.source,
      nav: { M2: p.nav.M2, M4: p.nav.M4, SPY: p.nav.SPY },
    };
    if (p.holdings) {
      out.holdings = {
        M2: p.holdings.M2.map((h) => ({ symbol: h.symbol, return6mPct: h.return6mPct })),
        M4: p.holdings.M4.map((h) => ({ symbol: h.symbol, return6mPct: h.return6mPct })),
      };
    }
    if (p.switches) out.switches = { M2: p.switches.M2, M4: p.switches.M4 };
    return out;
  };

  const rawDef = {
    id: MOMENTUM_TRACK_ID,
    name: "Momentum M2 vs M4",
    summary: `${PAPER_TRACK_RULES.lines[0]} ${PAPER_TRACK_RULES.lines[1]}`,
    series: [
      { key: "M2", label: "M2 · top-3 momentum", role: "strategy" },
      { key: "M4", label: "M4 · all-7 equal weight", role: "strategy" },
      { key: "SPY", label: "SPY · reference only", role: "reference" },
    ],
    rules: {
      lines: [...PAPER_TRACK_RULES.lines],
      baselineDate: PAPER_TRACK_RULES.baselineDate,
      baselineAmount: PAPER_TRACK_RULES.baselineAmount,
      currency: PAPER_TRACK_RULES.currency,
      indexLevel: PAPER_TRACK_RULES.indexLevel,
      liveStartMonth: PAPER_TRACK_RULES.startMonth,
    },
    historical: {
      baselineDate: PAPER_TRACK_HISTORICAL.baselineDate,
      baselineMonth: PAPER_TRACK_HISTORICAL.baselineMonth,
      startMonth: PAPER_TRACK_HISTORICAL.startMonth,
      endMonth: PAPER_TRACK_HISTORICAL.endMonth,
      baselineAmount: PAPER_TRACK_HISTORICAL.baselineAmount,
      indexLevel: PAPER_TRACK_HISTORICAL.indexLevel,
    },
    staleAfterDays: file.staleAfterDays,
    updated: file.updated,
    points: file.points.map(mapPoint),
    historicalPoints: file.historicalPoints.map(mapPoint),
    note: file.note ?? null,
  };

  const parsed = parseTrackDefinition(rawDef, {
    label: PREFIX,
    defaultStaleAfterDays: file.staleAfterDays,
  });
  return { track: parsed.track, issues: [...prefixed, ...parsed.issues] };
}

// ── resolution ────────────────────────────────────────────────────────────────

function resolveTrack(
  def: TrackDefinition,
  sourceLabel: string,
  issues: string[],
  now?: Date,
): ResolvedTrack {
  const stats = deriveTrackStats(def);
  const freshness = deriveTrackFreshness(def, def.points, {
    updated: def.updated,
    staleAfterDays: def.staleAfterDays,
    now,
  });
  return {
    id: def.id,
    name: def.name,
    summary: def.summary,
    sourceLabel,
    series: def.series,
    rules: def.rules,
    historical: def.historical,
    staleAfterDays: def.staleAfterDays,
    updated: def.updated,
    note: def.note,
    points: def.points,
    historicalPoints: def.historicalPoints,
    stats,
    freshness,
    issues,
  };
}

/**
 * Resolve the full Strategy Lab response from the two raw data files.
 * Momentum M2 vs M4 is always the first track (unless a lab track supplies the
 * same id, which replaces it), followed by lab tracks in file order.
 */
export function resolveStrategyLab(
  labRaw: unknown,
  momentumRaw: unknown,
  opts: { now?: Date } = {},
): StrategyLabResponse {
  const momentum = momentumTrackDefinition(momentumRaw);
  const lab = parseStrategyLabFile(labRaw, {
    knownTrackIds: momentum.track ? [MOMENTUM_TRACK_ID] : [],
  });

  const tracks: ResolvedTrack[] = [];
  const labIds = new Set(lab.file.tracks.map((t) => t.id));
  if (momentum.track && !labIds.has(MOMENTUM_TRACK_ID)) {
    tracks.push(
      resolveTrack(momentum.track, "momentum_paper_track.json", momentum.issues, opts.now),
    );
  }
  for (const t of lab.file.tracks) {
    tracks.push(resolveTrack(t, "strategy_lab.json", lab.trackIssues[t.id] ?? [], opts.now));
  }

  const issues = [...lab.issues, ...(momentum.track ? [] : momentum.issues)];
  return {
    schemaVersion: 1,
    updated: lab.file.updated,
    staleAfterDays: lab.file.staleAfterDays,
    candidates: lab.file.candidates,
    tracks,
    issues,
  };
}
