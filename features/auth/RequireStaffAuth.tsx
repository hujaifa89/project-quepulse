import React, { useEffect } from 'react';
import { Button } from '../../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card';
import { QueueListSkeleton } from '../../components/ui/skeleton';
import type { StaffAuthState } from './useStaffAuth';

export interface RequireStaffAuthProps {
  auth: StaffAuthState;
  fromPath: string;
  onNavigate: (path: string) => void;
  children: React.ReactNode;
}

export function RequireStaffAuth({
  auth,
  fromPath,
  onNavigate,
  children,
}: RequireStaffAuthProps) {
  const signInTarget = `/sign-in?next=${encodeURIComponent(fromPath)}`;

  useEffect(() => {
    if (!auth.loading && !auth.user) {
      onNavigate(signInTarget);
    }
  }, [auth.loading, auth.user, onNavigate, signInTarget]);

  if (auth.loading) {
    return (
      <main className="mx-auto max-w-[1160px] px-4 py-8 sm:px-6 space-y-4">
        <p className="text-sm text-slate-600">Checking staff session...</p>
        <QueueListSkeleton rows={2} />
      </main>
    );
  }

  if (!auth.user) {
    return (
      <main className="mx-auto max-w-[1160px] px-4 py-10 sm:px-6">
        <Card className="mx-auto max-w-lg">
          <CardHeader>
            <CardTitle>Staff Sign-In Required</CardTitle>
            <CardDescription>
              Redirecting to staff sign-in. Sign in to access your chamber workspace.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Button onClick={() => onNavigate(signInTarget)}>
              Continue to Sign In
            </Button>
            <Button variant="outline" onClick={() => onNavigate('/')}>
              Return Home
            </Button>
          </CardContent>
        </Card>
      </main>
    );
  }

  return <>{children}</>;
}
