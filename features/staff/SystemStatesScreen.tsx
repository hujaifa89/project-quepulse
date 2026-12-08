import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  BatteryCharging,
  CheckCircle2,
  Clock,
  Coffee,
  Headphones,
  Hourglass,
  Info,
  MessageSquare,
  MessageSquareWarning,
  Monitor,
  PauseCircle,
  Play,
  Printer,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { Toast } from '../../components/ui/toast';
import { RequireStaffAuth } from '../auth/RequireStaffAuth';
import type { StaffAuthState } from '../auth/useStaffAuth';
import { useLanguage } from '../i18n/LanguageContext';
import { loadStaffWorkspace } from './workspaceStorage';

export interface SystemStatesScreenProps {
  auth: StaffAuthState;
  onNavigate: (path: string) => void;
}

type StateFilter = 'all' | 'offline' | 'paused' | 'error' | 'skeleton';

export function SystemStatesScreen({
  auth,
  onNavigate,
}: SystemStatesScreenProps) {
  const { t, n } = useLanguage();
  const workspace = auth.user
    ? loadStaffWorkspace(auth.user.id)
    : { org: null, activeSessionId: null };
  const chamberName = workspace.org?.name ?? "Dr. Karim's Chamber";
  const chamberHotline = workspace.org?.hotline ?? '+880 1912-345678';

  const [filter, setFilter] = useState<StateFilter>('all');

  // Live countdown timers for interactive resilience previews
  const [offlineCountdown, setOfflineCountdown] = useState(4);
  const [patientCountdown, setPatientCountdown] = useState(7);
  const [smsBackoff, setSmsBackoff] = useState(18);

  // Interactive button simulation states
  const [reconnectState, setReconnectState] = useState<
    'idle' | 'reconnecting' | 'verified'
  >('idle');
  const [patientRefreshState, setPatientRefreshState] = useState<
    'idle' | 'checking' | 'updated'
  >('idle');
  const [boardSyncState, setBoardSyncState] = useState<
    'idle' | 'syncing' | 'online'
  >('idle');
  const [reprintDone, setReprintDone] = useState(false);

  // Interactive Break state controls
  const [breakMinutesRemaining, setBreakMinutesRemaining] = useState(6);
  const [bufferAdjustment, setBufferAdjustment] = useState(20);
  const [pausedElapsed, setPausedElapsed] = useState(14);

  // Toast feedback
  const [toast, setToast] = useState<{
    variant: 'info' | 'success' | 'error';
    title: string;
    description?: string;
  } | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setOfflineCountdown((prev) => (prev <= 1 ? 5 : prev - 1));
      setPatientCountdown((prev) => (prev <= 1 ? 8 : prev - 1));
      setSmsBackoff((prev) => (prev <= 1 ? 20 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const handleForceReconnect = async () => {
    if (reconnectState === 'reconnecting') return;
    setReconnectState('reconnecting');
    try {
      await auth.apiClient.healthCheck();
    } catch {
      // Proceed with clean local resilience demonstration if offline
    }
    window.setTimeout(() => {
      setReconnectState('verified');
      setToast({
        variant: 'success',
        title: t(
          'Heartbeat Restored — Sync Verified',
          'সার্ভার সংযোগ ফিরেছে — সিঙ্ক সম্পন্ন',
        ),
        description: t(
          'Local buffer verified with zero queue conflicts.',
          'লোকাল বাফারের সব পরিবর্তন কোনো কনফ্লিক্ট ছাড়াই যাচাই হয়েছে।',
        ),
      });
      window.setTimeout(() => setReconnectState('idle'), 3000);
    }, 650);
  };

  const handlePatientRefresh = () => {
    if (patientRefreshState === 'checking') return;
    setPatientRefreshState('checking');
    window.setTimeout(() => {
      setPatientRefreshState('updated');
      window.setTimeout(() => setPatientRefreshState('idle'), 2000);
    }, 600);
  };

  const handleBoardSync = async () => {
    if (boardSyncState === 'syncing') return;
    setBoardSyncState('syncing');
    try {
      await auth.apiClient.healthCheck();
    } catch {
      // Ignore if offline
    }
    window.setTimeout(() => {
      setBoardSyncState('online');
      setToast({
        variant: 'success',
        title: t(
          'Display Board Re-authenticated',
          'ডিসপ্লে বোর্ড পুনরায় সংযুক্ত হয়েছে',
        ),
        description: t(
          'Realtime subscription and heartbeat active.',
          'রিয়েলটাইম সিঙ্ক ও হার্টবিট পুনরায় সক্রিয় হয়েছে।',
        ),
      });
      window.setTimeout(() => setBoardSyncState('idle'), 3000);
    }, 700);
  };

  const handleExtendBreak = () => {
    setBreakMinutesRemaining((prev) => prev + 5);
    setBufferAdjustment((prev) => prev + 5);
    setPausedElapsed((prev) => prev + 5);
    setToast({
      variant: 'info',
      title: t('Break extended by +5 minutes', 'বিরতি আরও ৫ মিনিট বাড়ানো হয়েছে'),
      description: t(
        'Waiting patients see updated buffer automatically without losing serial rank.',
        'অপেক্ষমাণ রোগীরা সিরিয়াল না হারিয়েই আপডেটেড অপেক্ষার সময় দেখতে পাচ্ছেন।',
      ),
    });
  };

  const handleAudioAnnouncement = () => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(587.33, ctx.currentTime);
        gain.gain.setValueAtTime(0.06, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.35);
      }
    } catch {
      // Ignore audio autoplay block cleanly
    }
    setToast({
      variant: 'info',
      title: t('Chamber Announcement Broadcasted', 'চেম্বার অডিও ঘোষণা পাঠানো হয়েছে'),
      description: t(
        'Gentle chime played for waiting lounge counter.',
        'ওয়েটিং লাউঞ্জ কাউন্টারে মৃদু অডিও সংকেত বাজানো হয়েছে।',
      ),
    });
  };

  const showOffline = filter === 'all' || filter === 'offline';
  const showPaused = filter === 'all' || filter === 'paused';
  const showError = filter === 'all' || filter === 'error';
  const showSkeleton = filter === 'all' || filter === 'skeleton';

  const filterOptions: ReadonlyArray<{
    id: StateFilter;
    label: string;
    dotClass?: string;
  }> = [
    { id: 'all', label: t('All States', 'সব স্টেট') },
    {
      id: 'offline',
      label: t(
        '1. Disconnected / Offline Cache',
        '১. সংযোগ বিচ্ছিন্ন / অফলাইন ক্যাশ',
      ),
      dotClass: 'bg-secondary',
    },
    {
      id: 'paused',
      label: t('2. Paused / Doctor Break', '২. সাময়িক বিরতি / ডাক্তার বিরতি'),
      dotClass: 'bg-tertiary',
    },
    {
      id: 'error',
      label: t('3. Error with Retry', '৩. ত্রুটি ও রিকভারি'),
      dotClass: 'bg-error',
    },
    {
      id: 'skeleton',
      label: t('4. Loading Skeletons', '৪. লোডিং স্কেলেটন'),
      dotClass: 'bg-outline',
    },
  ];

  return (
    <RequireStaffAuth
      auth={auth}
      fromPath="/system-states"
      onNavigate={onNavigate}
    >
      <main className="w-full min-h-screen bg-surface pb-12">
        <div className="p-4 sm:p-6 lg:p-8 flex flex-col gap-6 max-w-7xl mx-auto w-full">
          {/* Top Hero / State Switcher Card */}
          <section
            aria-labelledby="system-states-heading"
            className="bg-surface-container-lowest rounded-xl p-5 sm:p-6 shadow-[0_1px_4px_rgba(13,28,46,0.06)] border border-outline-variant/20 flex flex-col gap-4"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="px-2.5 py-0.5 rounded-full bg-primary/10 text-primary text-xs font-semibold tracking-wide uppercase">
                    {t('Operational Architecture', 'সিস্টেম আর্কিটেকচার')}
                  </span>
                  <span className="text-[11px] text-on-surface-variant">
                    {t(
                      'v2.4 • Dhaka Cluster Support',
                      'ভার্সন ২.৪ • ঢাকা ক্লাস্টার সাপোর্ট',
                    )}
                  </span>
                </div>
                <h1
                  id="system-states-heading"
                  className="font-display text-2xl sm:text-[32px] sm:leading-[40px] font-semibold text-on-surface tracking-tight"
                >
                  {t(
                    'System Edge States & Fallback Behavior',
                    'সিস্টেম স্টেট ও এরর হ্যান্ডলিং',
                  )}
                </h1>
                <p className="text-sm text-on-surface-variant max-w-3xl leading-relaxed">
                  {t(
                    'Fault-tolerant operational states matrix designed for spotty mobile networks (2G/3G/4G), scheduled chamber halts (prayer breaks), local IndexedDB caching, and zero-data-loss recovery across Bangladeshi clinics.',
                    'দুর্বল মোবাইল নেটওয়ার্ক (2G/3G/4G), নির্ধারিত চেম্বার বিরতি (নামাজের বিরতি), লোকাল IndexedDB ক্যাশিং এবং শূন্য-ডেটা-ক্ষতি রিকভারির জন্য নির্মিত ফল্ট-টলারেন্ট অপারেশনাল স্টেট ম্যাট্রিক্স।',
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 bg-surface-container-low p-1.5 rounded-xl self-start lg:self-center shrink-0">
                <div className="flex items-center gap-2 px-3 py-2 bg-surface-container-lowest rounded-lg shadow-2xs">
                  <Activity
                    className="h-4 w-4 text-primary shrink-0"
                    aria-hidden="true"
                  />
                  <div className="flex flex-col">
                    <span className="text-xs font-semibold text-on-surface">
                      {t('Bandwidth Guard', 'ব্যান্ডউইথ গার্ড')}
                    </span>
                    <span className="text-[11px] text-on-surface-variant font-mono">
                      &lt; {n(15)} KB {t('Hydration', 'হাইড্রেশন')}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 px-3 py-2">
                  <ShieldCheck
                    className="h-4 w-4 text-secondary shrink-0"
                    aria-hidden="true"
                  />
                  <div className="flex flex-col">
                    <span className="text-xs font-semibold text-on-surface">
                      {t('Local Buffer', 'লোকাল বাফার')}
                    </span>
                    <span className="text-[11px] text-on-surface-variant font-mono">
                      {n(500)} Tx IndexedDB
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Interactive Quick Filter Pills */}
            <div
              role="group"
              aria-label={t(
                'Filter system edge states',
                'সিস্টেম স্টেট ফিল্টার করুন',
              )}
              className="flex flex-wrap items-center gap-2 pt-1"
            >
              {filterOptions.map((opt) => {
                const active = filter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilter(opt.id)}
                    className={`min-h-[36px] px-3.5 py-1.5 rounded-full text-xs sm:text-[13px] font-semibold whitespace-nowrap transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                      active
                        ? 'bg-primary text-on-primary shadow-xs'
                        : 'bg-surface-container hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {opt.dotClass ? (
                      <span
                        className={`inline-block w-2 h-2 rounded-full ${
                          active ? 'bg-on-primary' : opt.dotClass
                        }`}
                        aria-hidden="true"
                      />
                    ) : null}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {toast ? (
            <Toast
              variant={toast.variant}
              title={toast.title}
              description={toast.description}
              onDismiss={() => setToast(null)}
            />
          ) : null}

          {/* STATE 1: DISCONNECTED & OFFLINE RESILIENCE */}
          {showOffline ? (
            <section
              id="state-offline"
              aria-labelledby="heading-state-offline"
              className="flex flex-col gap-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-secondary/15 flex items-center justify-center text-secondary shrink-0">
                    <WifiOff className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <h2
                      id="heading-state-offline"
                      className="font-display text-lg sm:text-[20px] font-semibold text-on-surface"
                    >
                      {t(
                        'State 1: Disconnected & Offline Resilience',
                        'স্টেট ১: ইন্টারনেট বিচ্ছিন্ন ও অফলাইন সুরক্ষা',
                      )}
                    </h2>
                    <p className="text-[11px] text-on-surface-variant">
                      {t(
                        'Local memory cache backup and automatic sync recovery',
                        'ইন্টারনেট বিচ্ছিন্ন হলে লোকাল মেমোরি ক্যাশ ব্যাকআপ ও অটো-সিঙ্ক',
                      )}
                    </p>
                  </div>
                </div>
                <span className="font-mono text-xs font-semibold px-2.5 py-1 bg-surface-container text-on-surface-variant rounded">
                  SYS_OFFLINE_CACHE
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Receptionist Workspace Offline View (8 cols) */}
                <div className="lg:col-span-8 bg-surface-container-lowest rounded-xl shadow-[0_1px_4px_rgba(13,28,46,0.06)] border border-outline-variant/20 overflow-hidden flex flex-col">
                  {/* Offline Notice Strip */}
                  <div className="bg-secondary-fixed text-on-secondary-fixed px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <WifiOff
                        className="h-5 w-5 text-secondary shrink-0"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="text-[13px] font-bold">
                          {t(
                            'Offline Mode Active — Local Storage Running',
                            'অফলাইন মোড সক্রিয় — লোকাল স্টোরেজ চালু আছে',
                          )}
                        </p>
                        <p className="text-[11px] text-on-secondary-fixed">
                          {t(
                            'Tokens are queued safely in browser memory until connection returns.',
                            'ইন্টারনেট সংযোগ বিচ্ছিন্ন — লোকাল মেমোরিতে টোকেন সংরক্ষিত হচ্ছে',
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <span className="bg-secondary-container/45 text-on-secondary-fixed px-2.5 py-0.5 rounded-full font-mono text-xs font-semibold">
                        {t('3 Pending Sync', `${n(3)}টি সিঙ্ক বাকি`)}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleForceReconnect()}
                        className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                          reconnectState === 'verified'
                            ? 'bg-primary text-on-primary'
                            : 'bg-secondary text-on-secondary hover:opacity-95'
                        }`}
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${
                            reconnectState === 'reconnecting'
                              ? 'animate-spin'
                              : ''
                          }`}
                          aria-hidden="true"
                        />
                        <span>
                          {reconnectState === 'reconnecting'
                            ? t('Reconnecting...', 'পুনরায় সংযুক্ত হচ্ছে...')
                            : reconnectState === 'verified'
                              ? t('Sync Verified (3 synced)', 'সিঙ্ক সম্পন্ন (৩টি)')
                              : t('Force Reconnect', 'পুনরায় সংযুক্ত করুন')}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Operational Content */}
                  <div className="p-5 flex flex-col gap-5">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                      <div className="bg-surface-container-low p-3.5 rounded-xl flex flex-col gap-1">
                        <span className="text-[11px] text-on-surface-variant">
                          {t('Pending Unsynced', 'পেন্ডিং ট্রানজাকশন')}
                        </span>
                        <div className="flex items-baseline gap-1.5">
                          <span className="font-mono text-3xl text-secondary font-bold tabular-nums">
                            {n('03')}
                          </span>
                          <span className="text-xs text-on-surface-variant">
                            {t('Actions', 'কাজ')}
                          </span>
                        </div>
                        <p className="text-xs text-on-surface-variant">
                          {t(
                            '2 New Tokens Issued, 1 Call Advanced',
                            '২টি নতুন টোকেন ইস্যু, ১টি সিরিয়াল এগিয়েছে',
                          )}
                        </p>
                      </div>

                      <div className="bg-surface-container-low p-3.5 rounded-xl flex flex-col gap-1">
                        <span className="text-[11px] text-on-surface-variant">
                          {t('Local Printer Status', 'লোকাল প্রিন্টার স্ট্যাটাস')}
                        </span>
                        <div className="flex items-center gap-1.5 text-primary font-semibold text-sm pt-1">
                          <Printer
                            className="h-4 w-4 shrink-0"
                            aria-hidden="true"
                          />
                          <span>
                            {t('USB ESC/POS Ready', 'USB ESC/POS প্রস্তুত')}
                          </span>
                        </div>
                        <p className="text-xs text-on-surface-variant">
                          {t(
                            'Direct thermal printing uninterrupted',
                            'সরাসরি থার্মাল প্রিন্টিং অব্যাহত আছে',
                          )}
                        </p>
                      </div>

                      <div className="bg-surface-container-low p-3.5 rounded-xl flex flex-col gap-1">
                        <span className="text-[11px] text-on-surface-variant">
                          {t('Auto-Retry Timer', 'অটো-রিট্রাই টাইমার')}
                        </span>
                        <div className="flex items-center gap-1.5 font-mono text-base font-semibold text-on-surface pt-1 tabular-nums">
                          <RefreshCw
                            className="h-4 w-4 text-on-surface-variant animate-spin shrink-0"
                            aria-hidden="true"
                          />
                          <span>
                            {n(`0${offlineCountdown}`)}
                            {t('s', ' সে.')}
                          </span>
                        </div>
                        <p className="text-xs text-on-surface-variant font-mono">
                          Polling /api/health
                        </p>
                      </div>
                    </div>

                    {/* Queue Roster (Local IndexedDB Mirror) */}
                    <div className="flex flex-col gap-2">
                      <span className="text-xs text-on-surface-variant font-semibold uppercase tracking-wider">
                        {t(
                          'Queue Roster (Local IndexedDB Mirror)',
                          'কিউ তালিকা (লোকাল IndexedDB মিরর)',
                        )}
                      </span>
                      <div className="bg-surface-container-low rounded-xl overflow-x-auto border border-outline-variant/20">
                        <div className="min-w-[540px]">
                        <div className="grid grid-cols-12 gap-2 px-3.5 py-2.5 bg-surface-container-high text-on-surface-variant text-xs font-semibold">
                          <div className="col-span-2">{t('Token #', 'টোকেন #')}</div>
                          <div className="col-span-4">
                            {t('Patient Name & Phone', 'রোগীর নাম ও ফোন')}
                          </div>
                          <div className="col-span-3">{t('Status', 'অবস্থা')}</div>
                          <div className="col-span-3 text-right">
                            {t('Offline Action', 'অফলাইন কাজ')}
                          </div>
                        </div>

                        {/* Row 1 */}
                        <div className="grid grid-cols-12 gap-2 px-3.5 py-3 items-center hover:bg-surface-container/60 transition-colors">
                          <div className="col-span-2 font-mono text-base text-primary font-bold">
                            #{n(24)}
                          </div>
                          <div className="col-span-4 min-w-0">
                            <p className="text-sm font-medium text-on-surface truncate">
                              {t('Rokeya Begum (58y)', 'রোকেয়া বেগম (৫৮ব)')}
                            </p>
                            <p className="font-mono text-xs text-on-surface-variant">
                              {n('01712-••••02')}
                            </p>
                          </div>
                          <div className="col-span-3">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-secondary-fixed text-on-secondary-fixed text-xs font-medium">
                              <span
                                className="w-1.5 h-1.5 rounded-full bg-secondary"
                                aria-hidden="true"
                              />
                              {t('Queued Local', 'লোকালে সংরক্ষিত')}
                            </span>
                          </div>
                          <div className="col-span-3 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setToast({
                                  variant: 'success',
                                  title: t(
                                    'Local Thermal Slip Spool Queued (#24)',
                                    'লোকাল থার্মাল স্লিপ প্রস্তুত (#২৪)',
                                  ),
                                  description: t(
                                    'Token #24 prepared for local 58mm thermal printing.',
                                    'টোকেন #২৪ লোকাল ৫৮ মিমি থার্মাল প্রিন্টের জন্য প্রস্তুত।',
                                  ),
                                })
                              }
                              className="min-h-[36px] inline-flex items-center justify-center px-3 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-semibold hover:bg-primary-container whitespace-nowrap transition-colors cursor-pointer"
                            >
                              {t('Print Local Slip', 'লোকাল স্লিপ প্রিন্ট')}
                            </button>
                          </div>
                        </div>

                        {/* Row 2 */}
                        <div className="grid grid-cols-12 gap-2 px-3.5 py-3 items-center bg-secondary-fixed/25 border-t border-outline-variant/15">
                          <div className="col-span-2 font-mono text-base text-secondary font-bold">
                            #{n(25)}
                          </div>
                          <div className="col-span-4 min-w-0">
                            <p className="text-sm font-medium text-on-surface truncate">
                              {t('Md. Tanvir Hossain (34y)', 'মো. তানভীর হোসেন (৩৪ব)')}
                            </p>
                            <p className="font-mono text-xs text-on-surface-variant">
                              {n('01823-••••11')}
                            </p>
                          </div>
                          <div className="col-span-3">
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-secondary-fixed-dim text-on-secondary-fixed text-xs font-medium">
                              <Upload
                                className="h-3 w-3 shrink-0"
                                aria-hidden="true"
                              />
                              {t('Awaiting Sync', 'সিঙ্কের অপেক্ষায়')}
                            </span>
                          </div>
                          <div className="col-span-3 text-right">
                            <button
                              type="button"
                              disabled
                              title={t(
                                'SMS gateway unavailable offline',
                                'অফলাইনে এসএমএস গেটওয়ে অনুপলব্ধ',
                              )}
                              className="min-h-[36px] inline-flex items-center justify-center px-3 py-1.5 rounded-lg bg-surface-container-high text-on-surface-variant text-xs font-medium whitespace-nowrap cursor-not-allowed opacity-70"
                            >
                              {t('SMS Disabled', 'এসএমএস বন্ধ')}
                            </button>
                          </div>
                        </div>
                        </div>
                      </div>
                    </div>

                    {/* Offline Advisory Note */}
                    <div className="p-3 rounded-lg bg-surface-container flex items-start gap-2.5 text-on-surface-variant">
                      <Info
                        className="h-4 w-4 text-primary shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <p className="text-xs leading-relaxed">
                        <strong className="text-on-surface">
                          {t(
                            'Data Protection Guarantee:',
                            'ডেটা সুরক্ষা নিশ্চয়তা:',
                          )}
                        </strong>{' '}
                        {t(
                          'Local mutations carry monotonic idempotency keys and expected session versions. When connection is restored, QueuePulse reconciles cleanly with zero duplicate advances.',
                          'লোকাল পরিবর্তনের সাথে আইডেমপোটেন্সি কী এবং সেশন ভার্সন যুক্ত থাকে। সংযোগ ফিরে এলে কোনো ডুপ্লিকেট ছাড়াই সব তথ্য সঠিকভাবে সিঙ্ক হয়ে যায়।',
                        )}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Patient Web Tracker Offline View (4 cols) */}
                <div className="lg:col-span-4 flex flex-col gap-2">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-xs font-semibold text-on-surface-variant uppercase tracking-wider">
                      {t('Patient Web Tracker (Live View)', 'রোগীর ওয়েব ট্র্যাকার')}
                    </span>
                    <span className="text-[11px] text-on-surface-variant">
                      {t('Mobile Viewport', 'মোবাইল ভিউ')}
                    </span>
                  </div>

                  <div className="bg-surface-container-lowest rounded-2xl p-4 shadow-md border border-outline-variant/20 flex flex-col gap-3.5 flex-1 justify-between">
                    <div className="space-y-3.5">
                      <div className="flex justify-between items-center text-xs text-on-surface-variant font-mono px-1">
                        <span>{n('18:04')}</span>
                        <div className="flex items-center gap-1.5">
                          <WifiOff
                            className="h-3.5 w-3.5 text-secondary"
                            aria-hidden="true"
                          />
                          <BatteryCharging
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                        </div>
                      </div>

                      {/* Disconnected Patient Banner */}
                      <div className="bg-secondary-fixed text-on-secondary-fixed rounded-xl p-3 flex items-start gap-2 shadow-2xs">
                        <WifiOff
                          className="h-4 w-4 text-secondary shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <div className="flex flex-col flex-1">
                          <span className="text-xs font-bold">
                            {t('Connection Lost', 'সংযোগ বিচ্ছিন্ন')}
                          </span>
                          <span className="text-[11px] text-on-secondary-fixed">
                            {t(
                              'Showing last updated status from 2 mins ago (Stale)',
                              '২ মিনিট আগের সর্বশেষ আপডেট দেখানো হচ্ছে',
                            )}
                          </span>
                        </div>
                      </div>

                      {/* Patient Token Card */}
                      <div className="bg-surface-container-low rounded-xl p-4 flex flex-col items-center text-center gap-1.5">
                        <span className="text-[11px] text-on-surface-variant">
                          {t('Your Token', 'আপনার ক্রমিক নম্বর')}
                        </span>
                        <span className="font-mono text-4xl text-on-surface font-bold tracking-tight tabular-nums">
                          #{n(21)}
                        </span>
                        <span className="px-3 py-0.5 rounded-full bg-surface-container text-on-surface-variant text-xs font-semibold">
                          {t(
                            'Estimated wait: 15–22 min (Cached)',
                            'আনুমানিক অপেক্ষা: ১৫–২২ মি. (সংরক্ষিত)',
                          )}
                        </span>
                      </div>

                      {/* Now Serving Progress */}
                      <div className="flex flex-col gap-1.5 bg-surface-container-lowest rounded-xl p-3 border border-outline-variant/20">
                        <div className="flex justify-between items-center">
                          <span className="text-[11px] text-on-surface-variant">
                            {t('Now Serving', 'বর্তমান রোগী')}
                          </span>
                          <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-secondary">
                            <span
                              className="w-2 h-2 rounded-full bg-secondary"
                              aria-hidden="true"
                            />
                            #{n(19)}
                          </span>
                        </div>
                        <div className="w-full bg-surface-container-high h-1.5 rounded-full overflow-hidden">
                          <div className="bg-secondary h-full w-3/4 rounded-full" />
                        </div>
                        <span className="text-[11px] text-on-surface-variant text-center">
                          {t('2 patients ahead of you', '২ জন আগে অপেক্ষমাণ আছেন')}
                        </span>
                      </div>
                    </div>

                    {/* Patient Refresh Action */}
                    <div className="flex flex-col gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handlePatientRefresh}
                        className="w-full min-h-[44px] px-4 py-2.5 bg-primary text-on-primary rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shadow-xs hover:bg-primary-container transition-colors cursor-pointer"
                      >
                        {patientRefreshState === 'updated' ? (
                          <>
                            <CheckCircle2
                              className="h-4 w-4"
                              aria-hidden="true"
                            />
                            <span>
                              {t('Status Updated!', 'সর্বশেষ তথ্য হালনাগাদ!')}
                            </span>
                          </>
                        ) : (
                          <>
                            <RefreshCw
                              className={`h-4 w-4 ${
                                patientRefreshState === 'checking'
                                  ? 'animate-spin'
                                  : ''
                              }`}
                              aria-hidden="true"
                            />
                            <span>
                              {patientRefreshState === 'checking'
                                ? t('Checking...', 'যাচাই করা হচ্ছে...')
                                : t('Refresh Serial', 'সিরিয়াল রিফ্রেশ করুন')}
                            </span>
                          </>
                        )}
                      </button>
                      <div className="flex justify-between items-center px-1 text-[11px]">
                        <span className="text-on-surface-variant">
                          {t(
                            `Auto retry in ${patientCountdown}s...`,
                            `পুনরায় চেষ্টা ${n(patientCountdown)} সে. পর...`,
                          )}
                        </span>
                        <span className="text-primary font-semibold">
                          {t('Chamber Helpline', 'চেম্বার হেল্পলাইন')}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          ) : null}

          {/* STATE 2: PAUSED / DOCTOR BREAK */}
          {showPaused ? (
            <section
              id="state-paused"
              aria-labelledby="heading-state-paused"
              className="flex flex-col gap-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-tertiary/15 flex items-center justify-center text-tertiary shrink-0">
                    <PauseCircle className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <h2
                      id="heading-state-paused"
                      className="font-display text-lg sm:text-[20px] font-semibold text-on-surface"
                    >
                      {t(
                        'State 2: Paused / Doctor Break',
                        'স্টেট ২: সাময়িক বিরতি / ডাক্তারের বিরতি',
                      )}
                    </h2>
                    <p className="text-[11px] text-on-surface-variant">
                      {t(
                        'Temporary consultation halt, prayer break, and wait-time shift guide',
                        'পরামর্শ সাময়িক বিরতি / নামাজের বিরতি ও টাইম-শিফটিং গাইড',
                      )}
                    </p>
                  </div>
                </div>
                <span className="font-mono text-xs font-semibold px-2.5 py-1 bg-surface-container text-on-surface-variant rounded">
                  DOC_SESSION_PAUSED
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Receptionist Control Panel Paused State (8 cols) */}
                <div className="lg:col-span-8 bg-surface-container-lowest rounded-xl shadow-[0_1px_4px_rgba(13,28,46,0.06)] border border-outline-variant/20 overflow-hidden flex flex-col">
                  <div className="bg-tertiary-fixed text-on-tertiary-fixed px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <Coffee
                        className="h-5 w-5 text-tertiary shrink-0"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="text-[13px] font-bold">
                          {t(
                            'Queue Paused — Maghrib Prayer & Sanitation Break',
                            'কিউ সাময়িক বিরতি — মাগরিবের নামাজ ও বিরতি চলছে',
                          )}
                        </p>
                        <p className="text-[11px] text-on-tertiary-fixed">
                          {chamberName} •{' '}
                          {t(
                            'Wait estimate dynamically held for all tokens',
                            'সকল টোকেনের অপেক্ষার সময় সাময়িকভাবে স্থগিত রাখা হয়েছে',
                          )}
                        </p>
                      </div>
                    </div>
                    <span className="px-3 py-1 bg-surface-container-lowest text-tertiary font-mono text-xs font-semibold rounded-full shadow-2xs">
                      {t(
                        `Paused: ${pausedElapsed} mins`,
                        `বিরতি: ${n(pausedElapsed)} মি.`,
                      )}
                    </span>
                  </div>

                  <div className="p-5 flex flex-col gap-5">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                      <div className="bg-surface-container-low p-3.5 rounded-xl flex flex-col justify-between gap-1">
                        <div>
                          <span className="text-[11px] text-on-surface-variant block">
                            {t('Expected Resume Time', 'প্রত্যাশিত শুরুর সময়')}
                          </span>
                          <span className="font-mono text-2xl sm:text-3xl text-primary font-bold tabular-nums">
                            {t('06:15 PM', 'সন্ধ্যা ০৬:১৫')}
                          </span>
                        </div>
                        <span className="text-xs text-on-surface-variant">
                          {t(
                            `In approximately ${breakMinutesRemaining} minutes`,
                            `প্রায় ${n(breakMinutesRemaining)} মিনিট বাকি`,
                          )}
                        </span>
                      </div>

                      <div className="bg-surface-container-low p-3.5 rounded-xl flex flex-col justify-between gap-1">
                        <div>
                          <span className="text-[11px] text-on-surface-variant block">
                            {t(
                              'Patient Buffer Adjustment',
                              'পেশেন্ট বাফার সমন্বয়',
                            )}
                          </span>
                          <span className="font-mono text-2xl text-secondary font-bold tabular-nums">
                            +{n(bufferAdjustment)} {t('Mins', 'মি.')}
                          </span>
                        </div>
                        <span className="text-xs text-on-surface-variant">
                          {t(
                            'Applied automatically to live tracker',
                            'লাইভ ট্র্যাকারে স্বয়ংক্রিয়ভাবে যুক্ত হয়েছে',
                          )}
                        </span>
                      </div>

                      <div className="bg-surface-container-low p-3.5 rounded-xl flex flex-col justify-between gap-1">
                        <div>
                          <span className="text-[11px] text-on-surface-variant block">
                            {t('Counter Token Issue', 'কাউন্টার টোকেন ইস্যু')}
                          </span>
                          <span className="text-base text-primary font-bold">
                            {t('Active / Open', 'সক্রিয় / উন্মুক্ত')}
                          </span>
                        </div>
                        <span className="text-xs text-on-surface-variant">
                          {t(
                            'Walk-in slips can still be printed',
                            'সরাসরি আসা রোগীদের স্লিপ প্রিন্ট করা যাবে',
                          )}
                        </span>
                      </div>
                    </div>

                    {/* Quick Action Triggers */}
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          if (workspace.activeSessionId) {
                            onNavigate(`/queue/${workspace.activeSessionId}`);
                          } else {
                            setToast({
                              variant: 'success',
                              title: t(
                                'Queue Resume Ready',
                                'কিউ পুনরায় চালুর জন্য প্রস্তুত',
                              ),
                              description: t(
                                'Open Queue Control Desk to resume your live chamber shift.',
                                'লাইভ চেম্বার শিফট চালু করতে কিউ কন্ট্রোল ডেস্কে যান।',
                              ),
                            });
                          }
                        }}
                        className="min-h-[44px] px-4 py-2.5 bg-primary text-on-primary rounded-xl text-[13px] font-semibold hover:bg-primary-container transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shadow-xs cursor-pointer"
                      >
                        <Play className="h-4 w-4" aria-hidden="true" />
                        <span>
                          {t('Resume Queue Now', 'কিউ পুনরায় চালু করুন')}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={handleExtendBreak}
                        className="min-h-[44px] px-4 py-2.5 bg-surface-container-high text-on-surface rounded-xl text-[13px] font-semibold hover:bg-surface-container transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                      >
                        <Clock className="h-4 w-4" aria-hidden="true" />
                        <span>
                          {t('Extend Break (+5 min)', 'বিরতি বাড়ান (+৫ মি.)')}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={handleAudioAnnouncement}
                        className="min-h-[44px] px-4 py-2.5 bg-surface-container-high text-on-surface rounded-xl text-[13px] font-semibold hover:bg-surface-container transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                      >
                        <Radio className="h-4 w-4" aria-hidden="true" />
                        <span>
                          {t(
                            'Chamber Audio Announcement',
                            'চেম্বার অডিও ঘোষণা',
                          )}
                        </span>
                      </button>
                    </div>

                    {/* Contextual Operational Policy */}
                    <div className="p-4 rounded-xl bg-surface-container-low flex items-start gap-3">
                      <Info
                        className="h-4 w-4 text-secondary shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <div className="flex flex-col gap-0.5">
                        <span className="text-sm font-semibold text-on-surface">
                          {t(
                            'Reception Operational Rule #4',
                            'রিসেপশন পরিচালনা নিয়ম #৪',
                          )}
                        </span>
                        <p className="text-xs text-on-surface-variant leading-relaxed">
                          {t(
                            "While queue is paused, DO NOT advance serials or mark patients as 'Skipped'. Counter attendants can continue issuing walk-in tokens. The system recalculates wait ranges without displacing already queued serials.",
                            'বিরতি চলাকালে সিরিয়াল সামনে এগোবেন না বা কাউকে স্কিপ করবেন না। কাউন্টার অপারেটর নতুন টোকেন ইস্যু চালিয়ে যেতে পারবেন এবং বিদ্যমান সিরিয়াল অপরিবর্তিত রেখেই অপেক্ষার সময় সমন্বয় হবে।',
                          )}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Patient Web Tracker Break State (4 cols) */}
                <div className="lg:col-span-4 flex flex-col gap-2">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-xs font-semibold text-on-surface-variant uppercase tracking-wider">
                      {t(
                        'Patient Web Tracker (Break Mode)',
                        'রোগীর ওয়েব ট্র্যাকার (বিরতি মোড)',
                      )}
                    </span>
                    <span className="text-[11px] text-on-surface-variant">
                      {t('Dr. Break View', 'ডাক্তার বিরতি ভিউ')}
                    </span>
                  </div>

                  <div className="bg-surface-container-lowest rounded-2xl p-4 shadow-md border border-outline-variant/20 flex flex-col gap-3.5 flex-1 justify-between">
                    <div className="space-y-3.5">
                      <div className="flex justify-between items-center text-xs text-on-surface-variant font-mono px-1">
                        <span>{n('18:09')}</span>
                        <div className="flex items-center gap-1.5">
                          <Wifi
                            className="h-3.5 w-3.5 text-primary"
                            aria-hidden="true"
                          />
                          <BatteryCharging
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                        </div>
                      </div>

                      {/* Doctor Break Announcement Card */}
                      <div className="bg-tertiary-fixed text-on-tertiary-fixed rounded-xl p-4 flex flex-col gap-1.5 text-center shadow-2xs">
                        <div className="w-10 h-10 rounded-full bg-surface-container-lowest text-tertiary flex items-center justify-center mx-auto shadow-2xs">
                          <Coffee className="h-5 w-5" aria-hidden="true" />
                        </div>
                        <h3 className="text-sm font-bold text-on-tertiary-fixed">
                          {t(
                            'Doctor is on a short break',
                            'ডাক্তার সাহেব সাময়িক বিরতিতে আছেন',
                          )}
                        </h3>
                        <p className="text-xs text-on-tertiary-fixed">
                          {t(
                            'Doctor is on a short scheduled prayer & sanitization break.',
                            'নামাজ ও চেম্বার স্যানিটাইজেশনের জন্য সাময়িক বিরতি চলছে।',
                          )}
                        </p>
                        <div className="mt-1 px-3 py-1 bg-surface-container-lowest rounded-lg text-tertiary font-mono text-xs font-bold">
                          {t(
                            `Est. Resume: 06:15 PM (${breakMinutesRemaining} mins left)`,
                            `আনুমানিক ফেরা: সন্ধ্যা ০৬:১৫ (${n(breakMinutesRemaining)} মিনিট বাকি)`,
                          )}
                        </div>
                      </div>

                      {/* Preserved Patient Token Details */}
                      <div className="bg-surface-container-low rounded-xl p-3.5 flex flex-col gap-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="text-[11px] text-on-surface-variant block">
                              {t('Serial Number', 'সিরিয়াল নম্বর')}
                            </span>
                            <div className="font-mono text-3xl font-bold text-primary tabular-nums">
                              #{n(18)}
                            </div>
                          </div>
                          <div className="text-right">
                            <span className="text-[11px] text-on-surface-variant block mb-1">
                              {t('Status', 'অবস্থা')}
                            </span>
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary/10 text-primary text-xs font-semibold">
                              <span
                                className="w-1.5 h-1.5 rounded-full bg-primary"
                                aria-hidden="true"
                              />
                              {t('Confirmed', 'নিরাপদ')}
                            </span>
                          </div>
                        </div>

                        <p className="text-xs text-on-surface-variant bg-surface-container-lowest p-2.5 rounded-lg leading-relaxed">
                          <strong className="text-on-surface">
                            {t(
                              'Your serial remains preserved:',
                              'সিরিয়াল অপরিবর্তিত থাকবে:',
                            )}
                          </strong>{' '}
                          {t(
                            'Please remain in the chamber waiting area. Queue calls will resume right after the break.',
                            'অনুগ্রহ করে চেম্বার ওয়েটিং রুমেই অপেক্ষা করুন। বিরতি শেষে কিউ স্বাভাবিকভাবে চালু হবে।',
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs text-on-surface-variant px-1">
                      <span>
                        {t('Return to waiting room: 18:15', 'ওয়েটিং রুমে আসুন: ১৮:১৫')}
                      </span>
                      <span className="font-mono font-semibold text-on-surface">
                        {t('Counter 1', 'কাউন্টার ১')}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          ) : null}

          {/* STATE 3: ERROR WITH RETRY & GRACEFUL DEGRADATION */}
          {showError ? (
            <section
              id="state-error"
              aria-labelledby="heading-state-error"
              className="flex flex-col gap-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-error-container flex items-center justify-center text-on-error-container shrink-0">
                    <AlertOctagon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <h2
                      id="heading-state-error"
                      className="font-display text-lg sm:text-[20px] font-semibold text-on-surface"
                    >
                      {t(
                        'State 3: Error with Retry & Graceful Degradation',
                        'স্টেট ৩: ত্রুটি, পুনরায় চেষ্টা ও ফলব্যাক সুরক্ষা',
                      )}
                    </h2>
                    <p className="text-[11px] text-on-surface-variant">
                      {t(
                        'Hardware issue, SMS congestion, and server error recovery matrix',
                        'হার্ডওয়্যার সমস্যা, এসএমএস ড্রপ ও সার্ভার এরর রিকভারি ম্যাট্রিক্স',
                      )}
                    </p>
                  </div>
                </div>
                <span className="font-mono text-xs font-semibold px-2.5 py-1 bg-surface-container text-on-surface-variant rounded">
                  HARDWARE_&amp;_NET_ERRORS
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {/* Error Card 1: Thermal Printer Paper Exhausted */}
                <div className="bg-surface-container-lowest rounded-xl shadow-[0_1px_4px_rgba(13,28,46,0.06)] border border-outline-variant/20 overflow-hidden flex flex-col justify-between">
                  <div className="p-5 flex flex-col gap-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="w-10 h-10 rounded-xl bg-error-container text-on-error-container flex items-center justify-center shrink-0">
                        <Printer className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <span className="font-mono text-xs px-2 py-0.5 rounded bg-error-container text-on-error-container font-semibold">
                        ERR_PAPER_EMPTY
                      </span>
                    </div>
                    <div>
                      <h3 className="font-display text-base font-semibold text-on-surface">
                        {t(
                          'Thermal Printer Paper Exhausted',
                          'থার্মাল প্রিন্টারে কাগজ শেষ',
                        )}
                      </h3>
                      <p className="text-[11px] text-on-surface-variant">
                        {t(
                          'Counter printer roll empty or paper jammed',
                          'কাউন্টার প্রিন্টারে কাগজ শেষ বা জ্যাম হয়েছে',
                        )}
                      </p>
                    </div>
                    <p className="text-sm text-on-surface-variant leading-relaxed">
                      {t(
                        '58mm thermal roll exhausted while printing Token #22. Token is safely committed in the session register and ready to reprint.',
                        'টোকেন #২২ প্রিন্ট করার সময় ৫৮ মিমি থার্মাল রোল শেষ হয়েছে। টোকেনটি সেশন রেজিস্টারে নিরাপদে সংরক্ষিত আছে এবং পুনরায় প্রিন্টের জন্য প্রস্তুত।',
                      )}
                    </p>
                    <div className="bg-surface-container-low p-3 rounded-lg flex flex-col gap-1 text-xs text-on-surface-variant">
                      <div className="flex justify-between gap-2">
                        <span>{t('Unprinted Token:', 'অপ্রিন্টেড টোকেন:')}</span>
                        <span className="font-mono font-bold text-on-surface">
                          {t('#22 (Walk-in)', '#২২ (সরাসরি রোগী)')}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span>{t('Device:', 'ডিভাইস:')}</span>
                        <span className="font-mono">
                          ESC/POS Thermal (USB)
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="p-5 pt-0 flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setReprintDone(true);
                        setToast({
                          variant: 'success',
                          title: t(
                            'Reprint Triggered for Token #22',
                            'টোকেন #২২ পুনরায় প্রিন্টের জন্য পাঠানো হয়েছে',
                          ),
                          description: t(
                            'Thermal slip job re-sent cleanly without issuing a duplicate token.',
                            'নতুন টোকেন তৈরি না করেই থার্মাল স্লিপ প্রিন্ট পাঠানো হয়েছে।',
                          ),
                        });
                        window.setTimeout(() => setReprintDone(false), 2500);
                      }}
                      className="w-full min-h-[44px] px-4 py-2.5 bg-primary text-on-primary rounded-xl text-[13px] font-semibold hover:bg-primary-container transition-colors flex items-center justify-center gap-1.5 text-center leading-snug cursor-pointer"
                    >
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {reprintDone
                          ? t(
                              'Slip Sent to Printer (#22)',
                              'প্রিন্টারে স্লিপ পাঠানো হয়েছে (#২২)',
                            )
                          : t(
                              'Reprint Last Serial (#22)',
                              'শেষ সিরিয়াল পুনরায় প্রিন্ট করুন (#২২)',
                            )}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setToast({
                          variant: 'info',
                          title: t(
                            'SMS Fallback Ready',
                            'এসএমএস বিকল্প প্রস্তুত',
                          ),
                          description: t(
                            'Use WhatsApp or SMS share from the Token Slip modal when printer paper is out.',
                            'প্রিন্টারে কাগজ না থাকলে টোকেন স্লিপ মডাল থেকে হোয়াটসঅ্যাপ বা এসএমএস শেয়ার ব্যবহার করুন।',
                          ),
                        })
                      }
                      className="w-full min-h-[40px] px-4 py-2 bg-surface-container-high text-on-surface rounded-xl text-xs font-semibold hover:bg-surface-container transition-colors flex items-center justify-center gap-1.5 text-center leading-snug cursor-pointer"
                    >
                      <MessageSquare className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {t(
                          'Send Token via SMS Instead',
                          'এসএমএসের মাধ্যমে টোকেন পাঠান',
                        )}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Error Card 2: SMS Gateway Congestion */}
                <div className="bg-surface-container-lowest rounded-xl shadow-[0_1px_4px_rgba(13,28,46,0.06)] border border-outline-variant/20 overflow-hidden flex flex-col justify-between">
                  <div className="p-5 flex flex-col gap-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="w-10 h-10 rounded-xl bg-secondary-fixed text-on-secondary-fixed flex items-center justify-center shrink-0">
                        <MessageSquareWarning
                          className="h-5 w-5"
                          aria-hidden="true"
                        />
                      </div>
                      <span className="font-mono text-xs px-2 py-0.5 rounded bg-secondary-fixed text-on-secondary-fixed font-semibold">
                        BTRC_SMS_TIMEOUT
                      </span>
                    </div>
                    <div>
                      <h3 className="font-display text-base font-semibold text-on-surface">
                        {t('SMS Gateway Congestion', 'এসএমএস গেটওয়ে জটিলতা')}
                      </h3>
                      <p className="text-[11px] text-on-surface-variant">
                        {t(
                          'Carrier SMS gateway delayed response',
                          'টেলিটক/গ্রামীণফোন গেটওয়ে রেসপন্স করছে না',
                        )}
                      </p>
                    </div>
                    <p className="text-sm text-on-surface-variant leading-relaxed">
                      {t('Confirmation SMS to', 'নিশ্চিতকরণ এসএমএস (')}{' '}
                      <span className="font-mono font-semibold text-on-surface">
                        {n('+880 1712-•••410')}
                      </span>{' '}
                      {t(
                        'timed out after 15s. Automatic backoff retry 2 of 3 running.',
                        ') ১৫ সেকেন্ড পর টাইমআউট হয়েছে। স্বয়ংক্রিয় রিট্রাই ২/৩ চলছে।',
                      )}
                    </p>
                    <div className="bg-surface-container-low p-3 rounded-lg flex flex-col gap-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-on-surface-variant">
                          {t('Retry backoff timer:', 'রিট্রাই টাইমার:')}
                        </span>
                        <span className="font-mono font-semibold text-secondary tabular-nums">
                          {n(`00:${String(smsBackoff).padStart(2, '0')}`)}
                          {t('s', ' সে.')}
                        </span>
                      </div>
                      <div className="w-full bg-surface-container-high h-1.5 rounded-full overflow-hidden">
                        <div className="bg-secondary h-full w-2/3 rounded-full" />
                      </div>
                    </div>
                  </div>

                  <div className="p-5 pt-0 flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setToast({
                          variant: 'info',
                          title: t(
                            'WhatsApp Web Fallback',
                            'হোয়াটসঅ্যাপ ওয়েব বিকল্প',
                          ),
                          description: t(
                            'Patients receive their live /q/[code] tracking link directly via WhatsApp.',
                            'রোগীরা সরাসরি হোয়াটসঅ্যাপে তাদের লাইভ ট্র্যাকিং লিংক পাবেন।',
                          ),
                        })
                      }
                      className="w-full min-h-[44px] px-4 py-2.5 bg-secondary text-on-secondary rounded-xl text-[13px] font-semibold hover:opacity-95 transition-opacity flex items-center justify-center gap-1.5 text-center leading-snug cursor-pointer"
                    >
                      <Smartphone className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {t('Send via WhatsApp Web', 'হোয়াটসঅ্যাপে পাঠান')}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSmsBackoff(20);
                        setToast({
                          variant: 'info',
                          title: t(
                            'SMS Retry Triggered',
                            'এসএমএস পুনরায় পাঠানো হয়েছে',
                          ),
                          description: t(
                            'Immediate retry dispatched to fallback SMS gateway.',
                            'বিকল্প এসএমএস গেটওয়েতে তাৎক্ষণিক রিট্রাই পাঠানো হয়েছে।',
                          ),
                        });
                      }}
                      className="w-full min-h-[40px] px-4 py-2 bg-surface-container-high text-on-surface rounded-xl text-xs font-semibold hover:bg-surface-container transition-colors flex items-center justify-center gap-1.5 text-center leading-snug cursor-pointer"
                    >
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {t(
                          'Force Immediate SMS Retry',
                          'তাৎক্ষণিক এসএমএস রিট্রাই করুন',
                        )}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Error Card 3: WebSocket Sync Loss */}
                <div className="bg-surface-container-lowest rounded-xl shadow-[0_1px_4px_rgba(13,28,46,0.06)] border border-outline-variant/20 overflow-hidden flex flex-col justify-between">
                  <div className="p-5 flex flex-col gap-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="w-10 h-10 rounded-xl bg-error-container text-on-error-container flex items-center justify-center shrink-0">
                        <RefreshCw className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <span className="font-mono text-xs px-2 py-0.5 rounded bg-error text-on-error font-semibold">
                        WS_HANDSHAKE_LOST
                      </span>
                    </div>
                    <div>
                      <h3 className="font-display text-base font-semibold text-on-surface">
                        {t(
                          'Queue Synchronization Dropped',
                          'কিউ সিঙ্ক সংযোগ বিচ্ছিন্ন',
                        )}
                      </h3>
                      <p className="text-[11px] text-on-surface-variant">
                        {t(
                          'Temporary central sync connection drop',
                          'সেন্ট্রাল সার্ভার সিঙ্ক সংযোগে সাময়িক ত্রুটি',
                        )}
                      </p>
                    </div>
                    <p className="text-sm text-on-surface-variant leading-relaxed">
                      {t(
                        'Realtime channel paused heartbeat. Automatic 15s polling fallback activates immediately so patient phones and TV boards stay current.',
                        'রিয়েলটাইম চ্যানেলের হার্টবিট সাময়িক থেমেছে। রোগীদের ফোন ও টিভি বোর্ড আপডেট রাখতে স্বয়ংক্রিয় ১৫ সেকেন্ডের পোলিং চালু হয়েছে।',
                      )}
                    </p>
                    <div className="bg-surface-container-low p-3 rounded-lg flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 text-on-surface-variant">
                        <Headphones
                          className="h-4 w-4 text-error shrink-0"
                          aria-hidden="true"
                        />
                        <span>{t('Dhaka NOC Support', 'ঢাকা সাপোর্ট ডেস্ক')}</span>
                      </div>
                      <span className="font-mono font-bold text-primary">
                        {n(chamberHotline)}
                      </span>
                    </div>
                  </div>

                  <div className="p-5 pt-0 flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => void handleBoardSync()}
                      className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl text-[13px] font-semibold transition-colors flex items-center justify-center gap-1.5 text-center leading-snug cursor-pointer ${
                        boardSyncState === 'online'
                          ? 'bg-tertiary text-on-tertiary'
                          : 'bg-primary text-on-primary hover:bg-primary-container'
                      }`}
                    >
                      <RefreshCw
                        className={`h-4 w-4 ${
                          boardSyncState === 'syncing' ? 'animate-spin' : ''
                        }`}
                        aria-hidden="true"
                      />
                      <span>
                        {boardSyncState === 'syncing'
                          ? t('Re-authenticating...', 'পুনরায় যাচাই হচ্ছে...')
                          : boardSyncState === 'online'
                            ? t(
                                'TV Board Online (Dhaka Cluster)',
                                'টিভি বোর্ড অনলাইন (ঢাকা ক্লাস্টার)',
                              )
                            : t(
                                'Re-authenticate & Sync Board',
                                'বোর্ড পুনরায় সংযুক্ত ও সিঙ্ক করুন',
                              )}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setToast({
                          variant: 'info',
                          title: t(
                            'Standalone Polling Active',
                            'স্ট্যান্ডঅ্যালোন পোলিং সক্রিয়',
                          ),
                          description: t(
                            'Waiting room TV display switched to 15-second HTTP polling mode.',
                            'ওয়েটিং রুমের টিভি ডিসপ্লে ১৫ সেকেন্ডের HTTP পোলিং মোডে চালু হয়েছে।',
                          ),
                        })
                      }
                      className="w-full min-h-[40px] px-4 py-2 bg-surface-container-high text-on-surface rounded-xl text-xs font-semibold hover:bg-surface-container transition-colors flex items-center justify-center gap-1.5 text-center leading-snug cursor-pointer"
                    >
                      <Monitor className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {t(
                          'Switch TV to Manual Standalone',
                          'টিভিকে ম্যানুয়াল মোডে নিন',
                        )}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            </section>
          ) : null}

          {/* STATE 4: LOADING SKELETONS & LOW-BANDWIDTH SHIMMER */}
          {showSkeleton ? (
            <section
              id="state-skeleton"
              aria-labelledby="heading-state-skeleton"
              className="flex flex-col gap-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center text-primary shrink-0">
                    <Hourglass className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <h2
                      id="heading-state-skeleton"
                      className="font-display text-lg sm:text-[20px] font-semibold text-on-surface"
                    >
                      {t(
                        'State 4: Loading Skeletons & Low-Bandwidth Shimmer',
                        'স্টেট ৪: লোডিং স্কেলেটন ও লো-ব্যান্ডউইথ শিমার',
                      )}
                    </h2>
                    <p className="text-[11px] text-on-surface-variant">
                      {t(
                        'Data loading state with zero layout shift (CLS < 0.05) on 2G/3G networks',
                        'ডাটা লোডিং অবস্থা • 2G/3G নেটওয়ার্কের জন্য জিরো লেআউট শিফট (CLS < 0.05)',
                      )}
                    </p>
                  </div>
                </div>
                <span className="font-mono text-xs font-semibold px-2.5 py-1 bg-surface-container text-on-surface-variant rounded">
                  ZERO_CLS_SKELETONS
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Receptionist Roster Skeleton (8 cols) */}
                <div
                  aria-hidden="true"
                  className="lg:col-span-8 bg-surface-container-lowest rounded-xl p-5 shadow-[0_1px_4px_rgba(13,28,46,0.06)] border border-outline-variant/20 flex flex-col gap-4"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="h-6 w-36 bg-surface-container-high rounded animate-pulse" />
                      <div className="h-5 w-20 bg-surface-container rounded-full animate-pulse" />
                    </div>
                    <div className="h-9 w-28 bg-surface-container-high rounded-lg animate-pulse" />
                  </div>

                  {/* Now Serving Card Skeleton */}
                  <div className="p-5 bg-surface-container-low rounded-xl flex flex-col md:flex-row items-center justify-between gap-4 animate-pulse">
                    <div className="flex items-center gap-4 w-full md:w-auto">
                      <div className="w-16 h-16 bg-surface-container-high rounded-xl shrink-0" />
                      <div className="flex flex-col gap-2 flex-1">
                        <div className="h-3.5 w-28 bg-surface-container-high rounded" />
                        <div className="h-6 w-48 max-w-full bg-surface-container-high rounded" />
                        <div className="h-3.5 w-32 bg-surface-container rounded" />
                      </div>
                    </div>
                    <div className="flex gap-2.5 w-full md:w-auto">
                      <div className="h-11 w-28 bg-surface-container-high rounded-xl" />
                      <div className="h-11 w-24 bg-surface-container rounded-xl" />
                    </div>
                  </div>

                  {/* Table Rows Skeleton */}
                  <div className="flex flex-col gap-2">
                    <div className="grid grid-cols-12 gap-2 p-2.5 bg-surface-container-low rounded-lg">
                      <div className="col-span-2 h-3.5 bg-surface-container rounded" />
                      <div className="col-span-4 h-3.5 bg-surface-container rounded" />
                      <div className="col-span-3 h-3.5 bg-surface-container rounded" />
                      <div className="col-span-3 h-3.5 bg-surface-container rounded" />
                    </div>

                    {[36, 44, 32].map((w, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-12 gap-2 px-2.5 py-2 items-center animate-pulse"
                      >
                        <div className="col-span-2 h-7 w-12 bg-surface-container-high rounded" />
                        <div className="col-span-4 flex flex-col gap-1.5">
                          <div
                            className="h-3.5 bg-surface-container-high rounded"
                            style={{ width: `${w * 3}px`, maxWidth: '100%' }}
                          />
                          <div className="h-2.5 w-24 bg-surface-container rounded" />
                        </div>
                        <div className="col-span-3 h-6 w-20 bg-surface-container-high rounded-full" />
                        <div className="col-span-3 flex justify-end gap-1.5">
                          <div className="h-7 w-14 bg-surface-container-high rounded" />
                          <div className="h-7 w-14 bg-surface-container rounded" />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Patient Tracker Shimmer Skeleton (4 cols) */}
                <div className="lg:col-span-4 flex flex-col gap-2">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-xs font-semibold text-on-surface-variant uppercase tracking-wider">
                      {t('Patient Tracker Shimmer', 'রোগীর ট্র্যাকার শিমার')}
                    </span>
                    <span className="text-[11px] text-on-surface-variant">
                      {t('Hydrating <300ms', 'লোড হচ্ছে <৩০০ মি.সে.')}
                    </span>
                  </div>

                  <div
                    aria-hidden="true"
                    className="bg-surface-container-lowest rounded-2xl p-4 shadow-md border border-outline-variant/20 flex flex-col gap-3.5 animate-pulse flex-1 justify-between"
                  >
                    <div className="flex justify-between items-center px-1">
                      <div className="h-3 w-10 bg-surface-container rounded" />
                      <div className="h-3 w-12 bg-surface-container rounded" />
                    </div>

                    <div className="flex items-center gap-2.5 p-2.5 bg-surface-container-low rounded-xl">
                      <div className="w-10 h-10 rounded-full bg-surface-container-high shrink-0" />
                      <div className="flex flex-col gap-1.5 flex-1">
                        <div className="h-3.5 w-32 bg-surface-container-high rounded" />
                        <div className="h-2.5 w-24 bg-surface-container rounded" />
                      </div>
                    </div>

                    <div className="p-5 bg-surface-container-low rounded-2xl flex flex-col items-center gap-2.5">
                      <div className="h-3.5 w-28 bg-surface-container rounded" />
                      <div className="h-14 w-28 bg-surface-container-high rounded-xl" />
                      <div className="h-5 w-36 bg-surface-container-high rounded-full" />
                    </div>

                    <div className="flex flex-col gap-2 p-3 bg-surface-container-low rounded-xl">
                      <div className="flex justify-between">
                        <div className="h-3 w-20 bg-surface-container rounded" />
                        <div className="h-3 w-12 bg-surface-container-high rounded" />
                      </div>
                      <div className="h-2 w-full bg-surface-container-high rounded-full" />
                    </div>

                    <div className="h-11 w-full bg-surface-container-high rounded-xl" />
                  </div>
                </div>
              </div>
            </section>
          ) : null}

          {/* Operational Protocol & State Codes Footer */}
          <section
            aria-labelledby="heading-protocol-specs"
            className="bg-surface-container-lowest rounded-xl p-5 sm:p-6 shadow-[0_1px_4px_rgba(13,28,46,0.06)] border border-outline-variant/20 flex flex-col gap-4"
          >
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
              <div>
                <h2
                  id="heading-protocol-specs"
                  className="font-display text-base font-semibold text-on-surface"
                >
                  {t(
                    'QueuePulse Operational Protocol & State Codes',
                    'কিউপালস অপারেশনাল প্রোটোকল ও স্টেট কোড',
                  )}
                </h2>
                <p className="text-[11px] text-on-surface-variant">
                  {t(
                    'Clinic staff and engineering fallback response specification',
                    'ক্লিনিক কর্মী ও টেকনিক্যাল রেফারেন্স গাইড • ফলব্যাক রেসপন্স স্পেসিফিকেশন',
                  )}
                </p>
              </div>
              <div className="inline-flex items-center gap-2">
                <span
                  className="inline-flex w-2.5 h-2.5 rounded-full bg-primary"
                  aria-hidden="true"
                />
                <span className="font-mono text-xs font-bold text-primary">
                  {t(
                    'SLA 99.98% Local Resilience',
                    'SLA ৯৯.৯৮% লোকাল রিসিলিয়েন্স',
                  )}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="bg-surface-container-low p-4 rounded-xl flex flex-col gap-1.5">
                <div className="font-mono text-xs font-bold text-secondary">
                  OFFLINE_CACHE_LOCAL
                </div>
                <p className="text-xs text-on-surface-variant leading-relaxed">
                  {t(
                    'Triggered when live heartbeat drops. Preserves last-known queue snapshot with clear Stale indicator and automatic 15s reconnection polling.',
                    'লাইভ হার্টবিট বিচ্ছিন্ন হলে সক্রিয় হয়। সর্বশেষ কিউ স্ন্যাপশট সংরক্ষণ করে এবং প্রতি ১৫ সেকেন্ডে স্বয়ংক্রিয়ভাবে পুনরায় সংযোগের চেষ্টা করে।',
                  )}
                </p>
              </div>

              <div className="bg-surface-container-low p-4 rounded-xl flex flex-col gap-1.5">
                <div className="font-mono text-xs font-bold text-tertiary">
                  DOC_SESSION_PAUSED
                </div>
                <p className="text-xs text-on-surface-variant leading-relaxed">
                  {t(
                    'Broadcasted via Supabase Realtime to patient trackers. Holds wait estimates and suppresses enter-chamber prompts without altering FIFO serials.',
                    'রিয়েলটাইমের মাধ্যমে রোগীদের ট্র্যাকারে পাঠানো হয়। সিরিয়াল অপরিবর্তিত রেখে অপেক্ষার সময় স্থগিত রাখে এবং কক্ষে প্রবেশের নোটিশ বন্ধ রাখে।',
                  )}
                </p>
              </div>

              <div className="bg-surface-container-low p-4 rounded-xl flex flex-col gap-1.5">
                <div className="font-mono text-xs font-bold text-on-error-container">
                  PRINTER_ESC_TIMEOUT
                </div>
                <p className="text-xs text-on-surface-variant leading-relaxed">
                  {t(
                    'Fallback to WhatsApp Web or SMS tracking link dispatch if thermal printer paper runs out or USB print spooler pauses.',
                    'থার্মাল প্রিন্টারের কাগজ শেষ হলে বা স্পুলার আটকে গেলে হোয়াটসঅ্যাপ ওয়েব অথবা এসএমএসের মাধ্যমে ট্র্যাকিং লিংক পাঠায়।',
                  )}
                </p>
              </div>

              <div className="bg-surface-container-low p-4 rounded-xl flex flex-col gap-1.5">
                <div className="font-mono text-xs font-bold text-primary">
                  SYNC_PENDING_ACK
                </div>
                <p className="text-xs text-on-surface-variant leading-relaxed">
                  {t(
                    'Optimistic locking with idempotency keys and monotonic session version checks against PostgreSQL prevents duplicate queue advances on network restore.',
                    'আইডেমপোটেন্সি কী এবং সেশন ভার্সন যাচাইয়ের মাধ্যমে নেটওয়ার্ক ফিরে আসার পর ডুপ্লিকেট সিরিয়াল কল প্রতিরোধ করে।',
                  )}
                </p>
              </div>
            </div>
          </section>
        </div>
      </main>
    </RequireStaffAuth>
  );
}
