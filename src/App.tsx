import React, {
  Component,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useState,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import PublicTokenPage from '../app/(public)/q/[code]/page';
import { QueueListSkeleton } from '../components/ui/skeleton';
import {
  extractQueryParam,
  matchRoute,
  normalizePathname,
} from '../features/navigation/router';
import { LanguageProvider } from '../features/i18n/LanguageContext';
import type { PublicTokenStatusFound } from '../lib/contracts/public';

const StaffAppShell = lazy(
  () => import('../features/navigation/StaffAppShell'),
);

export interface InitialPublicHydration {
  code: string;
  initialData: PublicTokenStatusFound | null;
  initialNotFound: boolean;
}

export interface AppProps {
  initialPublicState?: InitialPublicHydration | null;
}

function getCurrentLocationUrl(): string {
  if (typeof window === 'undefined') return '/';
  return `${window.location.pathname}${window.location.search}`;
}

function isClientMockMode(): boolean {
  if (import.meta.env.PROD) return false;
  const metaEnv = import.meta.env as Record<string, string | undefined>;
  const windowMock =
    typeof window !== 'undefined' &&
    (window as unknown as { __QP_API_MOCK__?: boolean }).__QP_API_MOCK__ === true;
  return (
    metaEnv.VITE_API_MOCK === 'true' ||
    metaEnv.NEXT_PUBLIC_API_MOCK === 'true' ||
    windowMock
  );
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class AppErrorBoundary extends Component<
  { children: ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Keep failure handling silent in client UI without leaking stack internals.
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12 text-slate-900">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
            <h1 className="text-lg font-bold text-slate-900">
              Something went wrong
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              The page encountered an unexpected issue. Please reload to continue.
            </p>
            <div className="mt-5 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex h-10 items-center justify-center rounded-xl bg-[#006B5E] px-4 text-sm font-semibold text-white transition hover:bg-[#00554B]"
              >
                Reload Page
              </button>
              <a
                href="/"
                className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                Home
              </a>
            </div>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

export default function App({ initialPublicState = null }: AppProps) {
  const [locationUrl, setLocationUrl] = useState(() => getCurrentLocationUrl());

  const navigate = useCallback((nextTarget: string) => {
    const cleanTarget = nextTarget.startsWith('/') ? nextTarget : `/${nextTarget}`;
    if (typeof window !== 'undefined') {
      if (cleanTarget !== getCurrentLocationUrl()) {
        window.history.pushState(null, '', cleanTarget);
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
    setLocationUrl(cleanTarget);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      setLocationUrl(getCurrentLocationUrl());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const pathname = normalizePathname(locationUrl);
  const nextParam = extractQueryParam(locationUrl, 'next');
  const route = matchRoute(pathname, import.meta.env.PROD);

  // Fast, minimal-JS patient path: skips loading staff auth, QR slips, charts, and admin UI
  if (route.kind === 'public_token' && !isClientMockMode()) {
    const matchesSsr = initialPublicState?.code === route.code;
    return (
      <AppErrorBoundary>
        <LanguageProvider>
          <PublicTokenPage
            params={{ code: route.code }}
            onNavigate={navigate}
            initialData={matchesSsr ? initialPublicState.initialData : null}
            initialNotFound={matchesSsr ? initialPublicState.initialNotFound : false}
          />
        </LanguageProvider>
      </AppErrorBoundary>
    );
  }

  return (
    <AppErrorBoundary>
      <LanguageProvider>
        <Suspense
          fallback={
            <div className="min-h-screen bg-slate-50 px-4 py-8">
              <div className="mx-auto max-w-[1160px]">
                <QueueListSkeleton rows={3} />
              </div>
            </div>
          }
        >
          <StaffAppShell
            route={route}
            pathname={pathname}
            nextParam={nextParam}
            onNavigate={navigate}
          />
        </Suspense>
      </LanguageProvider>
    </AppErrorBoundary>
  );
}
