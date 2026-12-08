import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Settings } from 'lucide-react';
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
import { UuidSchema } from '../../lib/contracts/common';
import {
  AuditLogsQuerySchema,
  OrgReportsQuerySchema,
  type AuditLogsResponse,
  type OrgReportsResponse,
} from '../../lib/contracts/p1';
import { RequireStaffAuth } from '../auth/RequireStaffAuth';
import type { StaffAuthState } from '../auth/useStaffAuth';
import { useLanguage } from '../i18n/LanguageContext';
import { loadStaffWorkspace } from './workspaceStorage';

export interface OwnerReportsScreenProps {
  auth: StaffAuthState;
  onNavigate: (path: string) => void;
}

const DAY_PRESETS = [7, 14, 30, 90] as const;
const AUDIT_LIMIT_PRESETS = [25, 50, 100] as const;

export function formatDurationCompact(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) {
    return '—';
  }
  const rounded = Math.max(0, Math.round(seconds));
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  if (mins === 0) {
    return `${secs}s`;
  }
  if (secs === 0) {
    return `${mins}m`;
  }
  return `${mins}m ${secs}s`;
}

export function formatHourWindow(hour: number): string {
  const start = String(hour).padStart(2, '0');
  const end = String((hour + 1) % 24).padStart(2, '0');
  return `${start}:00 – ${end}:00`;
}

