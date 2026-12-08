import React from 'react';
import type { QueuePulseApiClient } from '../../../../lib/api-client';
import type { PublicTokenStatusFound } from '../../../../lib/contracts/public';
import { PublicTokenScreen } from '../../../../features/public/PublicTokenScreen';

export interface PublicTokenPageProps {
  params?: { code?: string };
  onNavigate?: (path: string) => void;
  initialData?: PublicTokenStatusFound | null;
  initialNotFound?: boolean;
  client?: Pick<QueuePulseApiClient, 'getPublicTokenStatus'>;
}

export function PublicTopBar({
  onNavigate,
}: {
  onNavigate: (path: string) => void;
}) {
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-[1160px] items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/');
          }}
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap"
        >
          QueuePulse
        </a>
        <a
          href="/q"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/q');
          }}
          className="inline-flex min-h-[48px] items-center rounded-xl px-3 text-xs font-medium text-[#0F766E] hover:bg-[#F0FDFA] whitespace-nowrap"
        >
          Other Slip
        </a>
      </div>
    </header>
  );
}

export default function PublicTokenPage({
  params,
  onNavigate,
  initialData,
  initialNotFound,
  client,
}: PublicTokenPageProps) {
  const navigate = (path: string) => {
    if (onNavigate) {
      onNavigate(path);
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.assign(path);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <PublicTopBar onNavigate={navigate} />
      <PublicTokenScreen
        code={params?.code}
        onNavigate={navigate}
        initialData={initialData}
        initialNotFound={initialNotFound}
        client={client}
      />
    </div>
  );
}
