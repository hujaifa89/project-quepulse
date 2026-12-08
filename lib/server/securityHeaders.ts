export const PUBLIC_PAGE_CSP_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob:",
  "font-src 'self' data: https://fonts.gstatic.com",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
];

export const PUBLIC_API_CSP_DIRECTIVES = [
  "default-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
];

export function buildPublicPageCsp(isDev = false): string {
  if (!isDev) {
    return PUBLIC_PAGE_CSP_DIRECTIVES.join('; ');
  }
  return [
    "default-src 'self'",
    // Vite dev HMR injects an inline module preamble in development only
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "img-src 'self' data: blob:",
    "font-src 'self' data: https://fonts.gstatic.com",
    "connect-src 'self' ws: wss: https://*.supabase.co wss://*.supabase.co",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export function buildPublicApiCsp(): string {
  return PUBLIC_API_CSP_DIRECTIVES.join('; ');
}

export function getPublicSecurityHeaders(options: {
  kind: 'api' | 'page';
  isDev?: boolean;
}): Record<string, string> {
  return {
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy':
      options.kind === 'api'
        ? buildPublicApiCsp()
        : buildPublicPageCsp(Boolean(options.isDev)),
  };
}
