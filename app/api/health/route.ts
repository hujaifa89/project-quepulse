import { withApi, type WithApiOptions } from '../../../lib/server/withApi';

export function createHealthGetHandler(
  overrides: Partial<WithApiOptions> = {},
) {
  return withApi(
    {
      action: 'health.check',
      auth: 'none',
      ...overrides,
    },
    async () => ({
      status: 200,
      data: {
        ok: true,
        timestamp: new Date().toISOString(),
      },
    }),
  );
}

export const GET = createHealthGetHandler();
