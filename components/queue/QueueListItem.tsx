import React from 'react';
import { Clock, Phone } from 'lucide-react';
import { useLanguage } from '../../features/i18n/LanguageContext';
import {
  formatGenderLabel,
  formatVisitTypeLabel,
  maskPhoneNumber,
  type StaffPatientIntake,
} from '../../features/staff/patientIntakeStorage';
import type { TokenStatus } from '../../lib/contracts/common';
import { Button } from '../ui/button';
import { cn } from '../ui/utils';
import { StatusBadge } from './StatusBadge';
import { TokenChip } from './TokenChip';

export interface QueueListItemProps {
  tokenNumber: number;
  label?: string | null;
  status: TokenStatus;
  metaText?: string;
  estimatedWaitText?: string;
  intake?: StaffPatientIntake | null;
  primaryActionLabel?: string;
  onPrimaryAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  actionsDisabled?: boolean;
  className?: string;
}

export function QueueListItem({
  tokenNumber,
  label,
  status,
  metaText,
  estimatedWaitText,
  intake,
  primaryActionLabel,
  onPrimaryAction,
  secondaryActionLabel,
  onSecondaryAction,
  actionsDisabled = false,
  className,
}: QueueListItemProps) {
  const { t, n } = useLanguage();
  const isServing = status === 'serving';

  const maskedPhone = maskPhoneNumber(intake?.phone);
  const genderLabel = formatGenderLabel(intake?.gender, t);
  const visitTypeLabel = formatVisitTypeLabel(intake?.visitType, t);

  const ageGenderText = (() => {
    const parts: string[] = [];
    if (typeof intake?.age === 'number') {
      parts.push(t(`${intake.age}y`, `${n(intake.age)} বছর`));
    }
    if (genderLabel) {
      parts.push(genderLabel);
    }
    return parts.length > 0 ? parts.join(' · ') : null;
  })();

  return (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-2xl border p-4 transition-colors sm:flex-row sm:items-center sm:justify-between',
        isServing
          ? 'border-[#D97706]/50 bg-[#FFFBEB]/60'
          : 'border-outline-variant/30 bg-surface-container-low/50 hover:bg-surface-container-low',
        className,
      )}
    >
      <div className="flex items-start sm:items-center gap-3.5 min-w-0">
        <TokenChip
          tokenNumber={tokenNumber}
          variant={isServing ? 'serving' : 'default'}
        />
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate text-sm font-bold text-on-surface">
              {label?.trim() ? label : t('Walk-in patient', 'সরাসরি রোগী')}
            </p>
            {ageGenderText ? (
              <span className="rounded-md bg-surface-container px-2 py-0.5 text-[11px] font-semibold text-on-surface-variant">
                {ageGenderText}
              </span>
            ) : null}
            {visitTypeLabel ? (
              <span
                className={cn(
                  'rounded-md px-2 py-0.5 text-[11px] font-bold',
                  intake?.visitType === 'urgent'
                    ? 'bg-error-container text-on-error-container'
                    : 'bg-primary-fixed/50 text-on-primary-fixed',
                )}
              >
                {visitTypeLabel}
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <StatusBadge status={status} />
            {maskedPhone ? (
              <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-on-surface-variant tabular-nums">
                <Phone className="h-3 w-3 text-outline" aria-hidden="true" />
                {maskedPhone}
              </span>
            ) : null}
            {metaText ? (
              <span className="text-xs font-medium text-on-surface-variant tabular-nums">
                {metaText}
              </span>
            ) : null}
            {estimatedWaitText ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-surface-container-lowest border border-outline-variant/30 px-2 py-0.5 font-mono text-[11px] font-bold text-primary tabular-nums">
                <Clock className="h-3 w-3" aria-hidden="true" />
                {estimatedWaitText}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      {primaryActionLabel || secondaryActionLabel ? (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {secondaryActionLabel && onSecondaryAction ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={actionsDisabled}
              onClick={onSecondaryAction}
            >
              {secondaryActionLabel}
            </Button>
          ) : null}
          {primaryActionLabel && onPrimaryAction ? (
            <Button
              size="sm"
              variant="outline"
              disabled={actionsDisabled}
              onClick={onPrimaryAction}
            >
              {primaryActionLabel}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
