import React from 'react';
import { RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { cn } from '../ui/utils';
import { useLanguage } from '../../features/i18n/LanguageContext';

export type ConnectionStateKind = 'live' | 'reconnecting' | 'polling' | 'offline';

export interface ConnectionBadgeProps {
  state: ConnectionStateKind;
  label?: string;
  className?: string;
}

const CONNECTION_CONFIG: Record<
  ConnectionStateKind,
  {
    defaultLabel: string;
    bnLabel: string;
    classes: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  live: {
    defaultLabel: 'Live',
    bnLabel: 'লাইভ',
    classes: 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]',
    icon: Wifi,
  },
  reconnecting: {
    defaultLabel: 'Reconnecting',
    bnLabel: 'পুনঃসংযোগ হচ্ছে',
    classes: 'border-slate-300 bg-slate-100 text-slate-800',
    icon: RefreshCw,
  },
  polling: {
    defaultLabel: 'Auto-refresh',
    bnLabel: 'স্বয়ংক্রিয় আপডেট',
    classes: 'border-[#BAE6FD] bg-[#F0F9FF] text-[#0369A1]',
    icon: RefreshCw,
  },
  offline: {
    defaultLabel: 'Offline',
    bnLabel: 'অফলাইন',
    classes: 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]',
    icon: WifiOff,
  },
};

export function ConnectionBadge({
  state,
  label,
  className,
}: ConnectionBadgeProps) {
  const { isBn } = useLanguage();
  const cfg = CONNECTION_CONFIG[state];
  const Icon = cfg.icon;

  return (
    <span
      role="status"
      aria-live="polite"
      className={cn(
        'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0',
        cfg.classes,
        className,
      )}
    >
      <Icon
        className={cn(
          'h-3.5 w-3.5 shrink-0',
          state === 'reconnecting' ? 'animate-spin' : '',
        )}
        aria-hidden="true"
      />
      <span>{label ?? (isBn ? cfg.bnLabel : cfg.defaultLabel)}</span>
    </span>
  );
}
