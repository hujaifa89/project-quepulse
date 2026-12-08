import React, { Suspense, lazy } from 'react';
import { ArrowLeft } from 'lucide-react';
import PublicTokenPage from '../../app/(public)/q/[code]/page';
import HomePage from '../../app/page';
import { LanguageSwitcher } from '../../components/layout/LanguageSwitcher';
import { QueuePulseLogo } from '../../components/layout/QueuePulseLogo';
import { StaffSidebarShell } from '../../components/layout/StaffSidebarShell';
import { TopNav } from '../../components/layout/TopNav';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { QueueListSkeleton } from '../../components/ui/skeleton';
import { useStaffAuth } from '../auth/useStaffAuth';
import { useLanguage } from '../i18n/LanguageContext';
import type { AppRoute } from './router';

const StaffSignInPage = lazy(() => import('../../app/(staff)/sign-in/page'));
const StaffSignUpPage = lazy(() => import('../../app/(staff)/sign-up/page'));
const StaffOnboardingPage = lazy(
  () => import('../../app/(staff)/onboarding/page'),
);
const StaffDashboardPage = lazy(
  () => import('../../app/(staff)/dashboard/page'),
);
const StaffQueuePage = lazy(
  () => import('../../app/(staff)/queue/[sessionId]/page'),
);
const StaffReportsPage = lazy(() => import('../../app/(staff)/reports/page'));
const StaffSettingsPage = lazy(
  () => import('../../app/(staff)/settings/page'),
);
const StaffSystemStatesPage = lazy(
  () => import('../../app/(staff)/system-states/page'),
);
const PlatformAdminPage = lazy(() => import('../../app/(staff)/admin/page'));
const DevComponentsPage = lazy(
  () => import('../../app/(dev)/dev/components/page'),
);

export interface StaffAppShellProps {
  route: AppRoute;
  pathname: string;
  nextParam: string | null;
  onNavigate: (path: string) => void;
}

const SIDEBAR_ROUTES = new Set<AppRoute['kind']>([
  'staff_dashboard',
  'staff_queue',
  'staff_reports',
  'staff_settings',
  'staff_system_states',
  'platform_admin',
]);

export default function StaffAppShell({
  route,
  pathname,
  nextParam,
  onNavigate,
}: StaffAppShellProps) {
  const auth = useStaffAuth();
  const { t } = useLanguage();

  const mockBanner = auth.mockMode ? (
    <div
      role="status"
      aria-live="polite"
      className="border-b border-[#FECACA] bg-[#FEF2F2] px-4 py-2 text-center text-xs font-semibold text-[#7F1D1D] print:hidden"
    >
      MOCK ADAPTER ACTIVE (NEXT_PUBLIC_API_MOCK=true) — DEV/TEST MODE ONLY
    </div>
  ) : null;

  // In dev mock mode (NEXT_PUBLIC_API_MOCK=true), pass shared mock apiClient to /q/[code]
  if (route.kind === 'public_token') {
    return (
      <>
        {mockBanner}
        <PublicTokenPage
          params={{ code: route.code }}
          onNavigate={onNavigate}
          client={auth.apiClient}
        />
      </>
    );
  }

  const useSidebarShell =
    Boolean(auth.user) && SIDEBAR_ROUTES.has(route.kind);

  const routeElement = (
    <Suspense
      fallback={
        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
          <QueueListSkeleton rows={3} />
        </main>
      }
    >
      {route.kind === 'home' ? (
        <HomePage onNavigate={onNavigate} isAuthenticated={Boolean(auth.user)} />
      ) : route.kind === 'public_lookup' ? (
        <PublicTokenPage onNavigate={onNavigate} />
      ) : route.kind === 'staff_signin' ? (
        <StaffSignInPage auth={auth} nextPath={nextParam} onNavigate={onNavigate} />
      ) : route.kind === 'staff_signup' ? (
        <StaffSignUpPage auth={auth} nextPath={nextParam} onNavigate={onNavigate} />
      ) : route.kind === 'staff_onboarding' ? (
        <StaffOnboardingPage auth={auth} onNavigate={onNavigate} />
      ) : route.kind === 'staff_dashboard' ? (
        <StaffDashboardPage auth={auth} onNavigate={onNavigate} />
      ) : route.kind === 'staff_queue' ? (
        <StaffQueuePage
          sessionId={route.sessionId}
          auth={auth}
          onNavigate={onNavigate}
        />
      ) : route.kind === 'staff_reports' ? (
        <StaffReportsPage auth={auth} onNavigate={onNavigate} />
      ) : route.kind === 'staff_settings' ? (
        <StaffSettingsPage auth={auth} onNavigate={onNavigate} />
      ) : route.kind === 'staff_system_states' ? (
        <StaffSystemStatesPage auth={auth} onNavigate={onNavigate} />
      ) : route.kind === 'platform_admin' ? (
        <PlatformAdminPage auth={auth} onNavigate={onNavigate} />
      ) : route.kind === 'dev_components' ? (
        <DevComponentsPage />
      ) : (
        <main className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
          <Card className="mx-auto max-w-lg">
            <CardHeader>
              <CardTitle>{t('Page Not Found', 'পৃষ্ঠাটি পাওয়া যায়নি')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-on-surface-variant">
                {t('No page matches', 'এই ঠিকানায় কোনো পৃষ্ঠা নেই:')}{' '}
                <span className="font-mono">{route.path}</span>.
              </p>
              <Button variant="outline" onClick={() => onNavigate('/')}>
                {t('Return Home', 'হোম পেজে ফিরুন')}
              </Button>
            </CardContent>
          </Card>
        </main>
      )}
    </Suspense>
  );

  if (useSidebarShell) {
    return (
      <div className="min-h-screen bg-surface text-on-surface">
        {mockBanner}
        <StaffSidebarShell
          currentPath={pathname}
          auth={auth}
          onNavigate={onNavigate}
        >
          {routeElement}
        </StaffSidebarShell>
      </div>
    );
  }

  // Full marketing navbar ONLY on the Landing Page (/)
  if (route.kind === 'home') {
    return (
      <div className="min-h-screen bg-surface text-on-surface">
        {mockBanner}
        <TopNav
          currentPath={pathname}
          onNavigate={onNavigate}
          isAuthenticated={Boolean(auth.user)}
        />
        {routeElement}
      </div>
    );
  }

  // Clean, focused minimal header for Sign-In, Sign-Up, Onboarding, and Patient Lookup
  return (
    <div className="min-h-screen bg-surface text-on-surface">
      {mockBanner}
      <header className="sticky top-0 z-30 border-b border-outline-variant/20 bg-surface/85 backdrop-blur-xl print:hidden">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="shrink-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <QueuePulseLogo
              subtitle={t('Chamber Queue System', 'চেম্বার কিউ সিস্টেম')}
            />
          </a>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <LanguageSwitcher compact />
            {route.kind === 'staff_onboarding' && auth.user ? (
              <Button
                variant="ghost"
                size="compact"
                onClick={() => onNavigate('/dashboard')}
                className="text-primary font-semibold"
              >
                {t('Dashboard', 'ড্যাশবোর্ড')}
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="compact"
                onClick={() => onNavigate('/')}
                className="text-on-surface-variant hover:text-primary font-semibold"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>{t('Home', 'হোম')}</span>
              </Button>
            )}
          </div>
        </div>
      </header>
      {routeElement}
    </div>
  );
}
