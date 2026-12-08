import React from 'react';
import { useStaffAuth, type StaffAuthState } from '../../../features/auth/useStaffAuth';
import { StaffAuthScreen } from '../../../features/staff/StaffAuthScreen';

export interface StaffSignUpPageProps {
  auth?: StaffAuthState;
  nextPath?: string | null;
  onNavigate?: (path: string) => void;
}

export default function StaffSignUpPage({
  auth,
  nextPath,
  onNavigate,
}: StaffSignUpPageProps) {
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
      mode="signup"
      auth={activeAuth}
      nextPath={nextPath}
      onNavigate={navigate}
    />
  );
}
