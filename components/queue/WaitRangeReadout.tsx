import React from 'react';
import type { PublicTokenStatusFound } from '../../lib/contracts/public';
import {
  estimateFromPublicStatus,
  formatWaitEstimateMessage,
  type EstimateLocale,
} from '../../lib/domain';

export interface WaitRangeReadoutProps {
  projection: PublicTokenStatusFound;
  locale: EstimateLocale;
  nowMs?: number;
}

/**
 * Pure presentation of the domain wait-time range estimate.
 * Never shows exact departure timestamps ("leave at HH:MM").
 */
export function WaitRangeReadout({
  projection,
  locale,
  nowMs,
}: WaitRangeReadoutProps) {
  const estimate = estimateFromPublicStatus(projection, nowMs);
  const message = formatWaitEstimateMessage(estimate, locale);

  return (
    <div className="space-y-1.5">
      <p className="font-mono text-2xl font-extrabold tabular-nums text-on-surface sm:text-3xl">
        {message.headline}
      </p>
      {message.note ? (
        <p className="text-sm leading-relaxed text-on-surface-variant">
          {message.note}
        </p>
      ) : null}
    </div>
  );
}
