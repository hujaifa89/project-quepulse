import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { StatusBadge } from '../../components/queue/StatusBadge';
import { Button } from '../../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card';
import { EmptyState } from '../../components/ui/empty-state';
import { Input } from '../../components/ui/input';
import { QueueListSkeleton } from '../../components/ui/skeleton';
import { Toast } from '../../components/ui/toast';
import { ApiClientError } from '../../lib/api-client';
import type { AdminOverviewResponse } from '../../lib/contracts/p1';
import type { StaffAuthState } from '../auth/useStaffAuth';
import { useLanguage } from '../i18n/LanguageContext';

export interface AdminOverviewScreenProps {
  auth: StaffAuthState;
  onNavigate: (path: string) => void;
}

type StatusFilter = 'all' | 'open' | 'paused' | 'idle';

export function AdminOverviewScreen({
  auth,
  onNavigate,
}: AdminOverviewScreenProps) {
  const { t, n } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  // Enforce <meta name="robots" content="noindex, nofollow" /> on /admin
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const existing = document.querySelector('meta[name="robots"]');
    const prevContent = existing?.getAttribute('content') ?? null;
    const meta = existing ?? document.createElement('meta');
    meta.setAttribute('name', 'robots');
    meta.setAttribute('content', 'noindex, nofollow');
    if (!existing) {
      document.head.appendChild(meta);
    }
    return () => {
      if (!existing && meta.parentNode) {
        meta.parentNode.removeChild(meta);
      } else if (existing && prevContent !== null) {
        existing.setAttribute('content', prevContent);
      } else if (existing) {
        existing.removeAttribute('content');
      }
    };
  }, []);

  const loadOverview = useCallback(
    async (isManualRefresh = false) => {
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setFetchError(null);
      try {
        const res = await auth.apiClient.getAdminOverview();
        setOverview(res);
        setNotFound(false);
      } catch (err) {
        if (
          err instanceof ApiClientError &&
          (err.code === 'NOT_FOUND' || err.code === 'UNAUTHENTICATED')
        ) {
          setOverview(null);
          setNotFound(true);
        } else {
          setFetchError(
            err instanceof Error
              ? err.message
              : t(
                  'Unable to load platform admin overview.',
                  'প্ল্যাটফর্ম অ্যাডমিন ওভারভিউ লোড করা যায়নি।',
                ),
          );
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [auth.apiClient, t],
  );

  useEffect(() => {
    if (auth.loading) return;
    if (!auth.user) {
      setOverview(null);
      setNotFound(true);
      setLoading(false);
      return;
    }
    void loadOverview(false);
  }, [auth.loading, auth.user, loadOverview]);

  const filteredOrgs = useMemo(() => {
    if (!overview) return [];
    const q = searchQuery.trim().toLowerCase();
    return overview.organizations.filter((org) => {
      if (statusFilter === 'open' && org.active_session_status !== 'open') {
        return false;
      }
      if (statusFilter === 'paused' && org.active_session_status !== 'paused') {
        return false;
      }
      if (statusFilter === 'idle' && org.active_session_status !== null) {
        return false;
      }
      if (!q) return true;
      return (
        org.org_name.toLowerCase().includes(q) ||
        org.timezone.toLowerCase().includes(q)
      );
    });
  }, [overview, searchQuery, statusFilter]);

  if (loading) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <QueueListSkeleton rows={4} />
      </main>
    );
  }

  // Zero-oracle generic 404 for anonymous and non-admin callers
  if (notFound) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <Card className="mx-auto max-w-lg">
          <CardHeader>
            <CardTitle>{t('Page Not Found', 'পৃষ্ঠাটি পাওয়া যায়নি')}</CardTitle>
            <CardDescription>
              {t(
                'The requested page does not exist or is unavailable.',
                'অনুরোধকৃত পৃষ্ঠাটি বিদ্যমান নয় বা এই মুহূর্তে অনুপলব্ধ।',
              )}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" onClick={() => onNavigate('/')}>
              {t('Return Home', 'হোম পেজে ফিরুন')}
            </Button>
          </CardContent>
        </Card>
      </main>
    );
  }

  if (fetchError && !overview) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8 space-y-4">
        <Toast
          variant="error"
          title={t(
            'Unable to load platform overview',
            'প্ল্যাটফর্ম ওভারভিউ লোড করা যায়নি',
          )}
          description={fetchError}
        />
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => void loadOverview(false)}>
            {t('Retry', 'আবার চেষ্টা করুন')}
          </Button>
          <Button variant="outline" onClick={() => onNavigate('/dashboard')}>
            {t('Back to Dashboard', 'ড্যাশবোর্ডে ফিরুন')}
          </Button>
        </div>
      </main>
    );
  }

  if (!overview) {
    return null;
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-outline-variant/25 pb-5">
        <div className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-wider text-primary">
            {t(
              'Platform Operations · Zero-PII Aggregate View',
              'প্ল্যাটফর্ম অপারেশন · সার্বিক পরিসংখ্যান',
            )}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-on-surface">
            {t('Platform Admin Overview', 'প্ল্যাটফর্ম অ্যাডমিন ওভারভিউ')}
          </h1>
          <p className="text-xs text-on-surface-variant tabular-nums">
            {t(
              'Server-verified aggregate view across tenant chambers · Snapshot',
              'সকল চেম্বারের সার্ভার-যাচাইকৃত সার্বিক পরিসংখ্যান · স্ন্যাপশট',
            )}{' '}
            {new Date(overview.overview.generated_at).toLocaleString()}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="compact"
          loading={refreshing}
          disabled={refreshing}
          onClick={() => void loadOverview(true)}
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          <span>{t('Refresh', 'রিফ্রেশ')}</span>
        </Button>
      </div>

      {fetchError ? (
        <Toast
          variant="error"
          title={t('Refresh failed', 'রিফ্রেশ ব্যর্থ হয়েছে')}
          description={fetchError}
          onDismiss={() => setFetchError(null)}
        />
      ) : null}

      <Card>
        <CardHeader className="border-b border-outline-variant/20">
          <CardTitle>{t('Platform Totals (UTC Day)', 'প্ল্যাটফর্ম মোট (আজ)')}</CardTitle>
          <CardDescription>
            {t(
              'Aggregate read-only counts from admin_overview and admin_org_summary. No patient PII is exposed.',
              'অ্যাডমিন সারসংক্ষেপ থেকে প্রাপ্ত মোট পরিসংখ্যান। রোগীর কোনো ব্যক্তিগত তথ্য দেখানো হয় না।',
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-5">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-2xl bg-surface-container-low p-3.5">
              <p className="text-xs font-semibold text-on-surface-variant">
                {t('Organizations', 'চেম্বার সংখ্যা')}
              </p>
              <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-on-surface">
                {n(overview.overview.total_organizations)}
              </p>
            </div>
            <div className="rounded-2xl bg-surface-container-low p-3.5">
              <p className="text-xs font-semibold text-on-surface-variant">
                {t('Active Sessions', 'সক্রিয় সেশন')}
              </p>
              <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-primary">
                {n(overview.overview.active_sessions)}
              </p>
            </div>
            <div className="rounded-2xl bg-surface-container-low p-3.5">
              <p className="text-xs font-semibold text-on-surface-variant">
                {t('Sessions Today', 'আজকের সেশন')}
              </p>
              <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-on-surface">
                {n(overview.overview.sessions_today_utc)}
              </p>
            </div>
            <div className="rounded-2xl bg-surface-container-low p-3.5">
              <p className="text-xs font-semibold text-on-surface-variant">
                {t('Tokens Today', 'আজকের টোকেন')}
              </p>
              <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-on-surface">
                {n(overview.overview.tokens_today_utc)}
              </p>
            </div>
            <div className="rounded-2xl bg-surface-container-low p-3.5">
              <p className="text-xs font-semibold text-on-surface-variant">
                {t('Valid Services', 'সম্পন্ন সেবা')}
              </p>
              <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-primary">
                {n(overview.overview.valid_services_today_utc)}
              </p>
            </div>
            <div className="rounded-2xl bg-surface-container-low p-3.5">
              <p className="text-xs font-semibold text-on-surface-variant">
                {t('Interrupted', 'বিঘ্নিত')}
              </p>
              <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-on-surface">
                {n(overview.overview.interrupted_services_today_utc)}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="border-b border-outline-variant/20">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>
                {t('Organizations', 'চেম্বার তালিকা')} ({n(filteredOrgs.length)}
                {filteredOrgs.length !== overview.organizations.length
                  ? t(
                      ` of ${overview.organizations.length}`,
                      ` / ${n(overview.organizations.length)}`,
                    )
                  : ''}
                )
              </CardTitle>
              <CardDescription>
                {t(
                  'Filter by chamber name, timezone, or active queue status.',
                  'চেম্বারের নাম, টাইমজোন বা সক্রিয় কিউ অবস্থা দিয়ে খুঁজুন।',
                )}
              </CardDescription>
            </div>

            <div
              role="group"
              aria-label={t(
                'Filter organizations by session status',
                'সেশন অবস্থা অনুযায়ী ফিল্টার',
              )}
              className="inline-flex rounded-xl border border-outline-variant/40 bg-surface-container-low p-1"
            >
              {(
                [
                  { id: 'all', label: t('all', 'সব') },
                  { id: 'open', label: t('open', 'চালু') },
                  { id: 'paused', label: t('paused', 'বিরতি') },
                  { id: 'idle', label: t('idle', 'নিষ্ক্রিয়') },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={statusFilter === tab.id}
                  onClick={() => setStatusFilter(tab.id)}
                  className={`min-h-[36px] rounded-lg px-3 text-xs font-bold capitalize whitespace-nowrap transition-colors cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-primary text-on-primary shadow-xs'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </CardHeader>

        <CardContent className="pt-5 space-y-4">
          <div className="max-w-sm">
            <Input
              id="admin-org-search"
              label={t('Search organizations', 'চেম্বার খুঁজুন')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t(
                'Filter by chamber name or timezone...',
                'চেম্বারের নাম বা টাইমজোন লিখুন...',
              )}
            />
          </div>

          {filteredOrgs.length === 0 ? (
            <EmptyState
              title={t('No matching organizations', 'কোনো চেম্বার পাওয়া যায়নি')}
              description={
                overview.organizations.length === 0
                  ? t(
                      'No tenant chambers have been created yet.',
                      'এখনো কোনো চেম্বার তৈরি হয়নি।',
                    )
                  : t(
                      'Try clearing your search term or status filter.',
                      'সার্চ বা ফিল্টার পরিবর্তন করে আবার চেষ্টা করুন।',
                    )
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-outline-variant/30 text-xs text-on-surface-variant">
                  <tr>
                    <th className="py-2 pr-4">{t('Organization', 'চেম্বার')}</th>
                    <th className="py-2 px-3">{t('Timezone', 'টাইমজোন')}</th>
                    <th className="py-2 px-3 text-right">{t('Members', 'সদস্য')}</th>
                    <th className="py-2 px-3">{t('Active Session', 'সক্রিয় সেশন')}</th>
                    <th className="py-2 px-3 text-right">{t('Tokens Today', 'আজকের টোকেন')}</th>
                    <th className="py-2 pl-3 text-right">{t('Created', 'তৈরির তারিখ')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/15">
                  {filteredOrgs.map((org) => (
                    <tr key={org.org_id}>
                      <td className="py-2.5 pr-4 font-bold text-on-surface">
                        {org.org_name}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs text-on-surface-variant">
                        {org.timezone}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-on-surface">
                        {n(org.member_count)}
                      </td>
                      <td className="py-2.5 px-3">
                        {org.active_session_status ? (
                          <StatusBadge status={org.active_session_status} />
                        ) : (
                          <span className="text-xs text-outline">
                            {t('Idle', 'নিষ্ক্রিয়')}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-primary">
                        {n(org.tokens_today_utc)}
                      </td>
                      <td className="py-2.5 pl-3 text-right font-mono text-xs text-on-surface-variant tabular-nums whitespace-nowrap">
                        {org.created_at.slice(0, 10)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
