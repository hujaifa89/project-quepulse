import type { SessionStatus, TokenSnapshot, TokenStatus } from '../../database/types/database';
import type { PublicTokenApiResponse } from '../contracts/public';

export type WaitEstimateKind =
  | 'range'
  | 'less_than_5'
  | 'serving_now'
  | 'completed'
  | 'skipped'
  | 'cancelled'
  | 'session_paused'
  | 'session_closed';

export type WaitEstimateSource = 'observed' | 'default';

export interface WaitEstimate {
  kind: WaitEstimateKind;
  loMin?: number;
  hiMin?: number;
  source?: WaitEstimateSource;
}

export interface WaitTimeInput {
  sessionStatus: SessionStatus;
  tokenStatus: TokenStatus;
  peopleAhead: number;
  /** Token number currently serving (or null if nobody is serving). */
  servingNumber?: number | null;
  /** Elapsed seconds of the currently serving token, or null if nobody is serving. */
  servingElapsedSeconds?: number | null;
  /** Organization default service duration in seconds (default_service_minutes * 60). */
  defaultServiceSeconds: number;
  /** Optional raw recent valid durations in seconds (up to latest 5, 30..5400 s). */
  recentServiceDurationsSec?: readonly number[];
  /** Optional pre-aggregated stats from get_public_token_status RPC. */
  sampleSize?: number;
  avgServiceSeconds?: number | null;
  serviceStddevSeconds?: number;
}

export interface ServiceStatsSummary {
  sampleSize: number;
  muSeconds: number;
  sigmaSeconds: number;
  source: WaitEstimateSource;
}

const MIN_VALID_DURATION_SEC = 30;
const MAX_VALID_DURATION_SEC = 5400; // 90 minutes

function computeMedian(sortedAsc: readonly number[]): number {
  const n = sortedAsc.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  if (n % 2 === 1) {
    return sortedAsc[mid];
  }
  return (sortedAsc[mid - 1] + sortedAsc[mid]) / 2;
}

/**
 * Summarizes recent service durations into (mu, sigma, source) matching
 * `0001_core.sql`'s `get_public_token_status` statistics:
 * - Uses up to the latest 5 valid (30s..90m) durations.
 * - When N >= 4, trims outliers outside [median / 3, median * 3].
 * - Requires post-trim sampleSize >= 3 to use observed mean/stddev; otherwise falls back to org default.
 */
export function computeServiceStats(
  recentServiceDurationsSec: readonly number[] | undefined,
  defaultServiceSeconds: number,
  precomputed?: {
    sampleSize?: number;
    avgServiceSeconds?: number | null;
    serviceStddevSeconds?: number;
  },
): ServiceStatsSummary {
  const safeDefault = Math.max(60, Math.round(defaultServiceSeconds));

  if (recentServiceDurationsSec !== undefined) {
    const valid = recentServiceDurationsSec
      .filter(
        (d) =>
          Number.isFinite(d) &&
          d >= MIN_VALID_DURATION_SEC &&
          d <= MAX_VALID_DURATION_SEC,
      )
      .slice(0, 5);

    let trimmed = valid;
    if (valid.length >= 4) {
      const sorted = [...valid].sort((a, b) => a - b);
      const med = computeMedian(sorted);
      trimmed = valid.filter((d) => d >= med / 3 && d <= med * 3);
    }

    if (trimmed.length >= 3) {
      const n = trimmed.length;
      const mean = trimmed.reduce((sum, v) => sum + v, 0) / n;
      const variance =
        trimmed.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (n - 1);
      return {
        sampleSize: n,
        muSeconds: mean,
        sigmaSeconds: Math.sqrt(Math.max(0, variance)),
        source: 'observed',
      };
    }

    return {
      sampleSize: trimmed.length,
      muSeconds: safeDefault,
      sigmaSeconds: 0,
      source: 'default',
    };
  }

  const sampleSize = Math.max(0, Math.floor(precomputed?.sampleSize ?? 0));
  const avgSec = precomputed?.avgServiceSeconds ?? null;
  if (sampleSize >= 3 && avgSec !== null && Number.isFinite(avgSec) && avgSec > 0) {
    return {
      sampleSize,
      muSeconds: avgSec,
      sigmaSeconds: Math.max(0, precomputed?.serviceStddevSeconds ?? 0),
      source: 'observed',
    };
  }

  return {
    sampleSize,
    muSeconds: safeDefault,
    sigmaSeconds: 0,
    source: 'default',
  };
}

/**
 * Pure wait-time predictor implementing docs/WAIT-TIME-ALGORITHM.md:
 * - remaining_current = max(mu - elapsed, 0.25 * mu) when someone is serving, else 0
 * - point = remaining_current + people_ahead * mu (never counting serving patient twice)
 * - spread = 0.30 * point when N < 3 (default), else max(sqrt(ahead) * sigma, 0.10 * point)
 * - rounded outward to 5-minute intervals, with <5 min returning `less_than_5`
 */
