import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { Database } from '../../database/types/database';
import { createApiClient, type QueuePulseApiClient } from '../../lib/api-client';
import { createSupabaseBrowserClient } from '../../lib/supabase/browser';
import {
  createDevMockSessionController,
  isApiMockEnabled,
} from './mockAdapter';

export interface StaffAuthState {
  configured: boolean;
  mockMode: boolean;
  configError: string | null;
  loading: boolean;
  user: User | null;
  accessToken: string | null;
  apiClient: QueuePulseApiClient;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (
    email: string,
    password: string,
  ) => Promise<{ error: string | null; hasSession: boolean }>;
  signOut: () => Promise<void>;
}

function tryCreateBrowserClient(): {
  client: SupabaseClient<Database> | null;
  error: string | null;
} {
  try {
    return { client: createSupabaseBrowserClient(), error: null };
  } catch (err) {
    return {
      client: null,
      error:
        err instanceof Error
          ? err.message
          : 'Public Supabase environment variables are not configured.',
    };
  }
}

export function useStaffAuth(): StaffAuthState {
  const [mockMode] = useState(() => isApiMockEnabled());
  const [mockController] = useState(() =>
    isApiMockEnabled() ? createDevMockSessionController() : null,
  );
  const [{ client, error: configError }] = useState(() =>
    mockMode ? { client: null, error: null } : tryCreateBrowserClient(),
  );
  const [loading, setLoading] = useState<boolean>(!mockMode && Boolean(client));
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(null);

  useEffect(() => {
    tokenRef.current = accessToken;
  }, [accessToken]);

  useEffect(() => {
    if (mockMode || !client) {
      setLoading(false);
      return;
    }

    let mounted = true;

    client.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted) return;
        const session = data.session;
        if (session) {
          setUser(session.user);
          setAccessToken(session.access_token);
          tokenRef.current = session.access_token;
        } else if (!tokenRef.current) {
          setUser(null);
          setAccessToken(null);
        }
        setLoading(false);
      })
      .catch(() => {
        if (mounted) {
          setLoading(false);
        }
      });

    const { data: subscription } = client.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      setUser(session?.user ?? null);
      setAccessToken(session?.access_token ?? null);
      tokenRef.current = session?.access_token ?? null;
      setLoading(false);
    });

    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, [client, mockMode]);

  const realApiClient = useMemo(
    () =>
      createApiClient({
        getAccessToken: async () => {
          if (client) {
            try {
              const { data } = await client.auth.getSession();
              const session = data.session;
              if (session?.access_token) {
                const expiresAtMs = (session.expires_at ?? 0) * 1000;
                if (expiresAtMs > 0 && expiresAtMs <= Date.now() + 30_000) {
                  const refreshed = await client.auth.refreshSession();
                  if (refreshed.data.session?.access_token) {
                    tokenRef.current = refreshed.data.session.access_token;
                    setAccessToken(refreshed.data.session.access_token);
                    setUser(refreshed.data.session.user);
                    return refreshed.data.session.access_token;
                  }
                }
                tokenRef.current = session.access_token;
                return session.access_token;
              }
            } catch {
              // Fall back to cached ref below
            }
          }
          return tokenRef.current;
        },
        refreshAccessToken: async () => {
          if (!client) return null;
          try {
            const { data } = await client.auth.refreshSession();
            if (data.session?.access_token) {
              tokenRef.current = data.session.access_token;
              setAccessToken(data.session.access_token);
              setUser(data.session.user);
              return data.session.access_token;
            }
          } catch {
            // Refresh unavailable; allow 401 to surface cleanly
          }
          return null;
        },
      }),
    [client],
  );

  const apiClient = mockController ? mockController.apiClient : realApiClient;

  const signIn = useCallback(
    async (email: string, password: string) => {
      if (mockController) {
        const mockUser = mockController.signIn(email);
        setUser(mockUser);
        setAccessToken('mock-access-token');
        tokenRef.current = 'mock-access-token';
        return { error: null };
      }
      if (!client) {
        return {
          error:
            configError ??
            'Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to sign in.',
        };
      }
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (!error && data.session) {
        tokenRef.current = data.session.access_token;
        setAccessToken(data.session.access_token);
        setUser(data.session.user);
      }
      return { error: error ? error.message : null };
    },
    [client, configError, mockController],
  );

  const signUp = useCallback(
    async (email: string, password: string) => {
      if (mockController) {
        const mockUser = mockController.signUp(email);
        setUser(mockUser);
        setAccessToken('mock-access-token');
        tokenRef.current = 'mock-access-token';
        return { error: null, hasSession: true };
      }
      if (!client) {
        return {
          error:
            configError ??
            'Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to register.',
          hasSession: false,
        };
      }
      const { data, error } = await client.auth.signUp({ email, password });
      if (!error && data.session) {
        tokenRef.current = data.session.access_token;
        setAccessToken(data.session.access_token);
        setUser(data.session.user);
      }
      return {
        error: error ? error.message : null,
        hasSession: Boolean(data.session),
      };
    },
    [client, configError, mockController],
  );

  const signOut = useCallback(async () => {
    if (mockController) {
      mockController.signOut();
      setUser(null);
      setAccessToken(null);
      tokenRef.current = null;
      return;
    }
    if (!client) return;
    await client.auth.signOut();
    setUser(null);
    setAccessToken(null);
    tokenRef.current = null;
  }, [client, mockController]);

  return {
    configured: mockMode || Boolean(client),
    mockMode,
    configError,
    loading,
    user,
    accessToken,
    apiClient,
    signIn,
    signUp,
    signOut,
  };
}
