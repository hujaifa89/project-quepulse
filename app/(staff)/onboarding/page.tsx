import React from 'react';
import { useStaffAuth, type StaffAuthState } from '../../../features/auth/useStaffAuth';
import { OnboardingScreen } from '../../../features/staff/OnboardingScreen';

export interface StaffOnboardingPageProps {
  auth?: StaffAuthState;
  onNavigate?: (path: string) => void;
}

export default function StaffOnboardingPage({
  auth,
  onNavigate,
}: StaffOnboardingPageProps) {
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

  return <OnboardingScreen auth={activeAuth} onNavigate={navigate} />;
}
