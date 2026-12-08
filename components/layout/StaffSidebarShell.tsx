import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  ReceiptText,
  Settings,
  Shield,
  Stethoscope,
  Ticket,
  X,
} from 'lucide-react';
import type { StaffAuthState } from '../../features/auth/useStaffAuth';
import { useLanguage } from '../../features/i18n/LanguageContext';
import { loadStaffWorkspace } from '../../features/staff/workspaceStorage';
import { LanguageSwitcher } from './LanguageSwitcher';
import { QueuePulseLogo } from './QueuePulseLogo';

export interface StaffSidebarShellProps {
  currentPath: string;
  auth: StaffAuthState;
  onNavigate: (path: string) => void;
  children: React.ReactNode;
}

interface SidebarNavItem {
  id: string;
  label: string;
  topLabel: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
  match: (pathname: string) => boolean;
}

/**
 * QueuePulse Staff Workspace Shell (256px left sidebar + h-16 translucent top bar)
 * aligned with S5 Receptionist Dashboard & S10 Settings layout.
 */
export function StaffSidebarShell({
  currentPath,
  auth,
  onNavigate,
  children,
}: StaffSidebarShellProps) {
  const { t } = useLanguage();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const workspace = auth.user
    ? loadStaffWorkspace(auth.user.id)
    : { org: null, activeSessionId: null };
  const chamberName =
    workspace.org?.name ?? t('QueuePulse Chamber', 'কিউপালস চেম্বার');
  const chamberLocation =
    workspace.org?.location ??
    t('Chamber Reception • Dhaka', 'চেম্বার রিসেপশন • ঢাকা');
  const activeQueuePath = workspace.activeSessionId
    ? `/queue/${workspace.activeSessionId}`
    : '/dashboard';

  useEffect(() => {
    setMobileOpen(false);
  }, [currentPath]);

  const navItems: SidebarNavItem[] = [
    {
      id: 'dashboard',
      label: t('Reception Desk', 'রিসেপশন ডেস্ক'),
      topLabel: t('Reception Dashboard', 'রিসেপশন ড্যাশবোর্ড'),
      path: '/dashboard',
      icon: LayoutDashboard,
      match: (p) => p === '/dashboard',
    },
    {
      id: 'queue',
      label: t('Queue Control', 'কিউ কন্ট্রোল'),
      topLabel: t('Queue Control Panel', 'কিউ কন্ট্রোল প্যানেল'),
      path: activeQueuePath,
      icon: Ticket,
      match: (p) => p.startsWith('/queue/'),
    },
    {
      id: 'slip',
      label: t('Token Slip', 'টোকেন স্লিপ'),
      topLabel: t('Token Issue / Slip', 'টোকেন ইস্যু / স্লিপ'),
      path: '/q',
      icon: ReceiptText,
      match: (p) => p === '/q' || p.startsWith('/q/'),
    },
    {
      id: 'settings',
      label: t('Settings', 'সেটিংস'),
      topLabel: t('Business Settings', 'চেম্বার সেটিংস'),
      path: '/settings',
      icon: Settings,
      match: (p) => p === '/settings',
    },
  ];

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await auth.signOut();
      onNavigate('/sign-in');
    } finally {
      setSigningOut(false);
    }
  };

  const operatorDisplay = auth.user?.email
    ? auth.user.email.split('@')[0]
    : t('Staff Operator', 'স্টাফ অপারেটর');

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-surface-container-low text-on-surface py-4">
      <div className="space-y-6">
        <div className="px-5 flex items-center justify-between gap-2">
          <a
            href="/dashboard"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/dashboard');
            }}
            className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-xl"
          >
            <QueuePulseLogo
              subtitle={t('Clinic Management', 'ক্লিনিক ম্যানেজমেন্ট')}
            />
          </a>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label={t('Close navigation menu', 'নেভিগেশন মেনু বন্ধ করুন')}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-on-surface-variant hover:bg-surface-container lg:hidden cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <nav
          aria-label={t('Staff sidebar navigation', 'স্টাফ সাইডবার নেভিগেশন')}
          className="flex flex-col gap-1 px-3"
        >
          {navItems.map((item) => {
            const active = item.match(currentPath);
            const Icon = item.icon;
            return (
              <a
                key={item.id}
                href={item.path}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(item.path);
                }}
                className={`group flex min-h-[44px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-primary text-on-primary font-semibold shadow-xs'
                    : 'font-medium text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
                }`}
              >
                <Icon
                  className={`h-5 w-5 shrink-0 ${
                    active ? 'text-on-primary' : 'text-primary'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </a>
            );
          })}
        </nav>
      </div>

      {/* Bottom Chamber / Attending Doctor Card + Sign Out */}
      <div className="px-3 space-y-2.5">
        <div className="p-3.5 bg-surface-container rounded-xl flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-container-lowest text-primary shadow-xs">
            <Stethoscope className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-on-surface truncate">
              {chamberName}
            </p>
            <p className="text-[11px] text-on-surface-variant truncate">
              {workspace.org?.specialty
                ? workspace.org.specialty
                : auth.user?.email ?? 'MBBS, Chamber Desk'}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={signingOut}
          onClick={() => void handleSignOut()}
          className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl border border-outline-variant/35 bg-surface-container-lowest px-4 text-xs font-semibold text-on-surface-variant hover:bg-error-container/40 hover:text-error whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50"
        >
          <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {signingOut
              ? t('Signing Out...', 'লগআউট হচ্ছে...')
              : t('Sign Out', 'লগআউট')}
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-surface text-on-surface flex">
      {/* Desktop Fixed Sidebar (256px) */}
      <aside className="hidden lg:block lg:fixed lg:inset-y-0 lg:left-0 lg:w-64 shadow-[0_1px_8px_rgba(0,0,0,0.04)] z-30 print:hidden">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileOpen ? (
        <div
          className="fixed inset-0 z-50 flex lg:hidden print:hidden"
          role="dialog"
          aria-modal="true"
          aria-label={t('Navigation menu', 'নেভিগেশন মেনু')}
        >
          <div
            className="fixed inset-0 bg-on-surface/40 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] h-full shadow-2xl z-10">
            {sidebarContent}
          </div>
        </div>
      ) : null}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-64 print:pl-0">
        {/* Top Translucent Header Bar matching S5 & S10 reference */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 bg-surface/85 px-4 sm:px-6 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)] print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label={t('Open navigation menu', 'নেভিগেশন মেনু খুলুন')}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-on-surface hover:bg-surface-container lg:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>

            <div className="flex items-center gap-2 min-w-0">
              <MapPin
                className="hidden sm:block h-4 w-4 text-primary shrink-0"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="font-display text-sm font-bold text-on-surface tracking-tight leading-tight truncate">
                  {chamberName}
                </p>
                <p className="hidden sm:block text-[11px] text-on-surface-variant truncate">
                  {chamberLocation}
                </p>
              </div>
            </div>

            <div className="hidden md:inline-flex items-center gap-1.5 bg-surface-container-lowest px-3 py-1 rounded-full shadow-[0_1px_3px_rgba(15,23,42,0.06)] shrink-0">
              <span className="relative flex h-2 w-2" aria-hidden="true">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-primary" />
              </span>
              <span className="text-xs font-medium text-primary whitespace-nowrap">
                {t('Live Server Online', 'লাইভ সার্ভার সক্রিয়')}
              </span>
            </div>
          </div>

          <nav
            aria-label={t('Workspace quick links', 'ওয়ার্কস্পেস কুইক লিংক')}
            className="hidden xl:flex items-center gap-1 shrink-0"
          >
            {navItems.map((item) => {
              const active = item.match(currentPath);
              return (
                <a
                  key={`top-${item.id}`}
                  href={item.path}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(item.path);
                  }}
                  className={`inline-flex h-10 items-center whitespace-nowrap shrink-0 rounded-xl px-3 text-[13px] transition-colors ${
                    active
                      ? 'bg-primary-container text-on-primary-container font-semibold'
                      : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface font-medium'
                  }`}
                >
                  {item.topLabel}
                </a>
              );
            })}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <LanguageSwitcher compact />

            {currentPath !== '/admin' &&
            auth.user?.email?.includes('admin') ? (
              <button
                type="button"
                onClick={() => onNavigate('/admin')}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-surface-container px-3.5 text-xs font-semibold text-on-surface hover:bg-surface-container-high whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              >
                <Shield
                  className="h-3.5 w-3.5 text-primary"
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">
                  {t('Admin', 'অ্যাডমিন')}
                </span>
              </button>
            ) : null}

            <div className="hidden sm:flex items-center gap-2.5 pl-1">
              <div className="text-right leading-tight">
                <p className="text-xs font-semibold text-on-surface max-w-[130px] truncate">
                  {operatorDisplay}
                </p>
                <p className="text-[11px] font-medium text-[#7C3F00]">
                  {t('Receptionist • Counter 1', 'রিসেপশনিস্ট • কাউন্টার ১')}
                </p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-xs font-bold text-on-primary uppercase ring-2 ring-primary-container shrink-0">
                {(auth.user?.email?.[0] ?? 'S').toUpperCase()}
              </div>
            </div>
          </div>
        </header>

        <div className="flex-1 min-w-0">{children}</div>
      </div>
    </div>
  );
}
