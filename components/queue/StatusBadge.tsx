import React from 'react';
import {
  BellRing,
  CheckCircle2,
  Clock,
  Lock,
  PauseCircle,
  Play,
  SkipForward,
  XCircle,
} from 'lucide-react';
import { cn } from '../ui/utils';
import { useLanguage } from '../../features/i18n/LanguageContext';

export type QueueStatusKind =
  | 'open'
  | 'paused'
  | 'closed'
  | 'waiting'
  | 'serving'
  | 'your-turn'
  | 'completed'
  | 'skipped'
  | 'cancelled';

export interface StatusBadgeProps {
  status: QueueStatusKind;
  label?: string;
  className?: string;
}

const STATUS_CONFIG: Record<
  QueueStatusKind,
  {
    defaultLabel: string;
    bnLabel: string;
    classes: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  open: {
    defaultLabel: 'Open',
    bnLabel: 'চালু',
    classes: 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]',
    icon: CheckCircle2,
  },
  paused: {
    defaultLabel: 'Paused',
    bnLabel: 'বিরতি',
    classes: 'border-slate-300 bg-slate-100 text-slate-800',
    icon: PauseCircle,
  },
  closed: {
    defaultLabel: 'Closed',
    bnLabel: 'বন্ধ',
    classes: 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]',
    icon: Lock,
  },
  waiting: {
    defaultLabel: 'Waiting',
    bnLabel: 'অপেক্ষমাণ',
    classes: 'border-slate-300 bg-slate-50 text-slate-700',
    icon: Clock,
  },
  serving: {
    // Amber #D97706 reserved exclusively for serving / your-turn
    defaultLabel: 'Now Serving',
    bnLabel: 'এখন চলছে',
    classes: 'border-[#D97706] bg-[#FFFBEB] text-[#92400E]',
    icon: Play,
  },
  'your-turn': {
    // Amber #D97706 reserved exclusively for serving / your-turn
    defaultLabel: 'Your Turn',
    bnLabel: 'আপনার পালা',
    classes: 'border-[#D97706] bg-[#FFFBEB] text-[#92400E]',
    icon: BellRing,
  },
  completed: {
    defaultLabel: 'Completed',
    bnLabel: 'সম্পন্ন',
    classes: 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]',
    icon: CheckCircle2,
  },
  skipped: {
    defaultLabel: 'Skipped',
    bnLabel: 'বাদ পড়েছে',
    classes: 'border-slate-300 bg-slate-100 text-slate-700',
    icon: SkipForward,
  },
  cancelled: {
    defaultLabel: 'Cancelled',
    bnLabel: 'বাতিল',
    classes: 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]',
    icon: XCircle,
  },
};

/**
 * Semantic queue/session status badge. Always pairs icon + explicit text label
 * with WCAG AA contrast; amber (#D97706) is strictly reserved for serving / your-turn.
 */
export function StatusBadge({ status, label, className }: StatusBadgeProps) {
  const { isBn } = useLanguage();
  const cfg = STATUS_CONFIG[status];
  const Icon = cfg.icon;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0',
        cfg.classes,
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label ?? (isBn ? cfg.bnLabel : cfg.defaultLabel)}</span>
    </span>
  );
}
