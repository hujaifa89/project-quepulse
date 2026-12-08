export type AppRoute =
  | { kind: 'home' }
  | { kind: 'public_lookup' }
  | { kind: 'public_token'; code: string }
  | { kind: 'staff_signin' }
  | { kind: 'staff_signup' }
  | { kind: 'staff_onboarding' }
  | { kind: 'staff_dashboard' }
  | { kind: 'staff_queue'; sessionId: string }
  | { kind: 'staff_reports' }
  | { kind: 'staff_settings' }
  | { kind: 'staff_system_states' }
  | { kind: 'platform_admin' }
  | { kind: 'dev_components' }
  | { kind: 'not_found'; path: string };

export function normalizePathname(pathname: string): string {
  const clean = pathname.split('?')[0]?.split('#')[0] ?? '/';
  if (clean.length > 1 && clean.endsWith('/')) {
    return clean.slice(0, -1);
  }
  return clean || '/';
}

export function extractQueryParam(
  rawUrlOrSearch: string,
  key: string,
): string | null {
  const qIndex = rawUrlOrSearch.indexOf('?');
  const search = qIndex >= 0 ? rawUrlOrSearch.slice(qIndex) : rawUrlOrSearch;
  if (!search.startsWith('?')) {
    return null;
  }
  const params = new URLSearchParams(search);
  return params.get(key);
}

function safeDecodeSegment(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

export function sanitizeNextPath(
  rawNext: string | null | undefined,
  fallback = '/dashboard',
): string {
  if (!rawNext) return fallback;
  const trimmed = rawNext.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes(':') ||
    trimmed.includes('\\')
  ) {
    return fallback;
  }
  return trimmed;
}

export function matchRoute(pathname: string, isProd = false): AppRoute {
  const path = normalizePathname(pathname);

  if (path === '/') {
    return { kind: 'home' };
  }
  if (path === '/q') {
    return { kind: 'public_lookup' };
  }
  if (path.startsWith('/q/')) {
    const code = safeDecodeSegment(path.slice('/q/'.length));
    if (code && code.length > 0 && !code.includes('/')) {
      return { kind: 'public_token', code };
    }
    return { kind: 'not_found', path };
  }
  if (path === '/sign-in' || path === '/login') {
    return { kind: 'staff_signin' };
  }
  if (path === '/sign-up') {
    return { kind: 'staff_signup' };
  }
  if (path === '/onboarding') {
    return { kind: 'staff_onboarding' };
  }
  if (path === '/dashboard') {
    return { kind: 'staff_dashboard' };
  }
  if (path.startsWith('/queue/')) {
    const sessionId = safeDecodeSegment(path.slice('/queue/'.length));
    if (sessionId && sessionId.length > 0 && !sessionId.includes('/')) {
      return { kind: 'staff_queue', sessionId };
    }
    return { kind: 'not_found', path };
  }
  if (path === '/reports') {
    return { kind: 'staff_reports' };
  }
  if (path === '/settings') {
    return { kind: 'staff_settings' };
  }
  if (path === '/system-states' || path === '/states') {
    return { kind: 'staff_system_states' };
  }
  if (path === '/admin') {
    return { kind: 'platform_admin' };
  }
  if (path === '/dev/components' && !isProd) {
    return { kind: 'dev_components' };
  }
  return { kind: 'not_found', path };
}

export function extractPublicCodeInput(raw: string): string {
  const trimmed = raw.trim();
  const match = /\/q\/([A-Za-z0-9]+)/.exec(trimmed);
  if (match) {
    return match[1].toLowerCase();
  }
  return trimmed.toLowerCase();
}
