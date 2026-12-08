import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../database/types/database';
import { getPublicEnv, type EnvSource } from '../server/env';

let browserClient: SupabaseClient<Database> | null = null;

function createSafeBrowserStorage() {
  const memory = new Map<string, string>();
  return {
    getItem(key: string): string | null {
      try {
        const value = window.localStorage.getItem(key);
        if (value !== null) return value;
      } catch {
        // Cross-site iframe may block localStorage; use in-memory fallback
      }
      return memory.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      memory.set(key, value);
      try {
        window.localStorage.setItem(key, value);
      } catch {
        // Ignore storage errors in restricted iframe contexts
      }
    },
    removeItem(key: string): void {
      memory.delete(key);
      try {
        window.localStorage.removeItem(key);
      } catch {
        // Ignore storage errors in restricted iframe contexts
      }
    },
  };
}

/**
 * Browser-side Supabase client using ONLY the public anon key.
 * Uses resilient browser storage (localStorage with in-memory fallback) so auth
 * survives inside cross-site preview iframes where cookies or localStorage may be restricted.
 */
export function createSupabaseBrowserClient(
  envSource?: EnvSource,
): SupabaseClient<Database> {
  if (!envSource && browserClient) {
    return browserClient;
  }

  const { supabaseUrl, supabaseAnonKey } = getPublicEnv(envSource);
  const isBrowser = typeof window !== 'undefined';
  const client = createClient<Database>(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: isBrowser,
      autoRefreshToken: isBrowser,
      detectSessionInUrl: isBrowser,
      ...(isBrowser ? { storage: createSafeBrowserStorage() } : {}),
    },
  });

  if (!envSource && isBrowser) {
    browserClient = client;
  }
  return client;
}

export function resetSupabaseBrowserClientForTests(): void {
  browserClient = null;
}
