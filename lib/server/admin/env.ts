import 'server-only';
import { z } from 'zod';
import { getServerEnv, type EnvSource, type ServerEnv } from '../env';

const ServiceRoleEnvSchema = z.object({
  supabaseServiceRoleKey: z
    .string({ error: 'SUPABASE_SERVICE_ROLE_KEY is required for server-admin operations' })
    .trim()
    .min(1, 'SUPABASE_SERVICE_ROLE_KEY is required for server-admin operations'),
});

export interface ServiceRoleEnv extends ServerEnv {
  supabaseServiceRoleKey: string;
}

/**
 * Strictly server-only admin environment loader.
 * SUPABASE_SERVICE_ROLE_KEY may only be imported from modules under lib/server/admin/**
 * or server-only /admin handlers.
 */
export function getServiceRoleEnv(source?: EnvSource): ServiceRoleEnv {
  if (typeof window !== 'undefined') {
    throw new Error(
      'Security violation: service-role environment cannot be accessed in browser code.',
    );
  }

  const base = getServerEnv(source);
  const raw =
    source ?? (typeof process !== 'undefined' && process.env ? process.env : {});

  const parsed = ServiceRoleEnvSchema.safeParse({
    supabaseServiceRoleKey: raw.SUPABASE_SERVICE_ROLE_KEY,
  });

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid admin environment configuration: ${details}`);
  }

  return {
    ...base,
    supabaseServiceRoleKey: parsed.data.supabaseServiceRoleKey,
  };
}