export function OwnerReportsScreen({
  auth,
  onNavigate,
}: OwnerReportsScreenProps) {
  const { t, n } = useLanguage();
  const userId = auth.user?.id ?? null;

  const [orgId, setOrgId] = useState('');
  const [orgName, setOrgName] = useState<string | null>(null);
  const [days, setDays] = useState('30');
  const [auditLimit, setAuditLimit] = useState<number>(25);

  const [orgIdError, setOrgIdError] = useState<string | null>(null);
  const [daysError, setDaysError] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reports, setReports] = useState<OrgReportsResponse | null>(null);
  const [audit, setAudit] = useState<AuditLogsResponse | null>(null);

  const fetchOwnerData = useCallback(
    async (targetOrgId: string, windowDays: number, limit: number) => {
      setLoading(true);
      setError(null);
      try {
        const [rep, aud] = await Promise.all([
          auth.apiClient.getOrgReports(targetOrgId, { days: windowDays }),
          auth.apiClient.getOrgAuditLogs(targetOrgId, { limit }),
        ]);
        setReports(rep);
        setAudit(aud);
      } catch (err) {
        setReports(null);
        setAudit(null);
        if (err instanceof ApiClientError && err.code === 'NOT_FOUND') {
          setError(
            t(
              'Organization reports and audit logs are only accessible to organization owners.',
              'রিপোর্ট ও অডিট লগ শুধুমাত্র চেম্বার মালিকদের জন্য উন্মুক্ত।',
            ),
          );
        } else {
          setError(
            err instanceof Error
              ? err.message
              : t('Unable to load reports.', 'রিপোর্ট লোড করা যায়নি।'),
          );
        }
      } finally {
        setLoading(false);
      }
    },
    [auth.apiClient, t],
  );

  // Auto-populate and fetch for active workspace org on mount
  useEffect(() => {
    if (!userId) return;
    const saved = loadStaffWorkspace(userId);
    if (saved.org?.id) {
      setOrgId(saved.org.id);
      setOrgName(saved.org.name);
      void fetchOwnerData(saved.org.id, 30, 25);
    }
  }, [userId, fetchOwnerData]);

  const validateAndLoad = (nextDays = days, nextLimit = auditLimit) => {
    setOrgIdError(null);
    setDaysError(null);

    const parsedOrg = UuidSchema.safeParse(orgId.trim());
    if (!parsedOrg.success) {
      setOrgIdError(
        t('Enter a valid Organization UUID.', 'সঠিক চেম্বার UUID লিখুন।'),
      );
      return;
    }

    const parsedDays = OrgReportsQuerySchema.safeParse({ days: nextDays });
    if (!parsedDays.success) {
      setDaysError(
        t(
          'Days must be an integer between 1 and 365.',
          'দিনের সংখ্যা অবশ্যই ১ থেকে ৩৬৫-এর মধ্যে হতে হবে।',
        ),
      );
      return;
    }

    const parsedLimit = AuditLogsQuerySchema.safeParse({ limit: nextLimit });
    const safeLimit = parsedLimit.success ? parsedLimit.data.limit : 25;

    void fetchOwnerData(parsedOrg.data, parsedDays.data.days, safeLimit);
  };

  const handleLoad = (e: React.FormEvent) => {
    e.preventDefault();
    validateAndLoad(days, auditLimit);
  };

  const busiestHour = reports?.peak_hours[0] ?? null;

  return (
    <RequireStaffAuth auth={auth} fromPath="/reports" onNavigate={onNavigate}>
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-outline-variant/25 pb-5">
          <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-wider text-primary">
              {t('Owner Analytics', 'মালিক অ্যানালিটিক্স ও অডিট')}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-on-surface">
              {t('Owner Daily Reports & Audit Log', 'দৈনিক রিপোর্ট ও অডিট লগ')}
            </h1>
            <p className="text-sm text-on-surface-variant">
              {orgName
                ? t(
                    `${orgName} · Real daily throughput, service timing, peak hours, and immutable audit entries.`,
                    `${orgName} · প্রকৃত দৈনিক টোকেন সংখ্যা, পরামর্শ সময়, ব্যস্ত ঘণ্টা এবং অডিট লগ।`,
                  )
                : t(
                    'Real daily token throughput, service durations, peak hours, and immutable audit history.',
                    'প্রকৃত দৈনিক টোকেন সংখ্যা, পরামর্শের গড় সময়, ব্যস্ত ঘণ্টা এবং অডিট ইতিহাস।',
                  )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {reports ? (
              <Button
                type="button"
                variant="outline"
                size="compact"
                loading={loading}
                disabled={loading}
                onClick={() => validateAndLoad(days, auditLimit)}
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>{t('Refresh', 'রিফ্রেশ')}</span>
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="compact"
              onClick={() => onNavigate('/settings')}
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
              <span>{t('Team & Settings', 'টিম ও সেটিংস')}</span>
            </Button>
          </div>
        </div>

        <Card>
          <CardHeader className="border-b border-outline-variant/20">
            <CardTitle>{t('Report Scope', 'রিপোর্টের সময়সীমা')}</CardTitle>
            <CardDescription>
              {t(
                'Owner-only endpoints (GET /api/orgs/:id/reports and /audit). All metrics are computed strictly from real database records.',
                'শুধুমাত্র চেম্বার মালিকদের জন্য। সকল পরিসংখ্যান সরাসরি ডেটাবেস রেকর্ড থেকে হিসাব করা হয়।',
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-5 space-y-4">
            <form
              onSubmit={handleLoad}
              noValidate
              className="flex flex-wrap items-end gap-3"
            >
              <div className="flex-1 min-w-[240px]">
                <Input
                  id="report-org-id"
                  label={t('Organization UUID', 'চেম্বার UUID')}
                  value={orgId}
                  onChange={(e) => {
                    setOrgId(e.target.value);
                    setOrgIdError(null);
                  }}
                  placeholder={t('Organization UUID', 'চেম্বার UUID')}
                  error={orgIdError}
                  disabled={loading}
                />
              </div>
              <div className="w-32">
                <Input
                  id="report-days"
                  label={t('Days (1–365)', 'দিন (১–৩৬৫)')}
                  type="number"
                  min={1}
                  max={365}
                  value={days}
                  onChange={(e) => {
                    setDays(e.target.value);
                    setDaysError(null);
                  }}
                  error={daysError}
                  disabled={loading}
                />
              </div>
              <Button
                type="submit"
                loading={loading}
                disabled={loading || !orgId.trim()}
              >
                {t('Load Reports', 'রিপোর্ট দেখুন')}
              </Button>
            </form>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-on-surface-variant">
                  {t('Window:', 'সময়কাল:')}
                </span>
                <div
                  role="group"
                  aria-label={t('Report window presets', 'রিপোর্ট সময়সীমা বাছাই')}
                  className="inline-flex rounded-xl border border-outline-variant/40 bg-surface-container-low p-1"
                >
                  {DAY_PRESETS.map((preset) => {
                    const active = Number(days) === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        aria-pressed={active}
                        disabled={loading}
                        onClick={() => {
                          const str = String(preset);
                          setDays(str);
                          setDaysError(null);
                          if (UuidSchema.safeParse(orgId.trim()).success) {
                            validateAndLoad(str, auditLimit);
                          }
                        }}
                        className={`min-h-[36px] rounded-lg px-3 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                          active
                            ? 'bg-primary text-on-primary shadow-xs'
                            : 'text-on-surface-variant hover:text-on-surface'
                        }`}
                      >
                        {t(`${preset}d`, `${n(preset)} দিন`)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-on-surface-variant">
                  {t('Audit rows:', 'অডিট সারি:')}
                </span>
                <div
                  role="group"
                  aria-label={t('Audit log limit', 'অডিট লগ সীমা')}
                  className="inline-flex rounded-xl border border-outline-variant/40 bg-surface-container-low p-1"
                >
                  {AUDIT_LIMIT_PRESETS.map((limit) => {
                    const active = auditLimit === limit;
                    return (
                      <button
                        key={limit}
                        type="button"
                        aria-pressed={active}
                        disabled={loading}
                        onClick={() => {
                          setAuditLimit(limit);
                          if (UuidSchema.safeParse(orgId.trim()).success) {
                            validateAndLoad(days, limit);
                          }
                        }}
                        className={`min-h-[36px] rounded-lg px-3 text-xs font-bold tabular-nums whitespace-nowrap transition-colors cursor-pointer ${
                          active
                            ? 'bg-primary text-on-primary shadow-xs'
                            : 'text-on-surface-variant hover:text-on-surface'
                        }`}
                      >
                        {n(limit)}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {error ? (
          <Toast
            variant="error"
            title={t(
              'Unable to Load Owner Reports',
              'রিপোর্ট লোড করা যায়নি',
            )}
            description={error}
            onDismiss={() => setError(null)}
          />
        ) : null}

        {loading && !reports ? <QueueListSkeleton rows={4} /> : null}

        {reports ? (
          <Card>
            <CardHeader className="border-b border-outline-variant/20">
              <CardTitle>
                {t(
                  `Summary · ${reports.window_days} days · ${reports.timezone}`,
                  `সারসংক্ষেপ · ${n(reports.window_days)} দিন · ${reports.timezone}`,
                )}
              </CardTitle>
              <CardDescription>
                {t(
                  'Computed strictly from recorded tokens and valid non-interrupted service durations.',
                  'সংরক্ষিত টোকেন এবং সম্পন্ন হওয়া পরামর্শ সময়ের ভিত্তিতে হিসাবকৃত।',
                )}
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5 space-y-6">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div className="rounded-2xl bg-surface-container-low p-4">
                  <p className="text-xs font-semibold text-on-surface-variant">
                    {t('Total Tokens', 'মোট টোকেন')}
                  </p>
                  <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-on-surface">
                    {n(reports.total_tokens)}
                  </p>
                </div>
                <div className="rounded-2xl bg-surface-container-low p-4">
                  <p className="text-xs font-semibold text-on-surface-variant">
                    {t('Avg Service', 'গড় পরামর্শ')}
                  </p>
                  <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-primary">
                    {n(formatDurationCompact(reports.avg_service_seconds))}
                  </p>
                </div>
                <div className="rounded-2xl bg-surface-container-low p-4">
                  <p className="text-xs font-semibold text-on-surface-variant">
                    {t('Avg Wait', 'গড় অপেক্ষা')}
                  </p>
                  <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-on-surface">
                    {n(formatDurationCompact(reports.avg_wait_seconds))}
                  </p>
                </div>
                <div className="rounded-2xl bg-surface-container-low p-4">
                  <p className="text-xs font-semibold text-on-surface-variant">
                    {t('Busiest Hour', 'ব্যস্ততম ঘণ্টা')}
                  </p>
                  <p className="mt-1 font-mono text-xl font-extrabold tabular-nums text-on-surface">
                    {busiestHour ? n(formatHourWindow(busiestHour.hour)) : '—'}
                  </p>
                  {busiestHour ? (
                    <p className="text-xs text-on-surface-variant tabular-nums">
                      {t(
                        `${busiestHour.token_count} tokens`,
                        `${n(busiestHour.token_count)} টোকেন`,
                      )}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="grid gap-6 lg:grid-cols-12">
                {/* Daily Throughput Table */}
                <div className="lg:col-span-8 space-y-2.5 min-w-0">
                  <h2 className="font-display text-base font-bold text-on-surface">
                    {t('Daily Token Breakdown', 'দৈনিক টোকেন বিভাজন')}
                  </h2>
                  {reports.tokens_per_day.length > 0 ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-outline-variant/30 text-xs text-on-surface-variant">
                          <tr>
                            <th className="py-2 pr-4">{t('Day', 'তারিখ')}</th>
                            <th className="py-2 px-3 text-right">{t('Total', 'মোট')}</th>
                            <th className="py-2 px-3 text-right">{t('Completed', 'সম্পন্ন')}</th>
                            <th className="py-2 px-3 text-right">{t('Skipped', 'স্কিপ')}</th>
                            <th className="py-2 px-3 text-right">{t('Cancelled', 'বাতিল')}</th>
                            <th className="py-2 pl-3 text-right">{t('Completion', 'হার')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-outline-variant/15 tabular-nums">
                          {reports.tokens_per_day.map((row) => {
                            const pct =
                              row.total_tokens > 0
                                ? Math.round(
                                    (row.completed_tokens / row.total_tokens) *
                                      100,
                                  )
                                : 0;
                            return (
                              <tr key={row.day}>
                                <td className="py-2.5 pr-4 font-mono text-on-surface">
                                  {row.day}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-bold text-on-surface">
                                  {n(row.total_tokens)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono text-on-surface-variant">
                                  {n(row.completed_tokens)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono text-on-surface-variant">
                                  {n(row.skipped_tokens)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono text-on-surface-variant">
                                  {n(row.cancelled_tokens)}
                                </td>
                                <td className="py-2.5 pl-3 text-right font-mono font-semibold text-primary">
                                  {`${n(pct)}%`}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <EmptyState
                      title={t(
                        'No tokens recorded in this window',
                        'এই সময়সীমায় কোনো টোকেন রেকর্ড নেই',
                      )}
                      description={t(
                        'Daily throughput rows appear automatically once tokens are issued in a queue session.',
                        'কিউ সেশনে টোকেন ইস্যু শুরু হলেই এখানে দৈনিক পরিসংখ্যান দেখা যাবে।',
                      )}
                    />
                  )}
                </div>

                {/* Peak Hours Table */}
                <div className="lg:col-span-4 space-y-2.5 min-w-0">
                  <h2 className="font-display text-base font-bold text-on-surface">
                    {t('Peak Arrival Hours', 'ব্যস্ততম আগমন ঘণ্টা')}
                  </h2>
                  {reports.peak_hours.length > 0 ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-outline-variant/30 text-xs text-on-surface-variant">
                          <tr>
                            <th className="py-2 pr-3">{t('Hour Window', 'সময়')}</th>
                            <th className="py-2 pl-3 text-right">{t('Tokens', 'টোকেন')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-outline-variant/15 tabular-nums">
                          {reports.peak_hours.map((entry) => (
                            <tr key={entry.hour}>
                              <td className="py-2.5 pr-3 font-mono text-on-surface">
                                {formatHourWindow(entry.hour)}
                              </td>
                              <td className="py-2.5 pl-3 text-right font-mono font-bold text-primary">
                                {n(entry.token_count)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-sm text-on-surface-variant">
                      {t(
                        'No arrival hours recorded in this window.',
                        'এই সময়সীমায় কোনো আগমনের তথ্য নেই।',
                      )}
                    </p>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        ) : null}

        {audit ? (
          <Card>
            <CardHeader className="border-b border-outline-variant/20">
              <CardTitle>
                {t(
                  `Recent Audit Trail (${audit.logs.length})`,
                  `সাম্প্রতিক অডিট লগ (${n(audit.logs.length)})`,
                )}
              </CardTitle>
              <CardDescription>
                {t(
                  'Append-only operational log recorded inside Postgres RPC transactions.',
                  'ডেটাবেস ট্রানজেকশনে সংরক্ষিত অপরিবর্তনীয় অপারেশনাল অডিট লগ।',
                )}
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-4">
              {audit.logs.length === 0 ? (
                <p className="text-sm text-on-surface-variant">
                  {t(
                    'No audit entries recorded yet.',
                    'এখনো কোনো অডিট লগ তৈরি হয়নি।',
                  )}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-outline-variant/30 text-xs text-on-surface-variant">
                      <tr>
                        <th className="py-2 pr-4">{t('Action', 'কার্যক্রম')}</th>
                        <th className="py-2 px-3">{t('Session / Token', 'সেশন / টোকেন')}</th>
                        <th className="py-2 pl-3 text-right">{t('Recorded At', 'সময়')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant/15">
                      {audit.logs.map((entry) => (
                        <tr key={entry.id}>
                          <td className="py-2.5 pr-4 font-mono text-xs font-bold text-primary">
                            {entry.action}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-xs text-on-surface-variant">
                            {entry.token_id
                              ? `${t('token', 'টোকেন')}:${entry.token_id.slice(0, 8)}`
                              : entry.session_id
                                ? `${t('session', 'সেশন')}:${entry.session_id.slice(0, 8)}`
                                : t('org', 'চেম্বার')}
                          </td>
                          <td className="py-2.5 pl-3 text-right font-mono text-xs text-on-surface-variant tabular-nums whitespace-nowrap">
                            {new Date(entry.created_at).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        ) : null}
      </main>
    </RequireStaffAuth>
  );
}
