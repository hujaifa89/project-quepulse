import { z } from 'zod';

export type EnvSource = Record<string, string | undefined>;

const PublicEnvInputSchema = z.object({
  supabaseUrl: z
    .string({ error: 'SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL / VITE_SUPABASE_URL) is required' })
    .trim()
    .url('SUPABASE_URL must be a valid URL'),
  supabaseAnonKey: z
    .string({ error: 'SUPABASE_ANON_KEY (or NEXT_PUBLIC_SUPABASE_ANON_KEY / VITE_SUPABASE_ANON_KEY) is required' })
    .trim()
    .min(1, 'SUPABASE_ANON_KEY is required'),
  appUrl: z
    .string()
    .trim()
    .url('APP_URL must be a valid URL')
    .optional(),
});

const ServerEnvInputSchema = PublicEnvInputSchema.extend({
  nodeEnv: z
    .enum(['development', 'test', 'production'])
    .default('development'),
});

export type PublicEnv = z.infer<typeof PublicEnvInputSchema>;
export type ServerEnv = z.infer<typeof ServerEnvInputSchema>;

function readDefaultSource(): EnvSource {
  const procEnv: EnvSource =
    typeof process !== 'undefined' && process.env ? process.env : {};

  let viteEnv: EnvSource = {};
  try {
    const metaEnv = (import.meta as unknown as { env?: EnvSource }).env;
    if (metaEnv) {
      viteEnv = metaEnv;
    }
  } catch {
    viteEnv = {};
  }

  return {
    ...procEnv,
    ...viteEnv,
  };
}

function firstNonEmpty(...values: Array<string | undefined>): string | undefined {
  for (const v of values) {
    if (typeof v === 'string' && v.trim().length > 0) {
      return v.trim();
    }
  }
  return undefined;
}

export function normalizeSupabaseUrl(
  rawUrl: string | undefined,
): string | undefined {
  if (!rawUrl) {
    return undefined;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return undefined;
  }
  return trimmed
    .replace(/\/+(?:rest|auth|realtime|storage)\/v1\/?$/i, '')
    .replace(/\/+$/, '');
}

function formatEnvError(scope: string, error: z.ZodError): Error {
  const details = error.issues
    .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
    .join('; ');
  return new Error(`Invalid ${scope} environment configuration: ${details}`);
}

/**
 * Validates and returns public (non-secret) runtime environment variables.
 * Never reads or exposes admin service-role credential.
 */
export function getPublicEnv(source?: EnvSource): PublicEnv {
  const raw = source ?? readDefaultSource();
  const parsed = PublicEnvInputSchema.safeParse({
    supabaseUrl: normalizeSupabaseUrl(
      firstNonEmpty(
        raw.NEXT_PUBLIC_SUPABASE_URL,
        raw.VITE_SUPABASE_URL,
        raw.SUPABASE_URL,
      ),
    ),
    supabaseAnonKey: firstNonEmpty(
      raw.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      raw.VITE_SUPABASE_ANON_KEY,
      raw.SUPABASE_ANON_KEY,
    ),
    appUrl: firstNonEmpty(raw.NEXT_PUBLIC_APP_URL, raw.VITE_APP_URL, raw.APP_URL),
  });

  if (!parsed.success) {
    throw formatEnvError('public', parsed.error);
  }
  return parsed.data;
}

/**
 * Validates and returns standard server runtime environment variables.
 * Throws immediately if called from a browser context.
 * Does NOT expose admin service-role credential (use lib/server/admin/env.ts for admin-only tasks).
 */
export function getServerEnv(source?: EnvSource): ServerEnv {
  if (typeof window !== 'undefined') {
    throw new Error('getServerEnv() must not be executed in a browser environment.');
  }

  const raw =
    source ?? (typeof process !== 'undefined' && process.env ? process.env : {});

  const nodeEnvRaw = firstNonEmpty(raw.NODE_ENV);
  const parsed = ServerEnvInputSchema.safeParse({
    supabaseUrl: normalizeSupabaseUrl(
      firstNonEmpty(
        raw.SUPABASE_URL,
        raw.NEXT_PUBLIC_SUPABASE_URL,
        raw.VITE_SUPABASE_URL,
      ),
    ),
    supabaseAnonKey: firstNonEmpty(
      raw.SUPABASE_ANON_KEY,
      raw.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      raw.VITE_SUPABASE_ANON_KEY,
    ),
    appUrl: firstNonEmpty(raw.APP_URL, raw.NEXT_PUBLIC_APP_URL, raw.VITE_APP_URL),
    nodeEnv: nodeEnvRaw,
  });

  if (!parsed.success) {
    throw formatEnvError('server', parsed.error);
  }
  return parsed.data;
}