export function estimateWaitTime(input: WaitTimeInput): WaitEstimate {
  switch (input.tokenStatus) {
    case 'serving':
      return { kind: 'serving_now' };
    case 'completed':
      return { kind: 'completed' };
    case 'skipped':
      return { kind: 'skipped' };
    case 'cancelled':
      return { kind: 'cancelled' };
    case 'waiting':
      break;
  }

  if (input.sessionStatus === 'closed') {
    return { kind: 'session_closed' };
  }
  if (input.sessionStatus === 'paused') {
    return { kind: 'session_paused' };
  }

  const stats = computeServiceStats(
    input.recentServiceDurationsSec,
    input.defaultServiceSeconds,
    {
      sampleSize: input.sampleSize,
      avgServiceSeconds: input.avgServiceSeconds,
      serviceStddevSeconds: input.serviceStddevSeconds,
    },
  );

  const someoneServing =
    input.servingNumber !== null && input.servingNumber !== undefined
      ? true
      : input.servingElapsedSeconds !== null &&
        input.servingElapsedSeconds !== undefined;

  const remainingCurrentSec = someoneServing
    ? Math.max(
        stats.muSeconds - Math.max(0, input.servingElapsedSeconds ?? 0),
        0.25 * stats.muSeconds,
      )
    : 0;

  const ahead = Math.max(0, Math.floor(input.peopleAhead));
  const pointSec = remainingCurrentSec + ahead * stats.muSeconds;

  const halfWidthSec =
    stats.source === 'default'
      ? 0.3 * pointSec
      : Math.max(Math.sqrt(ahead) * stats.sigmaSeconds, 0.1 * pointSec);

  const loRawMin = Math.max(0, (pointSec - halfWidthSec) / 60);
  const hiRawMin = Math.max(0, (pointSec + halfWidthSec) / 60);
  const pointMin = pointSec / 60;

  if (hiRawMin <= 5 || (pointMin < 5 && Math.floor(loRawMin / 5) * 5 === 0)) {
    return {
      kind: 'less_than_5',
      loMin: 0,
      hiMin: 5,
      source: stats.source,
    };
  }

  const loMin = Math.max(5, Math.floor(loRawMin / 5) * 5);
  const hiMin = Math.max(loMin + 5, Math.ceil(hiRawMin / 5) * 5);

  return {
    kind: 'range',
    loMin,
    hiMin,
    source: stats.source,
  };
}

/**
 * Convenience pure wrapper for Frontend `/q/[code]` public token projections.
 */
export function estimateFromPublicStatus(
  status: PublicTokenApiResponse,
  nowMs?: number,
): WaitEstimate {
  let elapsedSec = status.serving_elapsed_seconds;
  if (
    elapsedSec !== null &&
    nowMs !== undefined &&
    Number.isFinite(nowMs)
  ) {
    const serverMs = Date.parse(status.server_time);
    if (Number.isFinite(serverMs)) {
      elapsedSec = Math.max(0, elapsedSec + Math.floor((nowMs - serverMs) / 1000));
    }
  }

  return estimateWaitTime({
    sessionStatus: status.session_status,
    tokenStatus: status.token_status,
    peopleAhead: status.people_ahead,
    servingNumber: status.serving_number,
    servingElapsedSeconds: elapsedSec,
    defaultServiceSeconds: status.default_service_seconds,
    sampleSize: status.sample_size,
    avgServiceSeconds: status.avg_service_seconds,
    serviceStddevSeconds: status.service_stddev_seconds,
  });
}

export interface WaitingListEstimateInput {
  sessionStatus: SessionStatus;
  servingToken: Pick<TokenSnapshot, 'token_number' | 'serving_started_at'> | null;
  waitingTokens: Array<Pick<TokenSnapshot, 'id' | 'token_number' | 'sort_seq'>>;
  defaultServiceSeconds: number;
  recentServiceDurationsSec?: readonly number[];
  nowMs?: number;
}

export interface WaitingTokenEstimateItem {
  tokenId: string;
  tokenNumber: number;
  peopleAhead: number;
  estimate: WaitEstimate;
}

/**
 * Reuses `estimateWaitTime()` to compute honest wait ranges for every waiting
 * token in the staff queue dashboard, strictly ordered by `sort_seq ASC`.
 */
export function estimateForWaitingList(
  input: WaitingListEstimateInput,
): WaitingTokenEstimateItem[] {
  const now = input.nowMs ?? Date.now();
  let servingElapsedSeconds: number | null = null;
  let servingNumber: number | null = null;

  if (input.sessionStatus === 'open' && input.servingToken) {
    servingNumber = input.servingToken.token_number;
    const startedMs = input.servingToken.serving_started_at
      ? Date.parse(input.servingToken.serving_started_at)
      : NaN;
    servingElapsedSeconds = Number.isFinite(startedMs)
      ? Math.max(0, Math.floor((now - startedMs) / 1000))
      : 0;
  }

  const ordered = [...input.waitingTokens].sort((a, b) => a.sort_seq - b.sort_seq);

  return ordered.map((tok, idx) => ({
    tokenId: tok.id,
    tokenNumber: tok.token_number,
    peopleAhead: idx,
    estimate: estimateWaitTime({
      sessionStatus: input.sessionStatus,
      tokenStatus: 'waiting',
      peopleAhead: idx,
      servingNumber,
      servingElapsedSeconds,
      defaultServiceSeconds: input.defaultServiceSeconds,
      recentServiceDurationsSec: input.recentServiceDurationsSec,
    }),
  }));
}
