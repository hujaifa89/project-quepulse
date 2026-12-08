import React, { useState } from 'react';
import { Button } from '../../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import type { StaffAuthState } from '../auth/useStaffAuth';

export interface StaffLoginScreenProps {
  auth: StaffAuthState;
  onNavigate: (path: string) => void;
}

export function StaffLoginScreen({ auth, onNavigate }: StaffLoginScreenProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!email.trim() || password.length < 8) {
      setError('Enter a valid email address and a password of at least 8 characters.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'signin') {
        const res = await auth.signIn(email.trim(), password);
        if (res.error) {
          setError(res.error);
        } else {
          onNavigate('/dashboard');
        }
      } else {
        const res = await auth.signUp(email.trim(), password);
        if (res.error) {
          setError(res.error);
        } else {
          setNotice(
            'Account created. If email confirmation is enabled, verify your email, then sign in.',
          );
          setMode('signin');
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-[1160px] px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-md space-y-5">
        {!auth.configured ? (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
            <p className="font-semibold">Supabase Public Env Not Configured</p>
            <p className="mt-1 text-xs leading-relaxed">
              Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>{' '}
              in your environment to enable staff sign-in.
            </p>
          </div>
        ) : null}

        {auth.user ? (
          <Card>
            <CardHeader>
              <CardTitle>Signed In</CardTitle>
              <CardDescription>
                Signed in as <span className="font-medium text-slate-900">{auth.user.email ?? auth.user.id}</span>
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-3">
              <Button onClick={() => onNavigate('/dashboard')}>Open Staff Desk</Button>
              <Button variant="outline" onClick={() => void auth.signOut()}>
                Sign Out
              </Button>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>
                {mode === 'signin' ? 'Staff Sign In' : 'Create Staff Account'}
              </CardTitle>
              <CardDescription>
                Authenticated clinic owners and receptionists manage queues via Supabase Auth.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setError(null);
                  }}
                  className={`flex-1 min-h-[40px] rounded-lg px-3.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    mode === 'signin'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setError(null);
                  }}
                  className={`flex-1 min-h-[40px] rounded-lg px-3.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    mode === 'signup'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Register
                </button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="staff-email" className="block text-sm font-medium text-slate-700">
                    Email
                  </label>
                  <Input
                    id="staff-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="doctor@chamber.example"
                    autoComplete="email"
                    disabled={submitting || !auth.configured}
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="staff-password" className="block text-sm font-medium text-slate-700">
                    Password
                  </label>
                  <Input
                    id="staff-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                    disabled={submitting || !auth.configured}
                  />
                </div>

                {error ? <p className="text-sm text-red-600">{error}</p> : null}
                {notice ? <p className="text-sm text-teal-800">{notice}</p> : null}

                <Button
                  type="submit"
                  className="w-full"
                  disabled={submitting || !auth.configured}
                >
                  {submitting
                    ? 'Please wait...'
                    : mode === 'signin'
                      ? 'Sign In'
                      : 'Create Account'}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}
      </div>
    </main>
  );
}
