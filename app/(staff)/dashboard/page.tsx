import React from 'react';
import { useStaffAuth, type StaffAuthState } from '../../../features/auth/useStaffAuth';
import { StaffDashboardScreen } from '../../../features/staff/StaffDashboardScreen';

export interface StaffDashboardPageProps {
  auth?: StaffAuthState;
  onNavigate?: (path: string) => void;
}

export default function StaffDashboardPage({
  auth,
  onNavigate,
}: StaffDashboardPageProps) {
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

  return <StaffDashboardScreen auth={activeAuth} onNavigate={navigate} />;
}
