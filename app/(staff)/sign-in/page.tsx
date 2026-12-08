import React from 'react';
import { useStaffAuth, type StaffAuthState } from '../../../features/auth/useStaffAuth';
import { StaffAuthScreen } from '../../../features/staff/StaffAuthScreen';

export interface StaffSignInPageProps {
  auth?: StaffAuthState;
  nextPath?: string | null;
  onNavigate?: (path: string) => void;
}

export default function StaffSignInPage({
  auth,
  nextPath,
  onNavigate,
}: StaffSignInPageProps) {
  const internalAuth = useStaffAuth();
  const activeAuth = auth ?? internalAuth;

  const navigate = (path: string) => {
    if (onNavigate) {
      onNavigate(path);
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.assign(path);
    }
  };

  return (
    <StaffAuthScreen
      mode="signin"
      auth={activeAuth}
      nextPath={nextPath}
      onNavigate={navigate}
    />
  );
}
