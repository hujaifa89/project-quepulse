import { getPublicSecurityHeaders } from './lib/server/securityHeaders.ts';

/**
 * Next.js configuration defining strict CSP & no-index/no-referrer headers
 * for public patient status pages (/q/*) and public API endpoints (/api/public/*).
 * Note: Express runtime (`lib/server/expressApp.ts` + `server.ts`) enforces the
 * exact same headers from `lib/server/securityHeaders.ts`.
 */
const nextConfig = {
  async headers() {
    const pageHeaders = Object.entries(
      getPublicSecurityHeaders({ kind: 'page', isDev: false }),
    ).map(([key, value]) => ({ key, value }));

    const apiHeaders = Object.entries(
      getPublicSecurityHeaders({ kind: 'api', isDev: false }),
    ).map(([key, value]) => ({ key, value }));

    return [
      {
        source: '/q/:path*',
        headers: pageHeaders,
      },
      {
        source: '/api/public/:path*',
        headers: apiHeaders,
      },
    ];
  },
};

export default nextConfig;
